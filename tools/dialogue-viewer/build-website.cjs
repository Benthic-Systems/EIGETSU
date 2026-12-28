#!/usr/bin/env node
/* Builds the EIGETSU website copies of the Dialogue Viewer and the
   Dialogue Workbench. The source of truth is this directory;
   website/dialogue/ and website/research/tools/dialogue-workbench/ are
   generated, and website/dialogue/archive.html is a permanent redirect stub.
   Run with --check to verify the committed output is current.

   The public preview points at a synthetic demo API generated from demo.js -
   fictional sample text only, never extracted game dialogue. */
"use strict";
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const sourceDir = __dirname;
const root = path.resolve(sourceDir, "..", "..");
const targetDir = path.join(root, "website", "dialogue");
const workbenchDir = path.join(root, "website", "research", "tools", "dialogue-workbench");
const redirectFile = path.join(targetDir, "archive.html");
const WORKBENCH_BASE = "../../..";
const WORKBENCH_CANONICAL = "https://benthic-systems.github.io/EIGETSU/research/tools/dialogue-workbench/";
const WORKBENCH_TARGET = "../research/tools/dialogue-workbench/";
const check = process.argv.includes("--check");

const read = name => fs.readFileSync(path.join(sourceDir, name), "utf8");
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");

const sharedHead = `  <script src="../shared/theme/theme-boot.js"></script>
  <link rel="icon" type="image/svg+xml" href="../shared/theme/favicon.svg">
  <link rel="stylesheet" href="../shared/theme/tokens.css">
  <link rel="stylesheet" href="../shared/theme/themes.css">
  <link rel="stylesheet" href="../shared/theme/components.css">`;

const themeControl = `<div class="eigetsu-theme-control" role="group" aria-label="Colour theme">
        <button type="button" data-eigetsu-theme-value="light" aria-pressed="false">Light</button>
        <button type="button" data-eigetsu-theme-value="dark" aria-pressed="false">Dark</button>
        <button type="button" data-eigetsu-theme-value="system" aria-pressed="true">System</button>
      </div>
      <select class="eigetsu-theme-select" data-eigetsu-theme-select aria-label="Colour theme">
        <option value="light">First Light</option>
        <option value="dark">Last Light</option>
        <option value="system">System theme</option>
      </select>`;

const shellHeader = `<header class="topbar eigetsu-site-header eigetsu-on-chrome">
    <a class="eigetsu-skip" href="#main">Skip to content</a>
    <div class="eigetsu-dialogue-bar">
      <a class="eigetsu-brand" href="../" aria-label="EIGETSU home">
        <img class="eigetsu-moon" src="../shared/theme/moon.svg" alt="" width="34" height="34">
        <span class="eigetsu-wordmark">EIGETSU</span>
      </a>
      <button class="eigetsu-menu-toggle" type="button" aria-expanded="false" aria-controls="eigetsu-primary-nav" data-eigetsu-menu-toggle>Menu</button>
      <nav class="eigetsu-primary-nav" id="eigetsu-primary-nav" aria-label="Primary">
        <ul>
          <li><a href="../" aria-current="page">Explore</a></li>
          <li><a href="../research/">Research</a></li>
          <li><a href="../about/">About</a></li>
          <li><button type="button" class="eigetsu-whats-new-link" data-eigetsu-whats-new hidden>What’s New</button></li>
        </ul>
      </nav>
      <div class="eigetsu-theme-slot">
        ${themeControl}
      </div>
      <div class="top-actions">
        <span class="local-indicator"><span class="status-dot"></span> Local workspace</span>
        <button class="button button-primary" id="open-folder"><svg class="icon"><use href="#i-import"/></svg>Open game folder</button>
      </div>
    </div>
    <div class="eigetsu-dialogue-breadcrumbs">
      <nav class="eigetsu-breadcrumbs" aria-label="Breadcrumb">
        <ol>
          <li><a href="../">Explore</a></li>
          <li aria-current="page">Dialogue Viewer</li>
        </ol>
      </nav>
    </div>
  </header>`;

