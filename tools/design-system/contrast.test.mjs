// SPDX-License-Identifier: GPL-3.0-only
// WCAG 2.2 contrast for every semantic pair that carries meaning.
import test from "node:test";
import assert from "node:assert/strict";
import {themeMaps, contrast} from "./helpers.mjs";

// [foreground, background, minimum, role]
const PAIRS = [
  ["text-primary", "surface-canvas", 4.5, "body text"],
  ["text-primary", "surface-panel", 4.5, "body text on panels"],
  ["text-secondary", "surface-canvas", 4.5, "secondary text"],
  ["text-tertiary", "surface-canvas", 4.5, "metadata text"],
  ["text-link", "surface-canvas", 4.5, "links"],
  ["text-on-chrome", "surface-chrome", 4.5, "top bar text"],
  ["chrome-muted", "surface-chrome", 4.5, "top bar navigation"],
  ["action-text", "action-fill", 4.5, "primary button label"],
  ["selected-text", "selected-fill", 4.5, "selected row"],
  ["border-control", "surface-canvas", 3, "input boundary (non-text)"],
  ["border-control", "surface-panel", 3, "input boundary on panels"],
  ["action-border", "surface-canvas", 3, "button boundary vs canvas"],
  ["focus", "surface-canvas", 3, "focus ring"],
  ["focus", "surface-panel", 3, "focus ring on panels"],
  // Composed states (13px labels, muted rows, badges on raised surfaces).
  ["accent", "selected-fill", 4.5, "accent text on a selected row"],
  ["text-secondary", "selected-fill", 4.5, "muted text on a selected row"],
  ["text-secondary", "surface-raised", 4.5, "muted text on a raised surface"],
];

// Status always carries an icon and a word; colour is supporting.
const STATUSES = ["success", "warning", "danger", "info"];

const token = (tokens, name) => tokens.get("eigetsu-" + name);

test("semantic pairs meet their WCAG threshold in both themes", async () => {
  const {first, last} = await themeMaps();
  for (const [themeName, tokens] of [["First Light", first], ["Last Light", last]]) {
    for (const [fg, bg, minimum, role] of PAIRS) {
      const foreground = token(tokens, fg), background = token(tokens, bg);
      assert.ok(foreground && background, themeName + ": missing " + fg + " or " + bg);
      const ratio = contrast(foreground, background);
      assert.ok(ratio >= minimum, themeName + ": " + role + " (" + fg + " on " + bg + ") = " + ratio.toFixed(2) + " < " + minimum);
    }
  }
});

test("tertiary text is documented as canvas-only", async () => {
  const {first, last} = await themeMaps();
  for (const [themeName, tokens] of [["First Light", first], ["Last Light", last]]) {
    assert.ok(contrast(token(tokens, "text-tertiary"), token(tokens, "surface-canvas")) >= 4.5, themeName + " tertiary/canvas");
    // On panel, raised or selected it does not reach 4.5; those combinations
    // are unsupported by contract (DESIGN-SYSTEM section 4.3).
  }
});

test("the primary action has a perceivable boundary", async () => {
  const {first, last} = await themeMaps();
  for (const [themeName, tokens] of [["First Light", first], ["Last Light", last]]) {
    const fill = token(tokens, "action-fill"), border = token(tokens, "action-border"), canvas = token(tokens, "surface-canvas");
    const fillVsCanvas = contrast(fill, canvas), borderVsFill = contrast(border, fill);
    assert.ok(fillVsCanvas >= 3 || borderVsFill >= 3,
      themeName + ": action fill/canvas " + fillVsCanvas.toFixed(2) + ", border/fill " + borderVsFill.toFixed(2));
  }
});

test("status text is readable on its own surface and on the canvas", async () => {
  const {first, last} = await themeMaps();
  for (const [themeName, tokens] of [["First Light", first], ["Last Light", last]]) {
    for (const status of STATUSES) {
      const text = token(tokens, "status-" + status + "-text");
      const surface = token(tokens, "status-" + status + "-surface");
      assert.ok(text && surface, themeName + ": missing status " + status);
      assert.ok(contrast(text, surface) >= 4.5, themeName + " " + status + " on its surface");
      assert.ok(contrast(text, token(tokens, "surface-canvas")) >= 4.5, themeName + " " + status + " on canvas");
    }
  }
});

test("First Light relationship inks stay readable on every atlas surface", async () => {
  const { first } = await themeMaps();
  const inks = ["accent-warm", "status-success-text", "status-info-text", "border-control",
    "status-warning-text", "status-danger-text", "text-primary"];
  const surfaces = ["surface-canvas", "surface-panel", "surface-raised", "surface-sunken"];
  for (const ink of inks) for (const surface of surfaces) {
    const ratio = contrast(token(first, ink), token(first, surface));
    assert.ok(ratio >= 4.5, `First Light ${ink} on ${surface} = ${ratio.toFixed(2)} < 4.5`);
  }
});

test("the five published anchors are documented as atmosphere, not a UI", async () => {
  const {first} = await themeMaps();
  const anchors = ["#74818B", "#929B9F", "#B5B0A8", "#D5C8B6", "#35424B"];
  let bodyPairs = 0;
  for (let i = 0; i < anchors.length; i++) {
    for (let j = i + 1; j < anchors.length; j++) {
      if (contrast(anchors[i], anchors[j]) >= 4.5) bodyPairs++;
    }
  }
  // Verified in the proposal: only ivory/slate and ash/slate reach 4.5.
  assert.equal(bodyPairs, 2, "Anchor sufficiency changed - update the proposal evidence");
  assert.ok(first.size > 0);
});
