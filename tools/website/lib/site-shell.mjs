// SPDX-License-Identifier: GPL-3.0-only
// Shared shell fragments for the EIGETSU website.
// Pure string functions: no filesystem, no DOM. Pages are rendered at build
// time; nothing here runs in the browser.

export const SITE_NAME = "EIGETSU";
export const PRODUCTION_BASE = "https://benthic-systems.github.io/EIGETSU";
export const GITHUB_URL = "https://github.com/Benthic-Systems/EIGETSU";

export const SECTIONS = Object.freeze([
  { id: "explore", label: "Explore", path: "" },
  { id: "research", label: "Research", path: "research/" },
  { id: "about", label: "About", path: "about/" },
]);

export const FOOTER_COLUMNS = Object.freeze([
  {
    label: "Explore",
    links: [
      { label: "Asset Viewer", path: "viewer/" },
      { label: "Dialogue Viewer", path: "dialogue/" },
      { label: "Image Archive", path: "archive/" },
      { label: "Character Atlas", path: "atlas/" },
      { label: "Translation Hub", path: "research/tools/translation/" },
    ],
  },
  {
    label: "Research",
    links: [
      { label: "Computer Graphics", path: "research/computer-graphics/" },
      { label: "Dialogue and Narrative Research", path: "research/dialogue-narrative/" },
      { label: "Game Data and Formats", path: "research/game-data-formats/" },
      { label: "Community and Modding", path: "research/community-modding/" },
      { label: "Development Tools", path: "research/tools/" },
      { label: "Searchable Publications", path: "research/publications/" },
    ],
  },
  {
    label: "About",
    links: [
      { label: "Project Overview", path: "about/#overview" },
      { label: "Roadmap", path: "about/#roadmap" },
      { label: "Contributing", path: "about/#contributing" },
      { label: "Credits and Acknowledgements", path: "about/#credits" },
      { label: "Licensing", path: "about/#licensing" },
    ],
  },
]);

const THEME_CONTROL = `<div class="eigetsu-theme-control" role="group" aria-label="Colour theme">
  <button type="button" data-eigetsu-theme-value="light" aria-pressed="false">Light</button>
  <button type="button" data-eigetsu-theme-value="dark" aria-pressed="false">Dark</button>
  <button type="button" data-eigetsu-theme-value="system" aria-pressed="true">System</button>
</div>
<select class="eigetsu-theme-select" data-eigetsu-theme-select aria-label="Colour theme">
  <option value="light">First Light</option>
  <option value="dark">Last Light</option>
  <option value="system">System theme</option>
</select>`;

const MOBILE_THEME_CONTROL = `<div class="eigetsu-mobile-theme">
  <button class="eigetsu-mobile-theme__toggle" type="button" aria-label="Choose colour theme" title="Choose colour theme" aria-expanded="false" aria-controls="eigetsu-mobile-theme-options" data-eigetsu-theme-toggle>
    <svg class="eigetsu-theme-moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 15.3A9 9 0 0 1 8.7 3.5a9 9 0 1 0 11.8 11.8Z"/></svg>
    <svg class="eigetsu-theme-sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M19 5l-2 2M7 17l-2 2"/></svg>
  </button>
  <div class="eigetsu-mobile-theme__options" id="eigetsu-mobile-theme-options" role="group" aria-label="Colour theme" hidden>
    <button type="button" data-eigetsu-theme-value="light" aria-pressed="false">First Light <span>Light</span></button>
    <button type="button" data-eigetsu-theme-value="dark" aria-pressed="false">Last Light <span>Dark</span></button>
    <button type="button" data-eigetsu-theme-value="system" aria-pressed="true">System <span>Device setting</span></button>
  </div>
</div>`;

function assertBase(base) {
  if (typeof base !== "string" || base === "" || base.endsWith("/")) {
    throw new TypeError("base must be a non-empty path prefix without a trailing slash");
  }
}

