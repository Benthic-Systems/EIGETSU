// SPDX-License-Identifier: GPL-3.0-only
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  FOOTER_COLUMNS,
  escapeHtml,
  href,
  renderBreadcrumbs,
  renderFooter,
  renderHeader,
  siteBase,
} from "../lib/site-shell.mjs";

test("siteBase returns the path to the site root", () => {
  assert.equal(siteBase(0), ".");
  assert.equal(siteBase(1), "..");
  assert.equal(siteBase(3), "../../..");
  assert.throws(() => siteBase(-1), TypeError);
  assert.throws(() => siteBase(1.5), TypeError);
});

test("href joins without double slashes", () => {
  assert.equal(href("."), "./");
  assert.equal(href("..", "research/"), "../research/");
  assert.equal(href("..", "/viewer/"), "../viewer/");
  assert.equal(href(".", "about/#licensing"), "./about/#licensing");
});

test("the header has exactly three primary links and one current section", () => {
  const header = renderHeader({ section: "research", base: ".." });
  assert.equal((header.match(/<li>/g) ?? []).length, 3);
  assert.equal((header.match(/aria-current="page"/g) ?? []).length, 1);
  assert.match(header, /<li><a href="\.\.\/research\/" aria-current="page">Research<\/a><\/li>/);
  assert.match(header, /class="eigetsu-skip" href="#main"/);
  assert.match(header, /src="\.\.\/shared\/theme\/moon\.svg"/);
});

test("the header always carries exactly one theme control", () => {
  const header = renderHeader({ section: "explore" });
  assert.equal((header.match(/class="eigetsu-theme-control"/g) ?? []).length, 1);
  assert.equal((header.match(/data-eigetsu-theme-select/g) ?? []).length, 1);
  for (const value of ["light", "dark", "system"]) {
    assert.match(header, new RegExp(`data-eigetsu-theme-value="${value}"`));
  }
});

test("an unknown section is rejected", () => {
  assert.throws(() => renderHeader({ section: "tools" }), TypeError);
});

test("the footer has the three approved columns and the legal line", () => {
  const footer = renderFooter({ base: ".." });
  assert.equal(FOOTER_COLUMNS.length, 3);
  for (const column of FOOTER_COLUMNS) {
    assert.match(footer, new RegExp(`>${column.label}</h2>`));
  }
  assert.match(footer, /Not affiliated with TYPE-MOON, Koei Tecmo or Marvelous\./);
  assert.match(footer, /href="\.\.\/about\/#licensing">Licensing and rights<\/a>/);
  assert.match(footer, /href="https:\/\/github\.com\/Benthic-Systems\/EIGETSU">Source on GitHub<\/a>/);
});

test("breadcrumbs end with the current page and never link it", () => {
  const nav = renderBreadcrumbs([
    { label: "Research", path: "research/" },
    { label: "Development Tools", path: "research/tools/" },
    { label: "Dialogue Workbench" },
  ], { base: ".." });
  assert.equal((nav.match(/aria-current="page"/g) ?? []).length, 1);
  assert.match(nav, /<li aria-current="page">Dialogue Workbench<\/li>/);
  assert.match(nav, /href="\.\.\/research\/tools\/">Development Tools<\/a>/);
  assert.match(renderBreadcrumbs([{ label: "Explore", path: "" }, { label: "Asset Viewer" }]), /href="\.\/">Explore<\/a>/);
  assert.throws(() => renderBreadcrumbs([]), TypeError);
  assert.throws(() => renderBreadcrumbs([{ label: "A" }, { label: "B" }]), TypeError);
});

test("labels are escaped", () => {
  assert.equal(escapeHtml('<b>&"'), "&lt;b&gt;&amp;&quot;");
  const nav = renderBreadcrumbs([{ label: "<script>" }]);
  assert.doesNotMatch(nav, /<script>/);
});

test("the shell stylesheet defines no raw colours", async () => {
  const css = await readFile(new URL("../../../website/shared/site/site-shell.css", import.meta.url), "utf8");
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b/i);
  assert.doesNotMatch(css, /\b(?:rgb|rgba|hsl|hsla)\(/i);
});

test("the page registry is internally consistent", async () => {
  const registry = JSON.parse(await readFile(new URL("../../../website/pages.json", import.meta.url), "utf8"));
  assert.equal(registry.schemaVersion, 1);
  const ids = new Set();
  const urls = new Set();
  for (const page of registry.pages) {
    assert.ok(!ids.has(page.id), `duplicate id ${page.id}`);
    assert.ok(!urls.has(page.url), `duplicate url ${page.url}`);
    ids.add(page.id);
    urls.add(page.url);
    assert.ok(["explore", "research", "about", "global", "legacy"].includes(page.section), page.id);
    assert.ok(["live", "planned", "redirect", "retired"].includes(page.status), page.id);
    assert.ok(page.owner && page.source && page.title, page.id);
  }
  for (const page of registry.pages) {
    if (page.parent !== null) assert.ok(ids.has(page.parent), `missing parent ${page.parent}`);
    for (const legacy of page.redirects ?? []) assert.ok(urls.has(legacy), `missing redirect source ${legacy}`);
  }
  for (const template of registry.templates) {
    assert.ok(ids.has(template.parent), `missing template parent ${template.parent}`);
  }
});