import { wrapDelta } from "@star-defender/shared";

const FLICK_THRESHOLD = 5;
const FLICK_WINDOW_MS = 50;
const AIM_STEP = (2 * Math.PI) / 180;

export class TurretAim {
  angle: number | undefined;
  private dx = 0;
  private dy = 0;
  private startedAt = -Infinity;

  resetMotion(): void {
    this.dx = 0;
    this.dy = 0;
    this.startedAt = -Infinity;
  }

  move(dx: number, dy: number, time: number): void {
    if (dx === 0 && dy === 0) return;
    if (time - this.startedAt > FLICK_WINDOW_MS) {
      this.resetMotion();
      this.startedAt = time;
    }
    this.dx += dx;
    this.dy += dy;
    if (Math.hypot(this.dx, this.dy) >= FLICK_THRESHOLD) {
      this.angle = Math.atan2(this.dy, this.dx);
      this.resetMotion();
    }
  }

  nudge(direction: -1 | 1, shipAngle: number | undefined, step = AIM_STEP): void {
    const angle = this.angle ?? shipAngle;
    if (angle === undefined) return;
    this.angle = wrapDelta(angle + direction * step, 2 * Math.PI);
    this.resetMotion();
  }
}
