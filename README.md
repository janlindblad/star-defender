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
(hold to fire at your shot rate). Flick the mouse or trackpad to aim the turrets without turning the ship.
Aim follows the direction of the flick, not the cursor position, then keeps that angle relative to the hull as the ship turns.
Tap **Z / J** to nudge counterclockwise or **X / K** to nudge clockwise by 2°; hold to keep rotating and steer
a missile in flight. Press **C / L** to realign the turrets with the hull.
**Lock pointer** lets you aim past the edges of the screen; **Esc** releases it.
Press **S** or **↓** (or tap **Boost**) for a forward burst, even without holding thrust. Stock boosters last
0.75 s and take 5 s to recharge after a burst. The HUD and a longer engine trail show when the boost is active.
Extra speed falls away quickly after the burst. **Boost duration** extends the burst and slows that falloff.
**Boost recharge** refills charge faster and, above the starting rank, lets you hold Boost to burst again as soon as it refills.
The on-screen flight buttons support thrust, boosting, turning, firing, switching weapons, rotating turrets and steering missiles on touch devices.
Use any mix of keyboard, mouse and buttons; several fingers can hold different buttons at once.
Open several browser tabs to see multiple players in the same world.

### Layout

The game view is always a square. The page picks whichever arrangement gives the largest square for the window
([`client/src/layout.ts`](./client/src/layout.ts)):

- **Sidebars** (wide windows): the view in the middle, and in each sidebar the info on top and a control cluster below.
- **Strip** (kept where it gives the same view as the footer, e.g. a tablet in portrait): the view fills the top; below
  it a control cluster sits in each corner with the pilot and ship info between them.
- **Footer** (phones, and near-square windows where it wins): the view on top and one compact row below it, with the
  pilot info (name, hull, armor and the base section) beside a single control cluster. It needs only about 150 px, so the view stays
  as wide as the window. The ship info (skill points, asteroid points, weapon and the upgrade / pointer lock / return
  buttons) is hidden and opens on top of everything from the **Info** button; **Esc**, the Close button or a tap
  outside it closes the panel again.

A control cluster has **Boost** and the three weapon slots on the top row, then rotate turrets /
thrust / rotate turrets, then turn / fire / turn. The base upgrade, pointer lock and return-to-lobby buttons are with the
ship info, along with the boost charge.

The pilot panel also has a **Base** section: an arrow pointing to your team's base the short way round the wrapping
world (three lengths for near, medium and far; "HOME" inside the base), and the base's shield and armor. A base losing
shield gets a mild amber warning; one losing armor gets a red flashing warning that flashes faster as armor drops and
stays on below 25% armor ([`client/src/base-status.ts`](./client/src/base-status.ts)).

The coordinates, frame rate and timing diagnostics are only shown with `?debug`, in the lower-left corner of
the view.

Players who choose the same color are teammates: their ships still collide, but do not damage one another.
Choose **Small** (4096 × 4096, 2 bases), **Medium** (6144 × 6144, 4 bases), or **Large** (8192 × 8192, 8 bases)
before launching. Each size is a separate multiplayer lobby, with bases evenly spaced across the wrap seams too.
Players join and respawn in separate,
unoccupied spots inside their own base. If all spawn spots are blocked, they wait for one to open.
Inside your own base, press **B** or use the **Upgrade** button to spend your six starting skillpoints.
Players start at rank 10 in standard attributes (including five free ranks). Hull, engine thrust, handling, top speed,
shot fire rate, shot damage, boost duration, boost speed, and boost recharge each increase by 20% of their base value per point, with no rank limit.
Laser intensity, laser range, and cannon pattern start at rank 0; laser range caps at rank 5, and cannon pattern upgrades unlock modes.
Base values have been reduced by 50%.
Use **Refund 1 point** to remove one rank from an attribute and return that skillpoint while in the base.
Each attribute also has **Spend all** to put all available skillpoints into it, and **Refund all** to return all its ranks.
Every ship carries all three weapons, but only one can fire at a time. Press **1**, **2** or **3** (or tap a weapon slot)
to switch in the base or in flight. Switching takes 0.35 s and blocks firing until it completes. The target slot is
highlighted in amber while switching, then turns green when active.
- **1 — Cannon** (default): solid shots at your shot fire rate. Upgrade **Cannon pattern** once for **Double forward**
  (a second shot about 80 ms later, even on a tap), then again for **Triple spread** (one shot on target and one at
  30° to either side). Pick any unlocked pattern in **Ship info** in base or in flight.
