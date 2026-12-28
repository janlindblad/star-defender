/** Thrust (as a fraction of the engine's full thrust) the moment the thrust key goes down. */
export const THROTTLE_START = 0.3;
/** Seconds of holding the key to build from the starting thrust up to full thrust. */
export const THROTTLE_RAMP_S = 1.5;
/** Seconds for a full throttle to fade out once the key is released. */
export const THROTTLE_DECAY_S = 0.3;

/**
 * Next throttle (0 = engine off, 1 = full thrust) after `dt` seconds. Holding thrust jumps up to the
 * starting level and then builds to full; releasing lets it fade, so a quick re-press keeps some of it.
 * The server uses it to scale acceleration and clients use it to size the engine flame.
 */
export function nextThrottle(throttle: number, thrusting: boolean, dt: number): number {
  if (thrusting) {
    const base = Math.max(throttle, THROTTLE_START);
    return Math.min(1, base + (dt * (1 - THROTTLE_START)) / THROTTLE_RAMP_S);
  }
  return Math.max(0, throttle - dt / THROTTLE_DECAY_S);
}
