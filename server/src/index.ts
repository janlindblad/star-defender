import { randomUUID } from "node:crypto";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer, type WebSocket } from "ws";
import {
  SERVER_PORT,
  TICK_RATE,
  isCannonMode,
  isTeamColor,
  isUpgradeAttribute,
  isWeaponType,
  type ClientMessage,
  type InputState,
  type ServerMessage,
} from "@star-defender/shared";
import { Game } from "./game";
import { createRequestListener } from "./http";

const port = Number(process.env.PORT ?? SERVER_PORT);
const game = new Game();
/** Sockets of players that have joined (sent a valid `join`), keyed by ship id. */
const players = new Map<string, WebSocket>();

// HTTP (status page, invites, built client) and WebSocket share one port.
const httpServer = http.createServer();
const wss = new WebSocketServer({ server: httpServer, maxPayload: 1024 });
httpServer.on(
  "request",
  createRequestListener({
    port,
    clientDist: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../client/dist"),
    stats: () => ({ players: players.size, connections: wss.clients.size }),
    publicUrl: process.env.PUBLIC_URL,
  }),
);
httpServer.listen(port);

function send(ws: WebSocket, msg: ServerMessage): void {
  ws.send(JSON.stringify(msg));
}

function broadcastTeams(): void {
  const msg = JSON.stringify({ type: "teams", counts: game.teamCounts() } satisfies ServerMessage);
  for (const ws of wss.clients) {
    if (ws.readyState === ws.OPEN) ws.send(msg);
  }
}

function parseMessage(data: unknown): ClientMessage | undefined {
  let msg: any;
  try {
    msg = JSON.parse(String(data));
  } catch {
    return undefined;
  }
  if (msg?.type === "join" && typeof msg.name === "string" && isTeamColor(msg.team)) {
    return { type: "join", name: msg.name, team: msg.team };
  }
  if (msg?.type === "upgrade" && isUpgradeAttribute(msg.attribute)) {
    return { type: "upgrade", attribute: msg.attribute };
  }
  if (msg?.type === "refund" && isUpgradeAttribute(msg.attribute)) {
    return { type: "refund", attribute: msg.attribute };
  }
  if (msg?.type === "upgrade-all" && isUpgradeAttribute(msg.attribute)) {
    return { type: "upgrade-all", attribute: msg.attribute };
  }
  if (msg?.type === "refund-all" && isUpgradeAttribute(msg.attribute)) {
    return { type: "refund-all", attribute: msg.attribute };
  }
  if (msg?.type === "weapon" && isWeaponType(msg.weapon)) {
    return { type: "weapon", weapon: msg.weapon };
  }
  if (msg?.type === "core-interact") {
    return { type: "core-interact" };
  }
  if (msg?.type === "cannon-mode" && isCannonMode(msg.mode)) {
    return { type: "cannon-mode", mode: msg.mode };
  }
  if (
    msg?.type === "input" &&
    typeof msg.thrust === "boolean" &&
    typeof msg.fire === "boolean" &&
    (msg.boost === undefined || typeof msg.boost === "boolean") &&
    (msg.aimOffset === undefined ||
      (typeof msg.aimOffset === "number" && Math.abs(msg.aimOffset) <= Math.PI)) &&
    (msg.turn === -1 || msg.turn === 0 || msg.turn === 1) &&
    (msg.steer === undefined || msg.steer === -1 || msg.steer === 0 || msg.steer === 1)
  ) {
    return {
      type: "input",
      thrust: msg.thrust,
      turn: msg.turn,
      fire: msg.fire,
      boost: msg.boost,
      aimOffset: msg.aimOffset,
      steer: msg.steer,
    };
  }
  return undefined;
}

wss.on("connection", (ws) => {
  const id = randomUUID();
  send(ws, { type: "teams", counts: game.teamCounts() });

  ws.on("message", (data) => {
    const msg = parseMessage(data);
    if (!msg) return;
    if (msg.type === "join") {
      if (players.has(id)) return;
      const name = msg.name.trim().slice(0, 16) || "Pilot";
      game.addShip(id, name, {}, msg.team);
      players.set(id, ws);
      send(ws, { type: "welcome", id });
      broadcastTeams();
      console.log(`${name} (${id}) joined; ${game.playerCount} online`);
    } else if (msg.type === "upgrade" && players.has(id)) {
      const reason = game.upgrade(id, msg.attribute);
      send(
        ws,
        reason
          ? { type: "upgrade-result", attribute: msg.attribute, success: false, reason }
          : { type: "upgrade-result", attribute: msg.attribute, success: true },
      );
    } else if (msg.type === "refund" && players.has(id)) {
      const reason = game.refund(id, msg.attribute);
      send(
        ws,
        reason
          ? { type: "refund-result", attribute: msg.attribute, success: false, reason }
          : { type: "refund-result", attribute: msg.attribute, success: true },
      );
    } else if (msg.type === "upgrade-all" && players.has(id)) {
      const reason = game.upgradeAll(id, msg.attribute);
      send(
        ws,
        reason
          ? { type: "upgrade-result", attribute: msg.attribute, success: false, reason }
          : { type: "upgrade-result", attribute: msg.attribute, success: true },
      );
    } else if (msg.type === "refund-all" && players.has(id)) {
      const reason = game.refundAll(id, msg.attribute);
      send(
        ws,
        reason
          ? { type: "refund-result", attribute: msg.attribute, success: false, reason }
          : { type: "refund-result", attribute: msg.attribute, success: true },
      );
    } else if (msg.type === "weapon" && players.has(id)) {
      game.selectWeapon(id, msg.weapon);
    } else if (msg.type === "core-interact" && players.has(id)) {
      game.interactCore(id);
    } else if (msg.type === "cannon-mode" && players.has(id)) {
      game.selectCannonMode(id, msg.mode);
    } else if (msg.type === "input" && players.has(id)) {
      const { thrust, turn, fire, boost, aimOffset, steer } = msg;
      const input: InputState = { thrust, turn, fire, boost, aimOffset, steer };
      game.setInput(id, input);
    }
  });

  ws.on("close", () => {
    if (players.delete(id)) {
      game.removeShip(id);
      broadcastTeams();
      console.log(`${id} left; ${game.playerCount} online`);
    }
  });
});

let last = performance.now();
setInterval(() => {
  const now = performance.now();
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  game.step(dt);
  for (const [id, ws] of players) {
    if (ws.readyState !== ws.OPEN) continue;
    const player = game.progressionFor(id);
    if (!player) continue;
    send(ws, {
      type: "state",
      tick: game.tick,
      time: now,
      ships: game.snapshotFor(id),
      bases: game.basesFor(),
      cores: game.coresFor(),
      coreAction: game.coreActionFor(id),
      asteroids: game.asteroidsFor(id),
      upgradeDrops: game.upgradeDropsFor(id),
      wormholes: game.wormholesFor(id),
      explosions: game.explosionsFor(id),
      shots: game.shotsFor(id),
      missiles: game.missilesFor(id),
      beams: game.beamsFor(id),
      weaponFires: game.weaponFiresFor(id),
      respawnIn: game.respawnIn(id),
      player,
    });
  }
}, 1000 / TICK_RATE);

console.log(`Star Defender server listening on all network interfaces, port ${port}`);
console.log(`Status page: http://localhost:${port}/`);
console.log(`Invite base URL: ${process.env.PUBLIC_URL ?? "(not set; using LAN addresses)"}`);
