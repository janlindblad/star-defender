export const WORLD_WIDTH = 4096;
export const WORLD_HEIGHT = 4096;

/** Side length of a player's square viewport in world units (same visibility in every direction). */
export const VIEW_SIZE = 900;

export const TICK_RATE = 30;

export const MAX_HP = 100;

/** Wraps a coordinate into [0, size). */
export function wrap(value: number, size: number): number {
  return ((value % size) + size) % size;
}

/** Shortest signed distance for a delta on a wrapping axis, in [-size/2, size/2). */
export function wrapDelta(delta: number, size: number): number {
  return wrap(delta + size / 2, size) - size / 2;
}
