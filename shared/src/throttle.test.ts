import { test } from "node:test";
import assert from "node:assert/strict";
import { THROTTLE_DECAY_S, THROTTLE_RAMP_S, THROTTLE_START, nextThrottle } from "./throttle";

function run(seconds: number, thrusting: boolean, from = 0, dt = 1 / 120): number {
  let throttle = from;
  for (let i = 0; i < Math.round(seconds / dt); i++) throttle = nextThrottle(throttle, thrusting, dt);
  return throttle;
}

test("holding thrust starts at the initial level and reaches full thrust after the ramp time", () => {
  assert.ok(Math.abs(nextThrottle(0, true, 1e-9) - THROTTLE_START) < 1e-6);
  const half = run(THROTTLE_RAMP_S / 2, true);
  assert.ok(half > THROTTLE_START && half < 1);
  assert.ok(Math.abs(run(THROTTLE_RAMP_S, true) - 1) < 0.01);
  assert.equal(run(THROTTLE_RAMP_S * 3, true), 1);
});

test("releasing thrust fades the throttle out, and a quick re-press keeps part of it", () => {
  assert.equal(run(THROTTLE_DECAY_S, false, 1), 0);
  const faded = run(THROTTLE_DECAY_S / 2, false, 1);
  assert.ok(faded > 0.3 && faded < 0.7);
  assert.ok(nextThrottle(0.9, true, 1 / 120) > 0.9, "a re-press does not restart from the initial level");
  assert.equal(run(1, false), 0);
});
