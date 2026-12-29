// SPDX-License-Identifier: GPL-3.0-only
// Deterministic static build for the EIGETSU Research section.
// Usage: node tools/website/build-research.mjs [--check]
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { EVIDENCE_LABELS, STATUS_LABELS } from "./lib/publication-schema.mjs";
import { renderMarkdown } from "./lib/markdown.mjs";
import { buildSearchIndex, publicationUrl } from "./lib/search-index.mjs";
import { escapeHtml, href, renderBreadcrumbs, renderFooter, renderHeader, siteBase, PRODUCTION_BASE } from "./lib/site-shell.mjs";
import { loadResearch, validateResearchData, validateGeneratedPages } from "./validate-research.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const check = process.argv.includes("--check");

function pageHead({ title, description, canonicalPath, base, extra = "" }) {
  const canonical = PRODUCTION_BASE + canonicalPath;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#EDE6DA">
  <script src="${base}/shared/theme/theme-boot.js"></script>
  <link rel="icon" type="image/svg+xml" href="${base}/shared/theme/favicon.svg">
  <link rel="stylesheet" href="${base}/shared/theme/tokens.css">
  <link rel="stylesheet" href="${base}/shared/theme/themes.css">
  <link rel="stylesheet" href="${base}/shared/theme/components.css">
  <link rel="stylesheet" href="${base}/shared/site/site-shell.css">
  <link rel="stylesheet" href="${base}/research/research.css">
  <meta name="description" content="${escapeHtml(description)}">
  <title>${escapeHtml(title)}</title>
  <link rel="canonical" href="${canonical}">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:type" content="website">
  <meta property="og:url" content="${canonical}">
${extra}</head>
<body>
${renderHeader({ section: "research", base, currentPath: canonicalPath })}`;
}

function pageFoot({ base }) {
  return `${renderFooter({ base })}
<script type="module" src="${base}/shared/theme/theme.js"></script>
<script src="${base}/shared/site/site-menu.js"></script>
</body>
</html>
`;
}

function badge(label, kind, value) {
  return `<span class="eigetsu-badge ${kind}" data-${kind === "eigetsu-badge--status" ? "status" : "evidence"}="${escapeHtml(value)}">${escapeHtml(label)}</span>`;
}

function entryCard(entry, { base, level = "h2" }) {
  return `      <li class="eigetsu-result-item">
        <div class="eigetsu-badges">
          ${badge("Status: " + STATUS_LABELS[entry.status], "eigetsu-badge--status", entry.status)}
          ${badge("Evidence: " + EVIDENCE_LABELS[entry.evidence], "eigetsu-badge--evidence", entry.evidence)}
        </div>
        <${level}><a href="${escapeHtml(href(base, "research/publications/" + entry.id.toLowerCase() + "/"))}">${escapeHtml(entry.title)}</a></${level}>
        <p class="eigetsu-result-meta">${escapeHtml(entry.id)} · Published ${escapeHtml(entry.published)}</p>
        <p>${escapeHtml(entry.abstract)}</p>
      </li>`;
}

function renderLanding({ taxonomy, entries, categoryCounts }) {
  const base = siteBase(1);
  const crumbs = renderBreadcrumbs([{ label: "Research" }], { base });
  const cards = taxonomy.categories.map((category) => `      <a class="eigetsu-tool-card" href="${escapeHtml(href(base, category.url.replace(/^\//, "")))}">
        <h2>${escapeHtml(category.label)}</h2>
        <p>${escapeHtml(category.description)} (${categoryCounts.get(category.id) || 0} publications)</p>
      </a>`).join("\n");
  const latest = entries.slice(0, 5).map((entry) => entryCard(entry, { base })).join("\n");
  return pageHead({
    title: "Research · EIGETSU",
    description: "Evidence-graded EIGETSU research publications, categories and searchable indexes for Fate/Samurai Remnant tooling and formats.",
    canonicalPath: "/research/",
    base,
  }) + `
${crumbs}
<main id="main" class="eigetsu-research-main" tabindex="-1">
  <div class="eigetsu-page-intro">
    <p class="eigetsu-eyebrow">Research</p>
    <h1>Research</h1>
    <p class="eigetsu-lede">Evidence-graded findings from the EIGETSU community: categories, searchable publications, and permanent records with revision history.</p>
  </div>
  <div class="eigetsu-callout">
    <p><strong>Demonstration content:</strong> the publications currently available are synthetic fixtures used to prove the research pipeline. They contain no actual EIGETSU research findings.</p>
  </div>
  <p><a href="${escapeHtml(href(base, "research/publications/"))}">Browse and search all publications</a></p>
  <h2 class="eigetsu-section-heading">Categories</h2>
  <div class="eigetsu-card-grid">
${cards}
      <a class="eigetsu-tool-card" href="${escapeHtml(href(base, "research/publications/"))}">
        <h2>Searchable Publications</h2>
        <p>Search and filter all public research records by category, evidence and status. (${entries.length} publications)</p>
      </a>
  </div>
  <h2 class="eigetsu-section-heading">Latest publications</h2>
  <ul class="eigetsu-result-list">
${latest}
  </ul>
</main>
${pageFoot({ base })}`;
}

function renderCategoryHub({ category, entries }) {
  const base = siteBase(2);
  const slug = category.url.replace(/^\/research\//, "").replace(/\/$/, "");
  const canonicalPath = `/research/${slug}/`;
  const crumbs = renderBreadcrumbs([
    { label: "Research", path: "research/" },
    { label: category.label },
  ], { base });
  const cards = entries.length
    ? entries.map((entry) => entryCard(entry, { base })).join("\n")
    : '      <li class="eigetsu-result-item eigetsu-empty">No public publications in this category yet.</li>';
  // Non-publication tools live under Development Tools; no synthetic
  // publication is invented to populate this hub.
  const toolsSection = category.id === "development-tools" ? `
  <h2 class="eigetsu-section-heading">Tools</h2>
  <div class="eigetsu-card-grid">
      <a class="eigetsu-tool-card" href="${escapeHtml(href(base, "research/tools/dialogue-workbench/"))}">
        <h3>Dialogue Workbench</h3>
        <p>Local browser workbench for importing, merging, filtering and exporting bilingual dialogue collections from your own permitted scripts. Files stay on your device.</p>
      </a>
      <a class="eigetsu-tool-card" href="${escapeHtml(href(base, "research/tools/translation/"))}">
        <h3>Translation Hub</h3>
        <p>Track language projects and open the local human translation workbench.</p>
      </a>
  </div>` : "";
  return pageHead({
    title: `${category.label} · EIGETSU Research`,
    description: `${category.description} Browse EIGETSU research publications in ${category.label}.`,
    canonicalPath,
    base,
  }) + `
${crumbs}
<main id="main" class="eigetsu-research-main" tabindex="-1">
  <div class="eigetsu-page-intro">
    <p class="eigetsu-eyebrow">Research category</p>
    <h1>${escapeHtml(category.label)}</h1>
    <p class="eigetsu-lede">${escapeHtml(category.description)}</p>
  </div>${toolsSection}
  <h2 class="eigetsu-section-heading">Publications (${entries.length})</h2>
  <ul class="eigetsu-result-list">
${cards}
  </ul>
</main>
${pageFoot({ base })}`;
}

function renderPublicationsIndex({ taxonomy, entries }) {
  const base = siteBase(2);
  const crumbs = renderBreadcrumbs([
    { label: "Research", path: "research/" },
    { label: "Searchable Publications" },
  ], { base });
  const categoryOptions = taxonomy.categories
    .map((c) => `            <option value="${escapeHtml(c.id)}">${escapeHtml(c.label)}</option>`).join("\n");
  const staticList = entries
    .slice()
    .sort((a, b) => b.published.localeCompare(a.published) || a.id.localeCompare(b.id))
    .slice(0, 5)
    .map((entry) => entryCard(entry, { base })).join("\n");
  return pageHead({
    title: "Publications · EIGETSU Research",
    description: "Search and filter public EIGETSU research publications by keyword, category, evidence classification and status.",
    canonicalPath: "/research/publications/",
    base,
    extra: '  <script type="module" src="./search.js"></script>\n',
  }) + `
${crumbs}
<main id="main" class="eigetsu-research-main" tabindex="-1">
  <div class="eigetsu-page-intro">
    <p class="eigetsu-eyebrow">Research</p>
    <h1>Searchable Publications</h1>
    <p class="eigetsu-lede">Search public EIGETSU research records by title, keywords, abstract and section headings, then filter by category, evidence and status.</p>
  </div>
  <div class="eigetsu-callout">
    <p><strong>Synthetic demonstration records only.</strong> No actual EIGETSU research is published here; draft, under-review and restricted records are excluded.</p>
  </div>
  <form class="eigetsu-search" id="eigetsu-search-form" action="./" method="get">
    <div>
      <label for="eigetsu-search-query">Search publications</label>
      <input id="eigetsu-search-query" name="q" type="search" autocomplete="off" aria-describedby="eigetsu-search-help">
      <p id="eigetsu-search-help">Matches title, keywords, tags, abstract and headings. Ranking favours title, then keywords, abstract and headings.</p>
    </div>
    <div class="eigetsu-filter-group" role="group" aria-label="Publication filters">
      <fieldset>
        <legend>Category</legend>
        <select id="eigetsu-filter-category" name="category">
          <option value="">All categories</option>
${categoryOptions}
        </select>
      </fieldset>
      <fieldset>
        <legend>Evidence</legend>
        <select id="eigetsu-filter-evidence" name="evidence">
          <option value="">All evidence</option>
          <option value="verified">Verified</option>
          <option value="strongly-supported">Strongly supported</option>
          <option value="hypothesis">Hypothesis</option>
          <option value="unknown">Unknown</option>
        </select>
      </fieldset>
      <fieldset>
        <legend>Status</legend>
        <select id="eigetsu-filter-status" name="status">
          <option value="">All public statuses</option>
          <option value="published">Published</option>
          <option value="superseded">Superseded</option>
        </select>
      </fieldset>
    </div>
  </form>
  <p class="eigetsu-result-count" id="eigetsu-result-count" role="status" aria-live="polite">Loading publications…</p>
  <ul class="eigetsu-result-list" id="eigetsu-result-list">
${staticList}
  </ul>
  <div class="eigetsu-pagination" id="eigetsu-pagination" aria-label="Pagination"></div>
  <noscript><p id="eigetsu-noscript-results">Showing the five most recent public publications. Enable JavaScript for full search and filtering.</p></noscript>
</main>
${pageFoot({ base })}`;
}

function renderPublication({ record, body, headings, taxonomy, byId }) {
  const base = siteBase(3);
  const canonicalPath = publicationUrl(record.id);
  const category = taxonomy.categories.find((c) => c.id === record.category);
  const crumbs = renderBreadcrumbs([
    { label: "Research", path: "research/" },
    { label: category.label, path: category.url.replace(/^\//, "") },
    { label: record.title },
  ], { base });
  const { html: bodyHtml } = renderMarkdown(body, { references: record.references ?? [] });
  const toc = headings.filter((h) => h.level <= 3)
    .map((h) => `        <li><a href="#${escapeHtml(h.id)}">${escapeHtml(h.text)}</a></li>`).join("\n");
  const authors = record.authors.map((a) => a.role ? `${a.name} (${a.role})` : a.name).join(", ");
  const tags = (record.tags ?? []).map((tag) => `        <li>${escapeHtml(tag)}</li>`).join("\n");

  let successorBanner = "";
  if (record.status === "superseded" && record.supersededBy) {
    const successor = byId.get(record.supersededBy);
    const target = href(base, "research/publications/" + record.supersededBy.toLowerCase() + "/");
    successorBanner = `  <div class="eigetsu-callout" role="note">
    <p><strong>Superseded publication</strong></p>
    <p>This synthetic demonstration record has been superseded by <a href="${escapeHtml(target)}">${escapeHtml(successor.title)} (${escapeHtml(record.supersededBy)})</a>.</p>
  </div>`;
  }

  const references = (record.references ?? []).map((ref, index) => {
    let link = "";
    if (ref.publicationId) {
      const target = byId.get(ref.publicationId);
      link = ` — <a href="${escapeHtml(href(base, "research/publications/" + ref.publicationId.toLowerCase() + "/"))}">${escapeHtml(target ? target.title : ref.publicationId)}</a>`;
    } else if (ref.url) {
      link = ` — <a href="${escapeHtml(ref.url)}" rel="noreferrer">${escapeHtml(ref.url)}</a>`;
    }
    return `      <li id="reference-${index + 1}">${escapeHtml(ref.title)}${link}</li>`;
  }).join("\n");

  const related = (record.related ?? []).filter((id) => {
    const target = byId.get(id);
    return target && ["published", "superseded"].includes(target.status);
  }).map((id) => {
    const target = byId.get(id);
    return `      <li><a href="${escapeHtml(href(base, "research/publications/" + id.toLowerCase() + "/"))}">${escapeHtml(target.title)} (${escapeHtml(id)})</a></li>`;
  }).join("\n");

  const revisions = record.revisions.map((rev) =>
    `      <li><span class="eigetsu-revision-meta">Version ${escapeHtml(rev.version)} · ${escapeHtml(rev.date)}${rev.status ? " · " + escapeHtml(STATUS_LABELS[rev.status]) : ""}</span> — ${escapeHtml(rev.summary)}</li>`
  ).join("\n");

  const latestVersion = record.revisions[0].version;
  const citation = `${authors} (${record.published.slice(0, 4)}). ${record.title} (EIGETSU Research ${record.id}, Version ${latestVersion}). EIGETSU. ${PRODUCTION_BASE}${canonicalPath}`;

  const warningNote = record.tags?.includes("synthetic") || record.title.toLowerCase().includes("synthetic")
    ? `  <div class="eigetsu-callout" role="note">
    <p><strong>Synthetic demonstration publication.</strong> All methods, measurements and components are fictional and exist solely to demonstrate the research publication pipeline. Not actual EIGETSU research.</p>
  </div>` : "";

  return pageHead({
    title: `${record.title} · EIGETSU Research`,
    description: record.abstract,
    canonicalPath,
    base,
    extra: '  <script type="module" src="../citation.js"></script>\n',
  }) + `
${crumbs}
<main id="main" class="eigetsu-research-main" tabindex="-1">
${successorBanner}
${warningNote}
  <header class="eigetsu-publication-header">
    <h1>${escapeHtml(record.title)}</h1>
    <p class="eigetsu-publication-id">${escapeHtml(record.id)}</p>
    <div class="eigetsu-badges">
      ${badge("Status: " + STATUS_LABELS[record.status], "eigetsu-badge--status", record.status)}
      ${badge("Evidence: " + EVIDENCE_LABELS[record.evidence], "eigetsu-badge--evidence", record.evidence)}
    </div>
    <dl class="eigetsu-metadata">
      <div><dt>Authors</dt><dd>${escapeHtml(authors)}</dd></div>
      <div><dt>Team</dt><dd>${escapeHtml(record.team)}</dd></div>
      <div><dt>Category</dt><dd>${escapeHtml(category.label)}</dd></div>
      <div><dt>Published</dt><dd>${escapeHtml(record.published)}</dd></div>
      <div><dt>Updated</dt><dd>${escapeHtml(record.updated)}</dd></div>
      <div><dt>License</dt><dd>${escapeHtml(record.license)} (pending legal review; D4)</dd></div>
      <div><dt>Permanent URL</dt><dd>${PRODUCTION_BASE}${canonicalPath}</dd></div>
    </dl>
${tags ? '    <ul class="eigetsu-tag-list" aria-label="Tags">\n' + tags + "\n    </ul>" : ""}
  </header>
  <p class="eigetsu-abstract">${escapeHtml(record.abstract)}</p>
${toc ? `  <nav class="eigetsu-toc" aria-label="Table of contents">
    <h2>Contents</h2>
    <ol>
${toc}
    </ol>
  </nav>` : ""}
  <article class="eigetsu-prose">
${bodyHtml}
  </article>
${references ? `  <section class="eigetsu-references" aria-labelledby="references-heading">
    <h2 id="references-heading" class="eigetsu-section-heading">References</h2>
    <ol>
${references}
    </ol>
  </section>` : ""}
${related ? `  <section class="eigetsu-references" aria-labelledby="related-heading">
    <h2 id="related-heading" class="eigetsu-section-heading">Related publications</h2>
    <ul>
${related}
    </ul>
  </section>` : ""}
  <section class="eigetsu-revision-list" aria-labelledby="revisions-heading">
    <h2 id="revisions-heading" class="eigetsu-section-heading">Revision history</h2>
    <ol>
${revisions}
    </ol>
  </section>
  <section class="eigetsu-citation-block" aria-labelledby="citation-heading">
    <h2 id="citation-heading">Suggested citation</h2>
    <pre id="eigetsu-citation-text">${escapeHtml(citation)}</pre>
    <p>Accessed from the permanent URL above; cite both the permanent URL and Version ${escapeHtml(latestVersion)}.</p>
    <button class="eigetsu-copy-button" type="button" data-copy-citation>Copy citation</button>
    <p class="eigetsu-copy-status" id="eigetsu-copy-status" role="status" aria-live="polite"></p>
  </section>
</main>
${pageFoot({ base })}`;
}

function renderWithdrawalNotice({ record }) {
  const base = siteBase(3);
  const canonicalPath = publicationUrl(record.id);
  const withdrawn = record.withdrawn;
  const crumbs = renderBreadcrumbs([
    { label: "Research", path: "research/" },
    { label: "Searchable Publications", path: "research/publications/" },
    { label: record.title },
  ], { base });
  return pageHead({
    title: `${record.title} · EIGETSU Research`,
    description: `Withdrawal notice for ${record.id}: the research body is no longer available at this permanent URL.`,
    canonicalPath,
    base,
    extra: '  <meta name="robots" content="noindex">\n',
  }) + `
${crumbs}
<main id="main" class="eigetsu-research-main" tabindex="-1">
  <div class="eigetsu-page-intro">
    <p class="eigetsu-eyebrow">Withdrawn publication</p>
    <h1>${escapeHtml(record.title)}</h1>
  </div>
  <div class="eigetsu-callout" role="alert">
    <h2>Withdrawal notice</h2>
    <p>Publication ID: <strong>${escapeHtml(record.id)}</strong> · Original publication date: ${escapeHtml(record.published)} · Withdrawal date: ${escapeHtml(withdrawn.date)}</p>
    <p>Reason category: ${escapeHtml(withdrawn.reason)}</p>
    <p>${escapeHtml(withdrawn.notice)}</p>
  </div>
  <p>This notice is not a publication. It is excluded from search and sitemaps and carries no research body.</p>
  <p><a href="${escapeHtml(href(base, "research/publications/"))}">Return to Searchable Publications</a></p>
</main>
${pageFoot({ base })}`;
}

const data = await loadResearch();
const result = await validateResearchData(data);
if (result.errors.length) {
  console.error("Research validation failed:");
  for (const error of result.errors) console.error("  " + error);
  process.exit(1);
}
if (check) {
  const generatedErrors = await validateGeneratedPages({ ...data, ...result });
  if (generatedErrors.length) {
    console.error("Generated output validation failed:");
    for (const error of generatedErrors) console.error("  " + error);
    process.exit(1);
  }
}

const entries = buildSearchIndex(result.publicRecords, data.headingsById);
const categoryCounts = new Map();
for (const entry of entries) categoryCounts.set(entry.category, (categoryCounts.get(entry.category) || 0) + 1);

const outputs = new Map();
outputs.set("website/research/index.html", renderLanding({ taxonomy: data.taxonomy, entries, categoryCounts }));
for (const category of data.taxonomy.categories) {
  const slug = category.url.replace(/^\/research\//, "").replace(/\/$/, "");
  const categoryEntries = entries.filter((e) => e.category === category.id);
  outputs.set(`website/research/${slug}/index.html`, renderCategoryHub({ category, entries: categoryEntries }));
}
outputs.set("website/research/publications/index.html", renderPublicationsIndex({ taxonomy: data.taxonomy, entries }));
for (const record of result.publicRecords) {
  const body = data.bodies.get(record.id) ?? "";
  outputs.set(`website/research/publications/${record.id.toLowerCase()}/index.html`,
    renderPublication({ record, body, headings: data.headingsById.get(record.id) ?? [], taxonomy: data.taxonomy, byId: result.byId }));
}
for (const record of data.records) {
  if (record.withdrawn) {
    outputs.set(`website/research/publications/${record.id.toLowerCase()}/index.html`, renderWithdrawalNotice({ record }));
  }
}
outputs.set("website/research/search-index.json", JSON.stringify(entries, null, 2) + "\n");

let stale = 0;
for (const [relative, content] of [...outputs.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
  const file = resolve(root, relative);
  if (check) {
    let current = "";
    try { current = await readFile(file, "utf8"); } catch (error) { if (error.code !== "ENOENT") throw error; }
    if (current.replaceAll("\r\n", "\n") !== content.replaceAll("\r\n", "\n")) {
      console.error(`Stale: ${relative} - run node tools/website/build-research.mjs`);
      stale++;
    }
  } else {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, content);
  }
}
if (check) {
  if (stale) {
    console.error(`${stale} stale research file(s).`);
    process.exitCode = 1;
  } else {
    console.log(`Research output is current: ${outputs.size} files, ${entries.length} index entries, 0 errors, ${result.warnings.length} warning(s).`);
  }
} else {
  console.log(`Wrote ${outputs.size} research files; ${entries.length} index entries.`);
}
