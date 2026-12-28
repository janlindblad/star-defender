import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { TEAM_COLORS } from "@star-defender/shared";
import { extractShipSvgs } from "./ship-extract";
import { SHIP_TURRETS, SHIP_VIEWBOX, tintShipSvg } from "./ship-svg";

const read = (name: string) => fs.readFileSync(new URL(`../../assets/${name}`, import.meta.url), "utf8");
const svg = read("ship.svg");

test("each team gets its own tinted ship with plain colors only", () => {
  const tinted = Object.values(TEAM_COLORS).map((color) => tintShipSvg(svg, color));
  for (const t of tinted) {
    assert.ok(!t.includes("var("), "every use of the team color variable should be replaced");
    assert.ok(!t.includes("color-mix"), "color-mix should be resolved");
  }
  assert.equal(new Set(tinted).size, tinted.length);
});

test("the team plates are shaded from the team color like color-mix in srgb", () => {
  // 68% #ff5b5b + 32% #A4A9AE, channel by channel.
  assert.ok(tintShipSvg(svg, "#ff5b5b").includes('stop-color="#e27476"'));
});

test("the sprite's declared viewBox matches the constants used to draw it", () => {
  const { x, y, width, height } = SHIP_VIEWBOX;
  assert.ok(svg.includes(`viewBox="${x} ${y} ${width} ${height}"`));
});

test("comments contain no double hyphen, which makes the SVG invalid XML and fail to load as an image", () => {
  for (const [, body] of svg.matchAll(/<!--([\s\S]*?)-->/g)) {
    assert.ok(!body.includes("--"), `invalid comment: ${body.trim().slice(0, 60)}`);
  }
});

test("assets/ship.svg is up to date with the ship on the design sheet", () => {
  const extracted = extractShipSvgs(read("ship-concepts.svg"));
  assert.equal(
    svg,
    extracted.ship,
    "ship-concepts.svg changed: run `npm run sync-ship` to update assets/ship.svg",
  );
});

test("each turret is a separate generated sprite with its declared pivot", () => {
  const extracted = extractShipSvgs(read("ship-concepts.svg"));
  assert.deepEqual(Object.keys(extracted.turrets).sort(), Object.keys(SHIP_TURRETS).sort());

  for (const [id, turret] of Object.entries(extracted.turrets)) {
    assert.deepEqual(turret.pivot, SHIP_TURRETS[id as keyof typeof SHIP_TURRETS]);
    assert.equal(
      read(`turrets/${id}.svg`),
      turret.svg,
      `ship-concepts.svg changed: run \`npm run sync-ship\` to update assets/turrets/${id}.svg`,
    );
  }
});
