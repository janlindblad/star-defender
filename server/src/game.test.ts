import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ARMOR_THRESHOLD,
  BASE_ARMOR_MAX,
  BASE_ARMOR_RADIUS,
  BASE_ARMOR_THRESHOLD,
  BASE_CANNON_MOUNTS,
  BASE_SHIELD_MAX,
  CANNON_DOUBLE_DELAY,
  MAX_ARMOR,
  EXPLOSION_DURATION_MS,
  SHIP_RADIUS,
  THROTTLE_DECAY_S,
  THROTTLE_RAMP_S,
  THROTTLE_START,
  TEAM_BASES,
  TEAM_BASE_RADIUS,
  UPGRADE_MAX_RANKS,
  VIEW_SIZE,
  WEAPON_SWITCH_DELAY,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  WORLDS,
  nextThrottle,
  wrap,
  wrapDelta,
  type WeaponType,
} from "@star-defender/shared";
import { Game } from "./game";
import { hullDamage } from "./collision";

function shipOf(game: Game, id: string) {
  const ship = game.snapshotFor(id).find((s) => s.id === id);
  assert.ok(ship);
  return ship;
}

function clearAsteroids(game: Game): void {
  game["asteroids"].length = 0;
}

function disableBaseCannons(game: Game): void {
  for (const base of game["bases"]) base.cannonCooldowns.fill(Infinity);
}

const redBase = TEAM_BASES.find((base) => base.team === "red")!;
const firing = { thrust: false, turn: 0, fire: true } as const;
const idle = { thrust: false, turn: 0, fire: false } as const;

test("base shields regenerate faster when healthy and stay destroyed", () => {
  const game = new Game();
  const base = game["bases"].find((item) => item.team === "red")!;
  base.shield = BASE_SHIELD_MAX / 10;
  game["updateBases"](1);
  const lowGain = base.shield - BASE_SHIELD_MAX / 10;
  base.shield = BASE_SHIELD_MAX / 2;
  game["updateBases"](1);
  assert.ok(base.shield - BASE_SHIELD_MAX / 2 > lowGain);
  game["damageBase"](base, BASE_SHIELD_MAX);
  game["updateBases"](100);
  assert.equal(base.shield, 0);
});

test("base armor blocks weak damage, weakens on penetrating hits, and never goes negative", () => {
  const game = new Game();
  const base = game["bases"].find((item) => item.team === "red")!;
  base.shield = 0;
  game["damageBase"](base, BASE_ARMOR_THRESHOLD);
  assert.equal(base.armor, BASE_ARMOR_MAX);
  assert.equal(base.armorThreshold, BASE_ARMOR_THRESHOLD);
  game["damageBase"](base, BASE_ARMOR_THRESHOLD + 20);
  assert.equal(base.armor, BASE_ARMOR_MAX - 20);
  assert.equal(base.armorThreshold, BASE_ARMOR_THRESHOLD * 0.9);
  game["damageBase"](base, BASE_ARMOR_MAX * 2);
  assert.equal(base.armor, 0);
  assert.equal(game.basesFor().find((item) => item.team === "red")!.armorThreshold, 0);
});

test("hostile shots hit the shield and then the base armor without damaging ships inside", () => {
  const game = new Game();
  clearAsteroids(game);
  disableBaseCannons(game);
  const base = game["bases"].find((item) => item.team === "red")!;
  game.addShip("inside", "Inside", {}, "red");
  const fireAtBase = (damage: number) => {
    game["shots"].push({
      id: "test", ownerId: "enemy", team: "blue",
      pos: { x: base.x + TEAM_BASE_RADIUS + 80, y: base.y },
      vx: -650, vy: 0, damage, remaining: 1,
    });
    game["moveShots"](0.3);
    assert.equal(game["shots"].length, 0);
  };
  fireAtBase(20);
  assert.equal(base.shield, BASE_SHIELD_MAX - 20);
  assert.equal(shipOf(game, "inside").hp, 75);
  base.shield = 0;
  fireAtBase(BASE_ARMOR_THRESHOLD);
  assert.equal(base.armor, BASE_ARMOR_MAX);
  fireAtBase(BASE_ARMOR_THRESHOLD + 20);
  assert.equal(base.armor, BASE_ARMOR_MAX - 20);
  assert.equal(shipOf(game, "inside").hp, 75);
});

test("a shield-breaking missile still protects ships inside from that blast", () => {
  const game = new Game();
  clearAsteroids(game);
  const base = game["bases"].find((item) => item.team === "red")!;
  game.addShip("inside", "Inside", { x: base.x + TEAM_BASE_RADIUS - SHIP_RADIUS - 1, y: base.y }, "red");
  game.addShip("enemy", "Enemy", { x: base.x + 450, y: base.y }, "blue");
  base.shield = 5;
  game["detonate"]({
    id: "missile-test", ownerId: "enemy", pos: { x: base.x + TEAM_BASE_RADIUS + 1, y: base.y },
    angle: Math.PI, speed: 0, damage: 30, remaining: 0,
  }, { x: base.x + TEAM_BASE_RADIUS + 1, y: base.y });
  assert.equal(base.shield, 0);
  assert.ok(base.attackers.has("enemy"));
  assert.equal(shipOf(game, "inside").armor, MAX_ARMOR);
  assert.equal(shipOf(game, "inside").hp, 75);
});

test("hostile lasers damage the shield and apply armor threshold to damage per second", () => {
  const game = new Game();
  clearAsteroids(game);
  disableBaseCannons(game);
  const base = game["bases"].find((item) => item.team === "red")!;
  game.addShip("enemy", "Enemy", { x: base.x + 400, y: base.y, angle: Math.PI }, "blue");
  const enemy = game["ships"].get("enemy")!;
  enemy.weapon = "laser";
  game["fireLasers"]([enemy], 1);
  assert.equal(base.shield, BASE_SHIELD_MAX - 67.5);
  assert.ok(base.attackers.has(enemy.id));
  const underAttack = () => game.basesFor().find((item) => item.team === "red")!.underAttack;
  assert.equal(underAttack(), true);
  game.step(2);
  assert.equal(underAttack(), true, "shield regeneration does not clear a recent attack");
  game.step(1);
  assert.equal(underAttack(), false);
  game.setInput("enemy", idle);
  base.shield = 0;
  game["fireLasers"]([enemy], 1);
  assert.equal(base.armor, BASE_ARMOR_MAX - 1.25, "the shield multiplier does not apply to armor");
  assert.ok(base.armorThreshold < BASE_ARMOR_THRESHOLD);
  assert.equal(underAttack(), true, "laser hits on exposed base armor also trigger the warning");
});

test("a steady stock laser depletes a full shield faster than cannon or missiles", () => {
  function shieldAfterAttack(weapon: WeaponType): number {
    const game = new Game();
    clearAsteroids(game);
    disableBaseCannons(game);
    const base = game["bases"].find((item) => item.team === "red")!;
    game.addShip("attacker", "Attacker", { x: base.x + 400, y: base.y, angle: Math.PI }, "blue");
    game.selectWeapon("attacker", weapon);
    game.step(WEAPON_SWITCH_DELAY);
    game.setInput("attacker", firing);
    for (let i = 0; i < 8 * 30; i++) game.step(1 / 30);
    return base.shield;
  }
  assert.equal(shieldAfterAttack("laser"), 0);
  assert.ok(shieldAfterAttack("cannon") > 0);
  assert.ok(shieldAfterAttack("missile") > 0);
});

test("base breach opens the shield area before allowing enemies through station armor", () => {
  const game = new Game();
  clearAsteroids(game);
  disableBaseCannons(game);
  const base = game["bases"].find((item) => item.team === "red")!;
  base.shield = 0;
  game.addShip("enemy", "Enemy", { x: base.x + TEAM_BASE_RADIUS + 80, y: base.y, vx: -300 }, "blue");
  game.step(0.5);
  const enemy = game["ships"].get("enemy")!;
  assert.ok(Math.abs(enemy.x - base.x) < TEAM_BASE_RADIUS + SHIP_RADIUS);
  assert.ok(enemy.x - base.x >= BASE_ARMOR_RADIUS + SHIP_RADIUS);
  base.armor = 0;
  enemy.vx = -300;
  game.step(0.3);
  assert.ok(enemy.x - base.x < BASE_ARMOR_RADIUS + SHIP_RADIUS);
});

test("six base cannons retaliate outward against attackers, not closer bystanders", () => {
  const game = new Game();
  clearAsteroids(game);
  disableBaseCannons(game);
  const base = game["bases"].find((item) => item.team === "red")!;
  base.cannonCooldowns.fill(0);
  for (const [id, side] of [["north", -1], ["south", 1]] as const) {
    game.addShip(id, id, { x: base.x, y: base.y + side * 400 }, "blue");
  }
  game.addShip("bystander", "Bystander", { x: base.x + 300, y: base.y }, "blue");
  game["updateBases"](0.01);
  assert.equal(game["shots"].length, 0);
  for (const [id, side] of [["north", -1], ["south", 1]] as const) {
    game["shots"].push({
      id, ownerId: id, team: "blue", pos: { x: base.x, y: base.y + side * 365 },
      vx: 0, vy: -side * 650, damage: 10, remaining: 1,
    });
  }
  game["moveShots"](0.2);
  game["updateBases"](0.01);
  const shots = game["shots"];
  assert.equal(shots.length, 6);
  for (const [i, shot] of shots.entries()) {
    const mount = BASE_CANNON_MOUNTS[i];
    assert.equal(shot.targetId, mount.y < 0 ? "north" : "south");
    assert.ok(Math.abs(shot.pos.x - base.x - mount.x) < 1e-9);
    assert.ok(Math.abs(shot.pos.y - base.y - mount.y) < 1e-9);
    assert.ok(shot.vx * mount.x + shot.vy * mount.y > 0);
    assert.equal(shot.damage, 30);
  }
  game["updateBases"](0.99);
  assert.equal(game["shots"].length, 6);
  game["updateBases"](0.01);
  assert.equal(game["shots"].length, 12);

  const bystander = game["ships"].get("bystander")!;
  Object.assign(bystander, { x: base.x, y: base.y - 310 });
  game["moveShots"](0.4);
  assert.equal(bystander.armor, MAX_ARMOR);
  assert.ok(game["ships"].get("north")!.armor < MAX_ARMOR);
});

test("base cannons require the whole attacker in view and stop after the attack ends", () => {
  const game = new Game();
  clearAsteroids(game);
  disableBaseCannons(game);
  const base = game["bases"].find((item) => item.team === "red")!;
  base.shield = 0;
  base.cannonCooldowns.fill(0);
  const limit = VIEW_SIZE / 2 - SHIP_RADIUS;
  game.addShip("attacker", "Attacker", { x: base.x, y: base.y + limit + 1 }, "blue");
  const attacker = game["ships"].get("attacker")!;
  game["damageBase"](base, BASE_ARMOR_THRESHOLD + 1, undefined, attacker.id);
  game["updateBases"](0.01);
  assert.equal(game["shots"].length, 0);

  attacker.y--;
  game["updateBases"](0.01);
  assert.equal(game["shots"].length, 3);
  base.armor = 0;
  attacker.y = base.y + TEAM_BASE_RADIUS - SHIP_RADIUS;
  base.cannonCooldowns.fill(0);
  game["updateBases"](0.01);
  assert.equal(game["shots"].length, 3, "a ship fully inside the base is ignored");

  game["clockMs"] += 2500;
  attacker.y = base.y + limit;
  game["updateBases"](0.01);
  assert.equal(game["shots"].length, 3);
});

test("every game size uses its own bases and wraps ship movement and visibility at its seam", () => {
  for (const size of ["small", "medium", "large"] as const) {
    const world = WORLDS[size];
    const game = new Game(size);
    clearAsteroids(game);
    assert.deepEqual(game.basesFor().map(({ team }) => team), world.bases.map(({ team }) => team));
    game.addShip("a", "A", { x: world.size - 2, y: 10, vx: 120 }, "red");
    game.addShip("b", "B", { x: 100, y: world.size - 10 }, "blue");
    assert.ok(game.snapshotFor("a").some(({ id }) => id === "b"));
    game.step(0.05);
    const { x } = shipOf(game, "a").pos;
    assert.ok(x > 0 && x < 5);
  }
});

test("a tapped booster accelerates without thrust, empties, and needs a fresh press after recharge", () => {
  const game = new Game();
  clearAsteroids(game);
  game.addShip("a", "A", { x: 100, y: 100, angle: Math.PI / 2 }, "red");
  const charge = () => game.progressionFor("a")!.boostCharge;
  assert.equal(charge(), 1);

  game.setInput("a", { ...idle, boost: true });
  game.setInput("a", idle);
  game.step(0.3);
  assert.equal(shipOf(game, "a").boosting, true);
  assert.ok(Math.abs(shipOf(game, "a").velocity.x) < 1e-9);
  assert.ok(shipOf(game, "a").velocity.y > 590);
  assert.ok(Math.abs(charge() - 0.6) < 1e-9);
  game.step(0.45);
  assert.equal(charge(), 0);
  assert.equal(shipOf(game, "a").boosting, false);

  game.setInput("a", { ...idle, boost: true });
  game.step(2);
  assert.ok(Math.abs(charge() - 0.4) < 1e-9);
  assert.ok(shipOf(game, "a").velocity.y < 375);
  game.step(3.1);
  assert.equal(charge(), 1, "holding an early press must not start a second burst");
  game.setInput("a", idle);
  game.setInput("a", { ...idle, boost: true });
  game.step(1 / 30);
  assert.ok(charge() < 1);
});

