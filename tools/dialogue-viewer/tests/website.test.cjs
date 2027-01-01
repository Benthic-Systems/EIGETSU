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
  assert.match(html, /<a class="eigetsu-skip" href="#main">Skip to content<\/a>/);
  assert.match(html, /<main class="main-content" id="main"/);
  assert.match(html, /<nav class="eigetsu-primary-nav" id="eigetsu-primary-nav" aria-label="Primary">/);
  assert.match(html, /class="eigetsu-nav-group is-current"[^>]*>\s*<button[^>]*aria-controls="eigetsu-nav-explore"/);
  assert.match(html, /href="\.\.\/dialogue\/" aria-current="page"><span class="eigetsu-nav-link-label">Dialogue Viewer<\/span>/);
  assert.match(html, /href="\.\.\/research\/"><span class="eigetsu-nav-link-label">Research overview<\/span>/);
  assert.match(html, /<li><a href="\.\.\/about\/">About<\/a><\/li>/);
  assert.match(html, /<li><a href="\.\.\/">Explore<\/a><\/li>\s*<li aria-current="page">Dialogue Viewer<\/li>/);
  assert.match(html, /<footer class="eigetsu-site-footer">/);
  assert.match(html, /Not affiliated with TYPE-MOON, Koei Tecmo or Marvelous\./);
  assert.match(html, /id="mode-tab-story"/);
  assert.match(html, /id="mode-tab-reader"/);
  assert.match(html, /id="mode-tab-research"/);
  const landing = fs.readFileSync(path.join(root, "website", "index.html"), "utf8");
  assert.match(landing, /<a href="\.\/dialogue\/" class="card"[^>]*><h3>Dialogue Viewer<\/h3>/);
});

test("the website copy uses the shared EIGETSU theme and local-only assets", () => {
  const html = fs.readFileSync(path.join(site, "index.html"), "utf8");
  // No remote assets: only canonical/OG metadata and the footer GitHub link are absolute.
  assert.doesNotMatch(html, /\bsrc="https?:\/\//);
  assert.doesNotMatch(html, /<link\b(?![^>]*rel="canonical")[^>]*href="https?:\/\//);
  // The shared boot resolves the theme before paint; the app's own theme
  // logic is inert behind the marker (value is irrelevant, presence is not).
  assert.match(html, /<html lang="en" data-theme-fixed="shared">/);
  assert.match(html, /<title>Dialogue Viewer · EIGETSU<\/title>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/benthic-systems\.github\.io\/EIGETSU\/dialogue\/">/);
  assert.match(html, /src="\.\.\/shared\/theme\/theme-boot\.js"/);
  assert.match(html, /href="\.\.\/shared\/theme\/tokens\.css"/);
  assert.doesNotMatch(html, /setAttribute\("data-theme", "dark"\)/);
  // The shared full-moon mark and one accessible three-way theme control.
  assert.match(html, /class="eigetsu-moon"[^>]*src="\.\.\/shared\/theme\/moon\.svg"/);
  assert.match(html, /data-eigetsu-theme-value="light"/);
  assert.match(html, /data-eigetsu-theme-select aria-label="Colour theme"/);
  const css = fs.readFileSync(path.join(site, "site.css"), "utf8");
  assert.match(css, /--paper: var\(--eigetsu-surface-canvas\)/);
  assert.match(css, /--accent: var\(--eigetsu-accent\)/);
  // The old app appearance control is superseded; Paper is a separate scope.
  assert.match(css, /\[data-eigetsu-reading-theme="paper"\]/);
  const viewerCss = fs.readFileSync(path.join(site, "fatesr.css"), "utf8");
  assert.match(viewerCss, /url\("\.\.\/fonts\/Inter-Regular\.ttf"\)/);
});