- **2 — Laser**: an instant, color-shifting beam that crackles while firing. It starts at 900 units of range and 11.25
  damage per second. **Laser intensity** and **Laser range** start at rank 0 and separately add 20% of their base
  value per point, up to rank 5 for range. Holding the beam steady builds up to four times its starting power over
  three seconds; moving the beam's aim or muzzle, or releasing fire, resets it. The beam deals six times its usual
  damage to hostile base shields, making it the best weapon for wearing them down. Range includes bounces. The
  beam stops at the first ship and bounces off asteroids, the IAO and hostile shields up to twice, losing 25%
  potency per bounce; it never breaks rocks.
- **3 — Missiles**: one in flight at a time, at moderate speed (plus your forward speed), steered with **Z / X** or **J / K**
  at a limited turn rate. A missile explodes on impact (or after 4 s), dealing three times your shot damage to every
  ship within reach, including yours and your teammates', and breaking nearby rocks; active base shields protect ships
  inside from blasts outside. You carry 10.

Nothing can be fired inside your own base. While there, your hull is repaired at 10% per second and your missiles are restocked.
Capturing enemy energy cores awards skill points to the team's current players.
When your base is off-screen, the edge arrow points back to it along the shortest route. The arrow pulses orange and
shows **Base under attack** after hostile hits to the base. Your viewport edges flash red when you're hit, even if armor
blocks the damage. Use **Mute sound** in **Ship info** to silence combat effects.
Destroying an ordinary asteroid with a shot awards one asteroid point to the shooter; splitting one does not.
An asteroid has a 20% chance to produce a special effect when destroyed. Of those effects, 5% create another IAO
immediately at the destroyed asteroid, 20% are all-attribute boosts, 20% permanently add 5 ranks to a random
highest-ranked eligible attribute, 20% directly create a wormhole endpoint, 20% create armor pickups, and the
remaining 15% create rotating upgrade pickups. Armor pickups restore 10 armor; any amount exceeding the current
maximum instead increases that maximum. A normal pickup lowers one random attribute rank by 1 and raises a different
rank by 2. An all-attribute pickup grants +10 temporary ranks for 10 seconds, respecting rank caps and temporarily
unlocking cannon patterns; collecting another while active refreshes the timer without stacking the bonus.
Wormholes created by asteroid destruction teleport ships, asteroids, shots, and missiles to a different endpoint while
preserving motion. An object cannot teleport again from its arrival wormhole until it has fully left that endpoint.
Only teammates can pass through an active base shield. It has 1,500 HP and regenerates from 3 to 30 HP per second,
faster at higher health; once destroyed it does not return. Behind it the station has 600 armor HP and a damage
threshold of 10, which falls by 10% per penetrating hit like ship armor. Enemies can enter the former shield area once
the shield falls, and pass through the station when its armor is gone. The base remains usable.
Each station has six cannons, with 180° outward arcs aimed 60° apart. Each cannon fires at most once per second
and targets enemy ships as they enter its square view, which extends 450 world units from the base center along each axis.
Its rounds travel at standard bullet speed and deal twice a starting player's bullet damage.

Every base has an indestructible energy core. After breaching an enemy shield and armor, approach a core and press
**E** at the **Tow (E)** prompt. Tow it into your own base and press **E** at **Deposit (E)**. A base without its own
core cannot fire its cannons or spawn players, and its lights go out until the core returns. A destroyed or disconnected towing ship drops the core at its location;
any team can tow it. Returning your own core restores your shield and armor.

The first team to store more than half of all base cores at its base wins, including its own core if it is home.
Cores being towed or left in space do not count. The match stops and announces the winner to all players; a fresh
match opens in that lobby once everyone leaves.

