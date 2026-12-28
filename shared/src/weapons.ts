import { VIEW_SIZE } from "./world";

export const WEAPON_DEFINITIONS = {
  cannon: { label: "Cannon", description: "Fires solid shots at your shot fire rate" },
  laser: {
    label: "Laser",
    description: "Hold the beam steady to build power. Especially effective against base shields.",
  },
  missile: {
    label: "Missiles",
    description: "One guided missile at a time; steer with Z / X or J / K. It explodes on impact",
  },
} as const;

export type WeaponType = keyof typeof WEAPON_DEFINITIONS;

export const DEFAULT_WEAPON: WeaponType = "cannon";
export const WEAPON_SLOTS = ["cannon", "laser", "missile"] as const satisfies readonly WeaponType[];
export const WEAPON_SWITCH_DELAY = 0.35; // s

export const CANNON_MODES = ["single", "double", "spread"] as const;
export type CannonMode = (typeof CANNON_MODES)[number];
export const CANNON_MODE_LABELS: Record<CannonMode, string> = {
  single: "Single shot",
  double: "Double forward",
  spread: "Triple spread",
};
export const CANNON_DOUBLE_DELAY = 0.08; // s
export const CANNON_SPREAD_ANGLE = Math.PI / 6;

/** Total length of a laser beam, including its bounces: about a screen width. */
export const LASER_RANGE = VIEW_SIZE;
export const LASER_MAX_BOUNCES = 2;
/** Fraction of the beam's potency lost at each bounce. */
export const LASER_BOUNCE_LOSS = 0.25;
export const LASER_FOCUS_SECONDS = 3;
export const LASER_FOCUS_MULTIPLIER = 4;
export const LASER_SHIELD_MULTIPLIER = 6;

/** Missiles a ship carries; refilled inside the home base. */
export const MISSILE_CAPACITY = 10;
export const MISSILE_SPEED = 450; // units/s
export const MISSILE_TURN_RATE = 1.6; // rad/s
export const MISSILE_LIFETIME = 4; // s
export const MISSILE_RADIUS = 6;
/** Everything whose edge is within this distance of the detonation is hit. */
export const MISSILE_BLAST_RADIUS = 90;
/** Blast damage as a multiple of the ship's upgraded shot damage. */
export const MISSILE_DAMAGE_FACTOR = 3;

export function isWeaponType(value: unknown): value is WeaponType {
  return typeof value === "string" && Object.hasOwn(WEAPON_DEFINITIONS, value);
}

export function isCannonMode(value: unknown): value is CannonMode {
  return typeof value === "string" && Object.hasOwn(CANNON_MODE_LABELS, value);
}
