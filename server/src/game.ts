import {
  ARMOR_THRESHOLD,
  ARMOR_THRESHOLD_RETENTION,
  EXPLOSION_DURATION_MS,
  EXPLOSION_REACH,
  MAX_ARMOR,
  MAX_HP,
  DEFAULT_TEAM,
  SHIP_RADIUS,
  SHOT_RADIUS,
  STARTING_SKILL_POINTS,
  TEAM_BASE_RADIUS,
  TEAM_BASES,
  VIEW_SIZE,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  explosionCenter,
  nextThrottle,
  wrap,
  wrapDelta,
  startingUpgradeRanks,
  upgradeValue,
  type AsteroidState,
  type ExplosionKind,
  type ExplosionState,
  type InputState,
  type PlayerProgression,
  type RefundFailureReason,
  type UpgradeAttribute,
  type UpgradeFailureReason,
  type UpgradeRanks,
  type ShipState,
  type ShotState,
  type TeamColor,
  type Vec2,
} from "@star-defender/shared";
import { circleHitTime, impactDamage, moveAgainstBases } from "./collision";

const DRAG = 0.4; // fraction of velocity lost per second
const ASTEROID_AREA_PER_OBJECT = 500 * 500;
const ASTEROID_COUNT_VARIATION = 0.2;
const ASTEROID_MAX_SPEED = 24;
const ASTEROID_MAX_RADIUS = 70;
const MIN_FRAGMENT_RADIUS = 25;
const STATIONARY_SPLIT_SPEED = 12;
const ASTEROID_SPAWN_POINTS: Vec2[] = [];
for (let y = 128; y < WORLD_HEIGHT; y += 256) {
  for (let x = y % 512 === 128 ? 128 : 0; x < WORLD_WIDTH; x += 256) {
    const pos = { x, y };
    if (TEAM_BASES.every((base) => distanceFrom(pos, base) >= TEAM_BASE_RADIUS + ASTEROID_MAX_RADIUS + 96)) {
      ASTEROID_SPAWN_POINTS.push(pos);
    }
  }
}
const IAO_SPEED = 180;
const ASTEROID_RESTITUTION = 1;
const IAO_RESTITUTION = 0.2;
/** Extra margin beyond the viewport within which other ships are still sent. */
const INTEREST_MARGIN = 150;

const RESTITUTION = 0.8;
const RESPAWN_DELAY = 3; // s
const SHOT_SPEED = 650; // units/s
const SHOT_LIFETIME = 3; // s
/** A ship must hit an asteroid at least this fast (units/s) to throw up a dust puff, at most once per cooldown. */
const BUMP_MIN_SPEED = 120;
const BUMP_COOLDOWN_MS = 300;
/** Size given to the small ricochet spark, in world units. */
const RICOCHET_SIZE = 30;
const TIME_EPSILON = 1e-9;
/** Spawn slots inside a team base are spaced so ships leave a hull-sized gap between them. */
const SPAWN_SPACING = SHIP_RADIUS * 3 + 4;
const SPAWN_LIMIT = (TEAM_BASE_RADIUS - SHIP_RADIUS) / SPAWN_SPACING;
const SPAWN_OFFSETS: Vec2[] = [];
for (let x = -Math.floor(SPAWN_LIMIT); x <= SPAWN_LIMIT; x++) {
  for (let y = -Math.floor(SPAWN_LIMIT); y <= SPAWN_LIMIT; y++) {
    if (Math.hypot(x, y) <= SPAWN_LIMIT) {
      SPAWN_OFFSETS.push({ x: x * SPAWN_SPACING, y: y * SPAWN_SPACING });
    }
  }
}
SPAWN_OFFSETS.sort((a, b) => a.x * a.x + a.y * a.y - b.x * b.x - b.y * b.y);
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
  maxHp: number;
  armor: number;
  armorThreshold: number;
  skillPoints: number;
  /** Engine output, 0 (off) to 1 (full thrust); builds while thrust is held. Drives the engine flame. */
  throttle: number;
  upgrades: UpgradeRanks;
  /** Seconds until respawn while destroyed (hp is 0), otherwise 0. */
  respawnTimer: number;
  shotCooldown: number;
  firePressed: boolean;
  /** Simulated time of the last asteroid bump effect, to keep a ship rubbing along a rock from spamming them. */
  lastBumpMs: number;
  input: InputState;
}

