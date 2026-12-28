import {
  SERVER_PORT,
  DEFAULT_TEAM,
  TEAM_COLORS,
  isTeamColor,
  type ClientMessage,
  type InputState,
  type ServerMessage,
  type TeamColor,
} from "@star-defender/shared";
import { Renderer } from "./render";

const canvas = document.getElementById("game") as HTMLCanvasElement;
const loginEl = document.getElementById("login") as HTMLDivElement;
const form = document.getElementById("login-form") as HTMLFormElement;
const nameInput = document.getElementById("name") as HTMLInputElement;
const teamPicker = document.getElementById("team-picker") as HTMLFieldSetElement;
const palette = document.getElementById("team") as HTMLDivElement;
const teamStatus = document.getElementById("team-status") as HTMLElement;
const leaveButton = document.getElementById("leave") as HTMLButtonElement;
const statusEl = document.getElementById("status") as HTMLDivElement;

const NAME_KEY = "star-defender.pilot-name";
const TEAM_KEY = "star-defender.team";

function readPreference(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch (error) {
    console.warn("Could not read pilot preference", error);
    return null;
  }
}

function savePreference(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (error) {
    console.warn("Could not save pilot preference", error);
    return false;
  }
}

const url = new URL(location.href);
const linkTeam = url.searchParams.get("team");
const savedTeam = readPreference(TEAM_KEY);
let selectedTeam = isTeamColor(linkTeam) ? linkTeam : isTeamColor(savedTeam) ? savedTeam : DEFAULT_TEAM;
nameInput.value = (readPreference(NAME_KEY) ?? "").slice(0, nameInput.maxLength);
nameInput.addEventListener("input", () => savePreference(NAME_KEY, nameInput.value));

if (isTeamColor(linkTeam)) {
  // Apply an invite once so later reloads honor a manually chosen team.
  if (savePreference(TEAM_KEY, linkTeam)) {
    url.searchParams.delete("team");
    history.replaceState(history.state, "", url);
  }
} else if (linkTeam !== null) {
  statusEl.textContent = "Unknown team color in link. Please choose a team.";
}

const teamCounts = new Map<TeamColor, HTMLSpanElement>();
for (const team of Object.keys(TEAM_COLORS).filter(isTeamColor)) {
  const label = document.createElement("label");
  label.style.setProperty("--team-color", TEAM_COLORS[team]);
  const radio = document.createElement("input");
  radio.type = "radio";
  radio.name = "team";
  radio.value = team;
  radio.checked = team === selectedTeam;
  radio.addEventListener("change", () => {
    selectedTeam = team;
    savePreference(TEAM_KEY, team);
  });
  const card = document.createElement("span");
  card.className = "team-card";
  const swatch = document.createElement("span");
  swatch.className = "team-swatch";
  const name = document.createElement("span");
  name.className = "team-name";
  name.textContent = team[0].toUpperCase() + team.slice(1);
  const count = document.createElement("span");
  count.className = "team-count";
  count.textContent = "Unknown";
  teamCounts.set(team, count);
  card.append(swatch, name, count);
  label.append(radio, card);
  palette.append(label);
}

function showTeams(counts?: Partial<Record<TeamColor, number>>): void {
  teamStatus.textContent = counts ? "Players currently in game" : "Team activity unavailable; reconnecting...";
  for (const [team, label] of teamCounts) {
    const count = counts?.[team] ?? 0;
    label.textContent = !counts ? "Unknown" : count === 0 ? "Inactive" : `${count} online`;
    label.classList.toggle("active", count > 0);
  }
}

const renderer = new Renderer(canvas);
let ws: WebSocket | undefined;
let myId: string | undefined;
let lastSent: InputState | undefined;
let returningToLobby = false;
let pendingJoin: Extract<ClientMessage, { type: "join" }> | undefined;
let reconnectTimer: number | undefined;

/**
 * host:port of the game server: `?server=host:port` from an invite link, else the dev
 * default (same machine, server port), else the origin this client was served from.
 */
function serverAddress(): string {
  const param = new URLSearchParams(location.search).get("server");
  if (param) return param;
  return import.meta.env.DEV ? `${location.hostname}:${SERVER_PORT}` : location.host;
}

const keys = new Set<string>();

