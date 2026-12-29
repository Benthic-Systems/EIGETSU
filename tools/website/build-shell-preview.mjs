// SPDX-License-Identifier: GPL-3.0-only
// Writes the isolated shell preview in docs/website/prototypes/.
// The preview lives outside the deployed site, so it reaches the real assets
// with a relative prefix while the shell links preview the target site paths.
// Usage: node tools/website/build-shell-preview.mjs [--check]
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { renderBreadcrumbs, renderFooter, renderHeader } from "./lib/site-shell.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const output = resolve(root, "docs/website/prototypes/shell-preview.html");
const assetBase = "../../../website";
const check = process.argv.includes("--check");

const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#EDE6DA">
  <meta name="robots" content="noindex">
  <script src="${assetBase}/shared/theme/theme-boot.js"></script>
  <link rel="icon" type="image/svg+xml" href="${assetBase}/shared/theme/favicon.svg">
  <link rel="stylesheet" href="${assetBase}/shared/theme/tokens.css">
  <link rel="stylesheet" href="${assetBase}/shared/theme/themes.css">
  <link rel="stylesheet" href="${assetBase}/shared/theme/components.css">
  <link rel="stylesheet" href="${assetBase}/shared/site/site-shell.css">
  <title>Shared shell preview · EIGETSU</title>
  <style>
    body { margin: 0; }
    .demo-main { max-width: 72rem; margin-inline: auto; padding: 2rem clamp(1rem, 4vw, 2rem) 1rem; }
    .demo-main h1 { font-family: var(--eigetsu-font-display); font-weight: 400; }
    .demo-note { border: 1px solid var(--eigetsu-border-default); background: var(--eigetsu-surface-panel); border-radius: var(--eigetsu-radius-md); padding: 0.75rem 1rem; color: var(--eigetsu-text-secondary); }
    .demo-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr)); gap: 1rem; margin-top: 1.5rem; }
    .demo-card { border: 1px solid var(--eigetsu-border-default); background: var(--eigetsu-surface-panel); border-radius: var(--eigetsu-radius-md); padding: 1rem; }
    .demo-card h2 { margin-top: 0; font-size: 1.15rem; }
  </style>
</head>
<body>
${renderHeader({ section: "explore", base: assetBase, currentPath: "" })}
${renderBreadcrumbs([{ label: "Explore", path: "" }, { label: "Shared shell preview" }], { base: assetBase })}
<main id="main" class="demo-main" tabindex="-1">
  <h1>Shared shell preview</h1>
  <p class="demo-note">Isolated prototype for Phase B. Sample content only; the shell links point at the target site paths and the page is not part of the deployed site.</p>
  <div class="demo-grid">
    <section class="demo-card">
      <h2>Header</h2>
      <p>Moon home mark, the three primary links and the existing theme control. Resize below 720 px to use the Menu disclosure.</p>
    </section>
    <section class="demo-card">
      <h2>Breadcrumbs</h2>
      <p>The trail mirrors the URL hierarchy and marks the current page without linking it.</p>
    </section>
    <section class="demo-card">
      <h2>Footer</h2>
      <p>Three link columns, the non-affiliation sentence and the licensing line.</p>
    </section>
  </div>
</main>
${renderFooter({ base: assetBase })}
<script type="module" src="${assetBase}/shared/theme/theme.js"></script>
<script src="${assetBase}/shared/site/site-menu.js"></script>
</body>
</html>
`;

if (check) {
  let current = "";
  try { current = await readFile(output, "utf8"); } catch (error) { if (error.code !== "ENOENT") throw error; }
  if (current !== html) {
    console.error("Shell preview is stale: run node tools/website/build-shell-preview.mjs");
    process.exitCode = 1;
  } else {
    console.log("Shell preview is current.");
  }
} else {
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, html);
  console.log("Wrote " + output);
}
