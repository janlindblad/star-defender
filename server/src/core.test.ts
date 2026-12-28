import { test } from "node:test";
import assert from "node:assert/strict";
import { BASE_ARMOR_MAX, BASE_ARMOR_THRESHOLD, BASE_SHIELD_MAX, type GameSize, type TeamColor } from "@star-defender/shared";
import { Game } from "./game";

function setup(size?: GameSize): Game {
  const game = new Game(size);
  game["asteroids"].length = 0;
  for (const base of game["bases"]) base.cannonCooldowns.fill(Infinity);
  return game;
}

function position(game: Game, id: string, team: TeamColor): void {
  const base = game["bases"].find((entry) => entry.team === team)!;
  Object.assign(game["ships"].get(id)!, { x: base.x, y: base.y, vx: 0, vy: 0 });
}

function breach(game: Game, team: TeamColor): void {
  const base = game["bases"].find((entry) => entry.team === team)!;
  base.shield = 0;
  base.armor = 0;
}

test("claiming a breached core disables cannons and respawns; returning it restores defenses", () => {
  const game = setup();
  game.addShip("red", "Red", {}, "red");
  game.addShip("blue", "Blue", {}, "blue");
  const red = game["bases"].find((base) => base.team === "red")!;
  position(game, "blue", "red");
  Object.assign(game["ships"].get("blue")!, { x: red.x + 400 });
  red.cannonCooldowns.fill(0);
  game["updateBases"](0.01);
  assert.ok(game["shots"].some((shot) => shot.ownerId.startsWith("base:red:")));
  game["shots"].length = 0;
  position(game, "blue", "red");
  assert.equal(game.coreActionFor("blue"), undefined);
  red.shield = 0;
  assert.equal(game.coreActionFor("blue"), undefined, "armor must also be breached");
  breach(game, "red");
  assert.equal(game.coreActionFor("blue"), "tow");
  game.interactCore("blue");
  assert.equal(game.basesFor().find((base) => base.team === "red")!.powered, false);
  assert.equal(game.coresFor().find((core) => core.team === "red")!.carrierId, "blue");
  red.cannonCooldowns.fill(0);
  Object.assign(game["ships"].get("blue")!, { x: red.x + 400 });
  game["updateBases"](0.01);
  assert.equal(game["shots"].some((shot) => shot.ownerId.startsWith("base:red:")), false);

  const redShip = game["ships"].get("red")!;
  game["damage"](redShip, 10000);
  game.step(3.1);
  assert.equal(redShip.hp, 0);
  game.addShip("late", "Late", {}, "red");
  assert.equal(game["ships"].get("late")!.hp, 0);

  const blue = game["ships"].get("blue")!;
  const drop = { x: blue.x, y: blue.y };
  game["damage"](blue, 10000);
  const dropped = game.coresFor().find((core) => core.team === "red")!;
  assert.deepEqual(dropped.pos, drop);
  assert.equal(dropped.carrierId, undefined);
  redShip.hp = 1;
  Object.assign(redShip, drop);
  assert.equal(game.coreActionFor("red"), "tow");
  game.interactCore("red");
  position(game, "red", "red");
  assert.equal(game.coreActionFor("red"), "deposit");
  game.interactCore("red");
  assert.equal(red.shield, BASE_SHIELD_MAX);
  assert.equal(red.armor, BASE_ARMOR_MAX);
  assert.equal(red.armorThreshold, BASE_ARMOR_THRESHOLD);
  assert.equal(game.basesFor().find((base) => base.team === "red")!.powered, true);
  game.step(1 / 30);
  assert.ok(game["ships"].get("late")!.hp > 0);
});

test("deposited cores stack buffs, reward present teammates once, and can be stolen again", () => {
  const game = setup();
  game.addShip("blue", "Blue", {}, "blue");
  game.addShip("ally", "Ally", {}, "blue");
  game.addShip("red", "Red", {}, "red");
  for (const team of ["red", "green"] as const) {
    breach(game, team);
    position(game, "blue", team);
    game.interactCore("blue");
    position(game, "blue", "blue");
    game.interactCore("blue");
  }
  const blue = game["bases"].find((base) => base.team === "blue")!;
  let state = game.basesFor().find((base) => base.team === "blue")!;
  assert.equal(state.capturedCores, 2);
  assert.equal(state.maxShield, BASE_SHIELD_MAX * 1.4);
  assert.equal(state.maxArmor, BASE_ARMOR_MAX * 1.4);
  assert.equal(blue.shield, BASE_SHIELD_MAX * 1.4);
  assert.equal(blue.armor, BASE_ARMOR_MAX * 1.4);
  assert.equal(game.progressionFor("blue")!.skillPoints, 26);
  assert.equal(game.progressionFor("ally")!.skillPoints, 26);
  game.addShip("late", "Late", {}, "blue");
  assert.equal(game.progressionFor("late")!.skillPoints, 6);
  position(game, "red", "red");
  Object.assign(game["ships"].get("red")!, { x: blue.x + 400, y: blue.y });
  blue.cannonCooldowns.fill(0);
  game["updateBases"](0.01);
  const cannonShot = game["shots"].find((shot) => shot.ownerId.startsWith("base:blue:"))!;
  assert.equal(cannonShot.damage, 42);

  breach(game, "blue");
  const stolen = game.coresFor().find((core) => core.team === "red")!;
  Object.assign(game["ships"].get("red")!, stolen.pos);
  game.interactCore("red");
  state = game.basesFor().find((base) => base.team === "blue")!;
  assert.equal(state.capturedCores, 1);
  assert.equal(state.maxShield, BASE_SHIELD_MAX * 1.2);
  game.removeShip("red");
  assert.equal(game.coresFor().find((core) => core.team === "red")!.carrierId, undefined);

  const dropped = game.coresFor().find((core) => core.team === "red")!;
  Object.assign(game["ships"].get("blue")!, dropped.pos);
  game.interactCore("blue");
  position(game, "blue", "blue");
  game.interactCore("blue");
  assert.equal(blue.shield, 0, "a buff must not restore a destroyed shield");
  assert.equal(game.progressionFor("blue")!.skillPoints, 26);
  assert.equal(game.progressionFor("late")!.skillPoints, 6);
});

test("a strict majority of stored cores ends the match in every world size", () => {
  for (const [size, captures] of [["small", 1], ["medium", 2], ["large", 4]] as const) {
    const game = setup(size);
    game.addShip("red", "Red", {}, "red");
    const opponents = game.basesFor().map(({ team }) => team).filter((team) => team !== "red");
    for (const [i, team] of opponents.slice(0, captures).entries()) {
      breach(game, team);
      position(game, "red", team);
      game.interactCore("red");
      assert.equal(game.coreActionFor("red"), undefined, "the core is still in transit");
      assert.equal(game.winningTeam, undefined, "towed cores cannot win, even with half the cores already stored");
      position(game, "red", "red");
      game.interactCore("red");
      assert.equal(game.winningTeam, i + 1 === captures ? "red" : undefined);
    }

    const cores = game.coresFor();
    const tick = game.tick;
    game.step(1);
    assert.equal(game.tick, tick);
    game.addShip("blue", "Blue", {}, "blue");
    breach(game, "red");
    position(game, "blue", "red");
    assert.equal(game.coreActionFor("blue"), undefined);
    game.interactCore("blue");
    assert.deepEqual(game.coresFor(), cores);
    assert.equal(game.winningTeam, "red");
  }
});
