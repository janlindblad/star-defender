import {
  ARMOR_THRESHOLD,
  ARMOR_THRESHOLD_RETENTION,
  BASE_ARMOR_MAX,
  BASE_ARMOR_RADIUS,
  BASE_ARMOR_THRESHOLD,
  BASE_CANNON_MOUNTS,
  BASE_SHIELD_MAX,
  CANNON_DOUBLE_DELAY,
  CANNON_MODES,
  CANNON_SPREAD_ANGLE,
  DEFAULT_WEAPON,
  EXPLOSION_DURATION_MS,
  LASER_BOUNCE_LOSS,
  LASER_FOCUS_MULTIPLIER,
  LASER_FOCUS_SECONDS,
  LASER_MAX_BOUNCES,
  LASER_SHIELD_MULTIPLIER,
  MISSILE_BLAST_RADIUS,
  MISSILE_CAPACITY,
  MISSILE_DAMAGE_FACTOR,
  MISSILE_LIFETIME,
  MISSILE_RADIUS,
  MISSILE_SPEED,
  MISSILE_TURN_RATE,
  EXPLOSION_REACH,
  MAX_ARMOR,
  MAX_HP,
  DEFAULT_TEAM,
  SHIP_RADIUS,
  SHOT_RADIUS,
  STARTING_UPGRADE_RANK,
  STARTING_SKILL_POINTS,
  TEAM_BASE_RADIUS,
  UPGRADE_DEFINITIONS,
  UPGRADE_MAX_RANKS,
  VIEW_SIZE,
  WEAPON_SWITCH_DELAY,
  DEFAULT_GAME_SIZE,
  WORLDS,
  explosionCenter,
  nextThrottle,
  wrap,
  wrapDelta,
  startingUpgradeRanks,
  upgradeValue,
  type AsteroidState,
  type BaseState,
  type EnergyCoreState,
  type BeamState,
  type CannonMode,
  type ExplosionKind,
  type ExplosionState,
  type InputState,
  type MissileState,
  type GameSize,
  type PlayerProgression,
  type RefundFailureReason,
  type UpgradeAttribute,
  type UpgradeDropState,
  type UpgradeFailureReason,
  type UpgradeRanks,
  type ShipState,
  type ShotState,
  type TeamColor,
  type Vec2,
  type WormholeState,
  type WeaponType,
  type WeaponFire,
} from "@star-defender/shared";
import { circleHitTime, impactDamage, moveAgainstBases } from "./collision";

const DRAG = 0.4; // fraction of velocity lost per second
const BOOST_THRUST = 3000; // units/s^2, independent of normal engine throttle
const BOOST_SPEED_DECAY = 8; // additional decay per second of stock boost overspeed
const STOCK_BOOST_DURATION = upgradeValue("boostDuration", STARTING_UPGRADE_RANK);
const ROCK_RAM_SPEED = 600; // minimum normal speed of both the ship and the impact
const ASTEROID_AREA_PER_OBJECT = 500 * 500;
const ASTEROID_COUNT_VARIATION = 0.2;
const ASTEROID_MAX_SPEED = 24;
const ASTEROID_MAX_RADIUS = 70;
const MIN_FRAGMENT_RADIUS = 25;
const STATIONARY_SPLIT_SPEED = 12;
const UPGRADE_DROP_CHANCE = 0.2;
const UPGRADE_IAO_CHANCE = 0.05;
const ALL_ATTRIBUTES_DROP_CHANCE = 0.2;
const HIGHEST_ATTRIBUTE_DROP_CHANCE = 0.2;
const WORMHOLE_DROP_CHANCE = 0.05;
const ARMOR_DROP_CHANCE = 0.2;
const ALL_ATTRIBUTES_RANK_BONUS = 10;
const HIGHEST_ATTRIBUTE_RANK_BONUS = 5;
const ARMOR_PICKUP_AMOUNT = 10;
const ALL_ATTRIBUTES_DURATION_MS = 10_000;
const UPGRADE_DROP_RADIUS = 18;
const WORMHOLE_RADIUS = 48;
const IAO_RADIUS = 42;
const UPGRADE_DROP_ROTATION_SPEED = 0.5;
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
/** Fraction of maximum hit points repaired per second inside the home base. */
const BASE_REPAIR_RATE = 0.1;
const SHIELD_REGEN_MIN = 3;
const SHIELD_REGEN_RANGE = 27;
const CORE_INTERACT_DISTANCE = 85;
const CORE_TOW_DISTANCE = 60;
const CORE_BONUS = 0.2;
const CORE_SKILL_POINTS = 10;
const BASE_ATTACK_WARNING_MS = 2500;
const LASER_FOCUS_TRAVEL = 8; // world units, measured from the start of the hold
const LASER_FOCUS_TURN = Math.PI / 180;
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
  maxArmor: number;
  armorThreshold: number;
  skillPoints: number;
  asteroidPoints: number;
  /** Engine output, 0 (off) to 1 (full thrust); builds while thrust is held. Drives the engine flame. */
  throttle: number;
  boostCharge: number;
  boosting: boolean;
  boostCoasting: boolean;
  boostPressed: boolean;
  upgrades: UpgradeRanks;
  allAttributesBoostUntilMs: number;
  /** Seconds until respawn while destroyed (hp is 0), otherwise 0. */
  respawnTimer: number;
  shotCooldown: number;
  followUpIn?: number;
  cannonMode: CannonMode;
  hits: number;
  firePressed: boolean;
  /** Simulated time of the last asteroid bump effect, to keep a ship rubbing along a rock from spamming them. */
  lastBumpMs: number;
  input: InputState;
  weapon: WeaponType;
  weaponSwitch?: { target: WeaponType; remaining: number };
  laserFocus?: { origin: Vec2; aim: number; held: number };
  missiles: number;
}

interface Asteroid extends AsteroidState {
  origin: { radius: number };
  vx: number;
  vy: number;
  rotationSpeed: number;
}

interface Missile extends MissileState {
  ownerId: string;
  /** Launch speed plus the ship's forward speed at launch, so a fast ship does not trail into its own blast. */
  speed: number;
  damage: number;
  remaining: number;
}

interface Shot extends ShotState {
  ownerId: string;
  targetId?: string;
  team: TeamColor;
  vx: number;
  vy: number;
  damage: number;
  remaining: number;
}

interface Base extends Omit<BaseState, "maxShield" | "maxArmor" | "powered" | "capturedCores" | "underAttack"> {
  x: number;
  y: number;
  cannonCooldowns: number[];
  rewardedCores: Set<TeamColor>;
  attackedUntil: number;
}

const NO_INPUT: InputState = { thrust: false, turn: 0, fire: false };

export class Game {
  tick = 0;
  private winner: TeamColor | undefined;
  private ships = new Map<string, Ship>();
  private bases: Base[];
  private cores: EnergyCoreState[];
  private readonly worldSize: number;
  private readonly asteroidSpawnPoints: Vec2[] = [];
  private asteroids: Asteroid[];
  private upgradeDrops: UpgradeDropState[] = [];
  private wormholes: WormholeState[] = [];
  private wormholeLocks = new Map<string, string>();
  /** Simulated time in ms; explosions are aged against it. */
  private clockMs = 0;
  private nextExplosionId = 1;
  /** Ship explosions in progress. A visual effect only: nothing in the simulation reads these. */
  private explosions: (Omit<ExplosionState, "age"> & { startedMs: number })[] = [];
  private shots: Shot[] = [];
  private missiles: Missile[] = [];
  private teleportedThisStep = new Set<string>();
  /** Laser beams fired during the last step. */
  private beams: BeamState[] = [];
  private weaponFires: WeaponFire[] = [];
  private pendingAsteroids = new Set<Asteroid["origin"]>();
  private nextAsteroidId = 1;
  private nextIaoId = 1;
  private nextUpgradeDropId = 1;
  private nextWormholeId = 1;
  private nextShotId = 1;
  private nextMissileId = 1;

  constructor(size: GameSize = DEFAULT_GAME_SIZE) {
    const world = WORLDS[size];
    this.worldSize = world.size;
    this.bases = world.bases.map((base) => ({
      ...base,
      shield: BASE_SHIELD_MAX,
      armor: BASE_ARMOR_MAX,
      armorThreshold: BASE_ARMOR_THRESHOLD,
      cannonAngles: BASE_CANNON_MOUNTS.map(({ angle }) => angle),
      cannonCooldowns: BASE_CANNON_MOUNTS.map(() => 0),
      rewardedCores: new Set<TeamColor>(),
      attackedUntil: 0,
    }));
    this.cores = world.bases.map(({ team, x, y }) => ({ team, storedAt: team, pos: { x, y } }));
    for (let y = 128; y < world.size; y += 256) {
      for (let x = y % 512 === 128 ? 128 : 0; x < world.size; x += 256) {
        const pos = { x, y };
        if (world.bases.every((base) => this.distanceFrom(pos, base) >= TEAM_BASE_RADIUS + ASTEROID_MAX_RADIUS + 96)) {
          this.asteroidSpawnPoints.push(pos);
        }
      }
    }
    const averageCount = world.size ** 2 / ASTEROID_AREA_PER_OBJECT;
    const count = Math.round(
      averageCount * (1 - ASTEROID_COUNT_VARIATION + Math.random() * ASTEROID_COUNT_VARIATION * 2),
    );
    this.asteroids = Array.from({ length: count }, (_, i) => {
      const indomitable = i === 0;
      const radius = 28 + Math.random() * (ASTEROID_MAX_RADIUS - 28);
      let pos: Vec2;
      do {
        pos = { x: Math.random() * world.size, y: Math.random() * world.size };
      } while (world.bases.some((base) => this.distanceFrom(pos, base) < TEAM_BASE_RADIUS + radius));
      return this.createAsteroid({ radius }, pos, indomitable);
    });
  }

