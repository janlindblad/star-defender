import { test } from "node:test";
import assert from "node:assert/strict";
import {
  STARTING_UPGRADE_RANK,
  startingUpgradeRanks,
  upgradeValue,
} from "./upgrades";

test("player attributes start at rank five with halved base values", () => {
  assert.deepEqual(startingUpgradeRanks(), {
    hull: STARTING_UPGRADE_RANK,
    engine: STARTING_UPGRADE_RANK,
    handling: STARTING_UPGRADE_RANK,
    speed: STARTING_UPGRADE_RANK,
  });

  assert.deepEqual(
    {
      hull: upgradeValue("hull", 0),
      engine: upgradeValue("engine", 0),
      handling: upgradeValue("handling", 0),
      speed: upgradeValue("speed", 0),
    },
    { hull: 50, engine: 200, handling: 1.75, speed: 250 },
  );
  assert.deepEqual(
    {
      hull: upgradeValue("hull", STARTING_UPGRADE_RANK),
      engine: upgradeValue("engine", STARTING_UPGRADE_RANK),
      handling: upgradeValue("handling", STARTING_UPGRADE_RANK),
      speed: upgradeValue("speed", STARTING_UPGRADE_RANK),
    },
    { hull: 75, engine: 300, handling: 2.625, speed: 375 },
  );
});