test("boost upgrades independently extend the burst, raise its speed, and shorten the recharge", () => {
  const game = new Game();
  clearAsteroids(game);
  game.addShip("a", "A", { angle: 0 }, "red");
  for (const attribute of ["boostDuration", "boostSpeed", "boostRecharge"] as const) {
    assert.equal(game.upgrade("a", attribute), undefined);
  }
  const charge = () => game.progressionFor("a")!.boostCharge;
  game.setInput("a", { ...idle, boost: true });
  game.setInput("a", idle);
  game.step(0.75);
  assert.ok(charge() > 0, "the upgraded burst outlasts the stock burst");
  assert.ok(Math.abs(shipOf(game, "a").velocity.x - 615) < 1e-9);
  game.step(0.05);
  assert.equal(charge(), 0);
  game.step(4.7);
  assert.equal(charge(), 1, "the upgraded booster refills in less than five seconds");
});

test("boost overspeed decays quickly after the burst, and duration upgrades slow the falloff", () => {
  const coast = (boost: boolean, upgradeDuration = false) => {
    const game = new Game();
    clearAsteroids(game);
    game.addShip("a", "A", { x: 100, y: 100, angle: 0, vx: 375 }, "red");
    if (upgradeDuration) game["ships"].get("a")!.upgrades.boostDuration += 4;
    if (boost) {
      game.setInput("a", { ...idle, boost: true });
      game.step(upgradeDuration ? 0.95 : 0.75);
    }
    const before = shipOf(game, "a").velocity.x;
    game.step(0.15);
    return { before, after: shipOf(game, "a").velocity.x };
  };
  const normal = coast(false);
  const stock = coast(true);
  const upgraded = coast(true, true);
  assert.equal(stock.before, 600);
  assert.ok(stock.after > 375, "speed falls off rather than snapping to the normal cap");
  assert.ok(stock.after - 375 < (stock.before - 375) / 2, "more than half the surplus fades in 150 ms");
  assert.ok(stock.after / stock.before < normal.after / normal.before);
  assert.ok(upgraded.after > stock.after);
});

test("a recharge upgrade lets held boost fire again as soon as it refills", () => {
  const game = new Game();
  clearAsteroids(game);
  game.addShip("a", "A", { angle: 0 }, "red");
  assert.equal(game.upgrade("a", "boostRecharge"), undefined);
  game.setInput("a", { ...idle, boost: true });
  game.step(0.75 + 4.5);
  assert.equal(shipOf(game, "a").boosting, false);
  game.step(0.5);
  assert.equal(shipOf(game, "a").boosting, true);
  assert.ok(game.progressionFor("a")!.boostCharge < 1);
});

test("boosting transfers more momentum and damage to enemies but still cannot hurt teammates", () => {
  const ram = (boost: boolean, team: "red" | "blue") => {
    const game = new Game();
    clearAsteroids(game);
    game.addShip("a", "A", { x: 100, y: 100, angle: 0, vx: 375 }, "red");
    game.addShip("target", "Target", { x: 280, y: 100, angle: 0 }, team);
    game["ships"].get("target")!.armor = 0;
    game.setInput("a", { ...idle, boost });
    game.step(0.37);
    return shipOf(game, "target");
  };
  const normal = ram(false, "blue");
  const boosted = ram(true, "blue");
  assert.ok(normal.hp < 75);
  assert.ok(boosted.hp < normal.hp);
  assert.ok(boosted.velocity.x > normal.velocity.x);
  const teammate = ram(true, "red");
  assert.equal(teammate.hp, 75);
  assert.equal(teammate.velocity.x, boosted.velocity.x);
});

test("only a fast upgraded boost ram splits or breaks an ordinary asteroid", () => {
  const ram = (rank: number, boost: boolean, radius = 50, indomitable = false, offset = 0) => {
    const game = new Game();
    clearAsteroids(game);
    const rock = game["createAsteroid"]({ radius }, { x: 350, y: 100 + offset }, indomitable);
    rock.vx = rock.vy = 0;
    game["asteroids"].push(rock);
    game.addShip("a", "A", { x: 100, y: 100, angle: 0, vx: 375 }, "red");
    game["ships"].get("a")!.armor = 0;
    game["ships"].get("a")!.upgrades.boostSpeed = rank;
    game.setInput("a", { ...idle, boost });
    game.step(0.62);
    return { hp: shipOf(game, "a").hp, rock, rocks: game["asteroids"], effects: game.explosionsFor("a") };
  };
  const normal = ram(11, false);
  const stock = ram(10, true);
  assert.ok(stock.hp < normal.hp, "a stock booster makes the impact harder even without fracturing the rock");
  assert.equal(normal.rocks.length, 1);
  assert.equal(stock.rocks.length, 1);
  const upgraded = ram(11, true);
  assert.equal(upgraded.rocks.length, 2);
  assert.ok(upgraded.effects.some(({ kind }) => kind === "rockSplit"));
  assert.ok(ram(11, true, 28).effects.some(({ kind }) => kind === "rockBreak"));
  const iao = ram(11, true, 50, true);
  assert.deepEqual(iao.rocks, [iao.rock]);
  assert.equal(ram(11, true, 50, false, 55).rocks.length, 1, "a glancing blow does not fracture the rock");
});

test("held fire follows the upgraded rate, wraps into nearby snapshots, and expires after three seconds", () => {
  const game = new Game();
  disableBaseCannons(game);
  clearAsteroids(game);
  game.addShip("a", "A", { x: WORLD_WIDTH - 60, y: 100, angle: 0 }, "red");
  game.addShip("near", "Near", { x: 100, y: 160 }, "red");
  game.addShip("far", "Far", { x: 1500, y: 160 }, "red");
  game.setInput("a", firing);

  const dt = 1 / 30;
  game.step(dt);
  const [first] = game.shotsFor("near");
  assert.ok(first.pos.x > WORLD_WIDTH - 28);
  game.step(dt);
  const [acrossSeam] = game.shotsFor("near");
  assert.equal(acrossSeam.id, first.id);
  assert.ok(acrossSeam.pos.x < 25);
  assert.deepEqual(game.shotsFor("far"), []);
  assert.deepEqual(Object.keys(acrossSeam).sort(), ["id", "pos"]);

  for (let i = 2; i < 35; i++) game.step(dt);
  assert.deepEqual(game["shots"].map((shot) => shot.id), [first.id]);
  game.step(0.2);
  assert.equal(game["shots"].length, 2);
  game.setInput("a", { ...firing, fire: false });
  game.step(1.7);
  assert.deepEqual(game["shots"].map((shot) => shot.id), ["shot-2"]);
  game.step(1.5);
  assert.deepEqual(game["shots"], []);
});

test("turn input updates the ship heading once before firing", () => {
  const game = new Game();
  clearAsteroids(game);
  // Far from every team base: a hostile shield would absorb the shot (and push the ship out).
  game.addShip("a", "A", { x: 2048, y: 2048, angle: 0 }, "red");
  game.setInput("a", { thrust: false, turn: 1, fire: true });

  game.step(1 / 30);

  const ship = game["ships"].get("a")!;
  assert.ok(Math.abs(ship.angle - 2.625 / 30) < 1e-9);
  assert.ok(game.shotsFor("a")[0].pos.y > 2048);
});

test("turret aim turns with the hull and fires on a short press between ticks", () => {
  const game = new Game();
  clearAsteroids(game);
  game.addShip("a", "A", { x: 100, y: 100, angle: 0 }, "red");

  const aiming = { ...firing, fire: false, turn: 1, aimOffset: -Math.PI / 2 } as const;
  game.setInput("a", aiming);
  game.step(1 / 30);
  assert.ok(shipOf(game, "a").angle > 0);
  const heading = shipOf(game, "a").angle;
  assert.equal(shipOf(game, "a").aimOffset, aiming.aimOffset);
  assert.deepEqual(game.shotsFor("a"), []);

  const stopTurning = { ...aiming, turn: 0 } as const;
  game.setInput("a", { ...stopTurning, fire: true });
  game.setInput("a", stopTurning);
  game.step(1 / 30);
  const [shot] = game.shotsFor("a");
  assert.ok(Math.abs(Math.atan2(shot.pos.y - 100, shot.pos.x - 100) - (heading + aiming.aimOffset)) < 1e-9);
  assert.ok(shot.pos.y < 100 - SHIP_RADIUS);
  for (let i = 0; i < 31; i++) game.step(1 / 30);
  assert.deepEqual(game["shots"].map(({ id }) => id), [shot.id]);
});

test("shots stop at the first ship, damaging opponents but not teammates", () => {
  for (const team of ["red", "blue"] as const) {
    const game = new Game();
    clearAsteroids(game);
    game.addShip("a", "A", { x: 100, y: 100, angle: 0 }, "red");
    game.addShip("target", "Target", { x: 250, y: 100 }, team);
    game.addShip("behind", "Behind", { x: 350, y: 100 }, "blue");
    game.setInput("a", firing);
    game.step(0.5);
    assert.equal(shipOf(game, "target").hp, 75);
    assert.equal(shipOf(game, "target").armor, team === "red" ? MAX_ARMOR : MAX_ARMOR - 10);
    assert.equal(shipOf(game, "a").hp, 75);
    assert.equal(shipOf(game, "behind").hp, 75);
    assert.deepEqual(game.shotsFor("a"), []);
  }
});

test("armor blocks weak hits and loses strength after penetrating hits", () => {
  const game = new Game();
  clearAsteroids(game);
  game.addShip("a", "A");
  const ship = game["ships"].get("a")!;
  const hit = (damage: number) => game["damage"](ship, damage);

  hit(ARMOR_THRESHOLD - 1);
  hit(ARMOR_THRESHOLD);
  assert.equal(ship.armor, 30);
  assert.equal(ship.armorThreshold, 5);
  assert.equal(ship.hp, 75);

  hit(15);
  assert.equal(ship.armor, 20);
  assert.equal(ship.armorThreshold, 4.5);
  hit(15);
  assert.equal(ship.armor, 9.5);
  assert.equal(ship.armorThreshold, 4.05);
  assert.equal(ship.hp, 75);
  assert.equal(shipOf(game, "a").armor, 9.5);
  assert.equal(shipOf(game, "a").armorThreshold, 4.05);

  hit(20);
  assert.equal(ship.armor, 0);
  assert.ok(Math.abs(ship.hp - 68.55) < 1e-9);
  assert.equal(shipOf(game, "a").armorThreshold, 0);
  hit(2);
  assert.ok(Math.abs(ship.hp - 66.55) < 1e-9);
});

test("armor and its threshold are restored only after respawn", () => {
  const game = new Game();
  clearAsteroids(game);
  game.addShip("a", "A");
  const ship = game["ships"].get("a")!;
  game["damage"](ship, 1000);
  assert.equal(ship.armor, 0);
  assert.equal(ship.hp, 0);
  game.step(2.9);
  assert.equal(ship.armor, 0);
  game.step(0.2);
  assert.equal(ship.armor, MAX_ARMOR);
  assert.equal(ship.armorThreshold, ARMOR_THRESHOLD);
  assert.equal(ship.hp, ship.maxHp);
});

test("a ship that starts thrusting sideways in time dodges an incoming shot", () => {
  const game = new Game();
  clearAsteroids(game);
  game.addShip("a", "A", { x: 100, y: 100, angle: 0 }, "red");
  game.addShip("target", "Target", { x: 500, y: 100, angle: Math.PI / 2 }, "blue");
  game.setInput("target", { thrust: true, turn: 0, fire: false });
  // The engine builds up gradually, so the dodge has to begin a little before the shot is fired.
  game.step(0.4);
  game.setInput("a", firing);

  game.step(0.65);
  assert.equal(shipOf(game, "target").hp, 75);
  const [shot] = game.shotsFor("target");
  assert.ok(shot.pos.x > 500);
});

test("hostile base shields and the IAO absorb shots without breaking", () => {
  const game = new Game();
  disableBaseCannons(game);
  const [iao] = game["asteroids"];
  clearAsteroids(game);
  game.addShip("a", "A", { x: redBase.x + 340, y: redBase.y, angle: Math.PI }, "blue");
  game.addShip("inside", "Inside", {}, "red");
  game.setInput("a", firing);
  game.step(0.5);
  assert.equal(shipOf(game, "inside").hp, 75);
  assert.deepEqual(game.shotsFor("a"), []);

  game.removeShip("a");
  game.addShip("a", "A", { x: 100, y: 100, angle: 0 }, "red");
  game.setInput("a", firing);
  Object.assign(iao, { pos: { x: 250, y: 100 }, vx: 0, vy: 0 });
  game["asteroids"].push(iao);
  game.step(0.5);
  assert.deepEqual(game["asteroids"], [iao]);
  assert.deepEqual(game.shotsFor("a"), []);
});

