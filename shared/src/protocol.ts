export const SERVER_PORT = 8080;

export interface Vec2 {
  x: number;
  y: number;
}

export interface ShipState {
  id: string;
  pos: Vec2;
  angle: number;
}

/** Messages sent from client to server. */
export type ClientMessage =
  | { type: "join"; name: string }
  | { type: "input"; thrust: boolean; turn: -1 | 0 | 1; fire: boolean };

/** Messages sent from server to client. */
export type ServerMessage =
  | { type: "welcome"; id: string }
  | { type: "state"; tick: number; ships: ShipState[] };
