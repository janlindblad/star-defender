import {
  MAX_HP,
  DEFAULT_TEAM,
  VIEW_SIZE,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  wrap,
  wrapDelta,
  type AsteroidState,
  type InputState,
  type ShipState,
  type TeamColor,
} from "@star-defender/shared";
import { impactDamage } from "./collision";

const TURN_RATE = 3.5; // rad/s
const THRUST = 400; // units/s^2
const DRAG = 0.4; // fraction of velocity lost per second
const MAX_SPEED = 500; // units/s
const ASTEROID_AREA_PER_OBJECT = 300 * 300;
const ASTEROID_COUNT_VARIATION = 0.2;
const ASTEROID_MAX_SPEED = 24;
const ASTEROID_RESTITUTION = 1;
/** Extra margin beyond the viewport within which other ships are still sent. */
const INTEREST_MARGIN = 150;

/** Ships collide as equal-mass circles of this radius. */
const SHIP_RADIUS = 16;
const RESTITUTION = 0.8;
const RESPAWN_DELAY = 3; // s
/** Spawn spots keep at least this distance from other live ships when possible. */
const SPAWN_CLEARANCE = 200;
/** Physics substep limit; keeps relative motion per substep well below the ship diameter. */
const MAX_SUBSTEP = 1 / 120;

interface Ship {
  id: string;
  name: string;
  team: TeamColor;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  hp: number;
  /** Seconds until respawn while destroyed (hp is 0), otherwise 0. */
  respawnTimer: number;
  input: InputState;
}

interface Asteroid extends AsteroidState {
  vx: number;
  vy: number;
  rotationSpeed: number;
}

const NO_INPUT: InputState = { thrust: false, turn: 0, fire: false };

export class Game {
  tick = 0;
  private ships = new Map<string, Ship>();
  private asteroids: Asteroid[];

  constructor() {
    const averageCount = (WORLD_WIDTH * WORLD_HEIGHT) / ASTEROID_AREA_PER_OBJECT;
    const count = Math.round(
      averageCount * (1 - ASTEROID_COUNT_VARIATION + Math.random() * ASTEROID_COUNT_VARIATION * 2),
    );
    this.asteroids = Array.from({ length: count }, (_, i) => {
      const speed = Math.random() < 0.5 ? 0 : Math.random() * ASTEROID_MAX_SPEED;
      const direction = Math.random() * Math.PI * 2;
      return {
        id: `asteroid-${i}`,
        pos: { x: Math.random() * WORLD_WIDTH, y: Math.random() * WORLD_HEIGHT },
        radius: 28 + Math.random() * 42,
        angle: Math.random() * Math.PI * 2,
        vx: Math.cos(direction) * speed,
        vy: Math.sin(direction) * speed,
        rotationSpeed: (Math.random() < 0.5 ? -1 : 1) * (0.15 + Math.random() * 0.6),
      };
    });
  }

  get playerCount(): number {
    return this.ships.size;
  }

  addShip(
    id: string,
    name: string,
    spawn: { x?: number; y?: number; angle?: number; vx?: number; vy?: number } = {},
    team: TeamColor = DEFAULT_TEAM,
  ): void {
    const ship: Ship = {
      id,
      name,
      team,
      x: 0,
      y: 0,
      vx: spawn.vx ?? 0,
      vy: spawn.vy ?? 0,
      angle: spawn.angle ?? Math.random() * Math.PI * 2,
      hp: MAX_HP,
      respawnTimer: 0,
      input: NO_INPUT,
    };
    if (spawn.x !== undefined && spawn.y !== undefined) {
      ship.x = spawn.x;
      ship.y = spawn.y;
    } else {
      this.placeAtFreeSpot(ship);
    }
    this.ships.set(id, ship);
  }

  removeShip(id: string): void {
    this.ships.delete(id);
  }

  setInput(id: string, input: InputState): void {
    const ship = this.ships.get(id);
    if (ship) ship.input = input;
  }

  /** Whole seconds until the ship respawns, or undefined if it is alive. */
  respawnIn(id: string): number | undefined {
    const ship = this.ships.get(id);
    return ship && ship.hp <= 0 ? Math.ceil(ship.respawnTimer) : undefined;
  }

  step(dt: number): void {
    this.tick++;
    const substeps = Math.max(1, Math.ceil(dt / MAX_SUBSTEP));
    const h = dt / substeps;
    for (let i = 0; i < substeps; i++) {
      this.moveAsteroids(h);
      this.collideAsteroids();
      this.move(h);
      this.collide();
    }
    for (const s of this.ships.values()) {
      if (s.hp > 0) continue;
      s.respawnTimer -= dt;
      if (s.respawnTimer <= 0) this.respawn(s);
    }
  }

