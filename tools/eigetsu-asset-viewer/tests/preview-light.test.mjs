// SPDX-License-Identifier: GPL-3.0-only
// Synthetic tests for the model-preview lighting controls (#160 scope).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {ModelViewport, DEFAULT_PREVIEW_LIGHT, DEFAULT_PREVIEW_GLOSS, DEFAULT_PREVIEW_POINT_LIGHT, PREVIEW_POINT_POSITION_LIMIT, PREVIEW_POINT_INTENSITY_MAX, PREVIEW_POINT_RANGE_MIN, PREVIEW_POINT_RANGE_MAX, PREVIEW_POINT_RANGE_DEFAULT, previewLightDirection, normalizePreviewLight, normalizePreviewGloss, normalizePreviewPointLight, isPreviewPointLightActive, isDefaultPreviewPointLight, resolvePreviewLighting, isDefaultNeutralLighting, PREVIEW_LIGHT_PRESET_DEFAULTS} from "../src/renderer.js";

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
  assert.deepEqual(normalizePreviewLight({ yawDeg: -90, intensity: 1.5 }), { yawDeg: -90, intensity: 1.5, preset: "neutral-studio", lightingPreset: "neutral-studio", lightPreset: "neutral-studio", studioPreset: "neutral-studio", mode: "neutral-studio", lightingMode: "neutral-studio", presetId: "neutral-studio" });
  assert.deepEqual(normalizePreviewLight({ yawDeg: "20", intensity: "0.25" }), { yawDeg: 20, intensity: 0.25, preset: "neutral-studio", lightingPreset: "neutral-studio", lightPreset: "neutral-studio", studioPreset: "neutral-studio", mode: "neutral-studio", lightingMode: "neutral-studio", presetId: "neutral-studio" });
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
  const withPreset = { yawDeg: -45, intensity: 0.5, preset: "neutral-studio", lightingPreset: "neutral-studio", lightPreset: "neutral-studio", studioPreset: "neutral-studio", mode: "neutral-studio", lightingMode: "neutral-studio", presetId: "neutral-studio" };
  assert.deepEqual(changed, withPreset);
  assert.deepEqual(vp.getPreviewLight(), withPreset);
  assert.equal(requests, 1);

  // Partial update keeps the other field (no stale reset).
  const partial = vp.setPreviewLight({ intensity: 1.25 });
  assert.deepEqual(partial, { yawDeg: -45, intensity: 1.25, preset: "neutral-studio", lightingPreset: "neutral-studio", lightPreset: "neutral-studio", studioPreset: "neutral-studio", mode: "neutral-studio", lightingMode: "neutral-studio", presetId: "neutral-studio" });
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
  assert.deepEqual(vp.getPreviewLight(), { yawDeg: 30, intensity: 0.5, preset: "neutral-studio", lightingPreset: "neutral-studio", lightPreset: "neutral-studio", studioPreset: "neutral-studio", mode: "neutral-studio", lightingMode: "neutral-studio", presetId: "neutral-studio" });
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

