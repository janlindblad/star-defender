import { randomUUID } from "node:crypto";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer, type WebSocket } from "ws";
import {
  SERVER_PORT,
  TICK_RATE,
  WORLDS,
  isCannonMode,
  isGameSize,
  isTeamColor,
  isUpgradeAttribute,
  isWeaponType,
  type ClientMessage,
  type GameSize,
  type InputState,
  type ServerMessage,
} from "@star-defender/shared";
import { Game } from "./game";
import { createRequestListener } from "./http";

const port = Number(process.env.PORT ?? SERVER_PORT);
function createLobby(size: GameSize) {
  return { game: new Game(size), players: new Map<string, WebSocket>() };
}
const lobbies = {
  small: createLobby("small"),
  medium: createLobby("medium"),
  large: createLobby("large"),
};
const sizes = Object.keys(lobbies).filter(isGameSize);

// HTTP (status page, invites, built client) and WebSocket share one port.
const httpServer = http.createServer();
const wss = new WebSocketServer({ server: httpServer, maxPayload: 1024 });
httpServer.on(
  "request",
  createRequestListener({
    port,
    clientDist: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../client/dist"),
    stats: () => ({
      players: sizes.reduce((total, size) => total + lobbies[size].players.size, 0),
      connections: wss.clients.size,
    }),
    publicUrl: process.env.PUBLIC_URL,
  }),
);
httpServer.listen(port);

function send(ws: WebSocket, msg: ServerMessage): void {
  ws.send(JSON.stringify(msg));
}

function teamsMessage(size: GameSize): ServerMessage {
  return { type: "teams", size, counts: lobbies[size].game.teamCounts() };
}

function broadcastTeams(size: GameSize): void {
  const msg = JSON.stringify(teamsMessage(size));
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
  if (msg?.type === "join" && typeof msg.name === "string" && isTeamColor(msg.team) && isGameSize(msg.size)) {
    return { type: "join", name: msg.name, team: msg.team, size: msg.size };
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
  let joinedSize: GameSize | undefined;
  for (const size of sizes) send(ws, teamsMessage(size));

  ws.on("message", (data) => {
    const msg = parseMessage(data);
    if (!msg) return;
    if (msg.type === "join") {
      if (joinedSize) return;
      if (!WORLDS[msg.size].bases.some((base) => base.team === msg.team)) {
        send(ws, { type: "join-rejected", reason: "team-unavailable" });
        return;
      }
      const { game, players } = lobbies[msg.size];
      if (game.winningTeam) {
        send(ws, { type: "join-rejected", reason: "match-ended" });
        return;
      }
      const name = msg.name.trim().slice(0, 16) || "Pilot";
      game.addShip(id, name, {}, msg.team);
      joinedSize = msg.size;
      players.set(id, ws);
      send(ws, { type: "welcome", id, size: joinedSize });
      broadcastTeams(joinedSize);
      console.log(`${name} (${id}) joined ${joinedSize}; ${game.playerCount} online`);
      return;
    }
    if (!joinedSize) return;
    const { game, players } = lobbies[joinedSize];
    if (game.winningTeam) return;
    if (msg.type === "upgrade") {
      const reason = game.upgrade(id, msg.attribute);
      send(
        ws,
        reason
          ? { type: "upgrade-result", attribute: msg.attribute, success: false, reason }
          : { type: "upgrade-result", attribute: msg.attribute, success: true },
      );
    } else if (msg.type === "refund") {
      const reason = game.refund(id, msg.attribute);
      send(
        ws,
        reason
          ? { type: "refund-result", attribute: msg.attribute, success: false, reason }
          : { type: "refund-result", attribute: msg.attribute, success: true },
      );
    } else if (msg.type === "upgrade-all") {
      const reason = game.upgradeAll(id, msg.attribute);
      send(
        ws,
        reason
          ? { type: "upgrade-result", attribute: msg.attribute, success: false, reason }
          : { type: "upgrade-result", attribute: msg.attribute, success: true },
      );
    } else if (msg.type === "refund-all") {
      const reason = game.refundAll(id, msg.attribute);
      send(
        ws,
        reason
          ? { type: "refund-result", attribute: msg.attribute, success: false, reason }
          : { type: "refund-result", attribute: msg.attribute, success: true },
      );
    } else if (msg.type === "weapon") {
      game.selectWeapon(id, msg.weapon);
    } else if (msg.type === "core-interact") {
      game.interactCore(id);
      if (game.winningTeam) broadcastState(game, players, performance.now());
    } else if (msg.type === "cannon-mode") {
      game.selectCannonMode(id, msg.mode);
    } else if (msg.type === "input") {
      const { thrust, turn, fire, boost, aimOffset, steer } = msg;
      const input: InputState = { thrust, turn, fire, boost, aimOffset, steer };
      game.setInput(id, input);
    }
  });

  ws.on("close", () => {
    if (!joinedSize) return;
    const { game, players } = lobbies[joinedSize];
    players.delete(id);
    game.removeShip(id);
    if (players.size === 0 && game.winningTeam) lobbies[joinedSize] = createLobby(joinedSize);
    broadcastTeams(joinedSize);
    console.log(`${id} left ${joinedSize}; ${game.playerCount} online`);
  });
});

let last = performance.now();
setInterval(() => {
  const now = performance.now();
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  for (const size of sizes) {
    const { game, players } = lobbies[size];
    if (players.size === 0 || game.winningTeam) continue;
    game.step(dt);
    broadcastState(game, players, now);
  }
}, 1000 / TICK_RATE);

function broadcastState(game: Game, players: Map<string, WebSocket>, now: number): void {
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
      winningTeam: game.winningTeam,
      asteroids: game.asteroidsFor(id),
      upgradeDrops: game.upgradeDropsFor(id),
      wormholes: game.wormholesFor(id),
      explosions: game.explosionsFor(id),
      shots: game.shotsFor(id),
      missiles: game.missilesFor(id),
      beams: game.beamsFor(id),
      weaponFires: game.winningTeam ? [] : game.weaponFiresFor(id),
      respawnIn: game.respawnIn(id),
      player,
    });
  }
}

console.log(`Star Defender server listening on all network interfaces, port ${port}`);
console.log(`Status page: http://localhost:${port}/`);
console.log(`Invite base URL: ${process.env.PUBLIC_URL ?? "(not set; using LAN addresses)"}`);