  private moveAsteroids(dt: number): void {
    for (const asteroid of this.asteroids) {
      asteroid.angle += asteroid.rotationSpeed * dt;
      asteroid.pos.x = wrap(asteroid.pos.x + asteroid.vx * dt, WORLD_WIDTH);
      asteroid.pos.y = wrap(asteroid.pos.y + asteroid.vy * dt, WORLD_HEIGHT);
    }
  }

  /** Asteroids are equal-mass circles with perfectly elastic (restitution 1) collisions. */
  private collideAsteroids(): void {
    for (let i = 0; i < this.asteroids.length; i++) {
      const a = this.asteroids[i];
      for (let j = i + 1; j < this.asteroids.length; j++) {
        const b = this.asteroids[j];
        const dx = wrapDelta(b.pos.x - a.pos.x, WORLD_WIDTH);
        const dy = wrapDelta(b.pos.y - a.pos.y, WORLD_HEIGHT);
        const minDistance = a.radius + b.radius;
        const distance = Math.hypot(dx, dy);
        if (distance >= minDistance) continue;

        const nx = distance > 1e-6 ? dx / distance : 1;
        const ny = distance > 1e-6 ? dy / distance : 0;
        const push = (minDistance - distance) / 2;
        a.pos.x = wrap(a.pos.x - nx * push, WORLD_WIDTH);
        a.pos.y = wrap(a.pos.y - ny * push, WORLD_HEIGHT);
        b.pos.x = wrap(b.pos.x + nx * push, WORLD_WIDTH);
        b.pos.y = wrap(b.pos.y + ny * push, WORLD_HEIGHT);

        const approach = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (approach >= 0) continue;

        const impulse = (-(1 + ASTEROID_RESTITUTION) * approach) / 2;
        a.vx -= impulse * nx;
        a.vy -= impulse * ny;
        b.vx += impulse * nx;
        b.vy += impulse * ny;
      }
    }
  }

  private move(dt: number): void {
    for (const s of this.ships.values()) {
      if (s.hp <= 0) continue;
      s.angle += s.input.turn * TURN_RATE * dt;
      if (s.input.thrust) {
        s.vx += Math.cos(s.angle) * THRUST * dt;
        s.vy += Math.sin(s.angle) * THRUST * dt;
      }
      const drag = Math.max(0, 1 - DRAG * dt);
      s.vx *= drag;
      s.vy *= drag;
      const speed = Math.hypot(s.vx, s.vy);
      if (speed > MAX_SPEED) {
        s.vx *= MAX_SPEED / speed;
        s.vy *= MAX_SPEED / speed;
      }
      s.x = wrap(s.x + s.vx * dt, WORLD_WIDTH);
      s.y = wrap(s.y + s.vy * dt, WORLD_HEIGHT);
      this.resolveAsteroidCollisions(s);
    }
  }

  private resolveAsteroidCollisions(ship: Ship): void {
    for (const asteroid of this.asteroids) {
      let dx = wrapDelta(ship.x - asteroid.pos.x, WORLD_WIDTH);
      let dy = wrapDelta(ship.y - asteroid.pos.y, WORLD_HEIGHT);
      const minDistance = SHIP_RADIUS + asteroid.radius;
      const distance = Math.hypot(dx, dy);
      if (distance >= minDistance) continue;

      if (distance === 0) {
        dx = Math.cos(ship.angle);
        dy = Math.sin(ship.angle);
      } else {
        dx /= distance;
        dy /= distance;
      }

      ship.x = wrap(asteroid.pos.x + dx * minDistance, WORLD_WIDTH);
      ship.y = wrap(asteroid.pos.y + dy * minDistance, WORLD_HEIGHT);

      const relativeVx = ship.vx - asteroid.vx;
      const relativeVy = ship.vy - asteroid.vy;
      const closingSpeed = relativeVx * dx + relativeVy * dy;
      if (closingSpeed < 0) {
        const rebound = 1.6 * closingSpeed;
        ship.vx -= rebound * dx;
        ship.vy -= rebound * dy;
        this.damage(ship, contactAngle(ship, -dx, -dy), -closingSpeed);
        if (ship.hp <= 0) break;
      }
    }
  }