test("asteroid fragments retain speed at right angles and respawn their origin only after the last piece", () => {
  const game = new Game();
  const asteroids = game["asteroids"];
  const [, original, other] = asteroids;
  Object.assign(original, { pos: { x: 25, y: 100 }, radius: 70, origin: { radius: 70 }, vx: 20, vy: 0 });
  Object.assign(other, { pos: { x: 800, y: 100 }, radius: 70, origin: { radius: 70 }, vx: 0, vy: 0 });
  asteroids.splice(0, asteroids.length, original, other);

  const family = () => asteroids.filter((a) => a !== other);
  function shoot(asteroid: typeof original): void {
    game.removeShip("a");
    game.addShip("a", "A", { x: wrap(asteroid.pos.x - asteroid.radius - 42, WORLD_WIDTH), y: asteroid.pos.y, angle: 0 }, "red");
    game.setInput("a", firing);
    game.step(0.025);
    assert.deepEqual(game.shotsFor("a"), []);
  }

  shoot(original);
  assert.equal(family().length, 2);
  const [left, right] = family();
  for (const child of [left, right]) {
    assert.ok(Math.abs(Math.hypot(child.vx, child.vy) - 20) < 1e-9);
    assert.ok(child.vx > 0);
    assert.equal(child.origin, original.origin);
  }
  assert.ok(left.vy < 0 && right.vy > 0);
  assert.ok(Math.abs(left.vx * right.vx + left.vy * right.vy) < 1e-9);
  assert.ok(Math.abs(left.radius ** 2 + right.radius ** 2 - original.radius ** 2) < 1e-9);

  left.pos = { x: 230, y: 150 };
  right.pos = { x: 430, y: 150 };
  shoot(left);
  shoot(right);
  const pieces = family();
  assert.equal(pieces.length, 4);
  assert.ok(pieces.every((piece) => piece.radius >= 25));
  for (const [i, piece] of pieces.entries()) {
    piece.pos = { x: 160 + i * 170, y: 400 };
    shoot(piece);
    if (i < pieces.length - 1) assert.equal(family().length, pieces.length - i - 1);
  }

  assert.equal(family().length, 1);
  const [respawn] = family();
  assert.equal(respawn.radius, original.radius);
  assert.equal(respawn.origin, original.origin);
  assert.notEqual(respawn.id, original.id);
  assert.ok(Math.hypot(respawn.vx, respawn.vy) <= 24);
  assert.equal(respawn.pos.y % 256, 128);
  assert.equal(respawn.pos.x % 256, respawn.pos.y % 512 === 128 ? 128 : 0);
  for (const base of TEAM_BASES) {
    const dx = wrapDelta(respawn.pos.x - base.x, WORLD_WIDTH);
    const dy = wrapDelta(respawn.pos.y - base.y, WORLD_HEIGHT);
    assert.ok(Math.hypot(dx, dy) >= TEAM_BASE_RADIUS + respawn.radius + 96);
  }
});

test("team counts include players outside the viewport and drop empty teams", () => {
  const game = new Game();
  game.addShip("a", "A", { x: 0, y: 0 }, "red");
  game.addShip("b", "B", { x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2 }, "red");
  game.addShip("c", "C", { x: WORLD_WIDTH / 2, y: 0 }, "blue");
  assert.equal(game.snapshotFor("a").length, 1);
  assert.deepEqual(game.teamCounts(), { red: 2, blue: 1 });
  game.removeShip("c");
  assert.deepEqual(game.teamCounts(), { red: 2 });
});

test("teammates join at non-overlapping positions inside their own shield, waiting if full", () => {
  const game = new Game();
  clearAsteroids(game);
  const spawned = [];
  for (let i = 0; i < 100; i++) {
    const id = String(i);
    game.addShip(id, "Pilot", {}, "red");
    const ship = shipOf(game, id);
    if (ship.hp === 0) {
      assert.ok(spawned.length > 1);
      assert.equal(game.respawnIn(id), 0);
      game.removeShip("0");
      game.step(1 / 30);
      assert.equal(shipOf(game, id).hp, 75);
      assert.deepEqual(shipOf(game, id).pos, spawned[0]);
      return;
    }
    const { pos } = ship;
    assert.ok(Math.hypot(pos.x - redBase.x, pos.y - redBase.y) + SHIP_RADIUS <= TEAM_BASE_RADIUS);
    for (const other of spawned) assert.ok(Math.hypot(pos.x - other.x, pos.y - other.y) >= 2 * SHIP_RADIUS);
    spawned.push(pos);
  }
  assert.fail("expected the shield to run out of spawn spots");
});

test("players start at rank ten and spend skillpoints on uncapped upgrades in their own base", () => {
  const game = new Game();
  clearAsteroids(game);
  game.addShip("pilot", "Pilot", {}, "red");

  assert.deepEqual(game.progressionFor("pilot"), {
    skillPoints: 6,
    asteroidPoints: 0,
    upgrades: {
      hull: 10, engine: 10, handling: 10, speed: 10, fireRate: 10, shotDamage: 10,
      boostDuration: 10, boostSpeed: 10, boostRecharge: 10,
      cannonPattern: 0, laserIntensity: 0, laserRange: 0,
    },
    inBase: true,
    weapon: "cannon",
    cannonMode: "single",
    hits: 0,
    missiles: 10,
    boostCharge: 1,
    allAttributesBoostRemaining: 0,
  });
  const ship = game["ships"].get("pilot")!;
  assert.equal(ship.maxHp, 75);
  assert.equal(ship.hp, 75);
  for (let rank = 0; rank < 6; rank++) assert.equal(game.upgrade("pilot", "hull"), undefined);
  assert.equal(ship.maxHp, 105);
  assert.equal(ship.hp, 105);
  assert.equal(game.progressionFor("pilot")?.skillPoints, 0);
  assert.equal(game.progressionFor("pilot")?.upgrades.hull, 16, "rank 10 plus six upgrades");
  assert.equal(game.upgrade("pilot", "hull"), "no-points");
});

test("shot damage and fire rate upgrades affect shots", () => {
  const game = new Game();
  clearAsteroids(game);
  game.addShip("pilot", "Pilot", { angle: 0 }, "red");
  game.addShip("target", "Target", { x: redBase.x + 600, y: redBase.y }, "blue");
  assert.equal(game.upgrade("pilot", "shotDamage"), undefined);
  // Weapons are offline inside the home base, so fire from just outside it.
  game["ships"].get("pilot")!.x = redBase.x + 300;
  game.setInput("pilot", firing);
  game.step(0.5);
  assert.equal(shipOf(game, "target").armor, 19);
  assert.equal(shipOf(game, "target").hp, 75);

  const rapid = new Game();
  clearAsteroids(rapid);
  rapid.addShip("pilot", "Pilot", { angle: 0 }, "red");
  assert.equal(rapid.upgrade("pilot", "fireRate"), undefined);
  rapid["ships"].get("pilot")!.x = redBase.x + 300;
  rapid.setInput("pilot", firing);
  rapid.step(0.6);
  assert.equal(rapid["shots"].length, 1);
  rapid.step(0.7);
  assert.equal(rapid["shots"].length, 2);
});

test("players cannot use the upgrade menu outside their own base", () => {
  const game = new Game();
  clearAsteroids(game);
  game.addShip("pilot", "Pilot", {}, "red");
  const ship = game["ships"].get("pilot")!;
  ship.x = redBase.x + TEAM_BASE_RADIUS;

  assert.equal(game.progressionFor("pilot")?.inBase, false);
  assert.equal(game.upgrade("pilot", "engine"), "outside-base");
  assert.equal(game.upgradeAll("pilot", "engine"), "outside-base");
  assert.equal(game.refund("pilot", "hull"), "outside-base");
  assert.equal(game.refundAll("pilot", "hull"), "outside-base");
  assert.equal(game.progressionFor("pilot")?.skillPoints, 6);
});

test("players refund one rank for one skillpoint while inside their own base", () => {
  const game = new Game();
  clearAsteroids(game);
  game.addShip("pilot", "Pilot", {}, "red");

  const ship = game["ships"].get("pilot")!;
  assert.equal(game.refund("pilot", "hull"), undefined);
  assert.equal(ship.maxHp, 70);
  assert.equal(ship.hp, 70);
  for (let rank = 0; rank < 9; rank++) assert.equal(game.refund("pilot", "hull"), undefined);
  assert.equal(game.progressionFor("pilot")?.upgrades.hull, 0);
  assert.equal(ship.maxHp, 25);
  assert.equal(game.refund("pilot", "hull"), "no-rank");
  assert.equal(game.progressionFor("pilot")?.skillPoints, 16);

  assert.equal(game.upgrade("pilot", "hull"), undefined);
  assert.equal(game.refund("pilot", "hull"), undefined);
  assert.equal(ship.maxHp, 25);
  assert.equal(ship.hp, 25);
  assert.equal(game.refund("pilot", "hull"), "no-rank");
});

test("bulk upgrade spends every available skillpoint on one attribute", () => {
  const game = new Game();
  clearAsteroids(game);
  game.addShip("pilot", "Pilot", {}, "red");
  const ship = game["ships"].get("pilot")!;

  assert.equal(game.upgradeAll("pilot", "engine"), undefined);
  assert.equal(ship.upgrades.engine, 16);
  assert.equal(game.progressionFor("pilot")?.skillPoints, 0);
  assert.equal(game.upgradeAll("pilot", "engine"), "no-points");

  const hullGame = new Game();
  clearAsteroids(hullGame);
  hullGame.addShip("pilot", "Pilot", {}, "red");
  const hullShip = hullGame["ships"].get("pilot")!;
  assert.equal(hullGame.upgradeAll("pilot", "hull"), undefined);
  assert.equal(hullShip.upgrades.hull, 16);
  assert.equal(hullShip.maxHp, 105);
  assert.equal(hullShip.hp, 105);
});

test("bulk refund returns all ranks of one attribute as skillpoints", () => {
  const game = new Game();
  clearAsteroids(game);
  game.addShip("pilot", "Pilot", {}, "red");
  const ship = game["ships"].get("pilot")!;

  assert.equal(game.refundAll("pilot", "hull"), undefined);
  assert.equal(ship.upgrades.hull, 0);
  assert.equal(ship.maxHp, 25);
  assert.equal(ship.hp, 25);
  assert.equal(game.progressionFor("pilot")?.skillPoints, 16);
  assert.equal(game.refundAll("pilot", "hull"), "no-rank");
});

test("engine, handling, and top-speed ranks affect ship movement", () => {
  const game = new Game();
  clearAsteroids(game);
  game.addShip("pilot", "Pilot", { angle: 0 }, "red");
  let ship = game["ships"].get("pilot")!;

  game.setInput("pilot", { thrust: true, turn: 1, fire: false });
  game.step(1 / 120);
  const dt = 1 / 120;
  const throttle = nextThrottle(0, true, dt);
  assert.ok(Math.abs(ship.vx - 300 * throttle * dt * Math.cos(2.625 * dt) * (1 - 0.4 * dt)) < 1e-9);
  assert.ok(Math.abs(ship.angle - 2.625 * dt) < 1e-9);

  game.setInput("pilot", { thrust: false, turn: 0, fire: false });
  ship.vx = 700;
  ship.vy = 0;
  game.step(dt);
  assert.ok(Math.abs(Math.hypot(ship.vx, ship.vy) - 375) < 1e-9);

  assert.equal(game.upgrade("pilot", "engine"), undefined);
  assert.equal(game.upgrade("pilot", "handling"), undefined);
  assert.equal(game.upgrade("pilot", "speed"), undefined);

  ship.vx = 0;
  ship.vy = 0;
  ship.angle = 0;
  ship.throttle = 0;
  game.setInput("pilot", { thrust: true, turn: 1, fire: false });
  game.step(1 / 120);
  assert.ok(Math.abs(ship.vx - 320 * throttle * dt * Math.cos(2.8 * dt) * (1 - 0.4 * dt)) < 1e-9);
  assert.ok(Math.abs(ship.angle - 2.8 * dt) < 1e-9);

  game.setInput("pilot", { thrust: false, turn: 0, fire: false });
  ship.vx = 700;
  ship.vy = 0;
  game.step(dt);
  assert.ok(Math.abs(Math.hypot(ship.vx, ship.vy) - 400) < 1e-9);
});

test("enemy ships reflect elastically while teammates can cross the shield both ways", () => {
  const game = new Game();
  clearAsteroids(game);
  const reach = TEAM_BASE_RADIUS + SHIP_RADIUS;
  game.addShip("enemy", "Enemy", { x: redBase.x + reach, y: redBase.y, vx: -300, vy: 100 }, "blue");
  game.addShip("entering", "Entering", { x: redBase.x - reach - 1, y: redBase.y, vx: 300 }, "red");
  game.addShip("leaving", "Leaving", { x: redBase.x, y: redBase.y + TEAM_BASE_RADIUS - 1, vy: 300 }, "red");

  const dt = 1 / 120;
  game.step(dt);
  const enemy = game["ships"].get("enemy")!;
  const drag = 1 - 0.4 * dt;
  assert.ok(Math.abs(enemy.vx - 300 * drag) < 1e-9);
  assert.ok(Math.abs(enemy.vy - 100 * drag) < 1e-9);
  assert.ok(Math.hypot(enemy.x - redBase.x, enemy.y - redBase.y) >= reach);
  assert.equal(enemy.hp, 75);
  assert.ok(shipOf(game, "entering").pos.x > redBase.x - reach);
  assert.ok(shipOf(game, "leaving").pos.y > redBase.y + TEAM_BASE_RADIUS);
});

