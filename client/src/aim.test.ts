import { test } from "node:test";
import assert from "node:assert/strict";
import { TurretAim } from "./aim";

test("recent relative motion sets aim and tiny late movements leave it unchanged", () => {
  const aim = new TurretAim();
  aim.move(0, -3, 10);
  assert.equal(aim.angle, undefined);
  aim.move(0, -3, 20);
  assert.equal(aim.angle, -Math.PI / 2);

  aim.move(3, 0, 30);
  aim.move(3, 0, 90);
  aim.move(0, 0, 95);
  assert.equal(aim.angle, -Math.PI / 2);

  aim.move(-8, 0, 160);
  assert.equal(aim.angle, Math.PI);
});

test("precision keys nudge by two degrees from the hull or last aim, not from stale motion", () => {
  const aim = new TurretAim();
  aim.move(3, 0, 10);
  aim.nudge(1, Math.PI);
  assert.ok(Math.abs(aim.angle! + (178 * Math.PI) / 180) < 1e-12);

  aim.move(3, 0, 20);
  assert.ok(Math.abs(aim.angle! + (178 * Math.PI) / 180) < 1e-12);
  aim.nudge(-1, 0);
  assert.ok(Math.abs(Math.abs(aim.angle!) - Math.PI) < 1e-12);
});
