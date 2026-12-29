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

test("asset library tabs fit full labels at minimum expanded desktop width with compact padding", async () => {
  const html = await read("index.html");
  const css = await read("style.css");
  const app = await read("app.js");
  // Min usable desktop width is raised to fit full tab labels.
  assert.match(app, /splitter-library"[^;]*min:280/);
  assert.match(html, /id="splitter-library"[^>]*aria-valuemin="280"/);
  // Full accessible names remain available.
  assert.match(html, /id="files-tab"[^>]*aria-label="Session files"[^>]*title="Session files"/);
  assert.match(html, /id="favorites-tab"[^>]*aria-label="Favorites"[^>]*title="Favorites"/);
  assert.match(html, /id="recent-tab"[^>]*aria-label="Recent"[^>]*title="Recent"/);
  // Full label text is present (no abbreviated-only labels).
  assert.match(html, /id="files-tab"[\s\S]*?>\s*<span class="tab-full">Session files<\/span>/);
  assert.match(html, /id="favorites-tab"[\s\S]*?>\s*<span class="tab-full">Favorites<\/span>/);
  assert.match(html, /id="recent-tab"[\s\S]*?>\s*<span class="tab-full">Recent<\/span>/);
  // Compact padding/min width and no horizontal overflow.
  assert.match(css, /\.library-tabs\{[^}]*min-width:0/);
  assert.match(css, /\.library-tabs\{[^}]*gap:2px/);
  assert.match(css, /\.library-tabs\{[^}]*padding:2px/);
  assert.match(css, /\.library-tabs button\{[^}]*min-width:0[^}]*white-space:nowrap[^}]*padding:6px 3px/);
  // No ellipsis truncation on tab labels (full labels must fit).
  assert.doesNotMatch(css, /\.library-tabs button\{[^}]*text-overflow:ellipsis/);
});

test("file subtitles wrap readably without midword truncation or horizontal scroll", async () => {
  const css = await read("style.css");
  // Desktop/default rule wraps instead of ellipsis-truncating.
  assert.match(css, /\.asset-name,\.asset-kind\{[^}]*white-space:normal[^}]*overflow-wrap:break-word/);
  assert.doesNotMatch(css, /\.asset-name,\.asset-kind\{[^}]*text-overflow:ellipsis/);
});
