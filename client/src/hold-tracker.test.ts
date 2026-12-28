import { test } from "node:test";
import assert from "node:assert/strict";
import { HoldTracker } from "./hold-tracker";

test("a control is held while any pointer holds it, even from both sidebars", () => {
  let changes = 0;
  const holds = new HoldTracker(() => changes++);
  holds.press("thrust", 1); // left sidebar finger
  holds.press("thrust", 2); // right sidebar finger
  assert.ok(holds.isHeld("thrust"));
  holds.release(1);
  assert.ok(holds.isHeld("thrust"), "still held by the other finger");
  holds.release(2);
  assert.ok(!holds.isHeld("thrust"));
  assert.equal(changes, 4);
});

test("one finger sliding off releases everything it held, and fingers are independent", () => {
  const holds = new HoldTracker();
  holds.press("left", 1);
  holds.press("fire", 2);
  assert.ok(holds.isHeld("left") && holds.isHeld("fire"));
  holds.release(1);
  assert.ok(!holds.isHeld("left"));
  assert.ok(holds.isHeld("fire"));
  holds.clear();
  assert.ok(!holds.isHeld("fire"));
});

test("pressing the same control twice with one pointer, or releasing an unknown pointer, changes nothing", () => {
  let changes = 0;
  const holds = new HoldTracker(() => changes++);
  holds.press("aimLeft", 7);
  holds.press("aimLeft", 7);
  holds.release(99);
  holds.clear();
  holds.clear();
  assert.equal(changes, 2);
});