function assertSection(section) {
  if (section === null || section === undefined) return;
  if (!SECTIONS.some((entry) => entry.id === section)) {
    throw new TypeError(`unknown section: ${section}`);
  }
}

function indent(text, spaces) {
  const pad = " ".repeat(spaces);
  return text
    .split("\n")
    .map((line) => (line ? pad + line : line))
    .join("\n");
}

/** Relative prefix that reaches the site root from a page at `depth`. */
export function siteBase(depth = 0) {
  if (!Number.isInteger(depth) || depth < 0) {
    throw new TypeError("depth must be a non-negative integer");
  }
  return depth === 0 ? "." : Array.from({ length: depth }, () => "..").join("/");
}

/** Site-relative link from `base` to `path` (no leading slash). */
export function href(base, path = "") {
  assertBase(base);
  const clean = String(path).replace(/^\/+/, "");
  return clean ? `${base}/${clean}` : `${base}/`;
}

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

export function renderThemeControl() {
  return THEME_CONTROL;
}

/**
 * Canonical site header.
 * @param {{section?: "explore"|"research"|"about"|null, base?: string}} options
 */
export function renderHeader({ section = null, base = ".", currentPath = null, workspaceLabel = null } = {}) {
  assertBase(base);
  assertSection(section);
  const current = (path) => currentPath !== null && String(currentPath).replace(/^\/+|\/+$/g, "") === String(path).replace(/^\/+|\/+$/g, "");
  const link = (label, path) => `<li><a href="${escapeHtml(href(base, path))}"${current(path) ? ' aria-current="page"' : ""}>${label}</a></li>`;
  const dropdown = (id, label, purpose, links, current) => `        <li class="eigetsu-nav-group${current ? " is-current" : ""}">
          <button class="eigetsu-nav-trigger" type="button" aria-expanded="false" aria-controls="eigetsu-nav-${id}" data-eigetsu-nav-trigger><span class="eigetsu-nav-trigger__label">${label}</span><span class="eigetsu-nav-chevron" aria-hidden="true"></span></button>
          <div class="eigetsu-nav-panel" id="eigetsu-nav-${id}" data-eigetsu-nav-panel>
            <p class="eigetsu-nav-purpose">${purpose}</p>
            <ul class="eigetsu-nav-links">
${links}
            </ul>
          </div>
        </li>`;
  const destination = (_icon, label, path) => `<li><a href="${escapeHtml(href(base, path))}"${current(path) ? ' aria-current="page"' : ""}><span class="eigetsu-nav-link-label">${label}</span></a></li>`;
  const exploreLinks = [
    destination("⌂", "Explore overview", ""),
    destination("◫", "Asset Viewer", "viewer/"),
    destination("▤", "Dialogue Viewer", "dialogue/"),
    destination("▧", "Image Archive", "archive/"),
    destination("✦", "Character Atlas", "atlas/"),
    destination("⇄", "Translation Hub", "research/tools/translation/"),
  ].map((item) => "              " + item).join("\n");
  const researchLinks = [
    destination("⌕", "Research overview", "research/"),
    destination("◇", "Computer Graphics", "research/computer-graphics/"),
    destination("▤", "Dialogue and Narrative", "research/dialogue-narrative/"),
    destination("⌘", "Game Data and Formats", "research/game-data-formats/"),
    destination("◎", "Community and Modding", "research/community-modding/"),
    destination("⚒", "Development Tools", "research/tools/"),
    destination("▣", "Dialogue Workbench", "research/tools/dialogue-workbench/"),
    destination("▥", "Searchable Publications", "research/publications/"),
  ].map((item) => "              " + item).join("\n");
  const items = [
    dropdown("explore", "Explore", "Browse local media, dialogue and translation tools.", exploreLinks, section === "explore"),
    dropdown("research", "Research", "Read methods, datasets, tools and publications.", researchLinks, section === "research"),
    `        <li><a href="${escapeHtml(href(base, "about/"))}"${section === "about" ? ' aria-current="page"' : ""}>About</a></li>`,
    '        <li><button type="button" class="eigetsu-whats-new-link" data-eigetsu-whats-new hidden>What\'s New</button></li>',
  ].join("\n");
  return `<header class="eigetsu-site-header eigetsu-on-chrome">
  <a class="eigetsu-skip" href="#main">Skip to content</a>
  <div class="eigetsu-site-header__inner${workspaceLabel ? " atlas-site-bar" : ""}">
    <a class="eigetsu-brand" href="${escapeHtml(href(base))}" aria-label="EIGETSU home">
      <img class="eigetsu-moon" src="${escapeHtml(base)}/shared/theme/moon.svg" alt="" width="34" height="34">
      <span class="eigetsu-wordmark">EIGETSU</span>
    </a>${workspaceLabel ? `\n    <h1 class="atlas-tool-label">${escapeHtml(workspaceLabel)}</h1>` : ""}
    <div class="eigetsu-theme-slot">
${indent(THEME_CONTROL, 6)}
${indent(MOBILE_THEME_CONTROL, 6)}
    </div>
    <button class="eigetsu-menu-toggle" type="button" aria-expanded="false" aria-controls="eigetsu-primary-nav" data-eigetsu-menu-toggle>Menu</button>
    <nav class="eigetsu-primary-nav" id="eigetsu-primary-nav" aria-label="Primary">
      <ul>
${items}
      </ul>
    </nav>
  </div>
</header>`;
}

