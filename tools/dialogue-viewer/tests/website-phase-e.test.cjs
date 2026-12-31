/* Phase E contract: Dialogue Workbench relocation, redirect and
   functional preservation. The Dialogue Viewer remains a separate app. */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..", "..", "..");
const build = path.join(root, "tools", "dialogue-viewer", "build-website.cjs");
const viewerDir = path.join(root, "website", "dialogue");
const workbenchDir = path.join(root, "website", "research", "tools", "dialogue-workbench");
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), "utf8");
const WORKBENCH_URL = "/research/tools/dialogue-workbench/";
const CANONICAL = "https://benthic-systems.github.io/EIGETSU" + WORKBENCH_URL;
const REDIRECT_TARGET = "../research/tools/dialogue-workbench/";

function localAssets(html, baseDir) {
  return [...html.matchAll(/(?:href|src)="([^"]+)"/g)]
    .map(m => m[1])
    .filter(raw => !/^(?:https?:|mailto:|#|data:)/.test(raw))
    .map(raw => raw.split("#")[0].split("?")[0])
    .filter(pathname => pathname !== "")
    .map(pathname => path.resolve(baseDir, pathname.endsWith("/") ? path.join(pathname, "index.html") : pathname));
}

test("build --check verifies both directories and finds no duplicate workbench output", () => {
  const result = spawnSync(process.execPath, [build, "--check"], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /up to date/);
  const wbFiles = fs.readdirSync(workbenchDir, { recursive: true }).map(e => e.replaceAll("\\", "/"));
  assert.ok(wbFiles.includes("index.html"));
  for (const name of ["app.js", "core.js", "demo.js", "styles.css", "site.css", "workbench-shell.css", "reading-theme.js"]) {
    assert.ok(wbFiles.includes(name), "workbench missing " + name);
  }
  // No workbench runtime duplicated in the Dialogue Viewer directory.
  const viewerFiles = fs.readdirSync(viewerDir);
  for (const name of ["app.js", "core.js", "demo.js"]) {
    assert.ok(!viewerFiles.includes(name), "duplicate workbench file in website/dialogue: " + name);
  }
  assert.ok(viewerFiles.includes("index.html"));
  assert.ok(viewerFiles.includes("demo-api"));
  assert.ok(viewerFiles.includes("archive.html"));
});

test("Viewer reading theme applies to the canvas and survives reload", () => {
  const html = read("website", "dialogue", "index.html");
  const script = html.match(/<script src="(reading-theme\.js)"><\/script>/);
  assert.ok(script, "Viewer must load its reading theme dependency");
  const source = fs.readFileSync(path.join(viewerDir, script[1]), "utf8");
  const storage = new Map();
  function mount() {
    const attributes = new Map();
    let change;
    const select = { value: "", addEventListener: (event, fn) => {
      assert.equal(event, "change");
      change = fn;
    } };
    const canvas = {
      setAttribute: (key, value) => attributes.set(key, value),
      removeAttribute: key => attributes.delete(key),
    };
    const document = {
      getElementById: id => id === "reading-theme" ? select : null,
      querySelector: selector => selector === ".main-content" ? canvas : null,
    };
    const localStorage = {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    };
    vm.runInNewContext(source, { document, localStorage });
    return { select, attributes, change: () => change() };
  }
  const key = "eigetsu-dialogue-reading-theme";
  const attr = "data-eigetsu-reading-theme";
  const first = mount();
  assert.equal(first.select.value, "site");
  first.select.value = "paper";
  first.change();
  assert.equal(first.attributes.get(attr), "paper");
  assert.equal(storage.get(key), "paper");
  const reloaded = mount();
  assert.equal(reloaded.select.value, "paper");
  assert.equal(reloaded.attributes.get(attr), "paper");
  reloaded.select.value = "site";
  reloaded.change();
  assert.equal(reloaded.attributes.has(attr), false);
  assert.equal(storage.get(key), "site");
  assert.match(read("website", "dialogue", "site.css"), /\.main-content\[data-eigetsu-reading-theme="paper"\]/);
});

test("the redirect stub matches the registry and resolves to the live target", () => {
  const registry = JSON.parse(read("website", "_redirects.json"));
  assert.equal(registry.from, "/dialogue/archive.html");
  assert.equal(registry.to, WORKBENCH_URL);
  assert.equal(registry.permanent, true);
  assert.equal(registry.reviewAfter, "never");
  assert.equal(registry.since, "2026-12-23");
  assert.ok(typeof registry.reason === "string" && registry.reason.length > 10);
  const stub = read("website", "dialogue", "archive.html");
  assert.match(stub, /<title>Dialogue Workbench has moved · EIGETSU<\/title>/);
  assert.match(stub, /<link rel="canonical" href="https:\/\/benthic-systems\.github\.io\/EIGETSU\/research\/tools\/dialogue-workbench\/">/);
  assert.match(stub, /<meta name="robots" content="noindex, follow">/);
  assert.match(stub, /<meta http-equiv="refresh" content="0; url=\.\.\/research\/tools\/dialogue-workbench\/">/);
  assert.match(stub, /<a href="\.\.\/research\/tools\/dialogue-workbench\/">Dialogue Workbench<\/a>/);
  // Resolve the redirect target the same way a browser resolves it from
  // /EIGETSU/dialogue/archive.html when the site is served at its base path.
  const fromUrl = new URL("https://benthic-systems.github.io/EIGETSU/dialogue/archive.html");
  const resolvedUrl = new URL(REDIRECT_TARGET, fromUrl);
  assert.equal(resolvedUrl.href, CANONICAL);
  for (const raw of [stub.match(/http-equiv="refresh" content="0; url=([^"]+)"/)[1], stub.match(/<a href="([^"]+)">Dialogue Workbench<\/a>/)[1]]) {
    assert.equal(raw, REDIRECT_TARGET);
    assert.equal(new URL(raw, fromUrl).href, CANONICAL);
  }
  // The registry target maps to the generated workbench directory.
  const target = path.join(root, "website", registry.to.replace(/^\//, ""), "index.html");
  assert.equal(target, path.join(workbenchDir, "index.html"));
  assert.ok(fs.existsSync(target), "redirect target does not exist");
  // Stub is shell-less; no second theme control or moon mark.
  assert.doesNotMatch(stub, /class="eigetsu-theme-control"/);
  assert.doesNotMatch(stub, /class="eigetsu-moon"/);
});

test("registry, sitemap and Development Tools hub agree on the Workbench", () => {
  const registry = JSON.parse(read("website", "pages.json"));
  const byId = new Map(registry.pages.map(p => [p.id, p]));
  assert.equal(byId.get("dialogue-workbench").status, "live");
  assert.equal(byId.get("dialogue-workbench").url, WORKBENCH_URL);
  assert.equal(byId.get("dialogue-workbench").title, "Dialogue Workbench · EIGETSU");
  assert.equal(byId.get("dialogue-workbench").parent, "research-tools");
  assert.deepEqual(byId.get("dialogue-workbench").redirects, ["/dialogue/archive.html"]);
  assert.equal(byId.get("legacy-workbench").status, "redirect");
  assert.ok(!byId.get("legacy-workbench").source.includes("planned"));
  const sitemap = read("website", "sitemap.xml");
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  assert.ok(locs.includes(CANONICAL), "sitemap missing Workbench");
  assert.ok(!locs.some(loc => loc.endsWith("/dialogue/archive.html")), "noindex stub in sitemap");
  const hub = read("website", "research", "tools", "index.html");
  assert.match(hub, /href="\.\.\/\.\.\/research\/tools\/dialogue-workbench\/">/);
  assert.match(hub, /Dialogue Workbench/);
  assert.equal((hub.match(/>Publications \(/g) || []).length, 1);
});

test("the Workbench uses the shared moon shell, breadcrumbs, one theme control and canonical metadata", () => {
  const html = read("website", "research", "tools", "dialogue-workbench", "index.html");
  const description = html.match(/<meta name="description" content="([^"]+)">/)[1];
  assert.ok(description.length >= 50 && description.length <= 160);
  assert.match(html, /<html lang="en" data-theme-fixed="shared">/);
  assert.match(html, /<title>Dialogue Workbench · EIGETSU<\/title>/);
  assert.ok(html.includes('<link rel="canonical" href="' + CANONICAL + '">'));
  assert.ok(html.includes('<meta property="og:title" content="Dialogue Workbench · EIGETSU">'));
  assert.ok(html.includes('<meta property="og:url" content="' + CANONICAL + '">'));
  assert.ok(html.includes('<meta property="og:description" content="' + description + '">'));
  assert.ok(html.includes('<meta property="og:type" content="website">'));
  assert.ok(html.includes('<meta name="theme-color" content="#EDE6DA">'));
  const firstScript = html.indexOf("<script");
  assert.ok(html.slice(firstScript, firstScript + 90).includes("../../../shared/theme/theme-boot.js"));
  assert.ok(html.indexOf('href="../../../shared/theme/tokens.css"') > firstScript);
  assert.ok(html.indexOf('href="styles.css"') > html.indexOf('href="../../../shared/theme/tokens.css"'));
  assert.equal((html.match(/class="eigetsu-theme-control"/g) || []).length, 1);
  assert.equal((html.match(/data-eigetsu-theme-select/g) || []).length, 1);
  assert.equal((html.match(/<h1\b/g) || []).length, 1);
  assert.match(html, /class="eigetsu-moon"[^>]*src="\.\.\/\.\.\/\.\.\/shared\/theme\/moon\.svg"/);
  assert.match(html, /<a class="eigetsu-skip" href="#main">Skip to content<\/a>/);
  assert.match(html, /<main class="main-content" id="main" tabindex="-1">/);
  assert.match(html, /class="eigetsu-nav-group is-current"[^>]*>\s*<button[^>]*aria-controls="eigetsu-nav-research"/);
  assert.match(html, /href="\.\.\/\.\.\/\.\.\/research\/tools\/dialogue-workbench\/" aria-current="page"><span class="eigetsu-nav-link-label">Dialogue Workbench<\/span>/);
  assert.match(html, /<li><a href="\.\.\/\.\.\/\.\.\/research\/">Research<\/a><\/li>\s*<li><a href="\.\.\/\.\.\/\.\.\/research\/tools\/">Development Tools<\/a><\/li>\s*<li aria-current="page">Dialogue Workbench<\/li>/);
  assert.match(html, /<footer class="eigetsu-site-footer">/);
  assert.match(html, /Not affiliated with TYPE-MOON, Koei Tecmo or Marvelous\./);
  assert.doesNotMatch(html, /class="brand-mark"/);
  assert.doesNotMatch(html, /Dialogue Archive/i);
  assert.match(html, /<h1>Dialogue Workbench<\/h1>/);
  assert.match(html, /Dialogue Workbench · Local tools/);
  assert.match(html, /src="\.\.\/\.\.\/\.\.\/shared\/site\/site-menu\.js"/);
  // Every local href/src resolves from the deeper path.
  for (const asset of localAssets(html, workbenchDir)) {
    assert.ok(fs.existsSync(asset), "broken local asset: " + path.relative(root, asset));
  }
  const css = read("website", "research", "tools", "dialogue-workbench", "workbench-shell.css");
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b/i);
  assert.match(css, /var\(--eigetsu-/);
});

test("Workbench functional capability surface and IndexedDB name are preserved", () => {
  const html = read("website", "research", "tools", "dialogue-workbench", "index.html");
  const app = read("website", "research", "tools", "dialogue-workbench", "app.js");
  const core = require(path.join(workbenchDir, "core.js"));
  // Import: JSON/CSV/TSV, multiple files, encoding options, validation preview, replace/merge.
  assert.match(html, /id="file-input"[^>]*multiple/);
  assert.match(html, /accept="\.json,\.csv,\.tsv/);
  for (const enc of ["utf-8", "shift_jis", "utf-16le", "utf-16be"]) {
    assert.ok(html.includes('<option value="' + enc + '">'), "missing encoding " + enc);
  }
  assert.match(html, /<option value="replace">Replace collection<\/option>/);
  assert.match(html, /<option value="merge">Merge by line ID<\/option>/);
  assert.match(html, /id="import-preview"/);
  assert.match(html, /id="confirm-import"/);
  // Filters, language views, pagination, export and sample restoration.
  for (const id of ["chapter-filter", "scene-list", "speaker-filter", "coverage-filter", "search",
    "prev-page", "next-page", "export-data", "restore-demo"]) {
    assert.ok(html.includes('id="' + id + '"'), "missing control " + id);
  }
  for (const view of ["parallel", "en", "ja"]) {
    assert.ok(html.includes('data-view="' + view + '"'), "missing view " + view);
  }
  assert.match(app, /indexedDB\.open\("eigetsu-dialogue-archive", 1\)/);
  assert.match(app, /PAGE_SIZE = 30/);
  assert.match(app, /tx\.objectStore\("collections"\)\.put/);
  assert.match(app, /tx\.objectStore\("collections"\)\.get\("active"\)/);
  // Core parsing/decoding/merge behaviour executes identically in the workbench copy.
  const utf16 = Buffer.from("\uFEFFid,speaker,ja,en\r\n1,A,こんにちは,Hello\r\n", "utf16le");
  const decoded = core.decodeBytes(utf16.buffer.slice(utf16.byteOffset, utf16.byteOffset + utf16.byteLength), "auto");
  assert.equal(decoded.encoding, "utf-16le");
  const parsed = core.parseFile(decoded.text, "csv");
  assert.equal(parsed.length, 1);
  const merged = core.mergeEntries(parsed, [{ id: "1", scene: "Prologue" }]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].scene, "Prologue");
  assert.equal(merged[0].speaker, "A");
  assert.equal(core.indexEntries(parsed).length, 1);
});

test("Dialogue Viewer stays separate and synthetic with optional catalogue navigation", () => {
  const html = read("website", "dialogue", "index.html");
  assert.match(html, /<title>Dialogue Viewer · EIGETSU<\/title>/);
  assert.match(html, /class="eigetsu-nav-group is-current"[^>]*>\s*<button[^>]*aria-controls="eigetsu-nav-explore"/);
  assert.match(html, /<li aria-current="page">Dialogue Viewer<\/li>/);
  assert.match(html, /id="mode-tab-story"/);
  assert.match(html, /id="mode-tab-reader"/);
  assert.match(html, /id="mode-tab-research"/);
  assert.match(html, /window\.EIGETSU_HOSTED_BASE = "\.\/demo-api"/);
  assert.match(html, /id="catalogue-story-nav"/);
  assert.match(html, /id="catalogue-reader-nav"/);
  assert.match(html, /id="catalogue-research-nav"/);
  assert.match(html, /id="catalogue-raw-order"/);
  assert.match(html, /src="catalogue-navigation\.js"/);
  assert.match(html, /src="arch-core\.js"/);
  assert.match(html, /src="fatesr\.js"/);
  assert.doesNotMatch(html, /src="core\.js"/);
  assert.doesNotMatch(html, /src="app\.js"/);
  assert.doesNotMatch(html, /id="open-import"/);
});