  get playerCount(): number {
    return this.ships.size;
  }

  get winningTeam(): TeamColor | undefined {
    return this.winner;
  }

  teamCounts(): Partial<Record<TeamColor, number>> {
    const counts: Partial<Record<TeamColor, number>> = {};
    for (const { team } of this.ships.values()) counts[team] = (counts[team] ?? 0) + 1;
    return counts;
  }

  basesFor(): BaseState[] {
    return this.bases.map((base) => {
      const { team, shield, armor, armorThreshold, cannonAngles, attackedUntil } = base;
      const capturedCores = this.capturedCores(team);
      return {
        team, shield, armor, armorThreshold: armor > 0 ? armorThreshold : 0,
        cannonAngles: [...cannonAngles],
        capturedCores, powered: this.basePowered(team),
        maxShield: BASE_SHIELD_MAX * (1 + CORE_BONUS * capturedCores),
        maxArmor: BASE_ARMOR_MAX * (1 + CORE_BONUS * capturedCores),
        underAttack: this.clockMs < attackedUntil,
      };
    });
  }

  private capturedCores(team: TeamColor): number {
    return this.cores.filter((core) => core.storedAt === team && core.team !== team).length;
  }

  private basePowered(team: TeamColor): boolean {
    return this.cores.some((core) => core.team === team && core.storedAt === team);
  }

  coresFor(): EnergyCoreState[] {
    return this.cores.map((core) => ({ ...core, pos: { ...core.pos } }));
  }

  coreActionFor(id: string): "tow" | "deposit" | undefined {
    if (this.winner) return undefined;
    const ship = this.ships.get(id);
    if (!ship || ship.hp <= 0) return undefined;
    if (this.cores.some((core) => core.carrierId === id)) {
      return this.isInTeamBase(ship) ? "deposit" : undefined;
    }
    return this.availableCore(ship) ? "tow" : undefined;
  }

  private availableCore(ship: Ship): EnergyCoreState | undefined {
    return this.cores
      .filter((core) => {
        if (core.carrierId || core.storedAt === ship.team || this.distanceFrom(ship, core.pos) > CORE_INTERACT_DISTANCE) {
          return false;
        }
        if (!core.storedAt) return true;
        const base = this.bases.find((entry) => entry.team === core.storedAt)!;
        return base.shield <= 0 && base.armor <= 0;
      })
      .sort((a, b) => this.distanceFrom(ship, a.pos) - this.distanceFrom(ship, b.pos))[0];
  }

  interactCore(id: string): void {
    if (this.winner) return;
    const ship = this.ships.get(id);
    if (!ship || ship.hp <= 0) return;
    const carried = this.cores.find((core) => core.carrierId === id);
    if (carried) {
      if (!this.isInTeamBase(ship)) return;
      carried.carrierId = undefined;
      carried.storedAt = ship.team;
      const base = this.bases.find((entry) => entry.team === ship.team)!;
      const captured = this.capturedCores(ship.team);
      if (carried.team === ship.team) {
        base.shield = BASE_SHIELD_MAX * (1 + CORE_BONUS * captured);
        base.armor = BASE_ARMOR_MAX * (1 + CORE_BONUS * captured);
        base.armorThreshold = BASE_ARMOR_THRESHOLD;
      } else {
        if (base.shield > 0) base.shield += BASE_SHIELD_MAX * CORE_BONUS;
        if (base.armor > 0) base.armor += BASE_ARMOR_MAX * CORE_BONUS;
        if (!base.rewardedCores.has(carried.team)) {
          base.rewardedCores.add(carried.team);
          for (const teammate of this.ships.values()) {
            if (teammate.team === ship.team) teammate.skillPoints += CORE_SKILL_POINTS;
          }
        }
      }
      this.positionStoredCore(carried);
      const stored = captured + Number(this.basePowered(ship.team));
      if (stored > this.cores.length / 2) this.winner = ship.team;
      return;
    }
    const core = this.availableCore(ship);
    if (!core) return;
    const previousBase = core.storedAt
      ? this.bases.find((base) => base.team === core.storedAt)
      : undefined;
    core.storedAt = undefined;
    core.carrierId = ship.id;
    if (previousBase) {
      const factor = 1 + CORE_BONUS * this.capturedCores(previousBase.team);
      previousBase.shield = Math.min(previousBase.shield, BASE_SHIELD_MAX * factor);
      previousBase.armor = Math.min(previousBase.armor, BASE_ARMOR_MAX * factor);
    }
    this.positionTowedCore(core, ship);
  }

  private positionStoredCore(core: EnergyCoreState): void {
    const base = this.teamBase(core.storedAt!);
    const index = this.bases.findIndex((entry) => entry.team === core.team);
    const angle = index * Math.PI * 2 / this.bases.length;
    const radius = core.team === core.storedAt ? 0 : 55;
    core.pos = { x: wrap(base.x + radius * Math.cos(angle), this.worldSize), y: wrap(base.y + radius * Math.sin(angle), this.worldSize) };
  }

  private positionTowedCore(core: EnergyCoreState, ship: Ship): void {
    core.pos = {
      x: wrap(ship.x - Math.cos(ship.angle) * CORE_TOW_DISTANCE, this.worldSize),
      y: wrap(ship.y - Math.sin(ship.angle) * CORE_TOW_DISTANCE, this.worldSize),
    };
  }

  private dropCore(ship: Ship): void {
    const core = this.cores.find((entry) => entry.carrierId === ship.id);
    if (core) {
      core.pos = { x: ship.x, y: ship.y };
      core.carrierId = undefined;
    }
  }

  private barriers(): { x: number; y: number; team: TeamColor; radius: number }[] {
    return this.bases.map((base) => ({
      x: base.x, y: base.y, team: base.team,
      radius: base.shield > 0 ? TEAM_BASE_RADIUS : base.armor > 0 ? BASE_ARMOR_RADIUS : 0,
    }));
  }

  private damageBase(base: Base, amount: number, duration?: number): void {
    if (base.shield <= 0 && base.armor <= 0) return;
    base.attackedUntil = this.clockMs + BASE_ATTACK_WARNING_MS;
    if (base.shield > 0) {
      base.shield = Math.max(0, base.shield - amount * (duration ?? 1));
      return;
    }
    if (amount <= base.armorThreshold) return;
    base.armor = Math.max(0, base.armor - (amount - base.armorThreshold) * (duration ?? 1));
    base.armorThreshold *= Math.pow(ARMOR_THRESHOLD_RETENTION, duration ?? 1);
  }

  private updateBases(dt: number): void {
    const range = VIEW_SIZE / 2;
    for (const base of this.bases) {
      const factor = 1 + CORE_BONUS * this.capturedCores(base.team);
      const maxShield = BASE_SHIELD_MAX * factor;
      if (base.shield > 0) {
        base.shield = Math.min(maxShield,
          base.shield + (SHIELD_REGEN_MIN + SHIELD_REGEN_RANGE * base.shield / maxShield) * dt);
      }
      if (!this.basePowered(base.team)) continue;
      const targets: { id: string; x: number; y: number }[] = [];
      for (const ship of this.ships.values()) {
        if (ship.hp <= 0 || ship.team === base.team) continue;
        const x = wrapDelta(ship.x - base.x, this.worldSize);
        const y = wrapDelta(ship.y - base.y, this.worldSize);
        if (Math.abs(x) <= range && Math.abs(y) <= range && Math.hypot(x, y) + SHIP_RADIUS > TEAM_BASE_RADIUS) {
          targets.push({ id: ship.id, x, y });
        }
      }
      for (const [i, mount] of BASE_CANNON_MOUNTS.entries()) {
        const outwardX = Math.cos(mount.angle);
        const outwardY = Math.sin(mount.angle);
        let closest: (typeof targets)[number] | undefined;
        let closestDistance = Infinity;
        for (const target of targets) {
          const dx = target.x - mount.x;
          const dy = target.y - mount.y;
          if (dx * outwardX + dy * outwardY < -TIME_EPSILON) continue;
          const distance = dx * dx + dy * dy;
          if (distance < closestDistance) {
            closest = target;
            closestDistance = distance;
          }
        }
        base.cannonCooldowns[i] = Math.max(0, base.cannonCooldowns[i] - dt);
        if (!closest) continue;
        const angle = Math.atan2(closest.y - mount.y, closest.x - mount.x);
        base.cannonAngles[i] = angle;
        if (base.cannonCooldowns[i] > TIME_EPSILON) continue;
        const x = wrap(base.x + mount.x, this.worldSize);
        const y = wrap(base.y + mount.y, this.worldSize);
        this.shots.push({
          id: `shot-${this.nextShotId++}`, ownerId: `base:${base.team}:${i}`, team: base.team, targetId: closest.id,
          pos: { x, y }, vx: Math.cos(angle) * SHOT_SPEED, vy: Math.sin(angle) * SHOT_SPEED,
          damage: 2 * upgradeValue("shotDamage", STARTING_UPGRADE_RANK) * factor, remaining: SHOT_LIFETIME,
        });
        this.weaponFires.push({ weapon: "cannon", pos: { x, y } });
        base.cannonCooldowns[i] = 1;
      }
    }
  }