interface Asteroid extends AsteroidState {
  origin: { radius: number };
  vx: number;
  vy: number;
  rotationSpeed: number;
}

interface Shot extends ShotState {
  ownerId: string;
  team: TeamColor;
  vx: number;
  vy: number;
  damage: number;
  remaining: number;
}

const NO_INPUT: InputState = { thrust: false, turn: 0, fire: false };

export class Game {
  tick = 0;
  private ships = new Map<string, Ship>();
  private asteroids: Asteroid[];
  /** Simulated time in ms; explosions are aged against it. */
  private clockMs = 0;
  private nextExplosionId = 1;
  /** Ship explosions in progress. A visual effect only: nothing in the simulation reads these. */
  private explosions: (Omit<ExplosionState, "age"> & { startedMs: number })[] = [];
  private shots: Shot[] = [];
  private pendingAsteroids = new Set<Asteroid["origin"]>();
  private nextAsteroidId = 1;
  private nextShotId = 1;

  constructor() {
    const averageCount = (WORLD_WIDTH * WORLD_HEIGHT) / ASTEROID_AREA_PER_OBJECT;
    const count = Math.round(
      averageCount * (1 - ASTEROID_COUNT_VARIATION + Math.random() * ASTEROID_COUNT_VARIATION * 2),
    );
    this.asteroids = Array.from({ length: count }, (_, i) => {
      const indomitable = i === 0;
      const radius = 28 + Math.random() * (ASTEROID_MAX_RADIUS - 28);
      let pos: Vec2;
      do {
        pos = { x: Math.random() * WORLD_WIDTH, y: Math.random() * WORLD_HEIGHT };
      } while (TEAM_BASES.some((base) => distanceFrom(pos, base) < TEAM_BASE_RADIUS + radius));
      return this.createAsteroid({ radius }, pos, indomitable);
    });
  }

  get playerCount(): number {
    return this.ships.size;
  }

  teamCounts(): Partial<Record<TeamColor, number>> {
    const counts: Partial<Record<TeamColor, number>> = {};
    for (const { team } of this.ships.values()) counts[team] = (counts[team] ?? 0) + 1;
    return counts;
  }

  addShip(
    id: string,
    name: string,
    spawn: { x?: number; y?: number; angle?: number; vx?: number; vy?: number } = {},
    team: TeamColor = DEFAULT_TEAM,
  ): void {
    const base = teamBase(team);
    const upgrades = startingUpgradeRanks();
    const maxHp = upgradeValue("hull", upgrades.hull);
    const ship: Ship = {
      id,
      name,
      team,
      x: base.x,
      y: base.y,
      vx: spawn.vx ?? 0,
      vy: spawn.vy ?? 0,
      angle: spawn.angle ?? Math.random() * Math.PI * 2,
      hp: maxHp,
      maxHp,
      armor: MAX_ARMOR,
      armorThreshold: ARMOR_THRESHOLD,
      skillPoints: STARTING_SKILL_POINTS,
      throttle: 0,
      upgrades,
      respawnTimer: 0,
      shotCooldown: 0,
      firePressed: false,
      lastBumpMs: -Infinity,
      input: NO_INPUT,
    };
    if (spawn.x !== undefined && spawn.y !== undefined) {
      ship.x = spawn.x;
      ship.y = spawn.y;
      moveAgainstBases(ship, ship, SHIP_RADIUS, 0, 0, team);
    } else {
      ship.hp = 0;
      this.trySpawn(ship, spawn.angle);
    }
    this.ships.set(id, ship);
  }

  removeShip(id: string): void {
    this.ships.delete(id);
  }

  setInput(id: string, input: InputState): void {
    const ship = this.ships.get(id);
    if (ship) {
      if (input.fire && !ship.input.fire) ship.firePressed = true;
      ship.input = input;
    }
  }

  progressionFor(id: string): PlayerProgression | undefined {
    const ship = this.ships.get(id);
    if (!ship) return undefined;
    return {
      skillPoints: ship.skillPoints,
      upgrades: { ...ship.upgrades },
      inBase: this.isInTeamBase(ship),
    };
  }

