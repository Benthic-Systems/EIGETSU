// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const html = readFileSync(new URL("../src/index.html", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");

test("catalog has a clear selectable category filter with labels", () => {
  assert.match(html, /id="filter-category"/);
  assert.match(html, /<label[^>]*>Category<select id="filter-category">/);
  for (const value of ["models", "movies", "textures", "other-supported"]) {
    assert.match(html, new RegExp(`option value="${value}"`));
  }
  // Category filter is available in catalog filters (not inventory-only).
  assert.match(app, /filter-category/);
  assert.match(app, /catalogFilters\.category/);
});

test("Private by design block is removed from inspector while local-only help remains", () => {
  // The main inspector privacy card block is removed.
  assert.doesNotMatch(html, /inspector-section privacy-card/);
  assert.doesNotMatch(html, /<h3>Private by design<\/h3>/);
  // Local-only privacy behavior/help is retained.
  assert.match(html, /Local processing/);
  assert.match(html, /The browser reads selected files on your device\. No game data is uploaded\./);
  assert.match(html, /never saved to storage, bundled with the site or uploaded/i);
});

test("catalog wiring preserves selection, search and direct loading hooks", () => {
  assert.match(app, /markCatalogSelection/);
  assert.match(app, /searchCatalog\(catalogEntries\(\),\$\("search"\)\.value\)/);
  assert.match(app, /openCatalogSelection/);
  // Research mode is preserved.
  assert.match(app, /setInspectorMode/);
  assert.match(app, /researchReferenceEntries/);
});
