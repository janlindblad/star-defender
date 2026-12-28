import {
  BASE_ARMOR_RADIUS,
  EXPLOSION_DURATION_MS,
  EXPLOSION_REACH,
  LASER_BOUNCE_LOSS,
  MAX_HP,
  SHIP_RADIUS,
  SHOT_RADIUS,
  TEAM_BASE_RADIUS,
  TEAM_BASES,
  TEAM_COLORS,
  VIEW_SIZE,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  explosionCenter,
  wrap,
  wrapDelta,
  type AsteroidState,
  type BaseState,
  type BeamState,
  type EnergyCoreState,
  type ExplosionState,
  type MissileState,
  type ShipState,
  type ShotState,
  type UpgradeDropState,
  type WormholeState,
} from "@star-defender/shared";

import { drawExplosion } from "./explosion";
import { drawCore, interpolateCore, respawnMessage } from "./core";
import { interpolateAsteroid, interpolateMissile, interpolatePosition, interpolateShip } from "./interpolation";
import { stationLightsOn, unlitStationSvg } from "./station";
import stationUrl from "../../assets/station.svg";
import stationSvg from "../../assets/station.svg?raw";
import {
  SHIP_SPRITE_HEIGHT,
  SHIP_SPRITE_WIDTH,
  HULL_LENGTH_IN_RADII,
  shipSprite,
  turretSprite,
} from "./ship-sprite";
import { SHIP_TURRETS, SHIP_VIEWBOX, type ShipTurretId } from "./ship-svg";
import { SnapshotTimeline } from "./timeline";

