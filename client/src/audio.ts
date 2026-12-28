import {
  VIEW_SIZE, wrapDelta,
  type BeamState, type ExplosionKind, type ExplosionState, type Vec2, type WeaponFire,
} from "@star-defender/shared";

type Sound = ExplosionKind | "cannon" | "launch" | "hit";

const SOUNDS = {
  cannon:   { duration: 0.12, cutoff: 1900, pitch: 175, end: 70, volume: 0.36 },
  launch:   { duration: 0.32, cutoff: 1200, pitch: 100, end: 330, volume: 0.30 },
  hit:      { duration: 0.15, cutoff: 700, pitch: 115, end: 50, volume: 0.25 },
  ship:     { duration: 1.10, cutoff: 560, pitch: 83, end: 25, volume: 0.70 },
  missile:  { duration: 0.65, cutoff: 840, pitch: 100, end: 34, volume: 0.62 },
  rockSplit: { duration: 0.23, cutoff: 1300, pitch: 120, end: 55, volume: 0.24 },
  rockBreak: { duration: 0.32, cutoff: 1000, pitch: 135, end: 52, volume: 0.30 },
  ricochet: { duration: 0.11, cutoff: 2600, pitch: 720, end: 240, volume: 0.17 },
  bump:     { duration: 0.19, cutoff: 450, pitch: 100, end: 42, volume: 0.20 },
} satisfies Record<Sound, { duration: number; cutoff: number; pitch: number; end: number; volume: number }>;

function relative(pos: Vec2, listener: Vec2, size: number): Vec2 {
  return {
    x: wrapDelta(pos.x - listener.x, size),
    y: wrapDelta(pos.y - listener.y, size),
  };
}

function closestBeamPoint(beams: readonly BeamState[], listener: Vec2, size: number): Vec2 | undefined {
  let closest: Vec2 | undefined;
  let best = Infinity;
  for (const { points } of beams) {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      const mid = relative({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, listener, size);
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const lengthSquared = dx * dx + dy * dy;
      const t = lengthSquared === 0 ? 0 :
        Math.max(-0.5, Math.min(0.5, -(mid.x * dx + mid.y * dy) / lengthSquared));
      const point = { x: mid.x + dx * t, y: mid.y + dy * t };
      const distance = point.x ** 2 + point.y ** 2;
      if (distance < best) {
        best = distance;
        closest = point;
      }
    }
  }
  return closest;
}

const attenuation = (p: Vec2) => Math.max(0, 1 - Math.hypot(p.x, p.y) / (VIEW_SIZE * 0.7)) ** 2;
const stereo = (x: number) => Math.max(-1, Math.min(1, x / (VIEW_SIZE / 2)));

export class GameAudio {
  private audio?: {
    ctx: AudioContext;
    output: GainNode;
    noise: AudioBuffer;
    laserGain: GainNode;
    laserPan: StereoPannerNode;
  };
  private muted = false;
  private lastHit = -Infinity;

