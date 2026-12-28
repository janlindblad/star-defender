import { DEFAULT_GAME_SIZE, TEAM_BASE_RADIUS, WORLDS, wrapDelta, type GameSize } from "@star-defender/shared";
import type { BaseState, TeamColor, Vec2 } from "@star-defender/shared";

export type BaseDistance = "home" | "near" | "medium" | "far";

export interface BaseBearing {
  /** Screen angle in radians: 0 points right, positive turns clockwise (y grows downwards). */
  angle: number;
  distance: number;
  band: BaseDistance;
}

const NEAR_LIMIT = 600;
const MEDIUM_LIMIT = 1500;

export function distanceBand(distance: number): BaseDistance {
  if (distance < TEAM_BASE_RADIUS) return "home";
  if (distance <= NEAR_LIMIT) return "near";
  return distance <= MEDIUM_LIMIT ? "medium" : "far";
}

/** Direction and coarse distance to a team's base by the shortest way around the wrapping world. */
export function baseBearing(from: Vec2, team: TeamColor, size: GameSize = DEFAULT_GAME_SIZE): BaseBearing | undefined {
  const world = WORLDS[size];
  const base = world.bases.find((entry) => entry.team === team);
  if (!base) return undefined;
  const dx = wrapDelta(base.x - from.x, world.size);
  const dy = wrapDelta(base.y - from.y, world.size);
  const distance = Math.hypot(dx, dy);
  return { angle: Math.atan2(dy, dx), distance, band: distanceBand(distance) };
}

export type BaseAlertLevel = "none" | "shield" | "armor" | "critical";

export interface BaseAlert {
  level: BaseAlertLevel;
  /** Flash period in ms; shorter when the armor is lower. 0 when nothing flashes. */
  flashMs: number;
}

const SHIELD_ALERT_MS = 5000;
const ARMOR_ALERT_MS = 6000;
const CRITICAL_FRACTION = 0.25;
const LOW_FRACTION = 0.5;

/** Turns a stream of base states into a warning: mild for lost shield, urgent for lost armor. */
export class BaseAlertTracker {
  private lastShield: number | undefined;
  private lastArmor: number | undefined;
  private shieldHitAt = -Infinity;
  private armorHitAt = -Infinity;

  constructor(
    private readonly shieldMax: number,
    private readonly armorMax: number,
  ) {}

  reset(): void {
    this.lastShield = undefined;
    this.lastArmor = undefined;
    this.shieldHitAt = -Infinity;
    this.armorHitAt = -Infinity;
  }

  update(base: (Pick<BaseState, "shield" | "armor"> & Partial<Pick<BaseState, "maxArmor">>) | undefined, nowMs: number): BaseAlert {
    if (!base) {
      this.reset();
      return { level: "none", flashMs: 0 };
    }
    if (this.lastShield !== undefined && base.shield < this.lastShield) this.shieldHitAt = nowMs;
    if (this.lastArmor !== undefined && base.armor < this.lastArmor) this.armorHitAt = nowMs;
    this.lastShield = base.shield;
    this.lastArmor = base.armor;

    const armorMax = base.maxArmor ?? this.armorMax;
    const armorFraction = base.armor / armorMax;
    const armorHit = nowMs - this.armorHitAt < ARMOR_ALERT_MS;
    if (armorFraction <= CRITICAL_FRACTION && base.armor < armorMax) return { level: "critical", flashMs: 350 };
    if (armorHit) return { level: "armor", flashMs: armorFraction <= LOW_FRACTION ? 700 : 1200 };
    if (nowMs - this.shieldHitAt < SHIELD_ALERT_MS) return { level: "shield", flashMs: 1600 };
    return { level: "none", flashMs: 0 };
  }
}
