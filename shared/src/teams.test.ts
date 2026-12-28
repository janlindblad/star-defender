import { test } from "node:test";
import assert from "node:assert/strict";
import { isTeamColor, TEAM_COLORS } from "./teams";

test("the palette has distinct colors and accepts only its own team names", () => {
  const teams = Object.entries(TEAM_COLORS);
  assert.ok(teams.length >= 8);
  assert.equal(new Set(teams.map(([, color]) => color)).size, teams.length);
  for (const [team] of teams) assert.ok(isTeamColor(team));
  assert.equal(isTeamColor("toString"), false);
  assert.equal(isTeamColor("ultraviolet"), false);
  assert.equal(isTeamColor(null), false);
});