test("a glancing ship bounces even if both ends of its movement would be outside the shield", () => {
  const game = new Game();
  clearAsteroids(game);
  const reach = TEAM_BASE_RADIUS + SHIP_RADIUS;
  game.addShip("enemy", "Enemy", { x: redBase.x - 2, y: redBase.y + reach - 0.005, vx: 500 }, "blue");
  game.step(1 / 120);
  const enemy = game["ships"].get("enemy")!;
  assert.ok(enemy.vy > 0);
  assert.ok(Math.hypot(enemy.x - redBase.x, enemy.y - redBase.y) >= reach);
});

test("asteroids start outside every shield and rebound without losing speed", () => {
  const game = new Game();
  const asteroids = game["asteroids"];
  for (const { pos, radius } of asteroids) {
    for (const base of TEAM_BASES) {
      const dx = wrapDelta(pos.x - base.x, WORLD_WIDTH);
      const dy = wrapDelta(pos.y - base.y, WORLD_HEIGHT);
      assert.ok(Math.hypot(dx, dy) >= TEAM_BASE_RADIUS + radius);
    }
  }

  asteroids.length = 1;
  const asteroid = asteroids[0];
  const reach = TEAM_BASE_RADIUS + asteroid.radius;
  asteroid.pos = { x: redBase.x + reach + 0.1, y: redBase.y };
  asteroid.vx = -20;
  asteroid.vy = 10;
  game.step(1 / 120);
  assert.ok(asteroid.vx > 0);
  assert.ok(Math.abs(Math.hypot(asteroid.vx, asteroid.vy) - Math.hypot(20, 10)) < 1e-9);
  assert.ok(Math.hypot(asteroid.pos.x - redBase.x, asteroid.pos.y - redBase.y) >= reach);
});

test("a ship flying past the world edge reappears on the opposite side", () => {
  const game = new Game();
  clearAsteroids(game);
  game.addShip("a", "A", { x: 100, y: 100, angle: 0 });
  game.setInput("a", { thrust: true, turn: 0, fire: false });
  const startX = shipOf(game, "a").pos.x;
  let wrapped = false;
  let prevX = startX;
  for (let i = 0; i < 30 * 120 && !wrapped; i++) {
    game.step(1 / 30);
    const { pos } = shipOf(game, "a");
    assert.ok(pos.x >= 0 && pos.x < WORLD_WIDTH);
    if (Math.abs(pos.x - prevX) > WORLD_WIDTH / 2) wrapped = true;
    prevX = pos.x;
  }
  assert.ok(wrapped, "ship never crossed the world edge");
});

test("ship snapshots include velocity for client engine effects", () => {
  const game = new Game();
  game.addShip("a", "A");
  assert.deepEqual(shipOf(game, "a").velocity, { x: 0, y: 0 });

  game.setInput("a", { thrust: true, turn: 0, fire: false });
  game.step(1 / 30);

  const velocity = shipOf(game, "a").velocity;
  assert.ok(Math.hypot(velocity.x, velocity.y) > 0);
});

test("ships near opposite edges see each other across the seam", () => {
  const game = new Game();
  game.addShip("a", "A");
  game.addShip("b", "B");
  const ships = (game as any).ships;
  ships.get("a").x = 10;
  ships.get("a").y = 100;
  ships.get("b").x = WORLD_WIDTH - 10;
  ships.get("b").y = 100;
  assert.deepEqual(game.snapshotFor("a").map((s) => s.id).sort(), ["a", "b"]);
});

test("distant ships are not included in a snapshot", () => {
  const game = new Game();
  game.addShip("a", "A");
  game.addShip("b", "B");
  const ships = (game as any).ships;
  ships.get("a").x = 0;
  ships.get("a").y = 0;
  ships.get("b").x = WORLD_WIDTH / 2;
  ships.get("b").y = WORLD_WIDTH / 2;
  assert.deepEqual(game.snapshotFor("a").map((s) => s.id), ["a"]);
});

const hpOf = (game: Game, id: string, viewer = id) => game.snapshotFor(viewer).find((s) => s.id === id)?.hp;

test("damage grows linearly from nose (5) through side (15) to rear (30)", () => {
  assert.equal(hullDamage(0), 5);
  assert.equal(hullDamage(Math.PI / 2), 15);
  assert.equal(hullDamage(Math.PI), 30);
  assert.equal(hullDamage(Math.PI / 4), 10);
});

test("ramming armor takes less damage on the nose than the rear, and momentum is conserved", () => {
  const game = new Game();
  clearAsteroids(game);
  // a rams b from behind: a's nose meets b's tail; both face +x.
  game.addShip("a", "A", { x: 500, y: 500, angle: 0, vx: 200 });
  game.addShip("b", "B", { x: 500 + 2 * SHIP_RADIUS + 1, y: 500, angle: 0 }, "red");
  game.step(1 / 30);
  const a = shipOf(game, "a");
  const b = shipOf(game, "b");
  assert.equal(a.armor, MAX_ARMOR, "nose impact should be below the armor threshold");
  assert.ok(b.armor < a.armor, "rear impact should damage armor");
  const ships = (game as any).ships;
  const momentum = ships.get("a").vx + ships.get("b").vx;
  assert.ok(Math.abs(momentum - 200) < 10, `momentum ${momentum}`);
  assert.ok(ships.get("b").vx > ships.get("a").vx, "b should be knocked ahead of a");
});

test("fast head-on ships bounce instead of passing through each other", () => {
  const game = new Game();
  clearAsteroids(game);
  game.addShip("a", "A", { x: 500, y: 500, angle: 0, vx: 500 });
  game.addShip("b", "B", { x: 500 + 2 * SHIP_RADIUS + 28, y: 500, angle: Math.PI, vx: -500 });
  const ships = (game as any).ships;
  for (let i = 0; i < 30; i++) {
    game.step(1 / 30);
    assert.ok(ships.get("a").x < ships.get("b").x, `ships swapped order at tick ${i}`);
  }
});

test("a destroyed ship is hidden from others and respawns with full hp after a delay", () => {
  const game = new Game();
  clearAsteroids(game);
  game.addShip("a", "A", { x: 500, y: 500, angle: 0, vx: 300 });
  game.addShip("b", "B", { x: 500 + 2 * SHIP_RADIUS + 1, y: 500, angle: 0 }, "red");
  Object.assign(game["ships"].get("b")!, { hp: 1, armor: 0 });
  game.step(1 / 30);
  assert.equal(hpOf(game, "b"), 0);
  assert.equal(game.respawnIn("b"), 3);
  assert.equal(hpOf(game, "b", "a"), undefined);
  game.addShip("teammate", "Teammate", {}, "red");
  for (let i = 0; i < 30 * 3 + 2; i++) game.step(1 / 30);
  assert.equal(hpOf(game, "b"), 75);
  assert.equal(game.respawnIn("b"), undefined);
  assert.equal(shipOf(game, "b").team, "red");
  const { pos } = shipOf(game, "b");
  const teammate = shipOf(game, "teammate").pos;
  assert.ok(Math.hypot(pos.x - redBase.x, pos.y - redBase.y) + SHIP_RADIUS <= TEAM_BASE_RADIUS);
  assert.ok(Math.hypot(pos.x - teammate.x, pos.y - teammate.y) >= 2 * SHIP_RADIUS);
});

test("teammates bounce without damaging each other and their colors are visible", () => {
  const game = new Game();
  clearAsteroids(game);
  game.addShip("a", "A", { x: 500, y: 500, angle: 0, vx: 200 }, "blue");
  game.addShip("b", "B", { x: 500 + 2 * SHIP_RADIUS + 1, y: 500, angle: 0 }, "blue");
  game.step(1 / 30);
  const ships = game.snapshotFor("a");
  assert.deepEqual(ships.map((ship) => [ship.team, ship.hp]), [["blue", 75], ["blue", 75]]);
  assert.ok((game as any).ships.get("b").vx > 0, "teammates still collide");
});

test("the arena has a random number of slow or stationary rotating asteroids", () => {
  const game = new Game();
  const asteroids = game["asteroids"];
  const averageCount = (WORLD_WIDTH * WORLD_HEIGHT) / (500 * 500);
  assert.ok(asteroids.length >= Math.floor(averageCount * 0.8) && asteroids.length <= Math.ceil(averageCount * 1.2));
  assert.equal(asteroids.filter((asteroid) => asteroid.indomitable).length, 1);
  for (const asteroid of asteroids) {
    assert.ok(asteroid.radius >= 28 && asteroid.radius <= 70);
    if (asteroid.indomitable) assert.ok(Math.hypot(asteroid.vx, asteroid.vy) > 24);
    else assert.ok(Math.hypot(asteroid.vx, asteroid.vy) <= 24);
    assert.ok(Math.abs(asteroid.rotationSpeed) >= 0.15);
  }

  const rotatingAsteroid = asteroids.find((asteroid) => !asteroid.indomitable)!;
  const initialAngle = rotatingAsteroid.angle;
  rotatingAsteroid.rotationSpeed = 0.5;
  game.step(0.2);
  assert.ok(Math.abs(rotatingAsteroid.angle - initialAngle - 0.1) < 1e-10);
  const iao = asteroids.find((asteroid) => asteroid.indomitable)!;
  assert.ok(Math.abs(Math.hypot(iao.vx, iao.vy) - 180) < 1e-9);
});

test("asteroids are included in nearby snapshots across the world seam", () => {
  const game = new Game();
  game.addShip("a", "A");
  const internals = game as any;
  const ship = internals.ships.get("a");
  ship.x = 1;
  ship.y = 1;
  const asteroids = game["asteroids"];
  for (const asteroid of asteroids) {
    asteroid.pos.x = WORLD_WIDTH / 2;
    asteroid.pos.y = WORLD_WIDTH / 2;
  }
  const iao = asteroids.find((object) => object.indomitable)!;
  const asteroid = asteroids.find((object) => !object.indomitable)!;
  asteroid.pos.x = WORLD_WIDTH - 10;
  asteroid.pos.y = 20;

  assert.deepEqual(game.asteroidsFor("a").map((object) => object.id), [iao.id, asteroid.id]);
  assert.deepEqual(game.asteroidsFor("missing"), []);
});

test("the IAO keeps its speed in asteroid collisions using 0.2 restitution", () => {
  const game = new Game();
  const asteroids = game["asteroids"];
  const iao = asteroids.find((asteroid) => asteroid.indomitable)!;
  const other = asteroids.find((asteroid) => !asteroid.indomitable)!;
  asteroids.length = 2;
  iao.pos = { x: WORLD_WIDTH / 2 - 30, y: WORLD_HEIGHT / 2 };
  other.pos = { x: WORLD_WIDTH / 2 + 29, y: WORLD_HEIGHT / 2 };
  iao.radius = 30;
  other.radius = 30;
  iao.vx = 180;
  iao.vy = 0;
  other.vx = 0;
  other.vy = 0;

  game.step(1 / 120);

  assert.equal(iao.vx, 180);
  assert.equal(iao.vy, 0);
  assert.ok(Math.abs(other.vx - 216) < 1e-9, "other asteroid should rebound with restitution 0.2");
});

test("when two IAOs collide, one merges into the other, adding half its radius and velocity", () => {
  const game = new Game();
  const iao = game["asteroids"].find((asteroid) => asteroid.indomitable)!;
  const otherIao = game["createAsteroid"]({ radius: 40 }, { x: 1050, y: 1000 }, true);
  game["asteroids"].splice(0, game["asteroids"].length, iao, otherIao);
  Object.assign(iao, {
    pos: { x: 1000, y: 1000 },
    radius: 40,
    vx: 100,
    vy: 20,
  });
  Object.assign(otherIao, { radius: 40, vx: 40, vy: 60 });

  game["collideAsteroids"]();

  assert.deepEqual(game["asteroids"], [iao]);
  assert.equal(iao.radius, 60);
  assert.equal(iao.vx, 120);
  assert.equal(iao.vy, 50);
  assert.deepEqual(iao.pos, { x: 1025, y: 1000 });
});

test("the IAO faces the closest living player without changing velocity", () => {
  const game = new Game();
  const asteroids = game["asteroids"];
  const iao = asteroids.find((asteroid) => asteroid.indomitable)!;
  asteroids.splice(0, asteroids.length, iao);
  iao.pos = { x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2 };
  iao.vx = 60;
  iao.vy = 80;
  game.addShip("near", "Near", { x: iao.pos.x - 120, y: iao.pos.y + 160 });
  game.addShip("far", "Far", { x: iao.pos.x + 220, y: iao.pos.y });

  game.step(1 / 120);

  const near = (game as any).ships.get("near");
  assert.ok(Math.abs(iao.angle - Math.atan2(near.y - iao.pos.y, near.x - iao.pos.x)) < 1e-9);
  assert.equal(iao.vx, 60);
  assert.equal(iao.vy, 80);
});

