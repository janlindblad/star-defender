import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { createRequestListener } from "./http";

async function withServer(
  clientDist: string,
  fn: (get: (p: string, host?: string) => Promise<{ status: number; body: string }>) => Promise<void>,
) {
  const server = http.createServer(
    createRequestListener({ port: 8080, clientDist, stats: () => ({ players: 3, connections: 4 }) }),
  );
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  const get = (p: string, host?: string) =>
    new Promise<{ status: number; body: string }>((resolve, reject) => {
      http
        .get({ port, host: "127.0.0.1", path: p, headers: host ? { Host: host } : {} }, (res) => {
          let body = "";
          res.on("data", (c) => (body += c));
          res.on("end", () => resolve({ status: res.statusCode!, body }));
        })
        .on("error", reject);
    });
  try {
    await fn(get);
  } finally {
    server.close();
  }
}

test("/api/status reports player counts and an invite for the requested host", async () => {
  await withServer("/nonexistent", async (get) => {
    const { status, body } = await get("/api/status", "game.example.com:8080");
    assert.equal(status, 200);
    const s = JSON.parse(body);
    assert.equal(s.players, 3);
    assert.equal(s.connections, 4);
    assert.ok(s.invites.some((u: string) => u.includes("game.example.com")));
  });
});

test("invites point at the built client when it exists", async () => {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), "sd-dist-"));
  fs.writeFileSync(path.join(dist, "index.html"), "<h1>client</h1>");
  try {
    await withServer(dist, async (get) => {
      const s = JSON.parse((await get("/api/status", "game.example.com:8080")).body);
      assert.ok(s.invites.includes("http://game.example.com:8080/play/"));
      assert.match((await get("/play/")).body, /client/);
    });
  } finally {
    fs.rmSync(dist, { recursive: true });
  }
});

test("static serving does not escape the client directory", async () => {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), "sd-dist-"));
  fs.writeFileSync(path.join(dist, "index.html"), "x");
  try {
    await withServer(dist, async (get) => {
      assert.equal((await get("/play/..%2fpackage.json")).status, 404);
      assert.equal((await get("/play/%2e%2e/%2e%2e/etc/passwd")).status, 404);
    });
  } finally {
    fs.rmSync(dist, { recursive: true });
  }
});
