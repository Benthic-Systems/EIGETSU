// SPDX-License-Identifier: GPL-3.0-only
// Generates the two hand-authored Explore pages from the shared shell and
// their page content templates. Usage: node tools/website/build-explore-pages.mjs [--check]
import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { renderBreadcrumbs, renderFooter, renderHeader } from "./lib/site-shell.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const check = process.argv.includes("--check");

const landingCss = "  <style>\n    @font-face { font-family: \"Cormorant Garamond\"; src: url(\"./fonts/CormorantGaramond-Regular.ttf\") format(\"truetype\"); font-style: normal; font-weight: 400; font-display: swap; }\n    @font-face { font-family: \"Cormorant Garamond\"; src: url(\"./fonts/CormorantGaramond-Bold.ttf\") format(\"truetype\"); font-style: normal; font-weight: 700; font-display: swap; }\n    @font-face { font-family: Inter; src: url(\"./fonts/Inter-Regular.ttf\") format(\"truetype\"); font-style: normal; font-weight: 400; font-display: swap; }\n    @font-face { font-family: Inter; src: url(\"./fonts/Inter-Bold.ttf\") format(\"truetype\"); font-style: normal; font-weight: 700; font-display: swap; }\n    :root {\n      --ink: var(--eigetsu-surface-canvas);\n      --paper: var(--eigetsu-text-primary);\n      --muted: var(--eigetsu-text-secondary);\n      --line: var(--eigetsu-border-default);\n      --content: 72rem;\n      font-family: var(--eigetsu-font-body);\n      font-synthesis: none;\n      text-rendering: optimizeLegibility;\n    }\n    * { box-sizing: border-box; }\n    html { scroll-behavior: auto; }\n    body {\n      margin: 0;\n      background: var(--ink);\n      color: var(--paper);\n      font-size: 1rem;\n      line-height: 1.65;\n    }\n    a { color: inherit; }\n    a:focus-visible, main:focus-visible { outline: 2px solid var(--paper); outline-offset: 5px; }\n    .hero {\n      min-height: min(780px, calc(100vh - 64px));\n      display: flex;\n      flex-direction: column;\n      padding: 1.5rem clamp(1.25rem, 6vw, 5.5rem) 2.4rem;\n      background: var(--eigetsu-atmosphere-horizon);\n      color: var(--eigetsu-atmosphere-hero-text);\n    }\n    .hero-inner, .scroll-cue, .section-inner {\n      width: min(100%, var(--content));\n      margin-inline: auto;\n    }\n    .hero-inner {\n      flex: 1;\n      display: flex;\n      flex-direction: column;\n      justify-content: center;\n      align-items: center;\n      text-align: center;\n      padding: 4.5rem 0 2rem;\n    }\n    h1, h2, h3 {\n      font-family: \"Cormorant Garamond\", Georgia, serif;\n      font-weight: 400;\n    }\n    h1 {\n      margin: 0;\n      font-size: clamp(3.4rem, 10vw, 6.8rem);\n      line-height: 1;\n      letter-spacing: 0.14em;\n      padding-left: 0.14em;\n    }\n    .hero-link {\n      margin-top: 2.2rem;\n      min-height: 44px;\n      display: inline-flex;\n      align-items: center;\n      padding: 0.35rem 0.25rem;\n      background: transparent;\n      border-bottom: 1px solid color-mix(in srgb, var(--eigetsu-atmosphere-hero-text) 60%, transparent);\n      color: var(--eigetsu-atmosphere-hero-text);\n      font-size: 1.25rem;\n      font-weight: 700;\n      text-decoration: none;\n    }\n    .hero-link:hover {\n      background: color-mix(in srgb, var(--eigetsu-surface-chrome) 30%, transparent);\n      border-bottom-color: var(--eigetsu-atmosphere-hero-text);\n    }\n    .scroll-cue {\n      display: flex;\n      justify-content: center;\n      min-height: 1.8rem;\n      color: var(--eigetsu-atmosphere-scroll-cue);\n      text-decoration: none;\n      font-size: 1.25rem;\n      line-height: 1;\n    }\n    /* Secondary in-page and Explore tool navigation inside the hero. */\n    .nav {\n      display: flex;\n      align-items: center;\n      flex-wrap: wrap;\n      justify-content: center;\n      gap: 0.15rem clamp(0.6rem, 1.8vw, 1.5rem);\n      width: min(100%, var(--content));\n      margin-inline: auto;\n      padding-bottom: 1rem;\n    }\n    .nav a {\n      min-height: 44px;\n      display: inline-flex;\n      align-items: center;\n      color: var(--eigetsu-atmosphere-hero-text);\n      font-size: 0.9rem;\n      text-decoration: none;\n      border-bottom: 1px solid transparent;\n    }\n    .nav a:hover { border-color: currentColor; }\n    .section {\n      padding: clamp(4.5rem, 9vw, 7.5rem) clamp(1.25rem, 6vw, 5.5rem);\n    }\n    .section-inner { max-width: 68rem; }\n    .section + .section { border-top: 1px solid var(--eigetsu-border-subtle); }\n    h2 {\n      max-width: 52rem;\n      margin: 0;\n      color: var(--paper);\n      font-size: clamp(2.5rem, 6vw, 4.2rem);\n      line-height: 1.05;\n    }\n    .lede {\n      max-width: 54rem;\n      margin: 1.35rem 0 0;\n      color: var(--paper);\n      font-size: clamp(1.1rem, 1.8vw, 1.4rem);\n      line-height: 1.55;\n    }\n    .intro {\n      max-width: 48rem;\n      margin: 1rem 0 0;\n      color: var(--muted);\n    }\n    .focus-grid, .repo-grid, .principles-grid, .getting-grid {\n      display: grid;\n      grid-template-columns: repeat(2, minmax(0, 1fr));\n      column-gap: clamp(2rem, 6vw, 5rem);\n    }\n    .focus-grid { margin-top: 2.5rem; }\n    .focus-item, .repo-item, .principle-item, .getting-item {\n      border-top: 1px solid var(--line);\n      padding: 1.25rem 0 1.4rem;\n    }\n    .focus-item h3, .repo-item h3, .principle-item h3 {\n      margin: 0;\n      font-size: 1.75rem;\n      line-height: 1.2;\n    }\n    .focus-item p, .principle-item p, .repo-item p {\n      margin: 0.45rem 0 0;\n      color: var(--muted);\n    }\n    .priority {\n      background: var(--eigetsu-surface-raised);\n    }\n    .priority .section-inner {\n      display: grid;\n      grid-template-columns: minmax(12rem, 0.75fr) minmax(0, 1.5fr);\n      gap: clamp(2rem, 7vw, 6rem);\n      align-items: start;\n    }\n    .priority h2 { font-size: clamp(2.4rem, 5vw, 3.7rem); }\n    .priority-name {\n      margin: 0;\n      color: var(--eigetsu-accent-warm);\n      font-size: 0.85rem;\n      font-weight: 700;\n      letter-spacing: 0.12em;\n      text-transform: uppercase;\n    }\n    .priority-copy h3 {\n      margin: 0 0 0.9rem;\n      font-size: clamp(2rem, 4vw, 3rem);\n      line-height: 1.1;\n    }\n    .priority-copy p { margin: 0 0 1rem; color: var(--muted); }\n    .priority-copy ul { margin: 1rem 0 0; padding-left: 1.2rem; color: var(--muted); }\n    .priority-copy li { padding: 0.25rem 0; }\n    .priority-note {\n      margin-top: 1.25rem !important;\n      color: var(--paper) !important;\n    }\n    .repo-grid, .principles-grid, .getting-grid { margin-top: 2rem; }\n    .repo-item h3 { font-family: Inter, system-ui, sans-serif; font-size: 1rem; font-weight: 700; }\n    .repo-item code { color: var(--paper); font-size: 0.9rem; font-weight: 400; }\n    .principle-item h3 { font-family: Inter, system-ui, sans-serif; font-size: 1rem; font-weight: 700; }\n    .getting-item { text-decoration: none; }\n    .getting-item strong { display: block; color: var(--paper); font-size: 1rem; font-weight: 700; }\n    .getting-item span { display: block; margin-top: 0.35rem; color: var(--muted); }\n    .getting-item:hover strong { text-decoration: underline; text-underline-offset: 0.2em; }\n    .scope {\n      max-width: 56rem;\n      margin-top: 1.5rem;\n      color: var(--muted);\n    }\n    @media (max-width: 760px) {\n      .focus-grid, .repo-grid, .principles-grid, .getting-grid { grid-template-columns: 1fr; }\n      .priority .section-inner { grid-template-columns: 1fr; gap: 1.5rem; }\n    }\n    @media (max-width: 640px) {\n      .hero { min-height: 88vh; min-height: 88svh; }\n      .hero-inner { padding: 3rem 0 1.5rem; }\n      .nav { justify-content: flex-start; gap: 0.1rem 0.9rem; }\n      .nav a { font-size: 0.875rem; }\n    }\n    @media (max-width: 360px) {\n      h1 { font-size: clamp(2rem, 15vw, 3.4rem); }\n    }\n  </style>";
const landingSections = await readFile(resolve(root, "tools/website/templates/landing-sections.html"), "utf8");
const archiveMain = await readFile(resolve(root, "tools/website/templates/archive-main.html"), "utf8");
const archiveDialog = await readFile(resolve(root, "tools/website/templates/archive-dialog.html"), "utf8");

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
      <h1 id="page-title" tabindex="-1">EIGETSU</h1>
      <a class="hero-link" href="#project">Explore the project</a>
    </div>
    <nav class="nav" aria-label="Explore tools and sections">
      <a href="#project">Project</a>
      <a href="#focus">Focus areas</a>
      <a href="./viewer/">Asset viewer</a>
      <a href="./dialogue/">Dialogue viewer</a>
      <a href="./archive/">Image archive</a>
      <a href="./research/tools/translation/">Translation Hub</a>
      <a href="#priority">Priority</a>
      <a href="#principles">Principles</a>
      <a href="#getting-started">Start here</a>
    </nav>
    <a class="scroll-cue" href="#project" aria-label="Continue to project overview">⌄</a>
  </section>

${landingSections}</main>
${renderFooter({ base: "." })}
<script type="module" src="./shared/theme/theme.js"></script>
<script src="./shared/site/site-menu.js"></script>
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

const outputs = [
  ["website/index.html", landing],
  ["website/archive/index.html", archive],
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
