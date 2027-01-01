// SPDX-License-Identifier: GPL-3.0-only
// Focused checks for #223/#224 preview controls and inspector metadata.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

test("#223 grid/cull buttons expose aria-pressed state in HTML", () => {
  const html = read("src/index.html");
  assert.match(html, /id="grid-button"[^>]*aria-pressed="false"[^>]*aria-label="Toggle grid"/);
  assert.match(html, /id="cull-button"[^>]*aria-pressed="false"[^>]*aria-label="Toggle face culling"/);
});

test("#223 app toggles grid/cull aria-pressed from actual viewport state", () => {
  const js = read("src/app.js");
  assert.ok(js.includes('$("grid-button").setAttribute("aria-pressed",String(viewport.grid))'));
  assert.ok(js.includes('$("cull-button").setAttribute("aria-pressed",String(viewport.cull))'));
  assert.ok(js.includes('$("grid-button").setAttribute("aria-pressed",String(vp.grid));'));
  assert.ok(js.includes('$("cull-button").setAttribute("aria-pressed",String(vp.cull));'));
});

test("#223 active toggle styling is clear and token-based for both themes", () => {
  const css = read("src/style.css");
  assert.match(css, /\.view-button\[aria-pressed="true"\][^{]*\{background:var\(--selected\);color:var\(--eigetsu-selected-text\)\}/);
  assert.match(css, /@media\(forced-colors:active\)\{[\s\S]*\.view-button[^{]*\[aria-pressed="true"\][^{]*\{outline:2px solid Highlight/, "pressed state survives forced colors");
  // ensure no weak-only active styling remains
  assert.ok(!css.includes('.view-button[aria-pressed="true"]{color:var(--focus)}'));
});

test("#223 orbit/zoom/pan hints are bright and readable", () => {
  const css = read("src/style.css");
  // Full-strength text on a near-opaque panel, never muted text over the scene.
  const hint = css.match(/^\.view-bottom\{([^}]*)\}/m)[1];
  assert.match(hint, /background:var\(--viewer-overlay-panel\)/);
  assert.match(hint, /font-size:12px/);
  assert.doesNotMatch(hint, /opacity|color:var\(--(?:muted|dim)\)/);
});

test("#224 motion empty state is compact one-line and load shortcut is present", () => {
  const html = read("src/index.html");
  assert.ok(html.includes('<span class="motion-empty-label">No motion loaded.</span>'));
  assert.ok(html.includes('<button id="motion-load-shortcut" class="secondary" type="button">Load motion</button>'));
  const css = read("src/style.css");
  assert.match(css, /#timeline\[data-motion-available="false"\] \.motion-empty\{display:flex;[^}]*white-space:nowrap\}/);
});

test("#224 motion controls hide non-applicable kinds (texture/movie) but keep model flow", () => {
  const js = read("src/app.js");
  assert.ok(js.includes("const applicable=!item || animatableKind(item.kind);"));
  assert.ok(js.includes('timeline.dataset.motionApplicable=String(applicable);'));
  assert.ok(js.includes('$("motion-load-shortcut").hidden=!applicable||studioMode;'));
  const css = read("src/style.css");
  const hidden = css.split("\n").find(line => line.endsWith("{display:none}") && line.includes('#timeline[data-motion-applicable="false"],')) ?? "";
  assert.ok(/\.stage:has\(>#timeline:is\(\[data-motion-applicable="false"\][^)]*\)\)>#splitter-timeline/.test(hidden), "strip and its splitter both disappear");
});

test("#224 procedural synthetic model hides nonapplicable Version/Size rows", () => {
  const js = read("src/app.js");
  assert.ok(js.includes("function details(rows){"));
  assert.ok(js.includes("if(!row) continue;"));
  assert.ok(js.includes('(item.demo && (!model.version || model.version==="Procedural")) ? null : ["Version", model.version || "Unknown"],'));
  assert.ok(js.includes('(item.demo && item.size===undefined) ? null : ["Size", item.size===undefined ? "Unknown" : size(item.size)],'));
  assert.ok(!js.includes('["Size",item.size===undefined?"Procedural":size(item.size)]')); // old model line should be gone
});

test("#224 synthetic demo texture hides nonapplicable procedural version", () => {
  const js = read("src/app.js");
  assert.ok(js.includes('(item.demo && (!item.data.version || item.data.version==="Procedural")) ? null : ["Version", item.data.version || "Unknown"],'));
});