Each enemy core deposited grants 10 skill points to each player currently on the team, once per core per team. While
it remains deposited, it adds 20% each to maximum shield, maximum armor, and cannon damage; these bonuses stack.
Deposited cores can be stolen again once the host base is breached, removing their bonuses. A bonus does not restore
an already-destroyed shield or armor.
To change colors, use **Return to lobby** and launch again. The server status page at
`http://localhost:8080/` can create and copy a join link for any lobby and team. For example,
`?size=small&team=blue` selects Small and Blue over your saved choices.

Other scripts: `npm run build`, `npm run typecheck`, `npm test`.

## How it works

- Each world wraps: leaving one edge re-enters on the opposite side.
  The wrap seam is drawn as a red grid line in the client.
- The server ([`server/src/game.ts`](./server/src/game.ts)) is authoritative: it simulates ships at 30 Hz from the
  players' inputs and sends each player nearby ships, shots, and ordinary asteroids (plus a margin), measured across the seam.
- The arena contains roughly one randomly placed asteroid per 600×600 world-unit area (about 46 total). They rotate,
  drift slowly or remain stationary, and physically push ships back on collision.
- Boosting increases ramming impact through higher speed. Ramming can damage your ship as well as opponents.
  Upgrade **Boost speed** above its starting rank to split or break ordinary asteroids with a fast, head-on hit
  while boosting. The IAO cannot be broken.
- One asteroid is the fast, indomitable IAO. It keeps its velocity through normal collisions and collides with ships and
  ordinary asteroids at a 0.2 restitution coefficient. When two IAOs collide, one merges into the other, adding half
  its radius and half its velocity. It continually faces the closest living player, but only retargets its velocity
  toward that player after other collisions or when shot.
- Shots are glowing dots that travel for up to three seconds. Enemy ships and hostile base defenses take damage,
  while teammates and the IAO stop shots without taking damage. Ordinary asteroids split into
  two fragments
  90° apart until they are too small to split again. Once the last piece is destroyed, the original
  asteroid respawns at a clear point in a fixed pattern away from all team bases.
- Ships spawn with 30 armor HP and a damage threshold of 5. Armor pickups may increase the maximum; respawns refill
  armor to that increased maximum. Hits at or below the threshold do no damage;
  larger hits lose the threshold amount and damage armor first. Each penetrating hit lowers the threshold
  by 10%. Once armor is depleted, remaining and future damage hits the hull. The damage threshold resets on respawn.
- Add `?debug` to the client URL to show the timing diagnostics and a line from your ship to the IAO.
- The client ([`client/src/render.ts`](./client/src/render.ts)) shows a fixed square 900×900 viewport centered on the
  player's own ship, renders nearby asteroids, and interpolates between server snapshots. Shared constants and wrap math
  live in [`shared/src/world.ts`](./shared/src/world.ts).
- Ships use a team-tinted [hull sprite](./assets/ship.svg) and [separate turret sprites](./assets/turrets),
  which rotate around their mounts to follow aim. Ships collide as circles of `SHIP_RADIUS` (32).
  After editing the [design sheet](./assets/ship-concepts.svg), run `npm run sync-ship` to regenerate the sprites.
- Team bases use the top-down [station sprite](./assets/station.svg); the team-colored shield shows the actual base boundary.
  Both ships and bases have marker lights, a fixed forward spotlight, and flashlights that follow their autocannons.
- The engine builds up while thrust is held: 30% of full thrust at first, reaching 100% after 1.5 s, and fading out
  0.3 s after release ([`shared/src/throttle.ts`](./shared/src/throttle.ts)). The server scales acceleration by this
  throttle and sends it with each ship; the client draws every ship's engine flame from it, so the flame grows as the
  engine spools up.
- A destroyed ship explodes for 3 s (flash, fireball, shockwave, sparks, fragments, smoke). Shots that split or remove an
  asteroid throw out a smaller, quieter burst of rock chips and dust (1 s / 1.5 s), a shot glancing off the
  indomitable asteroid gives a brief spark, and a hard ship-asteroid hit raises a small dust puff. The server reports
  each running effect to nearby players with its kind and age for visuals and positional audio; the effects never affect ships or
  asteroids. See [`client/src/explosion.ts`](./client/src/explosion.ts) and
  [`client/src/rock-explosion.ts`](./client/src/rock-explosion.ts).