  /** Pairwise ship collisions (O(n^2); fine for a few dozen players). */
  private collide(): void {
    const ships = [...this.ships.values()];
    const minDist = SHIP_RADIUS * 2;
    for (let i = 0; i < ships.length; i++) {
      for (let j = i + 1; j < ships.length; j++) {
        const a = ships[i];
        const b = ships[j];
        if (a.hp <= 0 || b.hp <= 0) continue;
        const dx = wrapDelta(b.x - a.x, WORLD_WIDTH);
        const dy = wrapDelta(b.y - a.y, WORLD_HEIGHT);
        const dist = Math.hypot(dx, dy);
        if (dist >= minDist) continue;

        // Unit normal from a to b.
        const nx = dist > 1e-6 ? dx / dist : 1;
        const ny = dist > 1e-6 ? dy / dist : 0;

        // Separate the ships so they never overlap.
        const push = (minDist - dist) / 2;
        a.x = wrap(a.x - nx * push, WORLD_WIDTH);
        a.y = wrap(a.y - ny * push, WORLD_HEIGHT);
        b.x = wrap(b.x + nx * push, WORLD_WIDTH);
        b.y = wrap(b.y + ny * push, WORLD_HEIGHT);

        const approach = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (approach >= 0) continue; // already separating

        // Equal masses: exchange impulse along the normal (conserves total momentum).
        const impulse = (-(1 + RESTITUTION) * approach) / 2;
        a.vx -= impulse * nx;
        a.vy -= impulse * ny;
        b.vx += impulse * nx;
        b.vy += impulse * ny;

        if (a.team !== b.team) {
          const impactSpeed = -approach;
          this.damage(a, contactAngle(a, nx, ny), impactSpeed);
          this.damage(b, contactAngle(b, -nx, -ny), impactSpeed);
        }
      }
    }
  }

  private damage(ship: Ship, theta: number, impactSpeed: number): void {
    ship.hp -= impactDamage(theta, impactSpeed);
    if (ship.hp <= 0) {
      ship.hp = 0;
      ship.respawnTimer = RESPAWN_DELAY;
      ship.vx = 0;
      ship.vy = 0;
    }
  }

  private respawn(ship: Ship): void {
    ship.hp = MAX_HP;
    ship.respawnTimer = 0;
    ship.vx = 0;
    ship.vy = 0;
    this.placeAtFreeSpot(ship);
  }

  private placeAtFreeSpot(ship: Ship): void {
    for (let attempt = 0; attempt < 20; attempt++) {
      ship.x = Math.random() * WORLD_WIDTH;
      ship.y = Math.random() * WORLD_HEIGHT;
      ship.angle = Math.random() * Math.PI * 2;
      const crowded = [...this.ships.values()].some(
        (o) =>
          o !== ship &&
          o.hp > 0 &&
          Math.hypot(wrapDelta(o.x - ship.x, WORLD_WIDTH), wrapDelta(o.y - ship.y, WORLD_HEIGHT)) <
            SPAWN_CLEARANCE,
      );
      if (!crowded) return;
    }
  }

  /**
   * Live ships within the viewer's (wrapped) viewport plus a margin. The viewer is always
   * included, even when destroyed (hp 0, frozen in place) so the camera has somewhere to stay.
   */
  snapshotFor(viewerId: string): ShipState[] {
    const viewer = this.ships.get(viewerId);
    if (!viewer) return [];
    const half = VIEW_SIZE / 2 + INTEREST_MARGIN;
    const result: ShipState[] = [];
    for (const s of this.ships.values()) {
      if (
        s === viewer ||
        (s.hp > 0 &&
          Math.abs(wrapDelta(s.x - viewer.x, WORLD_WIDTH)) <= half &&
          Math.abs(wrapDelta(s.y - viewer.y, WORLD_HEIGHT)) <= half)
      ) {
        result.push({
          id: s.id,
          name: s.name,
          team: s.team,
          pos: { x: s.x, y: s.y },
          angle: s.angle,
          hp: Math.ceil(s.hp),
        });
      }
    }
    return result;
  }

  /** Asteroids within the viewer's (wrapped) viewport plus a margin. */
  asteroidsFor(viewerId: string): AsteroidState[] {
    const viewer = this.ships.get(viewerId);
    if (!viewer) return [];
    const half = VIEW_SIZE / 2 + INTEREST_MARGIN;
    return this.asteroids
      .filter(
        (asteroid) =>
          Math.abs(wrapDelta(asteroid.pos.x - viewer.x, WORLD_WIDTH)) <= half + asteroid.radius &&
          Math.abs(wrapDelta(asteroid.pos.y - viewer.y, WORLD_HEIGHT)) <= half + asteroid.radius,
      )
      .map(({ id, pos, radius, angle }) => ({ id, pos: { ...pos }, radius, angle }));
  }
}

/** Angle between the ship's heading and the direction (dirX, dirY) to the contact point, in [0, PI]. */
function contactAngle(ship: Ship, dirX: number, dirY: number): number {
  const dot = Math.cos(ship.angle) * dirX + Math.sin(ship.angle) * dirY;
  return Math.acos(Math.max(-1, Math.min(1, dot)));
}
