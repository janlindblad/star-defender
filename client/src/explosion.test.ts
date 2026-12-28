import { test } from "node:test";
import assert from "node:assert/strict";
import { EXPLOSION_DURATION_MS } from "@star-defender/shared";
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

test("an explosion draws only while it is running", () => {
  for (const age of [-50, EXPLOSION_DURATION_MS, EXPLOSION_DURATION_MS + 500]) {
    const { ctx, log } = recorder();
    drawExplosion(ctx, 1, "red", age, 0, 0);
    assert.equal(log.length, 0, `nothing should be drawn at age ${age}`);
  }
  for (const age of [0, 200, 1000, 2000, EXPLOSION_DURATION_MS - 1]) {
    const { ctx, log } = recorder();
    drawExplosion(ctx, 1, "red", age, 0, 0);
    assert.ok(log.some((line) => line.startsWith("fill") || line.startsWith("stroke")), `drawn at age ${age}`);
  }
});

test("the same explosion looks the same every time, and different ones differ", () => {
  const draw = (id: number) => {
    const { ctx, log } = recorder();
    drawExplosion(ctx, id, "blue", 800, 10, 20);
    return log.join("\n");
  };
  assert.equal(draw(7), draw(7));
  assert.notEqual(draw(7), draw(8));
});
