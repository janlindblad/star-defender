import {
  BASE_ARMOR_MAX,
  BASE_SHIELD_MAX,
  SERVER_PORT,
  CANNON_MODES,
  CANNON_MODE_LABELS,
  DEFAULT_TEAM,
  DEFAULT_GAME_SIZE,
  MAX_ARMOR,
  MISSILE_CAPACITY,
  TEAM_COLORS,
  UPGRADE_DEFINITIONS,
  UPGRADE_MAX_RANKS,
  WEAPON_DEFINITIONS,
  WEAPON_SLOTS,
  WORLDS,
  isCannonMode,
  isGameSize,
  isTeamColor,
  isUpgradeAttribute,
  upgradeValue,
  type BaseState,
  type ClientMessage,
  type GameSize,
  type InputState,
  type PlayerProgression,
  type ShipState,
  type ServerMessage,
  type TeamColor,
  type WeaponType,
} from "@star-defender/shared";
import { TurretAim } from "./aim";
import { canInteractWithCore } from "./core";
import { BaseAlertTracker, baseBearing } from "./base-status";
import { GameAudio } from "./audio";
import { HoldTracker } from "./hold-tracker";
import { watchLayout } from "./layout";
import { Renderer, hpColor } from "./render";
import { mountTouchControls, showHeldControls } from "./touch-controls";

const canvas = document.getElementById("game") as HTMLCanvasElement;
const appEl = document.getElementById("app") as HTMLElement;
const infoToggle = document.getElementById("info-toggle") as HTMLButtonElement;
const infoClose = document.getElementById("info-close") as HTMLButtonElement;
const infoRight = document.getElementById("info-right") as HTMLElement;
watchLayout(appEl, ({ layout }) => {
  if (layout !== "footer") setInfoOverlayOpen(false);
});
const loginEl = document.getElementById("login") as HTMLDivElement;
const form = document.getElementById("login-form") as HTMLFormElement;
const nameInput = document.getElementById("name") as HTMLInputElement;
const teamPicker = document.getElementById("team-picker") as HTMLFieldSetElement;
const sizePicker = document.getElementById("game-size") as HTMLSelectElement;
const palette = document.getElementById("team") as HTMLDivElement;
const teamStatus = document.getElementById("team-status") as HTMLElement;
const leaveButton = document.getElementById("leave") as HTMLButtonElement;
const matchResult = document.getElementById("match-result") as HTMLDialogElement;
const winnerTitle = document.getElementById("winner") as HTMLElement;
const matchReturn = document.getElementById("match-return") as HTMLButtonElement;
const lockButton = document.getElementById("lock-pointer") as HTMLButtonElement;
const statusEl = document.getElementById("status") as HTMLDivElement;
const upgradeToggle = document.getElementById("upgrade-toggle") as HTMLButtonElement;
const upgradePanel = document.getElementById("upgrade-panel") as HTMLDivElement;
const upgradePoints = document.getElementById("upgrade-points") as HTMLSpanElement;
const upgradeStatus = document.getElementById("upgrade-status") as HTMLDivElement;
const infoName = document.getElementById("info-name") as HTMLElement;
const infoTeam = document.getElementById("info-team") as HTMLElement;
const infoHp = document.getElementById("info-hp") as HTMLElement;
const infoPoints = document.getElementById("info-points") as HTMLElement;
const infoWeapon = document.getElementById("info-weapon") as HTMLElement;
const cannonModeControl = document.getElementById("cannon-mode-control") as HTMLLabelElement;
const cannonMode = document.getElementById("cannon-mode") as HTMLSelectElement;
const muteButton = document.getElementById("mute") as HTMLButtonElement;
const audio = new GameAudio();
for (const mode of CANNON_MODES) cannonMode.add(new Option(CANNON_MODE_LABELS[mode], mode));
const infoBoost = document.getElementById("info-boost") as HTMLElement;
const infoAsteroidPoints = document.getElementById("info-asteroid-points") as HTMLElement;
const infoAttributeBoost = document.getElementById("info-attribute-boost") as HTMLElement;
const hpBar = document.getElementById("hp-bar") as HTMLElement;
const hpFill = document.getElementById("hp-fill") as HTMLElement;
const armorBar = document.getElementById("armor-bar") as HTMLElement;
const armorFill = document.getElementById("armor-fill") as HTMLElement;
const infoArmor = document.getElementById("info-armor") as HTMLElement;
const infoArmorThreshold = document.getElementById("info-armor-threshold") as HTMLElement;
const baseInfo = document.getElementById("base-info") as HTMLElement;
const baseArrow = document.getElementById("base-arrow") as unknown as SVGSVGElement;
const baseArrowRotor = document.getElementById("base-arrow-rotor") as unknown as SVGGElement;
const baseArrowShaft = document.getElementById("base-arrow-shaft") as unknown as SVGLineElement;
const baseArrowHead = document.getElementById("base-arrow-head") as unknown as SVGPolygonElement;
const baseHome = document.getElementById("base-home") as unknown as SVGTextElement;
const baseShieldFill = document.getElementById("base-shield-fill") as HTMLElement;
const baseShieldBar = document.getElementById("base-shield-bar") as HTMLElement;
const baseShield = document.getElementById("base-shield") as HTMLElement;
const baseArmorFill = document.getElementById("base-armor-fill") as HTMLElement;
const baseArmorBar = document.getElementById("base-armor-bar") as HTMLElement;
const baseArmor = document.getElementById("base-armor") as HTMLElement;
const baseAlertText = document.getElementById("base-alert") as HTMLElement;