  upgrade(id: string, attribute: UpgradeAttribute): UpgradeFailureReason | undefined {
    const ship = this.ships.get(id);
    if (!ship || !this.isInTeamBase(ship)) return "outside-base";
    if (ship.skillPoints < 1) return "no-points";

    ship.skillPoints--;
    ship.upgrades[attribute]++;
    if (attribute === "hull") {
      const previousMaxHp = ship.maxHp;
      ship.maxHp = upgradeValue("hull", ship.upgrades.hull);
      ship.hp = Math.min(ship.maxHp, ship.hp + ship.maxHp - previousMaxHp);
    }
    return undefined;
  }

  refund(id: string, attribute: UpgradeAttribute): RefundFailureReason | undefined {
    const ship = this.ships.get(id);
    if (!ship || !this.isInTeamBase(ship)) return "outside-base";
    if (ship.upgrades[attribute] < 1) return "no-rank";

    ship.upgrades[attribute]--;
    ship.skillPoints++;
    if (attribute === "hull") {
      ship.maxHp = upgradeValue("hull", ship.upgrades.hull);
      ship.hp = Math.min(ship.hp, ship.maxHp);
    }
    return undefined;
  }

  private isInTeamBase(ship: Ship): boolean {
    if (ship.hp <= 0) return false;
    const base = teamBase(ship.team);
    return distanceFrom({ x: ship.x, y: ship.y }, base) + SHIP_RADIUS <= TEAM_BASE_RADIUS;
  }

  /** Whole seconds until the ship can spawn; 0 means waiting for a clear spot. */
  respawnIn(id: string): number | undefined {
    const ship = this.ships.get(id);
    return ship && ship.hp <= 0 ? Math.ceil(ship.respawnTimer) : undefined;
  }

  step(dt: number): void {
    this.tick++;
    this.clockMs += dt * 1000;
    this.explosions = this.explosions.filter((e) => this.clockMs - e.startedMs < EXPLOSION_DURATION_MS[e.kind]);
    const substeps = Math.max(1, Math.ceil(dt / MAX_SUBSTEP));
    const h = dt / substeps;
    for (let i = 0; i < substeps; i++) {
      this.moveAsteroids(h);
      this.collideAsteroids();
      this.move(h);
      this.collide();
      this.moveShots(h);
    }
    this.respawnAsteroids();
    for (const s of this.ships.values()) {
      if (s.hp > 0) continue;
      s.respawnTimer = Math.max(0, s.respawnTimer - dt);
      if (s.respawnTimer === 0) this.trySpawn(s);
    }
  }

  private createAsteroid(origin: Asteroid["origin"], pos: Vec2, indomitable = false): Asteroid {
    const speed = indomitable ? IAO_SPEED : Math.random() < 0.5 ? 0 : Math.random() * ASTEROID_MAX_SPEED;
    const direction = Math.random() * Math.PI * 2;
    return {
      id: indomitable ? "iao" : `asteroid-${this.nextAsteroidId++}`,
      origin,
      pos: { ...pos },
      radius: origin.radius,
      angle: Math.random() * Math.PI * 2,
      indomitable,
      vx: Math.cos(direction) * speed,
      vy: Math.sin(direction) * speed,
      rotationSpeed: (Math.random() < 0.5 ? -1 : 1) * (0.15 + Math.random() * 0.6),
    };
  }

