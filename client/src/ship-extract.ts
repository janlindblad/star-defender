import { SHIP_VIEWBOX } from "./ship-svg";

/** The ship on the concept sheet is the one group with this transform. */
const SHIP_GROUP_OPEN = '<g transform="translate(176 350) scale(1 2)">';
/** A decorative ground line drawn under the ship on the sheet; not part of the ship. */
const SHEET_BASELINE = '<path d="M191 202h754"';
const DEF_ELEMENT = /<(linearGradient|radialGradient|filter|pattern|clipPath|mask)\b[^>]*\bid="([^"]+)"[\s\S]*?<\/\1>/g;

/**
 * Builds the standalone ship sprite (assets/ship.svg) from the ship on the design sheet
 * (assets/ship-concepts.svg): the ship's own group plus the style rules and gradients it uses.
 * Run `npm run sync-ship` after the design sheet changes.
 */
export function extractShipSvg(concept: string): string {
  const open = concept.indexOf(SHIP_GROUP_OPEN);
  if (open < 0) throw new Error(`ship group not found in the concept sheet (looked for ${SHIP_GROUP_OPEN})`);
  const bodyStart = open + SHIP_GROUP_OPEN.length;
  const bodyEnd = concept.indexOf("</g>", bodyStart);
  const rawBody = bodyEnd < 0 ? "" : concept.slice(bodyStart, bodyEnd);
  if (bodyEnd < 0 || rawBody.includes("<g")) throw new Error("expected the ship group to be a single un-nested <g>");
  const body = rawBody
    .split("\n")
    .filter((line) => !line.includes(SHEET_BASELINE))
    .join("\n")
    .replace(/\s+$/, "");

  const style = concept.match(/<style>[\s\S]*?<\/style>/)?.[0] ?? "";

  // Keep only the definitions the ship needs, following references between them.
  const available = [...concept.matchAll(DEF_ELEMENT)].map((m) => ({ id: m[2], text: m[0] }));
  const needed = new Set<string>();
  let scanned = "";
  let pending = `${style}\n${body}`;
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
    "  <!-- Star Defender ship sprite, generated from ship-concepts.svg by npm run sync-ship: edit the sheet, not this file.",
    "       Nose points along +x. Team colors read the CSS variable team-color; the client fills in each team's color. -->",
    "  <defs>",
    `    ${style}`,
    ...defs,
    "  </defs>",
    "",
    '  <g transform="scale(1 2)">',
    body.replace(/^\n/, ""),
    "  </g>",
    "</svg>",
    "",
  ].join("\n");
}
