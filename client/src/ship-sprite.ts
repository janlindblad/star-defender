import { SHIP_RADIUS, TEAM_COLORS, type TeamColor } from "@star-defender/shared";
import shipSvg from "../../assets/ship.svg?raw";
import { SHIP_HULL_LENGTH, SHIP_TURRETS, SHIP_VIEWBOX, tintShipSvg, type ShipTurretId } from "./ship-svg";

/** The hull is drawn this many ship radii long (the collision circle is a bit shorter than the art). */
export const HULL_LENGTH_IN_RADII = 2.4;
/** Sprites are pre-rendered at this multiple of their world size so they stay sharp on hi-dpi screens. */
const RASTER_SCALE = 4;

const WORLD_PER_SVG_UNIT = (SHIP_RADIUS * HULL_LENGTH_IN_RADII) / SHIP_HULL_LENGTH;
/** Size in world units that a ship sprite is drawn at, centered on the ship. */
export const SHIP_SPRITE_WIDTH = SHIP_VIEWBOX.width * WORLD_PER_SVG_UNIT;
export const SHIP_SPRITE_HEIGHT = SHIP_VIEWBOX.height * WORLD_PER_SVG_UNIT;

const sprites = new Map<TeamColor, HTMLCanvasElement>();
const turretSprites = new Map<ShipTurretId, HTMLCanvasElement>();
const turretSvgs = import.meta.glob<string>("../../assets/turrets/*.svg", {
  eager: true,
  query: "?raw",
  import: "default",
});

function load(team: TeamColor): void {
  const image = new Image();
  image.onload = () => {
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(SHIP_SPRITE_WIDTH * RASTER_SCALE);
    canvas.height = Math.ceil(SHIP_SPRITE_HEIGHT * RASTER_SCALE);
    canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
    sprites.set(team, canvas);
  };
  const svg = tintShipSvg(shipSvg, TEAM_COLORS[team]);
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function loadTurret(id: ShipTurretId, svg: string): void {
  const image = new Image();
  image.onload = () => {
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(SHIP_SPRITE_WIDTH * RASTER_SCALE);
    canvas.height = Math.ceil(SHIP_SPRITE_HEIGHT * RASTER_SCALE);
    canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
    turretSprites.set(id, canvas);
  };
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

for (const team of Object.keys(TEAM_COLORS) as TeamColor[]) load(team);
for (const id of Object.keys(SHIP_TURRETS) as ShipTurretId[]) {
  const svg = turretSvgs[`../../assets/turrets/${id}.svg`];
  if (!svg) throw new Error(`Missing generated turret sprite for ${id}; run \`npm run sync-ship\`.`);
  loadTurret(id, svg);
}

/** The pre-rendered sprite for a team, or undefined while it is still loading. */
export function shipSprite(team: TeamColor): HTMLCanvasElement | undefined {
  return sprites.get(team);
}

/** The pre-rendered sprite for a turret, or undefined while it is still loading. */
export function turretSprite(id: ShipTurretId): HTMLCanvasElement | undefined {
  return turretSprites.get(id);
}
