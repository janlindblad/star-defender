import { SERVER_PORT, type ClientMessage, type ServerMessage } from "@star-defender/shared";

const canvas = document.getElementById("game") as HTMLCanvasElement;
const ctx = canvas.getContext("2d")!;

function resize(): void {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}
window.addEventListener("resize", resize);
resize();

const ws = new WebSocket(`ws://${location.hostname}:${SERVER_PORT}`);
ws.addEventListener("open", () => {
  const join: ClientMessage = { type: "join", name: "Player" };
  ws.send(JSON.stringify(join));
});
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data as string) as ServerMessage;
  console.log("server:", msg);
});

function frame(): void {
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#fff";
  ctx.font = "24px sans-serif";
  ctx.fillText("Star Defender", 20, 40);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