test("exact 66615f9 neutral default/reset lighting and shader parity", () => {
  const renderer = read("src/renderer.js");
  // Original fixed demo lighting branch restored verbatim for exact base default/reset parity.
  assert.ok(renderer.includes('if(uDemo){float l=0.43+0.50*max(dot(n,normalize(vec3(0.5,0.85,0.6))),0.0)+0.22*max(dot(n,normalize(vec3(-0.8,0.3,-0.6))),0.0);color=vec4(base.rgb*l,base.a);return;}'));
  assert.ok(renderer.includes('"if(uTextured && base.a<0.1)discard;"'), "cutout/alpha discard preserved");
  assert.ok(!renderer.includes("uDemoTint"), "no demo tint shortcut");
  assert.ok(renderer.includes('ambient=mix(vec3(0.03,0.035,0.045),vec3(0.12,0.13,0.16),0.5+0.5*n.y)*uAmbientIntensity*uAmbientTint;'));
  assert.ok(renderer.includes('uKeyColor*key*1.25+uFillColor*fill*uFillIntensity+uRimColor*rim*uRimIntensity'));

  const neutral = PREVIEW_LIGHT_PRESET_DEFAULTS["neutral-studio"];
  assert.deepEqual([...neutral.keyColor], [1, 0.97, 0.92]);
  assert.deepEqual([...neutral.fillColor], [0.55, 0.66, 0.85]);
  assert.deepEqual([...neutral.rimColor], [0.55, 0.65, 0.8]);
  assert.equal(neutral.fillIntensity, 0.38);
  assert.equal(neutral.rimIntensity, 0.25);
  assert.equal(neutral.ambientIntensity, 1);
  assert.deepEqual([...neutral.ambientTint], [1, 1, 1]);
  assert.equal(neutral.unlit, false);
  assert.equal(resolvePreviewLighting(DEFAULT_PREVIEW_LIGHT).unlit, false);

  assert.equal(isDefaultNeutralLighting(), true);
  assert.equal(isDefaultNeutralLighting(DEFAULT_PREVIEW_LIGHT), true);
  for (const patch of [
    {preset: "three-point-studio"}, {preset: "warm"}, {preset: "cool"}, {preset: "unlit"},
    {yawDeg: 10}, {intensity: 1.5}, {fillIntensity: 0.5}, {rimIntensity: 0.5},
    {ambientIntensity: 0.5}, {keyColor: [1, 1, 1]}, {ambientTint: [1, 1, 0.9]},
  ]) assert.equal(isDefaultNeutralLighting({...DEFAULT_PREVIEW_LIGHT, ...patch}), false, JSON.stringify(patch));
});

test("uDemo fixed lighting is only enabled for exact default/reset demo state", () => {
  const view = Object.create(ModelViewport.prototype), demoUniforms = [];
  const noop = () => {};
  view.gl = {COLOR_BUFFER_BIT:1, DEPTH_BUFFER_BIT:2, DEPTH_TEST:3, CULL_FACE:4,
    viewport:noop, clearColor:noop, clear:noop, enable:noop, disable:noop, useProgram:noop,
    uniformMatrix4fv:noop, uniform1i:(loc, value) => { if (loc === "uDemo") demoUniforms.push(value); },
    uniform3fv:noop, uniform1f:noop, uniform4fv:noop, uniform4f:noop, bindVertexArray:noop};
  view.canvas = {clientWidth:100, clientHeight:100, width:100, height:100};
  Object.assign(view, {grid:false, wire:false, selected:-1, meshes:[], loc:{uDemo:"uDemo"},
    previewLight:{...DEFAULT_PREVIEW_LIGHT}, box:{center:[0,0,0], scale:1},
    pan:[0,0,0], yaw:.65, pitch:.32, distance:4.25, request:() => {}});
  const original = globalThis.devicePixelRatio;
  try {
    globalThis.devicePixelRatio = 1;
    view.demoFrame = true; view.draw();                                   // exact default demo
    view.setPreviewLight({preset: "warm"}); view.draw();                   // preset on demo
    view.resetPreviewLight(); view.draw();                                // exact reset demo
    view.setPreviewLight({yawDeg: 20}); view.draw();                      // adjusted demo
    view.resetPreviewLight(); view.demoFrame = false; view.draw();         // ordinary model
  } finally {
    if (original === undefined) delete globalThis.devicePixelRatio;
    else globalThis.devicePixelRatio = original;
  }
  assert.deepEqual(demoUniforms, [1, 0, 1, 0, 0]);
});

test("matte preview gloss state is optional, clamped and reversible", () => {
  assert.equal(DEFAULT_PREVIEW_GLOSS, 1);
  assert.equal(normalizePreviewGloss(), 1);
  assert.equal(normalizePreviewGloss(null), 1);
  assert.equal(normalizePreviewGloss("nope"), 1);
  assert.equal(normalizePreviewGloss(0), 0);
  assert.equal(normalizePreviewGloss(0.35), 0.35);
  assert.equal(normalizePreviewGloss(-1), 0);
  assert.equal(normalizePreviewGloss(99), 2);

  const vp = Object.create(ModelViewport.prototype);
  vp.previewLight = { ...DEFAULT_PREVIEW_LIGHT };
  vp.previewGloss = DEFAULT_PREVIEW_GLOSS;
  let requests = 0;
  vp.request = () => { requests++; };
  assert.equal(vp.getPreviewGloss(), 1);
  vp.setPreviewGloss(0);
  assert.equal(vp.getPreviewGloss(), 0);
  assert.deepEqual(vp.getPreviewLight(), { ...DEFAULT_PREVIEW_LIGHT }, "matte does not alter light state");
  vp.setPreviewGloss(0.5);
  assert.equal(vp.getPreviewGloss(), 0.5);
  assert.equal(vp.resetPreviewGloss(), 1);
  assert.equal(vp.getPreviewGloss(), 1);
  assert.deepEqual(vp.getPreviewLight(), { ...DEFAULT_PREVIEW_LIGHT });
  assert.equal(requests, 3);
});

