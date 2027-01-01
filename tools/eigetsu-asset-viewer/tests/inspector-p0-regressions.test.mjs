// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const read = (rel) => readFile(new URL(rel, import.meta.url), "utf8");

test("P0 inspector/help markup keeps compact navigation and readable controls", async () => {
  const html = await read("../src/index.html");
  const css = await read("../src/style.css");
  const app = await read("../src/app.js");

  // Heading and tabs share one top block that stays put: only the panels below it scroll.
  assert.match(html, /class="inspector-top">[\s\S]*class="section-heading"[\s\S]*Inspector[\s\S]*class="inspector-tabs" role="tablist"/);
  assert.match(css, /\.inspector-top\{[^}]*flex:none/);
  assert.match(css, /\.inspector-content\{flex:1 1 0;min-height:0;overflow:auto/);

  // More panel provides grouped navigation to existing actual destinations (no duplicate controls).
  for (const id of ["stage-assignment-panel","motion-actions-group","cloth-coll-controls","joints-panel","params-panel","export-controls","research-disclosure"]) {
    assert.match(html, new RegExp(`data-more-target="${id}"`), "more nav target missing: " + id);
    assert.match(html, new RegExp(`id="${id}"`), "destination missing: " + id);
  }
  assert.match(app, /function setupMoreNav\(\)/);
  assert.match(app, /inspectorTabSelect\(tab,false\)/);

  // Motion actions are separated from sampler panel.
  assert.match(html, /id="motion-actions-group"[\s\S]*id="motion-load"[\s\S]*id="motion-clear"/);
  assert.match(html, /id="sampler-panel"[\s\S]*<\/div>\s*<div id="motion-actions-group"/);

  // Help disclosures use real encoding/icon and preserve content.
  assert.doesNotMatch(css, /ΓÇ║/);
  assert.match(css, /\.help-disclosure>summary\{/);
  assert.doesNotMatch(css, /\.help-disclosure>summary[^{]*\{[^}]*list-style:none/, "the native disclosure marker stays visible");
  assert.match(html, /Technical details and limits/);
  assert.match(html, /Privacy, license, and source/);
  assert.match(html, /Download complete source/);

  // Sampler rows are responsive cards (no fixed side-by-side overflow).
  assert.match(css, /\.sampler-row\{[^}]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(css, /\.sampler-row select\{[^}]*width:100%/);
  assert.match(css, /@media\(max-width:420px\)\{[^@]*\.sampler-row\{grid-template-columns:minmax\(0,1fr\)\}/);
  assert.match(app, /sampler-field/);

  // Ordinary controls guard against horizontal clipping.
  assert.match(css, /\.field\{[^}]*min-width:0/);
  assert.match(css, /^select\{min-width:0;max-width:100%/m);
  assert.match(css, /\.field input:not\(\[type="range"\],\[type="checkbox"\]\)[^{]*\{[^}]*min-width:0;max-width:100%/);
  assert.match(css, /\.check-row>span\{[^}]*overflow-wrap:anywhere/);
});
