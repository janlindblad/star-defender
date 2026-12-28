import {
  SERVER_PORT,
  DEFAULT_TEAM,
  TEAM_COLORS,
  UPGRADE_DEFINITIONS,
  isTeamColor,
  isUpgradeAttribute,
  upgradeValue,
  type ClientMessage,
  type InputState,
  type PlayerProgression,
  type ServerMessage,
  type TeamColor,
} from "@star-defender/shared";
import { TurretAim } from "./aim";
import { Renderer } from "./render";

const canvas = document.getElementById("game") as HTMLCanvasElement;
const loginEl = document.getElementById("login") as HTMLDivElement;
const form = document.getElementById("login-form") as HTMLFormElement;
const nameInput = document.getElementById("name") as HTMLInputElement;
const teamPicker = document.getElementById("team-picker") as HTMLFieldSetElement;
const palette = document.getElementById("team") as HTMLDivElement;
const teamStatus = document.getElementById("team-status") as HTMLElement;
const leaveButton = document.getElementById("leave") as HTMLButtonElement;
const lockButton = document.getElementById("lock-pointer") as HTMLButtonElement;
const statusEl = document.getElementById("status") as HTMLDivElement;
const upgradeToggle = document.getElementById("upgrade-toggle") as HTMLButtonElement;
const upgradePanel = document.getElementById("upgrade-panel") as HTMLDivElement;
const upgradePoints = document.getElementById("upgrade-points") as HTMLSpanElement;
const upgradeStatus = document.getElementById("upgrade-status") as HTMLDivElement;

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
let playerProgression: PlayerProgression | undefined;
let upgradeMenuOpen = false;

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
const aim = new TurretAim();
let shipAngle: number | undefined;
let mouseFire = false;

function currentInput(): InputState {
  const left = keys.has("ArrowLeft") || keys.has("KeyA");
  const right = keys.has("ArrowRight") || keys.has("KeyD");
  return {
    thrust: keys.has("ArrowUp") || keys.has("KeyW"),
    turn: left === right ? 0 : left ? -1 : 1,
    fire: keys.has("Space") || mouseFire,
    aimAngle: aim.angle,
  };
}

function sendInput(): void {
  if (!ws || ws.readyState !== WebSocket.OPEN || !myId) return;
  const input = currentInput();
  if (
    lastSent &&
    lastSent.thrust === input.thrust &&
    lastSent.turn === input.turn &&
    lastSent.fire === input.fire &&
    lastSent.aimAngle === input.aimAngle
  ) {
    return;
  }
  lastSent = input;
  const msg: ClientMessage = { type: "input", ...input };
  ws.send(JSON.stringify(msg));
}

const CONTROL_KEYS = new Set([
  "ArrowUp", "ArrowLeft", "ArrowRight", "ArrowDown", "KeyW", "KeyA", "KeyD", "Space", "KeyX", "KeyZ",
]);
window.addEventListener("keydown", (e) => {
  if (e.code === "Escape" && upgradeMenuOpen) {
    setUpgradeMenuOpen(false);
    return;
  }
  if (e.code === "KeyB" && myId && playerProgression?.inBase) {
    e.preventDefault();
    if (!e.repeat) setUpgradeMenuOpen(!upgradeMenuOpen);
    return;
  }
  if (upgradeMenuOpen) return;
  if (!myId || !CONTROL_KEYS.has(e.code)) return;
  if (e.code === "Space" && e.target instanceof HTMLButtonElement) return;
  e.preventDefault();
  if (e.code === "KeyX" || e.code === "KeyZ") {
    if (e.repeat) return;
    aim.nudge(e.code === "KeyX" ? 1 : -1, shipAngle);
  } else {
    keys.add(e.code);
  }
  sendInput();
});
window.addEventListener("keyup", (e) => {
  if (!myId) return;
  keys.delete(e.code);
  sendInput();
});
window.addEventListener("blur", () => {
  keys.clear();
  mouseFire = false;
  aim.resetMotion();
  sendInput();
});

canvas.addEventListener("pointermove", (e) => {
  if (myId && !upgradeMenuOpen && e.pointerType === "mouse") aim.move(e.movementX, e.movementY, e.timeStamp);
});
canvas.addEventListener("pointerleave", () => aim.resetMotion());
canvas.addEventListener("pointerdown", (e) => {
  if (!myId || upgradeMenuOpen || e.pointerType !== "mouse" || e.button !== 0) return;
  e.preventDefault();
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  mouseFire = true;
  sendInput();
});
function releaseMouseFire(e: PointerEvent): void {
  if (mouseFire && e.pointerType === "mouse" && !(e.buttons & 1)) {
    mouseFire = false;
    sendInput();
  }
}
window.addEventListener("pointerup", releaseMouseFire);
window.addEventListener("pointercancel", releaseMouseFire);
window.addEventListener("pointermove", releaseMouseFire);

function showPointerLockError(): void {
  lockButton.textContent = "Pointer lock unavailable";
}

