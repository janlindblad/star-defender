import { test } from "node:test";
import assert from "node:assert/strict";
import { WORLD_HEIGHT, WORLD_WIDTH, wrapDelta } from "@star-defender/shared";
import { Game } from "./game";
import { hullDamage } from "./collision";

function shipOf(game: Game, id: string) {
  const ship = game.snapshotFor(id).find((s) => s.id === id);
  assert.ok(ship);
  return ship;
}

function clearAsteroids(game: Game): void {
  (game as any).asteroids.length = 0;
}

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

test("ramming with the nose hurts the rammer less than the rear-ended ship, and momentum is conserved", () => {
  const game = new Game();
  clearAsteroids(game);
  // a rams b from behind: a's nose meets b's tail; both face +x.
  game.addShip("a", "A", { x: 500, y: 500, angle: 0, vx: 200 });
  game.addShip("b", "B", { x: 533, y: 500, angle: 0 }, "red");
  game.step(1 / 30);
  const a = hpOf(game, "a")!;
  const b = hpOf(game, "b")!;
  assert.ok(a < 100 && b < a, `expected 0 < nose damage < rear damage, got a=${a} b=${b}`);
  const ships = (game as any).ships;
  const momentum = ships.get("a").vx + ships.get("b").vx;
  assert.ok(Math.abs(momentum - 200) < 10, `momentum ${momentum}`);
  assert.ok(ships.get("b").vx > ships.get("a").vx, "b should be knocked ahead of a");
});

test("fast head-on ships bounce instead of passing through each other", () => {
  const game = new Game();
  clearAsteroids(game);
  game.addShip("a", "A", { x: 500, y: 500, angle: 0, vx: 500 });
  game.addShip("b", "B", { x: 560, y: 500, angle: Math.PI, vx: -500 });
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
  game.addShip("b", "B", { x: 533, y: 500, angle: 0 }, "red");
  (game as any).ships.get("b").hp = 1;
  game.step(1 / 30);
  assert.equal(hpOf(game, "b"), 0);
  assert.equal(game.respawnIn("b"), 3);
  assert.equal(hpOf(game, "b", "a"), undefined);
  for (let i = 0; i < 30 * 3 + 2; i++) game.step(1 / 30);
  assert.equal(hpOf(game, "b"), 100);
  assert.equal(game.respawnIn("b"), undefined);
  assert.equal(shipOf(game, "b").team, "red");
});

test("teammates bounce without damaging each other and their colors are visible", () => {
  const game = new Game();
  clearAsteroids(game);
  game.addShip("a", "A", { x: 500, y: 500, angle: 0, vx: 200 }, "blue");
  game.addShip("b", "B", { x: 533, y: 500, angle: 0 }, "blue");
  game.step(1 / 30);
  const ships = game.snapshotFor("a");
  assert.deepEqual(ships.map((ship) => [ship.team, ship.hp]), [["blue", 100], ["blue", 100]]);
  assert.ok((game as any).ships.get("b").vx > 0, "teammates still collide");
});

test("the arena has a random number of slow or stationary rotating asteroids", () => {
  const game = new Game();
  const asteroids = (game as any).asteroids;
  const averageCount = (WORLD_WIDTH * WORLD_HEIGHT) / (300 * 300);
  assert.ok(asteroids.length >= Math.floor(averageCount * 0.8) && asteroids.length <= Math.ceil(averageCount * 1.2));
  for (const asteroid of asteroids) {
    assert.ok(asteroid.radius >= 28 && asteroid.radius <= 70);
    assert.ok(Math.hypot(asteroid.vx, asteroid.vy) <= 24);
    assert.ok(Math.abs(asteroid.rotationSpeed) >= 0.15);
  }

  const initialAngle = asteroids[0].angle;
  asteroids[0].rotationSpeed = 0.5;
  game.step(0.2);
  assert.ok(Math.abs(asteroids[0].angle - initialAngle - 0.1) < 1e-10);
});

test("asteroids are included in nearby snapshots across the world seam", () => {
  const game = new Game();
  game.addShip("a", "A");
  const internals = game as any;
  const ship = internals.ships.get("a");
  ship.x = 1;
  ship.y = 1;
  for (const asteroid of internals.asteroids) {
    asteroid.pos.x = WORLD_WIDTH / 2;
    asteroid.pos.y = WORLD_WIDTH / 2;
  }
  internals.asteroids[0].pos.x = WORLD_WIDTH - 10;
  internals.asteroids[0].pos.y = 20;

  assert.deepEqual(game.asteroidsFor("a").map((asteroid) => asteroid.id), ["asteroid-0"]);
  assert.deepEqual(game.asteroidsFor("missing"), []);
});

test("asteroids collide elastically and separate without overlapping", () => {
  const game = new Game();
  const asteroids = (game as any).asteroids;
  asteroids.length = 2;
  const [a, b] = asteroids;
  a.pos = { x: 1000, y: 1000 };
  b.pos = { x: 1050, y: 1000 };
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

test("a ship is pushed out, rebounds, and takes impact damage from an asteroid", () => {
  const game = new Game();
  game.addShip("a", "A");
  const internals = game as any;
  const ship = internals.ships.get("a");
  for (const asteroid of internals.asteroids) {
    asteroid.pos.x = 2500;
    asteroid.pos.y = 2500;
    asteroid.vx = 0;
    asteroid.vy = 0;
  }
  const asteroid = internals.asteroids[0];
  asteroid.pos.x = 2000;
  asteroid.pos.y = 2000;
  asteroid.radius = 50;
  ship.x = asteroid.pos.x - asteroid.radius - 16 - 1;
  ship.y = asteroid.pos.y;
  ship.angle = 0;
  ship.vx = 100;
  ship.vy = 0;

  game.step(0.1);

  assert.ok(wrapDelta(ship.x - asteroid.pos.x, WORLD_WIDTH) <= -(asteroid.radius + 16));
  assert.ok(ship.vx < 0, "ship should rebound away from the asteroid");
  assert.ok(ship.hp < 100, "ship should take damage from the impact");
});
