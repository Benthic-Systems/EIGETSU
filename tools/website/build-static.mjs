// SPDX-License-Identifier: GPL-3.0-only
// Generates the global static files from the page registry and the shared
// shell: website/404.html, website/robots.txt and website/sitemap.xml.
// Usage: node tools/website/build-static.mjs [--check]
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { renderFooter, renderHeader } from "./lib/site-shell.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const check = process.argv.includes("--check");
const registry = JSON.parse(await readFile(resolve(root, "website/pages.json"), "utf8"));
// GitHub Pages serves this document at the requested missing URL, so every
// asset and link must be root-absolute rather than relative to that path.
const basePath = new URL(registry.baseUrl).pathname.replace(/\/$/, "");

const notFound = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#EDE6DA">
  <meta name="robots" content="noindex">
  <script src="${basePath}/shared/theme/theme-boot.js"></script>
  <link rel="icon" type="image/svg+xml" href="${basePath}/shared/theme/favicon.svg">
  <link rel="stylesheet" href="${basePath}/shared/theme/tokens.css">
  <link rel="stylesheet" href="${basePath}/shared/theme/themes.css">
  <link rel="stylesheet" href="${basePath}/shared/theme/components.css">
  <link rel="stylesheet" href="${basePath}/shared/site/site-shell.css">
  <meta name="description" content="The page you requested does not exist. Browse EIGETSU's Explore, Research and About sections.">
  <title>Page not found · EIGETSU</title>
</head>
<body>
${renderHeader({ section: null, base: basePath })}
<main id="main" class="eigetsu-page-main" tabindex="-1">
  <h1>Page not found</h1>
  <p>The page you requested does not exist, or it has moved.</p>
  <p>Try <a href="${basePath}/">Explore</a>, <a href="${basePath}/viewer/">the Asset Viewer</a>, <a href="${basePath}/dialogue/">the Dialogue Viewer</a>, <a href="${basePath}/archive/">the Image Archive</a>, <a href="${basePath}/research/tools/translation/">the Translation Hub</a> or the repository <a href="https://github.com/Benthic-Systems/EIGETSU">README</a>.</p>
</main>
${renderFooter({ base: basePath })}
<script type="module" src="${basePath}/shared/theme/theme.js"></script>
<script src="${basePath}/shared/site/site-menu.js"></script>
</body>
</html>
`;

const publicPages = registry.pages.filter(
  (page) => page.status === "live" && page.indexable !== false && ["explore", "research", "about"].includes(page.section)
);
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${publicPages.map((page) => `  <url><loc>${registry.baseUrl}${page.url}</loc></url>`).join("\n")}
</urlset>
`;

// A crawler policy, never access control: non-public records have no URL.
const robots = `User-agent: *
Allow: /

Sitemap: ${registry.baseUrl}/sitemap.xml
`;

const outputs = [
  ["website/404.html", notFound],
  ["website/robots.txt", robots],
  ["website/sitemap.xml", sitemap],
];

let stale = 0;
for (const [relative, content] of outputs) {
  const file = resolve(root, relative);
  if (check) {
    let current = "";
    try { current = await readFile(file, "utf8"); } catch (error) { if (error.code !== "ENOENT") throw error; }
    if (current.replaceAll("\r\n", "\n") !== content.replaceAll("\r\n", "\n")) {
      console.error(`Stale: ${relative} - run node tools/website/build-static.mjs`);
      stale++;
    }
  } else {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, content);
    console.log(`Wrote ${relative}`);
  }
}
if (check) {
  if (stale) process.exitCode = 1;
  else console.log("Static files are current.");
}