/** Holding an aim key turns the turret continuously after the initial 2° nudge. */
const AIM_HOLD_DELAY_MS = 150;
const AIM_HOLD_RATE = Math.PI / 2; // rad/s

const NAME_KEY = "star-defender.pilot-name";
const TEAM_KEY = "star-defender.team";
const SIZE_KEY = "star-defender.size";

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
const linkSize = url.searchParams.get("size");
const savedTeam = readPreference(TEAM_KEY);
const savedSize = readPreference(SIZE_KEY);
const invitedSize = isGameSize(linkSize) ? linkSize : linkSize === null && isTeamColor(linkTeam) ? DEFAULT_GAME_SIZE : undefined;
let selectedSize = invitedSize ?? (isGameSize(savedSize) ? savedSize : DEFAULT_GAME_SIZE);
const invitedTeam = isTeamColor(linkTeam) && WORLDS[selectedSize].bases.some(({ team }) => team === linkTeam) ? linkTeam : undefined;
let selectedTeam = invitedTeam ?? (isTeamColor(savedTeam) ? savedTeam : DEFAULT_TEAM);
sizePicker.value = selectedSize;
nameInput.value = (readPreference(NAME_KEY) ?? "").slice(0, nameInput.maxLength);
nameInput.addEventListener("input", () => savePreference(NAME_KEY, nameInput.value));

// Apply an invite once so later reloads honor manually chosen preferences.
if (linkSize !== null && !isGameSize(linkSize)) {
  statusEl.textContent = "Unknown game size in link. Please choose a size.";
} else if (linkTeam !== null && !invitedTeam) {
  statusEl.textContent = "That team is not available in this game size.";
} else if (linkSize !== null || linkTeam !== null) {
  const savedInviteSize = !invitedSize || savePreference(SIZE_KEY, invitedSize);
  const savedInviteTeam = !invitedTeam || savePreference(TEAM_KEY, invitedTeam);
  if (savedInviteSize && savedInviteTeam) {
    url.searchParams.delete("size");
    url.searchParams.delete("team");
    history.replaceState(history.state, "", url);
  }
}

const teamCards = new Map<TeamColor, { label: HTMLLabelElement; radio: HTMLInputElement; count: HTMLSpanElement }>();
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
  teamCards.set(team, { label, radio, count });
  card.append(swatch, name, count);
  label.append(radio, card);
  palette.append(label);
}

const lobbyCounts = new Map<GameSize, Partial<Record<TeamColor, number>>>();

function teamForSize(): TeamColor {
  const { bases } = WORLDS[selectedSize];
  return bases.some((base) => base.team === selectedTeam) ? selectedTeam : bases[0].team;
}

