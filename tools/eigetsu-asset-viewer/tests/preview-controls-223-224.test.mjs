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
  assert.ok(css.includes('.view-button[aria-pressed="true"]{color:var(--eigetsu-action-text);background:var(--action);border-color:var(--accent);'));
  // ensure no weak-only active styling remains
  assert.ok(!css.includes('.view-button[aria-pressed="true"]{color:var(--focus)}'));
});

test("#223 orbit/zoom/pan hints are bright and readable", () => {
  const css = read("src/style.css");
  assert.ok(css.includes('.view-bottom{color:var(--text);background:var(--viewer-overlay-panel-solid);border:1px solid var(--line);'));
  assert.ok(css.includes('font-weight:600;line-height:1.35;'));
});

test("#224 motion empty state is compact one-line and load shortcut is present", () => {
  const html = read("src/index.html");
  assert.ok(html.includes('<span class="motion-empty-label">No motion loaded.</span>'));
  assert.ok(html.includes('<button id="motion-load-shortcut" class="secondary" type="button">Load motion</button>'));
  const css = read("src/style.css");
  assert.ok(css.includes('.motion-empty .motion-empty-label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'));
  assert.ok(css.includes('#timeline[data-motion-available="false"] .motion-empty{display:flex;align-items:center;gap:10px;flex-wrap:nowrap;'));
});

test("#224 motion controls hide non-applicable kinds (texture/movie) but keep model flow", () => {
  const js = read("src/app.js");
  assert.ok(js.includes("const applicable=!item || animatableKind(item.kind);"));
  assert.ok(js.includes('timeline.dataset.motionApplicable=String(applicable);'));
  assert.ok(js.includes('$("motion-load-shortcut").hidden=!applicable||studioMode;'));
  const css = read("src/style.css");
  assert.ok(css.includes('#timeline[data-motion-applicable="false"]{display:none}'));
  assert.ok(css.includes('.stage:has(>#timeline[data-motion-applicable="false"])>#splitter-timeline{display:none}'));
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
