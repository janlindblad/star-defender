import { wrapDelta } from "@star-defender/shared";

const FLICK_THRESHOLD = 5;
const FLICK_WINDOW_MS = 50;
const AIM_STEP = (2 * Math.PI) / 180;

export class TurretAim {
  offset = 0;
  private dx = 0;
  private dy = 0;
  private startedAt = -Infinity;

  resetMotion(): void {
    this.dx = 0;
    this.dy = 0;
    this.startedAt = -Infinity;
  }

  reset(): void {
    this.offset = 0;
    this.resetMotion();
  }

  move(dx: number, dy: number, time: number, shipAngle: number): void {
    if (dx === 0 && dy === 0) return;
    if (time - this.startedAt > FLICK_WINDOW_MS) {
      this.resetMotion();
      this.startedAt = time;
    }
    this.dx += dx;
    this.dy += dy;
    if (Math.hypot(this.dx, this.dy) >= FLICK_THRESHOLD) {
      this.offset = wrapDelta(Math.atan2(this.dy, this.dx) - shipAngle, 2 * Math.PI);
      this.resetMotion();
    }
  }

  nudge(direction: -1 | 1): void {
    this.rotate(direction * AIM_STEP);
  }

  rotate(radians: number): void {
    this.offset = wrapDelta(this.offset + radians, 2 * Math.PI);
    this.resetMotion();
  }
}
