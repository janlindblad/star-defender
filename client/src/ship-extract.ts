import { SHIP_VIEWBOX } from "./ship-svg";

/** The ship on the concept sheet is the one group with this transform. */
const SHIP_GROUP_OPEN = '<g transform="translate(176 350) scale(1 2)">';
/** A decorative ground line drawn under the ship on the sheet; not part of the ship. */
const SHEET_BASELINE = '<path d="M191 202h754"';
const DEF_ELEMENT = /<(linearGradient|radialGradient|filter|pattern|clipPath|mask)\b[^>]*\bid="([^"]+)"[\s\S]*?<\/\1>/g;
const GROUP_TAG = /<\/?g\b[^>]*>/g;
const TURRET_GROUP =
  /<g data-turret="([^"]+)" data-pivot-x="([\d.-]+)" data-pivot-y="([\d.-]+)">([\s\S]*?)<\/g>/g;

export interface ExtractedTurret {
  pivot: { x: number; y: number };
  svg: string;
}

export interface ExtractedShip {
  ship: string;
  turrets: Record<string, ExtractedTurret>;
}

/**
 * Builds the standalone hull and turret sprites from the ship on the design sheet. Turret pivots
 * use coordinates in the output viewBox, after the ship group's vertical scale is applied.
 */
export function extractShipSvgs(concept: string): ExtractedShip {
  const open = concept.indexOf(SHIP_GROUP_OPEN);
  if (open < 0) throw new Error(`ship group not found in the concept sheet (looked for ${SHIP_GROUP_OPEN})`);
  const bodyStart = open + SHIP_GROUP_OPEN.length;
  let depth = 1;
  let bodyEnd = -1;
  for (const match of concept.slice(bodyStart).matchAll(GROUP_TAG)) {
    if (match[0].startsWith("</")) depth--;
    else depth++;
    if (depth === 0) {
      bodyEnd = bodyStart + (match.index ?? 0);
      break;
    }
  }
  const rawBody = bodyEnd < 0 ? "" : concept.slice(bodyStart, bodyEnd);
  if (bodyEnd < 0) throw new Error("ship group is not closed");

  const turretMatches = [...rawBody.matchAll(TURRET_GROUP)];
  if (turretMatches.length === 0) throw new Error("no turret groups found in the ship");
  const body = rawBody
    .replace(TURRET_GROUP, "")
    .split("\n")
    .filter((line) => !line.includes(SHEET_BASELINE))
    .join("\n")
    .replace(/\s+$/, "");
  if (body.includes("<g")) throw new Error("expected turret groups to be the only nested ship groups");

  const style = concept.match(/<style>[\s\S]*?<\/style>/)?.[0] ?? "";

  const available = [...concept.matchAll(DEF_ELEMENT)].map((m) => ({ id: m[2], text: m[0] }));
  const makeSvg = (elements: string): string => {
    const needed = new Set<string>();
    let scanned = "";
    let pending = `${style}\n${elements}`;
    while (pending !== scanned) {
      scanned = pending;
      for (const [, id] of scanned.matchAll(/url\(#([^)]+)\)/g)) {
        const def = available.find((d) => d.id === id);
        if (def && !needed.has(id)) {
          needed.add(id);
          pending += `\n${def.text}`;
        }
      }
    }
    const defs = available.filter((d) => needed.has(d.id)).map((d) => `    ${d.text}`);

    const { x, y, width, height } = SHIP_VIEWBOX;
    return [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${x} ${y} ${width} ${height}" fill="none">`,
      "  <!-- Generated from ship-concepts.svg by npm run sync-ship. -->",
      "  <defs>",
      `    ${style}`,
      ...defs,
      "  </defs>",
      "",
      '  <g transform="scale(1 2)">',
      elements.replace(/[ \t]+$/gm, "").replace(/^\n/, "").replace(/\s+$/, ""),
      "  </g>",
      "</svg>",
      "",
    ].join("\n");
  };

  const turrets: Record<string, ExtractedTurret> = {};
  for (const [, id, pivotX, pivotY, elements] of turretMatches) {
    if (turrets[id]) throw new Error(`duplicate turret id: ${id}`);
    turrets[id] = {
      pivot: { x: Number(pivotX), y: Number(pivotY) },
      svg: makeSvg(elements),
    };
  }

  return { ship: makeSvg(body), turrets };
}

export function extractShipSvg(concept: string): string {
  return extractShipSvgs(concept).ship;
}
