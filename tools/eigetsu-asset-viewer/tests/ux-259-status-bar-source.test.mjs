// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../src/", import.meta.url);
const read = (name) => readFile(new URL(name, root), "utf8");

test("#259 status counts are context-aware and only show geometry for a visible model preview", async () => {
  const html = await read("index.html");
  const app = await read("app.js");

  // Status bar keeps local-only and Diagnostics access.
  assert.match(html, /class="status-item status-privacy"[\s\S]*Local only/);
  assert.match(html, /id="diagnostics-button-2"[^>]*aria-controls="diagnostics-popover"[\s\S]*Diagnostics/);
  assert.match(html, /id="status-counts"[^>]*>Vertices – · Triangles –<\/span>/);

  // Centralized sync exists and gates on authoritative workspace visibility.
  assert.match(app, /function syncStatusCounts\(\)\{/);
  assert.match(app, /if\(libraryTab==="catalog"\|\|libraryTab==="folder"\)\{\s*el\.textContent="Preview not active";/);

  // Model geometry is only produced from actual model submesh data.
  assert.match(app, /if\(item\.kind==="model"\|\|item\.kind==="model-pack"\)\{[\s\S]*previewModelItem&&previewModelItem\.kind==="model"[\s\S]*Vertices "\+fmt\(vertices\)\+" · Triangles "\+fmt\(triangles\)/);

  // Non-geometry previews are explicit.
  assert.match(app, /if\(item\.kind==="texture"\)\{\s*el\.textContent="Texture preview";/);
  assert.match(app, /if\(item\.kind==="movie"\)\{\s*el\.textContent="Movie preview";/);
  assert.match(app, /el\.textContent="No geometry";/);
  assert.match(app, /if\(!item\)\{\s*el\.textContent="Vertices – · Triangles –";/);

  // show() covers empty preview and all dispatched kinds.
  assert.match(app, /const item=selected\(\);syncModelExports\(item\);if\(!item\)\{\s*showNoSelection\(\);return;\}/);
  assert.match(app, /function showNoSelection\(\)\{[\s\S]*?syncStatusCounts\(\);\n\}/);
  assert.match(app, /updateResearchFieldCounts\(\);\s*syncStatusCounts\(\);\s*\}\s*async function openFiles/);

  // Workspace switches update the status bar (covers catalog/folder/preview switching).
  assert.match(app, /if\(catalog\|\|folderView\|\|favoritesView\|\|recentView\)list\(\);else \{show\(\);focusPreview\(\);\}\s*syncStudioRoute\(\);\s*syncStatusCounts\(\);/);

  // Model/texture renderers route through the context-aware sync (stale async completion safe).
  assert.match(app, /function showModel\(item,\{keepCamera=false\}={}\)\{[\s\S]*previewModelItem=item;[\s\S]*syncStatusCounts\(\);/);
  assert.match(app, /function showTexture\(item\)\{[\s\S]*syncStatusCounts\(\);/);

  // No raw stale status-count assignments remain.
  assert.doesNotMatch(app, /\$\("status-counts"\)\.textContent=/);
});