test("generic specular uniform preserves exact default and reaches zero for matte", () => {
  const renderer = read("src/renderer.js");
  assert.ok(renderer.includes('*0.25*uLightIntensity*uGlossIntensity;'), "generic specular scales by gloss");
  assert.ok(renderer.includes('"if(uTextured && base.a<0.1)discard;"'), "cutout alpha preserved");
  assert.ok(!renderer.includes("uRoughnessMap"), "no native material inference");

  const view = Object.create(ModelViewport.prototype), glossUniforms = [];
  const noop = () => {};
  view.gl = {COLOR_BUFFER_BIT:1, DEPTH_BUFFER_BIT:2, DEPTH_TEST:3, CULL_FACE:4,
    viewport:noop, clearColor:noop, clear:noop, enable:noop, disable:noop, useProgram:noop,
    uniformMatrix4fv:noop, uniform1i:noop, uniform3fv:noop,
    uniform1f:(loc, value) => { if (loc === "uGlossIntensity") glossUniforms.push(value); },
    uniform4fv:noop, uniform4f:noop, bindVertexArray:noop};
  view.canvas = {clientWidth:100, clientHeight:100, width:100, height:100};
  Object.assign(view, {grid:false, wire:false, selected:-1, meshes:[],
    loc:{uGlossIntensity:"uGlossIntensity"},
    previewLight:{...DEFAULT_PREVIEW_LIGHT}, previewGloss:DEFAULT_PREVIEW_GLOSS,
    box:{center:[0,0,0], scale:1}, pan:[0,0,0], yaw:.65, pitch:.32, distance:4.25, request:() => {}});
  const original = globalThis.devicePixelRatio;
  try {
    globalThis.devicePixelRatio = 1;
    view.draw();
    view.setPreviewGloss(0); view.draw();
    view.setPreviewGloss(0.25); view.draw();
    view.resetPreviewGloss(); view.draw();
  } finally {
    if (original === undefined) delete globalThis.devicePixelRatio;
    else globalThis.devicePixelRatio = original;
  }
  assert.deepEqual(glossUniforms, [1, 0, 0.25, 1]);
});

test("lighting hierarchy consolidates duplicate preset selector without collapsing distinct controls", () => {
  const html = read("src/index.html"), app = read("src/app.js");
  assert.ok(!html.includes('id="lighting-preset"'), "duplicate studio preset select removed");
  assert.ok(html.includes('id="quick-intensity-label"') && html.includes('data-light-intensity="1.5"'), "quick key intensity kept");
  assert.ok(html.includes('id="studio-preset-label"') && html.includes('data-lighting-preset="warm"'), "studio preset buttons kept");
  assert.ok(html.includes('id="light-dial"') && html.includes('id="light-ambient"'), "dial and advanced lights kept");
  assert.ok(html.includes('id="matte-preview"') && html.includes('id="gloss-intensity"'), "matte controls present");
  assert.ok(app.includes('"#lighting-popover [data-lighting-preset]'), "lighting preset handlers scoped to popover");
  assert.ok(!app.includes('$("lighting-preset")'), "no duplicate select wiring");
  // Layout preset cards use data-preset for workspace state; they must not be
  // treated as lighting presets.
  assert.match(html, /<label class="preset-card" data-preset="balanced">/);
});

test("narrow-layout CSS keeps lighting controls from overflowing", () => {
  const css = read("src/style.css");
  // The popover never grows past the canvas; it scrolls inside it instead.
  assert.match(css, /^\.viewport-popover\{[^}]*width:min\(284px,calc\(100% - 76px\)\);max-height:calc\(100% - 24px\);overflow:auto/m);
  assert.match(css, /^  \.viewport-popover\{[^}]*width:min\(284px,calc\(100% - 76px\)\);max-height:calc\(100% - 16px\)/m);
  assert.doesNotMatch(css, /\.viewport-popover\{[^}]*pointer-events:none/);
  assert.match(css, /\.light-dial\{[^}]*touch-action:none/);
});

