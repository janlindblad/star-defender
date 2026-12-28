/** The `viewBox` of assets/ship.svg (x, y, width, height); the hull is centered in it. */
export const SHIP_VIEWBOX = { x: 40, y: 40, width: 930, height: 340 } as const;

/** Length of the hull from rear engines to the tip of the ram, in SVG units. */
export const SHIP_HULL_LENGTH = 842;

/** Turret pivots in the ship viewBox, after the source group's vertical scale is applied. */
export const SHIP_TURRETS = {
  "autocannon-front-top": { x: 587.5, y: 147 },
  "autocannon-front-bottom": { x: 587.5, y: 273 },
  "laser-aft-top": { x: 441, y: 120 },
  "laser-aft-bottom": { x: 441, y: 280 },
  "missile-center": { x: 479, y: 210 },
} as const;

export type ShipTurretId = keyof typeof SHIP_TURRETS;

const TEAM_COLOR_VAR = "var(--team-color, #35D1FF)";
/** `color-mix(in srgb, <team color> P%, <other color>)`, as used for the shaded team plates. */
const TEAM_COLOR_MIX = /color-mix\(in srgb, var\(--team-color, #35D1FF\) (\d+)%, (#[0-9a-fA-F]{6})\)/g;

/** Blends `color` and `other` in sRGB, `share` (0-1) of `color`; same result as CSS color-mix in srgb. */
function mixHex(color: string, share: number, other: string): string {
  const channel = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  const mixed = [0, 1, 2].map((i) => Math.round(channel(color, i) * share + channel(other, i) * (1 - share)));
  return `#${mixed.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * Returns the ship SVG painted for a team. The result has only plain colors, so it does not
 * depend on the browser supporting CSS variables or color-mix inside an SVG image.
 */
export function tintShipSvg(svg: string, color: string): string {
  return svg
    .replace(TEAM_COLOR_MIX, (_, percent: string, other: string) => mixHex(color, Number(percent) / 100, other))
    .replaceAll(TEAM_COLOR_VAR, color);
}
