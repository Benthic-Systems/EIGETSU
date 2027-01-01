// SPDX-License-Identifier: GPL-3.0-only
// Cross-page contract: every deployed EIGETSU page consumes the shared theme.
import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const read = name => readFile(new URL("../" + name, import.meta.url), "utf8");

const pages = [
  ["landing", "website/index.html", "./shared/theme/"],
  ["viewer", "website/viewer/index.html", "../shared/theme/"],
  ["dialogue", "website/dialogue/index.html", "../shared/theme/"],
  ["dialogue workbench", "website/research/tools/dialogue-workbench/index.html", "../../../shared/theme/"],
  ["image archive", "website/archive/index.html", "../shared/theme/"],
];

test("every deployed page loads the shared theme before its own styles", async () => {
  for (const [name, file, prefix] of pages) {
    const html = await read(file);
    const tokens = html.indexOf('href="' + prefix + 'tokens.css"');
    const appCss = name === "landing"
      ? html.indexOf('href="./shared/site/landing.css"')
      : html.search(/<link rel="stylesheet" href="(?:\.\/|..\/)?(?:style|archive|styles)\.css"/);
    assert.ok(tokens >= 0, name + ": missing shared tokens");
    assert.ok(html.includes('src="' + prefix + 'theme-boot.js"'), name + ": missing no-flash boot");
    assert.ok(html.includes('href="' + prefix + 'favicon.svg"'), name + ": missing shared favicon");
    assert.ok(appCss > tokens, name + ": shared tokens must load before app styles");
  }
});

test("every deployed page offers exactly one accessible theme control", async () => {
  for (const [name, file] of pages) {
    const html = await read(file);
    const groups = [...html.matchAll(/class="eigetsu-theme-control"/g)].length;
    const selects = [...html.matchAll(/data-eigetsu-theme-select/g)].length;
    assert.equal(groups, 1, name + ": three-way theme group");
    assert.equal(selects, 1, name + ": narrow-screen theme select");
    for (const value of ["light", "dark", "system"]) {
      assert.ok(html.includes('data-eigetsu-theme-value="' + value + '"'), name + ": missing " + value);
    }
    assert.match(html, /aria-label="Colour theme"/);
  }
});

test("every deployed page uses the shared full-moon mark", async () => {
  for (const [name, file, prefix] of pages) {
    const html = await read(file);
    assert.match(html, new RegExp('class="eigetsu-moon"[^>]*src="' + prefix.replaceAll("/", "\\/") + 'moon\\.svg"'), name + ": moon mark");
    assert.doesNotMatch(html, /moon-cutout/, name + ": crescent mask must be gone");
  }
});

test("the retired purple palette is not reintroduced outside the token file", async () => {
  const retired = ["#14182b", "#1b2134", "#252e43", "#293958", "#353a60", "#555b8c", "#8278a8", "#bba0ba", "#9fb4e4", "#b6d0ff"];
  const files = [
    "website/index.html", "website/shared/site/landing.css", "website/archive/archive.css",
    "tools/eigetsu-asset-viewer/src/style.css",
    "tools/dialogue-viewer/styles.css", "tools/dialogue-viewer/fatesr.css", "tools/dialogue-viewer/site.css"
  ];
  for (const file of files) {
    const text = (await read(file)).toLowerCase();
    for (const hex of retired) {
      assert.ok(!text.includes(hex), file + " still contains the retired " + hex);
    }
  }
});

test("the legacy workbench URL is a shell-less permanent redirect stub", async () => {
  const html = await read("website/dialogue/archive.html");
  assert.match(html, /<title>Dialogue Workbench has moved · EIGETSU<\/title>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/benthic-systems\.github\.io\/EIGETSU\/research\/tools\/dialogue-workbench\/">/);
  assert.match(html, /<meta name="robots" content="noindex, follow">/);
  assert.match(html, /<meta http-equiv="refresh" content="0; url=\.\.\/research\/tools\/dialogue-workbench\/">/);
  assert.match(html, /<a href="\.\.\/research\/tools\/dialogue-workbench\/">Dialogue Workbench<\/a>/);
  assert.doesNotMatch(html, /class="eigetsu-theme-control"/);
  assert.doesNotMatch(html, /class="eigetsu-moon"/);
});
