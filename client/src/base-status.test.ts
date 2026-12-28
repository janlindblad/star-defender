import { test } from "node:test";
import assert from "node:assert/strict";
import { TEAM_BASES, WORLD_WIDTH } from "@star-defender/shared";
import { BaseAlertTracker, baseBearing, distanceBand } from "./base-status";

const base = TEAM_BASES[0];

test("the bearing points to the base the short way around the wrapping world", () => {
  const east = baseBearing({ x: base.x - 1000, y: base.y }, base.team)!;
  assert.ok(Math.abs(east.angle) < 1e-9);
  assert.equal(east.band, "medium");

  // Placed just across the world edge, the base is reached by going left, not right.
  const across = baseBearing({ x: base.x + WORLD_WIDTH / 2 - 100, y: base.y }, base.team)!;
  assert.ok(Math.abs(Math.abs(across.angle) - Math.PI) < 1e-9);

  const below = baseBearing({ x: base.x, y: base.y - 400 }, base.team)!;
  assert.ok(Math.abs(below.angle - Math.PI / 2) < 1e-9, "y grows downwards on screen");
});

test("distance is reported in home, near, medium and far bands", () => {
  assert.deepEqual([100, 400, 1000, 2000].map(distanceBand), ["home", "near", "medium", "far"]);
});

test("a base losing shield gives a mild warning that fades, losing armor an urgent one", () => {
  const tracker = new BaseAlertTracker(1000, 600);
  assert.equal(tracker.update({ shield: 1000, armor: 600 }, 0).level, "none");
  assert.equal(tracker.update({ shield: 900, armor: 600 }, 100).level, "shield");
  assert.equal(tracker.update({ shield: 900, armor: 600 }, 5000).level, "shield");
  assert.equal(tracker.update({ shield: 900, armor: 600 }, 5200).level, "none");
  const armorHit = tracker.update({ shield: 0, armor: 500 }, 6000);
  assert.equal(armorHit.level, "armor");
  assert.equal(tracker.update({ shield: 0, armor: 500 }, 12100).level, "none");
});

test("armor warnings flash faster as armor drops and stay on when critical", () => {
  const tracker = new BaseAlertTracker(1000, 600);
  tracker.update({ shield: 0, armor: 600 }, 0);
  const high = tracker.update({ shield: 0, armor: 500 }, 10);
  const medium = tracker.update({ shield: 0, armor: 250 }, 20);
  const critical = tracker.update({ shield: 0, armor: 100 }, 30);
  assert.ok(high.flashMs > medium.flashMs && medium.flashMs > critical.flashMs);
  assert.equal(critical.level, "critical");
  assert.equal(tracker.update({ shield: 0, armor: 100 }, 60000).level, "critical");
});

test("a repaired or respawned base does not trigger a warning", () => {
  const tracker = new BaseAlertTracker(1000, 600);
  tracker.update({ shield: 100, armor: 600 }, 0);
  assert.equal(tracker.update({ shield: 1000, armor: 600 }, 20000).level, "none");
  tracker.update(undefined, 20100);
  assert.equal(tracker.update({ shield: 50, armor: 600 }, 20200).level, "none");
});

test("armor warnings use the boosted maximum", () => {
  const tracker = new BaseAlertTracker(1000, 600);
  tracker.update({ shield: 0, armor: 900, maxArmor: 900 }, 0);
  assert.equal(tracker.update({ shield: 0, armor: 200, maxArmor: 900 }, 10).level, "critical");
});
