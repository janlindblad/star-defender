/** Base damage at the reference impact speed, by where on the ship's own hull the contact is. */
const NOSE_DAMAGE = 5;
const SIDE_DAMAGE = 15;
const REAR_DAMAGE = 30;

/** Impact speed (units/s) at which the base damage applies; damage scales linearly with speed. */
const REFERENCE_IMPACT_SPEED = 300;
const MAX_SPEED_FACTOR = 2.5;

/**
 * Damage by contact angle: `theta` is the angle between the ship's heading and the
 * direction to the contact point (0 = nose, PI/2 = side, PI = rear). Linear between
 * the nose, side and rear anchor values.
 */
export function hullDamage(theta: number): number {
  const half = Math.PI / 2;
  return theta <= half
    ? NOSE_DAMAGE + ((SIDE_DAMAGE - NOSE_DAMAGE) * theta) / half
    : SIDE_DAMAGE + ((REAR_DAMAGE - SIDE_DAMAGE) * (theta - half)) / half;
}

export function impactDamage(theta: number, impactSpeed: number): number {
  return hullDamage(theta) * Math.min(impactSpeed / REFERENCE_IMPACT_SPEED, MAX_SPEED_FACTOR);
}