test("the IAO retargets the closest player after an asteroid collision", () => {
  const game = new Game();
  const asteroids = game["asteroids"];
  const iao = asteroids.find((asteroid) => asteroid.indomitable)!;
  const other = asteroids.find((asteroid) => !asteroid.indomitable)!;
  asteroids.splice(0, asteroids.length, iao, other);
  iao.pos = { x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2 };
  other.pos = { x: iao.pos.x + 59, y: iao.pos.y };
  iao.radius = 30;
  other.radius = 30;
  iao.vx = 180;
  iao.vy = 0;
  other.vx = 0;
  other.vy = 0;
  game.addShip("target", "Target", { x: iao.pos.x, y: iao.pos.y + 200 });

  game["collideAsteroids"]();

  // The rocks are pushed apart by half a unit before the IAO is aimed, so the heading is only approximately straight down.
  assert.ok(Math.abs(iao.angle - Math.PI / 2) < 0.01);
  assert.ok(Math.abs(iao.vx) < 1);
  assert.ok(Math.abs(iao.vy - 180) < 0.01);
});

test("shooting the IAO retargets it toward the closest player", () => {
  const game = new Game();
  const asteroids = game["asteroids"];
  const iao = asteroids.find((asteroid) => asteroid.indomitable)!;
  asteroids.splice(0, asteroids.length, iao);
  iao.pos = { x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2 };
  iao.vx = 180;
  iao.vy = 0;
  game.addShip("shooter", "Shooter", { x: iao.pos.x + 300, y: iao.pos.y });
  game.addShip("target", "Target", { x: iao.pos.x, y: iao.pos.y + 120 });
  game["shots"].push({
    id: "test-shot",
    ownerId: "shooter",
    team: "red",
    pos: { ...iao.pos },
    vx: 0,
    vy: 0,
    damage: 5,
    remaining: 1,
  });

  game["moveShots"](1 / 120);

  assert.ok(Math.abs(iao.angle - Math.PI / 2) < 1e-9);
  assert.ok(Math.abs(iao.vx) < 1e-9);
  assert.ok(Math.abs(iao.vy - 180) < 1e-9);
});

test("the IAO keeps its speed in ship collisions using 0.2 restitution", () => {
  const game = new Game();
  const asteroids = game["asteroids"];
  const iao = asteroids.find((asteroid) => asteroid.indomitable)!;
  asteroids.length = 1;
  iao.pos = { x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2 };
  iao.radius = 30;
  iao.vx = 180;
  iao.vy = 0;
  game.addShip("a", "A", {
    x: iao.pos.x - iao.radius - SHIP_RADIUS + 1,
    y: iao.pos.y,
    angle: 0,
    vx: 300,
  });

  game.step(1 / 120);

  const ship = (game as any).ships.get("a");
  assert.equal(iao.vx, -180);
  assert.equal(iao.vy, 0);
  // The impact uses the velocities before the IAO turns toward the ship: closing speed 120, rebound at restitution 0.2.
  assert.ok(Math.abs(ship.vx - 156.2) < 1e-9, "ship rebound should use restitution 0.2");
});

test("asteroids collide elastically and separate without overlapping", () => {
  const game = new Game();
  const asteroids = game["asteroids"];
  const [a, b] = asteroids.filter((asteroid) => !asteroid.indomitable);
  asteroids.splice(0, asteroids.length, a, b);
  a.pos = { x: WORLD_WIDTH / 2 - 50, y: WORLD_HEIGHT / 2 };
  b.pos = { x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2 };
  a.radius = 30;
  b.radius = 30;
  a.vx = 12;
  a.vy = 0;
  b.vx = -12;
  b.vy = 0;

  game.step(1 / 120);

  assert.ok(Math.abs(a.vx + 12) < 1e-9);
  assert.ok(Math.abs(b.vx - 12) < 1e-9);
  assert.ok(Math.abs(a.vx + b.vx) < 1e-9, "total momentum should be conserved");
  assert.ok(Math.abs(a.vx ** 2 + b.vx ** 2 - 2 * 12 ** 2) < 1e-9, "kinetic energy should be conserved");
  assert.ok(Math.abs(wrapDelta(b.pos.x - a.pos.x, WORLD_WIDTH)) >= a.radius + b.radius - 1e-9);
});

test("asteroid collisions cannot push an asteroid through a team shield", () => {
  const game = new Game();
  const asteroids = game["asteroids"];
  const [inner, outer] = asteroids.filter((asteroid) => !asteroid.indomitable);
  asteroids.splice(0, asteroids.length, inner, outer);
  const radius = 30;
  const reach = TEAM_BASE_RADIUS + radius;
  Object.assign(inner, { pos: { x: redBase.x + reach + 1, y: redBase.y }, radius, vx: 0, vy: 0 });
  Object.assign(outer, { pos: { x: redBase.x + reach + 51, y: redBase.y }, radius, vx: -20, vy: 0 });

  game.step(1 / 120);

  assert.ok(inner.pos.x - redBase.x >= reach);
  assert.ok(Math.abs(inner.vx - 20) < 1e-9);
});

test("a ship rebounds from a weak asteroid impact without taking armor damage", () => {
  const game = new Game();
  game.addShip("a", "A");
  const internals = game as any;
  const ship = internals.ships.get("a");
  const asteroids = game["asteroids"];
  const asteroid = asteroids.find((object) => !object.indomitable)!;
  asteroids.splice(0, asteroids.length, asteroid);
  asteroid.pos.x = 2000;
  asteroid.pos.y = 2000;
  asteroid.radius = 50;
  asteroid.vx = 0;
  asteroid.vy = 0;
  ship.x = asteroid.pos.x - asteroid.radius - SHIP_RADIUS - 1;
  ship.y = asteroid.pos.y;
  ship.angle = 0;
  ship.vx = 100;
  ship.vy = 0;

  game.step(0.1);

  assert.ok(wrapDelta(ship.x - asteroid.pos.x, WORLD_WIDTH) <= -(asteroid.radius + SHIP_RADIUS));
  assert.ok(ship.vx < 0, "ship should rebound away from the asteroid");
  assert.equal(ship.armor, MAX_ARMOR, "armor blocks the weak impact");
  assert.equal(ship.hp, 75);
});

test("a destroyed ship explodes for everyone nearby, for a few seconds, without affecting anything else", () => {
  const game = new Game();
  disableBaseCannons(game);
  clearAsteroids(game);
  game.addShip("rammer", "Rammer", { x: 500, y: 500, angle: 0, vx: 300 }, "blue");
  game.addShip("victim", "Victim", { x: 500 + 2 * SHIP_RADIUS + 1, y: 500, angle: 0 }, "red");
  game.addShip("bystander", "Bystander", { x: 600, y: 750, angle: 0 }, "green");
  game.addShip("faraway", "Faraway", { x: 3000, y: 3000, angle: 0 }, "pink");
  Object.assign(game["ships"].get("victim")!, { hp: 1, armor: 0 });
  const bystander = (game as any).ships.get("bystander");
  const before = { x: bystander.x, y: bystander.y, vx: bystander.vx, vy: bystander.vy };

  game.step(1 / 30);

  const seen = game.explosionsFor("bystander");
  assert.equal(seen.length, 1);
  assert.equal(seen[0].team, "red");
  assert.equal(seen[0].kind, "ship");
  assert.ok(seen[0].age >= 0 && seen[0].age < 100);
  assert.ok(Math.hypot(seen[0].pos.x - 500 - 2 * SHIP_RADIUS, seen[0].pos.y - 500) < SHIP_RADIUS * 2);
  assert.equal(game.explosionsFor("victim").length, 1, "the destroyed player sees it too");
  assert.equal(game.explosionsFor("faraway").length, 0, "players far away are not told");

  for (let i = 0; i < (EXPLOSION_DURATION_MS.ship / 1000) * 30 - 2; i++) game.step(1 / 30);
  assert.equal(game.explosionsFor("bystander").length, 1, "still running just before the end");
  assert.ok(game.explosionsFor("bystander")[0].age > EXPLOSION_DURATION_MS.ship - 200);
  for (let i = 0; i < 10; i++) game.step(1 / 30);
  assert.equal(game.explosionsFor("bystander").length, 0, "gone once the duration has passed");

  assert.deepEqual({ x: bystander.x, y: bystander.y, vx: bystander.vx, vy: bystander.vy }, before);
  assert.equal(bystander.hp, 75);
});

test("a ship hit again after it was destroyed does not explode twice", () => {
  const game = new Game();
  clearAsteroids(game);
  game.addShip("a", "A", { x: 500, y: 500, angle: 0 }, "red");
  const internals = game as any;
  internals.damage(internals.ships.get("a"), 1000);
  internals.damage(internals.ships.get("a"), 1000);
  assert.equal(game.explosionsFor("a").length, 1);
  assert.equal(internals.ships.get("a").hp, 0);
});

/** One stationary asteroid at (1000, 500) and a shooter close enough to hit it with its first shot. */
function shootAsteroid(radius: number, indomitable = false) {
  const game = new Game();
  disableBaseCannons(game);
  const asteroids = game["asteroids"];
  const target = indomitable ? asteroids[0] : asteroids[1];
  Object.assign(target, { pos: { x: 1000, y: 500 }, radius, origin: { radius }, vx: 0, vy: 0 });
  asteroids.splice(0, asteroids.length, target);
  game.addShip("a", "A", { x: 1000 - radius - 42, y: 500, angle: 0 }, "red");
  game.addShip("faraway", "Faraway", { x: 3000, y: 3000 }, "pink");
  game.setInput("a", firing);
  game.step(0.025);
  game.setInput("a", idle);
  return { game, target };
}

function runFor(game: Game, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 30); i++) game.step(1 / 30);
}

test("a shot that splits an asteroid makes a small burst where it hit, visible only nearby", () => {
  const { game, target } = shootAsteroid(60);
  assert.equal(game.progressionFor("a")?.asteroidPoints, 0, "splitting a rock is not a destruction point");
  assert.equal(game["asteroids"].length, 2, "the rock split into two fragments");
  assert.ok(!game["asteroids"].includes(target));
  const [burst, ...others] = game.explosionsFor("a");
  assert.equal(others.length, 0);
  assert.equal(burst.kind, "rockSplit");
  assert.equal(burst.size, 60);
  assert.equal(burst.team, null);
  const fromCenter = Math.hypot(burst.pos.x - 1000, burst.pos.y - 500);
  assert.ok(fromCenter >= 59 && fromCenter < 72 && burst.pos.x < 1000, "on the side the shot came from");
  assert.equal(game.explosionsFor("faraway").length, 0);

  runFor(game, 0.9);
  assert.equal(game.explosionsFor("a").length, 1, "still running at 0.9 s");
  runFor(game, 0.2);
  assert.equal(game.explosionsFor("a").length, 0, "over after 1 s");
});

test("a shot that removes a small asteroid makes a fuller burst on the rock, lasting 1.5 s", () => {
  const { game } = shootAsteroid(34);
  assert.equal(game.progressionFor("a")?.asteroidPoints, 1);
  assert.equal(game.progressionFor("faraway")?.asteroidPoints, 0, "the shooter alone gets the point");
  const [burst] = game.explosionsFor("a");
  assert.equal(burst.kind, "rockBreak");
  assert.equal(burst.size, 34);
  assert.ok(Math.hypot(burst.pos.x - 1000, burst.pos.y - 500) < 1, "centered on the rock");
  runFor(game, 1.4);
  assert.equal(game.explosionsFor("a").length, 1);
  runFor(game, 0.2);
  assert.equal(game.explosionsFor("a").length, 0);
});

test("destroying an ordinary asteroid can drop an upgrade", () => {
  const game = new Game();
  const rock = game["asteroids"].find((asteroid) => !asteroid.indomitable)!;
  game["asteroids"].splice(0, game["asteroids"].length, rock);
  Object.assign(rock, { pos: { x: 1000, y: 500 }, radius: 24, origin: { radius: 24 } });
  game.addShip("a", "A", { x: 900, y: 500 }, "red");
  const shot = {
    id: "test-shot",
    ownerId: "a",
    team: "red",
    pos: { x: 976, y: 500 },
    vx: 1,
    vy: 0,
    damage: 5,
    remaining: 1,
  };
  const originalRandom = Math.random;
  const randomValues = [0.1, 0.8];
  Math.random = () => randomValues.shift() ?? 0.5;
  try {
    game["hitAsteroid"](0, shot.vx, shot.vy, { x: 980, y: 500 }, shot.ownerId);
  } finally {
    Math.random = originalRandom;
  }

  assert.equal(game["upgradeDrops"].length, 1);
  assert.equal(game["upgradeDrops"][0].kind, "attribute");
  assert.deepEqual(game["upgradeDrops"][0].pos, { x: 1000, y: 500 });
  assert.equal(game.upgradeDropsFor("a").length, 1);
  assert.equal(game.progressionFor("a")?.asteroidPoints, 1);
});

