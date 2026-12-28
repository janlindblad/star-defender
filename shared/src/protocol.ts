export const SERVER_PORT = 8080;

export interface Vec2 {
  x: number;
  y: number;
}

export interface ShipState {
  id: string;
  name: string;
  pos: Vec2;
  /** Heading in radians; 0 points along +x, increasing clockwise on screen. */
  angle: number;
}

export interface InputState {
  thrust: boolean;
  turn: -1 | 0 | 1;
  fire: boolean;
}

/** Messages sent from client to server. */
export type ClientMessage =
  | { type: "join"; name: string }
  | ({ type: "input" } & InputState);

/** Messages sent from server to client. */
export type ServerMessage =
  | { type: "welcome"; id: string }
  /** Ships visible to the receiving player (wrapped distance within their viewport). */
  | { type: "state"; tick: number; ships: ShipState[] };
