// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../src/", import.meta.url);
const read = (name) => readFile(new URL(name, root), "utf8");

test("session file rows highlight the whole row on hover/focus without breaking selection", async () => {
  const css = await read("style.css");
  const app = await read("app.js");
  // Hover/focus highlight spans the whole row wrap (including the X).
  assert.match(css, /\.asset-row-wrap:hover\{background:var\(--hover\)\}/);
  // The inner row button must not paint a partial hover background.
  assert.match(css, /\.asset-row-wrap:hover>\.asset-row\{background:none\}/);
  // The selected fill covers the wrap too, and comes after hover so hover cannot hide it.
  assert.match(css, /\.asset-row-wrap\.is-current\{background:var\(--selected\)/);
  assert.match(css, /\.asset-row-wrap\.is-current>\.asset-row\{background:none\}/);
  assert.ok(css.indexOf(".asset-row-wrap.is-current{background") > css.indexOf(".asset-row-wrap:hover{background"));
  // X stays inside the visual box and is revealed on hover/focus/keyboard.
  assert.match(css, /\.session-remove[^{]*\{[^}]*margin-inline-end:5px/);
  assert.match(css, /\.asset-row-wrap:is\(:hover,:focus-within\) \.session-remove\{opacity:1\}/);
  // Touch has no hover, so the button is always visible there.
  assert.match(css, /@media\(pointer:coarse\),\(hover:none\)\{[^@]*\.session-remove\{opacity:1\}/);
  // Removal is separate from row selection and keyboard undo remains wired.
  assert.match(app, /remove\.addEventListener\("click",event=>\{event\.stopPropagation\(\);removeSessionItem\(item\.id\);\}\);/);
  assert.match(app, /undoSessionRemoval/);
  assert.match(app, /Undo removal of/);
});

test("asset library tabs fit full labels at minimum expanded desktop width with compact padding", async () => {
  const html = await read("index.html");
  const css = await read("style.css");
  const app = await read("app.js");
  // Min usable desktop width is raised to fit full tab labels.
  // session-layout.browser.mjs measures the labels at this width.
  assert.match(app, /PANEL_LIMITS=\{library:\[260,420\]/);
  assert.match(app, /splitter-library"[^;]*min:PANEL_LIMITS\.library\[0\]/);
  assert.match(html, /id="splitter-library"[^>]*aria-valuemin="260"/);
  // Full accessible names remain available.
  assert.match(html, /id="files-tab"[^>]*aria-label="Session files"[^>]*title="Session files"/);
  assert.match(html, /id="favorites-tab"[^>]*aria-label="Favorites"[^>]*title="Favorites"/);
  assert.match(html, /id="recent-tab"[^>]*aria-label="Recent"[^>]*title="Recent"/);
  // Full label text is present (no abbreviated-only labels).
  assert.match(html, /id="files-tab"[\s\S]*?>\s*<span class="tab-full">Session files<\/span>/);
  assert.match(html, /id="favorites-tab"[\s\S]*?>\s*<span class="tab-full">Favorites<\/span>/);
  assert.match(html, /id="recent-tab"[\s\S]*?>\s*<span class="tab-full">Recent<\/span>/);
  // Readable tabs on one line with no horizontal overflow.
  assert.match(css, /\.library-tabs,\.inspector-tabs\{[^}]*min-width:0/);
  assert.match(css, /\.library-tabs button,\.inspector-tabs button\{[^}]*font-size:13px;white-space:nowrap/);
  // No ellipsis truncation on tab labels (full labels must fit).
  assert.doesNotMatch(css, /\.library-tabs button[^{]*\{[^}]*text-overflow:ellipsis/);
});

test("file subtitles wrap readably without midword truncation or horizontal scroll", async () => {
  const css = await read("style.css");
  // Desktop/default rule wraps instead of ellipsis-truncating.
  for (const rule of [/^\.asset-name\{([^}]*)\}/m, /^\.asset-kind,[^{]*\{([^}]*)\}/m]) {
    const body = css.match(rule)[1];
    assert.match(body, /overflow-wrap:anywhere/);
    assert.doesNotMatch(body, /text-overflow|white-space:nowrap/);
  }
});