test("collecting an upgrade adjusts two different attributes without spending skill points", () => {
  const game = new Game();
  disableBaseCannons(game);
  clearAsteroids(game);
  game.addShip("a", "A", { x: 2000, y: 2000 }, "red");
  game["upgradeDrops"].push({
    id: "upgrade-test",
    pos: { x: 2048, y: 2000 },
    radius: 18,
    angle: 0,
    kind: "attribute",
  });
  const originalRandom = Math.random;
  Math.random = () => 0.5;
  try {
    game.step(1 / 120);
  } finally {
    Math.random = originalRandom;
  }

  const progression = game.progressionFor("a")!;
  assert.equal(progression.upgrades.fireRate, 9);
  assert.equal(progression.upgrades.laserIntensity, 2);
  assert.equal(progression.cannonMode, "single");
  assert.equal(progression.skillPoints, 6);
  assert.equal(game["upgradeDrops"].length, 0);
});

test("collecting an armor pickup restores 10 armor and increases max armor by any overflow", () => {
  for (const [startingArmor, expectedArmor, expectedMaxArmor] of [
    [8, 18, MAX_ARMOR],
    [27, MAX_ARMOR, MAX_ARMOR + 7],
    [MAX_ARMOR, MAX_ARMOR, MAX_ARMOR + 10],
  ]) {
    const game = new Game();
    disableBaseCannons(game);
    clearAsteroids(game);
    game.addShip("a", "A", { x: 2000, y: 2000 }, "red");
    const ship = game["ships"].get("a")!;
    ship.x = 2000;
    ship.y = 2000;
    ship.armor = startingArmor;
    game["upgradeDrops"].push({
      id: "armor-pickup",
      pos: { x: 2000, y: 2000 },
      radius: 18,
      angle: 0,
      kind: "armor",
    });

    game.step(1 / 120);

    assert.equal(ship.armor, expectedArmor);
    assert.equal(ship.maxArmor, expectedMaxArmor);
    assert.equal(game.snapshotFor("a")[0].maxArmor, expectedMaxArmor);
    assert.equal(game["upgradeDrops"].length, 0);
  }
});

test("respawning refills armor to the increased maximum", () => {
  const game = new Game();
  disableBaseCannons(game);
  clearAsteroids(game);
  game.addShip("a", "A", { x: 2000, y: 2000 }, "red");
  const ship = game["ships"].get("a")!;
  ship.maxArmor += 10;
  ship.armor = 0;
  ship.hp = 0;
  ship.respawnTimer = 0;

  game.step(1 / 120);

  assert.equal(ship.armor, MAX_ARMOR + 10);
  assert.equal(ship.maxArmor, MAX_ARMOR + 10);
});

test("destroying an ordinary asteroid can create a wormhole directly", () => {
  const game = new Game();
  const rock = game["asteroids"].find((asteroid) => !asteroid.indomitable)!;
  game["asteroids"].splice(0, game["asteroids"].length, rock);
  Object.assign(rock, { pos: { x: 1000, y: 500 }, radius: 24, origin: { radius: 24 } });
  game.addShip("a", "A", { x: 900, y: 500 }, "red");
  const originalRandom = Math.random;
  const randomValues = [0.1, 0.55];
  Math.random = () => randomValues.shift() ?? 0.5;
  try {
    game["hitAsteroid"](0, 1, 0, { x: 980, y: 500 }, "a");
  } finally {
    Math.random = originalRandom;
  }

  assert.equal(game["upgradeDrops"].length, 0);
  assert.equal(game["wormholes"].length, 1);
  assert.deepEqual(game["wormholes"][0].pos, { x: 1000, y: 500 });
  assert.equal(game.wormholesFor("a").length, 1);
});

test("destroying an ordinary asteroid can drop an armor pickup", () => {
  const game = new Game();
  const rock = game["asteroids"].find((asteroid) => !asteroid.indomitable)!;
  game["asteroids"].splice(0, game["asteroids"].length, rock);
  Object.assign(rock, { pos: { x: 1000, y: 500 }, radius: 24, origin: { radius: 24 } });
  game.addShip("a", "A", { x: 900, y: 500 }, "red");
  const originalRandom = Math.random;
  const randomValues = [0.1, 0.75];
  Math.random = () => randomValues.shift() ?? 0.5;
  try {
    game["hitAsteroid"](0, 1, 0, { x: 980, y: 500 }, "a");
  } finally {
    Math.random = originalRandom;
  }

  assert.equal(game["upgradeDrops"].length, 1);
  assert.equal(game["upgradeDrops"][0].kind, "armor");
  assert.deepEqual(game["upgradeDrops"][0].pos, { x: 1000, y: 500 });
});

test("wormhole endpoints only teleport objects when another endpoint exists", () => {
  const game = new Game();
  clearAsteroids(game);
  game.addShip("a", "A", { x: 1000, y: 1000 }, "red");
  game["wormholes"].push({
    id: "wormhole-1",
    pos: { x: 1000, y: 1000 },
    radius: 48,
    angle: 0,
  });

  game.step(1 / 120);
  assert.deepEqual({ x: game["ships"].get("a")!.x, y: game["ships"].get("a")!.y }, { x: 1000, y: 1000 });

  game["wormholes"].push({
    id: "wormhole-2",
    pos: { x: 2500, y: 2500 },
    radius: 48,
    angle: 0,
  });
  const originalRandom = Math.random;
  Math.random = () => 0;
  try {
    game.step(1 / 120);
    const ship = game["ships"].get("a")!;
    assert.deepEqual({ x: ship.x, y: ship.y }, { x: 2500, y: 2500 });
    assert.equal(game.snapshotFor("a").find((state) => state.id === "a")?.teleported, true);
    game.step(1 / 120);
    assert.deepEqual({ x: ship.x, y: ship.y }, { x: 2500, y: 2500 }, "exit lock prevents immediate return");
    assert.equal(game.snapshotFor("a").find((state) => state.id === "a")?.teleported, undefined);

    ship.vx = 375;
    for (let i = 0; i < 30; i++) game.step(1 / 30);
    assert.ok(ship.x > 2500 + 48 + SHIP_RADIUS);
    assert.equal(game["wormholeLocks"].has("ship:a"), false, "lock clears once the ship leaves the exit");
  } finally {
    Math.random = originalRandom;
  }
});

test("wormholes across the small-world seam teleport asteroids, shots, and missiles", () => {
  const game = new Game("small");
  clearAsteroids(game);
  const start = { x: WORLDS.small.size - 10, y: 1000 };
  const exit = { x: 2500, y: 2500 };
  const entrance = { id: "wormhole-a", pos: { x: 20, y: start.y }, radius: 48, angle: 0 };
  game["wormholes"].push(entrance, { id: "wormhole-b", pos: exit, radius: 48, angle: 0 });
  game.addShip("viewer", "Viewer", { x: start.x, y: start.y + 100 }, "red");
  assert.deepEqual(game.wormholesFor("viewer"), [entrance]);
  const asteroid = game["createAsteroid"]({ radius: 20 }, start);
  asteroid.vx = 12;
  asteroid.vy = 3;
  game["asteroids"].push(asteroid);
  game["shots"].push({
    id: "wormhole-shot",
    ownerId: "a",
    team: "red",
    pos: { ...start },
    vx: 30,
    vy: 5,
    damage: 5,
    remaining: 1,
  });
  game["missiles"].push({
    id: "wormhole-missile",
    ownerId: "a",
    pos: { ...start },
    angle: 0,
    speed: 30,
    damage: 15,
    remaining: 1,
  });
  const originalRandom = Math.random;
  Math.random = () => 0;
  try {
    game["moveAsteroids"](1 / 120);
    game["moveShots"](1 / 120);
    game["moveMissiles"](1 / 120);
  } finally {
    Math.random = originalRandom;
  }

  assert.deepEqual(asteroid.pos, exit);
  assert.deepEqual({ vx: asteroid.vx, vy: asteroid.vy }, { vx: 12, vy: 3 });
  assert.deepEqual(game["shots"][0].pos, exit);
  assert.deepEqual({ vx: game["shots"][0].vx, vy: game["shots"][0].vy }, { vx: 30, vy: 5 });
  assert.deepEqual(game["missiles"][0].pos, exit);
  assert.equal(game["missiles"][0].speed, 30);
});

test("a rare asteroid drop creates another indomitable asteroid immediately", () => {
  const game = new Game();
  const rock = game["asteroids"].find((asteroid) => !asteroid.indomitable)!;
  game["asteroids"].splice(0, game["asteroids"].length, rock);
  Object.assign(rock, { pos: { x: 1000, y: 500 }, radius: 24, origin: { radius: 24 } });
  game.addShip("a", "A", { x: 900, y: 500 }, "red");
  const shot = {
    id: "test-shot",
    ownerId: "a",
    team: "red",
    pos: { x: 976, y: 500 },
    vx: 1,
    vy: 0,
    damage: 5,
    remaining: 1,
  };
  const originalRandom = Math.random;
  Math.random = () => 0;
  try {
    game["hitAsteroid"](0, shot.vx, shot.vy, { x: 980, y: 500 }, shot.ownerId);
  } finally {
    Math.random = originalRandom;
  }

  const iaos = game["asteroids"].filter((asteroid) => asteroid.indomitable);
  assert.equal(iaos.length, 1);
  assert.equal(iaos[0].id, "iao-2");
  assert.deepEqual(iaos[0].pos, { x: 1000, y: 500 });
  assert.equal(Math.hypot(iaos[0].vx, iaos[0].vy), 180);
  assert.equal(game.progressionFor("a")?.upgrades.hull, 10);
  assert.equal(game["upgradeDrops"].length, 0);
});

test("collecting an upgrade never creates an indomitable asteroid", () => {
  const game = new Game();
  clearAsteroids(game);
  game.addShip("a", "A", { x: 2000, y: 2000 }, "red");
  game["upgradeDrops"].push({
    id: "upgrade-test",
    pos: { x: 2048, y: 2000 },
    radius: 18,
    angle: 0,
    kind: "attribute",
  });
  const originalRandom = Math.random;
  Math.random = () => 0;
  try {
    game.step(1 / 120);
  } finally {
    Math.random = originalRandom;
  }

  assert.equal(game["asteroids"].filter((asteroid) => asteroid.indomitable).length, 0);
  assert.equal(game["upgradeDrops"].length, 0);
});

test("destroying an ordinary asteroid can drop an all-attribute boost", () => {
  const game = new Game();
  const rock = game["asteroids"].find((asteroid) => !asteroid.indomitable)!;
  game["asteroids"].splice(0, game["asteroids"].length, rock);
  Object.assign(rock, { pos: { x: 1000, y: 500 }, radius: 24, origin: { radius: 24 } });
  game.addShip("a", "A", { x: 900, y: 500 }, "red");
  const originalRandom = Math.random;
  const randomValues = [0.1, 0.1];
  Math.random = () => randomValues.shift() ?? 0.5;
  try {
    game["hitAsteroid"](0, 1, 0, { x: 980, y: 500 }, "a");
  } finally {
    Math.random = originalRandom;
  }

  assert.equal(game["upgradeDrops"].length, 1);
  assert.equal(game["upgradeDrops"][0].kind, "allAttributes");
});

test("destroying an ordinary asteroid can drop a permanent highest-attribute boost", () => {
  const game = new Game();
  const rock = game["asteroids"].find((asteroid) => !asteroid.indomitable)!;
  game["asteroids"].splice(0, game["asteroids"].length, rock);
  Object.assign(rock, { pos: { x: 1000, y: 500 }, radius: 24, origin: { radius: 24 } });
  game.addShip("a", "A", { x: 900, y: 500 }, "red");
  const originalRandom = Math.random;
  const randomValues = [0.1, 0.3];
  Math.random = () => randomValues.shift() ?? 0.5;
  try {
    game["hitAsteroid"](0, 1, 0, { x: 980, y: 500 }, "a");
  } finally {
    Math.random = originalRandom;
  }

  assert.equal(game["upgradeDrops"].length, 1);
  assert.equal(game["upgradeDrops"][0].kind, "highestAttribute");
});

test("an all-attribute pickup temporarily adds ten ranks to every attribute", () => {
  const game = new Game();
  clearAsteroids(game);
  game.addShip("a", "A", { x: 2000, y: 2000 }, "red");
  const ship = game["ships"].get("a")!;
  game["upgradeDrops"].push({
    id: "all-attributes-test",
    pos: { x: ship.x + 1, y: ship.y },
    radius: 18,
    angle: 0,
    kind: "allAttributes",
  });

  game.step(1 / 120);

  assert.equal(ship.maxHp, 125);
  assert.equal(ship.hp, 125, "the temporary hull ranks increase current and maximum hull");
  for (const attribute of Object.keys(ship.upgrades) as Array<keyof typeof ship.upgrades>) {
    const expectedRank = Math.min(
      ship.upgrades[attribute] + 10,
      UPGRADE_MAX_RANKS[attribute] ?? Infinity,
    );
    assert.equal(game["shipUpgradeRank"](ship, attribute), expectedRank, attribute);
  }
  assert.equal(game.progressionFor("a")?.skillPoints, 6);
  assert.equal(game.progressionFor("a")?.upgrades.hull, 10, "temporary ranks do not change permanent upgrades");
  assert.ok(Math.abs((game.progressionFor("a")?.allAttributesBoostRemaining ?? 0) - 10) < 1e-9);
  assert.equal(game["upgradeDrops"].length, 0);

  game.step(5);
  game["upgradeDrops"].push({
    id: "all-attributes-refresh",
    pos: { x: ship.x, y: ship.y },
    radius: 18,
    angle: 0,
    kind: "allAttributes",
  });
  game.step(1 / 120);
  assert.equal(ship.maxHp, 125, "collecting another boost refreshes instead of stacking");
  assert.ok(Math.abs((game.progressionFor("a")?.allAttributesBoostRemaining ?? 0) - 10) < 1e-9);

  game.step(9.9);
  assert.ok((game.progressionFor("a")?.allAttributesBoostRemaining ?? 0) > 0);
  game.step(0.11);
  assert.equal(ship.maxHp, 75);
  assert.equal(ship.hp, 75, "hull is clamped when temporary hull ranks expire");
  for (const attribute of Object.keys(ship.upgrades) as Array<keyof typeof ship.upgrades>) {
    assert.equal(game["shipUpgradeRank"](ship, attribute), ship.upgrades[attribute], attribute);
  }
  assert.equal(game.progressionFor("a")?.allAttributesBoostRemaining, 0);
});

