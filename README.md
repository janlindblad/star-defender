# Star Defender

A client/server multiplayer space game written in TypeScript.

## Structure

| Directory | Description |
|-----------|-------------|
| [`shared/`](./shared) | Types and protocol definitions used by both client and server |
| [`server/`](./server) | Authoritative game server (Node.js + WebSocket) |
| [`client/`](./client) | Browser game client (Vite + Canvas) |

The repository is an npm workspaces monorepo.

## Getting started

```sh
npm install
npm run dev:server   # starts the game server on ws://localhost:8080
npm run dev:client   # starts the client dev server on http://localhost:5173
```

Other scripts: `npm run build`, `npm run typecheck`.