/** Canonical site footer with the three link columns and the legal line. */
export function renderFooter({ base = "." } = {}) {
  assertBase(base);
  const columns = FOOTER_COLUMNS.map(({ label, links }) => {
    const items = links
      .map(({ label: linkLabel, path }) => `          <li><a href="${escapeHtml(href(base, path))}">${escapeHtml(linkLabel)}</a></li>`)
      .join("\n");
    return `      <div class="eigetsu-site-footer__column">
        <h2 class="eigetsu-site-footer__heading">${label}</h2>
        <ul>
${items}
        </ul>
      </div>`;
  }).join("\n");
  return `<footer class="eigetsu-site-footer">
  <div class="eigetsu-site-footer__inner">
    <div class="eigetsu-site-footer__about">
      <p>EIGETSU is a community research and tooling project for Fate/Samurai Remnant.</p>
      <p>Not affiliated with TYPE-MOON, Koei Tecmo or Marvelous.</p>
    </div>
    <nav class="eigetsu-site-footer__nav" aria-label="Footer">
${columns}
    </nav>
    <p class="eigetsu-site-footer__legal">
      <a href="${escapeHtml(href(base, "about/#licensing"))}">Licensing and rights</a> ·
      <a href="${GITHUB_URL}">Source on GitHub</a>
    </p>
  </div>
</footer>`;
}

/**
 * Breadcrumb trail. The last item is the current page and is never a link.
 * @param {Array<{label: string, path?: string}>} items
 * @param {{base?: string}} options
 */
export function renderBreadcrumbs(items, { base = "." } = {}) {
  assertBase(base);
  if (!Array.isArray(items) || items.length === 0) {
    throw new TypeError("breadcrumbs need at least one item");
  }
  const rows = items.map((item, index) => {
    if (!item || typeof item.label !== "string" || item.label === "") {
      throw new TypeError("every breadcrumb needs a label");
    }
    const last = index === items.length - 1;
    if (last) {
      return `    <li aria-current="page">${escapeHtml(item.label)}</li>`;
    }
    if (item.path === undefined || item.path === null) {
      throw new TypeError(`non-current breadcrumb needs a path: ${item.label}`);
    }
    return `    <li><a href="${escapeHtml(href(base, item.path))}">${escapeHtml(item.label)}</a></li>`;
  }).join("\n");
  return `<nav class="eigetsu-breadcrumbs" aria-label="Breadcrumb">
  <ol>
${rows}
  </ol>
</nav>`;
}
