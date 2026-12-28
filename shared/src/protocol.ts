import type { TeamColor } from "./teams";
import type {
  PlayerProgression,
  RefundFailureReason,
  UpgradeAttribute,
  UpgradeFailureReason,
} from "./upgrades";

export const SERVER_PORT = 8080;

export interface Vec2 {
  x: number;
  y: number;
}

export interface ShipState {
  id: string;
  name: string;
  team: TeamColor;
  pos: Vec2;
  velocity: Vec2;
  /** Heading in radians; 0 points along +x, increasing clockwise on screen. */
  angle: number;
  /** Turret heading in the same coordinate system as the hull. */
  aimAngle: number;
  /** Current hit points. A ship awaiting spawn has 0 HP and is only sent to its owner. */
  hp: number;
  /** Maximum hit points; varies with the ship's hull upgrades. */
  maxHp: number;
  /** Armor hit points and current damage threshold. */
  armor: number;
  armorThreshold: number;
  /** Engine output, 0 (off) to 1 (full thrust); builds while thrust is held. Drives the engine flame. */
  throttle: number;
}

export interface AsteroidState {
  id: string;
  pos: Vec2;
  radius: number;
  angle: number;
  indomitable: boolean;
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
  | "bump";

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
}

export interface InputState {
  thrust: boolean;
  turn: -1 | 0 | 1;
  fire: boolean;
  /** Absolute turret heading in [-π, π]; absent to aim along the hull. */
  aimAngle?: number;
}

/** Messages sent from client to server. */
export type ClientMessage =
  | { type: "join"; name: string; team: TeamColor }
  | { type: "upgrade"; attribute: UpgradeAttribute }
  | { type: "refund"; attribute: UpgradeAttribute }
  | ({ type: "input" } & InputState);

/** Messages sent from server to client. */
export type ServerMessage =
  | { type: "welcome"; id: string }
  | { type: "teams"; counts: Partial<Record<TeamColor, number>> }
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
      asteroids: AsteroidState[];
      /** Effects in progress near the receiving player: ship explosions, rock debris, ... */
      explosions: ExplosionState[];
      shots: ShotState[];
      /** Whole seconds until eligible to spawn; 0 means waiting for a clear spot. */
      respawnIn?: number;
      /** Private progression and base access state for the receiving player. */
      player: PlayerProgression;
    };
