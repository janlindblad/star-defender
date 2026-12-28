import {
  TEAM_BASE_RADIUS,
  TEAM_BASES,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  wrap,
  wrapDelta,
  type TeamColor,
  type Vec2,
} from "@star-defender/shared";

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

/** First contact along a displacement in the wrapping world, or Infinity on a miss. */
export function circleHitTime(start: Vec2, dx: number, dy: number, center: Vec2, radius: number): number {
  const x = wrapDelta(start.x - center.x, WORLD_WIDTH);
  const y = wrapDelta(start.y - center.y, WORLD_HEIGHT);
  const gap = x * x + y * y - radius * radius;
  if (gap <= 0) return 0;
  const approach = x * dx + y * dy;
  const discriminant = approach * approach - (dx * dx + dy * dy) * gap;
  if (approach >= 0 || discriminant < 0) return Infinity;
  const time = gap / (-approach + Math.sqrt(discriminant));
  return time <= 1 ? time : Infinity;
}

export function moveAgainstBases(
  pos: Vec2,
  body: { vx: number; vy: number },
  radius: number,
  dx: number,
  dy: number,
  team?: TeamColor,
  barriers: readonly { x: number; y: number; team: TeamColor; radius: number }[] =
    TEAM_BASES.map((base) => ({ ...base, radius: TEAM_BASE_RADIUS })),
): boolean {
  const travelSquared = dx * dx + dy * dy;
  for (const base of barriers) {
    if (base.team === team || base.radius <= 0) continue;
    const reach = base.radius + radius;
    const x = wrapDelta(pos.x - base.x, WORLD_WIDTH);
    const y = wrapDelta(pos.y - base.y, WORLD_HEIGHT);
    const gap = x * x + y * y - reach * reach;
    let t = 0;
    if (gap > 0) {
      // Sweep the center against the expanded shield, including glancing hits.
      const approach = x * dx + y * dy;
      const discriminant = approach * approach - travelSquared * gap;
      if (approach >= 0 || discriminant <= 0) continue;
      t = gap / (-approach + Math.sqrt(discriminant));
      if (t > 1) continue;
    } else if (gap === 0 && x * dx + y * dy >= 0) {
      continue;
    }

    const contactX = x + dx * t;
    const contactY = y + dy * t;
    const distance = Math.hypot(contactX, contactY);
    const nx = distance > 0 ? contactX / distance : 1;
    const ny = distance > 0 ? contactY / distance : 0;
    const inwardSpeed = body.vx * nx + body.vy * ny;
    if (inwardSpeed < 0) {
      body.vx -= 2 * inwardSpeed * nx;
      body.vy -= 2 * inwardSpeed * ny;
    }
    // Stay just outside the shield to keep roundoff from trapping outward motion.
    pos.x = wrap(base.x + nx * (reach + 1e-9), WORLD_WIDTH);
    pos.y = wrap(base.y + ny * (reach + 1e-9), WORLD_HEIGHT);
    return true;
  }
  pos.x = wrap(pos.x + dx, WORLD_WIDTH);
  pos.y = wrap(pos.y + dy, WORLD_HEIGHT);
  return false;
}