  private hitAsteroid(index: number, shot: Shot, hit: Vec2): void {
    const asteroid = this.asteroids[index];
    if (asteroid.indomitable) {
      this.aimIaoAtClosestPlayer(asteroid);
      this.addExplosion("ricochet", hit, asteroid.vx, asteroid.vy, RICOCHET_SIZE);
      return;
    }
    const radius = asteroid.radius * Math.SQRT1_2;
    if (radius < MIN_FRAGMENT_RADIUS) {
      this.addExplosion("rockBreak", asteroid.pos, asteroid.vx, asteroid.vy, asteroid.radius);
      this.asteroids.splice(index, 1);
      if (!this.asteroids.some((other) => other.origin === asteroid.origin)) {
        this.pendingAsteroids.add(asteroid.origin);
      }
      return;
    }
    this.addExplosion("rockSplit", hit, asteroid.vx, asteroid.vy, asteroid.radius);

    // Split 45 degrees to either side of the original heading at the original speed.
    // A stationary rock uses the incoming shot's heading and gets a small kick.
    const speed = Math.hypot(asteroid.vx, asteroid.vy);
    const direction = speed ? Math.atan2(asteroid.vy, asteroid.vx) : Math.atan2(shot.vy, shot.vx);
    const sidewaysX = -Math.sin(direction);
    const sidewaysY = Math.cos(direction);
    const fragments = [-1, 1].map((side): Asteroid => {
      const heading = direction + side * Math.PI / 4;
      const fragment = {
        ...asteroid,
        id: `asteroid-${this.nextAsteroidId++}`,
        radius,
        pos: { ...asteroid.pos },
        vx: Math.cos(heading) * (speed || STATIONARY_SPLIT_SPEED),
        vy: Math.sin(heading) * (speed || STATIONARY_SPLIT_SPEED),
      };
      moveAgainstBases(fragment.pos, fragment, radius, sidewaysX * side * radius, sidewaysY * side * radius);
      return fragment;
    });
    this.asteroids.splice(index, 1, ...fragments);
  }

  private respawnAsteroids(): void {
    if (this.pendingAsteroids.size === 0) return;
    const liveShips = [...this.ships.values()].filter((s) => s.hp > 0);
    for (const origin of this.pendingAsteroids) {
      const start = Math.floor(Math.random() * ASTEROID_SPAWN_POINTS.length);
      for (let i = 0; i < ASTEROID_SPAWN_POINTS.length; i++) {
        const pos = ASTEROID_SPAWN_POINTS[(start + i) % ASTEROID_SPAWN_POINTS.length];
        if (this.asteroids.some((a) => distanceFrom(pos, a.pos) < origin.radius + a.radius)) continue;
        if (liveShips.some((s) => distanceFrom(pos, s) < origin.radius + SHIP_RADIUS)) continue;
        this.asteroids.push(this.createAsteroid(origin, pos));
        this.pendingAsteroids.delete(origin);
        break;
      }
    }
  }

  private moveShots(dt: number): void {
    this.shots = this.shots.filter((shot) => {
      const travel = Math.min(dt, shot.remaining);
      const dx = shot.vx * travel;
      const dy = shot.vy * travel;
      let hitTime = Infinity;
      let asteroidIndex = -1;
      let target: Ship | undefined;
      for (const base of TEAM_BASES) {
        if (base.team !== shot.team) {
          hitTime = Math.min(hitTime, circleHitTime(shot.pos, dx, dy, base, TEAM_BASE_RADIUS + SHOT_RADIUS));
        }
      }
      for (let i = 0; i < this.asteroids.length; i++) {
        const a = this.asteroids[i];
        const time = circleHitTime(shot.pos, dx, dy, a.pos, a.radius + SHOT_RADIUS);
        if (time < hitTime) {
          hitTime = time;
          asteroidIndex = i;
        }
      }
      for (const s of this.ships.values()) {
        if (s.hp <= 0 || s.id === shot.ownerId) continue;
        const time = circleHitTime(shot.pos, dx, dy, s, SHIP_RADIUS + SHOT_RADIUS);
        if (time < hitTime) {
          hitTime = time;
          target = s;
        }
      }
      if (hitTime !== Infinity) {
        if (target) {
          if (target.team !== shot.team) this.damage(target, shot.damage);
        } else if (asteroidIndex >= 0) {
          this.hitAsteroid(asteroidIndex, shot, {
            x: wrap(shot.pos.x + dx * hitTime, WORLD_WIDTH),
            y: wrap(shot.pos.y + dy * hitTime, WORLD_HEIGHT),
          });
        }
        return false;
      }
      shot.pos.x = wrap(shot.pos.x + dx, WORLD_WIDTH);
      shot.pos.y = wrap(shot.pos.y + dy, WORLD_HEIGHT);
      shot.remaining -= travel;
      return shot.remaining > TIME_EPSILON;
    });
  }