// --- #261 remainder: movable artist preview point light -------------------

test("point light defaults are off, bounded and independent of key light state", () => {
  assert.deepEqual(DEFAULT_PREVIEW_POINT_LIGHT.position, [1.5, 1.6, 2.0]);
  assert.equal(DEFAULT_PREVIEW_POINT_LIGHT.enabled, false);
  assert.equal(DEFAULT_PREVIEW_POINT_LIGHT.intensity, 1);
  assert.deepEqual(DEFAULT_PREVIEW_POINT_LIGHT.color, [1, 1, 1]);
  assert.equal(DEFAULT_PREVIEW_POINT_LIGHT.range, 1);
  assert.equal(PREVIEW_POINT_POSITION_LIMIT, 3);
  assert.equal(PREVIEW_POINT_INTENSITY_MAX, 2);
  assert.equal(PREVIEW_POINT_RANGE_MIN, 0.2);
  assert.equal(PREVIEW_POINT_RANGE_MAX, 5);
  assert.equal(PREVIEW_POINT_RANGE_DEFAULT, 1);
  // The shipped key/fill/rim/ambient state must not gain point-light keys.
  assert.equal("pointEnabled" in DEFAULT_PREVIEW_LIGHT, false);
  assert.equal("pointPosition" in normalizePreviewLight({}), false);
  assert.deepEqual(normalizePreviewLight({ yawDeg: 12 }).pointPosition, undefined);
  // Default point state is inactive and recognized as the exact default.
  assert.equal(isPreviewPointLightActive(DEFAULT_PREVIEW_POINT_LIGHT), false);
  assert.equal(isDefaultPreviewPointLight(DEFAULT_PREVIEW_POINT_LIGHT), true);
});

test("normalizePreviewPointLight clamps, validates and falls back without stale values", () => {
  assert.deepEqual(normalizePreviewPointLight(null), {
    enabled: false, intensity: 1, position: [1.5, 1.6, 2.0], color: [1, 1, 1], range: 1,
  });
  assert.deepEqual(normalizePreviewPointLight(undefined), normalizePreviewPointLight({}));
  // enabled is strict boolean true only.
  assert.equal(normalizePreviewPointLight({ enabled: 1 }).enabled, false);
  assert.equal(normalizePreviewPointLight({ enabled: "yes" }).enabled, false);
  assert.equal(normalizePreviewPointLight({ enabled: true }).enabled, true);
  // Intensity bounded 0..2 with numeric coercion and NaN fallback.
  assert.equal(normalizePreviewPointLight({ intensity: 99 }).intensity, 2);
  assert.equal(normalizePreviewPointLight({ intensity: -4 }).intensity, 0);
  assert.equal(normalizePreviewPointLight({ intensity: "1.25" }).intensity, 1.25);
  assert.equal(normalizePreviewPointLight({ intensity: NaN }).intensity, 1);
  // Position accepts an array or x/y/z and clamps every axis to +/-3.
  assert.deepEqual(normalizePreviewPointLight({ position: [9, -9, 0.25] }).position, [3, -3, 0.25]);
  assert.deepEqual(normalizePreviewPointLight({ x: 4, y: "-4", z: "nope" }).position, [3, -3, 2.0]);
  assert.deepEqual(normalizePreviewPointLight({ position: [null, undefined, "x"] }).position, [1.5, 1.6, 2.0]);
  // Color defaults to fixed white and clamps to 0..1.
  assert.deepEqual(normalizePreviewPointLight({}).color, [1, 1, 1]);
  assert.deepEqual(normalizePreviewPointLight({ color: [0.2, 0.4, 0.6] }).color, [0.2, 0.4, 0.6]);
  assert.deepEqual(normalizePreviewPointLight({ color: [2, -1, 0.5] }).color, [1, 0, 0.5]);
  assert.deepEqual(normalizePreviewPointLight({ color: ["nope", null, undefined] }).color, [1, 1, 1]);
  assert.deepEqual(normalizePreviewPointLight({ r: 0.1, g: 0.2, b: 0.3 }).color, [0.1, 0.2, 0.3]);
  // Range defaults to 1 (exact original attenuation) and clamps to sensible bounds.
  assert.equal(normalizePreviewPointLight({}).range, 1);
  assert.equal(normalizePreviewPointLight({ range: 2.5 }).range, 2.5);
  assert.equal(normalizePreviewPointLight({ range: 99 }).range, 5);
  assert.equal(normalizePreviewPointLight({ range: 0 }).range, 0.2);
  assert.equal(normalizePreviewPointLight({ range: "nope" }).range, 1);
  assert.equal(normalizePreviewPointLight({ range: null }).range, 1);
  // Input objects/arrays are never mutated.
  const input = { enabled: true, intensity: 3, position: [9, 9, 9], color: [2, -1, 0.5], range: 99 };
  const copy = JSON.parse(JSON.stringify(input));
  normalizePreviewPointLight(input);
  assert.deepEqual(input, copy);
});

