/** The `viewBox` of assets/ship.svg (x, y, width, height); the hull is centered in it. */
export const SHIP_VIEWBOX = { x: 40, y: 40, width: 930, height: 340 } as const;

/** Length of the hull from rear engines to the tip of the ram, in SVG units. */
export const SHIP_HULL_LENGTH = 842;

const TEAM_COLOR_VAR = "var(--team-color, #35D1FF)";

/** Returns the ship SVG with its team-color panels painted in `color`. */
export function tintShipSvg(svg: string, color: string): string {
  return svg.replace(TEAM_COLOR_VAR, color);
}
