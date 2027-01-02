// SPDX-License-Identifier: GPL-3.0-only
// Generates the hand-authored Explore pages from the shared shell and
// their page content templates. Usage: node tools/website/build-explore-pages.mjs [--check]
import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { renderBreadcrumbs, renderFooter, renderHeader } from "./lib/site-shell.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const check = process.argv.includes("--check");

const landingCss = '  <link rel="stylesheet" href="./shared/site/landing.css">';
const landingSections = await readFile(resolve(root, "tools/website/templates/landing-sections.html"), "utf8");
const archiveMain = await readFile(resolve(root, "tools/website/templates/archive-main.html"), "utf8");
const archiveDialog = await readFile(resolve(root, "tools/website/templates/archive-dialog.html"), "utf8");
const atlasMain = await readFile(resolve(root, "tools/website/templates/atlas-main.html"), "utf8");

const landing = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#EDE6DA">
  <script src="./shared/theme/theme-boot.js"></script>
  <link rel="icon" type="image/svg+xml" href="./shared/theme/favicon.svg">
  <link rel="stylesheet" href="./shared/theme/tokens.css">
  <link rel="stylesheet" href="./shared/theme/themes.css">
  <link rel="stylesheet" href="./shared/theme/components.css">
  <link rel="stylesheet" href="./shared/site/site-shell.css">
${landingCss}
  <meta name="description" content="A community-driven collection of research, tools, enhancements, and creative projects for Fate/Samurai Remnant.">
  <title>EIGETSU · Fate/Samurai Remnant Ecosystem</title>
  <link rel="canonical" href="https://benthic-systems.github.io/EIGETSU/">
  <meta property="og:title" content="EIGETSU · Fate/Samurai Remnant Ecosystem">
  <meta property="og:description" content="A community-driven collection of research, tools, enhancements, and creative projects for Fate/Samurai Remnant.">
  <meta property="og:type" content="website">
  <meta property="og:url" content="https://benthic-systems.github.io/EIGETSU/">
</head>
<body>
${renderHeader({ section: "explore", base: ".", currentPath: "" })}
<main id="main" tabindex="-1">
  <section class="hero" id="home" aria-labelledby="page-title">
    <div class="hero-inner">
      <h1 id="page-title">EIGETSU</h1>
      <p class="hero-subtitle">Explore Fate/Samurai Remnant.</p>
      <a class="hero-link" href="#explore">Explore the project</a>
    </div>
    <a class="scroll-cue" href="#explore" aria-label="Scroll down to the exploration tools"><span>Discover the tools</span></a>
  </section>

${landingSections}</main>
${renderFooter({ base: "." })}
<script type="module" src="./shared/theme/theme.js"></script>
<script src="./shared/site/site-menu.js"></script>
<script src="./shared/site/landing-reveal.js"></script>
</body>
</html>
`;

const archive = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#EDE6DA">
  <script src="../shared/theme/theme-boot.js"></script>
  <link rel="icon" type="image/svg+xml" href="../shared/theme/favicon.svg">
  <link rel="stylesheet" href="../shared/theme/tokens.css">
  <link rel="stylesheet" href="../shared/theme/themes.css">
  <link rel="stylesheet" href="../shared/theme/components.css">
  <link rel="stylesheet" href="../shared/site/site-shell.css">
  <meta name="description" content="Browse EIGETSU's visual collections, searchable by name, category and character.">
  <title>Image Archive · EIGETSU</title>
  <link rel="canonical" href="https://benthic-systems.github.io/EIGETSU/archive/">
  <meta property="og:title" content="Image Archive · EIGETSU">
  <meta property="og:description" content="Browse EIGETSU's visual collections, searchable by name, category and character.">
  <meta property="og:type" content="website">
  <meta property="og:url" content="https://benthic-systems.github.io/EIGETSU/archive/">
  <!-- Production CSP: exact prospective media API origin only (flag OFF by default). Local dev preview needs the documented CSP variant (replace API origin with http://127.0.0.1:18768). -->
  <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https://eigetsu-media-api.throbbing-breeze-6683.workers.dev; connect-src 'self' https://eigetsu-media-api.throbbing-breeze-6683.workers.dev; object-src 'none'; base-uri 'none'; form-action 'none'">
  <link rel="stylesheet" href="./archive.css">
  <script type="module" src="./archive.js"></script>
</head>
<body>
${renderHeader({ section: "explore", base: "..", currentPath: "archive/" })}
${renderBreadcrumbs([{ label: "Explore", path: "" }, { label: "Image Archive" }], { base: ".." })}
${archiveMain.replace('<main id="main">', '<main id="main" tabindex="-1">')}
${renderFooter({ base: ".." })}
${archiveDialog}<script type="module" src="../shared/theme/theme.js"></script>
<script src="../shared/site/site-menu.js"></script>
</body>
</html>
`;

// Staged route: registered as planned, noindex, and not linked from the shell.
// Portraits a visitor picks are blob: URLs; nothing leaves the page.
const atlas = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#EDE6DA">
  <meta name="robots" content="noindex">
  <script src="../shared/theme/theme-boot.js"></script>
  <link rel="icon" type="image/svg+xml" href="../shared/theme/favicon.svg">
  <link rel="stylesheet" href="../shared/theme/tokens.css">
  <link rel="stylesheet" href="../shared/theme/themes.css">
  <link rel="stylesheet" href="../shared/theme/components.css">
  <link rel="stylesheet" href="../shared/site/site-shell.css">
  <meta name="description" content="An interactive web of character relationships in Fate/Samurai Remnant. Contains full story spoilers.">
  <title>Character Atlas · EIGETSU</title>
  <link rel="canonical" href="https://benthic-systems.github.io/EIGETSU/atlas/">
  <meta property="og:title" content="Character Atlas · EIGETSU">
  <meta property="og:description" content="An interactive web of character relationships in Fate/Samurai Remnant. Contains full story spoilers.">
  <meta property="og:type" content="website">
  <meta property="og:url" content="https://benthic-systems.github.io/EIGETSU/atlas/">
  <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'">
  <link rel="stylesheet" href="./atlas.css">
  <script type="module" src="./atlas.js"></script>
</head>
<body>
${renderHeader({ section: "explore", base: "..", currentPath: "atlas/" })}
${renderBreadcrumbs([{ label: "Explore", path: "" }, { label: "Character Atlas" }], { base: ".." })}
${atlasMain}${renderFooter({ base: ".." })}
<script type="module" src="../shared/theme/theme.js"></script>
<script src="../shared/site/site-menu.js"></script>
</body>
</html>
`;

const outputs = [
  ["website/index.html", landing],
  ["website/archive/index.html", archive],
  ["website/atlas/index.html", atlas],
];
let stale = 0;
for (const [relative, content] of outputs) {
  const file = resolve(root, relative);
  if (check) {
    let current = "";
    try { current = await readFile(file, "utf8"); } catch (error) { if (error.code !== "ENOENT") throw error; }
    if (current.replaceAll("\r\n", "\n") !== content.replaceAll("\r\n", "\n")) {
      console.error(`Stale: ${relative} - run node tools/website/build-explore-pages.mjs`);
      stale++;
    }
  } else {
    await writeFile(file, content);
    console.log("Wrote " + relative);
  }
}
if (check) {
  if (stale) process.exitCode = 1;
  else console.log("Explore hand-authored pages are current.");
}
