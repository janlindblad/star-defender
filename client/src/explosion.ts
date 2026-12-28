import { EXPLOSION_DURATION_MS, TEAM_COLORS, type TeamColor } from "@star-defender/shared";

const DURATION = EXPLOSION_DURATION_MS / 1000;

/** Small seeded generator so every client draws the same explosion for the same id. */
function makeRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeOut = (p: number) => 1 - (1 - p) * (1 - p);
/** Distance covered after `t` seconds by something launched at `speed` and slowed by exponential drag `k`. */
const travel = (speed: number, k: number, t: number) => (speed * (1 - Math.exp(-k * t))) / k;

/**
 * Draws an explosion centered on (x, y), `ageMs` after it started: a flash, a fireball, a shockwave,
 * sparks and hull fragments (tinted in the ship's team color) and lingering smoke.
 *
 * Everything is a function of the age and the seeded random numbers, so there is no per-particle state.
 * Each stage draws its random numbers in a fixed order whether or not it is visible yet.
 */
export function drawExplosion(
  ctx: CanvasRenderingContext2D,
  id: number,
  team: TeamColor,
  ageMs: number,
  x: number,
  y: number,
): void {
  const t = ageMs / 1000;
  if (t < 0 || t >= DURATION) return;
  const rand = makeRandom(Math.imul(id, 2654435761) + 12345);
  const teamColor = TEAM_COLORS[team];

  ctx.save();
  ctx.translate(x, y);
  drawSmoke(ctx, rand, t);
  ctx.globalCompositeOperation = "lighter";
  drawFireball(ctx, rand, t);
  drawShockwave(ctx, t);
  drawSparks(ctx, rand, t, teamColor);
  ctx.globalCompositeOperation = "source-over";
  drawFragments(ctx, rand, t, teamColor);
  ctx.restore();
}

function drawSmoke(ctx: CanvasRenderingContext2D, rand: () => number, t: number): void {
  for (let i = 0; i < 9; i++) {
    const angle = rand() * Math.PI * 2;
    const dist = rand() * 35;
    const speed = 6 + rand() * 16;
    const size = 20 + rand() * 18;
    const delay = 0.15 + rand() * 0.5;
    const local = t - delay;
    if (local <= 0) continue;
    const p = local / (DURATION - delay);
    const d = dist + speed * local;
    const alpha = 0.34 * (1 - p) * Math.min(1, local / 0.35);
    const px = Math.cos(angle) * d;
    const py = Math.sin(angle) * d;
    const r = size * (0.9 + 1.1 * p);
    // Soft edges: a flat disc looks like a bubble.
    const gradient = ctx.createRadialGradient(px, py, 0, px, py, r);
    gradient.addColorStop(0, `rgba(78,70,74,${alpha})`);
    gradient.addColorStop(0.55, `rgba(70,62,66,${alpha * 0.6})`);
    gradient.addColorStop(1, "rgba(60,54,58,0)");
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawFireball(ctx: CanvasRenderingContext2D, rand: () => number, t: number): void {
  for (let i = 0; i < 5; i++) {
    const angle = rand() * Math.PI * 2;
    const dist = rand() * 25;
    const size = 38 + rand() * 22;
    const delay = rand() * 0.15;
    const life = 0.7 + rand() * 0.4;
    const local = t - delay;
    if (local <= 0 || local >= life) continue;
    const p = local / life;
    const alpha = Math.pow(1 - p, 1.3);
    const r = size * (0.35 + 0.65 * easeOut(p));
    const px = Math.cos(angle) * dist;
    const py = Math.sin(angle) * dist;
    const gradient = ctx.createRadialGradient(px, py, 0, px, py, r);
    gradient.addColorStop(0, `rgba(255,250,220,${alpha})`);
    gradient.addColorStop(0.35, `rgba(255,190,80,${alpha * 0.9})`);
    gradient.addColorStop(0.7, `rgba(255,100,30,${alpha * 0.5})`);
    gradient.addColorStop(1, "rgba(160,30,10,0)");
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const flashLife = 0.28;
  if (t < flashLife) {
    const p = t / flashLife;
    const r = 30 + 80 * p;
    const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    gradient.addColorStop(0, `rgba(255,255,255,${1 - p})`);
    gradient.addColorStop(1, "rgba(255,240,200,0)");
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawShockwave(ctx: CanvasRenderingContext2D, t: number): void {
  const life = 1.2;
  if (t >= life) return;
  const p = t / life;
  ctx.strokeStyle = `rgba(255,235,210,${0.65 * (1 - p)})`;
  ctx.lineWidth = 1 + 5 * (1 - p);
  ctx.beginPath();
  ctx.arc(0, 0, 153 * easeOut(p), 0, Math.PI * 2);
  ctx.stroke();
}

function drawSparks(ctx: CanvasRenderingContext2D, rand: () => number, t: number, teamColor: string): void {
  ctx.lineCap = "round";
  for (let i = 0; i < 26; i++) {
    const angle = rand() * Math.PI * 2;
    const speed = 110 + rand() * 260;
    const life = 1 + rand() * 1.3;
    const fromTeam = rand() < 0.55;
    const width = 1 + rand() * 1.6;
    if (t >= life) continue;
    const head = travel(speed, 2.2, t);
    const tail = travel(speed, 2.2, Math.max(0, t - 0.06));
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    ctx.globalAlpha = 1 - (t / life) * (t / life);
    ctx.strokeStyle = fromTeam ? teamColor : "#ffaa3c";
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(cos * tail, sin * tail);
    ctx.lineTo(cos * head, sin * head);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawFragments(ctx: CanvasRenderingContext2D, rand: () => number, t: number, teamColor: string): void {
  for (let i = 0; i < 7; i++) {
    const angle = rand() * Math.PI * 2;
    const speed = 50 + rand() * 110;
    const spin = (rand() - 0.5) * 10;
    const size = 4 + rand() * 5;
    const life = 2 + rand();
    const fromTeam = rand() < 0.6;
    const rotation = rand() * Math.PI * 2;
    if (t >= life) continue;
    const d = travel(speed, 1.4, t);
    ctx.save();
    ctx.translate(Math.cos(angle) * d, Math.sin(angle) * d);
    ctx.rotate(rotation + spin * t);
    ctx.globalAlpha = 1 - clamp01((t / life - 0.7) / 0.3);
    ctx.fillStyle = fromTeam ? teamColor : "#9fb2c4";
    ctx.beginPath();
    ctx.moveTo(size, 0);
    ctx.lineTo(-size * 0.6, size * 0.7);
    ctx.lineTo(-size * 0.5, -size * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