function page(shell) {
  let html = read("fatesr.html");
  const description = "Read, search and research dialogue from your own Fate/Samurai Remnant installation or the hosted sample dataset.";
  html = html.replace(/<title>[^<]*<\/title>/, [
    "<title>Dialogue Viewer · EIGETSU</title>",
    '  <meta name="theme-color" content="#EDE6DA">',
    '  <link rel="canonical" href="https://benthic-systems.github.io/EIGETSU/dialogue/">',
    '  <meta name="description" content="' + description + '">',
    '  <meta property="og:title" content="Dialogue Viewer · EIGETSU">',
    '  <meta property="og:description" content="' + description + '">',
    '  <meta property="og:type" content="website">',
    '  <meta property="og:url" content="https://benthic-systems.github.io/EIGETSU/dialogue/">'
  ].join("\n"));
  // The marker keeps the runtime from re-applying a saved or system theme.
  html = html.replace(/<html lang="en">/, '<html lang="en" data-theme-fixed="shared">');
  // theme-boot.js is first in <head>; the app's own theme logic is inert.
  html = html.replace(/<script>\s*\/\/ Resolve the saved appearance[\s\S]*?<\/script>/, sharedHead + '\n  <script>\n    // Mode preference only; theme is resolved by theme-boot.js before paint.\n    try {\n      var mode = localStorage.getItem("eigetsu-dialogue-mode") || "research";\n      if (["story", "reader", "research"].indexOf(mode) < 0) mode = "research";\n      document.documentElement.setAttribute("data-mode", mode);\n    } catch (error) { document.documentElement.setAttribute("data-mode", "research"); }\n  <\/script>');
  html = html.replace('<link rel="stylesheet" href="styles.css">', '  <link rel="stylesheet" href="../shared/site/site-shell.css">\n  <link rel="stylesheet" href="styles.css">');
  html = html.replace(/  <a class="skip-link"[\s\S]*?<\/a>\s*<a class="skip-link"[\s\S]*?<\/a>/, "");
  const headerFrom = html.indexOf('  <header class="topbar eigetsu-on-chrome">');
  const headerTo = html.indexOf('  <nav class="modebar"');
  if (headerFrom < 0 || headerTo < 0) throw new Error("fatesr.html header bounds not found");
  html = html.slice(0, headerFrom) + shellHeader + "\n\n" + html.slice(headerTo);
  html = html.replace('<main class="main-content">', '<main class="main-content" id="main" tabindex="-1">');
  html = html.replace('  <dialog id="detail-dialog"', shell.renderFooter({ base: ".." }) + "\n  <dialog id=\"detail-dialog\"");
  html = html.replace(/<link rel="stylesheet" href="fatesr.css">/,
    '<link rel="stylesheet" href="fatesr.css">\n  <link rel="stylesheet" href="site.css">');
  // The public preview points at its synthetic demo API by default.
  const anchor = '  <script src="hosted-client.js"></script>';
  if (html.split(anchor).length - 1 !== 1) throw new Error("hosted-client.js script tag not found exactly once.");
  html = html.replace(anchor, '  <script>window.EIGETSU_HOSTED_BASE = "./demo-api";</script>\n' + anchor);
  html = html.replace("</body>", '<script type="module" src="../shared/theme/theme.js"></script>\n<script src="../shared/site/site-menu.js"></script>\n</body>');
  return html;
}

