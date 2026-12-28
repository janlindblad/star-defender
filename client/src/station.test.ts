import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BASE_CANNON_MOUNTS, STATION_SIZE } from "@star-defender/shared";
import { stationLightsOn, unlitStationSvg } from "./station";

test("the cannon axes are 60 degrees apart and the side mounts sit on the outer platforms", () => {
  assert.equal(BASE_CANNON_MOUNTS.length, 6);
  for (const [i, { angle, x, y }] of BASE_CANNON_MOUNTS.entries()) {
    assert.ok(Math.abs(angle - (-Math.PI / 2 + i * Math.PI / 3)) < 1e-9);
    if (i === 0 || i === 3) {
      assert.ok(Math.abs(x) < 1e-9 && Math.abs(y) === 195);
    } else {
      const svgX = 256 + x * 512 / STATION_SIZE;
      const svgY = 256 + y * 512 / STATION_SIZE;
      assert.equal(Math.round(svgX), i < 3 ? 457 : 55);
      assert.equal(Math.round(svgY), i === 1 || i === 5 ? 171 : 341);
    }
  }
});

test("the unpowered station hides its lights without hiding the hull", () => {
  const svg = readFileSync(new URL("../../assets/station.svg", import.meta.url), "utf8");
  const unlit = unlitStationSvg(svg);
  assert.equal((svg.match(/class="station-light"/g) ?? []).length, 5);
  assert.ok(unlit.includes("<style>.station-light { display: none; }</style>"));
  assert.equal(unlit.replace("<style>.station-light { display: none; }</style>", ""), svg);
});

test("station lights follow core power and return when power is restored", () => {
  assert.equal(stationLightsOn(true), true);
  assert.equal(stationLightsOn(false), false);
  assert.equal(stationLightsOn(true), true);
  assert.equal(stationLightsOn(undefined), true);
});
