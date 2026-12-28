import {
  VIEW_HEIGHT,
  VIEW_WIDTH,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  wrap,
  wrapDelta,
  type InputState,
  type ShipState,
} from "@star-defender/shared";

const TURN_RATE = 3.5; // rad/s
const THRUST = 400; // units/s^2
const DRAG = 0.4; // fraction of velocity lost per second
const MAX_SPEED = 500; // units/s
/** Extra margin beyond the viewport within which other ships are still sent. */
const INTEREST_MARGIN = 150;

interface Ship {
  id: string;
  name: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  input: InputState;
}

const NO_INPUT: InputState = { thrust: false, turn: 0, fire: false };

export class Game {
  tick = 0;
  private ships = new Map<string, Ship>();

  get playerCount(): number {
    return this.ships.size;
  }

  addShip(id: string, name: string): void {
    this.ships.set(id, {
      id,
      name,
      x: Math.random() * WORLD_WIDTH,
      y: Math.random() * WORLD_HEIGHT,
      vx: 0,
      vy: 0,
      angle: Math.random() * Math.PI * 2,
      input: NO_INPUT,
    });
  }

  removeShip(id: string): void {
    this.ships.delete(id);
  }

  setInput(id: string, input: InputState): void {
    const ship = this.ships.get(id);
    if (ship) ship.input = input;
  }

  step(dt: number): void {
    this.tick++;
    for (const s of this.ships.values()) {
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
    }
  }

  /** Ships within the viewer's (wrapped) viewport plus a margin, always including the viewer. */
  snapshotFor(viewerId: string): ShipState[] {
    const viewer = this.ships.get(viewerId);
    if (!viewer) return [];
    const halfW = VIEW_WIDTH / 2 + INTEREST_MARGIN;
    const halfH = VIEW_HEIGHT / 2 + INTEREST_MARGIN;
    const result: ShipState[] = [];
    for (const s of this.ships.values()) {
      if (
        s === viewer ||
        (Math.abs(wrapDelta(s.x - viewer.x, WORLD_WIDTH)) <= halfW &&
          Math.abs(wrapDelta(s.y - viewer.y, WORLD_HEIGHT)) <= halfH)
      ) {
        result.push({ id: s.id, name: s.name, pos: { x: s.x, y: s.y }, angle: s.angle });
      }
    }
    return result;
  }
}
