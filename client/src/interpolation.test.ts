import { test } from "node:test";
import assert from "node:assert/strict";
import { WORLDS, type ShipState } from "@star-defender/shared";
import { interpolatePosition, interpolateShip } from "./interpolation";

test("interpolation follows the shortest path across the selected world's seams", () => {
  for (const { size } of Object.values(WORLDS)) {
    assert.deepEqual(interpolatePosition({ x: size - 10, y: 20 }, { x: 10, y: size - 20 }, 0.5, size), { x: 0, y: 0 });
  }
});

test("ship interpolation preserves state fields and interpolates velocity, throttle and aim", () => {
  const before: ShipState = {
    id: "pilot-1",
    name: "Pilot",
    team: "green",
    pos: { x: 100, y: 200 },
    velocity: { x: 20, y: -10 },
    angle: 0,
    hp: 80,
    maxHp: 100,
    armor: 30,
    maxArmor: 30,
    armorThreshold: 5,
    throttle: 0.4,
    aimOffset: 0,
  };
  const after: ShipState = {
    ...before,
    pos: { x: 200, y: 300 },
    velocity: { x: 40, y: 10 },
    angle: Math.PI / 2,
    hp: 60,
    maxHp: 120,
    armor: 20,
    maxArmor: 37,
    armorThreshold: 4.5,
    throttle: 1,
    aimOffset: -Math.PI / 2,
  };

  assert.deepEqual(interpolateShip(before, after, 0.5), {
    ...after,
    pos: { x: 150, y: 250 },
    velocity: { x: 30, y: 0 },
    angle: Math.PI / 4,
    throttle: 0.7,
    aimOffset: -Math.PI / 4,
  });
});
