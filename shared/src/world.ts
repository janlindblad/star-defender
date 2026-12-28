import { TEAM_COLORS, isTeamColor } from "./teams";

export const WORLD_WIDTH = 4096;
export const WORLD_HEIGHT = 4096;

export const TEAM_BASE_RADIUS = 256;
export const BASE_ARMOR_RADIUS = 205;
export const BASE_SHIELD_MAX = 1500;
export const BASE_ARMOR_MAX = 600;
export const BASE_ARMOR_THRESHOLD = 10;

/** Ships collide as equal-mass circles of this radius; the client draws the ship sprite to match. */
export const SHIP_RADIUS = 32;
export const SHOT_RADIUS = 4;
const BASE_RING_RADIUS = 1250;
const teams = Object.keys(TEAM_COLORS).filter(isTeamColor);

export const TEAM_BASES = teams.map((team, index) => {
  const angle = (index / teams.length) * Math.PI * 2;
  return {
    team,
    x: WORLD_WIDTH / 2 + Math.cos(angle) * BASE_RING_RADIUS,
    y: WORLD_HEIGHT / 2 + Math.sin(angle) * BASE_RING_RADIUS,
  };
});

/** Side length of a player's square viewport in world units (same visibility in every direction). */
export const VIEW_SIZE = 900;

export const TICK_RATE = 30;
export const MAX_SPEED = 500;

export const MAX_HP = 25;
export const MAX_ARMOR = 30;
export const ARMOR_THRESHOLD = 5;
export const ARMOR_THRESHOLD_RETENTION = 0.9;
export const SHIP_THRUST = 100;
export const SHIP_TURN_RATE = 0.875;
export const SHIP_MAX_SPEED = 125;
export const SHOT_FIRE_RATE = 0.25;
export const SHOT_DAMAGE = 5;

/** Wraps a coordinate into [0, size). */
export function wrap(value: number, size: number): number {
  return ((value % size) + size) % size;
}

/** Shortest signed distance for a delta on a wrapping axis, in [-size/2, size/2). */
export function wrapDelta(delta: number, size: number): number {
  return wrap(delta + size / 2, size) - size / 2;
}
