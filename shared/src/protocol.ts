import type { TeamColor } from "./teams";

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
  /** Heading in radians; 0 points along +x, increasing clockwise on screen. */
  angle: number;
  /** Turret heading in the same coordinate system as the hull. */
  aimAngle: number;
  /** Hit points, 0-100. A ship awaiting spawn has 0 HP and is only sent to its owner. */
  hp: number;
}

export interface AsteroidState {
  id: string;
  pos: Vec2;
  radius: number;
  angle: number;
  indomitable: boolean;
}

/** A ship explosion in progress; a visual effect only, it never affects other objects. */
export interface ExplosionState {
  /** Unique per explosion; also seeds the randomized look of the effect. */
  id: number;
  /** Where the ship was destroyed. */
  pos: Vec2;
  /** The ship's velocity when destroyed; the blast drifts along with it. */
  vx: number;
  vy: number;
  team: TeamColor;
  /** Milliseconds since the ship was destroyed. */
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
  | ({ type: "input" } & InputState);

/** Messages sent from server to client. */
export type ServerMessage =
  | { type: "welcome"; id: string }
  | { type: "teams"; counts: Partial<Record<TeamColor, number>> }
  /** Ships, asteroids, and shots visible to the receiving player. */
  | {
      type: "state";
      tick: number;
      /** Server clock in ms when this state was simulated; lets clients smooth out network jitter. */
      time: number;
      ships: ShipState[];
      asteroids: AsteroidState[];
      /** Ship explosions in progress near the receiving player. */
      explosions: ExplosionState[];
      shots: ShotState[];
      /** Whole seconds until eligible to spawn; 0 means waiting for a clear spot. */
      respawnIn?: number;
    };
