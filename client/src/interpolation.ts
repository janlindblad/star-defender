import {
  WORLD_WIDTH,
  wrap,
  wrapDelta,
  type AsteroidState,
  type MissileState,
  type ShipState,
  type Vec2,
} from "@star-defender/shared";

function lerpAngle(a: number, b: number, t: number): number {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + d * t;
}

export function interpolatePosition(a: Vec2, b: Vec2, t: number, size = WORLD_WIDTH): Vec2 {
  return {
    x: wrap(a.x + wrapDelta(b.x - a.x, size) * t, size),
    y: wrap(a.y + wrapDelta(b.y - a.y, size) * t, size),
  };
}

export function interpolateShip(a: ShipState, b: ShipState, t: number, size = WORLD_WIDTH): ShipState {
  return {
    ...b,
    pos: interpolatePosition(a.pos, b.pos, t, size),
    velocity: {
      x: a.velocity.x + (b.velocity.x - a.velocity.x) * t,
      y: a.velocity.y + (b.velocity.y - a.velocity.y) * t,
    },
    angle: lerpAngle(a.angle, b.angle, t),
    throttle: a.throttle + (b.throttle - a.throttle) * t,
    aimOffset: lerpAngle(a.aimOffset, b.aimOffset, t),
  };
}

export function interpolateAsteroid(a: AsteroidState, b: AsteroidState, t: number, size = WORLD_WIDTH): AsteroidState {
  return {
    ...b,
    pos: interpolatePosition(a.pos, b.pos, t, size),
    angle: lerpAngle(a.angle, b.angle, t),
  };
}

export function interpolateMissile(a: MissileState, b: MissileState, t: number, size = WORLD_WIDTH): MissileState {
  return { ...b, pos: interpolatePosition(a.pos, b.pos, t, size), angle: lerpAngle(a.angle, b.angle, t) };
}
