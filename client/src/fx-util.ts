/** Small seeded generator so every client draws the same effect for the same id. */
export function makeRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const easeOut = (p: number) => 1 - (1 - p) * (1 - p);

/** Distance covered after `t` seconds by something launched at `speed` and slowed by exponential drag `k`. */
export const travel = (speed: number, k: number, t: number) => (speed * (1 - Math.exp(-k * t))) / k;
