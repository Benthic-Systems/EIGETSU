// SPDX-License-Identifier: GPL-3.0-only
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { escapeHtml as esc, href, renderHeader, renderFooter, renderBreadcrumbs, siteBase, PRODUCTION_BASE } from "../website/lib/site-shell.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const out = resolve(root, "website/research/tools/translation");
const check = process.argv.includes("--check");
const manifest = JSON.parse(await readFile(resolve(here, "projects.json"), "utf8"));
const files = new Map();
function shell({ title, description, depth, path, crumbs, body }) {
  const base = siteBase(depth);
  return `<!doctype html>
<html lang="en" data-theme-fixed="shared">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <script src="${base}/shared/theme/theme-boot.js"></script>
  <link rel="icon" type="image/svg+xml" href="${base}/shared/theme/favicon.svg">
  <link rel="stylesheet" href="${base}/shared/theme/tokens.css">
  <link rel="stylesheet" href="${base}/shared/theme/themes.css">
  <link rel="stylesheet" href="${base}/shared/theme/components.css">
  <link rel="stylesheet" href="${base}/shared/site/site-shell.css">
  <link rel="stylesheet" href="${depth === 3 ? "./" : "../"}style.css">
  <meta name="robots" content="noindex, nofollow">
  <meta name="description" content="${esc(description)}">
  <title>${esc(title)} · EIGETSU</title>
  <link rel="canonical" href="${PRODUCTION_BASE}/${path}">
  <meta property="og:title" content="${esc(title)} · EIGETSU">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:type" content="website">
  <meta property="og:url" content="${PRODUCTION_BASE}/${path}">
</head>
<body>
${renderHeader({ section: "research", base, currentPath: path })}
${renderBreadcrumbs(crumbs, { base })}
<main id="main" class="translation-main" tabindex="-1">
${body}
</main>
${renderFooter({ base })}
<script type="module" src="${base}/shared/theme/theme.js"></script>
<script src="${base}/shared/site/site-menu.js"></script>
<script type="module" src="${depth === 3 ? "./" : "../"}app.mjs"></script>
</body>
</html>
`;
}
const card = p => `<article class="project-card" data-project-card data-kind="${esc(p.kind)}" data-method="${esc(p.method)}" data-language="${esc(p.code)}">
  <div class="card-top"><span class="project-kind">${p.kind === "eigetsu" ? "EIGETSU project" : "Independent community"}</span><span class="status-pill">${esc(p.status)}</span></div>
  <h3>${esc(p.language)}</h3>
  <p class="card-author">${esc(p.author)} · ${esc(p.method)}</p>
  <dl class="project-meta">
    <div><dt>Version</dt><dd>${esc(p.version || "Unknown")}</dd></div>
    <div><dt>Release</dt><dd>${esc(p.releaseDate || "Unknown")}</dd></div>
    <div class="wide"><dt>Scope</dt><dd>${esc(p.scope)}</dd></div>
    <div class="wide"><dt>Progress</dt><dd>${p.progress ? `Translation ${p.progress.translation}% · Review ${p.progress.review}% (${esc(p.progress.basis)})` : "Unknown"}</dd></div>
  </dl>
  <p class="card-note">${esc(p.note)}</p>
  <div class="card-foot">${p.source ? `<a href="${esc(p.source)}" target="_blank" rel="noopener noreferrer">Project information ↗</a>` : '<a href="./workbench/">Open local workbench →</a>'}${p.authorSource ? `\n    <a href="${esc(p.authorSource)}" target="_blank" rel="noopener noreferrer">Author forum ↗</a>` : ""}
    <span>Checked ${esc(p.checked)}</span></div>
</article>`;
const sharedCrumbs = [
  { label: "Research", path: "research/" },
  { label: "Development Tools", path: "research/tools/" }
];
const hub = `  <section class="hub-intro">
    <div>
      <p class="eyebrow">Development tools · Localization</p>
      <h1>Translation Hub</h1>
      <p class="intro-copy">Track language projects and prepare human translations with Japanese and English context. Work privately in your browser and hand off reviewed text for offline packaging.</p>
      <a class="primary-link" href="./workbench/">Open Translation Workbench <span aria-hidden="true">→</span></a>
    </div>
    <aside class="focus-panel" aria-label="Current EIGETSU focus">
      <p class="eyebrow">Current EIGETSU focus</p>
      <h2>Spanish</h2>
      <p><span class="status-pill">Offline candidate</span></p>
      <p>Spanish glyph coverage and other UI fonts require runtime validation.</p>
      <p class="muted">Human translation and review remain separate from font testing.</p>
      <p class="local-progress" id="local-progress" role="status">Open the workbench to start a local draft.</p>
    </aside>
  </section>
  <section class="tracker" aria-labelledby="tracker-title">
    <div class="section-heading"><div><p class="eyebrow">Project directory</p><h2 id="tracker-title">Language project tracker</h2></div><p class="muted">Source-backed project information</p></div>
    <p class="section-copy">EIGETSU work and independent fan projects are listed separately. External projects are unaffiliated, and progress is shown only when reported by a source.</p>
    <div class="tracker-filters">
      <label>Search projects<input id="project-search" type="search" placeholder="Language, author or scope"></label>
      <label>Project type<select id="project-kind"><option value="">All projects</option><option value="eigetsu">EIGETSU</option><option value="community">Independent community</option></select></label>
      <label>Method<select id="project-method"><option value="">All methods</option><option>Human-led</option><option>Machine-assisted</option><option>Unknown</option></select></label>
    </div>
    <p id="project-count" class="muted" role="status" aria-live="polite">${manifest.projects.length} projects</p>
    <div class="project-grid">${manifest.projects.map(card).join("\n")}</div>
    <p id="no-projects" hidden>No projects match these filters.</p>
    <p class="muted directory-note">Links lead to project information. No game files or language packs are hosted here. Dates reflect the latest source review, and external claims may change.</p>
  </section>`;
const workbench = await readFile(resolve(here, "workbench.html"), "utf8");
files.set("index.html", shell({ title: "Translation Hub", description: "Track EIGETSU and independent language projects and open the private human translation workbench.", depth: 3, path: "research/tools/translation/", crumbs: [...sharedCrumbs, { label: "Translation Hub" }], body: hub }));
files.set("workbench/index.html", shell({ title: "Translation Workbench", description: "Edit and review Spanish dialogue locally with Japanese and English context, chapter filters and CSV export.", depth: 4, path: "research/tools/translation/workbench/", crumbs: [...sharedCrumbs, { label: "Translation Hub", path: "research/tools/translation/" }, { label: "Translation Workbench" }], body: workbench }));
for (const name of ["core.mjs", "demo.mjs", "app.mjs", "style.css", "projects.json"]) {
  files.set(name, await readFile(resolve(here, name), "utf8"));
}
let stale = 0;
for (const [name, content] of files) {
  const target = resolve(out, name);
  if (check) {
    let actual = "";
    try { actual = await readFile(target, "utf8"); } catch (e) { if (e.code !== "ENOENT") throw e; }
    if (actual.replaceAll("\r\n", "\n") !== content.replaceAll("\r\n", "\n")) { console.error("Stale:", name); stale++; }
  } else {
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content);
  }
}
if (stale) process.exitCode = 1;
else console.log(check ? "Translation output is current." : "Built private Translation Hub and Workbench.");
