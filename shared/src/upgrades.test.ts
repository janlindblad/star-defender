import { test } from "node:test";
import assert from "node:assert/strict";
import {
  STARTING_UPGRADE_RANK,
  startingUpgradeRanks,
  upgradeValue,
} from "./upgrades";

test("legacy attributes start at rank ten and the new weapon upgrades start at rank zero", () => {
  assert.deepEqual(startingUpgradeRanks(), {
    hull: STARTING_UPGRADE_RANK,
    engine: STARTING_UPGRADE_RANK,
    handling: STARTING_UPGRADE_RANK,
    speed: STARTING_UPGRADE_RANK,
    fireRate: STARTING_UPGRADE_RANK,
    shotDamage: STARTING_UPGRADE_RANK,
    cannonPattern: 0,
    laserIntensity: 0,
    laserRange: 0,
    boostDuration: STARTING_UPGRADE_RANK,
    boostSpeed: STARTING_UPGRADE_RANK,
    boostRecharge: STARTING_UPGRADE_RANK,
  });

  assert.deepEqual(
    {
      hull: upgradeValue("hull", 0),
      engine: upgradeValue("engine", 0),
      handling: upgradeValue("handling", 0),
      speed: upgradeValue("speed", 0),
      fireRate: upgradeValue("fireRate", 0),
      shotDamage: upgradeValue("shotDamage", 0),
    },
    { hull: 25, engine: 100, handling: 0.875, speed: 125, fireRate: 0.25, shotDamage: 5 },
  );
  assert.deepEqual(
    {
      hull: upgradeValue("hull", STARTING_UPGRADE_RANK),
      engine: upgradeValue("engine", STARTING_UPGRADE_RANK),
      handling: upgradeValue("handling", STARTING_UPGRADE_RANK),
      speed: upgradeValue("speed", STARTING_UPGRADE_RANK),
      fireRate: upgradeValue("fireRate", STARTING_UPGRADE_RANK),
      shotDamage: upgradeValue("shotDamage", STARTING_UPGRADE_RANK),
    },
    { hull: 75, engine: 300, handling: 2.625, speed: 375, fireRate: 0.75, shotDamage: 15 },
  );
  assert.deepEqual(
    {
      hull: upgradeValue("hull", STARTING_UPGRADE_RANK + 1),
      engine: upgradeValue("engine", STARTING_UPGRADE_RANK + 1),
      // Floating point: 0.2 * 11 is not exactly 2.2.
      handling: Number(upgradeValue("handling", STARTING_UPGRADE_RANK + 1).toFixed(9)),
      speed: upgradeValue("speed", STARTING_UPGRADE_RANK + 1),
      fireRate: upgradeValue("fireRate", STARTING_UPGRADE_RANK + 1),
      shotDamage: upgradeValue("shotDamage", STARTING_UPGRADE_RANK + 1),
    },
    { hull: 80, engine: 320, handling: 2.8, speed: 400, fireRate: 0.8, shotDamage: 16 },
  );
});
