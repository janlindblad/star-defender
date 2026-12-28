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
  /** Hit points, 0-100. 0 means destroyed (only sent to the ship's own player, while awaiting respawn). */
  hp: number;
}

export interface AsteroidState {
  id: string;
  pos: Vec2;
  radius: number;
  angle: number;
}

export interface InputState {
  thrust: boolean;
  turn: -1 | 0 | 1;
  fire: boolean;
}

/** Messages sent from client to server. */
export type ClientMessage =
  | { type: "join"; name: string; team: TeamColor }
  | ({ type: "input" } & InputState);

/** Messages sent from server to client. */
export type ServerMessage =
  | { type: "welcome"; id: string }
  /** Ships and asteroids visible to the receiving player (wrapped distance within their viewport). */
  | {
      type: "state";
      tick: number;
      /** Server clock in ms when this state was simulated; lets clients smooth out network jitter. */
      time: number;
      ships: ShipState[];
      asteroids: AsteroidState[];
      /** Whole seconds until respawn; only present while the receiving player's ship is destroyed. */
      respawnIn?: number;
    };
