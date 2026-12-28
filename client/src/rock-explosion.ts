import { EXPLOSION_DURATION_MS, type ExplosionKind } from "@star-defender/shared";
import { clamp01, easeOut, makeRandom, travel } from "./fx-util";

type RockKind = Exclude<ExplosionKind, "ship">;

/** How much of each ingredient a kind of rock effect has. */
interface Recipe {
  flash: number;
  glow: number;
  ring: number;
  sparks: number;
  chips: number;
  dust: number;
}

const RECIPES: Record<RockKind, Recipe> = {
  rockSplit: { flash: 0.5, glow: 0.7, ring: 0, sparks: 4, chips: 8, dust: 5 },
  rockBreak: { flash: 0.8, glow: 1, ring: 1, sparks: 7, chips: 12, dust: 8 },
  ricochet: { flash: 0.5, glow: 0, ring: 0, sparks: 5, chips: 0, dust: 0 },
  bump: { flash: 0, glow: 0, ring: 0, sparks: 0, chips: 4, dust: 4 },
  missile: { flash: 1, glow: 1, ring: 1, sparks: 10, chips: 0, dust: 6 },
};

const CHIP_COLORS = ["#8a8076", "#6b645c", "#9a9187", "#544f55"];

/**
 * Draws a low-key rock effect centered on (x, y), `ageMs` after it started: a dim flash and glow,
 * a faint ring, a few sparks, angular rock chips and lingering dust. A smaller, rockier cousin of the
 * ship explosion with no team color. Scales with `size`; like the ship explosion it is a pure function
 * of age and the seeded random numbers.
 */
export function drawRockBurst(
  ctx: CanvasRenderingContext2D,
  kind: RockKind,
  id: number,
  size: number,
  ageMs: number,
  x: number,
  y: number,
): void {
  const duration = EXPLOSION_DURATION_MS[kind] / 1000;
  const t = ageMs / 1000;
  if (t < 0 || t >= duration) return;
  const recipe = RECIPES[kind];
  const u = Math.min(80, Math.max(20, size)) / 50;
  const rand = makeRandom(Math.imul(id, 2654435761) + 777);

  ctx.save();
  ctx.translate(x, y);
  drawDust(ctx, rand, t, duration, u, recipe.dust);
  ctx.globalCompositeOperation = "lighter";
  drawGlow(ctx, rand, t, duration, u, recipe);
  drawRing(ctx, t, duration, u, recipe.ring);
  drawSparks(ctx, rand, t, duration, u, recipe.sparks);
  ctx.globalCompositeOperation = "source-over";
  drawChips(ctx, rand, t, duration, u, recipe.chips);
  ctx.restore();
}

