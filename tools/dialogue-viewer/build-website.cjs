#!/usr/bin/env node
/* Builds the EIGETSU website copy of the Dialogue Viewer.
   The source of truth is this directory; website/dialogue/ is generated.
   Run with --check to verify the committed copy is current. */
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const sourceDir = __dirname;
const root = path.resolve(sourceDir, "..", "..");
const targetDir = path.join(root, "website", "dialogue");
const check = process.argv.includes("--check");

const read = name => fs.readFileSync(path.join(sourceDir, name), "utf8");

const siteBrand = `<div class="bar-left">
      <a class="brand" href="../" aria-label="EIGETSU home">
        <svg class="site-mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
          <defs><mask id="dialogue-moon-cutout"><rect width="32" height="32" fill="white"/><circle cx="20" cy="10" r="10" fill="black"/></mask></defs>
          <circle cx="14" cy="16" r="11" fill="currentColor" mask="url(#dialogue-moon-cutout)"/>
        </svg>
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
  html = html.replace(/<html lang="en">/, '<html lang="en" data-theme-fixed="dark">');
  // The site page keeps the landing page's dark identity instead of the
  // viewer's saved system/light/dark preference.
  html = html.replace(/<script>\s*\/\/ Resolve the saved appearance[\s\S]*?<\/script>/, `<script>
    document.documentElement.setAttribute("data-theme", "dark");
    document.documentElement.setAttribute("data-theme-preference", "dark");
    try {
      var mode = localStorage.getItem("eigetsu-dialogue-mode") || "research";
      if (["story", "reader", "research"].indexOf(mode) < 0) mode = "research";
      document.documentElement.setAttribute("data-mode", mode);
    } catch (error) { document.documentElement.setAttribute("data-mode", "research"); }
  <\/script>`);
  html = html.replace(/<div class="brand">[\s\S]*?<\/div>\s*(?=<div class="top-actions">)/, siteBrand);
  html = html.replace(/<link rel="stylesheet" href="fatesr.css">/, '<link rel="stylesheet" href="fatesr.css">\n  <link rel="stylesheet" href="site.css">');
  return html;
}

const outputs = {
  "index.html": page(),
  "styles.css": read("styles.css"),
  // The site fonts live one level up, shared with the landing page.
  "fatesr.css": read("fatesr.css").replaceAll('url("fonts/', 'url("../fonts/'),
  "site.css": read("site.css"),
  "arch-core.js": read("arch-core.js"),
  "game-folder.js": read("game-folder.js"),
  "fatesr.js": read("fatesr.js"),
  "fatesr-worker.js": read("fatesr-worker.js")
};

const stale = [];
if (check) {
  for (const [name, content] of Object.entries(outputs)) {
    const file = path.join(targetDir, name);
    if (!fs.existsSync(file) || fs.readFileSync(file, "utf8") !== content) stale.push(name);
  }
  if (stale.length) {
    console.error("website/dialogue is stale: " + stale.join(", ") + "\nRun node tools/dialogue-viewer/build-website.cjs");
    process.exitCode = 1;
  } else console.log("website/dialogue is up to date (" + Object.keys(outputs).length + " files)");
} else {
  fs.mkdirSync(targetDir, { recursive: true });
  for (const [name, content] of Object.entries(outputs)) fs.writeFileSync(path.join(targetDir, name), content);
  console.log("wrote " + Object.keys(outputs).length + " files to website/dialogue");
}