function showTeams(): void {
  const counts = lobbyCounts.get(selectedSize);
  const checkedTeam = teamForSize();
  const { bases } = WORLDS[selectedSize];
  teamStatus.textContent = counts ? "Players currently in game" : "Team activity unavailable; reconnecting...";
  for (const [team, { label, radio, count }] of teamCards) {
    radio.disabled = !bases.some((base) => base.team === team);
    label.classList.toggle("hidden", radio.disabled);
    radio.checked = team === checkedTeam;
    const online = counts?.[team] ?? 0;
    count.textContent = !counts ? "Unknown" : online === 0 ? "Inactive" : `${online} online`;
    count.classList.toggle("active", online > 0);
  }
}

sizePicker.addEventListener("change", () => {
  if (!isGameSize(sizePicker.value)) return;
  selectedSize = sizePicker.value;
  savePreference(SIZE_KEY, selectedSize);
  showTeams();
});
showTeams();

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
/** Which on-screen buttons are held (the same controls exist on both sidebars). */
const holds = new HoldTracker();
const aim = new TurretAim();
/** Turret rotation speed while an on-screen aim button is held. */
const AIM_BUTTON_RATE = 1.6; // rad/s
const AIM_SEND_INTERVAL = 1 / 30; // s; keeps held rotation at the server tick rate
let shipAngle: number | undefined;
let mouseFire = false;
const CLOCKWISE_KEYS = ["KeyX", "KeyK"];
const COUNTERCLOCKWISE_KEYS = ["KeyZ", "KeyJ"];
const BOOST_KEYS = ["KeyS", "ArrowDown"];
const aimKeyDownAt = new Map<string, number>();
let lastFrame: number | undefined;

function aimTurn(): -1 | 0 | 1 {
  const clockwise = holds.isHeld("aimRight") || CLOCKWISE_KEYS.some((key) => aimKeyDownAt.has(key));
  const counterclockwise = holds.isHeld("aimLeft") || COUNTERCLOCKWISE_KEYS.some((key) => aimKeyDownAt.has(key));
  return clockwise === counterclockwise ? 0 : clockwise ? 1 : -1;
}

function currentInput(): InputState {
  const left = keys.has("ArrowLeft") || keys.has("KeyA") || holds.isHeld("left");
  const right = keys.has("ArrowRight") || keys.has("KeyD") || holds.isHeld("right");
  return {
    thrust: keys.has("ArrowUp") || keys.has("KeyW") || holds.isHeld("thrust"),
    boost: BOOST_KEYS.some((key) => keys.has(key)) || holds.isHeld("boost"),
    turn: left === right ? 0 : left ? -1 : 1,
    fire: keys.has("Space") || mouseFire || holds.isHeld("fire"),
    aimOffset: aim.offset,
    steer: aimTurn(),
  };
}

function sendInput(): void {
  if (!ws || ws.readyState !== WebSocket.OPEN || !myId || matchResult.open) return;
  const input = currentInput();
  if (
    lastSent &&
    lastSent.thrust === input.thrust &&
    lastSent.boost === input.boost &&
    lastSent.turn === input.turn &&
    lastSent.fire === input.fire &&
    lastSent.aimOffset === input.aimOffset &&
    lastSent.steer === input.steer
  ) {
    return;
  }
  lastSent = input;
  const msg: ClientMessage = { type: "input", ...input };
  ws.send(JSON.stringify(msg));
}

function selectWeapon(weapon: WeaponType): void {
  if (!myId || ws?.readyState !== WebSocket.OPEN) return;
  const msg: ClientMessage = { type: "weapon", weapon };
  ws.send(JSON.stringify(msg));
}

const weaponButtons = mountTouchControls(document.querySelectorAll<HTMLElement>(".touch-mount"), holds, () => {
  showHeldControls(holds);
  sendInput();
}, selectWeapon);

/** In the compact footer layout the ship info is hidden and opens on top of the game from the Info button. */
function setInfoOverlayOpen(open: boolean): void {
  const isOpen = open && appEl.dataset.layout === "footer";
  if (infoRight.classList.contains("open") === isOpen) return;
  infoRight.classList.toggle("open", isOpen);
  infoToggle.setAttribute("aria-expanded", String(isOpen));
  if (isOpen) {
    keys.clear();
    mouseFire = false;
    releaseOnScreenControls();
    sendInput();
  }
}

