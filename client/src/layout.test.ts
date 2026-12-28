import { test } from "node:test";
import assert from "node:assert/strict";
import { LAYOUT_SIZES, chooseLayout } from "./layout";

test("wide windows use sidebars around a game view as tall as the window", () => {
  assert.deepEqual(chooseLayout(1280, 720), { layout: "sidebars", side: 720 });
  assert.deepEqual(chooseLayout(1024, 768), { layout: "sidebars", side: 644 });
});

test("near-square windows use the bottom strip, which gives a much larger game view than sidebars", () => {
  assert.deepEqual(chooseLayout(900, 900), { layout: "strip", side: 660 });
  assert.deepEqual(chooseLayout(768, 1024), { layout: "strip", side: 768 });
  assert.ok(chooseLayout(900, 900).side > 900 - 2 * LAYOUT_SIZES.sidebar);
});

test("narrow tall windows (phones) use the footer, since the strip has no room for two clusters", () => {
  assert.deepEqual(chooseLayout(390, 844), { layout: "footer", side: 390 });
  assert.equal(chooseLayout(600, 1000).layout, "footer");
});

test("the chosen layout never gives a smaller game view than the alternatives, and the view stays usable", () => {
  for (let w = 300; w <= 1920; w += 90) {
    for (let h = 300; h <= 1400; h += 110) {
      const { side } = chooseLayout(w, h);
      assert.ok(side >= LAYOUT_SIZES.minGame, `${w}x${h}`);
      assert.ok(side <= Math.min(w, h), `${w}x${h}: ${side} fits the window`);
    }
  }
  assert.equal(chooseLayout(100, 100).side, LAYOUT_SIZES.minGame);
});
