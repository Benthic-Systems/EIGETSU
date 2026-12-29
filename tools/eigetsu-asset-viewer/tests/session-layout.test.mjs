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
  assert.match(css, /\.asset-row-wrap:hover:not\(\.is-current\),\.asset-row-wrap:focus-within:not\(\.is-current\)\{[^}]*background:var\(--panel-raised\)/);
  // The inner row button must not paint a partial hover background.
  assert.match(css, /\.asset-row-wrap>\.asset-row:hover\{[^}]*background:transparent/);
  // Selected orange outline remains on the wrap.
  assert.match(css, /\.asset-row-wrap\.is-current\{[^}]*border:1px solid var\(--accent\)/);
  // X stays inside the visual box and is revealed on hover/focus/keyboard.
  assert.match(css, /\.asset-row-wrap>\.session-remove\{[^}]*margin-inline-end:5px/);
  assert.match(css, /\.asset-row-wrap:hover \.session-remove,\.asset-row-wrap:focus-within \.session-remove\{opacity:1\}/);
  assert.match(css, /\.session-remove:focus-visible\{[^}]*opacity:1/);
  // Removal is separate from row selection and keyboard undo remains wired.
  assert.match(app, /remove\.addEventListener\("click",event=>\{event\.stopPropagation\(\);removeSessionItem\(item\.id\);\}\);/);
  assert.match(app, /undoSessionRemoval/);
  assert.match(app, /Undo removal of/);
});

test("asset library tabs stay compact and non-overflowing at narrow widths", async () => {
  const html = await read("index.html");
  const css = await read("style.css");
  const app = await read("app.js");
  // Min usable desktop width is raised to 224px.
  assert.match(app, /splitter-library"[^;]*min:224/);
  assert.match(html, /id="splitter-library"[^>]*aria-valuemin="224"/);
  // Full accessible names remain available.
  assert.match(html, /id="files-tab"[^>]*aria-label="Session files"[^>]*title="Session files"/);
  assert.match(html, /id="favorites-tab"[^>]*aria-label="Favorites"[^>]*title="Favorites"/);
  assert.match(html, /id="recent-tab"[^>]*aria-label="Recent"[^>]*title="Recent"/);
  // No mid-word wrapping / no horizontal overflow: ellipsis + nowrap + min-width:0.
  assert.match(css, /\.library-tabs\{[^}]*min-width:0[^}]*overflow:hidden/);
  assert.match(css, /\.library-tabs button\{[^}]*min-width:0[^}]*white-space:nowrap[^}]*overflow:hidden[^}]*text-overflow:ellipsis/);
  // Grid layout still uses minmax(0,1fr) so columns can shrink.
  assert.match(css, /\.library-tabs\{[^}]*grid-template-columns:repeat\(3,minmax\(0,1fr\)\)[^}]*\}/);
});
