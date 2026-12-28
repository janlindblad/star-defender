import type { Vec2 } from "./protocol";
import { WORLD_HEIGHT, WORLD_WIDTH, wrap } from "./world";

/** How long an explosion animation lasts. */
export const EXPLOSION_DURATION_MS = 3000;

/** Furthest distance from its center at which any part of an explosion is drawn. */
export const EXPLOSION_REACH = 170;

/** How quickly the drifting wreck loses its speed (1/s). */
const DRIFT_DRAG = 1.5;

/**
 * Where an explosion is centered `ageMs` after it started. The blast keeps drifting with the
 * destroyed ship's velocity, slowing down exponentially. Purely visual: nothing collides with it.
 */
export function explosionCenter(origin: Vec2, vx: number, vy: number, ageMs: number): Vec2 {
  const t = ageMs / 1000;
  const travel = (1 - Math.exp(-DRIFT_DRAG * t)) / DRIFT_DRAG;
  return { x: wrap(origin.x + vx * travel, WORLD_WIDTH), y: wrap(origin.y + vy * travel, WORLD_HEIGHT) };
}
