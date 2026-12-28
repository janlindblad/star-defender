import { test } from "node:test";
import assert from "node:assert/strict";
import { WORLD_WIDTH } from "@star-defender/shared";
import { Game } from "./game";

function shipOf(game: Game, id: string) {
  const ship = game.snapshotFor(id).find((s) => s.id === id);
  assert.ok(ship);
  return ship;
}

test("a ship flying past the world edge reappears on the opposite side", () => {
  const game = new Game();
  game.addShip("a", "A");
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
