/** Never render closer than this to the newest data (about two server ticks). */
const MIN_DELAY_MS = 70;
const MAX_DELAY_MS = 300;
/** Extra headroom on top of the measured jitter. */
const HEADROOM_MS = 20;
/** How far back delivery jitter is remembered. */
const WINDOW_MS = 5000;
/** The render delay changes by at most this many ms per ms of real time (up reacts fast, down is gentle). */
const SLEW_UP = 0.5;
const SLEW_DOWN = 0.1;
/** Nominal spacing of server snapshots. */
const SNAPSHOT_INTERVAL_MS = 1000 / 30;

interface Sample {
  arrival: number;
  offset: number;
}

/**
 * Turns server timestamps and jittery arrival times into a smooth timeline.
 *
 * Snapshots are placed at (server time + best-case offset), so bursts and stalls in delivery
 * do not distort motion. The render delay adapts: it covers the worst recent lateness, so the
 * newest snapshot has always arrived by the time it is needed for interpolation.
 */
export class SnapshotTimeline {
  private samples: Sample[] = [];
  private lastStamp = -Infinity;
  private lastRender: number | undefined;
  private delay = MIN_DELAY_MS;
  private jitter = 0;

  get delayMs(): number {
    return this.delay;
  }

  get jitterMs(): number {
    return this.jitter;
  }

  reset(): void {
    this.samples = [];
    this.lastStamp = -Infinity;
    this.lastRender = undefined;
    this.delay = MIN_DELAY_MS;
    this.jitter = 0;
  }

  /** Registers a snapshot and returns its position on the local timeline. */
  stamp(serverTime: number, arrival: number): number {
    this.samples.push({ arrival, offset: arrival - serverTime });
    while (this.samples[0].arrival < arrival - WINDOW_MS) this.samples.shift();
    let base = Infinity;
    for (const s of this.samples) base = Math.min(base, s.offset);
    this.jitter = arrival - serverTime - base;
    for (const s of this.samples) this.jitter = Math.max(this.jitter, s.offset - base);
    this.lastStamp = Math.max(serverTime + base, this.lastStamp + 0.001);
    return this.lastStamp;
  }

  /** The point on the timeline to render for local time `now`. */
  renderTime(now: number): number {
    const target = Math.min(MAX_DELAY_MS, Math.max(MIN_DELAY_MS, SNAPSHOT_INTERVAL_MS + this.jitter + HEADROOM_MS));
    const dt = this.lastRender === undefined ? 0 : Math.max(0, now - this.lastRender);
    this.lastRender = now;
    this.delay += Math.max(-SLEW_DOWN * dt, Math.min(SLEW_UP * dt, target - this.delay));
    return now - this.delay;
  }
}