test("a permanent attribute pickup adds five ranks to a random tied highest attribute", () => {
  const game = new Game();
  clearAsteroids(game);
  game.addShip("a", "A", { x: 2000, y: 2000 }, "red");
  const ship = game["ships"].get("a")!;
  ship.upgrades.engine = 15;
  ship.upgrades.handling = 15;
  game["upgradeDrops"].push({
    id: "highest-attribute-test",
    pos: { x: ship.x + 1, y: ship.y },
    radius: 18,
    angle: 0,
    kind: "highestAttribute",
  });
  const originalRandom = Math.random;
  Math.random = () => 0.99;
  try {
    game.step(1 / 120);
  } finally {
    Math.random = originalRandom;
  }

  assert.equal(ship.upgrades.engine, 15);
  assert.equal(ship.upgrades.handling, 20, "the selected tied highest rank gains five permanent ranks");
  assert.equal(ship.upgrades.hull, 10);
  assert.equal(game.progressionFor("a")?.skillPoints, 6);
  assert.equal(game["upgradeDrops"].length, 0);
});

test("a permanent hull pickup updates maximum hull and remains effective during the temporary attribute boost", () => {
  const game = new Game();
  clearAsteroids(game);
  game.addShip("a", "A", { x: 2000, y: 2000 }, "red");
  const ship = game["ships"].get("a")!;
  ship.upgrades.hull = 11;
  ship.allAttributesBoostUntilMs = 10_000;
  ship.maxHp = game["shipUpgradeValue"](ship, "hull");
  ship.hp = ship.maxHp;
  game["upgradeDrops"].push({
    id: "highest-hull-test",
    pos: { x: ship.x + 1, y: ship.y },
    radius: 18,
    angle: 0,
    kind: "highestAttribute",
  });
  const originalRandom = Math.random;
  Math.random = () => 0;
  try {
    game.step(1 / 120);
  } finally {
    Math.random = originalRandom;
  }

  assert.equal(ship.upgrades.hull, 16);
  assert.equal(ship.maxHp, 155);
  assert.equal(ship.hp, 155);
});

test("a shot glancing off the indomitable asteroid leaves it intact and gives a brief ricochet spark", () => {
  const { game, target } = shootAsteroid(60, true);
  assert.deepEqual(game["asteroids"], [target]);
  const [spark] = game.explosionsFor("a");
  assert.equal(spark.kind, "ricochet");
  assert.ok(spark.pos.x < 1000);
  runFor(game, 0.5);
  // (The IAO now charges the shooter, so a bump puff may follow; only the ricochet itself must be over.)
  assert.equal(game.explosionsFor("a").filter((e) => e.kind === "ricochet").length, 0, "over after 0.4 s");
});

test("only a hard ship-asteroid hit throws up a dust puff, and not more than once in quick succession", () => {
  const game = new Game();
  const asteroids = game["asteroids"];
  const rock = asteroids[1];
  Object.assign(rock, { pos: { x: 1000, y: 500 }, radius: 50, origin: { radius: 50 }, vx: 0, vy: 0 });
  asteroids.splice(0, asteroids.length, rock);
  const touching = 1000 - 50 - SHIP_RADIUS - 1;
  game.addShip("a", "A", { x: touching, y: 500, angle: 0, vx: 60 }, "red");

  game.step(1 / 30);
  assert.equal(game.explosionsFor("a").length, 0, "a gentle touch is quiet");

  Object.assign(game["ships"].get("a")!, { x: touching, y: 500, vx: 300, vy: 0 });
  game.step(1 / 30);
  const [puff, ...rest] = game.explosionsFor("a");
  assert.equal(rest.length, 0);
  assert.equal(puff.kind, "bump");
  assert.equal(puff.size, 50, "scales with the rock that was hit");
  assert.ok(Math.hypot(puff.pos.x - 1000, puff.pos.y - 500) < 52 && puff.pos.x < 1000, "at the point of contact");

  Object.assign(game["ships"].get("a")!, { x: touching, y: 500, vx: 300, vy: 0 });
  game.step(1 / 30);
  assert.equal(game.explosionsFor("a").length, 1, "a second hit within the cooldown adds nothing");
});

test("holding thrust builds up the throttle and the acceleration, and releasing fades the flame", () => {
  const game = new Game();
  clearAsteroids(game);
  game.addShip("a", "A", { x: 2048, y: 2048, angle: 0 }, "red");
  game.addShip("watcher", "Watcher", { x: 2200, y: 2048, angle: 0 }, "blue");
  const ship = game["ships"].get("a")!;
  const throttleSeenBy = (viewer: string) => game.snapshotFor(viewer).find((s) => s.id === "a")!.throttle;
  assert.equal(throttleSeenBy("watcher"), 0);

  game.setInput("a", { thrust: true, turn: 0, fire: false });
  const accelerationOver = (seconds: number) => {
    const before = ship.vx;
    for (let i = 0; i < Math.round(seconds * 120); i++) game.step(1 / 120);
    return (ship.vx - before) / seconds;
  };
  const early = accelerationOver(0.25);
  const early_throttle = throttleSeenBy("watcher");
  assert.ok(early_throttle > THROTTLE_START && early_throttle < 1, "other players see the flame building up too");
  accelerationOver(THROTTLE_RAMP_S);
  assert.equal(throttleSeenBy("watcher"), 1, "full throttle after holding long enough");
  const late = accelerationOver(0.25);
  assert.ok(late > early * 1.5, `held thrust accelerates harder (${early.toFixed(0)} then ${late.toFixed(0)})`);

  game.setInput("a", { thrust: false, turn: 0, fire: false });
  const coasting = ship.vx;
  for (let i = 0; i < Math.round(THROTTLE_DECAY_S * 120) + 2; i++) game.step(1 / 120);
  assert.equal(throttleSeenBy("a"), 0, "the flame has faded out");
  assert.ok(ship.vx < coasting && ship.vx > 0, "no thrust once released, only drag");
});

test("a destroyed ship's engine is switched off", () => {
  const game = new Game();
  clearAsteroids(game);
  game.addShip("a", "A", { x: 2048, y: 2048, angle: 0 }, "red");
  game.setInput("a", { thrust: true, turn: 0, fire: false });
  for (let i = 0; i < 30; i++) game.step(1 / 30);
  assert.ok(shipOf(game, "a").throttle > 0.5);
  game["damage"](game["ships"].get("a")!, 1000);
  assert.equal(shipOf(game, "a").throttle, 0);
});

function addRock(game: Game, x: number, y: number, radius: number): void {
  const rock = game["createAsteroid"]({ radius }, { x, y });
  rock.vx = 0;
  rock.vy = 0;
  game["asteroids"].push(rock);
}

/** Spawns a pilot in the red base, equips a weapon, then moves it to (x, y). */
function armed(game: Game, id: string, weapon: "cannon" | "laser" | "missile", x: number, y: number): void {
  game.addShip(id, id, { angle: 0 }, "red");
  game.selectWeapon(id, weapon);
  game.step(WEAPON_SWITCH_DELAY);
  const ship = game["ships"].get(id)!;
  ship.x = x;
  ship.y = y;
}

test("switching weapons in flight blocks firing for the full delay and equips only the latest selection", () => {
  const game = new Game();
  clearAsteroids(game);
  // The world centre is far from every base, whose defenses would otherwise shoot at the pilot.
  game.addShip("pilot", "Pilot", { x: 2048, y: 2048, angle: 0 }, "red");
  game.addShip("wingman", "Wingman", { x: 2048, y: 2250, angle: 0 }, "red");
  const progress = () => game.progressionFor("pilot")!;
  // Count only the pilot's own rounds; nearby base defenses also fire shots.
  const rounds = () => [
    game["shots"].filter((shot) => shot.ownerId === "pilot").length,
    game.beamsFor("pilot").length,
    game.missilesFor("pilot").length,
  ];
  const tick = 1 / 30;

  assert.equal(progress().weapon, "cannon");
  game.selectWeapon("pilot", "laser");
  game.setInput("pilot", firing);
  game.step(WEAPON_SWITCH_DELAY - tick);
  assert.equal(progress().weapon, "cannon");
  assert.equal(progress().pendingWeapon, "laser");
  assert.deepEqual(rounds(), [0, 0, 0]);
  game.selectWeapon("pilot", "laser"); // Re-selecting the pending slot does not reset the delay.
  game.step(tick);
  assert.equal(progress().weapon, "laser");
  assert.equal(progress().pendingWeapon, undefined);
  assert.deepEqual(rounds(), [0, 0, 0]);
  game.step(tick);
  assert.deepEqual(rounds(), [0, 1, 0]);

  game.selectWeapon("pilot", "cannon");
  game.step(WEAPON_SWITCH_DELAY - tick);
  assert.deepEqual(rounds(), [0, 0, 0], "the outgoing laser stops as soon as switching starts");
  game.selectWeapon("pilot", "missile");
  game.step(tick);
  assert.equal(progress().weapon, "laser");
  assert.equal(progress().pendingWeapon, "missile");
  assert.deepEqual(rounds(), [0, 0, 0]);
  game.step(WEAPON_SWITCH_DELAY - tick);
  game.step(tick);
  assert.deepEqual(rounds(), [0, 0, 1]);
  assert.equal(progress().missiles, 9);

  game.selectWeapon("pilot", "cannon");
  game.step(WEAPON_SWITCH_DELAY);
  game.selectWeapon("pilot", "cannon"); // Selecting the active slot does not stall firing.
  game.step(tick);
  assert.deepEqual(rounds(), [1, 0, 1], "switching does not remove an already launched missile");
  assert.equal(progress().missiles, 9);
  assert.equal(game.progressionFor("wingman")?.weapon, "cannon");
});

test("weapons stay offline in the home base and interrupted switches do not survive death", () => {
  const game = new Game();
  clearAsteroids(game);
  game.addShip("pilot", "Pilot", { angle: 0 }, "red");
  for (const weapon of ["cannon", "laser", "missile"] as const) {
    game.selectWeapon("pilot", weapon);
    game.setInput("pilot", firing);
    game.step(WEAPON_SWITCH_DELAY);
    game.step(1 / 30);
    assert.equal(game.progressionFor("pilot")?.weapon, weapon);
    assert.deepEqual([game["shots"].length, game["missiles"].length, game["beams"].length], [0, 0, 0], weapon);
  }
  assert.equal(game.progressionFor("pilot")?.missiles, 10);

  const ship = game["ships"].get("pilot")!;
  ship.x = redBase.x + TEAM_BASE_RADIUS + 100;
  game.selectWeapon("pilot", "laser");
  game["damage"](ship, ship.hp + ship.armor + ship.armorThreshold);
  assert.equal(ship.hp, 0);
  game.selectWeapon("pilot", "cannon");
  game.step(4);
  assert.ok(ship.hp > 0);
  assert.equal(game.progressionFor("pilot")?.weapon, "missile");
  assert.equal(game.progressionFor("pilot")?.pendingWeapon, undefined);
});

test("the home base repairs hit points over time and restocks missiles", () => {
  const game = new Game();
  clearAsteroids(game);
  game.addShip("pilot", "Pilot", {}, "red");
  const ship = game["ships"].get("pilot")!;
  ship.hp = 10;
  ship.missiles = 0;
  game.step(1);
  assert.ok(Math.abs(ship.hp - 17.5) < 1e-9, "10% of 75 hp per second");
  assert.equal(ship.missiles, 10);
  game.step(20);
  assert.equal(ship.hp, ship.maxHp);
});

