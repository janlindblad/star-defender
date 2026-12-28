import { test } from "node:test";
import assert from "node:assert/strict";
import { SnapshotTimeline } from "./timeline";

const TICK = 1000 / 30;

/** Replays `seconds` of snapshots through the timeline, rendering every `frameMs`; returns stats after warm-up. */
function simulate(lateness: (n: number) => number, seconds: number, frameMs = 8) {
  const timeline = new SnapshotTimeline();
  const arrivals = Array.from({ length: Math.floor((seconds * 1000) / TICK) }, (_, n) => ({
    serverTime: 1000 + n * TICK,
    arrival: 5000 + n * TICK + lateness(n),
  })).sort((a, b) => a.arrival - b.arrival);
  let next = 0;
  let newest = -Infinity;
  let starved = 0;
  let frames = 0;
  let delay = 0;
  for (let now = 5000; now < 5000 + seconds * 1000; now += frameMs) {
    while (next < arrivals.length && arrivals[next].arrival <= now) {
      newest = Math.max(newest, timeline.stamp(arrivals[next].serverTime, arrivals[next].arrival));
      next++;
    }
    const t = timeline.renderTime(now);
    if (now > 5000 + 3000) {
      frames++;
      if (t > newest) starved++; // nothing newer to interpolate towards: the picture would freeze
      delay = timeline.delayMs;
    }
  }
  return { starved, frames, delay };
}

test("a calm connection keeps the render delay low", () => {
  const { starved, delay } = simulate((n) => (n % 3) * 0.5, 10);
  assert.equal(starved, 0);
  assert.ok(delay <= 75, `delay ${delay}`);
});

test("periodic ~100 ms delivery stalls and bursts are absorbed without starving the renderer", () => {
  // Every 15th message is held back ~100 ms, with the ones behind it released together.
  const stall = (n: number) => (n % 15 < 3 ? 100 - (n % 15) * TICK : 0);
  const { starved, delay } = simulate(stall, 20);
  assert.equal(starved, 0);
  assert.ok(delay > 100 && delay < 200, `delay ${delay}`);
});

test("a smoothed timeline stays monotonic", () => {
  const timeline = new SnapshotTimeline();
  let prev = -Infinity;
  for (let n = 0; n < 300; n++) {
    const t = timeline.stamp(n * TICK, 1000 + n * TICK + (n % 7 === 0 ? 60 : 0) - (n % 11 === 0 ? 5 : 0));
    assert.ok(t > prev);
    prev = t;
  }
});
