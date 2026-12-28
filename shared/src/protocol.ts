import type { TeamColor } from "./teams";
import type {
  PlayerProgression,
  RefundFailureReason,
  UpgradeAttribute,
  UpgradeFailureReason,
} from "./upgrades";
import type { CannonMode, WeaponType } from "./weapons";
import type { GameSize } from "./world";

export const SERVER_PORT = 8080;

export interface Vec2 {
  x: number;
  y: number;
}

export interface BaseState {
  team: TeamColor;
  shield: number;
  armor: number;
  maxShield: number;
  maxArmor: number;
  powered: boolean;
  capturedCores: number;
  armorThreshold: number;
  cannonAngles: number[];
  underAttack: boolean;
}

export interface EnergyCoreState {
  team: TeamColor;
  pos: Vec2;
  carrierId?: string;
  storedAt?: TeamColor;
}

export interface ShipState {
  id: string;
  name: string;
  team: TeamColor;
  pos: Vec2;
  velocity: Vec2;
  /** Heading in radians; 0 points along +x, increasing clockwise on screen. */
  angle: number;
  /** Turret angle relative to the hull, increasing clockwise. */
  aimOffset: number;
  /** Current hit points. A ship awaiting spawn has 0 HP and is only sent to its owner. */
  hp: number;
  /** Maximum hit points; varies with the ship's hull upgrades. */
  maxHp: number;
  /** Current and maximum armor hit points, plus current damage threshold. */
  armor: number;
  maxArmor: number;
  armorThreshold: number;
  /** Engine output, 0 (off) to 1 (full thrust); builds while thrust is held. Drives the engine flame. */
  throttle: number;
  /** The booster is currently firing. */
  boosting?: boolean;
  /** This object teleported during the current simulation step; clients should not interpolate across it. */
  teleported?: boolean;
}

export interface AsteroidState {
  id: string;
  pos: Vec2;
  radius: number;
  angle: number;
  indomitable: boolean;
  teleported?: boolean;
}

export interface UpgradeDropState {
  id: string;
  pos: Vec2;
  radius: number;
  angle: number;
  kind: "attribute" | "allAttributes" | "highestAttribute" | "armor";
}

export interface WormholeState {
  id: string;
  pos: Vec2;
  radius: number;
  angle: number;
}

/** What an explosion effect depicts. */
export type ExplosionKind =
  /** A ship destroyed. */
  | "ship"
  /** An asteroid hit by a shot and split in two. */
  | "rockSplit"
  /** An asteroid hit by a shot and removed. */
  | "rockBreak"
  /** A shot glancing off the indomitable asteroid. */
  | "ricochet"
  /** A ship hitting an asteroid hard. */
  | "bump"
  /** A missile detonating. */
  | "missile";

/** A short-lived effect in progress (a ship exploding, rock debris, ...); visual only, it never affects other objects. */
export interface ExplosionState {
  /** Unique per explosion; also seeds the randomized look of the effect. */
  id: number;
  kind: ExplosionKind;
  /** Rough radius of what was hit or destroyed, in world units; the effect scales with it. */
  size: number;
  /** Where it happened. */
  pos: Vec2;
  /** The velocity of the thing it happened to; the effect drifts along with it. */
  vx: number;
  vy: number;
  /** The destroyed ship's team; null for rock effects. */
  team: TeamColor | null;
  /** Milliseconds since it started. */
  age: number;
}

export interface ShotState {
  id: string;
  pos: Vec2;
  teleported?: boolean;
}

export interface MissileState {
  id: string;
  pos: Vec2;
  /** Heading in radians. */
  angle: number;
  teleported?: boolean;
}

/** An audible weapon launch during this tick, independent of projectile lifetime. */
export interface WeaponFire {
  weapon: "cannon" | "missile";
  pos: Vec2;
}

/** A laser beam fired this tick. */
export interface BeamState {
  /** The firing ship's id. */
  id: string;
  team: TeamColor;
  /** Damage ramp from 0 (base power) to 1 (fully focused). */
  focus?: number;
  /**
   * The beam's path: the muzzle, then each bounce, then where it ends. Coordinates are continuous
   * (not wrapped), so a beam crossing the world seam may leave the [0, size) range.
   */
  points: Vec2[];
}

export interface InputState {
  thrust: boolean;
  /** Press for a burst; with a recharge upgrade, hold to boost again when recharged. */
  boost?: boolean;
  turn: -1 | 0 | 1;
  fire: boolean;
  /** Turret angle relative to the hull in [-π, π]; absent to aim along the hull. */
  aimOffset?: number;
  /** Held X / K (1, clockwise) or Z / J (-1, counterclockwise); absent means 0. */
  steer?: -1 | 0 | 1;
}

/** Messages sent from client to server. */
export type ClientMessage =
  | { type: "join"; name: string; team: TeamColor; size: GameSize }
  | { type: "upgrade"; attribute: UpgradeAttribute }
  | { type: "refund"; attribute: UpgradeAttribute }
  | { type: "upgrade-all"; attribute: UpgradeAttribute }
  | { type: "refund-all"; attribute: UpgradeAttribute }
  | { type: "weapon"; weapon: WeaponType }
  | { type: "core-interact" }
  | { type: "cannon-mode"; mode: CannonMode }
  | ({ type: "input" } & InputState);

/** Messages sent from server to client. */
export type ServerMessage =
  | { type: "welcome"; id: string; size: GameSize }
  | { type: "teams"; size: GameSize; counts: Partial<Record<TeamColor, number>> }
  | { type: "join-rejected"; reason: "team-unavailable" | "match-ended" }
  /** Ships, asteroids, and shots visible to the receiving player. */
  | { type: "upgrade-result"; attribute: UpgradeAttribute; success: true }
  | { type: "upgrade-result"; attribute: UpgradeAttribute; success: false; reason: UpgradeFailureReason }
  | { type: "refund-result"; attribute: UpgradeAttribute; success: true }
  | { type: "refund-result"; attribute: UpgradeAttribute; success: false; reason: RefundFailureReason }
  /** Ships and asteroids visible to the receiving player (wrapped distance within their viewport). */
  | {
      type: "state";
      tick: number;
      /** Server clock in ms when this state was simulated; lets clients smooth out network jitter. */
      time: number;
      ships: ShipState[];
      bases: BaseState[];
      cores: EnergyCoreState[];
      coreAction?: "tow" | "deposit";
      winningTeam?: TeamColor;
      asteroids: AsteroidState[];
      upgradeDrops: UpgradeDropState[];
      wormholes: WormholeState[];
      /** Effects in progress near the receiving player: ship explosions, rock debris, ... */
      explosions: ExplosionState[];
      shots: ShotState[];
      missiles: MissileState[];
      /** Laser beams being fired this tick. */
      beams: BeamState[];
      weaponFires: WeaponFire[];
      /** Whole seconds until eligible to spawn; 0 means waiting for a clear spot. */
      respawnIn?: number;
      /** Private progression and base access state for the receiving player. */
      player: PlayerProgression;
    };