test("a held laser hits instantly every tick, out to about a screen width", () => {
  const game = new Game();
  disableBaseCannons(game);
  clearAsteroids(game);
  armed(game, "pilot", "laser", 1200, 2048);
  game.addShip("near", "Near", { x: 2100, y: 2048 }, "blue");
  game["ships"].get("near")!.armor = 0;
  game.setInput("pilot", firing);
  game.step(1 / 30);
  const [beam] = game.beamsFor("pilot");
  assert.equal(beam.points.length, 2);
  assert.ok(Math.abs(beam.points[1].x - (2100 - SHIP_RADIUS)) < 1e-6);
  const dps = 15 * 0.75;
  assert.ok(Math.abs(shipOf(game, "near").hp - Math.ceil(75 - dps / 30)) < 1e-9);
  for (let i = 0; i < 29; i++) game.step(1 / 30);
  // During the first second the laser climbs linearly from 1x toward 2x damage.
  const hpAfterHit = 75 - dps * (1 + 29 / 60);
  assert.ok(Math.abs(game["ships"].get("near")!.hp - hpAfterHit) < 1e-6);

  game["ships"].get("near")!.x = 2200;
  game.step(1 / 30);
  const [missed] = game.beamsFor("pilot");
  assert.ok(Math.abs(missed.points[1].x - (1200 + SHIP_RADIUS + 900)) < 1e-6);
  assert.ok(Math.abs(game["ships"].get("near")!.hp - hpAfterHit) < 1e-6);

  game.setInput("pilot", { ...firing, fire: false });
  game.step(1 / 30);
  assert.deepEqual(game.beamsFor("pilot"), []);
});

test("holding aim steadily ramps to 4x and moving or releasing resets to base damage", () => {
  const game = new Game();
  clearAsteroids(game);
  disableBaseCannons(game);
  armed(game, "pilot", "laser", 1500, 2048);
  const pilot = game["ships"].get("pilot")!;
  game.addShip("target", "Target", { x: 1620, y: 2048 }, "blue");
  const target = game["ships"].get("target")!;
  target.armor = 0;
  const tick = 1 / 30;
  const baseDamage = 11.25 * tick;
  const fireTick = (expected: number, message: string) => {
    const hp = target.hp;
    game.step(tick);
    assert.ok(Math.abs(hp - target.hp - expected) < 1e-8, message);
  };
  const hold = (seconds: number) => {
    for (let i = 0; i < seconds * 30; i++) {
      target.hp = target.maxHp;
      game.step(tick);
    }
  };

  game.setInput("pilot", firing);
  fireTick(baseDamage, "starts at base damage");
  hold(4);
  fireTick(4 * baseDamage, "caps at four times base damage");
  assert.equal(game.beamsFor("pilot")[0].focus, 1);

  game.setInput("pilot", { ...firing, aimOffset: 0.005 });
  fireTick(4 * baseDamage, "minor aim jitter does not break focus");
  game.setInput("pilot", { ...firing, aimOffset: 0.04 });
  fireTick(baseDamage, "moving aim resets damage");
  assert.equal(game.beamsFor("pilot")[0].focus, 0);
  fireTick(baseDamage * (1 + tick), "damage grows again once aim is steady");

  hold(1);
  pilot.y += 9;
  fireTick(baseDamage, "moving the muzzle resets damage even without turning");
  hold(1);
  game.setInput("pilot", idle);
  game.setInput("pilot", { ...firing, aimOffset: 0.04 });
  fireTick(baseDamage, "even a release and repress between ticks resets damage");
});

test("armor blocks laser damage below its threshold but the pilot still receives hit feedback", () => {
  const game = new Game();
  clearAsteroids(game);
  disableBaseCannons(game);
  armed(game, "pilot", "laser", 1200, 2048);
  game.addShip("near", "Near", { x: 2100, y: 2048 }, "blue");
  game.setInput("pilot", firing);
  for (let i = 0; i < 30; i++) game.step(1 / 30);
  const target = game["ships"].get("near")!;
  assert.equal(target.hp, 75);
  assert.equal(target.armor, MAX_ARMOR);
  assert.equal(target.armorThreshold, ARMOR_THRESHOLD);
  assert.equal(game.progressionFor("near")?.hits, 30);
  assert.equal(game.progressionFor("pilot")?.hits, 0);
});

test("laser intensity and range can be upgraded independently", () => {
  const game = new Game();
  clearAsteroids(game);
  disableBaseCannons(game);
  armed(game, "pilot", "laser", 1200, 2048);
  const pilot = game["ships"].get("pilot")!;
  game.addShip("target", "Target", { x: 2200, y: 2048 }, "blue");
  const target = game["ships"].get("target")!;
  target.armor = 0;
  const upgradeInBase = (attribute: "laserIntensity" | "laserRange" | "shotDamage") => {
    pilot.x = redBase.x;
    pilot.y = redBase.y;
    assert.equal(game.upgrade("pilot", attribute), undefined);
    pilot.x = 1200;
    pilot.y = 2048;
  };

  upgradeInBase("shotDamage");
  upgradeInBase("laserIntensity");
  game["fireLasers"]([pilot], 1);
  assert.equal(game.beamsFor("pilot")[0].points[1].x, 2132);
  assert.equal(target.hp, target.maxHp, "intensity does not extend the beam");
  target.x = 2000;
  game.setInput("pilot", idle);
  game["fireLasers"]([pilot], 1);
  const loss = target.maxHp - target.hp;
  assert.ok(Math.abs(loss - 13.5) < 1e-8, "intensity adds 20% of stock laser DPS independently of shot damage");

  target.hp = target.maxHp;
  target.x = 2200;
  upgradeInBase("laserRange");
  game.setInput("pilot", idle);
  game["fireLasers"]([pilot], 1);
  assert.equal(game.beamsFor("target")[0].points[1].x, 2200 - SHIP_RADIUS);
  assert.ok(Math.abs(target.maxHp - target.hp - loss) < 1e-8, "range extends reach without changing DPS");
});

test("cannon patterns unlock in order and can be selected or refunded", () => {
  const game = new Game();
  clearAsteroids(game);
  game.addShip("pilot", "Pilot", {}, "red");
  const mode = () => game.progressionFor("pilot")?.cannonMode;
  game.selectCannonMode("pilot", "spread");
  assert.equal(mode(), "single");
  assert.equal(game.upgrade("pilot", "cannonPattern"), undefined);
  assert.equal(mode(), "double");
  game.selectCannonMode("pilot", "spread");
  assert.equal(mode(), "double");
  assert.equal(game.upgrade("pilot", "cannonPattern"), undefined);
  assert.equal(mode(), "spread");
  assert.equal(game.upgrade("pilot", "cannonPattern"), "max-rank");
  assert.equal(game.progressionFor("pilot")?.skillPoints, 4);
  game.selectCannonMode("pilot", "double");
  assert.equal(mode(), "double");
  game.selectCannonMode("pilot", "spread");
  assert.equal(game.refund("pilot", "cannonPattern"), undefined);
  assert.equal(mode(), "double");
});

test("double cannon fire follows a tap after about 80 ms; spread fires at aim and +/-30 degrees", () => {
  const game = new Game();
  clearAsteroids(game);
  disableBaseCannons(game);
  game.addShip("pilot", "Pilot", {}, "red");
  assert.equal(game.upgrade("pilot", "cannonPattern"), undefined);
  assert.equal(game.upgrade("pilot", "cannonPattern"), undefined);
  const pilot = game["ships"].get("pilot")!;
  pilot.x = 1600;
  pilot.y = 2048;
  pilot.angle = 0;
  const aimOffset = 0.24;
  game.selectCannonMode("pilot", "double");
  game.setInput("pilot", { ...firing, aimOffset });
  const frame = 1 / 120;
  game.step(frame);
  assert.equal(game.weaponFiresFor("pilot").length, 1);
  game.setInput("pilot", { ...idle, aimOffset });
  for (let elapsed = frame; elapsed < CANNON_DOUBLE_DELAY; elapsed += frame) {
    game.step(frame);
    assert.equal(game["shots"].length, 1, "the follow-up does not fire early");
    assert.deepEqual(game.weaponFiresFor("pilot"), []);
  }
  game.step(frame);
  assert.equal(game["shots"].length, 2);
  assert.deepEqual(game.weaponFiresFor("pilot").map((fire) => fire.weapon), ["cannon"]);
  for (const { vx, vy } of game["shots"]) assert.ok(Math.abs(Math.atan2(vy, vx) - aimOffset) < 1e-9);

  game.step(1.4);
  game.selectCannonMode("pilot", "spread");
  game.setInput("pilot", { ...firing, aimOffset });
  game.step(frame);
  const spread = game["shots"].slice(-3);
  assert.equal(game["shots"].length, 5);
  spread.forEach(({ vx, vy }, i) => {
    assert.ok(Math.abs(Math.atan2(vy, vx) - (aimOffset + (i - 1) * Math.PI / 6)) < 1e-9);
  });
  assert.equal(game.weaponFiresFor("pilot").length, 1, "a simultaneous spread plays one firing sound");
});

test("a laser bounces off rocks without breaking them, losing 25% per bounce, at most twice", () => {
  const game = new Game();
  clearAsteroids(game);
  armed(game, "pilot", "laser", 1500, 2048);
  addRock(game, 1700, 2048, 40);
  game.addShip("behind", "Behind", { x: 1300, y: 2048 }, "blue");
  game["ships"].get("behind")!.armor = 0;
  game.setInput("pilot", firing);
  game.step(1 / 30);
  assert.equal(game["asteroids"].length, 1);
  assert.deepEqual(game.beamsFor("pilot")[0].points.map((p) => Math.round(p.x)), [1532, 1660, 1332]);
  assert.ok(Math.abs(game["ships"].get("behind")!.hp - (75 - (11.25 * 0.75) / 30)) < 1e-9);

  game.removeShip("behind");
  addRock(game, 1300, 2048, 40);
  game.step(1 / 30);
  assert.equal(game["asteroids"].length, 2);
  assert.deepEqual(game.beamsFor("pilot")[0].points.map((p) => Math.round(p.x)), [1532, 1660, 1340, 1660]);
});

test("one steerable missile at a time explodes on impact, hurting everything nearby", () => {
  const game = new Game();
  disableBaseCannons(game);
  clearAsteroids(game);
  armed(game, "pilot", "missile", 1200, 2048);
  game.addShip("enemy", "Enemy", { x: 1600, y: 2048 }, "blue");
  game.addShip("mate", "Mate", { x: 1600, y: 2148 }, "red");
  addRock(game, 1600, 1958, 30);
  const rockId = game["asteroids"][0].id;
  game.setInput("pilot", firing);
  game.step(1 / 30);
  game.step(1 / 30);
  assert.equal(game.missilesFor("pilot").length, 1, "only one missile in flight");
  assert.equal(game.progressionFor("pilot")?.missiles, 9);
  game.setInput("pilot", { ...firing, fire: false });
  for (let i = 0; i < 30; i++) game.step(1 / 30);

  assert.deepEqual(game.missilesFor("pilot"), []);
  assert.equal(game["ships"].get("enemy")!.hp, 65, "armor absorbs 35 of the 45 damage");
  assert.equal(game["ships"].get("mate")!.hp, 65, "the blast spares nobody");
  assert.equal(game["ships"].get("enemy")!.armor, 0);
  assert.equal(game["ships"].get("mate")!.armor, 0);
  assert.equal(game["ships"].get("pilot")!.hp, 75, "out of reach");
  assert.ok(
    game["asteroids"].every((a) => a.id !== rockId),
    "the small rock broke (and respawned elsewhere)",
  );
  assert.ok(game.explosionsFor("pilot").some((e) => e.kind === "missile"));
});

test("a missile adds its ship's forward speed so the ship does not trail into the blast", () => {
  const game = new Game();
  clearAsteroids(game);
  armed(game, "pilot", "missile", 1200, 2048);
  const ship = game["ships"].get("pilot")!;
  ship.vx = 300;
  game.setInput("pilot", firing);
  game.step(1 / 30);
  assert.equal(game["missiles"][0].speed, 450 + 300);
});

test("X / Z steer the missile at a limited turn rate", () => {
  const game = new Game();
  clearAsteroids(game);
  armed(game, "pilot", "missile", 1200, 2048);
  game.setInput("pilot", { ...firing, steer: 1 });
  game.step(1 / 30);
  game.setInput("pilot", { ...firing, fire: false, steer: 1 });
  const launched = game.missilesFor("pilot")[0].angle;
  game.step(0.5);
  assert.ok(Math.abs(game.missilesFor("pilot")[0].angle - launched - 0.8) < 1e-9);
});

test("team base shields protect ships inside them from missile blasts", () => {
  const game = new Game();
  clearAsteroids(game);
  const blueBase = TEAM_BASES.find((base) => base.team === "blue")!;
  const dx = wrapDelta(blueBase.x - redBase.x, WORLD_WIDTH);
  const dy = wrapDelta(blueBase.y - redBase.y, WORLD_HEIGHT);
  const length = Math.hypot(dx, dy);
  const [ux, uy] = [-dx / length, -dy / length]; // from the blue base toward the red one
  armed(game, "pilot", "missile", blueBase.x + ux * 400, blueBase.y + uy * 400);
  game.addShip("guard", "Guard", { x: blueBase.x + ux * 200, y: blueBase.y + uy * 200 }, "blue");
  const aimOffset = Math.atan2(-uy, -ux);
  game.setInput("pilot", { ...firing, aimOffset });
  game.step(1 / 30);
  game.setInput("pilot", { ...firing, fire: false, aimOffset });
  for (let i = 0; i < 15; i++) game.step(1 / 30);
  assert.deepEqual(game.missilesFor("pilot"), []);
  assert.equal(game["ships"].get("guard")!.hp, 75);
});
