import { strict as assert } from "node:assert";
import { test } from "node:test";
import { WORLD_WIDTH, WORLD_HEIGHT, type EnergyCoreState, type ShipState } from "@star-defender/shared";
import { canInteractWithCore, drawCore, interpolateCore, respawnMessage } from "./core";

test("cores interpolate across the world seam but snap when stored", () => {
  const previous: EnergyCoreState = { team: "red", pos: { x: WORLD_WIDTH - 10, y: 10 } };
  const next: EnergyCoreState = { team: "red", pos: { x: 10, y: 10 }, carrierId: "pilot" };
  assert.deepEqual(interpolateCore(previous, next, 0.5).pos, { x: 0, y: 10 });
  const stored = { ...next, storedAt: "red" as const, pos: { x: 500, y: 500 } };
  assert.deepEqual(interpolateCore(next, stored, 0.5).pos, stored.pos);
  assert.equal(interpolateCore(undefined, next, 0.5), next);
});

test("core and visible carrier cable use wrapped camera-relative coordinates", () => {
  const calls: unknown[][] = [];
  const ctx = new Proxy({}, {
    get: (_, property) => (...args: unknown[]) => calls.push([property, ...args]),
    set: () => true,
  }) as CanvasRenderingContext2D;
  const core: EnergyCoreState = { team: "red", pos: { x: WORLD_WIDTH - 5, y: WORLD_HEIGHT - 4 }, carrierId: "pilot" };
  const ship = { id: "pilot", hp: 1, pos: { x: 5, y: 6 } } as ShipState;
  drawCore(ctx, core, [ship], 0, 0, 0);
  assert.ok(calls.some((call) => call[0] === "translate" && call[1] === -5 && call[2] === -4));
  assert.equal(calls.filter((call) => call[0] === "lineTo").length, 2);
  calls.length = 0;
  drawCore(ctx, core, [], 0, 0, 0);
  assert.ok(!calls.some((call) => call[0] === "lineTo"));
  assert.ok(calls.some((call) => call[0] === "arc"));
});

test("core interaction respects game state and keyboard context", () => {
  const ready = { playing: true, overlayOpen: false, repeat: false, modified: false, editable: false };
  assert.equal(canInteractWithCore(ready), true);
  for (const blocked of [
    { playing: false }, { overlayOpen: true }, { repeat: true }, { modified: true }, { editable: true },
  ]) assert.equal(canInteractWithCore({ ...ready, ...blocked }), false);
});

test("unpowered bases override any respawn countdown", () => {
  assert.match(respawnMessage(false, 5), /unpowered/);
  assert.equal(respawnMessage(true, 5), "Respawning in 5 s");
  assert.match(respawnMessage(true, 0), /clear spawn/);
});
