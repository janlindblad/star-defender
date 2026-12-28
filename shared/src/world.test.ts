import { test } from "node:test";
import assert from "node:assert/strict";
import { TEAM_COLORS } from "./teams";
import { TEAM_BASES, TEAM_BASE_RADIUS, WORLD_WIDTH, WORLD_HEIGHT, wrap, wrapDelta } from "./world";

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

test("every team has a base with the same distance to its two nearest neighbors", () => {
  assert.deepEqual(TEAM_BASES.map((base) => base.team).sort(), Object.keys(TEAM_COLORS).sort());
  const nearest = TEAM_BASES.map((base) =>
    TEAM_BASES.filter((other) => other !== base)
      .map((other) => Math.hypot(wrapDelta(base.x - other.x, WORLD_WIDTH), wrapDelta(base.y - other.y, WORLD_HEIGHT)))
      .sort((a, b) => a - b),
  );
  const spacing = nearest[0][0];
  assert.ok(spacing > TEAM_BASE_RADIUS * 2);
  for (const [first, second, third] of nearest) {
    assert.ok(Math.abs(first - spacing) < 1e-9 && Math.abs(second - spacing) < 1e-9);
    assert.ok(third > spacing);
  }
});
