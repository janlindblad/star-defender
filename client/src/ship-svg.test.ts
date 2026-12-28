import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { TEAM_COLORS } from "@star-defender/shared";
import { SHIP_VIEWBOX, tintShipSvg } from "./ship-svg";

const svg = fs.readFileSync(new URL("../../assets/ship.svg", import.meta.url), "utf8");

test("every team color gets its own tinted ship", () => {
  for (const color of Object.values(TEAM_COLORS)) {
    const tinted = tintShipSvg(svg, color);
    assert.ok(tinted.includes(`fill: ${color}`), `${color} missing from the tinted ship`);
    assert.ok(!tinted.includes("var(--team-color"), "placeholder should be replaced");
  }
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