const MAX_SNAPSHOTS = 40;
const GRID_STEP = 256;
/** Engine flame length in world units at the lowest audible throttle and at full throttle. */
const MIN_FLAME_LENGTH = 20;
const MAX_FLAME_LENGTH = 140;
/** The plasma trail is drawn relative to the engine nozzles, which sit at the rear of the hull (half its length). */
const ENGINE_OFFSET = (SHIP_RADIUS * HULL_LENGTH_IN_RADII) / 2 - 8;
const STAR_CELL = 128;
const STATION_SIZE = TEAM_BASE_RADIUS * 1.8;
const BASE_CANNON_MOUNT = BASE_ARMOR_RADIUS - 10;
const SHIP_ART_UNIT = SHIP_SPRITE_WIDTH / SHIP_VIEWBOX.width;
const CANNON_LIGHTS = [
  { id: "autocannon-front-top", x: 36, y: -9 },
  { id: "autocannon-front-bottom", x: 36, y: 9 },
] as const;
const stationImage = new Image();
stationImage.src = stationUrl;
const unlitStationImage = new Image();
unlitStationImage.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(unlitStationSvg(stationSvg))}`;

interface Snapshot {
  time: number;
  bases: BaseState[];
  cores: Map<EnergyCoreState["team"], EnergyCoreState>;
  ships: Map<string, ShipState>;
  asteroids: Map<string, AsteroidState>;
  upgradeDrops: Map<string, UpgradeDropState>;
  wormholes: Map<string, WormholeState>;
  shots: Map<string, ShotState>;
  missiles: Map<string, MissileState>;
  beams: BeamState[];
}

function hash(x: number, y: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function hpColor(hp: number, maxHp: number): string {
  const fraction = hp / maxHp;
  if (fraction >= 0.25) return "#4f8";
  if (fraction > 0.1) return "#fd3";
  return "#f44";
}

function asteroidSeed(id: string): number {
  return [...id].reduce((seed, char) => Math.imul(seed ^ char.charCodeAt(0), 16777619), 2166136261) >>> 0;
}

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private snapshots: Snapshot[] = [];
  private turretAngles = new Map<string, Partial<Record<ShipTurretId, number>>>();
  /** Explosions seen so far, with their start on the smoothed timeline (ms). */
  private explosions = new Map<number, ExplosionState & { start: number }>();
  private lastHit = -Infinity;
  /** Remote state is rendered slightly in the past, by an automatically adapting delay. */
  private timeline = new SnapshotTimeline();
  /** Show timing diagnostics in the HUD (`?debug` in the URL). */
  private debug = new URLSearchParams(location.search).has("debug");
  playerCount = 0;
  /** Rendered frames per second, averaged over about half a second. */
  private fps = 0;
  private fpsFrames = 0;
  private fpsSince = 0;
  /** Seconds until respawn while the player's own ship is destroyed. */
  respawnIn: number | undefined;
  basePowered: boolean | undefined;
  coreAction: "tow" | "deposit" | undefined;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext("2d")!;
  }

  pushSnapshot(
    ships: ShipState[],
    asteroids: AsteroidState[],
    upgradeDrops: UpgradeDropState[],
    shots: ShotState[],
    explosions: ExplosionState[],
    serverTime: number,
    arrival = performance.now(),
    missiles: MissileState[] = [],
    beams: BeamState[] = [],
    bases: BaseState[] = [],
    cores: EnergyCoreState[] = [],
    wormholes: WormholeState[] = [],
  ): void {
    const time = this.timeline.stamp(serverTime, arrival);
    this.snapshots.push({
      time,
      bases,
      cores: new Map(cores.map((core) => [core.team, core])),
      ships: new Map(ships.map((s) => [s.id, s])),
      asteroids: new Map(asteroids.map((asteroid) => [asteroid.id, asteroid])),
      upgradeDrops: new Map(upgradeDrops.map((drop) => [drop.id, drop])),
      wormholes: new Map(wormholes.map((wormhole) => [wormhole.id, wormhole])),
      shots: new Map(shots.map((shot) => [shot.id, shot])),
      missiles: new Map(missiles.map((missile) => [missile.id, missile])),
      beams,
    });
    if (this.snapshots.length > MAX_SNAPSHOTS) this.snapshots.shift();
    // An effect is reported on every update while it lasts; remember when it started, on the smoothed timeline.
    // (Defaults cover a server that predates effect kinds: it only sent ship explosions.)
    for (const e of explosions) {
      if (!this.explosions.has(e.id)) {
        this.explosions.set(e.id, {
          ...e,
          kind: e.kind ?? "ship",
          size: e.size ?? SHIP_RADIUS,
          team: e.team ?? null,
          start: time - e.age,
        });
      }
    }
  }

  reset(): void {
    this.snapshots = [];
    this.turretAngles.clear();
    this.explosions.clear();
    this.lastHit = -Infinity;
    this.timeline.reset();
    this.basePowered = undefined;
    this.coreAction = undefined;
    this.respawnIn = undefined;
  }

  flashHit(now: number): void {
    this.lastHit = now;
  }

  /** Set a turret's rotation relative to its ship's heading, in radians; positive angles turn clockwise on screen. */
  setTurretAngle(shipId: string, turretId: ShipTurretId, angle: number): void {
    if (!Number.isFinite(angle)) throw new RangeError("turret angle must be finite");
    const angles = this.turretAngles.get(shipId) ?? {};
    angles[turretId] = angle;
    this.turretAngles.set(shipId, angles);
  }

  private sample(now: number): {
    bases: BaseState[];
    cores: EnergyCoreState[];
    ships: ShipState[];
    asteroids: AsteroidState[];
    upgradeDrops: UpgradeDropState[];
    wormholes: WormholeState[];
    shots: ShotState[];
    missiles: MissileState[];
    beams: BeamState[];
    time: number;
  } {
    const snaps = this.snapshots;
    if (snaps.length === 0) {
      return {
        bases: [],
        cores: [],
        ships: [],
        asteroids: [],
        upgradeDrops: [],
        wormholes: [],
        shots: [],
        missiles: [],
        beams: [],
        time: 0,
      };
    }
    const t = this.timeline.renderTime(now);
    let i = snaps.length - 1;
    while (i > 0 && snaps[i].time > t) i--;
    const a = snaps[i];
    const b = snaps[i + 1];
    if (!b || t <= a.time) {
      return {
        bases: a.bases,
        cores: [...a.cores.values()],
        ships: [...a.ships.values()],
        asteroids: [...a.asteroids.values()],
        upgradeDrops: [...a.upgradeDrops.values()],
        wormholes: [...a.wormholes.values()],
        shots: [...a.shots.values()],
        missiles: [...a.missiles.values()],
        beams: a.beams,
        time: t,
      };
    }
    const alpha = Math.min(1, (t - a.time) / (b.time - a.time));
    return {
      time: t,
      bases: alpha < 0.5 ? a.bases : b.bases,
      cores: [...b.cores.values()].map((core) => interpolateCore(a.cores.get(core.team), core, alpha)),
      ships: [...b.ships.values()].map((s) => {
        const prev = a.ships.get(s.id);
        // Don't interpolate across a death/respawn teleport.
        return prev && prev.hp > 0 && s.hp > 0 && !s.teleported ? interpolateShip(prev, s, alpha) : s;
      }),
      asteroids: [...b.asteroids.values()].map((asteroid) => {
        const prev = a.asteroids.get(asteroid.id);
        return prev && !asteroid.teleported ? interpolateAsteroid(prev, asteroid, alpha) : asteroid;
      }),
      upgradeDrops: [...b.upgradeDrops.values()],
      wormholes: [...b.wormholes.values()],
      shots: [...b.shots.values()].map((shot) => {
        const prev = a.shots.get(shot.id);
        return prev && !shot.teleported ? { ...shot, pos: interpolatePosition(prev.pos, shot.pos, alpha) } : shot;
      }),
      missiles: [...b.missiles.values()].map((missile) => {
        const prev = a.missiles.get(missile.id);
        return prev && !missile.teleported ? interpolateMissile(prev, missile, alpha) : missile;
      }),
      beams: alpha < 0.5 ? a.beams : b.beams,
    };
  }

  private countFrame(now: number): void {
    if (this.fpsSince === 0) this.fpsSince = now;
    this.fpsFrames++;
    const elapsed = now - this.fpsSince;
    if (elapsed >= 500) {
      this.fps = (this.fpsFrames * 1000) / elapsed;
      this.fpsFrames = 0;
      this.fpsSince = now;
    }
  }

  draw(myId: string, now = performance.now(), localAim?: number): void {
    this.countFrame(now);
    const { ctx, canvas } = this;
    const dpr = window.devicePixelRatio || 1;
    const cssW = canvas.clientWidth;
    const cssH = canvas.clientHeight;
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const { bases, cores, ships, asteroids, upgradeDrops, wormholes, shots, missiles, beams, time } = this.sample(now);
    const me = ships.find((s) => s.id === myId);
    if (!me) return;
    // Fit the square logical viewport into the window, centered on the player's ship.
    const scale = (Math.min(cssW, cssH) / VIEW_SIZE) * dpr;
    ctx.setTransform(scale, 0, 0, scale, canvas.width / 2, canvas.height / 2);
    ctx.beginPath();
    ctx.rect(-VIEW_SIZE / 2, -VIEW_SIZE / 2, VIEW_SIZE, VIEW_SIZE);
    ctx.clip();
    ctx.fillStyle = "#030610";
    ctx.fillRect(-VIEW_SIZE / 2, -VIEW_SIZE / 2, VIEW_SIZE, VIEW_SIZE);

    const cam = me.pos;
    this.drawBackground(cam.x, cam.y);
    this.drawTeamBases(cam.x, cam.y, bases);
    for (const wormhole of wormholes) this.drawWormhole(wormhole, cam.x, cam.y);
    if (this.debug) {
      const iao = asteroids.find((asteroid) => asteroid.indomitable);
      if (iao) this.drawDebugLineToIao(iao, cam.x, cam.y);
    }
    for (const asteroid of asteroids) this.drawAsteroid(asteroid, cam.x, cam.y);
    for (const drop of upgradeDrops) this.drawUpgradeDrop(drop, cam.x, cam.y);
    for (const core of cores) drawCore(ctx, core, ships, cam.x, cam.y, time);
    for (const s of ships) this.drawShip(s, cam.x, cam.y, s === me ? localAim : undefined);
    this.drawLights(me, bases, ships, localAim);
    ctx.fillStyle = "#fff";
    for (const { pos } of shots) {
      ctx.beginPath();
      ctx.arc(wrapDelta(pos.x - cam.x, WORLD_WIDTH), wrapDelta(pos.y - cam.y, WORLD_HEIGHT), SHOT_RADIUS, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const missile of missiles) this.drawMissile(missile, cam.x, cam.y);
    for (const beam of beams) this.drawBeam(beam, cam.x, cam.y, now);
    this.drawExplosions(time, cam.x, cam.y);
    this.drawHitFlash(now);
    this.drawHomeHint(me, bases, now);
    this.drawHud(me);
  }

  private drawMissile(missile: MissileState, camX: number, camY: number): void {
    const { ctx } = this;
    ctx.save();
    ctx.translate(wrapDelta(missile.pos.x - camX, WORLD_WIDTH), wrapDelta(missile.pos.y - camY, WORLD_HEIGHT));
    ctx.rotate(missile.angle);
    ctx.globalCompositeOperation = "lighter";
    const flame = ctx.createLinearGradient(-30, 0, -8, 0);
    flame.addColorStop(0, "rgba(255,120,30,0)");
    flame.addColorStop(1, "rgba(255,220,120,0.9)");
    ctx.fillStyle = flame;
    ctx.beginPath();
    ctx.moveTo(-8, -3);
    ctx.lineTo(-30, 0);
    ctx.lineTo(-8, 3);
    ctx.closePath();
    ctx.fill();
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "#dde3ea";
    ctx.beginPath();
    ctx.moveTo(10, 0);
    ctx.lineTo(4, -3);
    ctx.lineTo(-8, -3);
    ctx.lineTo(-8, 3);
    ctx.lineTo(4, 3);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#e33";
    ctx.fillRect(-9, -5, 4, 10);
    ctx.restore();
  }

  private drawBeam(beam: BeamState, camX: number, camY: number, now: number): void {
    const { ctx } = this;
    const flicker = 0.85 + 0.15 * Math.sin(now / 23);
    const focus = beam.focus ?? 0;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    let potency = 1;
    for (let i = 1; i < beam.points.length; i++) {
      const a = beam.points[i - 1];
      const b = beam.points[i];
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2;
      const offsetX = wrapDelta(midX - camX, WORLD_WIDTH) - midX;
      const offsetY = wrapDelta(midY - camY, WORLD_HEIGHT) - midY;
      const hue = (now / 5 + i * 35) % 360;
      const glow = `hsl(${hue}, 100%, 60%)`;
      const gradient = ctx.createLinearGradient(a.x + offsetX, a.y + offsetY, b.x + offsetX, b.y + offsetY);
      gradient.addColorStop(0, glow);
      gradient.addColorStop(0.5, `hsl(${(hue + 75) % 360}, 100%, 65%)`);
      gradient.addColorStop(1, `hsl(${(hue + 150) % 360}, 100%, 60%)`);
      ctx.beginPath();
      ctx.moveTo(a.x + offsetX, a.y + offsetY);
      ctx.lineTo(b.x + offsetX, b.y + offsetY);
      for (const [width, alpha, color] of [
        [27, 0.09, gradient], [17, 0.16, gradient], [9, 0.38, gradient],
        [4, 0.55, TEAM_COLORS[beam.team]], [2, 0.95, "#fff"],
      ] as const) {
        ctx.globalAlpha = Math.min(1, alpha * (1 + 0.35 * focus)) * potency * flicker;
        ctx.strokeStyle = color;
        ctx.lineWidth = width * potency * (1 + 0.45 * focus);
        ctx.stroke();
      }
      potency *= 1 - LASER_BOUNCE_LOSS;
    }
    ctx.restore();
  }

  private drawHitFlash(now: number): void {
    const strength = 1 - (now - this.lastHit) / 320;
    if (strength <= 0) return;
    const { ctx } = this;
    const half = VIEW_SIZE / 2;
    const vignette = ctx.createRadialGradient(0, 0, half * 0.55, 0, 0, half * 1.13);
    vignette.addColorStop(0, "rgba(255, 30, 50, 0)");
    vignette.addColorStop(1, `rgba(255, 30, 50, ${0.72 * strength})`);
    ctx.fillStyle = vignette;
    ctx.fillRect(-half, -half, VIEW_SIZE, VIEW_SIZE);
  }

  private drawHomeHint(me: ShipState, bases: BaseState[], now: number): void {
    const home = TEAM_BASES.find((base) => base.team === me.team);
    if (!home) return;
    const dx = wrapDelta(home.x - me.pos.x, WORLD_WIDTH);
    const dy = wrapDelta(home.y - me.pos.y, WORLD_HEIGHT);
    const extent = Math.max(Math.abs(dx), Math.abs(dy));
    const half = VIEW_SIZE / 2;
    if (extent <= half) return;

    const { ctx } = this;
    const edge = half - 30;
    const x = dx * edge / extent;
    const y = dy * edge / extent;
    const underAttack = bases.some((base) => base.team === me.team && base.underAttack);
    const color = underAttack ? "#ff795d" : TEAM_COLORS[me.team];
    ctx.save();
    ctx.translate(x, y);
    if (underAttack) {
      const pulse = (1 + Math.sin(now / 125)) / 2;
      ctx.globalAlpha = 0.85 - pulse * 0.55;
      ctx.lineWidth = 4;
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.arc(0, 0, 23 + 5 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = "#0b1220";
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.rotate(Math.atan2(dy, dx));
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(13, 0);
    ctx.lineTo(-9, -9);
    ctx.lineTo(-5, 0);
    ctx.lineTo(-9, 9);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.font = "bold 19px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const label = underAttack ? "BASE UNDER ATTACK" : "HOME BASE";
    const width = ctx.measureText(label).width + 18;
    const labelX = Math.max(-half + width / 2 + 8, Math.min(half - width / 2 - 8, x));
    const labelY = y + (y > 0 ? -36 : 36);
    ctx.fillStyle = "#0b1220";
    ctx.fillRect(labelX - width / 2, labelY - 14, width, 28);
    ctx.fillStyle = underAttack ? color : "#fff";
    ctx.fillText(label, labelX, labelY);
    ctx.restore();
  }

  private drawExplosions(time: number, camX: number, camY: number): void {
    for (const [id, e] of this.explosions) {
      const age = time - e.start;
      if (age >= EXPLOSION_DURATION_MS[e.kind]) {
        this.explosions.delete(id);
        continue;
      }
      if (age < 0) continue; // not reached yet on the delayed timeline
      const center = explosionCenter(e.pos, e.vx, e.vy, age);
      const x = wrapDelta(center.x - camX, WORLD_WIDTH);
      const y = wrapDelta(center.y - camY, WORLD_HEIGHT);
      const reach = VIEW_SIZE / 2 + EXPLOSION_REACH;
      if (Math.abs(x) > reach || Math.abs(y) > reach) continue;
      drawExplosion(this.ctx, e, age, x, y);
    }
  }

  private drawDebugLineToIao(iao: AsteroidState, camX: number, camY: number): void {
    const { ctx } = this;
    const x = wrapDelta(iao.pos.x - camX, WORLD_WIDTH);
    const y = wrapDelta(iao.pos.y - camY, WORLD_HEIGHT);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(x, y);
    ctx.strokeStyle = "rgba(255, 209, 102, 0.8)";
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.stroke();
    ctx.restore();
  }

  private drawTeamBases(camX: number, camY: number, bases: BaseState[]): void {
    const { ctx } = this;
    for (const base of TEAM_BASES) {
      const x = wrapDelta(base.x - camX, WORLD_WIDTH);
      const y = wrapDelta(base.y - camY, WORLD_HEIGHT);
      const color = TEAM_COLORS[base.team];
      const state = bases.find((entry) => entry.team === base.team);
      const image = stationLightsOn(state?.powered) ? stationImage : unlitStationImage;
      if (image.complete && image.naturalWidth > 0) {
        ctx.drawImage(image, x - STATION_SIZE / 2, y - STATION_SIZE / 2, STATION_SIZE, STATION_SIZE);
      }
      if (state && state.shield > 0) {
        ctx.beginPath();
        ctx.arc(x, y, TEAM_BASE_RADIUS, 0, Math.PI * 2);
        ctx.fillStyle = `${color}12`;
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.lineWidth = 5;
        ctx.stroke();
      }

      if (state) {
        const sprite = turretSprite("autocannon-front-top");
        if (sprite) {
          const pivot = SHIP_TURRETS["autocannon-front-top"];
          const pivotX = (pivot.x - (SHIP_VIEWBOX.x + SHIP_VIEWBOX.width / 2)) * SHIP_ART_UNIT;
          const pivotY = (pivot.y - (SHIP_VIEWBOX.y + SHIP_VIEWBOX.height / 2)) * SHIP_ART_UNIT;
          for (let i = 0; i < 4; i++) {
            const mountAngle = (i * Math.PI) / 2;
            ctx.save();
            ctx.translate(x + Math.cos(mountAngle) * BASE_CANNON_MOUNT, y + Math.sin(mountAngle) * BASE_CANNON_MOUNT);
            ctx.rotate(state.cannonAngles[i] ?? mountAngle);
            ctx.scale(5, 5);
            ctx.drawImage(
              sprite,
              -SHIP_SPRITE_WIDTH / 2 - pivotX,
              -SHIP_SPRITE_HEIGHT / 2 - pivotY,
              SHIP_SPRITE_WIDTH,
              SHIP_SPRITE_HEIGHT,
            );
            ctx.restore();
          }
        }
      }

      ctx.fillStyle = color;
      ctx.font = "bold 16px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(`${base.team.toUpperCase()} TEAM BASE`, x, y - TEAM_BASE_RADIUS + 30);
      if (state) {
        const barWidth = 140;
        const barX = x - barWidth / 2;
        const barY = y - TEAM_BASE_RADIUS + 39;
        const bars = [
          { label: "Shield", value: state.shield, max: state.maxShield, color: "#5bdcff" },
          { label: "Armor", value: state.armor, max: state.maxArmor, color: "#ffbc5b" },
        ];
        ctx.font = "11px system-ui, sans-serif";
        bars.forEach((bar, i) => {
          const top = barY + i * 19;
          ctx.fillStyle = "rgba(0,0,0,0.75)";
          ctx.fillRect(barX - 1, top - 1, barWidth + 2, 15);
          ctx.fillStyle = bar.color;
          ctx.fillRect(barX, top, barWidth * (bar.max > 0 ? Math.max(0, Math.min(1, bar.value / bar.max)) : 0), 13);
          ctx.fillStyle = "#fff";
          ctx.fillText(`${bar.label} ${Math.ceil(bar.value)} / ${bar.max}`, x, top + 11);
        });
      } else {
        ctx.font = "11px system-ui, sans-serif";
        ctx.fillStyle = "#fff";
        ctx.fillText("Defense status unavailable", x, y - TEAM_BASE_RADIUS + 50);
      }
    }
  }

  private drawLights(me: ShipState, bases: BaseState[], ships: ShipState[], localAim?: number): void {
    const { ctx } = this;
    const half = VIEW_SIZE / 2;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const base of TEAM_BASES) {
      const x = wrapDelta(base.x - me.pos.x, WORLD_WIDTH);
      const y = wrapDelta(base.y - me.pos.y, WORLD_HEIGHT);
      if (Math.max(Math.abs(x), Math.abs(y)) > half + STATION_SIZE / 2 + 250) continue;
      const state = bases.find((entry) => entry.team === base.team);
      if (!stationLightsOn(state?.powered)) continue;
      const color = TEAM_COLORS[base.team];
      ctx.save();
      ctx.translate(x, y);
      for (let i = 0; i < 8; i++) {
        const angle = i * Math.PI / 4;
        const radius = STATION_SIZE * (i % 2 === 0 ? 0.395 : 0.425);
        this.drawLamp(Math.cos(angle) * radius, Math.sin(angle) * radius, 3.5, 23, color);
      }
      this.drawFlashlight(STATION_SIZE * 0.46, 0, 245, 44, 3.5);
      for (let i = 0; i < 4; i++) {
        const mountAngle = i * Math.PI / 2;
        ctx.save();
        ctx.translate(Math.cos(mountAngle) * BASE_CANNON_MOUNT, Math.sin(mountAngle) * BASE_CANNON_MOUNT);
        ctx.rotate(state?.cannonAngles[i] ?? mountAngle);
        this.drawFlashlight(CANNON_LIGHTS[0].x * SHIP_ART_UNIT * 5, CANNON_LIGHTS[0].y * SHIP_ART_UNIT * 5, 190, 34, 3);
        ctx.restore();
      }
      ctx.restore();
    }

    for (const ship of ships) {
      if (ship.hp <= 0) continue;
      const x = wrapDelta(ship.pos.x - me.pos.x, WORLD_WIDTH);
      const y = wrapDelta(ship.pos.y - me.pos.y, WORLD_HEIGHT);
      if (Math.max(Math.abs(x), Math.abs(y)) > half + 200) continue;
      const aim = ship === me ? localAim ?? ship.aimOffset : ship.aimOffset;
      const angles = this.turretAngles.get(ship.id);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(ship.angle);
      this.drawLamp(-19, -23, 1.9, 11, "#ff7474");
      this.drawLamp(-19, 23, 1.9, 11, "#74ffb1");
      this.drawLamp(-29, 0, 1.6, 8, TEAM_COLORS[ship.team]);
      this.drawFlashlight(34, 0, 160, 34, 2.4);
      for (const light of CANNON_LIGHTS) {
        const pivot = SHIP_TURRETS[light.id];
        ctx.save();
        ctx.translate(
          (pivot.x - (SHIP_VIEWBOX.x + SHIP_VIEWBOX.width / 2)) * SHIP_ART_UNIT,
          (pivot.y - (SHIP_VIEWBOX.y + SHIP_VIEWBOX.height / 2)) * SHIP_ART_UNIT,
        );
        ctx.rotate(angles?.[light.id] ?? aim);
        this.drawFlashlight(light.x * SHIP_ART_UNIT, light.y * SHIP_ART_UNIT, 126, 21, 1.5);
        ctx.restore();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  private drawFlashlight(x: number, y: number, reach: number, width: number, size: number): void {
    const { ctx } = this;
    ctx.save();
    ctx.translate(x, y);
    const falloff = ctx.createLinearGradient(0, 0, reach, 0);
    falloff.addColorStop(0, "rgba(193, 223, 255, 0.28)");
    falloff.addColorStop(0.42, "rgba(161, 205, 255, 0.095)");
    falloff.addColorStop(1, "rgba(161, 205, 255, 0)");
    ctx.fillStyle = falloff;
    for (const spread of [width, width * 0.58]) {
      ctx.beginPath();
      ctx.moveTo(0, -size);
      ctx.lineTo(reach, -spread);
      ctx.lineTo(reach, spread);
      ctx.lineTo(0, size);
      ctx.closePath();
      ctx.fill();
    }
    this.drawLamp(0, 0, size, size * 4.5, "#b7dfff");
    ctx.restore();
  }

  private drawLamp(x: number, y: number, size: number, halo: number, color: string): void {
    const { ctx } = this;
    const glow = ctx.createRadialGradient(x, y, 0, x, y, halo);
    glow.addColorStop(0, `${color}a0`);
    glow.addColorStop(0.36, `${color}34`);
    glow.addColorStop(1, `${color}00`);
    ctx.fillStyle = glow;
    ctx.fillRect(x - halo, y - halo, 2 * halo, 2 * halo);
    ctx.fillStyle = "#e7f3ff";
    ctx.beginPath();
    ctx.arc(x, y, size, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawBackground(camX: number, camY: number): void {
    const { ctx } = this;
    const left = camX - VIEW_SIZE / 2;
    const top = camY - VIEW_SIZE / 2;

    // Stars are hashed by wrapped cell index so they tile seamlessly across the world edge.
    const cols = WORLD_WIDTH / STAR_CELL;
    const rows = WORLD_HEIGHT / STAR_CELL;
    for (let cx = Math.floor(left / STAR_CELL); cx * STAR_CELL < left + VIEW_SIZE; cx++) {
      for (let cy = Math.floor(top / STAR_CELL); cy * STAR_CELL < top + VIEW_SIZE; cy++) {
        const hx = wrap(cx, cols);
        const hy = wrap(cy, rows);
        for (let k = 0; k < 2; k++) {
          const px = cx * STAR_CELL + hash(hx + k * 977, hy) * STAR_CELL - camX;
          const py = cy * STAR_CELL + hash(hy + k * 977, hx + 31) * STAR_CELL - camY;
          const b = hash(hx * 3 + k, hy * 7 + 5);
          ctx.fillStyle = `rgba(218,230,255,${0.17 + b * 0.47})`;
          const size = b > 0.85 ? 2 : 1;
          ctx.fillRect(px, py, size, size);
        }
      }
    }

    // Grid; the world seam (where coordinates wrap) is highlighted.
    ctx.lineWidth = 1;
    for (let gx = Math.floor(left / GRID_STEP) * GRID_STEP; gx < left + VIEW_SIZE; gx += GRID_STEP) {
      ctx.strokeStyle = wrap(gx, WORLD_WIDTH) === 0 ? "rgba(255,80,80,0.45)" : "rgba(80,120,200,0.10)";
      ctx.beginPath();
      ctx.moveTo(gx - camX, -VIEW_SIZE / 2);
      ctx.lineTo(gx - camX, VIEW_SIZE / 2);
      ctx.stroke();
    }
    for (let gy = Math.floor(top / GRID_STEP) * GRID_STEP; gy < top + VIEW_SIZE; gy += GRID_STEP) {
      ctx.strokeStyle = wrap(gy, WORLD_HEIGHT) === 0 ? "rgba(255,80,80,0.45)" : "rgba(80,120,200,0.10)";
      ctx.beginPath();
      ctx.moveTo(-VIEW_SIZE / 2, gy - camY);
      ctx.lineTo(VIEW_SIZE / 2, gy - camY);
      ctx.stroke();
    }
  }

  private drawShip(s: ShipState, camX: number, camY: number, localAim?: number): void {
    if (s.hp <= 0) return; // destroyed; only the owner still receives it, for the camera position
    const { ctx } = this;
    // Position relative to the camera along the shortest wrapped path.
    const x = wrapDelta(s.pos.x - camX, WORLD_WIDTH);
    const y = wrapDelta(s.pos.y - camY, WORLD_HEIGHT);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(s.angle);
    // Flame length follows the engine's throttle (sent by the server), so it grows the longer thrust is held.
    const throttle = s.throttle ?? 0;
    if (s.boosting || throttle > 0.02) {
      ctx.save();
      ctx.translate(-ENGINE_OFFSET, 0);
      this.drawPlasmaTrail(s.boosting ? MAX_FLAME_LENGTH * 1.8 :
        MIN_FLAME_LENGTH + (MAX_FLAME_LENGTH - MIN_FLAME_LENGTH) * throttle);
      ctx.restore();
    }
    const sprite = shipSprite(s.team);
    if (sprite) {
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(sprite, -SHIP_SPRITE_WIDTH / 2, -SHIP_SPRITE_HEIGHT / 2, SHIP_SPRITE_WIDTH, SHIP_SPRITE_HEIGHT);
    } else {
      // Sprite still loading: plain team-colored triangle of the same size.
      const k = SHIP_RADIUS / 16;
      ctx.beginPath();
      ctx.moveTo(16 * k, 0);
      ctx.lineTo(-12 * k, 11 * k);
      ctx.lineTo(-6 * k, 0);
      ctx.lineTo(-12 * k, -11 * k);
      ctx.closePath();
      ctx.fillStyle = TEAM_COLORS[s.team];
      ctx.fill();
    }
    const aimOffset = localAim ?? s.aimOffset;
    this.drawTurrets(s.id, aimOffset);
    if (localAim !== undefined) {
      ctx.rotate(aimOffset);
      ctx.fillStyle = "#fff";
      ctx.fillRect(SHIP_RADIUS + 12, -1, 8, 2);
    }
    ctx.restore();

    // Name in the team's color, with a thin dark outline to stay readable over asteroids and bases.
    ctx.font = "13px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.lineJoin = "round";
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(0,0,0,0.75)";
    ctx.strokeText(s.name, x, y - SHIP_RADIUS - 20);
    ctx.fillStyle = TEAM_COLORS[s.team];
    ctx.fillText(s.name, x, y - SHIP_RADIUS - 20);

    // Hit point bar under the name.
    const barW = 56;
    const barH = 4;
    const barX = x - barW / 2;
    const barY = y - SHIP_RADIUS - 15;
    ctx.fillStyle = "rgba(0,0,0,0.6)";
    ctx.fillRect(barX - 1, barY - 1, barW + 2, barH + 2);
    ctx.fillStyle = hpColor(s.hp, s.maxHp);
    ctx.fillRect(barX, barY, (barW * s.hp) / s.maxHp, barH);
  }

  private drawTurrets(shipId: string, aimOffset: number): void {
    const { ctx } = this;
    const angles = this.turretAngles.get(shipId);
    const unit = SHIP_SPRITE_WIDTH / SHIP_VIEWBOX.width;
    for (const id of Object.keys(SHIP_TURRETS) as ShipTurretId[]) {
      const sprite = turretSprite(id);
      if (!sprite) continue;

      const pivot = SHIP_TURRETS[id];
      const pivotX = (pivot.x - (SHIP_VIEWBOX.x + SHIP_VIEWBOX.width / 2)) * unit;
      const pivotY = (pivot.y - (SHIP_VIEWBOX.y + SHIP_VIEWBOX.height / 2)) * unit;
      ctx.save();
      ctx.translate(pivotX, pivotY);
      ctx.rotate(angles?.[id] ?? aimOffset);
      ctx.drawImage(
        sprite,
        -SHIP_SPRITE_WIDTH / 2 - pivotX,
        -SHIP_SPRITE_HEIGHT / 2 - pivotY,
        SHIP_SPRITE_WIDTH,
        SHIP_SPRITE_HEIGHT,
      );
      ctx.restore();
    }
  }

  private drawAsteroid(asteroid: AsteroidState, camX: number, camY: number): void {
    const { ctx } = this;
    const x = wrapDelta(asteroid.pos.x - camX, WORLD_WIDTH);
    const y = wrapDelta(asteroid.pos.y - camY, WORLD_HEIGHT);
    if (asteroid.indomitable) {
      this.drawIaoCrab(asteroid, x, y);
      ctx.fillStyle = "#ffd166";
      ctx.font = "bold 12px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("IAO", x, y - asteroid.radius - 8);
      return;
    }

    const seed = asteroidSeed(asteroid.id);
    const points = 11;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(asteroid.angle);
    ctx.beginPath();
    for (let i = 0; i < points; i++) {
      const angle = (i / points) * Math.PI * 2;
      const variation = 0.78 + hash(seed + i * 31, seed - i * 17) * 0.22;
      const px = Math.cos(angle) * (asteroid.radius - 1) * variation;
      const py = Math.sin(angle) * (asteroid.radius - 1) * variation;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = "#35404d";
    ctx.strokeStyle = "#9ba9b8";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private drawUpgradeDrop(drop: UpgradeDropState, camX: number, camY: number): void {
    const { ctx } = this;
    const x = wrapDelta(drop.pos.x - camX, WORLD_WIDTH);
    const y = wrapDelta(drop.pos.y - camY, WORLD_HEIGHT);
    const allAttributes = drop.kind === "allAttributes";
    const highestAttribute = drop.kind === "highestAttribute";
    const armor = drop.kind === "armor";
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(drop.angle);
    ctx.shadowColor = allAttributes
      ? "rgba(198, 129, 255, 0.85)"
      : highestAttribute
        ? "rgba(255, 211, 91, 0.85)"
        : armor
          ? "rgba(255, 188, 91, 0.85)"
          : "rgba(91, 255, 190, 0.8)";
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.moveTo(0, -drop.radius);
    ctx.lineTo(drop.radius, 0);
    ctx.lineTo(0, drop.radius);
    ctx.lineTo(-drop.radius, 0);
    ctx.closePath();
    ctx.fillStyle = allAttributes ? "#46265f" : highestAttribute ? "#594719" : armor ? "#5c3517" : "#174f49";
    ctx.strokeStyle = allAttributes ? "#d19aff" : highestAttribute ? "#ffd35b" : armor ? "#ffbc5b" : "#5bffbe";
    ctx.lineWidth = 3;
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = allAttributes ? "#f5e5ff" : highestAttribute ? "#fff0bb" : armor ? "#fff0d6" : "#d9fff0";
    ctx.lineWidth = 3;
    ctx.beginPath();
    if (armor) {
      ctx.moveTo(-drop.radius * 0.32, -drop.radius * 0.32);
      ctx.lineTo(drop.radius * 0.32, -drop.radius * 0.32);
      ctx.lineTo(drop.radius * 0.27, drop.radius * 0.12);
      ctx.lineTo(0, drop.radius * 0.36);
      ctx.lineTo(-drop.radius * 0.27, drop.radius * 0.12);
      ctx.closePath();
    } else {
      ctx.moveTo(-drop.radius * 0.45, 0);
      ctx.lineTo(drop.radius * 0.45, 0);
      ctx.moveTo(0, -drop.radius * 0.45);
      ctx.lineTo(0, drop.radius * 0.45);
    }
    ctx.stroke();
    if (allAttributes || highestAttribute || armor) {
      ctx.fillStyle = "#fff";
      ctx.font = armor ? "bold 7px system-ui, sans-serif" : "bold 9px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(allAttributes || armor ? "+10" : "+5", 0, 0);
    }
    ctx.restore();
  }

  private drawWormhole(wormhole: WormholeState, camX: number, camY: number): void {
    const { ctx } = this;
    const x = wrapDelta(wormhole.pos.x - camX, WORLD_WIDTH);
    const y = wrapDelta(wormhole.pos.y - camY, WORLD_HEIGHT);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(wormhole.angle);
    ctx.shadowColor = "rgba(120, 110, 255, 0.9)";
    ctx.shadowBlur = 18;
    ctx.fillStyle = "rgba(12, 8, 35, 0.92)";
    ctx.strokeStyle = "#8c82ff";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, 0, wormhole.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "#d5a5ff";
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i <= 48; i++) {
      const progress = i / 48;
      const angle = progress * Math.PI * 4;
      const radius = wormhole.radius * 0.82 * (1 - progress);
      const px = Math.cos(angle) * radius;
      const py = Math.sin(angle) * radius;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawIaoCrab(iao: AsteroidState, x: number, y: number): void {
    const { ctx } = this;
    const r = iao.radius;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(iao.angle);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.shadowColor = "rgba(255, 91, 61, 0.65)";
    ctx.shadowBlur = 12;

    ctx.strokeStyle = "#d95a3d";
    ctx.lineWidth = r * 0.11;
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const startX = -r * (0.28 - i * 0.22);
        const startY = side * r * 0.28;
        const kneeX = startX - r * 0.2;
        const kneeY = side * r * (0.55 + i * 0.08);
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        ctx.lineTo(kneeX, kneeY);
        ctx.lineTo(kneeX - r * 0.17, side * r * (0.92 + i * 0.06));
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.moveTo(r * 0.22, side * r * 0.28);
      ctx.quadraticCurveTo(r * 0.68, side * r * 0.38, r * 0.94, side * r * 0.7);
      ctx.lineTo(r * 1.13, side * r * 0.58);
      ctx.stroke();

      ctx.fillStyle = "#e86b45";
      ctx.beginPath();
      ctx.moveTo(r * 0.9, side * r * 0.7);
      ctx.quadraticCurveTo(r * 1.25, side * r * 0.5, r * 1.4, side * r * 0.72);
      ctx.quadraticCurveTo(r * 1.45, side * r * 0.94, r * 1.19, side * r * 0.94);
      ctx.quadraticCurveTo(r * 1.38, side * r * 1.1, r * 1.14, side * r * 1.08);
      ctx.quadraticCurveTo(r * 0.92, side * r * 1.02, r * 0.9, side * r * 0.7);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "#ffb17a";
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    ctx.fillStyle = "#a9322d";
    ctx.strokeStyle = "#ffb17a";
    ctx.lineWidth = r * 0.07;
    ctx.beginPath();
    ctx.ellipse(-r * 0.12, 0, r * 0.66, r * 0.48, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#ed6848";
    ctx.beginPath();
    ctx.ellipse(-r * 0.13, -r * 0.12, r * 0.43, r * 0.23, 0, Math.PI, Math.PI * 2);
    ctx.fill();

    for (const side of [-1, 1]) {
      ctx.strokeStyle = "#ffb17a";
      ctx.lineWidth = r * 0.055;
      ctx.beginPath();
      ctx.moveTo(r * 0.28, side * r * 0.18);
      ctx.lineTo(r * 0.43, side * r * 0.38);
      ctx.stroke();
      ctx.fillStyle = "#ffe6b3";
      ctx.beginPath();
      ctx.arc(r * 0.45, side * r * 0.4, r * 0.09, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#1c1820";
      ctx.beginPath();
      ctx.arc(r * 0.48, side * r * 0.4, r * 0.04, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawPlasmaTrail(length: number): void {
    const { ctx } = this;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = Math.min(0.85, 0.2 + length / 150);
    const mergeX = -30;
    const farX = -Math.max(length, 35);
    const spread = Math.max(4, length * 0.09);
    const plume = ctx.createLinearGradient(farX, 0, -7, 0);
    plume.addColorStop(0, "rgba(35,120,255,0)");
    plume.addColorStop(0.3, "rgba(36,190,255,0.42)");
    plume.addColorStop(0.72, "rgba(98,239,255,0.8)");
    plume.addColorStop(1, "rgba(224,255,255,0.95)");

    // Smooth engine jets blend into a straight wake behind the ship.
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(-8, side * 2.5);
      ctx.bezierCurveTo(-16, side * 3, -23, side * 6, mergeX, side * 5);
      ctx.quadraticCurveTo(mergeX + 2, side * 2, mergeX, 0);
      ctx.quadraticCurveTo(-19, side * 1.5, -8, side * 4.5);
      ctx.closePath();
      ctx.fillStyle = plume;
      ctx.fill();
    }

    ctx.beginPath();
    ctx.moveTo(mergeX, -3);
    ctx.quadraticCurveTo(farX * 0.42, -spread, farX, 0);
    ctx.quadraticCurveTo(farX * 0.42, spread, mergeX, 3);
    ctx.quadraticCurveTo(mergeX + 5, 0, mergeX, -3);
    ctx.closePath();
    ctx.fillStyle = plume;
    ctx.fill();
    ctx.restore();
  }

  private drawHud(me: ShipState): void {
    const { ctx } = this;
    if (this.debug) {
      // Diagnostics, lower-left corner (bottom line first, growing upward).
      const lines = [
        `x ${Math.round(me.pos.x)}  y ${Math.round(me.pos.y)}   ${Math.round(this.fps)} fps`,
        `ships in view ${this.playerCount}`,
        `hp ${me.hp} / ${me.maxHp}`,
        `delay ${Math.round(this.timeline.delayMs)} ms  jitter ${Math.round(this.timeline.jitterMs)} ms`,
      ];
      ctx.fillStyle = "rgba(255,255,255,0.8)";
      ctx.font = "14px ui-monospace, monospace";
      ctx.textAlign = "left";
      lines.forEach((line, i) => {
        ctx.fillText(line, -VIEW_SIZE / 2 + 12, VIEW_SIZE / 2 - 12 - (lines.length - 1 - i) * 20);
      });
    }

    if (me.hp <= 0) {
      ctx.textAlign = "center";
      const countdown = this.respawnIn ?? 0;
      if (countdown > 0 || this.basePowered === false) {
        ctx.fillStyle = "#f66";
        ctx.font = "bold 36px system-ui, sans-serif";
        ctx.fillText("Destroyed", 0, 200);
      }
      ctx.fillStyle = "#fff";
      ctx.font = "18px system-ui, sans-serif";
      ctx.fillText(respawnMessage(this.basePowered, this.respawnIn), 0, 234);
    } else if (this.coreAction) {
      ctx.textAlign = "center";
      ctx.font = "bold 20px system-ui, sans-serif";
      ctx.fillStyle = "#fff";
      ctx.fillText(this.coreAction === "tow" ? "Tow (E)" : "Deposit (E)", 0, 200);
    }
  }
}
