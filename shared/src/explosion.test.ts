import { test } from "node:test";
import assert from "node:assert/strict";
import { EXPLOSION_DURATION_MS, explosionCenter } from "./explosion";
import { WORLD_WIDTH } from "./world";

test("an explosion starts at the wreck and drifts to a stop along its velocity", () => {
  const origin = { x: 100, y: 200 };
  assert.deepEqual(explosionCenter(origin, 300, -150, 0), origin);
  const end = explosionCenter(origin, 300, -150, EXPLOSION_DURATION_MS.ship);
  assert.ok(end.x > 100 && end.y < 200, "drifts in the direction of travel");
  const later = explosionCenter(origin, 300, -150, EXPLOSION_DURATION_MS.ship * 3);
  assert.ok(Math.hypot(later.x - end.x, later.y - end.y) < 30, "has nearly stopped");
});

test("an explosion drifting over the world edge wraps around", () => {
  const { x } = explosionCenter({ x: WORLD_WIDTH - 5, y: 0 }, 400, 0, 1000);
  assert.ok(x >= 0 && x < WORLD_WIDTH && x < 400);
});
