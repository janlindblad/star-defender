import { randomUUID } from "node:crypto";
import { WebSocketServer, type WebSocket } from "ws";
import { SERVER_PORT, type ClientMessage, type ServerMessage } from "@star-defender/shared";

const port = Number(process.env.PORT ?? SERVER_PORT);
const wss = new WebSocketServer({ port });

function send(ws: WebSocket, msg: ServerMessage): void {
  ws.send(JSON.stringify(msg));
}

wss.on("connection", (ws) => {
  const id = randomUUID();
  send(ws, { type: "welcome", id });

  ws.on("message", (data) => {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(data.toString()) as ClientMessage;
    } catch {
      return;
    }
    console.log(`[${id}]`, msg.type);
  });
});

console.log(`Star Defender server listening on ws://localhost:${port}`);