function workbenchPage(shell) {
  let html = read("index.html");
  const description = "Local browser workbench for importing, merging, filtering and exporting bilingual dialogue collections from your own permitted scripts.";
  const title = "Dialogue Workbench · EIGETSU";
  html = html.replace('<meta name="color-scheme" content="light">', '<meta name="color-scheme" content="light dark">');
  // theme-boot.js is first in <head>; shared tokens precede all app styles.
  html = html.replace("<head>", `<head>
  <meta name="theme-color" content="#EDE6DA">
  <script src="${WORKBENCH_BASE}/shared/theme/theme-boot.js"></script>
  <link rel="icon" type="image/svg+xml" href="${WORKBENCH_BASE}/shared/theme/favicon.svg">
  <link rel="stylesheet" href="${WORKBENCH_BASE}/shared/theme/tokens.css">
  <link rel="stylesheet" href="${WORKBENCH_BASE}/shared/theme/themes.css">
  <link rel="stylesheet" href="${WORKBENCH_BASE}/shared/theme/components.css">
  <link rel="stylesheet" href="${WORKBENCH_BASE}/shared/site/site-shell.css">`);
  html = html.replace(/<title>[^<]*<\/title>/, [
    "<title>" + title + "</title>",
    '  <link rel="canonical" href="' + WORKBENCH_CANONICAL + '">',
    '  <meta name="description" content="' + description + '">',
    '  <meta property="og:title" content="' + title + '">',
    '  <meta property="og:description" content="' + description + '">',
    '  <meta property="og:type" content="website">',
    '  <meta property="og:url" content="' + WORKBENCH_CANONICAL + '">'
  ].join("\n"));
  html = html.replace('<html lang="en">', '<html lang="en" data-theme-fixed="shared">');
  html = html.replace('<link rel="stylesheet" href="styles.css">',
    '<link rel="stylesheet" href="styles.css">\n  <link rel="stylesheet" href="site.css">\n  <link rel="stylesheet" href="workbench-shell.css">');
  html = html.replace(/<svg class="brand-mark"[\s\S]*?<\/svg>/,
    '<img class="eigetsu-moon" src="' + WORKBENCH_BASE + '/shared/theme/moon.svg" alt="" width="34" height="34">');
  // Merge the shared header, the existing workbench actions and breadcrumbs
  // into one header. renderHeader supplies the single theme control.
  const header = shell.renderHeader({ section: "research", base: WORKBENCH_BASE });
  const crumbs = shell.renderBreadcrumbs([
    { label: "Research", path: "research/" },
    { label: "Development Tools", path: "research/tools/" },
    { label: "Dialogue Workbench" },
  ], { base: WORKBENCH_BASE });
  const mergedHeader = header
    .replace('<header class="eigetsu-site-header eigetsu-on-chrome">', '<header class="eigetsu-site-header eigetsu-on-chrome eigetsu-workbench-header">')
    .replace('    </div>\n  </div>\n</header>', `    </div>
    <div class="top-actions">
      <span class="local-indicator"><span class="status-dot"></span> Local workspace</span>
      <button class="button button-primary" id="open-import"><svg class="icon"><use href="#i-import"/></svg>Import files</button>
    </div>
  </div>
  <div class="eigetsu-workbench-breadcrumbs">
${crumbs}
  </div>
</header>`);
  if (mergedHeader === header) throw new Error("workbench header merge marker not found");
  const headerFrom = html.indexOf('  <header class="topbar eigetsu-on-chrome">');
  const headerTo = html.indexOf('  <div class="workspace">');
  if (headerFrom < 0 || headerTo < 0) throw new Error("index.html header bounds not found");
  html = html.slice(0, headerFrom) + mergedHeader + "\n\n" + html.slice(headerTo);
  html = html.replace('<main class="main-content">', '<main class="main-content" id="main" tabindex="-1">');
  html = html.replace('  <dialog id="import-dialog"', shell.renderFooter({ base: WORKBENCH_BASE }) + '\n  <dialog id="import-dialog"');
  html = html.replace("</body>",
    '<script type="module" src="' + WORKBENCH_BASE + '/shared/theme/theme.js"></script>\n' +
    '<script src="' + WORKBENCH_BASE + '/shared/site/site-menu.js"></script>\n</body>');
  return html;
}