  // Call from a user gesture so browsers can enable audio.
  unlock(): void {
    if (!this.audio) {
      if (typeof AudioContext === "undefined") return;
      const ctx = new AudioContext();
      const output = ctx.createGain();
      output.gain.value = this.muted ? 0 : 0.55;
      const limiter = ctx.createDynamicsCompressor();
      output.connect(limiter).connect(ctx.destination);

      const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const crackle = ctx.createBuffer(1, noise.length, ctx.sampleRate);
      const raw = noise.getChannelData(0);
      const sparks = crackle.getChannelData(0);
      const decay = Math.exp(-185 / ctx.sampleRate);
      let pulse = 0;
      for (let i = 0; i < raw.length; i++) {
        raw[i] = Math.random() * 2 - 1;
        if (Math.random() < 85 / ctx.sampleRate) pulse = 0.4 + 0.6 * Math.random();
        sparks[i] = raw[i] * (0.09 + pulse) + 0.06 * Math.sin(i * 2 * Math.PI * 95 / ctx.sampleRate);
        pulse *= decay;
      }
      const loop = ctx.createBufferSource();
      loop.buffer = crackle;
      loop.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 4200;
      const laserGain = ctx.createGain();
      laserGain.gain.value = 0;
      const laserPan = ctx.createStereoPanner();
      loop.connect(filter).connect(laserGain).connect(laserPan).connect(output);
      loop.start();
      this.audio = { ctx, output, noise, laserGain, laserPan };
    }
    const { ctx } = this.audio;
    if (ctx.state !== "running") {
      void ctx.resume().catch((error: unknown) => console.warn("Could not start game audio", error));
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (!muted) this.unlock();
    const audio = this.audio;
    if (audio) audio.output.gain.setTargetAtTime(muted ? 0 : 0.55, audio.ctx.currentTime, 0.025);
  }

  update(listener: Vec2, fires: readonly WeaponFire[], beams: readonly BeamState[], explosions: readonly ExplosionState[], size: number): void {
    const audio = this.audio;
    if (!audio || this.muted || audio.ctx.state !== "running") return;
    const now = audio.ctx.currentTime;
    const point = closestBeamPoint(beams, listener, size);
    audio.laserGain.gain.cancelScheduledValues(now);
    audio.laserGain.gain.setTargetAtTime(point ? 0.7 * attenuation(point) : 0, now, 0.035);
    audio.laserGain.gain.setTargetAtTime(0, now + 0.15, 0.04); // Also fades if snapshots stop arriving.
    if (point) audio.laserPan.pan.setTargetAtTime(stereo(point.x), now, 0.05);

    for (const fire of fires) {
      this.play(fire.weapon === "missile" ? "launch" : "cannon", relative(fire.pos, listener, size));
    }
    for (const explosion of explosions) {
      if (explosion.age === 0) this.play(explosion.kind, relative(explosion.pos, listener, size));
    }
  }

  playerHit(): void {
    const now = this.audio?.ctx.currentTime;
    if (now === undefined || now - this.lastHit < 0.16) return;
    this.lastHit = now;
    this.play("hit", { x: 0, y: 0 });
  }

  stopLaser(): void {
    const audio = this.audio;
    if (!audio) return;
    audio.laserGain.gain.cancelScheduledValues(audio.ctx.currentTime);
    audio.laserGain.gain.setTargetAtTime(0, audio.ctx.currentTime, 0.04);
  }

  private play(sound: Sound, point: Vec2): void {
    const audio = this.audio;
    if (!audio || this.muted || audio.ctx.state !== "running") return;
    const volume = SOUNDS[sound].volume * attenuation(point);
    if (volume < 0.002) return;
    const { ctx, output, noise } = audio;
    const { duration, cutoff, pitch, end } = SOUNDS[sound];
    const now = ctx.currentTime;
    const stop = now + duration;
    const pan = ctx.createStereoPanner();
    pan.pan.value = stereo(point.x);
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(0.001, now);
    envelope.gain.linearRampToValueAtTime(volume, now + 0.008);
    envelope.gain.exponentialRampToValueAtTime(0.0005, stop);
    envelope.connect(pan).connect(output);
    const burst = ctx.createBufferSource();
    burst.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.frequency.setValueAtTime(cutoff, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(90, cutoff / 5), stop);
    burst.connect(filter).connect(envelope);
    const tone = ctx.createOscillator();
    tone.type = "triangle";
    tone.frequency.setValueAtTime(pitch, now);
    tone.frequency.exponentialRampToValueAtTime(end, stop);
    const toneGain = ctx.createGain();
    toneGain.gain.value = 0.28;
    tone.connect(toneGain).connect(envelope);
    burst.start(now, Math.random() * (noise.duration - duration));
    burst.stop(stop);
    tone.start(now);
    tone.stop(stop);
    tone.onended = () => {
      burst.disconnect();
      filter.disconnect();
      tone.disconnect();
      toneGain.disconnect();
      envelope.disconnect();
      pan.disconnect();
    };
  }
}
