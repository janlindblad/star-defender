import { test } from "node:test";
import assert from "node:assert/strict";
import { TurretAim } from "./aim";

test("a mouse flick sets aim relative to the hull and tiny late movements leave it unchanged", () => {
  const aim = new TurretAim();
  aim.move(3, 0, 10, Math.PI / 2);
  assert.equal(aim.offset, 0);
  aim.move(3, 0, 20, Math.PI / 2);
  assert.equal(aim.offset, -Math.PI / 2);

  aim.move(3, 0, 30, Math.PI);
  aim.move(3, 0, 90, Math.PI);
  aim.move(0, 0, 95, Math.PI);
  assert.equal(aim.offset, -Math.PI / 2);

  aim.move(-8, 0, 160, Math.PI / 2);
  assert.equal(aim.offset, Math.PI / 2);
});

test("precision keys nudge the relative aim and reset aligns it while clearing pending mouse motion", () => {
  const aim = new TurretAim();
  aim.nudge(1);
  assert.ok(Math.abs(aim.offset - Math.PI / 90) < 1e-12);
  aim.rotate(Math.PI / 2);
  aim.nudge(-1);
  assert.ok(Math.abs(aim.offset - Math.PI / 2) < 1e-12);

  aim.move(3, 0, 10, Math.PI);
  aim.reset();
  aim.move(3, 0, 20, Math.PI);
  assert.equal(aim.offset, 0);
});