function drawDust(
  ctx: CanvasRenderingContext2D,
  rand: () => number,
  t: number,
  duration: number,
  u: number,
  count: number,
): void {
  for (let i = 0; i < count; i++) {
    const angle = rand() * Math.PI * 2;
    const dist = rand() * 14 * u;
    const speed = 8 + rand() * 14;
    const puff = (11 + rand() * 9) * u;
    const delay = rand() * 0.12 * duration;
    const local = t - delay;
    if (local <= 0) continue;
    const p = local / (duration - delay);
    const d = dist + speed * local;
    const alpha = 0.3 * (1 - p) * Math.min(1, local / 0.12);
    const px = Math.cos(angle) * d;
    const py = Math.sin(angle) * d;
    const r = puff * (0.8 + p);
    const gradient = ctx.createRadialGradient(px, py, 0, px, py, r);
    gradient.addColorStop(0, `rgba(112,100,90,${alpha})`);
    gradient.addColorStop(0.55, `rgba(104,93,84,${alpha * 0.6})`);
    gradient.addColorStop(1, "rgba(96,86,78,0)");
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawGlow(
  ctx: CanvasRenderingContext2D,
  rand: () => number,
  t: number,
  duration: number,
  u: number,
  { flash, glow }: Recipe,
): void {
  const offsetX = (rand() - 0.5) * 10 * u;
  const offsetY = (rand() - 0.5) * 10 * u;

  const flashLife = Math.min(0.16, duration * 0.25);
  if (flash > 0 && t < flashLife) {
    const p = t / flashLife;
    const r = (20 + 34 * p) * u;
    const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    gradient.addColorStop(0, `rgba(255,246,225,${(1 - p) * flash})`);
    gradient.addColorStop(1, "rgba(255,230,190,0)");
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const glowLife = duration * 0.45;
  if (glow > 0 && t < glowLife) {
    const p = t / glowLife;
    const alpha = Math.pow(1 - p, 1.4) * 0.65 * glow;
    const r = 26 * u * (0.45 + 0.55 * easeOut(p));
    const gradient = ctx.createRadialGradient(offsetX, offsetY, 0, offsetX, offsetY, r);
    gradient.addColorStop(0, `rgba(255,205,120,${alpha})`);
    gradient.addColorStop(0.5, `rgba(255,140,60,${alpha * 0.5})`);
    gradient.addColorStop(1, "rgba(150,50,20,0)");
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(offsetX, offsetY, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawRing(ctx: CanvasRenderingContext2D, t: number, duration: number, u: number, ring: number): void {
  const life = duration * 0.4;
  if (ring <= 0 || t >= life) return;
  const p = t / life;
  ctx.strokeStyle = `rgba(225,205,180,${0.32 * (1 - p)})`;
  ctx.lineWidth = 1 + 2 * (1 - p);
  ctx.beginPath();
  ctx.arc(0, 0, 64 * u * easeOut(p), 0, Math.PI * 2);
  ctx.stroke();
}

function drawSparks(
  ctx: CanvasRenderingContext2D,
  rand: () => number,
  t: number,
  duration: number,
  u: number,
  count: number,
): void {
  ctx.lineCap = "round";
  for (let i = 0; i < count; i++) {
    const angle = rand() * Math.PI * 2;
    const speed = (80 + rand() * 150) * Math.sqrt(u);
    const life = (0.3 + rand() * 0.45) * duration;
    const bright = rand() < 0.5;
    const width = 1 + rand() * 0.8;
    if (t >= life) continue;
    const head = travel(speed, 3.2, t);
    const tail = travel(speed, 3.2, Math.max(0, t - 0.05));
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    ctx.globalAlpha = 1 - (t / life) * (t / life);
    ctx.strokeStyle = bright ? "#fff1d6" : "#ffcf8a";
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(cos * tail, sin * tail);
    ctx.lineTo(cos * head, sin * head);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawChips(
  ctx: CanvasRenderingContext2D,
  rand: () => number,
  t: number,
  duration: number,
  u: number,
  count: number,
): void {
  for (let i = 0; i < count; i++) {
    const angle = rand() * Math.PI * 2;
    const speed = (40 + rand() * 90) * Math.pow(u, 0.7);
    const spin = (rand() - 0.5) * 16;
    const size = (2.2 + rand() * 3.2) * u;
    const life = (0.7 + rand() * 0.3) * duration;
    const color = CHIP_COLORS[Math.floor(rand() * CHIP_COLORS.length)];
    const rotation = rand() * Math.PI * 2;
    const radii = [0, 1, 2, 3].map(() => size * (0.6 + rand() * 0.8));
    if (t >= life) continue;
    const d = travel(speed, 2.2, t);
    ctx.save();
    ctx.translate(Math.cos(angle) * d, Math.sin(angle) * d);
    ctx.rotate(rotation + spin * t);
    ctx.globalAlpha = 1 - clamp01((t / life - 0.65) / 0.35);
    ctx.fillStyle = color;
    ctx.beginPath();
    radii.forEach((r, k) => {
      const a = (k * Math.PI) / 2;
      if (k === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    });
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
