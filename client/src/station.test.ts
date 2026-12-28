import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stationLightsOn, unlitStationSvg } from "./station";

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
