// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../src/index.html", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/style.css", import.meta.url), "utf8");

test("#249 inventory rows expose a compact file ID disambiguator", () => {
  assert.match(app, /text\.append\(node\("span",name,"asset-name"\),node\("span",\["0x"\+asset\.fileId/);
  assert.match(html, /id="asset-file-id"/);
  assert.match(app, /asset-file-id/);
});

test("#249 asset detail keeps status/file ID visible outside technical details", () => {
  assert.match(html, /id="asset-status" class="catalog-status"/);
  assert.match(html, /id="asset-file-id"/);
  assert.doesNotMatch(html, /<div class="catalog-evidence-body">\s*\n\s*<span id="asset-status"/);
});

test("#249 catalog detail presentation is compact", () => {
  // Flat sections separated by a hairline, not nested boxes.
  assert.match(css, /\.catalog-card,\.folder-guide-disclosure\{margin-top:0;padding:14px 0;border-top:var\(--hairline\)\}/);
  assert.match(css, /\.folder-selection-inspector,\.catalog-detail-pane\{min-width:0/);
});

test("#249 redundant category labels are removed only when category is clear", () => {
  assert.match(app, /const showCategoryLabel=!catalogFilters\.category/);
});

test("#250 preview inspector density improvement", () => {
  assert.match(css, /\.inspector-section,[^{]*\{padding:14px 0\}/);
});


test("#251 catalog file ID subtitle uses a middle dot, not a replacement character", () => {
  const subtitleLine = app.split("\n").find(line => line.includes('catalog-subtitle").textContent=$("catalog-subtitle").textContent+"') && line.includes("+asset.fileId;"));
  assert.ok(subtitleLine, "catalog file ID subtitle line exists");
  assert.ok(!subtitleLine.includes("\uFFFD"), "new rendered subtitle line has no replacement character");
  assert.ok(subtitleLine.includes("\u00B7"), "new rendered subtitle line uses a middle dot");
});

test("#252 unknown-total folder progress is indeterminate without aria-valuenow", () => {
  assert.match(app, /track\.classList\.toggle\("indeterminate",busy&&!hasTotal\)/);
  assert.match(html, /id="folder-progress-bar" class="folder-progress-bar progress-fill"/);
  assert.match(app, /if\(hasTotal\)track\.setAttribute\("aria-valuenow",String\(pct\)\);/);
  assert.match(app, /else track\.removeAttribute\("aria-valuenow"\);/);
  assert.doesNotMatch(app, /busy\?100:0/);
  assert.match(css, /\.indeterminate \.progress-fill\{width:35%!important;animation:slide 1\.2s ease-in-out infinite\}/);
});