  addShip(
    id: string,
    name: string,
    spawn: { x?: number; y?: number; angle?: number; vx?: number; vy?: number } = {},
    team: TeamColor = this.bases.some((base) => base.team === DEFAULT_TEAM) ? DEFAULT_TEAM : this.bases[0].team,
  ): void {
    const base = this.teamBase(team);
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
      maxArmor: MAX_ARMOR,
      armorThreshold: ARMOR_THRESHOLD,
      skillPoints: STARTING_SKILL_POINTS,
      asteroidPoints: 0,
      throttle: 0,
      boostCharge: 0,
      boosting: false,
      boostCoasting: false,
      boostPressed: false,
      upgrades,
      allAttributesBoostUntilMs: 0,
      respawnTimer: 0,
      shotCooldown: 0,
      cannonMode: "single",
      hits: 0,
      firePressed: false,
      lastBumpMs: -Infinity,
      input: NO_INPUT,
      weapon: DEFAULT_WEAPON,
      missiles: MISSILE_CAPACITY,
    };
    if (spawn.x !== undefined && spawn.y !== undefined) {
      ship.x = spawn.x;
      ship.y = spawn.y;
      ship.boostCharge = 1;
      moveAgainstBases(ship, ship, SHIP_RADIUS, 0, 0, team, this.barriers(), this.worldSize);
    } else {
      ship.hp = 0;
      this.trySpawn(ship, spawn.angle);
    }
    this.ships.set(id, ship);
  }

  removeShip(id: string): void {
    const ship = this.ships.get(id);
    if (ship && !this.winner) this.dropCore(ship);
    this.ships.delete(id);
  }

  setInput(id: string, input: InputState): void {
    const ship = this.ships.get(id);
    if (ship) {
      if (input.fire && !ship.input.fire) ship.firePressed = true;
      if (input.boost && !ship.input.boost && ship.hp > 0) ship.boostPressed = true;
      if (!input.fire || (ship.laserFocus && Math.abs(wrapDelta(
        ship.angle + (input.aimOffset ?? 0) - ship.laserFocus.aim, 2 * Math.PI,
      )) >= LASER_FOCUS_TURN)) ship.laserFocus = undefined;
      ship.input = input;
    }
  }

  progressionFor(id: string): PlayerProgression | undefined {
    const ship = this.ships.get(id);
    if (!ship) return undefined;
    return {
      skillPoints: ship.skillPoints,
      asteroidPoints: ship.asteroidPoints,
      upgrades: { ...ship.upgrades },
      inBase: this.isInTeamBase(ship),
      weapon: ship.weapon,
      ...(ship.weaponSwitch && { pendingWeapon: ship.weaponSwitch.target }),
      cannonMode: ship.cannonMode,
      hits: ship.hits,
      missiles: ship.missiles,
      boostCharge: ship.boostCharge,
      allAttributesBoostRemaining: Math.max(0, (ship.allAttributesBoostUntilMs - this.clockMs) / 1000),
    };
  }

  selectWeapon(id: string, weapon: WeaponType): void {
    const ship = this.ships.get(id);
    if (!ship || ship.hp <= 0 || weapon === (ship.weaponSwitch?.target ?? ship.weapon)) return;
    ship.weaponSwitch = { target: weapon, remaining: WEAPON_SWITCH_DELAY };
    ship.followUpIn = undefined;
    ship.laserFocus = undefined;
  }

  selectCannonMode(id: string, mode: CannonMode): void {
    const ship = this.ships.get(id);
    if (!ship || ship.hp <= 0 || CANNON_MODES.indexOf(mode) > this.shipUpgradeRank(ship, "cannonPattern")) return;
    ship.cannonMode = mode;
  }

  upgrade(id: string, attribute: UpgradeAttribute): UpgradeFailureReason | undefined {
    const ship = this.ships.get(id);
    if (!ship || !this.isInTeamBase(ship)) return "outside-base";
    if (ship.upgrades[attribute] >= (UPGRADE_MAX_RANKS[attribute] ?? Infinity)) return "max-rank";
    if (ship.skillPoints < 1) return "no-points";

    ship.skillPoints--;
    ship.upgrades[attribute]++;
    if (attribute === "cannonPattern") ship.cannonMode = CANNON_MODES[ship.upgrades.cannonPattern];
    if (attribute === "hull") {
      const previousMaxHp = ship.maxHp;
      ship.maxHp = this.shipUpgradeValue(ship, "hull");
      ship.hp = Math.min(ship.maxHp, ship.hp + ship.maxHp - previousMaxHp);
    }
    return undefined;
  }

  upgradeAll(id: string, attribute: UpgradeAttribute): UpgradeFailureReason | undefined {
    const ship = this.ships.get(id);
    if (!ship || !this.isInTeamBase(ship)) return "outside-base";
    if (ship.skillPoints < 1) return "no-points";

    const maxRank = UPGRADE_MAX_RANKS[attribute] ?? Infinity;
    const ranksToAdd = Math.min(ship.skillPoints, maxRank - ship.upgrades[attribute]);
    if (ranksToAdd < 1) return "max-rank";

    const previousMaxHp = ship.maxHp;
    ship.upgrades[attribute] += ranksToAdd;
    ship.skillPoints -= ranksToAdd;
    if (attribute === "cannonPattern") ship.cannonMode = CANNON_MODES[ship.upgrades.cannonPattern];
    if (attribute === "hull") {
      ship.maxHp = this.shipUpgradeValue(ship, "hull");
      ship.hp = Math.min(ship.maxHp, ship.hp + ship.maxHp - previousMaxHp);
    }
    return undefined;
  }

  refund(id: string, attribute: UpgradeAttribute): RefundFailureReason | undefined {
    const ship = this.ships.get(id);
    if (!ship || !this.isInTeamBase(ship)) return "outside-base";
    if (ship.upgrades[attribute] < 1) return "no-rank";

    ship.upgrades[attribute]--;
    if (attribute === "cannonPattern" && CANNON_MODES.indexOf(ship.cannonMode) > ship.upgrades.cannonPattern) {
      ship.cannonMode = CANNON_MODES[ship.upgrades.cannonPattern];
    }
    ship.skillPoints++;
    if (attribute === "hull") {
      ship.maxHp = this.shipUpgradeValue(ship, "hull");
      ship.hp = Math.min(ship.hp, ship.maxHp);
    }
    return undefined;
  }

  refundAll(id: string, attribute: UpgradeAttribute): RefundFailureReason | undefined {
    const ship = this.ships.get(id);
    if (!ship || !this.isInTeamBase(ship)) return "outside-base";
    const ranks = ship.upgrades[attribute];
    if (ranks < 1) return "no-rank";

    ship.upgrades[attribute] = 0;
    ship.skillPoints += ranks;
    if (attribute === "cannonPattern") ship.cannonMode = CANNON_MODES[0];
    if (attribute === "hull") {
      ship.maxHp = this.shipUpgradeValue(ship, "hull");
      ship.hp = Math.min(ship.hp, ship.maxHp);
    }
    return undefined;
  }

  private isInTeamBase(ship: Ship): boolean {
    if (ship.hp <= 0) return false;
    const base = this.teamBase(ship.team);
    return this.distanceFrom({ x: ship.x, y: ship.y }, base) + SHIP_RADIUS <= TEAM_BASE_RADIUS;
  }

  /** Whole seconds until the ship can spawn; 0 means waiting for a clear spot. */
  respawnIn(id: string): number | undefined {
    const ship = this.ships.get(id);
    return ship && ship.hp <= 0 ? Math.ceil(ship.respawnTimer) : undefined;
  }

  step(dt: number): void {
    if (this.winner) return;
    this.tick++;
    this.clockMs += dt * 1000;
    this.weaponFires = [];
    this.teleportedThisStep.clear();
    this.expireAttributeBoosts();
    this.explosions = this.explosions.filter((e) => this.clockMs - e.startedMs < EXPLOSION_DURATION_MS[e.kind]);
    const lasers = [...this.ships.values()].filter(
      (s) => s.weapon === "laser" && !s.weaponSwitch && (s.input.fire || s.firePressed),
    );
    const substeps = Math.max(1, Math.ceil(dt / MAX_SUBSTEP));
    const h = dt / substeps;
    for (let i = 0; i < substeps; i++) {
      this.updateBases(h);
      this.moveAsteroids(h);
      this.collideAsteroids();
      this.move(h);
      this.collide();
      for (const core of this.cores) {
        const carrier = core.carrierId ? this.ships.get(core.carrierId) : undefined;
        if (carrier) this.positionTowedCore(core, carrier);
      }
      this.moveShots(h);
      this.moveMissiles(h);
    }
    this.pruneWormholeLocks();
    this.fireLasers(lasers, dt);
    this.serviceInBase(dt);
    this.respawnAsteroids();
    for (const s of this.ships.values()) {
      if (s.hp > 0) {
        if (s.weaponSwitch) {
          s.weaponSwitch.remaining -= dt;
          if (s.weaponSwitch.remaining <= TIME_EPSILON) {
            s.weapon = s.weaponSwitch.target;
            s.weaponSwitch = undefined;
          }
        }
        continue;
      }
      s.respawnTimer = Math.max(0, s.respawnTimer - dt);
      if (s.respawnTimer === 0) this.trySpawn(s);
    }
  }

  private createAsteroid(origin: Asteroid["origin"], pos: Vec2, indomitable = false): Asteroid {
    const speed = indomitable ? IAO_SPEED : Math.random() < 0.5 ? 0 : Math.random() * ASTEROID_MAX_SPEED;
    const direction = Math.random() * Math.PI * 2;
    let id: string;
    if (indomitable) {
      const iaoNumber = this.nextIaoId++;
      id = iaoNumber === 1 ? "iao" : `iao-${iaoNumber}`;
    } else {
      id = `asteroid-${this.nextAsteroidId++}`;
    }
    return {
      id,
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

  /** Splits or removes an asteroid; `dirX`, `dirY` is the direction of the blow, used to split a stationary rock. */
  private hitAsteroid(index: number, dirX: number, dirY: number, hit: Vec2, shooterId?: string): void {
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
      if (Math.random() < UPGRADE_DROP_CHANCE) {
        const dropTypeRoll = Math.random();
        const allAttributesThreshold = UPGRADE_IAO_CHANCE + ALL_ATTRIBUTES_DROP_CHANCE;
        const highestAttributeThreshold = allAttributesThreshold + HIGHEST_ATTRIBUTE_DROP_CHANCE;
        const wormholeThreshold = highestAttributeThreshold + WORMHOLE_DROP_CHANCE;
        const armorThreshold = wormholeThreshold + ARMOR_DROP_CHANCE;
        if (dropTypeRoll < UPGRADE_IAO_CHANCE) {
          const iao = this.createAsteroid({ radius: IAO_RADIUS }, asteroid.pos, true);
          this.asteroids.push(iao);
          this.aimIaoAtClosestPlayer(iao);
        } else if (dropTypeRoll < allAttributesThreshold) {
          this.upgradeDrops.push({
            id: `upgrade-${this.nextUpgradeDropId++}`,
            pos: { ...asteroid.pos },
            radius: UPGRADE_DROP_RADIUS,
            angle: 0,
            kind: "allAttributes",
          });
        } else if (dropTypeRoll < highestAttributeThreshold) {
          this.upgradeDrops.push({
            id: `upgrade-${this.nextUpgradeDropId++}`,
            pos: { ...asteroid.pos },
            radius: UPGRADE_DROP_RADIUS,
            angle: 0,
            kind: "highestAttribute",
          });
        } else if (dropTypeRoll < wormholeThreshold) {
          this.createWormhole(asteroid.pos);
        } else {
          this.upgradeDrops.push({
            id: `upgrade-${this.nextUpgradeDropId++}`,
            pos: { ...asteroid.pos },
            radius: UPGRADE_DROP_RADIUS,
            angle: 0,
            kind: dropTypeRoll < armorThreshold ? "armor" : "attribute",
          });
        }
      }
      const shooter = shooterId ? this.ships.get(shooterId) : undefined;
      if (shooter) shooter.asteroidPoints++;
      if (!this.asteroids.some((other) => other.origin === asteroid.origin)) {
        this.pendingAsteroids.add(asteroid.origin);
      }
      return;
    }
    this.addExplosion("rockSplit", hit, asteroid.vx, asteroid.vy, asteroid.radius);

    // Split 45 degrees to either side of the original heading at the original speed.
    // A stationary rock uses the direction of the blow and gets a small kick.
    const speed = Math.hypot(asteroid.vx, asteroid.vy);
    const direction = speed ? Math.atan2(asteroid.vy, asteroid.vx) : Math.atan2(dirY, dirX);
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
      moveAgainstBases(fragment.pos, fragment, radius, sidewaysX * side * radius, sidewaysY * side * radius, undefined, this.barriers(), this.worldSize);
      return fragment;
    });
    this.asteroids.splice(index, 1, ...fragments);
  }

  private respawnAsteroids(): void {
    if (this.pendingAsteroids.size === 0) return;
    const liveShips = [...this.ships.values()].filter((s) => s.hp > 0);
    for (const origin of this.pendingAsteroids) {
      const start = Math.floor(Math.random() * this.asteroidSpawnPoints.length);
      for (let i = 0; i < this.asteroidSpawnPoints.length; i++) {
        const pos = this.asteroidSpawnPoints[(start + i) % this.asteroidSpawnPoints.length];
        if (this.asteroids.some((a) => this.distanceFrom(pos, a.pos) < origin.radius + a.radius)) continue;
        if (this.upgradeDrops.some((drop) => this.distanceFrom(pos, drop.pos) < origin.radius + drop.radius)) continue;
        if (liveShips.some((s) => this.distanceFrom(pos, s) < origin.radius + SHIP_RADIUS)) continue;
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
      let targetBase: Base | undefined;
      for (const base of this.bases) {
        const radius = base.shield > 0 ? TEAM_BASE_RADIUS : base.armor > 0 ? BASE_ARMOR_RADIUS : 0;
        if (!shot.targetId && base.team !== shot.team && radius > 0) {
          const time = circleHitTime(shot.pos, dx, dy, base, radius + SHOT_RADIUS, this.worldSize);
          if (time < hitTime) {
            hitTime = time;
            targetBase = base;
          }
        }
      }
      for (let i = 0; i < this.asteroids.length; i++) {
        const a = this.asteroids[i];
        const time = circleHitTime(shot.pos, dx, dy, a.pos, a.radius + SHOT_RADIUS, this.worldSize);
        if (time < hitTime) {
          hitTime = time;
          asteroidIndex = i;
          targetBase = undefined;
        }
      }
      for (const s of this.ships.values()) {
        if (s.hp <= 0 || s.id === shot.ownerId || (shot.targetId && s.id !== shot.targetId)) continue;
        const time = circleHitTime(shot.pos, dx, dy, s, SHIP_RADIUS + SHOT_RADIUS, this.worldSize);
        if (time < hitTime) {
          hitTime = time;
          target = s;
          targetBase = undefined;
          asteroidIndex = -1;
        }
      }
      if (hitTime !== Infinity) {
        if (target) {
          if (target.team !== shot.team) this.damage(target, shot.damage);
        } else if (targetBase) {
          this.damageBase(targetBase, shot.damage);
        } else if (asteroidIndex >= 0) {
          this.hitAsteroid(asteroidIndex, shot.vx, shot.vy, {
            x: wrap(shot.pos.x + dx * hitTime, this.worldSize),
            y: wrap(shot.pos.y + dy * hitTime, this.worldSize),
          }, shot.ownerId);
        }
        return false;
      }
      shot.pos.x = wrap(shot.pos.x + dx, this.worldSize);
      shot.pos.y = wrap(shot.pos.y + dy, this.worldSize);
      this.teleportAtWormhole(`shot:${shot.id}`, shot.pos, SHOT_RADIUS);
      shot.remaining -= travel;
      return shot.remaining > TIME_EPSILON;
    });
  }

  /** Launches a missile along the turret if the ship has one loaded and none in flight. */
  private launchMissile(s: Ship): void {
    if (s.missiles < 1 || this.missiles.some((m) => m.ownerId === s.id)) return;
    const angle = turretHeading(s);
    const forwardSpeed = Math.max(0, s.vx * Math.cos(angle) + s.vy * Math.sin(angle));
    s.missiles--;
    const pos = {
      x: wrap(s.x + Math.cos(angle) * SHIP_RADIUS, this.worldSize),
      y: wrap(s.y + Math.sin(angle) * SHIP_RADIUS, this.worldSize),
    };
    this.missiles.push({
      id: `missile-${this.nextMissileId++}`,
      ownerId: s.id,
      pos,
      angle,
      speed: MISSILE_SPEED + forwardSpeed,
      damage: this.shipUpgradeValue(s, "shotDamage") * MISSILE_DAMAGE_FACTOR,
      remaining: MISSILE_LIFETIME,
    });
    this.weaponFires.push({ weapon: "missile", pos: { ...pos } });
  }

  /** Steers missiles with their owner's X / Z input and detonates them on impact or when their fuel runs out. */
  private moveMissiles(dt: number): void {
    const flying: Missile[] = [];
    const detonations: { missile: Missile; pos: Vec2 }[] = [];
    for (const missile of this.missiles) {
      const owner = this.ships.get(missile.ownerId);
      missile.angle += (owner?.input.steer ?? 0) * MISSILE_TURN_RATE * dt;
      const travel = Math.min(dt, missile.remaining);
      const dx = Math.cos(missile.angle) * missile.speed * travel;
      const dy = Math.sin(missile.angle) * missile.speed * travel;
      let hitTime = Infinity;
      for (const base of this.bases) {
        const radius = base.shield > 0 ? TEAM_BASE_RADIUS : base.armor > 0 ? BASE_ARMOR_RADIUS : 0;
        if (base.team !== owner?.team && radius > 0) {
          hitTime = Math.min(hitTime, circleHitTime(missile.pos, dx, dy, base, radius + MISSILE_RADIUS, this.worldSize));
        }
      }
      for (const a of this.asteroids) {
        hitTime = Math.min(hitTime, circleHitTime(missile.pos, dx, dy, a.pos, a.radius + MISSILE_RADIUS, this.worldSize));
      }
      for (const s of this.ships.values()) {
        if (s.hp > 0 && s.id !== missile.ownerId) {
          hitTime = Math.min(hitTime, circleHitTime(missile.pos, dx, dy, s, SHIP_RADIUS + MISSILE_RADIUS, this.worldSize));
        }
      }
      const t = hitTime === Infinity ? 1 : hitTime;
      missile.pos.x = wrap(missile.pos.x + dx * t, this.worldSize);
      missile.pos.y = wrap(missile.pos.y + dy * t, this.worldSize);
      missile.remaining -= travel;
      if (hitTime !== Infinity || missile.remaining <= TIME_EPSILON) {
        detonations.push({ missile, pos: { ...missile.pos } });
      } else {
        this.teleportAtWormhole(`missile:${missile.id}`, missile.pos, MISSILE_RADIUS);
        flying.push(missile);
      }
    }
    this.missiles = flying;
    for (const { missile, pos } of detonations) this.detonate(missile, pos);
  }

  /**
   * A missile blast damages every ship and breaks every asteroid within reach, including the
   * shooter and teammates. Team base shields protect everything inside them.
   */
  private detonate(missile: Missile, pos: Vec2): void {
    this.addExplosion("missile", pos, 0, 0, MISSILE_BLAST_RADIUS);
    const activeShields = this.bases.filter((base) => base.shield > 0);
    const owner = this.ships.get(missile.ownerId);
    for (const base of this.bases) {
      const radius = base.shield > 0 ? TEAM_BASE_RADIUS : base.armor > 0 ? BASE_ARMOR_RADIUS : 0;
      if (base.team !== owner?.team && radius > 0 && this.distanceFrom(pos, base) <= radius + MISSILE_BLAST_RADIUS) {
        this.damageBase(base, missile.damage);
      }
    }
    const shielded = (p: Vec2) => activeShields.some((base) =>
      this.distanceFrom(p, base) < TEAM_BASE_RADIUS && this.distanceFrom(pos, base) >= TEAM_BASE_RADIUS);
    for (const s of this.ships.values()) {
      if (s.hp <= 0 || shielded(s)) continue;
      if (this.distanceFrom(pos, s) <= MISSILE_BLAST_RADIUS + SHIP_RADIUS) this.damage(s, missile.damage);
    }
    const caught = this.asteroids.filter((a) => this.distanceFrom(pos, a.pos) <= MISSILE_BLAST_RADIUS + a.radius);
    for (const asteroid of caught) {
      const index = this.asteroids.indexOf(asteroid);
      if (index < 0) continue;
      const dirX = wrapDelta(asteroid.pos.x - pos.x, this.worldSize);
      const dirY = wrapDelta(asteroid.pos.y - pos.y, this.worldSize);
      const distance = Math.hypot(dirX, dirY);
      const hit = distance > 0
        ? {
            x: wrap(asteroid.pos.x - (dirX / distance) * asteroid.radius, this.worldSize),
            y: wrap(asteroid.pos.y - (dirY / distance) * asteroid.radius, this.worldSize),
          }
        : { ...asteroid.pos };
      this.hitAsteroid(index, dirX || 1, dirY, hit);
    }
  }

  /**
   * Traces each firing ship's laser beam and applies its damage for this step. The beam stops at the
   * first ship (damaging only opponents) and bounces off asteroids and hostile shields, losing potency.
   */
  private fireLasers(ships: Ship[], dt: number): void {
    this.beams = [];
    for (const s of ships) {
      if (s.hp <= 0 || !this.ships.has(s.id) || this.isInTeamBase(s)) {
        s.laserFocus = undefined;
        continue;
      }
      const aim = turretHeading(s);
      let dirX = Math.cos(aim);
      let dirY = Math.sin(aim);
      let pos = { x: s.x + dirX * SHIP_RADIUS, y: s.y + dirY * SHIP_RADIUS };
      if (!s.laserFocus || this.distanceFrom(pos, s.laserFocus.origin) >= LASER_FOCUS_TRAVEL ||
          Math.abs(wrapDelta(aim - s.laserFocus.aim, 2 * Math.PI)) >= LASER_FOCUS_TURN) {
        s.laserFocus = { origin: pos, aim, held: 0 };
      }
      const focus = s.laserFocus.held / LASER_FOCUS_SECONDS;
      s.laserFocus.held = Math.min(LASER_FOCUS_SECONDS, s.laserFocus.held + dt);
      const points = [{ ...pos }];
      let remaining = this.shipUpgradeValue(s, "laserRange");
      let potency = 1;
      const dps = this.shipUpgradeValue(s, "laserIntensity") *
        (1 + focus * (LASER_FOCUS_MULTIPLIER - 1));
      for (let bounce = 0; ; bounce++) {
        const dx = dirX * remaining;
        const dy = dirY * remaining;
        let hitTime = Infinity;
        let reflector: Vec2 | undefined;
        let target: Ship | undefined;
        let targetBase: Base | undefined;
        const consider = (time: number, center: Vec2, ship?: Ship, base?: Base) => {
          if (time < hitTime) {
            hitTime = time;
            reflector = ship ? undefined : center;
            target = ship;
            targetBase = base;
          }
        };
        for (const base of this.bases) {
          const radius = base.shield > 0 ? TEAM_BASE_RADIUS : base.armor > 0 ? BASE_ARMOR_RADIUS : 0;
          if (base.team !== s.team && radius > 0) consider(circleHitTime(pos, dx, dy, base, radius, this.worldSize), base, undefined, base);
        }
        for (const a of this.asteroids) consider(circleHitTime(pos, dx, dy, a.pos, a.radius, this.worldSize), a.pos);
        for (const other of this.ships.values()) {
          if (other.hp > 0 && other !== s) consider(circleHitTime(pos, dx, dy, other, SHIP_RADIUS, this.worldSize), other, other);
        }
        if (hitTime === Infinity) {
          points.push({ x: pos.x + dx, y: pos.y + dy });
          break;
        }
        pos = { x: pos.x + dx * hitTime, y: pos.y + dy * hitTime };
        points.push({ ...pos });
        if (targetBase) {
          const multiplier = targetBase.shield > 0 ? LASER_SHIELD_MULTIPLIER : 1;
          this.damageBase(targetBase, dps * potency * multiplier, dt);
        }
        const hitShip: Ship | undefined = target;
        if (hitShip) {
          if (hitShip.team !== s.team) this.damage(hitShip, dps * potency * dt);
          break;
        }
        if (bounce >= LASER_MAX_BOUNCES || !reflector) break;
        const nx = wrapDelta(pos.x - reflector.x, this.worldSize);
        const ny = wrapDelta(pos.y - reflector.y, this.worldSize);
        const length = Math.hypot(nx, ny) || 1;
        const along = dirX * (nx / length) + dirY * (ny / length);
        if (along < 0) {
          dirX -= 2 * along * (nx / length);
          dirY -= 2 * along * (ny / length);
        }
        remaining *= 1 - hitTime;
        potency *= 1 - LASER_BOUNCE_LOSS;
        // Step off the surface so the next trace does not hit it again straight away.
        pos = { x: pos.x + (nx / length) * 1e-6, y: pos.y + (ny / length) * 1e-6 };
      }
      this.beams.push({ id: s.id, team: s.team, points, focus });
    }
  }

  /** Ships inside their home base are slowly repaired and have their missiles restocked. */
  private serviceInBase(dt: number): void {
    for (const s of this.ships.values()) {
      if (!this.isInTeamBase(s)) continue;
      s.hp = Math.min(s.maxHp, s.hp + s.maxHp * BASE_REPAIR_RATE * dt);
      s.missiles = MISSILE_CAPACITY;
    }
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
        undefined,
        this.barriers(),
        this.worldSize,
      );
      if (asteroid.indomitable && hitShield) this.aimIaoAtClosestPlayer(asteroid);
      if (asteroid.indomitable) this.faceIaoTowardClosestPlayer(asteroid);
    }
    for (const asteroid of this.asteroids) {
      this.teleportAtWormhole(`asteroid:${asteroid.id}`, asteroid.pos, asteroid.radius);
    }
    for (const drop of this.upgradeDrops) drop.angle += UPGRADE_DROP_ROTATION_SPEED * dt;
    for (const wormhole of this.wormholes) wormhole.angle += UPGRADE_DROP_ROTATION_SPEED * dt;
  }

  private closestPlayerDirection(iao: Asteroid): { dx: number; dy: number; distance: number } | undefined {
    let closest: Ship | undefined;
    let closestDistanceSquared = Infinity;
    for (const ship of this.ships.values()) {
      if (ship.hp <= 0) continue;
      const dx = wrapDelta(ship.x - iao.pos.x, this.worldSize);
      const dy = wrapDelta(ship.y - iao.pos.y, this.worldSize);
      const distanceSquared = dx * dx + dy * dy;
      if (distanceSquared < closestDistanceSquared) {
        closest = ship;
        closestDistanceSquared = distanceSquared;
      }
    }
    if (!closest || closestDistanceSquared === 0) return undefined;

    const dx = wrapDelta(closest.x - iao.pos.x, this.worldSize);
    const dy = wrapDelta(closest.y - iao.pos.y, this.worldSize);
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

  private createWormhole(pos: Vec2): void {
    this.wormholes.push({
      id: `wormhole-${this.nextWormholeId++}`,
      pos: { ...pos },
      radius: WORMHOLE_RADIUS,
      angle: 0,
    });
  }

  private hasAllAttributesBoost(ship: Ship): boolean {
    return ship.allAttributesBoostUntilMs > this.clockMs;
  }

  private shipUpgradeRank(ship: Ship, attribute: UpgradeAttribute): number {
    const boost = this.hasAllAttributesBoost(ship)
      ? ALL_ATTRIBUTES_RANK_BONUS
      : 0;
    return Math.min(ship.upgrades[attribute] + boost, UPGRADE_MAX_RANKS[attribute] ?? Infinity);
  }

  private shipUpgradeValue(ship: Ship, attribute: UpgradeAttribute): number {
    return upgradeValue(attribute, this.shipUpgradeRank(ship, attribute));
  }

  private expireAttributeBoosts(): void {
    for (const ship of this.ships.values()) {
      if (ship.allAttributesBoostUntilMs === 0 || this.hasAllAttributesBoost(ship)) continue;
      ship.allAttributesBoostUntilMs = 0;
      if (CANNON_MODES.indexOf(ship.cannonMode) > ship.upgrades.cannonPattern) {
        ship.cannonMode = CANNON_MODES[ship.upgrades.cannonPattern];
      }
      ship.maxHp = upgradeValue("hull", ship.upgrades.hull);
      ship.hp = Math.min(ship.hp, ship.maxHp);
    }
  }

  private collectUpgradeDrop(index: number, ship: Ship): void {
    const drop = this.upgradeDrops[index];
    if (drop.kind === "armor") {
      this.upgradeDrops.splice(index, 1);
      const restored = Math.min(ARMOR_PICKUP_AMOUNT, ship.maxArmor - ship.armor);
      ship.armor += restored;
      ship.maxArmor += ARMOR_PICKUP_AMOUNT - restored;
      return;
    }

    if (drop.kind === "allAttributes") {
      this.upgradeDrops.splice(index, 1);
      const alreadyBoosted = this.hasAllAttributesBoost(ship);
      ship.allAttributesBoostUntilMs = this.clockMs + ALL_ATTRIBUTES_DURATION_MS;
      if (!alreadyBoosted) {
        const previousMaxHp = ship.maxHp;
        ship.maxHp = this.shipUpgradeValue(ship, "hull");
        ship.hp = Math.min(ship.maxHp, ship.hp + ship.maxHp - previousMaxHp);
      }
      return;
    }

    const attributes = (Object.keys(UPGRADE_DEFINITIONS) as UpgradeAttribute[])
      .filter((attribute) => attribute !== "cannonPattern");
    if (drop.kind === "highestAttribute") {
      const candidates = attributes.filter(
        (attribute) =>
          ship.upgrades[attribute] + HIGHEST_ATTRIBUTE_RANK_BONUS <= (UPGRADE_MAX_RANKS[attribute] ?? Infinity),
      );
      this.upgradeDrops.splice(index, 1);
      if (candidates.length === 0) return;
      const highestRank = Math.max(...candidates.map((attribute) => ship.upgrades[attribute]));
      const highestAttributes = candidates.filter((attribute) => ship.upgrades[attribute] === highestRank);
      const attribute = highestAttributes[Math.floor(Math.random() * highestAttributes.length)];
      const previousMaxHp = ship.maxHp;
      ship.upgrades[attribute] += HIGHEST_ATTRIBUTE_RANK_BONUS;
      if (attribute === "hull") {
        ship.maxHp = this.shipUpgradeValue(ship, "hull");
        ship.hp = Math.min(ship.maxHp, ship.hp + ship.maxHp - previousMaxHp);
      }
      return;
    }
    const decreaseOptions = attributes.filter((attribute) => ship.upgrades[attribute] > 0);
    if (decreaseOptions.length === 0) return;
    const decreased = decreaseOptions[Math.floor(Math.random() * decreaseOptions.length)];
    const increaseOptions = attributes.filter((attribute) =>
      attribute !== decreased && ship.upgrades[attribute] + 2 <= (UPGRADE_MAX_RANKS[attribute] ?? Infinity));
    const increased = increaseOptions[Math.floor(Math.random() * increaseOptions.length)];
    const previousMaxHp = ship.maxHp;
    this.upgradeDrops.splice(index, 1);
    ship.upgrades[decreased]--;
    ship.upgrades[increased] += 2;
    if (decreased === "hull" || increased === "hull") {
      ship.maxHp = this.shipUpgradeValue(ship, "hull");
      ship.hp = Math.min(ship.maxHp, ship.hp + Math.max(0, ship.maxHp - previousMaxHp));
    }
  }

  private resolveUpgradePickups(ship: Ship): void {
    if (ship.hp <= 0) return;
    for (let i = 0; i < this.upgradeDrops.length; i++) {
      const drop = this.upgradeDrops[i];
      if (this.distanceFrom(ship, drop.pos) < SHIP_RADIUS + drop.radius) {
        this.collectUpgradeDrop(i, ship);
        return;
      }
    }
  }

  private teleportAtWormhole(entityKey: string, pos: Vec2, radius: number): boolean {
    const lockedId = this.wormholeLocks.get(entityKey);
    const lockedWormhole = this.wormholes.find((wormhole) => wormhole.id === lockedId);
    if (lockedWormhole && this.distanceFrom(pos, lockedWormhole.pos) < radius + lockedWormhole.radius) return false;
    if (lockedId) this.wormholeLocks.delete(entityKey);

    if (this.wormholes.length < 2) return false;
    const source = this.wormholes.find((wormhole) => this.distanceFrom(pos, wormhole.pos) < radius + wormhole.radius);
    if (!source) return false;
    const destinations = this.wormholes.filter((wormhole) => wormhole !== source);
    const destination = destinations[Math.floor(Math.random() * destinations.length)];
    pos.x = destination.pos.x;
    pos.y = destination.pos.y;
    this.wormholeLocks.set(entityKey, destination.id);
    this.teleportedThisStep.add(entityKey);
    return true;
  }

  private pruneWormholeLocks(): void {
    const activeEntities = new Set<string>();
    for (const ship of this.ships.values()) {
      if (ship.hp > 0) activeEntities.add(`ship:${ship.id}`);
    }
    for (const asteroid of this.asteroids) activeEntities.add(`asteroid:${asteroid.id}`);
    for (const shot of this.shots) activeEntities.add(`shot:${shot.id}`);
    for (const missile of this.missiles) activeEntities.add(`missile:${missile.id}`);
    for (const entityKey of this.wormholeLocks.keys()) {
      if (!activeEntities.has(entityKey)) this.wormholeLocks.delete(entityKey);
    }
  }

  /** Asteroids are equal-mass circles with perfectly elastic (restitution 1) collisions. */
  private collideAsteroids(): void {
    for (let i = 0; i < this.asteroids.length; i++) {
      const a = this.asteroids[i];
      for (let j = i + 1; j < this.asteroids.length; j++) {
        const b = this.asteroids[j];
        const dx = wrapDelta(b.pos.x - a.pos.x, this.worldSize);
        const dy = wrapDelta(b.pos.y - a.pos.y, this.worldSize);
        const minDistance = a.radius + b.radius;
        const distance = Math.hypot(dx, dy);
        if (distance >= minDistance) continue;

        if (a.indomitable && b.indomitable) {
          a.pos.x = wrap(a.pos.x + dx / 2, this.worldSize);
          a.pos.y = wrap(a.pos.y + dy / 2, this.worldSize);
          a.radius += b.radius / 2;
          a.vx += b.vx / 2;
          a.vy += b.vy / 2;
          this.asteroids.splice(j, 1);
          j--;
          this.faceIaoTowardClosestPlayer(a);
          continue;
        }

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

        moveAgainstBases(a.pos, a, a.radius, -nx * push, -ny * push, undefined, this.barriers(), this.worldSize);
        moveAgainstBases(b.pos, b, b.radius, nx * push, ny * push, undefined, this.barriers(), this.worldSize);
        if (a.indomitable) this.aimIaoAtClosestPlayer(a);
        if (b.indomitable) this.aimIaoAtClosestPlayer(b);
      }
    }
  }

  private boostTime(ship: Ship, dt: number): number {
    const repeat = ship.input.boost && this.shipUpgradeRank(ship, "boostRecharge") > STARTING_UPGRADE_RANK;
    if ((ship.boostPressed || repeat) && ship.boostCharge === 1) ship.boosting = true;
    ship.boostPressed = false;
    if (!ship.boosting) {
      const recharge = this.shipUpgradeValue(ship, "boostRecharge") / 100;
      ship.boostCharge = Math.min(1, ship.boostCharge + recharge * dt);
      if (ship.boostCharge > 1 - TIME_EPSILON) ship.boostCharge = 1;
      return 0;
    }

    const duration = this.shipUpgradeValue(ship, "boostDuration");
    const remaining = ship.boostCharge * duration;
    const activeTime = Math.min(dt, remaining);
    ship.boostCharge = Math.max(0, (remaining - dt) / duration);
    if (ship.boostCharge < TIME_EPSILON) {
      ship.boostCharge = 0;
      ship.boosting = false;
    }
    return activeTime;
  }

  private fireCannon(s: Ship, spread = false): void {
    const heading = turretHeading(s);
    const pos = {
      x: wrap(s.x + Math.cos(heading) * SHIP_RADIUS, this.worldSize),
      y: wrap(s.y + Math.sin(heading) * SHIP_RADIUS, this.worldSize),
    };
    for (const offset of spread ? [-CANNON_SPREAD_ANGLE, 0, CANNON_SPREAD_ANGLE] : [0]) {
      const angle = heading + offset;
      this.shots.push({
        id: `shot-${this.nextShotId++}`,
        ownerId: s.id,
        team: s.team,
        pos: { ...pos },
        vx: Math.cos(angle) * SHOT_SPEED,
        vy: Math.sin(angle) * SHOT_SPEED,
        damage: this.shipUpgradeValue(s, "shotDamage"),
        remaining: SHOT_LIFETIME,
      });
    }
    this.weaponFires.push({ weapon: "cannon", pos });
  }

  private move(dt: number): void {
    for (const s of this.ships.values()) {
      if (s.hp > 0) {
        s.angle += s.input.turn * this.shipUpgradeValue(s, "handling") * dt;
        const canFire = !s.weaponSwitch && !this.isInTeamBase(s);
        const trigger = (s.input.fire || s.firePressed) && canFire;
        if (!canFire || s.weapon !== "cannon") s.followUpIn = undefined;
        if (s.followUpIn !== undefined && s.followUpIn <= TIME_EPSILON) {
          this.fireCannon(s);
          s.followUpIn = undefined;
        } else if (trigger && s.weapon === "missile") {
          this.launchMissile(s);
        } else if (trigger && s.weapon === "cannon" && s.shotCooldown <= TIME_EPSILON && s.followUpIn === undefined) {
          this.fireCannon(s, s.cannonMode === "spread");
          if (s.cannonMode === "double") s.followUpIn = CANNON_DOUBLE_DELAY;
          s.shotCooldown = 1 / this.shipUpgradeValue(s, "fireRate");
        }
      }
      s.firePressed = false;
      if (s.followUpIn !== undefined) s.followUpIn = Math.max(0, s.followUpIn - dt);
      s.shotCooldown = Math.max(0, s.shotCooldown - dt);
      if (s.hp <= 0) continue;
      s.throttle = nextThrottle(s.throttle, s.input.thrust, dt);
      const boostTime = this.boostTime(s, dt);
      const normalSpeed = this.shipUpgradeValue(s, "speed");
      const previousSpeed = Math.hypot(s.vx, s.vy);
      const engineThrust = s.input.thrust ? this.shipUpgradeValue(s, "engine") * s.throttle : 0;
      const acceleration = engineThrust * dt + BOOST_THRUST * boostTime;
      if (acceleration > 0) {
        s.vx += Math.cos(s.angle) * acceleration;
        s.vy += Math.sin(s.angle) * acceleration;
      }
      const drag = Math.max(0, 1 - DRAG * dt);
      s.vx *= drag;
      s.vy *= drag;
      const speed = Math.hypot(s.vx, s.vy);
      let maxSpeed = normalSpeed;
      if (boostTime > 0) {
        maxSpeed += this.shipUpgradeValue(s, "boostSpeed");
        s.boostCoasting = true;
      } else if (s.boostCoasting) {
        // Normal thrust cannot sustain the overspeed. Decay only the surplus above the normal cap.
        const surplus = Math.min(speed, previousSpeed) - normalSpeed;
        const duration = this.shipUpgradeValue(s, "boostDuration");
        const remaining = surplus * Math.exp(-BOOST_SPEED_DECAY * STOCK_BOOST_DURATION / duration * dt);
        s.boostCoasting = remaining > 1;
        if (s.boostCoasting) maxSpeed += remaining;
      }
      if (speed > maxSpeed) {
        s.vx *= maxSpeed / speed;
        s.vy *= maxSpeed / speed;
      }
      moveAgainstBases(s, s, SHIP_RADIUS, s.vx * dt, s.vy * dt, s.team, this.barriers(), this.worldSize);
      this.resolveAsteroidCollisions(s, boostTime > 0);
      this.resolveUpgradePickups(s);
      if (s.hp > 0) {
        const pos = { x: s.x, y: s.y };
        this.teleportAtWormhole(`ship:${s.id}`, pos, SHIP_RADIUS);
        s.x = pos.x;
        s.y = pos.y;
      }
    }
  }

  private resolveAsteroidCollisions(ship: Ship, boosting: boolean): void {
    for (let i = 0; i < this.asteroids.length; i++) {
      const asteroid = this.asteroids[i];
      let dx = wrapDelta(ship.x - asteroid.pos.x, this.worldSize);
      let dy = wrapDelta(ship.y - asteroid.pos.y, this.worldSize);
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
      const breaksRock = boosting && !asteroid.indomitable &&
        this.shipUpgradeRank(ship, "boostSpeed") > STARTING_UPGRADE_RANK &&
        closingSpeed <= -ROCK_RAM_SPEED && ship.vx * dx + ship.vy * dy <= -ROCK_RAM_SPEED;
      if (closingSpeed < 0) {
        const restitution = asteroid.indomitable ? IAO_RESTITUTION : 0.6;
        const impulse = -(1 + restitution) * closingSpeed;
        ship.vx += impulse * dx;
        ship.vy += impulse * dy;
        if (breaksRock) {
          const count = this.asteroids.length;
          this.hitAsteroid(i, -dx, -dy, {
            x: wrap(asteroid.pos.x + dx * asteroid.radius, this.worldSize),
            y: wrap(asteroid.pos.y + dy * asteroid.radius, this.worldSize),
          });
          // Skip the replacement fragments until the next physics substep.
          i += this.asteroids.length - count;
        } else if (-closingSpeed >= BUMP_MIN_SPEED && this.clockMs - ship.lastBumpMs >= BUMP_COOLDOWN_MS) {
          ship.lastBumpMs = this.clockMs;
          const contact = {
            x: wrap(asteroid.pos.x + dx * asteroid.radius, this.worldSize),
            y: wrap(asteroid.pos.y + dy * asteroid.radius, this.worldSize),
          };
          this.addExplosion("bump", contact, asteroid.vx, asteroid.vy, asteroid.radius);
        }
        this.damage(ship, impactDamage(contactAngle(ship, -dx, -dy), -closingSpeed));
      }
      const push = minDistance - distance;
      moveAgainstBases(ship, ship, SHIP_RADIUS, dx * push, dy * push, ship.team, this.barriers(), this.worldSize);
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
        const dx = wrapDelta(b.x - a.x, this.worldSize);
        const dy = wrapDelta(b.y - a.y, this.worldSize);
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
        moveAgainstBases(a, a, SHIP_RADIUS, -nx * push, -ny * push, a.team, this.barriers(), this.worldSize);
        moveAgainstBases(b, b, SHIP_RADIUS, nx * push, ny * push, b.team, this.barriers(), this.worldSize);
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
    if (ship.hp <= 0 || amount <= 0) return;
    ship.hits++;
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
      this.dropCore(ship);
      this.addExplosion("ship", { x: ship.x, y: ship.y }, ship.vx, ship.vy, SHIP_RADIUS, ship.team);
      ship.hp = 0;
      ship.respawnTimer = RESPAWN_DELAY;
      ship.throttle = 0;
      ship.boostCharge = 0;
      ship.boosting = false;
      ship.boostCoasting = false;
      ship.boostPressed = false;
      ship.weaponSwitch = undefined;
      ship.followUpIn = undefined;
      ship.laserFocus = undefined;
      ship.vx = 0;
      ship.vy = 0;
    }
  }

  private trySpawn(ship: Ship, angle?: number): void {
    if (!this.basePowered(ship.team)) return;
    const base = this.teamBase(ship.team);
    const liveShips = [...this.ships.values()].filter((other) => other.hp > 0);
    for (const offset of SPAWN_OFFSETS) {
      const pos = { x: base.x + offset.x, y: base.y + offset.y };
      if (liveShips.some((other) => this.distanceFrom(pos, other) < 2 * SHIP_RADIUS)) {
        continue;
      }
      ship.x = pos.x;
      ship.y = pos.y;
      ship.vx = 0;
      ship.vy = 0;
      ship.angle = angle ?? Math.random() * Math.PI * 2;
      ship.hp = ship.maxHp;
      ship.armor = ship.maxArmor;
      ship.armorThreshold = ARMOR_THRESHOLD;
      ship.boostCharge = 1;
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
          Math.abs(wrapDelta(s.x - viewer.x, this.worldSize)) <= half &&
          Math.abs(wrapDelta(s.y - viewer.y, this.worldSize)) <= half)
      ) {
        result.push({
          id: s.id,
          name: s.name,
          team: s.team,
          pos: { x: s.x, y: s.y },
          velocity: { x: s.vx, y: s.vy },
          angle: s.angle,
          aimOffset: s.input.aimOffset ?? 0,
          hp: Math.ceil(s.hp),
          maxHp: s.maxHp,
          armor: s.armor,
          maxArmor: s.maxArmor,
          armorThreshold: s.armor > 0 ? s.armorThreshold : 0,
          throttle: s.throttle,
          boosting: s.boosting,
          ...(this.teleportedThisStep.has(`ship:${s.id}`) && { teleported: true }),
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
          Math.abs(wrapDelta(asteroid.pos.x - viewer.x, this.worldSize)) <= half + asteroid.radius &&
          Math.abs(wrapDelta(asteroid.pos.y - viewer.y, this.worldSize)) <= half + asteroid.radius,
      )
      .map(({ id, pos, radius, angle, indomitable }) => ({
        id,
        pos: { ...pos },
        radius,
        angle,
        indomitable,
        ...(this.teleportedThisStep.has(`asteroid:${id}`) && { teleported: true }),
      }));
  }

  /** Upgrade drops within the viewer's (wrapped) viewport plus a margin. */
  upgradeDropsFor(viewerId: string): UpgradeDropState[] {
    const viewer = this.ships.get(viewerId);
    if (!viewer) return [];
    const half = VIEW_SIZE / 2 + INTEREST_MARGIN;
    return this.upgradeDrops
      .filter(
        (drop) =>
          Math.abs(wrapDelta(drop.pos.x - viewer.x, this.worldSize)) <= half + drop.radius &&
          Math.abs(wrapDelta(drop.pos.y - viewer.y, this.worldSize)) <= half + drop.radius,
      )
      .map((drop) => ({ ...drop, pos: { ...drop.pos } }));
  }

  /** Wormholes within the viewer's (wrapped) viewport plus a margin. */
  wormholesFor(viewerId: string): WormholeState[] {
    const viewer = this.ships.get(viewerId);
    if (!viewer) return [];
    const half = VIEW_SIZE / 2 + INTEREST_MARGIN;
    return this.wormholes
      .filter(
        (wormhole) =>
          Math.abs(wrapDelta(wormhole.pos.x - viewer.x, this.worldSize)) <= half + wormhole.radius &&
          Math.abs(wrapDelta(wormhole.pos.y - viewer.y, this.worldSize)) <= half + wormhole.radius,
      )
      .map((wormhole) => ({ ...wormhole, pos: { ...wormhole.pos } }));
  }

  /** Explosions in progress whose blast is within the viewer's (wrapped) viewport plus a margin. */
  explosionsFor(viewerId: string): ExplosionState[] {
    const viewer = this.ships.get(viewerId);
    if (!viewer) return [];
    const half = VIEW_SIZE / 2 + INTEREST_MARGIN + EXPLOSION_REACH;
    const result: ExplosionState[] = [];
    for (const e of this.explosions) {
      const age = this.clockMs - e.startedMs;
      const center = explosionCenter(e.pos, e.vx, e.vy, age, this.worldSize);
      if (
        Math.abs(wrapDelta(center.x - viewer.x, this.worldSize)) <= half &&
        Math.abs(wrapDelta(center.y - viewer.y, this.worldSize)) <= half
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

  missilesFor(viewerId: string): MissileState[] {
    const viewer = this.ships.get(viewerId);
    if (!viewer) return [];
    const half = VIEW_SIZE / 2 + INTEREST_MARGIN;
    return this.missiles
      .filter(({ pos }) =>
        Math.abs(wrapDelta(pos.x - viewer.x, this.worldSize)) <= half &&
        Math.abs(wrapDelta(pos.y - viewer.y, this.worldSize)) <= half,
      )
      .map(({ id, pos, angle }) => ({
        id,
        pos: { ...pos },
        angle,
        ...(this.teleportedThisStep.has(`missile:${id}`) && { teleported: true }),
      }));
  }

  /** Beams starting close enough to the viewer to cross their viewport. */
  beamsFor(viewerId: string): BeamState[] {
    const viewer = this.ships.get(viewerId);
    if (!viewer) return [];
    const half = VIEW_SIZE / 2 + INTEREST_MARGIN;
    return this.beams
      .filter(({ points }) => points.some((b, i) => {
        if (i === 0) return false;
        const a = points[i - 1];
        return Math.abs(wrapDelta((a.x + b.x) / 2 - viewer.x, this.worldSize)) <= half + Math.abs(b.x - a.x) / 2 &&
          Math.abs(wrapDelta((a.y + b.y) / 2 - viewer.y, this.worldSize)) <= half + Math.abs(b.y - a.y) / 2;
      }))
      .map((beam) => ({ ...beam, points: beam.points.map((p) => ({ ...p })) }));
  }

  weaponFiresFor(viewerId: string): WeaponFire[] {
    const viewer = this.ships.get(viewerId);
    if (!viewer) return [];
    return this.weaponFires.filter(({ pos }) => this.distanceFrom(pos, viewer) <= VIEW_SIZE / 2 + INTEREST_MARGIN);
  }

  shotsFor(viewerId: string): ShotState[] {
    const viewer = this.ships.get(viewerId);
    if (!viewer) return [];
    const half = VIEW_SIZE / 2 + INTEREST_MARGIN + SHOT_RADIUS;
    return this.shots
      .filter(({ pos }) =>
        Math.abs(wrapDelta(pos.x - viewer.x, this.worldSize)) <= half &&
        Math.abs(wrapDelta(pos.y - viewer.y, this.worldSize)) <= half,
      )
      .map(({ id, pos }) => ({
        id,
        pos: { ...pos },
        ...(this.teleportedThisStep.has(`shot:${id}`) && { teleported: true }),
      }));
  }

  private teamBase(team: TeamColor): Base {
    const base = this.bases.find((entry) => entry.team === team);
    if (!base) throw new Error(`No base for team ${team}`);
    return base;
  }

  private distanceFrom(a: Vec2, b: Vec2): number {
    return Math.hypot(wrapDelta(a.x - b.x, this.worldSize), wrapDelta(a.y - b.y, this.worldSize));
  }
}

function turretHeading(ship: Ship): number {
  return ship.angle + (ship.input.aimOffset ?? 0);
}

/** Angle between the ship's heading and the direction (dirX, dirY) to the contact point, in [0, PI]. */
function contactAngle(ship: Ship, dirX: number, dirY: number): number {
  const dot = Math.cos(ship.angle) * dirX + Math.sin(ship.angle) * dirY;
  return Math.acos(Math.max(-1, Math.min(1, dot)));
}