  private moveAsteroids(dt: number): void {
    for (const asteroid of this.asteroids) {
      if (asteroid.indomitable) this.faceIaoTowardClosestPlayer(asteroid);
      else asteroid.angle += asteroid.rotationSpeed * dt;
      const hitShield = moveAgainstBases(
        asteroid.pos,
        asteroid,
        asteroid.radius,
        asteroid.vx * dt,
        asteroid.vy * dt,
      );
      if (asteroid.indomitable && hitShield) this.aimIaoAtClosestPlayer(asteroid);
      if (asteroid.indomitable) this.faceIaoTowardClosestPlayer(asteroid);
    }
  }

  private closestPlayerDirection(iao: Asteroid): { dx: number; dy: number; distance: number } | undefined {
    let closest: Ship | undefined;
    let closestDistanceSquared = Infinity;
    for (const ship of this.ships.values()) {
      if (ship.hp <= 0) continue;
      const dx = wrapDelta(ship.x - iao.pos.x, WORLD_WIDTH);
      const dy = wrapDelta(ship.y - iao.pos.y, WORLD_HEIGHT);
      const distanceSquared = dx * dx + dy * dy;
      if (distanceSquared < closestDistanceSquared) {
        closest = ship;
        closestDistanceSquared = distanceSquared;
      }
    }
    if (!closest || closestDistanceSquared === 0) return undefined;

    const dx = wrapDelta(closest.x - iao.pos.x, WORLD_WIDTH);
    const dy = wrapDelta(closest.y - iao.pos.y, WORLD_HEIGHT);
    return { dx, dy, distance: Math.sqrt(closestDistanceSquared) };
  }

  private faceIaoTowardClosestPlayer(iao: Asteroid): void {
    const direction = this.closestPlayerDirection(iao);
    if (direction) iao.angle = Math.atan2(direction.dy, direction.dx);
  }

