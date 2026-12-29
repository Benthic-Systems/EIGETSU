// SPDX-License-Identifier: GPL-3.0-only
// Synthetic tests for the model-preview lighting controls (#160 scope).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {ModelViewport, DEFAULT_PREVIEW_LIGHT, previewLightDirection, normalizePreviewLight} from "../src/renderer.js";

const root = path.resolve(import.meta.dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const close = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

test("preview light defaults match the original key direction", () => {
  assert.equal(DEFAULT_PREVIEW_LIGHT.intensity, 1);
  assert.ok(Number.isFinite(DEFAULT_PREVIEW_LIGHT.yawDeg));
  // Original key direction was normalize(vec3(0.45,0.82,0.55)).
  const original = [0.45, 0.82, 0.55];
  const len = Math.hypot(...original);
  const expected = original.map((v) => v / len);
  const actual = previewLightDirection(DEFAULT_PREVIEW_LIGHT.yawDeg);
  assert.ok(close(actual[0], expected[0], 1e-3), "x");
  assert.ok(close(actual[1], expected[1], 1e-3), "y");
  assert.ok(close(actual[2], expected[2], 1e-3), "z");
  assert.ok(close(Math.hypot(...actual), 1, 1e-6), "normalized");
});

test("normalizePreviewLight clamps and falls back without stale values", () => {
  assert.deepEqual(normalizePreviewLight(), { ...DEFAULT_PREVIEW_LIGHT });
  assert.deepEqual(normalizePreviewLight({ yawDeg: -90, intensity: 1.5 }), { yawDeg: -90, intensity: 1.5 });
  assert.deepEqual(normalizePreviewLight({ yawDeg: "20", intensity: "0.25" }), { yawDeg: 20, intensity: 0.25 });
  assert.deepEqual(normalizePreviewLight({ yawDeg: NaN, intensity: Infinity }).yawDeg, DEFAULT_PREVIEW_LIGHT.yawDeg);
  assert.equal(normalizePreviewLight({ intensity: 99 }).intensity, 2);
  assert.equal(normalizePreviewLight({ intensity: -1 }).intensity, 0);
  // Null/undefined inputs mean "default", not numeric zero.
  assert.deepEqual(normalizePreviewLight({ yawDeg: null, intensity: null }), { ...DEFAULT_PREVIEW_LIGHT });
  assert.deepEqual(normalizePreviewLight({ yawDeg: undefined, intensity: undefined }), { ...DEFAULT_PREVIEW_LIGHT });
  assert.deepEqual(normalizePreviewLight(null), { ...DEFAULT_PREVIEW_LIGHT });
});

test("ModelViewport preview light state changes and resets cleanly", () => {
  const vp = Object.create(ModelViewport.prototype);
  vp.previewLight = { ...DEFAULT_PREVIEW_LIGHT };
  let requests = 0;
  vp.request = () => { requests++; };

  assert.deepEqual(vp.getPreviewLight(), { ...DEFAULT_PREVIEW_LIGHT });

  const changed = vp.setPreviewLight({ yawDeg: -45, intensity: 0.5 });
  assert.deepEqual(changed, { yawDeg: -45, intensity: 0.5 });
  assert.deepEqual(vp.getPreviewLight(), { yawDeg: -45, intensity: 0.5 });
  assert.equal(requests, 1);

  // Partial update keeps the other field (no stale reset).
  const partial = vp.setPreviewLight({ intensity: 1.25 });
  assert.deepEqual(partial, { yawDeg: -45, intensity: 1.25 });
  assert.equal(requests, 2);

  const reset = vp.resetPreviewLight();
  assert.deepEqual(reset, { ...DEFAULT_PREVIEW_LIGHT });
  assert.deepEqual(vp.getPreviewLight(), { ...DEFAULT_PREVIEW_LIGHT });
  assert.equal(requests, 3);

  // Invalid input does not poison state.
  vp.setPreviewLight({ yawDeg: "nope", intensity: NaN });
  assert.deepEqual(vp.getPreviewLight(), { ...DEFAULT_PREVIEW_LIGHT });

  // Null input is treated as default/no-op, not numeric zero.
  vp.setPreviewLight({ yawDeg: 30, intensity: 0.5 });
  vp.setPreviewLight(null);
  assert.deepEqual(vp.getPreviewLight(), { yawDeg: 30, intensity: 0.5 });
  vp.resetPreviewLight();
});

test("viewport appearance popovers are compact, labelled, and isolated from Inspector", () => {
  const html = read("src/index.html");
  for (const id of ["background-popover-toggle", "background-popover", "viewport-custom-color", "viewport-custom-hex", "viewport-background-reset", "lighting-popover-toggle", "lighting-popover", "light-dial", "light-direction-number", "light-intensity", "light-reset"]) assert.ok(html.includes(`id="${id}"`), id);
  assert.match(html, /aria-expanded="false" aria-controls="background-popover"/);
  assert.match(html, /aria-expanded="false" aria-controls="lighting-popover"/);
  assert.match(html, /role="slider"[^>]*aria-label="Model-relative light direction"/);
  assert.match(html, /type="color"/);
  assert.match(html, /type="number" min="0" max="255"/);
  assert.match(html, /Viewer display only/);
  const viewportStart = html.indexOf('id="viewport"');
  const previewPanelStart = html.indexOf('id="preview-panel"');
  assert.ok(previewPanelStart > -1 && viewportStart > previewPanelStart);
  const stageStart = html.indexOf('id="stage-placement"');
  assert.ok(stageStart > viewportStart);
  assert.ok(html.indexOf('id="light-dial"') > viewportStart && html.indexOf('id="light-dial"') < stageStart);
});

test("narrow-layout CSS keeps lighting controls from overflowing", () => {
  const css = read("src/style.css");
  assert.match(css, /\.viewport-popover\{[^}]*pointer-events:auto/);
  assert.ok(css.includes(".viewport-popover{top:54px;right:10px}"));
  assert.match(css, /\.light-dial\{[^}]*touch-action:none/);
});
