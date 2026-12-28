import { TEAM_COLORS, isTeamColor, type TeamColor } from "./teams";

export const TEAM_BASE_RADIUS = 256;
export const BASE_ARMOR_RADIUS = 205;
export const BASE_SHIELD_MAX = 1500;
export const BASE_ARMOR_MAX = 600;
export const BASE_ARMOR_THRESHOLD = 10;

/** Ships collide as equal-mass circles of this radius; the client draws the ship sprite to match. */
export const SHIP_RADIUS = 32;
export const SHOT_RADIUS = 4;
export const STATION_SIZE = TEAM_BASE_RADIUS * 1.8;
export const BASE_CANNON_MOUNTS = Array.from({ length: 6 }, (_, index) => {
  const angle = -Math.PI / 2 + index * Math.PI / 3;
  if (index % 3 === 0) {
    return { x: 0, y: Math.sin(angle) * (BASE_ARMOR_RADIUS - 10), angle };
  }
  // Centers of the four side platforms in the station SVG, relative to its center.
  return {
    x: Math.sign(Math.cos(angle)) * STATION_SIZE * 201 / 512,
    y: Math.sign(Math.sin(angle)) * STATION_SIZE * 85 / 512,
    angle,
  };
});

export type GameSize = "small" | "medium" | "large";
export const DEFAULT_GAME_SIZE: GameSize = "large";

function makeWorld(size: number, grid: number, staggered: boolean, teams: readonly TeamColor[]) {
  const step = size / grid;
  const bases = teams.map((team, i) => {
    const perRow = staggered ? grid / 2 : grid;
    const row = Math.floor(i / perRow);
    const col = staggered ? (i % perRow) * 2 + row % 2 : i % perRow;
    return { team, x: (col + 0.5) * step, y: (row + 0.5) * step };
  });
  return { size, bases };
}

// Square lattices; the staggered rows rotate the lattice 45 degrees without breaking it at the seams.
export const WORLDS = {
  small: makeWorld(4096, 2, true, ["red", "blue"]),
  medium: makeWorld(6144, 2, false, ["red", "blue", "green", "yellow"]),
  large: makeWorld(8192, 4, true, Object.keys(TEAM_COLORS).filter(isTeamColor)),
} satisfies Record<GameSize, ReturnType<typeof makeWorld>>;

export function isGameSize(value: unknown): value is GameSize {
  return typeof value === "string" && Object.hasOwn(WORLDS, value);
}

export const WORLD_WIDTH = WORLDS[DEFAULT_GAME_SIZE].size;
export const WORLD_HEIGHT = WORLD_WIDTH;
export const TEAM_BASES = WORLDS[DEFAULT_GAME_SIZE].bases;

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