infoToggle.addEventListener("click", () => setInfoOverlayOpen(!infoRight.classList.contains("open")));
infoClose.addEventListener("click", () => setInfoOverlayOpen(false));
// Tapping the dimmed area around the info, or any of its action buttons, closes it.
infoRight.addEventListener("click", (e) => {
  if (e.target === infoRight || (e.target instanceof HTMLButtonElement && e.target.closest("#flight-controls"))) {
    setInfoOverlayOpen(false);
  }
});

function releaseOnScreenControls(): void {
  holds.clear();
  showHeldControls(holds);
}

const CONTROL_KEYS = new Set([
  "ArrowUp", "ArrowLeft", "ArrowRight", "KeyW", "KeyA", "KeyD", "Space", "KeyC", "KeyL",
  ...BOOST_KEYS,
  ...CLOCKWISE_KEYS, ...COUNTERCLOCKWISE_KEYS,
]);
const WEAPON_KEYS = new Map(WEAPON_SLOTS.map((weapon, index) => [String(index + 1), weapon]));
window.addEventListener("keydown", (e) => {
  if (matchResult.open) return;
  if (e.code === "Escape" && infoRight.classList.contains("open")) {
    setInfoOverlayOpen(false);
    return;
  }
  if (e.code === "Escape" && upgradeMenuOpen) {
    setUpgradeMenuOpen(false);
    return;
  }
  if (e.code === "KeyE") {
    const editable = e.target instanceof HTMLElement &&
      !!e.target.closest("input, textarea, select, [contenteditable]:not([contenteditable='false'])");
    if (canInteractWithCore({
      playing: !!myId && ws?.readyState === WebSocket.OPEN,
      overlayOpen: upgradeMenuOpen || infoRight.classList.contains("open"),
      repeat: e.repeat,
      modified: e.ctrlKey || e.altKey || e.metaKey,
      editable,
    })) {
      e.preventDefault();
      const msg: ClientMessage = { type: "core-interact" };
      ws!.send(JSON.stringify(msg));
    }
    return;
  }
  if (e.target instanceof HTMLSelectElement) return;
  if (e.code === "KeyB" && myId && playerProgression?.inBase) {
    e.preventDefault();
    if (!e.repeat) setUpgradeMenuOpen(!upgradeMenuOpen);
    return;
  }
  const weapon = WEAPON_KEYS.get(e.key);
  if (myId && weapon && !e.ctrlKey && !e.altKey && !e.metaKey) {
    e.preventDefault();
    if (!e.repeat) selectWeapon(weapon);
    return;
  }
  if (upgradeMenuOpen) return;
  if (!myId || !CONTROL_KEYS.has(e.code)) return;
  if (e.code === "Space" && e.target instanceof HTMLButtonElement) return;
  e.preventDefault();
  if (e.code === "KeyC" || e.code === "KeyL") {
    if (e.repeat) return;
    aim.reset();
  } else if (CLOCKWISE_KEYS.includes(e.code) || COUNTERCLOCKWISE_KEYS.includes(e.code)) {
    if (e.repeat || aimKeyDownAt.has(e.code)) return;
    const previousTurn = aimTurn();
    aimKeyDownAt.set(e.code, performance.now());
    const turn = aimTurn();
    if (turn !== 0 && turn !== previousTurn) aim.nudge(turn);
  } else {
    keys.add(e.code);
  }
  sendInput();
});
window.addEventListener("keyup", (e) => {
  if (!myId) return;
  keys.delete(e.code);
  aimKeyDownAt.delete(e.code);
  sendInput();
});
window.addEventListener("blur", () => {
  keys.clear();
  aimKeyDownAt.clear();
  releaseOnScreenControls();
  mouseFire = false;
  aim.resetMotion();
  sendInput();
});

