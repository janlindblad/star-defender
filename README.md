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

Open the client, enter a pilot name, pick a team from the color palette and launch.
The palette shows how many players are online on each team, and your browser remembers your pilot name and team across reloads.
Controls: **W / ↑** thrust, **A / ←** and **D / →** turn, **Space** or **left mouse button** fire
(hold to shoot once per second). Flick the mouse or trackpad to aim the turrets without turning the ship.
Aim follows the direction of the flick, not the cursor position, and stays set until you aim again.
Tap **X** to nudge clockwise or **Z** to nudge counterclockwise by 2°. Until you aim, the turrets point
along the ship's heading. **Lock pointer** lets you aim past the edges of the screen; **Esc** releases it.
Open several browser tabs to see multiple players in the same world.

Players who choose the same color are teammates: their ships still collide, but do not damage one another.
The eight color-coded team bases sit at equal intervals around a ring. Players join and respawn in separate,
unoccupied spots inside their own base. If all spawn spots are blocked, they wait for one to open.
Only teammates can pass through the indestructible shield; other ships and asteroids bounce off without losing speed to the shield.
To change colors, use **Return to lobby** and launch again. The server status page at
`http://localhost:8080/` can create and copy a join link for any team; a `?team=blue`
parameter on a client URL selects that team over your saved choice (use `&team=blue` if the URL already has parameters).

Other scripts: `npm run build`, `npm run typecheck`, `npm test`.

## How it works

- The world is a 4096×4096 wrapping (toroidal) plane: leaving one edge re-enters on the opposite side.
  The wrap seam is drawn as a red grid line in the client.
- The server ([`server/src/game.ts`](./server/src/game.ts)) is authoritative: it simulates ships at 30 Hz from the
  players' inputs and sends each player nearby ships, shots, and ordinary asteroids (plus a margin), measured across the seam.
- The arena contains roughly one randomly placed asteroid per 300×300 world-unit area (about 182 total). They rotate,
  drift slowly or remain stationary, and physically push ships back on collision.
- One asteroid is the fast, indomitable IAO. It keeps its speed through collisions and collides with ships and
  asteroids at a 0.2 restitution coefficient.
- Shots are solid dots that travel for up to three seconds. Enemy ships take damage, while teammates, hostile
  base shields, and the IAO stop shots without taking damage. Ordinary asteroids split into two fragments
  90° apart until they are too small to split again. Once the last piece is destroyed, the original
  asteroid respawns at a clear point in a fixed pattern away from all team bases.
- Add `?debug` to the client URL to show the timing diagnostics and a line from your ship to the IAO.
- The client ([`client/src/render.ts`](./client/src/render.ts)) shows a fixed square 900×900 viewport centered on the
  player's own ship, renders nearby asteroids, and interpolates between server snapshots. Shared constants and wrap math
  live in [`shared/src/world.ts`](./shared/src/world.ts).
- Ships are drawn from [`assets/ship.svg`](./assets/ship.svg), tinted per team color, and collide as circles of
  `SHIP_RADIUS` (32). [`assets/ship-concepts.svg`](./assets/ship-concepts.svg) is the original design sheet.
- A destroyed ship explodes for 3 s (flash, fireball, shockwave, sparks, fragments, smoke). The server reports each
  running explosion to nearby players with its age; it is purely visual and never affects ships or asteroids.
  See [`client/src/explosion.ts`](./client/src/explosion.ts).
