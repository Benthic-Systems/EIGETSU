const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..", "..");
const build = path.join(root, "tools", "dialogue-viewer", "build-website.cjs");
const site = path.join(root, "website", "dialogue");

test("the committed website copy matches the viewer source", () => {
  const result = spawnSync(process.execPath, [build, "--check"], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /up to date/);
});

test("the website page joins the EIGETSU navigation", () => {
  const html = fs.readFileSync(path.join(site, "index.html"), "utf8");
  assert.match(html, /<a href="\.\.\/">Home<\/a>/);
  assert.match(html, /<a href="\.\/" aria-current="page">Dialogue viewer<\/a>/);
  assert.match(html, /<a href="\.\.\/viewer\/">Asset viewer<\/a>/);
  assert.match(html, /<a href="\.\.\/archive\/">Image archive<\/a>/);
  assert.match(html, /id="mode-tab-story"/);
  assert.match(html, /id="mode-tab-reader"/);
  assert.match(html, /id="mode-tab-research"/);
  const landing = fs.readFileSync(path.join(root, "website", "index.html"), "utf8");
  assert.match(landing, /<a href="\.\/dialogue\/">Dialogue viewer<\/a>/);
});

test("the website copy keeps the landing identity and local-only assets", () => {
  const html = fs.readFileSync(path.join(site, "index.html"), "utf8");
  // No remote assets: only the SVG XML namespace may name a URL.
  assert.doesNotMatch(html, /(?:src|href)="https?:\/\//);
  assert.match(html, /setAttribute\("data-theme", "dark"\)/);
  // The marker stops the runtime from re-applying a saved or system theme.
  assert.match(html, /<html lang="en" data-theme-fixed="dark">/);
  const css = fs.readFileSync(path.join(site, "site.css"), "utf8");
  assert.match(css, /--paper: #14182b/);
  assert.match(css, /--accent: #9fb4e4/);
  // The crescent is the light foreground, not the dark surface colour.
  assert.match(css, /\.site-mark \{[^}]*color: var\(--ink\)/);
  assert.match(css, /#display-section \{ display: none; \}/);
  const viewerCss = fs.readFileSync(path.join(site, "fatesr.css"), "utf8");
  assert.match(viewerCss, /url\("\.\.\/fonts\/Inter-Regular\.ttf"\)/);
});