lockButton.addEventListener("click", () => {
  if (!myId) return;
  if (document.pointerLockElement === canvas) {
    document.exitPointerLock();
  } else {
    canvas.requestPointerLock()?.catch(showPointerLockError);
  }
});
document.addEventListener("pointerlockerror", showPointerLockError);
document.addEventListener("pointerlockchange", () => {
  aim.resetMotion();
  if (mouseFire) {
    mouseFire = false;
    sendInput();
  }
  const locked = document.pointerLockElement === canvas;
  if (locked) lockButton.blur();
  lockButton.textContent = locked ? "Unlock pointer (Esc)" : "Lock pointer";
});

function showLogin(message: string): void {
  myId = undefined;
  playerProgression = undefined;
  setUpgradeMenuOpen(false);
  lastSent = undefined;
  keys.clear();
  mouseFire = false;
  shipAngle = undefined;
  aim.angle = undefined;
  aim.resetMotion();
  if (document.pointerLockElement === canvas) document.exitPointerLock();
  renderer.reset();
  statusEl.textContent = message;
  loginEl.classList.remove("hidden");
  leaveButton.classList.add("hidden");
  lockButton.classList.add("hidden");
  teamPicker.disabled = false;
  nameInput.focus();
}

function setUpgradeMenuOpen(open: boolean): void {
  upgradeMenuOpen = open && playerProgression?.inBase === true;
  upgradePanel.classList.toggle("hidden", !upgradeMenuOpen);
  if (upgradeMenuOpen) {
    upgradeStatus.textContent = "";
    keys.clear();
    mouseFire = false;
    aim.resetMotion();
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    sendInput();
  }
}

function updateUpgradeMenu(progress: PlayerProgression): void {
  playerProgression = progress;
  upgradeToggle.classList.toggle("hidden", !progress.inBase);
  if (!progress.inBase) setUpgradeMenuOpen(false);
  upgradePoints.textContent = String(progress.skillPoints);
  for (const [attribute, definition] of Object.entries(UPGRADE_DEFINITIONS)) {
    if (!isUpgradeAttribute(attribute)) continue;
    const key = attribute;
    const rank = progress.upgrades[key];
    const value = upgradeValue(key, rank);
    const valueText = Number(value.toFixed(2)).toString();
    const row = document.querySelector<HTMLElement>(`[data-upgrade-row="${key}"]`)!;
    row.querySelector("strong")!.textContent = definition.label;
    row.querySelector<HTMLElement>(".upgrade-description")!.textContent = definition.description;
    row.querySelector<HTMLElement>(".upgrade-value")!.textContent = `${valueText} ${definition.unit}`;
    row.querySelector<HTMLElement>(".upgrade-rank")!.textContent = `Rank ${rank}`;
    const button = row.querySelector<HTMLButtonElement>("button")!;
    button.disabled = !progress.inBase || progress.skillPoints < 1;
    button.textContent = "Upgrade (1 point)";
    const refundButton = row.querySelector<HTMLButtonElement>("[data-refund]")!;
    refundButton.disabled = !progress.inBase || rank === 0;
  }
}

upgradeToggle.addEventListener("click", () => setUpgradeMenuOpen(!upgradeMenuOpen));
document.getElementById("upgrade-close")!.addEventListener("click", () => setUpgradeMenuOpen(false));
for (const button of upgradePanel.querySelectorAll<HTMLButtonElement>("[data-upgrade]")) {
  button.addEventListener("click", () => {
    const attribute = button.dataset.upgrade;
    if (!ws || ws.readyState !== WebSocket.OPEN || !isUpgradeAttribute(attribute)) return;
    const msg: ClientMessage = { type: "upgrade", attribute };
    ws.send(JSON.stringify(msg));
  });
}
for (const button of upgradePanel.querySelectorAll<HTMLButtonElement>("[data-refund]")) {
  button.addEventListener("click", () => {
    const attribute = button.dataset.refund;
    if (!ws || ws.readyState !== WebSocket.OPEN || !isUpgradeAttribute(attribute)) return;
    const msg: ClientMessage = { type: "refund", attribute };
    ws.send(JSON.stringify(msg));
  });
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
      lockButton.classList.toggle("hidden", typeof canvas.requestPointerLock !== "function");
    } else if (msg.type === "teams") {
      showTeams(msg.counts);
    } else if (msg.type === "state") {
      shipAngle = msg.ships.find((s) => s.id === myId)?.angle;
      renderer.playerCount = msg.ships.length;
      renderer.respawnIn = msg.respawnIn;
      // A server that predates explosions omits the field.
      renderer.pushSnapshot(msg.ships, msg.asteroids, msg.shots, msg.explosions ?? [], msg.time);
      updateUpgradeMenu(msg.player);
    } else if (msg.type === "upgrade-result") {
      upgradeStatus.textContent = msg.success
        ? ""
        : msg.reason === "outside-base"
          ? "Upgrades are only available inside your team base."
          : "You have no skillpoints remaining.";
    } else if (msg.type === "refund-result") {
      upgradeStatus.textContent = msg.success
        ? ""
        : msg.reason === "outside-base"
          ? "Refunds are only available inside your team base."
          : "That attribute has no ranks to refund.";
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
    if (lastSent?.aimAngle !== aim.angle) sendInput();
    renderer.draw(myId, performance.now(), keys.has("ArrowUp") || keys.has("KeyW"), aim.angle);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
