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
  assert.match(html, /Local only/);
  assert.match(html, /Game data is not uploaded/);
  assert.match(html, /not saved, bundled or uploaded/i);
});

test("catalog wiring preserves selection, search and direct loading hooks", () => {
  assert.match(app, /markCatalogSelection/);
  assert.match(app, /searchCatalog\(catalogEntries\(\),\$\("search"\)\.value\)/);
  assert.match(app, /openCatalogSelection/);
  // Research mode is preserved.
  assert.match(app, /setInspectorMode/);
  assert.match(app, /researchReferenceEntries/);
});

test("mobile catalog detail has an accessible return path and visible confidence", () => {
  assert.match(html, /id="catalog-back"[^>]*>Back to catalog/);
  assert.match(app, /addEventListener\("click",returnToCatalogList\)/);
  assert.match(app, /dataset\.mobilePanel="catalog-detail"/);
  assert.match(app, /const identitySummary=identityLabel\(identity\)\+\(identityConfidence\?/);
  assert.match(app, /libraryViewSearch\.set\(libraryTab,\$\("search"\)\.value\)/);
  assert.match(app, /libraryViewScroll\.set\(libraryTab/);
  assert.match(app, /const restoreScroll=libraryViewScroll\.get\(tab\)\?\?0/);
  assert.match(app, /openCatalogSelection\(entry,"catalog-message"\)/);
});

test("standard catalog rows use category labels and keep scene ref out of standard entries", () => {
  // Category row labels are shown in the catalog list.
  assert.match(app, /categoryNames/);
  assert.match(app, /catalogEntryCategory\(entry\)/);
  assert.match(app, /categoryLabel/);
  // Saber scene reference is not in standard referenceEntries.
  assert.match(app, /researchReferenceEntries/);
  const catalog = readFileSync(new URL("../src/catalog.js", import.meta.url), "utf8");
  assert.match(catalog, /export const referenceEntries = \[\];/);
  assert.match(catalog, /id: "scene-284ce16d"/);
  assert.match(catalog, /export const researchReferenceEntries = \[/);
});

test("A Wish requires exact identity and keeps manual fallback", () => {
  const cinematic = app.slice(app.indexOf("async function openWishFromConnectedFolder"), app.indexOf("function returnToCatalogList"));
  assert.match(cinematic, /resolveExactLocalMovie/);
  assert.match(cinematic, /digest!==localCinematicLabel.sha256/);
  assert.match(cinematic, /!live\(\)/);
  assert.match(cinematic, /!movie\?\.playable/);
  assert.match(app, /if\(entry\.id===localCinematicLabel\.id\)\{\s*if\(wishManualFallback\).*?movieLinks\.dialog\(\);return;\}\s*if\(folder\.connected\)\{void openWishFromConnectedFolder\(\);return;\}/s);
  assert.doesNotMatch(app.slice(app.indexOf("function listCatalog"),app.indexOf("function visibleAssets")), /openWishFromConnectedFolder|openCatalogSelection/);
  assert.doesNotMatch(app.slice(app.indexOf("function listInventory"),app.indexOf("function renderAsset")), /openCatalogSelection\(asset/);
  const inventoryOpen=app.slice(app.indexOf('$("asset-open").addEventListener'),app.indexOf("function cancelWishOpen"));
  assert.match(inventoryOpen,/await openCatalogSelection\(assetSelection,"asset-message"\)/);
  assert.match(inventoryOpen,/status==="ambiguous"\|\|status==="failed"/);
  assert.match(app, /Choose local file manually/);
  assert.match(app,/if\(wishManualFallback\)\{catalogMovieOpenRequest\+\+;movieLinks\.dialog\(\);return;\}/);
  assert.match(cinematic,/The verified local movie could not be read again/);
  assert.match(cinematic,/wishManualFallback=true/);
  assert.match(app, /if\(movieLinks\.state\(\)\.link\)void movieLinks\.open\(\)/);
  assert.match(app, /Browse folder movies/);
  assert.match(app, /Open in viewer/);
  assert.match(app,/folderBrowserCategory="model";folderBrowserSelectionKey=null/);
});
