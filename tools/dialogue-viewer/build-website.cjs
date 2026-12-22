#!/usr/bin/env node
/* Builds the EIGETSU website copy of the Dialogue Viewer.
   The source of truth is this directory; website/dialogue/ is generated.
   Run with --check to verify the committed copy is current.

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

const siteBrand = `<div class="bar-left">
      <a class="brand" href="../" aria-label="EIGETSU home">
        <img class="eigetsu-moon" src="../shared/theme/moon.svg" alt="" width="34" height="34">
        <div class="brand-title">Dialogue Viewer</div>
      </a>
      <nav class="site-nav" aria-label="Main navigation">
        <a href="../">Home</a>
        <a href="./" aria-current="page">Dialogue viewer</a>
        <a href="../viewer/">Asset viewer</a>
        <a href="../archive/">Image archive</a>
      </nav>
    </div>`;

function page() {
  let html = read("fatesr.html");
  html = html.replace(/<title>[^<]*<\/title>/, "<title>Dialogue viewer · EIGETSU</title>");
  // The marker keeps the runtime from re-applying a saved or system theme.
  html = html.replace(/<html lang="en">/, '<html lang="en" data-theme-fixed="shared">');
  // The site page keeps the landing page's dark identity instead of the
  // viewer's saved system/light/dark preference.
  html = html.replace(/<script>\s*\/\/ Resolve the saved appearance[\s\S]*?<\/script>/, `<script>
    try {
      var mode = localStorage.getItem("eigetsu-dialogue-mode") || "research";
      if (["story", "reader", "research"].indexOf(mode) < 0) mode = "research";
      document.documentElement.setAttribute("data-mode", mode);
    } catch (error) { document.documentElement.setAttribute("data-mode", "research"); }
  <\/script>`);
  html = html.replace('<link rel="stylesheet" href="styles.css">', sharedHead + '\n  <link rel="stylesheet" href="styles.css">');
  html = html.replace(/<div class="brand">[\s\S]*?<\/div>\s*(?=<div class="top-actions">)/, siteBrand);
  html = html.replace('<div class="top-actions">', '<div class="top-actions">\n      ' + themeControl);
  html = html.replace(/<link rel="stylesheet" href="fatesr.css">/, '<link rel="stylesheet" href="fatesr.css">\n  <link rel="stylesheet" href="site.css">');
  // The public preview points at its synthetic demo API by default.
  const anchor = '  <script src="hosted-client.js"></script>';
  if (html.split(anchor).length - 1 !== 1) throw new Error("hosted-client.js script tag not found exactly once.");
  html = html.replace(anchor, '  <script>window.EIGETSU_HOSTED_BASE = "./demo-api";</script>\n' + anchor);
  html = html.replace("</body>", '<script type="module" src="../shared/theme/theme.js"></script>\n<script src="reading-theme.js"></script>\n</body>');
  return html;
}

function archivePage() {
  let html = read("index.html");
  html = html.replace('<meta name="color-scheme" content="light">', '<meta name="color-scheme" content="light dark">');
  html = html.replace("<head>", "<head>\n" + sharedHead);
  html = html.replace('<link rel="stylesheet" href="styles.css">',
    '<link rel="stylesheet" href="styles.css">\n  <link rel="stylesheet" href="site.css">');
  html = html.replace(/<svg class="brand-mark"[\s\S]*?<\/svg>/,
    '<img class="eigetsu-moon" src="../shared/theme/moon.svg" alt="" width="34" height="34">');
  html = html.replace('<div class="top-actions">', '<div class="top-actions">\n      ' + themeControl);
  html = html.replace("</body>", '<script type="module" src="../shared/theme/theme.js"></script>\n</body>');
  return html;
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

function outputs() {
  const collection = loadDemoCollection();
  const demo = demoApiFiles(collection);
  const files = {
    "index.html": page(),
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
    "text-format.js": read("text-format.js"),
    // The import-based archive shell and its dependencies.
    "archive.html": archivePage(),
    "reading-theme.js": read("reading-theme.js"),
    "app.js": read("app.js"),
    "core.js": read("core.js"),
    "demo.js": read("demo.js")
  };
  for (const [name, content] of Object.entries(demo.files)) files["demo-api/" + name] = content;
  return { files, manifest: demo.manifest };
}

const asText = content => (Buffer.isBuffer(content) ? content.toString("utf8") : content);

// Only run as a script; the tests require this module for the demo helpers.
if (require.main === module) {
const { files } = outputs();
if (check) {
  const stale = [];
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(targetDir, name);
    if (!fs.existsSync(file) || fs.readFileSync(file, "utf8") !== asText(content)) stale.push(name);
  }
  if (fs.existsSync(targetDir)) {
    const expected = new Set(Object.keys(files));
    for (const entry of fs.readdirSync(targetDir, { recursive: true })) {
      const rel = entry.replaceAll("\\", "/");
      if (!expected.has(rel) && fs.statSync(path.join(targetDir, rel)).isFile()) stale.push(rel + " (unexpected)");
    }
  }
  if (stale.length) {
    console.error("website/dialogue is stale: " + stale.join(", ") + "\nRun node tools/dialogue-viewer/build-website.cjs");
    process.exitCode = 1;
  } else console.log("website/dialogue is up to date (" + Object.keys(files).length + " files)");
} else {
  fs.rmSync(targetDir, { recursive: true, force: true });
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(targetDir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
  console.log("wrote " + Object.keys(files).length + " files to website/dialogue");
}
}

module.exports = { root, sourceDir, targetDir, loadDemoCollection, buildDemoDataset, demoApiFiles, outputs };