test("point light active/default predicates track enabled, intensity, color and range", () => {
  assert.equal(isPreviewPointLightActive({ enabled: true, intensity: 0 }), false);
  assert.equal(isPreviewPointLightActive({ enabled: false, intensity: 2 }), false);
  assert.equal(isPreviewPointLightActive({ enabled: true, intensity: 0.01 }), true);
  assert.equal(isDefaultPreviewPointLight({ enabled: false, intensity: 1, position: [1.5, 1.6, 2], color: [1, 1, 1], range: 1 }), true);
  assert.equal(isDefaultPreviewPointLight({ enabled: false, intensity: 0.5, position: [1.5, 1.6, 2], color: [1, 1, 1], range: 1 }), false);
  assert.equal(isDefaultPreviewPointLight({ enabled: true, intensity: 1, position: [1.5, 1.6, 2], color: [1, 1, 1], range: 1 }), false);
  assert.equal(isDefaultPreviewPointLight({ enabled: false, intensity: 1, position: [1.5, 1.6, 2.1], color: [1, 1, 1], range: 1 }), false);
  assert.equal(isDefaultPreviewPointLight({ enabled: false, intensity: 1, position: [1.5, 1.6, 2], color: [1, 0, 0], range: 1 }), false);
  assert.equal(isDefaultPreviewPointLight({ enabled: false, intensity: 1, position: [1.5, 1.6, 2], color: [1, 1, 1], range: 2 }), false);
});

test("ModelViewport point light state merges, copies and resets cleanly", () => {
  const vp = Object.create(ModelViewport.prototype);
  vp.previewPointLight = normalizePreviewPointLight(null);
  let requests = 0;
  vp.request = () => { requests++; };

  assert.deepEqual(vp.getPreviewPointLight(), { enabled: false, intensity: 1, position: [1.5, 1.6, 2.0], color: [1, 1, 1], range: 1 });
  const changed = vp.setPreviewPointLight({ enabled: true, position: [0, 0, 2], color: [1, 0.5, 0.25], range: 2 });
  assert.deepEqual(changed, { enabled: true, intensity: 1, position: [0, 0, 2], color: [1, 0.5, 0.25], range: 2 });
  assert.equal(requests, 1);
  // Partial update keeps the other fields (stable state, no stale reset).
  const partial = vp.setPreviewPointLight({ intensity: 1.5 });
  assert.deepEqual(partial, { enabled: true, intensity: 1.5, position: [0, 0, 2], color: [1, 0.5, 0.25], range: 2 });
  assert.equal(requests, 2);
  // Returned position/color are copies: mutating them must not poison viewport state.
  partial.position[0] = 99;
  partial.color[0] = 0;
  assert.deepEqual(vp.getPreviewPointLight().position, [0, 0, 2]);
  assert.deepEqual(vp.getPreviewPointLight().color, [1, 0.5, 0.25]);
  // Invalid input falls back rather than poisoning state.
  vp.setPreviewPointLight({ intensity: "nope", position: "bad", color: "bad", range: "bad" });
  assert.deepEqual(vp.getPreviewPointLight(), { enabled: true, intensity: 1, position: [1.5, 1.6, 2.0], color: [1, 1, 1], range: 1 });
  const reset = vp.resetPreviewPointLight();
  assert.deepEqual(reset, { enabled: false, intensity: 1, position: [1.5, 1.6, 2.0], color: [1, 1, 1], range: 1 });
  assert.deepEqual(vp.getPreviewPointLight(), reset);
  assert.equal(requests, 4);
});