  private aimIaoAtClosestPlayer(iao: Asteroid): void {
    const direction = this.closestPlayerDirection(iao);
    if (!direction) return;

    iao.angle = Math.atan2(direction.dy, direction.dx);
    iao.vx = (direction.dx / direction.distance) * IAO_SPEED;
    iao.vy = (direction.dy / direction.distance) * IAO_SPEED;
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

        const approach = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (approach < 0 && a.indomitable) {
          const impulse = -(1 + IAO_RESTITUTION) * approach;
          b.vx += impulse * nx;
          b.vy += impulse * ny;
        } else if (approach < 0 && b.indomitable) {
          const impulse = -(1 + IAO_RESTITUTION) * approach;
          a.vx -= impulse * nx;
          a.vy -= impulse * ny;
        } else if (approach < 0) {
          const impulse = (-(1 + ASTEROID_RESTITUTION) * approach) / 2;
          a.vx -= impulse * nx;
          a.vy -= impulse * ny;
          b.vx += impulse * nx;
          b.vy += impulse * ny;
        }

        moveAgainstBases(a.pos, a, a.radius, -nx * push, -ny * push);
        moveAgainstBases(b.pos, b, b.radius, nx * push, ny * push);
        if (a.indomitable) this.aimIaoAtClosestPlayer(a);
        if (b.indomitable) this.aimIaoAtClosestPlayer(b);
      }
    }
  }

  private move(dt: number): void {
    for (const s of this.ships.values()) {
      if (s.hp > 0) {
        s.angle += s.input.turn * upgradeValue("handling", s.upgrades.handling) * dt;
        if ((s.input.fire || s.firePressed) && s.shotCooldown <= TIME_EPSILON) {
          const aimAngle = s.input.aimAngle ?? s.angle;
          const nx = Math.cos(aimAngle);
          const ny = Math.sin(aimAngle);
          this.shots.push({
            id: `shot-${this.nextShotId++}`,
            ownerId: s.id,
            team: s.team,
            pos: {
              x: wrap(s.x + nx * SHIP_RADIUS, WORLD_WIDTH),
              y: wrap(s.y + ny * SHIP_RADIUS, WORLD_HEIGHT),
            },
            vx: nx * SHOT_SPEED,
            vy: ny * SHOT_SPEED,
            damage: upgradeValue("shotDamage", s.upgrades.shotDamage),
            remaining: SHOT_LIFETIME,
          });
          s.shotCooldown = 1 / upgradeValue("fireRate", s.upgrades.fireRate);
        }
      }
      s.firePressed = false;
      s.shotCooldown = Math.max(0, s.shotCooldown - dt);
      if (s.hp <= 0) continue;
      s.throttle = nextThrottle(s.throttle, s.input.thrust, dt);
      if (s.input.thrust) {
        const thrust = upgradeValue("engine", s.upgrades.engine) * s.throttle;
        s.vx += Math.cos(s.angle) * thrust * dt;
        s.vy += Math.sin(s.angle) * thrust * dt;
      }
      const drag = Math.max(0, 1 - DRAG * dt);
      s.vx *= drag;
      s.vy *= drag;
      const speed = Math.hypot(s.vx, s.vy);
      const maxSpeed = upgradeValue("speed", s.upgrades.speed);
      if (speed > maxSpeed) {
        s.vx *= maxSpeed / speed;
        s.vy *= maxSpeed / speed;
      }
      moveAgainstBases(s, s, SHIP_RADIUS, s.vx * dt, s.vy * dt, s.team);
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

      const relativeVx = ship.vx - asteroid.vx;
      const relativeVy = ship.vy - asteroid.vy;
      const closingSpeed = relativeVx * dx + relativeVy * dy;
      if (closingSpeed < 0) {
        const restitution = asteroid.indomitable ? IAO_RESTITUTION : 0.6;
        const impulse = -(1 + restitution) * closingSpeed;
        ship.vx += impulse * dx;
        ship.vy += impulse * dy;
        if (-closingSpeed >= BUMP_MIN_SPEED && this.clockMs - ship.lastBumpMs >= BUMP_COOLDOWN_MS) {
          ship.lastBumpMs = this.clockMs;
          const contact = {
            x: wrap(asteroid.pos.x + dx * asteroid.radius, WORLD_WIDTH),
            y: wrap(asteroid.pos.y + dy * asteroid.radius, WORLD_HEIGHT),
          };
          this.addExplosion("bump", contact, asteroid.vx, asteroid.vy, asteroid.radius);
        }
        this.damage(ship, impactDamage(contactAngle(ship, -dx, -dy), -closingSpeed));
      }
      const push = minDistance - distance;
      moveAgainstBases(ship, ship, SHIP_RADIUS, dx * push, dy * push, ship.team);
      if (asteroid.indomitable) this.aimIaoAtClosestPlayer(asteroid);
      if (ship.hp <= 0) break;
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

        const approach = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (approach < 0) {
          // Equal masses: exchange impulse along the normal (conserves total momentum).
          const impulse = (-(1 + RESTITUTION) * approach) / 2;
          a.vx -= impulse * nx;
          a.vy -= impulse * ny;
          b.vx += impulse * nx;
          b.vy += impulse * ny;

          if (a.team !== b.team) {
            const impactSpeed = -approach;
            this.damage(a, impactDamage(contactAngle(a, nx, ny), impactSpeed));
            this.damage(b, impactDamage(contactAngle(b, -nx, -ny), impactSpeed));
          }
        }

        const push = (minDist - dist) / 2;
        moveAgainstBases(a, a, SHIP_RADIUS, -nx * push, -ny * push, a.team);
        moveAgainstBases(b, b, SHIP_RADIUS, nx * push, ny * push, b.team);
      }
    }
  }

  /** Starts a visual effect (never read by the simulation). */
  private addExplosion(
    kind: ExplosionKind,
    pos: Vec2,
    vx: number,
    vy: number,
    size: number,
    team: TeamColor | null = null,
  ): void {
    this.explosions.push({
      id: this.nextExplosionId++,
      kind,
      size,
      pos: { x: pos.x, y: pos.y },
      vx,
      vy,
      team,
      startedMs: this.clockMs,
    });
  }

  private damage(ship: Ship, amount: number): void {
    if (ship.hp <= 0) return; // already destroyed: no further damage, and no second explosion
    if (ship.armor > 0) {
      if (amount <= ship.armorThreshold) return;
      amount -= ship.armorThreshold;
      ship.armorThreshold *= ARMOR_THRESHOLD_RETENTION;
      const absorbed = Math.min(ship.armor, amount);
      ship.armor -= absorbed;
      amount -= absorbed;
    }
    ship.hp -= amount;
    if (ship.hp <= 0) {
      this.addExplosion("ship", { x: ship.x, y: ship.y }, ship.vx, ship.vy, SHIP_RADIUS, ship.team);
      ship.hp = 0;
      ship.respawnTimer = RESPAWN_DELAY;
      ship.throttle = 0;
      ship.vx = 0;
      ship.vy = 0;
    }
  }

  private trySpawn(ship: Ship, angle?: number): void {
    const base = teamBase(ship.team);
    const liveShips = [...this.ships.values()].filter((other) => other.hp > 0);
    for (const offset of SPAWN_OFFSETS) {
      const pos = { x: base.x + offset.x, y: base.y + offset.y };
      if (liveShips.some((other) => distanceFrom(pos, other) < 2 * SHIP_RADIUS)) {
        continue;
      }
      ship.x = pos.x;
      ship.y = pos.y;
      ship.vx = 0;
      ship.vy = 0;
      ship.angle = angle ?? Math.random() * Math.PI * 2;
      ship.hp = ship.maxHp;
      ship.armor = MAX_ARMOR;
      ship.armorThreshold = ARMOR_THRESHOLD;
      return;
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
          velocity: { x: s.vx, y: s.vy },
          angle: s.angle,
          aimAngle: s.input.aimAngle ?? s.angle,
          hp: Math.ceil(s.hp),
          maxHp: s.maxHp,
          armor: s.armor,
          armorThreshold: s.armor > 0 ? s.armorThreshold : 0,
          throttle: s.throttle,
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
          asteroid.indomitable ||
          Math.abs(wrapDelta(asteroid.pos.x - viewer.x, WORLD_WIDTH)) <= half + asteroid.radius &&
          Math.abs(wrapDelta(asteroid.pos.y - viewer.y, WORLD_HEIGHT)) <= half + asteroid.radius,
      )
      .map(({ id, pos, radius, angle, indomitable }) => ({
        id,
        pos: { ...pos },
        radius,
        angle,
        indomitable,
      }));
  }

  /** Explosions in progress whose blast is within the viewer's (wrapped) viewport plus a margin. */
  explosionsFor(viewerId: string): ExplosionState[] {
    const viewer = this.ships.get(viewerId);
    if (!viewer) return [];
    const half = VIEW_SIZE / 2 + INTEREST_MARGIN + EXPLOSION_REACH;
    const result: ExplosionState[] = [];
    for (const e of this.explosions) {
      const age = this.clockMs - e.startedMs;
      const center = explosionCenter(e.pos, e.vx, e.vy, age);
      if (
        Math.abs(wrapDelta(center.x - viewer.x, WORLD_WIDTH)) <= half &&
        Math.abs(wrapDelta(center.y - viewer.y, WORLD_HEIGHT)) <= half
      ) {
        result.push({
          id: e.id,
          kind: e.kind,
          size: e.size,
          pos: { ...e.pos },
          vx: e.vx,
          vy: e.vy,
          team: e.team,
          age,
        });
      }
    }
    return result;
  }

  shotsFor(viewerId: string): ShotState[] {
    const viewer = this.ships.get(viewerId);
    if (!viewer) return [];
    const half = VIEW_SIZE / 2 + INTEREST_MARGIN + SHOT_RADIUS;
    return this.shots
      .filter(({ pos }) =>
        Math.abs(wrapDelta(pos.x - viewer.x, WORLD_WIDTH)) <= half &&
        Math.abs(wrapDelta(pos.y - viewer.y, WORLD_HEIGHT)) <= half,
      )
      .map(({ id, pos }) => ({ id, pos: { ...pos } }));
  }
}

function teamBase(team: TeamColor) {
  return TEAM_BASES.find((base) => base.team === team)!;
}

function distanceFrom(a: Vec2, b: Vec2): number {
  return Math.hypot(wrapDelta(a.x - b.x, WORLD_WIDTH), wrapDelta(a.y - b.y, WORLD_HEIGHT));
}

/** Angle between the ship's heading and the direction (dirX, dirY) to the contact point, in [0, PI]. */
function contactAngle(ship: Ship, dirX: number, dirY: number): number {
  const dot = Math.cos(ship.angle) * dirX + Math.sin(ship.angle) * dirY;
  return Math.acos(Math.max(-1, Math.min(1, dot)));
}
