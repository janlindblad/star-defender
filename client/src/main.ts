import {
  SERVER_PORT,
  type ClientMessage,
  type InputState,
  type ServerMessage,
} from "@star-defender/shared";
import { Renderer } from "./render";

const canvas = document.getElementById("game") as HTMLCanvasElement;
const loginEl = document.getElementById("login") as HTMLDivElement;
const form = document.getElementById("login-form") as HTMLFormElement;
const nameInput = document.getElementById("name") as HTMLInputElement;
const statusEl = document.getElementById("status") as HTMLDivElement;

const renderer = new Renderer(canvas);
let ws: WebSocket | undefined;
let myId: string | undefined;
let lastSent: InputState | undefined;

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
  nameInput.focus();
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  if (ws) return;
  statusEl.textContent = "Connecting...";
  const scheme = location.protocol === "https:" ? "wss" : "ws";
  const socket = new WebSocket(`${scheme}://${serverAddress()}`);
  ws = socket;
  socket.addEventListener("open", () => {
    const join: ClientMessage = { type: "join", name: nameInput.value };
    socket.send(JSON.stringify(join));
  });
  socket.addEventListener("message", (ev) => {
    const msg = JSON.parse(ev.data as string) as ServerMessage;
    if (msg.type === "welcome") {
      myId = msg.id;
      loginEl.classList.add("hidden");
    } else if (msg.type === "state") {
      renderer.playerCount = msg.ships.length;
      renderer.respawnIn = msg.respawnIn;
      renderer.pushSnapshot(msg.ships);
    }
  });
  socket.addEventListener("close", () => {
    const wasPlaying = myId !== undefined;
    ws = undefined;
    showLogin(wasPlaying ? "Disconnected from server" : "Could not connect to server");
  });
});

function frame(): void {
  if (myId) renderer.draw(myId);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
