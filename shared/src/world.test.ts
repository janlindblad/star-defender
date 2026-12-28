import { test } from "node:test";
import assert from "node:assert/strict";
import { wrap, wrapDelta } from "./world";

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
