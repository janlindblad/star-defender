import {
  MAX_HP,
  SHIP_MAX_SPEED,
  SHIP_THRUST,
  SHIP_TURN_RATE,
  SHOT_DAMAGE,
  SHOT_FIRE_RATE,
} from "./world";
import type { WeaponType } from "./weapons";

export const STARTING_SKILL_POINTS = 6;
export const STARTING_UPGRADE_RANK = 10;
export const UPGRADE_BONUS_PER_RANK = 0.2;

export const UPGRADE_DEFINITIONS = {
  hull: { label: "Hull", description: "Maximum hit points", baseValue: MAX_HP, unit: "HP" },
  engine: { label: "Engine", description: "Thrust", baseValue: SHIP_THRUST, unit: "units/s^2" },
  handling: { label: "Handling", description: "Turn rate", baseValue: SHIP_TURN_RATE, unit: "rad/s" },
  speed: { label: "Top speed", description: "Maximum speed", baseValue: SHIP_MAX_SPEED, unit: "units/s" },
  fireRate: { label: "Shot fire rate", description: "Shots fired per second", baseValue: SHOT_FIRE_RATE, unit: "shots/s" },
  shotDamage: { label: "Shot damage", description: "Damage dealt by each shot", baseValue: SHOT_DAMAGE, unit: "damage" },
  boostDuration: { label: "Boost duration", description: "Longer bursts and slower loss of extra speed afterward", baseValue: 0.25, unit: "s" },
  boostSpeed: { label: "Boost speed", description: "Extra top speed while boosting; upgrade to break rocks with fast rams", baseValue: 75, unit: "units/s" },
  boostRecharge: { label: "Boost recharge", description: "Charge restored per second; upgrade to hold Boost and fire again when ready", baseValue: 100 / 15, unit: "%/s" },
} as const;

export type UpgradeAttribute = keyof typeof UPGRADE_DEFINITIONS;
export type UpgradeRanks = Record<UpgradeAttribute, number>;

export interface PlayerProgression {
  skillPoints: number;
  asteroidPoints: number;
  upgrades: UpgradeRanks;
  inBase: boolean;
  /** The last equipped weapon; cannot fire while a switch is pending. */
  weapon: WeaponType;
  pendingWeapon?: WeaponType;
  /** Missiles left to fire. */
  missiles: number;
  /** Booster charge from 0 (empty) to 1 (ready). */
  boostCharge: number;
}

export type UpgradeFailureReason = "outside-base" | "no-points";
export type RefundFailureReason = "outside-base" | "no-rank";

export function isUpgradeAttribute(value: unknown): value is UpgradeAttribute {
  return typeof value === "string" && Object.hasOwn(UPGRADE_DEFINITIONS, value);
}

export function upgradeValue(attribute: UpgradeAttribute, rank: number): number {
  return UPGRADE_DEFINITIONS[attribute].baseValue * (1 + UPGRADE_BONUS_PER_RANK * rank);
}

export function startingUpgradeRanks(): UpgradeRanks {
  return {
    hull: STARTING_UPGRADE_RANK,
    engine: STARTING_UPGRADE_RANK,
    handling: STARTING_UPGRADE_RANK,
    speed: STARTING_UPGRADE_RANK,
    fireRate: STARTING_UPGRADE_RANK,
    shotDamage: STARTING_UPGRADE_RANK,
    boostDuration: STARTING_UPGRADE_RANK,
    boostSpeed: STARTING_UPGRADE_RANK,
    boostRecharge: STARTING_UPGRADE_RANK,
  };
}
