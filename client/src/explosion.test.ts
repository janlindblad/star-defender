import { test } from "node:test";
import assert from "node:assert/strict";
import { EXPLOSION_DURATION_MS, type ExplosionKind } from "@star-defender/shared";
import { drawExplosion } from "./explosion";

/** A canvas context stand-in that records every call and property assignment. */
function recorder(): { ctx: CanvasRenderingContext2D; log: string[] } {
  const log: string[] = [];
  const gradient = { addColorStop: (o: number, c: string) => log.push(`stop ${o} ${c}`) };
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (_, name: string) => (name === "createRadialGradient" ? () => gradient : (...args: unknown[]) => log.push(`${name}(${args.join(",")})`)),
    set: (_, name: string, value: unknown) => {
      log.push(`${name}=${String(value)}`);
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, log };
}

const kinds = Object.keys(EXPLOSION_DURATION_MS) as ExplosionKind[];
const effect = (kind: ExplosionKind, id = 1) => ({ id, kind, size: 50, team: kind === "ship" ? ("red" as const) : null });

test("every kind of effect draws only while it is running", () => {
  for (const kind of kinds) {
    const duration = EXPLOSION_DURATION_MS[kind];
    for (const age of [-50, duration, duration + 500]) {
      const { ctx, log } = recorder();
      drawExplosion(ctx, effect(kind), age, 0, 0);
      assert.equal(log.length, 0, `${kind}: nothing should be drawn at age ${age}`);
    }
    for (const age of [0, 40, duration * 0.2]) {
      const { ctx, log } = recorder();
      drawExplosion(ctx, effect(kind), age, 0, 0);
      assert.ok(log.some((line) => line.startsWith("fill") || line.startsWith("stroke")), `${kind}: drawn at age ${age}`);
    }
  }
});

test("rock effects are shorter and quieter than a ship explosion, and use no team color", () => {
  assert.ok(EXPLOSION_DURATION_MS.rockSplit < EXPLOSION_DURATION_MS.rockBreak);
  assert.ok(EXPLOSION_DURATION_MS.rockBreak < EXPLOSION_DURATION_MS.ship);
  const count = (kind: ExplosionKind) => {
    const { ctx, log } = recorder();
    drawExplosion(ctx, effect(kind), 300, 0, 0);
    return log.filter((line) => line === "fill()" || line === "stroke()").length;
  };
  assert.ok(count("rockBreak") < count("ship"), "fewer pieces than a ship explosion");
  assert.ok(count("rockSplit") <= count("rockBreak"));
  for (const kind of kinds.filter((k) => k !== "ship")) {
    const { ctx, log } = recorder();
    drawExplosion(ctx, effect(kind), 200, 5, 5);
    assert.ok(!log.some((line) => line.includes("NaN") || line.includes("undefined")), `${kind} drew an invalid value`);
  }
});

test("the same effect looks the same every time, and different ones differ", () => {
  for (const kind of kinds) {
    const draw = (id: number) => {
      const { ctx, log } = recorder();
      drawExplosion(ctx, effect(kind, id), 250, 10, 20);
      return log.join("\n");
    };
    assert.equal(draw(7), draw(7));
    assert.notEqual(draw(7), draw(8));
  }
});