test("point light uniforms upload and gate the exact demo branch", () => {
  const view = Object.create(ModelViewport.prototype);
  const noop = () => {};
  const demoUniforms = [], enabledUniforms = [], intensityUniforms = [], positionUniforms = [], colorUniforms = [], falloffUniforms = [];
  view.gl = {
    COLOR_BUFFER_BIT: 1, DEPTH_BUFFER_BIT: 2, DEPTH_TEST: 3, CULL_FACE: 4,
    viewport: noop, clearColor: noop, clear: noop, enable: noop, disable: noop, useProgram: noop,
    uniformMatrix4fv: noop, uniform3fv: noop, uniform4fv: noop, uniform4f: noop,
    uniform1i: (loc, value) => { if (loc === "uDemo") demoUniforms.push(value); },
    uniform1f: (loc, value) => {
      if (loc === "uPointEnabled") enabledUniforms.push(value);
      if (loc === "uPointIntensity") intensityUniforms.push(value);
      if (loc === "uPointFalloff") falloffUniforms.push(value);
    },
    uniform3f: (loc, x, y, z) => {
      if (loc === "uPointPosition") positionUniforms.push([x, y, z]);
      if (loc === "uPointColor") colorUniforms.push([x, y, z]);
    },
    bindVertexArray: noop,
  };
  view.canvas = { clientWidth: 100, clientHeight: 100, width: 100, height: 100 };
  Object.assign(view, {
    grid: false, wire: false, selected: -1, meshes: [],
    loc: { uDemo: "uDemo", uPointEnabled: "uPointEnabled", uPointPosition: "uPointPosition", uPointIntensity: "uPointIntensity", uPointColor: "uPointColor", uPointFalloff: "uPointFalloff" },
    previewLight: { ...DEFAULT_PREVIEW_LIGHT }, previewGloss: 1,
    previewPointLight: normalizePreviewPointLight(null),
    box: { center: [0, 0, 0], scale: 1 }, pan: [0, 0, 0], yaw: 0.65, pitch: 0.32, distance: 4.25,
    request: () => {},
  });
  const original = globalThis.devicePixelRatio;
  try {
    globalThis.devicePixelRatio = 1;
    view.demoFrame = true;
    view.draw();                                              // default off -> exact demo branch
    view.setPreviewPointLight({ enabled: true, intensity: 1.5, position: [1, 2, 3], color: [1, 0.25, 0], range: 2 });
    view.draw();                                              // active -> common path + uniforms
    view.setPreviewPointLight({ intensity: 0 });
    view.draw();                                              // zero intensity -> inactive again
    view.resetPreviewPointLight();
    view.draw();                                              // reset -> exact demo branch
  } finally {
    if (original === undefined) delete globalThis.devicePixelRatio;
    else globalThis.devicePixelRatio = original;
  }
  assert.deepEqual(demoUniforms, [1, 0, 1, 1], "uDemo only for exact default lighting with inactive point");
  assert.deepEqual(enabledUniforms, [0, 1, 0, 0]);
  assert.deepEqual(intensityUniforms, [1, 1.5, 0, 1]);
  assert.deepEqual(positionUniforms, [[1.5, 1.6, 2], [1, 2, 3], [1, 2, 3], [1.5, 1.6, 2]]);
  assert.deepEqual(colorUniforms, [[1, 1, 1], [1, 0.25, 0], [1, 0.25, 0], [1, 1, 1]]);
  // Default range 1 preserves the original fixed attenuation coefficient (0.35). Range 2 => 0.35/4.
  assert.ok(Math.abs(falloffUniforms[0] - 0.35) < 1e-9, "default falloff preserves original 0.35");
  assert.ok(Math.abs(falloffUniforms[1] - 0.0875) < 1e-9, "range 2 maps to 0.35/4");
  assert.ok(Math.abs(falloffUniforms[3] - 0.35) < 1e-9, "reset restores original 0.35");
});

