import { test } from "node:test";
import assert from "node:assert/strict";
import { TEAM_COLORS } from "./teams";
import { TEAM_BASE_RADIUS, WORLDS, wrap, wrapDelta } from "./world";

test("wrap maps coordinates into [0, size)", () => {
  assert.equal(wrap(-1, 100), 99);
  assert.equal(wrap(100, 100), 0);
  assert.equal(wrap(250, 100), 50);
});

test("wrapDelta returns the shortest signed distance across the seam", () => {
  assert.equal(wrapDelta(90, 100), -10);
  assert.equal(wrapDelta(-90, 100), 10);
  assert.equal(wrapDelta(30, 100), 30);
});

test("each world forms an equally spaced square lattice including its wrap seams", () => {
  assert.deepEqual(WORLDS.large.bases.map((base) => base.team).sort(), Object.keys(TEAM_COLORS).sort());
  for (const [world, size, count] of [
    [WORLDS.small, 4096, 2], [WORLDS.medium, 6144, 4], [WORLDS.large, 8192, 8],
  ] as const) {
    assert.equal(world.size, size);
    assert.equal(world.bases.length, count);
    assert.equal(new Set(world.bases.map((base) => base.team)).size, count);
    const spacing = size / Math.sqrt(count);
    assert.ok(spacing > TEAM_BASE_RADIUS * 2);
    for (const base of world.bases) {
      assert.ok(base.x >= 0 && base.x < size && base.y >= 0 && base.y < size);
      const neighbors = world.bases.flatMap((other) => [-size, 0, size].flatMap((x) =>
        [-size, 0, size].map((y) => Math.hypot(other.x + x - base.x, other.y + y - base.y)),
      )).filter((distance) => distance > 0).sort((a, b) => a - b);
      for (const distance of neighbors.slice(0, 4)) assert.ok(Math.abs(distance - spacing) < 1e-9);
      assert.ok(neighbors[4] > spacing);
    }
  }
});