canvas.addEventListener("pointermove", (e) => {
  if (myId && !upgradeMenuOpen && e.pointerType === "mouse" && shipAngle !== undefined) {
    aim.move(e.movementX, e.movementY, e.timeStamp, shipAngle);
  }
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
  if (matchResult.open) matchResult.close();
  setUpgradeMenuOpen(false);
  lastSent = undefined;
  keys.clear();
  aimKeyDownAt.clear();
  releaseOnScreenControls();
  setInfoOverlayOpen(false);
  mouseFire = false;
  shipAngle = undefined;
  aim.reset();
  if (document.pointerLockElement === canvas) document.exitPointerLock();
  renderer.reset();
  audio.stopLaser();
  statusEl.textContent = message;
  loginEl.classList.remove("hidden");
  leaveButton.classList.add("hidden");
  lockButton.classList.add("hidden");
  showPilotInfo(undefined);
  showWeapon(undefined, false);
  teamPicker.disabled = false;
  sizePicker.disabled = false;
  nameInput.focus();
}

function setUpgradeMenuOpen(open: boolean): void {
  upgradeMenuOpen = open && playerProgression?.inBase === true;
  upgradePanel.classList.toggle("hidden", !upgradeMenuOpen);
  if (upgradeMenuOpen) {
    upgradeStatus.textContent = "";
    keys.clear();
    aimKeyDownAt.clear();
    releaseOnScreenControls();
    mouseFire = false;
    aim.resetMotion();
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    sendInput();
  }
}

/** The light player info in the side panels: pilot, team, hit points, armor and points. */
function showPilotInfo(me: ShipState | undefined): void {
  infoName.textContent = me?.name ?? "-";
  infoTeam.textContent = me ? me.team : "";
  infoTeam.style.color = me ? TEAM_COLORS[me.team] : "";
  infoName.style.color = me ? TEAM_COLORS[me.team] : "";
  infoHp.textContent = me ? `${me.hp} / ${me.maxHp}` : "-";
  const fraction = me ? Math.max(0, Math.min(1, me.hp / me.maxHp)) : 0;
  hpFill.style.width = `${fraction * 100}%`;
  hpFill.style.backgroundColor = me ? hpColor(me.hp, me.maxHp) : "";
  hpBar.setAttribute("aria-valuenow", me ? String(me.hp) : "0");
  hpBar.setAttribute("aria-valuemax", me ? String(me.maxHp) : "0");
  const maxArmor = me?.maxArmor ?? MAX_ARMOR;
  const armor = me ? Math.max(0, Math.min(maxArmor, me.armor)) : 0;
  infoArmor.textContent = me ? `${Number(armor.toFixed(1))} / ${maxArmor}` : "-";
  infoArmorThreshold.textContent = me ? Number(me.armorThreshold.toFixed(2)).toString() : "-";
  armorFill.style.width = `${(armor / maxArmor) * 100}%`;
  armorBar.setAttribute("aria-valuenow", String(Number(armor.toFixed(1))));
  armorBar.setAttribute("aria-valuemax", String(maxArmor));
  if (!me) {
    infoPoints.textContent = "-";
    infoBoost.textContent = "-";
    infoAsteroidPoints.textContent = "-";
    infoAttributeBoost.textContent = "-";
  }
}

/** Half-length of the arrow shaft per distance band, in the 64-unit arrow box. */
const ARROW_HALF_LENGTH = { near: 12, medium: 21, far: 29 } as const;
const BASE_ALERT_TEXT = { none: "", shield: "Shields under attack", armor: "BASE ARMOR HIT", critical: "BASE CRITICAL" } as const;
const baseAlerts = new BaseAlertTracker(BASE_SHIELD_MAX, BASE_ARMOR_MAX);

/** Direction and rough distance to the home base, its shield and armor, and warnings when it is being hit. */
function showBaseInfo(me: ShipState | undefined, bases: BaseState[], nowMs: number): void {
  const base = me ? bases.find((entry) => entry.team === me.team) : undefined;
  const bearing = me ? baseBearing(me.pos, me.team, selectedSize) : undefined;
  const color = me ? TEAM_COLORS[me.team] : "";
  baseArrow.style.color = color;
  baseArrowRotor.style.display = bearing && bearing.band !== "home" ? "" : "none";
  baseHome.style.display = bearing?.band === "home" ? "" : "none";
  if (bearing && bearing.band !== "home") {
    const half = ARROW_HALF_LENGTH[bearing.band];
    baseArrowRotor.setAttribute("transform", `rotate(${((bearing.angle * 180) / Math.PI).toFixed(1)})`);
    baseArrowShaft.setAttribute("x1", String(-half));
    baseArrowShaft.setAttribute("x2", String(half - 8));
    baseArrowHead.setAttribute("points", `${half},0 ${half - 14},-9 ${half - 14},9`);
  }
  const maxShield = base?.maxShield ?? BASE_SHIELD_MAX;
  const maxArmor = base?.maxArmor ?? BASE_ARMOR_MAX;
  const shield = base ? Math.max(0, Math.min(maxShield, base.shield)) : 0;
  const armor = base ? Math.max(0, Math.min(maxArmor, base.armor)) : 0;
  baseShield.textContent = base ? `${Math.round(shield)} / ${maxShield}` : "-";
  baseArmor.textContent = base ? `${Math.round(armor)} / ${maxArmor}` : "-";
  baseShieldFill.style.width = `${(shield / maxShield) * 100}%`;
  baseArmorFill.style.width = `${(armor / maxArmor) * 100}%`;
  baseShieldBar.setAttribute("aria-valuenow", String(Math.round(shield)));
  baseShieldBar.setAttribute("aria-valuemax", String(maxShield));
  baseArmorBar.setAttribute("aria-valuenow", String(Math.round(armor)));
  baseArmorBar.setAttribute("aria-valuemax", String(maxArmor));
  const alert = baseAlerts.update(base, nowMs);
  if (baseInfo.dataset.alert !== alert.level) baseInfo.dataset.alert = alert.level;
  if (alert.flashMs) baseInfo.style.setProperty("--flash", `${alert.flashMs}ms`);
  const text = BASE_ALERT_TEXT[alert.level];
  if (baseAlertText.textContent !== text) baseAlertText.textContent = text;
}

function showWeapon(progress: PlayerProgression | undefined, alive: boolean): void {
  const pending = progress?.pendingWeapon;
  const pattern = progress
    ? Math.min(
      progress.upgrades.cannonPattern + (progress.allAttributesBoostRemaining > 0 ? 10 : 0),
      UPGRADE_MAX_RANKS.cannonPattern ?? Infinity,
    )
    : 0;
  cannonModeControl.classList.toggle("hidden", !progress || pattern === 0);
  cannonMode.disabled = !alive;
  for (let i = 0; i < cannonMode.options.length; i++) {
    cannonMode.options[i].disabled = i > pattern;
  }
  const mode = progress?.cannonMode ?? "single";
  if (cannonMode.value !== mode) cannonMode.value = mode;
  for (const { weapon, button } of weaponButtons) {
    button.disabled = !alive;
    button.setAttribute("aria-pressed", String(alive && !pending && progress?.weapon === weapon));
    button.classList.toggle("switching", alive && pending === weapon);
  }
  let status: string;
  if (!progress || !alive) {
    status = progress ? "Offline" : "-";
  } else if (pending) {
    status = `Switching to ${WEAPON_DEFINITIONS[pending].label}...`;
  } else {
    const label = WEAPON_DEFINITIONS[progress.weapon].label;
    const ammo = progress.weapon === "missile" ? ` ${progress.missiles}/${MISSILE_CAPACITY}` : "";
    const activePattern = progress.weapon === "cannon" && mode !== "single" ? `: ${CANNON_MODE_LABELS[mode]}` : "";
    status = `${label}${ammo}${activePattern}${progress.inBase ? " (offline)" : ""}`;
  }
  if (infoWeapon.textContent !== status) infoWeapon.textContent = status;
}

function updateUpgradeMenu(progress: PlayerProgression, boosting: boolean): void {
  playerProgression = progress;
  infoPoints.textContent = String(progress.skillPoints);
  infoAsteroidPoints.textContent = String(progress.asteroidPoints);
  infoAttributeBoost.textContent = progress.allAttributesBoostRemaining > 0
    ? `${progress.allAttributesBoostRemaining.toFixed(1)}s`
    : "Inactive";
  const charge = Math.floor(progress.boostCharge * 100);
  infoBoost.textContent = boosting ? `Boosting (${charge}%)` : progress.boostCharge === 1 ? "Ready" : `${charge}%`;
  upgradeToggle.classList.toggle("hidden", !progress.inBase);
  if (!progress.inBase) setUpgradeMenuOpen(false);
  upgradePoints.textContent = String(progress.skillPoints);
  for (const [attribute, definition] of Object.entries(UPGRADE_DEFINITIONS)) {
    if (!isUpgradeAttribute(attribute)) continue;
    const key = attribute;
    const rank = progress.upgrades[key];
    const value = upgradeValue(key, rank);
    const valueText = Number(value.toFixed(2)).toString();
    const maxed = rank >= (UPGRADE_MAX_RANKS[key] ?? Infinity);
    const row = document.querySelector<HTMLElement>(`[data-upgrade-row="${key}"]`)!;
    row.querySelector("strong")!.textContent = definition.label;
    row.querySelector<HTMLElement>(".upgrade-description")!.textContent = definition.description;
    row.querySelector<HTMLElement>(".upgrade-value")!.textContent = key === "cannonPattern"
      ? CANNON_MODE_LABELS[CANNON_MODES[rank]]
      : `${valueText} ${definition.unit}`;
    row.querySelector<HTMLElement>(".upgrade-rank")!.textContent = `Rank ${rank}`;
    const button = row.querySelector<HTMLButtonElement>("button")!;
    button.disabled = !progress.inBase || progress.skillPoints < 1 || maxed;
    button.textContent = maxed ? "Max rank" : key === "cannonPattern"
      ? `Unlock ${CANNON_MODE_LABELS[CANNON_MODES[rank + 1]]} (1 point)`
      : "Upgrade (1 point)";
    const upgradeAllButton = row.querySelector<HTMLButtonElement>("[data-upgrade-all]");
    if (upgradeAllButton) {
      upgradeAllButton.disabled = !progress.inBase || progress.skillPoints < 1 || maxed;
      upgradeAllButton.textContent = `Spend all (${progress.skillPoints})`;
    }
    const refundButton = row.querySelector<HTMLButtonElement>("[data-refund]")!;
    refundButton.disabled = !progress.inBase || rank === 0;
    const refundAllButton = row.querySelector<HTMLButtonElement>("[data-refund-all]");
    if (refundAllButton) {
      refundAllButton.disabled = !progress.inBase || rank === 0;
      refundAllButton.textContent = `Refund all (${rank})`;
    }
  }
}

cannonMode.addEventListener("change", () => {
  const mode = cannonMode.value;
  if (!ws || ws.readyState !== WebSocket.OPEN || !isCannonMode(mode)) return;
  const msg: ClientMessage = { type: "cannon-mode", mode };
  ws.send(JSON.stringify(msg));
});
muteButton.addEventListener("click", () => {
  const muted = muteButton.getAttribute("aria-pressed") !== "true";
  muteButton.setAttribute("aria-pressed", String(muted));
  audio.setMuted(muted);
});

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
for (const button of upgradePanel.querySelectorAll<HTMLButtonElement>("[data-upgrade-all]")) {
  button.addEventListener("click", () => {
    const attribute = button.dataset.upgradeAll;
    if (!ws || ws.readyState !== WebSocket.OPEN || !isUpgradeAttribute(attribute)) return;
    const msg: ClientMessage = { type: "upgrade-all", attribute };
    ws.send(JSON.stringify(msg));
  });
}
for (const button of upgradePanel.querySelectorAll<HTMLButtonElement>("[data-refund-all]")) {
  button.addEventListener("click", () => {
    const attribute = button.dataset.refundAll;
    if (!ws || ws.readyState !== WebSocket.OPEN || !isUpgradeAttribute(attribute)) return;
    const msg: ClientMessage = { type: "refund-all", attribute };
    ws.send(JSON.stringify(msg));
  });
}

function returnToLobby(): void {
  if (ws) {
    returningToLobby = true;
    ws.close();
  }
}

leaveButton.addEventListener("click", returnToLobby);
matchReturn.addEventListener("click", returnToLobby);
matchResult.addEventListener("cancel", (e) => e.preventDefault());

form.addEventListener("submit", (e) => {
  e.preventDefault();
  if (pendingJoin || myId) return;
  audio.unlock();
  pendingJoin = { type: "join", name: nameInput.value, team: teamForSize(), size: selectedSize };
  savePreference(NAME_KEY, pendingJoin.name);
  statusEl.textContent = "Connecting...";
  teamPicker.disabled = true;
  sizePicker.disabled = true;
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
      selectedSize = msg.size;
      renderer.world = WORLDS[msg.size];
      loginEl.classList.add("hidden");
      leaveButton.classList.remove("hidden");
      lockButton.classList.toggle("hidden", typeof canvas.requestPointerLock !== "function");
    } else if (msg.type === "teams") {
      lobbyCounts.set(msg.size, msg.counts);
      if (msg.size === selectedSize) showTeams();
    } else if (msg.type === "join-rejected") {
      pendingJoin = undefined;
      showLogin(msg.reason === "match-ended"
        ? "That match ended. Try again once its players return to the lobby, or choose another game size."
        : "That team is not available in this game size.");
    } else if (msg.type === "state") {
      const me = msg.ships.find((s) => s.id === myId);
      const now = performance.now();
      if (me) {
        audio.update(me.pos, msg.weaponFires ?? [], msg.beams ?? [], msg.explosions ?? [], renderer.world.size);
        if (playerProgression && msg.player.hits > playerProgression.hits) {
          renderer.flashHit(now);
          audio.playerHit();
        }
      }
      shipAngle = me?.angle;
      showPilotInfo(me);
      showBaseInfo(me, msg.bases ?? [], performance.now());
      showWeapon(msg.player, !!me && me.hp > 0);
      renderer.playerCount = msg.ships.length;
      renderer.respawnIn = msg.respawnIn;
      renderer.basePowered = msg.bases?.find((base) => base.team === me?.team)?.powered;
      renderer.coreAction = msg.coreAction;
      // A server that predates explosions omits the field.
      renderer.pushSnapshot(
        msg.ships,
        msg.asteroids,
        msg.upgradeDrops ?? [],
        msg.shots,
        msg.explosions ?? [],
        msg.time,
        now,
        msg.missiles ?? [],
        msg.beams ?? [],
        msg.bases ?? [],
        msg.cores ?? [],
        msg.wormholes ?? [],
      );
      updateUpgradeMenu(msg.player, me?.boosting === true);
      if (msg.winningTeam) {
        winnerTitle.textContent = `${msg.winningTeam.toUpperCase()} TEAM WINS`;
        winnerTitle.style.color = TEAM_COLORS[msg.winningTeam];
        setUpgradeMenuOpen(false);
        setInfoOverlayOpen(false);
        if (document.pointerLockElement === canvas) document.exitPointerLock();
        audio.stopLaser();
        matchResult.showModal();
      }
    } else if (msg.type === "upgrade-result") {
      upgradeStatus.textContent = msg.success
        ? ""
        : msg.reason === "outside-base"
          ? "Upgrades are only available inside your team base."
          : msg.reason === "max-rank"
            ? "That upgrade is already at max rank."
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
    lobbyCounts.clear();
    showTeams();
    if (returningToLobby) connect();
    else reconnectTimer = window.setTimeout(connect, 2000);
    returningToLobby = false;
  });
}