function currentInput(): InputState {
  const left = keys.has("ArrowLeft") || keys.has("KeyA");
  const right = keys.has("ArrowRight") || keys.has("KeyD");
  return {
    thrust: keys.has("ArrowUp") || keys.has("KeyW"),
    turn: left === right ? 0 : left ? -1 : 1,
    fire: keys.has("Space"),
  };
}

function sendInput(): void {
  if (!ws || ws.readyState !== WebSocket.OPEN || !myId) return;
  const input = currentInput();
  if (
    lastSent &&
    lastSent.thrust === input.thrust &&
    lastSent.turn === input.turn &&
    lastSent.fire === input.fire
  ) {
    return;
  }
  lastSent = input;
  const msg: ClientMessage = { type: "input", ...input };
  ws.send(JSON.stringify(msg));
}

const CONTROL_KEYS = new Set(["ArrowUp", "ArrowLeft", "ArrowRight", "ArrowDown", "KeyW", "KeyA", "KeyD", "Space"]);
window.addEventListener("keydown", (e) => {
  if (!myId || !CONTROL_KEYS.has(e.code)) return;
  e.preventDefault();
  keys.add(e.code);
  sendInput();
});
window.addEventListener("keyup", (e) => {
  if (!myId) return;
  keys.delete(e.code);
  sendInput();
});
window.addEventListener("blur", () => {
  keys.clear();
  sendInput();
});

function showLogin(message: string): void {
  myId = undefined;
  lastSent = undefined;
  keys.clear();
  renderer.reset();
  statusEl.textContent = message;
  loginEl.classList.remove("hidden");
  leaveButton.classList.add("hidden");
  teamPicker.disabled = false;
  nameInput.focus();
}

leaveButton.addEventListener("click", () => {
  if (ws) {
    returningToLobby = true;
    ws.close();
  }
});

form.addEventListener("submit", (e) => {
  e.preventDefault();
  if (pendingJoin || myId) return;
  pendingJoin = { type: "join", name: nameInput.value, team: selectedTeam };
  savePreference(NAME_KEY, pendingJoin.name);
  statusEl.textContent = "Connecting...";
  teamPicker.disabled = true;
  connect();
  sendJoin();
});

function sendJoin(): void {
  if (pendingJoin && ws?.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(pendingJoin));
  }
}

function connect(): void {
  if (ws) return;
  window.clearTimeout(reconnectTimer);
  const scheme = location.protocol === "https:" ? "wss" : "ws";
  let socket: WebSocket;
  try {
    socket = new WebSocket(`${scheme}://${serverAddress()}`);
  } catch (error) {
    console.warn("Could not open game connection", error);
    pendingJoin = undefined;
    showLogin("Invalid game server address");
    teamStatus.textContent = "Team activity unavailable";
    return;
  }
  ws = socket;
  socket.addEventListener("open", sendJoin);
  socket.addEventListener("message", (ev) => {
    const msg = JSON.parse(ev.data as string) as ServerMessage;
    if (msg.type === "welcome") {
      pendingJoin = undefined;
      myId = msg.id;
      loginEl.classList.add("hidden");
      leaveButton.classList.remove("hidden");
    } else if (msg.type === "teams") {
      showTeams(msg.counts);
    } else if (msg.type === "state") {
      renderer.playerCount = msg.ships.length;
      renderer.respawnIn = msg.respawnIn;
      // A server that predates explosions omits the field.
      renderer.pushSnapshot(msg.ships, msg.asteroids, msg.shots, msg.explosions ?? [], msg.time);
    }
  });
  socket.addEventListener("close", () => {
    const wasPlaying = myId !== undefined;
    const wasJoining = pendingJoin !== undefined;
    ws = undefined;
    pendingJoin = undefined;
    if (wasPlaying || wasJoining) {
      showLogin(returningToLobby ? "" : wasPlaying ? "Disconnected from server" : "Could not connect to server");
    }
    showTeams();
    if (returningToLobby) connect();
    else reconnectTimer = window.setTimeout(connect, 2000);
    returningToLobby = false;
  });
}

connect();

function frame(): void {
  if (myId) {
    renderer.draw(myId, performance.now(), keys.has("ArrowUp") || keys.has("KeyW"));
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