test("point light shader is gated, bounded and shares the vertex space", () => {
  const renderer = read("src/renderer.js");
  assert.ok(renderer.includes("uniform float uPointEnabled; uniform vec3 uPointPosition; uniform float uPointIntensity; uniform vec3 uPointColor; uniform float uPointFalloff;"), "point uniforms declared");
  assert.ok(renderer.includes("if(uPointEnabled>0.5){"), "point block gated by enabled uniform");
  const unlitReturn = renderer.indexOf("if(uUnlit>0.5){color=base;return;}");
  const pointBlock = renderer.indexOf("if(uPointEnabled>0.5){");
  assert.ok(unlitReturn > -1 && pointBlock > unlitReturn, "Unlit/Texture Inspection preset returns before the point light");
  assert.ok(renderer.includes("vec3 toPoint=uPointPosition-vPosition;"), "point position uses the same normalized space as vPosition");
  assert.ok(renderer.includes("1.0/(1.0+uPointFalloff*pointDistance*pointDistance)"), "distance attenuation uses bounded falloff uniform");
  assert.ok(renderer.includes("light+=uPointColor*pointDiffuse;"), "point diffuse uses configurable color");
  assert.ok(renderer.includes("spec+=uPointColor*pow("), "point specular uses configurable color");
  // The shipped rig lines must remain verbatim.
  assert.ok(renderer.includes("vec3 light=ambient+(uKeyColor*key*1.25+uFillColor*fill*uFillIntensity+uRimColor*rim*uRimIntensity)*uLightIntensity;"));
  assert.ok(renderer.includes("*0.25*uLightIntensity*uGlossIntensity;"));
  assert.ok(renderer.includes('if(uDemo){float l=0.43+0.50*max(dot(n,normalize(vec3(0.5,0.85,0.6))),0.0)+0.22*max(dot(n,normalize(vec3(-0.8,0.3,-0.6))),0.0);color=vec4(base.rgb*l,base.a);return;}'));
});

test("point light controls are labelled, bounded, disabled by default and reset/persisted", () => {
  const html = read("src/index.html"), app = read("src/app.js"), css = read("src/style.css");
  // Markup and accessible names.
  assert.ok(html.includes('id="point-light-enabled"'), "enable checkbox");
  assert.ok(html.includes('<label class="point-light-toggle" for="point-light-enabled">') && html.includes("Movable artist point light"), "toggle label");
  assert.match(html, /id="point-light-intensity"[^>]*min="0"[^>]*max="200"[^>]*disabled/);
  assert.match(html, /id="point-light-color"[^>]*type="color"[^>]*value="#ffffff"[^>]*disabled/);
  assert.match(html, /id="point-light-range"[^>]*min="0.2"[^>]*max="5"[^>]*step="0.1"[^>]*value="1.0"[^>]*disabled/);
  for (const axis of ["x", "y", "z"]) {
    assert.match(html, new RegExp('id="point-light-' + axis + '"[^>]*min="-3"[^>]*max="3"[^>]*step="0.1"[^>]*disabled'), axis + " bounded disabled slider");
    assert.ok(html.includes('id="point-light-' + axis + '-value"'), axis + " value output");
  }
  assert.ok(html.includes('id="point-light-fields"') && html.includes('role="group"'), "grouped fields");
  assert.match(html, /not an? (reconstruction of an )?in-game light and not native shader fidelity/, "artist-only / no fidelity claim");
  assert.match(html, /Preview only/, "preview-only label");
  // Wiring: persistence key, startup restore, reset removal and listeners.
  assert.ok(app.includes('"eigetsu-preview-point-light"'), "separate persistence key");
  assert.ok(app.includes("viewport.setPreviewPointLight(persistedPreviewPointLight)"), "restored on viewport creation");
  assert.ok(app.includes('localStorage.removeItem("eigetsu-preview-point-light")'), "reset removes point key");
  assert.ok(app.includes('$("point-light-enabled")') && app.includes('$("point-light-intensity")') && app.includes('"point-light-"+pointAxis'), "controls wired");
  assert.ok(app.includes('$("point-light-color")') && app.includes('$("point-light-range")'), "color/range controls wired");
  assert.ok(app.includes("function syncPreviewPointLightUI"), "UI sync exists");
  // Styling keeps axes compact and gives a clear disabled treatment.
  assert.match(css, /\.point-axis input\{[^}]*min-width:0/, "axis range compact");
  assert.ok(css.includes(".point-light-fields.is-disabled"), "disabled visual state");
  assert.ok(/\.point-light-note\{/.test(css), "note style present");
});