connect();

let aimHeldTime = 0;

function frame(now: number): void {
  const elapsed = lastFrame === undefined ? 0 : Math.min(now - lastFrame, 100) / 1000;
  lastFrame = now;
  const turn = aimTurn();
  if (myId) {
    const touchAim = turn !== 0 && holds.isHeld(turn === 1 ? "aimRight" : "aimLeft");
    if (touchAim) {
      aimHeldTime += elapsed;
      if (aimHeldTime >= AIM_SEND_INTERVAL) {
        aim.rotate(turn * AIM_BUTTON_RATE * aimHeldTime);
        aimHeldTime = 0;
      }
    } else {
      aimHeldTime = 0;
      if (turn !== 0) {
        const activeKeys = turn === 1 ? CLOCKWISE_KEYS : COUNTERCLOCKWISE_KEYS;
        const downAt = Math.min(...activeKeys.map((key) => aimKeyDownAt.get(key) ?? Infinity));
        const held = Math.min(elapsed, Math.max(0, now - downAt - AIM_HOLD_DELAY_MS) / 1000);
        if (held > 0) aim.rotate(turn * AIM_HOLD_RATE * held);
      }
    }
    if (lastSent?.aimOffset !== aim.offset) sendInput();
    renderer.draw(myId, now, aim.offset);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