function redirectStub() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Dialogue Workbench has moved · EIGETSU</title>
  <link rel="canonical" href="${WORKBENCH_CANONICAL}">
  <meta name="robots" content="noindex, follow">
  <meta http-equiv="refresh" content="0; url=${WORKBENCH_TARGET}">
</head>
<body>
  <p>This page has moved to the <a href="${WORKBENCH_TARGET}">Dialogue Workbench</a>.</p>
</body>
</html>
`;
}

function loadDemoCollection(directory = sourceDir) {
  const sandbox = {};
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(directory, "demo.js"), "utf8"), sandbox);
  if (!sandbox.DialogueDemo || !Array.isArray(sandbox.DialogueDemo.entries)) throw new Error("demo.js did not define a sample collection.");
  return sandbox.DialogueDemo;
}

/* Builds a hosted-API-shaped demo dataset from the fictional sample. */
function buildDemoDataset(collection, version = "0.1.0") {
  const records = collection.entries.map((entry, index) => {
    const text = {};
    if (entry.ja) text.ja = entry.ja;
    if (entry.en) text.en = entry.en;
    const record = { id: "demo/" + String(index + 1).padStart(5, "0"), group: index, line: 0, event: null, text };
    const meta = {};
    // The sample's own labels are fictional; they are shown as unverified so
    // the public preview never presents an association as fact.
    if (entry.chapter) meta.chapter = { id: "demo-chapter:" + entry.chapter, label: entry.chapter, status: "unknown" };
    if (entry.speaker) meta.speaker = { id: "demo-speaker:" + entry.speaker, label: entry.speaker, status: "unknown" };
    if (Object.keys(meta).length) record.meta = meta;
    return record;
  });
  const body = Buffer.from(records.map(record => JSON.stringify(record)).join("\n") + "\n", "utf8");
  const groups = records.map(record => record.group);
  const shard = {
    name: "0000.jsonl", path: "shards/0000.jsonl", bytes: body.length, sha256: sha256(body),
    lines: records.length, firstId: records[0].id, lastId: records[records.length - 1].id,
    firstGroup: Math.min(...groups), lastGroup: Math.max(...groups)
  };
  const manifest = {
    schema: "eigetsu-dialogue/1",
    dataset: "eigetsu-demo",
    version,
    generated: "2026-12-22T00:00:00.000Z",
    languages: ["ja", "en"],
    languageLabels: { ja: "Japanese", en: "English" },
    counts: { lines: records.length, shards: 1, withEvent: 0 },
    associations: { chapter: "unverified", speaker: "unverified" },
    shards: [shard],
    source: {
      product: "EIGETSU fictional sample",
      kind: "synthetic",
      note: "Fictional placeholder dialogue from demo.js. Not game content and not derived from any game file."
    }
  };
  return { manifest, shardBody: body };
}

/* Static API layout for the preview: v1/manifest and
   v1/datasets/<version>/shards/<name>. Returned as relative path -> content. */
function demoApiFiles(collection, version = "0.1.0") {
  const { manifest, shardBody } = buildDemoDataset(collection, version);
  const datasetDir = "v1/datasets/" + version;
  const files = {};
  files["v1/manifest"] = JSON.stringify(manifest, null, 2) + "\n";
  files[datasetDir + "/manifest.json"] = JSON.stringify(manifest, null, 2) + "\n";
  files[datasetDir + "/shards/0000.jsonl"] = shardBody;
  return { manifest, files };
}

function outputs(shell = { renderFooter: () => "", renderHeader: () => "", renderBreadcrumbs: () => "" }) {
  const collection = loadDemoCollection();
  const demo = demoApiFiles(collection);
  const viewerFiles = {
    "index.html": page(shell),
    "styles.css": read("styles.css"),
    // The site fonts live one level up, shared with the landing page.
    "fatesr.css": read("fatesr.css").replaceAll('url("fonts/', 'url("../fonts/'),
    "site.css": read("site.css"),
    "arch-core.js": read("arch-core.js"),
    "game-folder.js": read("game-folder.js"),
    "fatesr.js": read("fatesr.js"),
    "fatesr-worker.js": read("fatesr-worker.js"),
    "hosted-client.js": read("hosted-client.js"),
    "reading-state.js": read("reading-state.js"),
    "reading-theme.js": read("reading-theme.js"),
    "text-format.js": read("text-format.js"),
  };
  for (const [name, content] of Object.entries(demo.files)) viewerFiles["demo-api/" + name] = content;
  // The Dialogue Workbench is a separate application at depth 3. It shares
  // the same core/app/demo/sample logic but never merges with the Viewer runtime.
  const workbenchFiles = {
    "index.html": workbenchPage(shell),
    "styles.css": read("styles.css"),
    "site.css": read("site.css"),
    "workbench-shell.css": read("workbench-shell.css"),
    "reading-theme.js": read("reading-theme.js"),
    "app.js": read("app.js"),
    "core.js": read("core.js"),
    "demo.js": read("demo.js"),
  };
  return { viewerFiles, workbenchFiles, redirect: redirectStub(), manifest: demo.manifest };
}

const asText = content => (Buffer.isBuffer(content) ? content.toString("utf8") : content);

function checkDirectory(directory, files, label, stale) {
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(directory, name);
    if (!fs.existsSync(file) || fs.readFileSync(file, "utf8").replaceAll("\r\n", "\n") !== asText(content).replaceAll("\r\n", "\n")) stale.push(label + "/" + name);
  }
  if (fs.existsSync(directory)) {
    const expected = new Set(Object.keys(files));
    for (const entry of fs.readdirSync(directory, { recursive: true })) {
      const rel = entry.replaceAll("\\", "/");
      if (!expected.has(rel) && fs.statSync(path.join(directory, rel)).isFile()) stale.push(label + "/" + rel + " (unexpected)");
    }
  }
}

// Only run as a script; the tests require this module for the demo helpers.
if (require.main === module) {
(async () => {
  const { renderBreadcrumbs, renderFooter, renderHeader } = await import("../website/lib/site-shell.mjs");
  const { viewerFiles, workbenchFiles, redirect } = outputs({ renderBreadcrumbs, renderFooter, renderHeader });
  if (check) {
    const stale = [];
    checkDirectory(targetDir, { ...viewerFiles, "archive.html": redirect }, "website/dialogue", stale);
    checkDirectory(workbenchDir, workbenchFiles, "website/research/tools/dialogue-workbench", stale);
    if (stale.length) {
      console.error("Dialogue website output is stale: " + stale.join(", ") + "\nRun node tools/dialogue-viewer/build-website.cjs");
      process.exitCode = 1;
    } else console.log("website/dialogue and website/research/tools/dialogue-workbench are up to date (" +
      (Object.keys(viewerFiles).length + 1 + Object.keys(workbenchFiles).length) + " files)");
  } else {
    fs.rmSync(targetDir, { recursive: true, force: true });
    for (const [name, content] of Object.entries({ ...viewerFiles, "archive.html": redirect })) {
      const file = path.join(targetDir, name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content);
    }
    fs.rmSync(workbenchDir, { recursive: true, force: true });
    for (const [name, content] of Object.entries(workbenchFiles)) {
      const file = path.join(workbenchDir, name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content);
    }
    console.log("wrote " + (Object.keys(viewerFiles).length + 1) + " files to website/dialogue and " +
      Object.keys(workbenchFiles).length + " files to website/research/tools/dialogue-workbench");
  }
})();
}

module.exports = { root, sourceDir, targetDir, workbenchDir, redirectFile, loadDemoCollection, buildDemoDataset, demoApiFiles, outputs, redirectStub };
