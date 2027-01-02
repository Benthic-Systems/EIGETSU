// SPDX-License-Identifier: GPL-3.0-only
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  FOOTER_COLUMNS,
  PRODUCTION_BASE,
  escapeHtml,
  href,
  renderBreadcrumbs,
  renderFooter,
  renderHeader,
  siteBase,
} from "../lib/site-shell.mjs";

test("siteBase returns the path to the site root", () => {
  assert.equal(siteBase(0), ".");
  assert.equal(siteBase(1), "..");
  assert.equal(siteBase(3), "../../..");
  assert.throws(() => siteBase(-1), TypeError);
  assert.throws(() => siteBase(1.5), TypeError);
});

test("href joins without double slashes", () => {
  assert.equal(href("."), "./");
  assert.equal(href("..", "research/"), "../research/");
  assert.equal(href("..", "/viewer/"), "../viewer/");
  assert.equal(href(".", "about/#licensing"), "./about/#licensing");
});

test("the header has Explore and Research disclosures, direct About and the release entry", () => {
  const header = renderHeader({ section: "research", base: "..", currentPath: "research/" });
  assert.equal((header.match(/data-eigetsu-nav-trigger/g) ?? []).length, 2);
  assert.match(header, /aria-controls="eigetsu-nav-explore"/);
  assert.match(header, /aria-controls="eigetsu-nav-research"/);
  assert.match(header, /Browse local media, dialogue and translation tools\./);
  assert.match(header, /Read methods, datasets, tools and publications\./);
  assert.doesNotMatch(header, /class="eigetsu-nav-icon"/);
  assert.match(header, /href="\.\.\/about\/">About<\/a>/);
  for (const label of ["Asset Viewer", "Dialogue Viewer", "Image Archive", "Character Atlas", "Translation Hub",
    "Computer Graphics", "Dialogue and Narrative", "Game Data and Formats", "Community and Modding",
    "Development Tools", "Dialogue Workbench", "Searchable Publications"]) assert.ok(header.includes(label), label);
  assert.match(header, /data-eigetsu-whats-new hidden>What's New<\/button>/);
  assert.equal((header.match(/aria-current="page"/g) ?? []).length, 1);
  assert.match(header, /href="\.\.\/research\/" aria-current="page"><span class="eigetsu-nav-link-label">Research overview<\/span><\/a>/);
  assert.match(header, /class="eigetsu-skip" href="#main"/);
  assert.match(header, /src="\.\.\/shared\/theme\/moon\.svg"/);
});

test("the header always carries exactly one theme control", () => {
  const header = renderHeader({ section: "explore" });
  assert.equal((header.match(/class="eigetsu-theme-control"/g) ?? []).length, 1);
  assert.equal((header.match(/data-eigetsu-theme-select/g) ?? []).length, 1);
  for (const value of ["light", "dark", "system"]) {
    assert.match(header, new RegExp(`data-eigetsu-theme-value="${value}"`));
  }
});

test("an unknown section is rejected", () => {
  assert.throws(() => renderHeader({ section: "tools" }), TypeError);
});

test("the footer has the three approved columns and the legal line", () => {
  const footer = renderFooter({ base: ".." });
  assert.equal(FOOTER_COLUMNS.length, 3);
  for (const column of FOOTER_COLUMNS) {
    assert.match(footer, new RegExp(`>${column.label}</h2>`));
  }
  assert.match(footer, /Not affiliated with TYPE-MOON, Koei Tecmo or Marvelous\./);
  assert.match(footer, /href="\.\.\/about\/#licensing">Licensing and rights<\/a>/);
  assert.match(footer, /href="https:\/\/github\.com\/Benthic-Systems\/EIGETSU">Source on GitHub<\/a>/);
});

test("breadcrumbs end with the current page and never link it", () => {
  const nav = renderBreadcrumbs([
    { label: "Research", path: "research/" },
    { label: "Development Tools", path: "research/tools/" },
    { label: "Dialogue Workbench" },
  ], { base: ".." });
  assert.equal((nav.match(/aria-current="page"/g) ?? []).length, 1);
  assert.match(nav, /<li aria-current="page">Dialogue Workbench<\/li>/);
  assert.match(nav, /href="\.\.\/research\/tools\/">Development Tools<\/a>/);
  assert.match(renderBreadcrumbs([{ label: "Explore", path: "" }, { label: "Asset Viewer" }]), /href="\.\/">Explore<\/a>/);
  assert.throws(() => renderBreadcrumbs([]), TypeError);
  assert.throws(() => renderBreadcrumbs([{ label: "A" }, { label: "B" }]), TypeError);
});

test("labels are escaped", () => {
  assert.equal(escapeHtml('<b>&"'), "&lt;b&gt;&amp;&quot;");
  const nav = renderBreadcrumbs([{ label: "<script>" }]);
  assert.doesNotMatch(nav, /<script>/);
});

test("the shell sources define no raw colours", async () => {
  const css = await readFile(new URL("../../../website/shared/site/site-shell.css", import.meta.url), "utf8");
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b/i);
  assert.doesNotMatch(css, /\b(?:rgb|rgba|hsl|hsla)\(/i);
  for (const file of ["website/shared/site/site-menu.js", "tools/website/lib/site-shell.mjs"]) {
    const source = await readFile(new URL("../../../" + file, import.meta.url), "utf8");
    assert.doesNotMatch(source, /["'\`]#[0-9a-f]{3,8}["'\`]/i, file);
    assert.doesNotMatch(source, /\b(?:rgb|rgba|hsl|hsla)\(/i, file);
  }
});

test("navigation and Workspace options dismiss each other and Escape restores focus", async () => {
  const source = await readFile(new URL("../../../website/shared/site/site-menu.js", import.meta.url), "utf8");
  assert.match(source, /var workspaceTools = header\.querySelector\("#viewer-tools"\)/);
  assert.match(source, /if \(workspaceTools\) workspaceTools\.open = false/);
  assert.match(source, /if \(workspaceTools && workspaceTools\.open\)[\s\S]*?workspaceTools\.querySelector\("summary"\)\.focus\(\)/);
  assert.match(source, /workspaceTools\.addEventListener\("toggle"[\s\S]*?setOpen\(false\)/);
  assert.match(source, /workspaceTools && !workspaceTools\.contains\(event\.target\)[\s\S]*?workspaceTools\.open = false/);
  assert.match(source, /#diagnostics-popover:not\(\[hidden\]\)/, "Escape is left to the topmost Diagnostics surface");
  assert.match(source, /document\.addEventListener\("focusin"[\s\S]*?workspaceTools\.contains\(event\.target\)[\s\S]*?workspaceTools\.open = false/, "tab focus leaving Workspace options closes its disclosure");
});

test("the page registry is internally consistent", async () => {
  const registry = JSON.parse(await readFile(new URL("../../../website/pages.json", import.meta.url), "utf8"));
  assert.equal(registry.schemaVersion, 1);
  assert.equal(registry.baseUrl, PRODUCTION_BASE);
  const ids = new Set();
  const urls = new Set();
  for (const page of registry.pages) {
    assert.ok(!ids.has(page.id), `duplicate id ${page.id}`);
    assert.ok(!urls.has(page.url), `duplicate url ${page.url}`);
    ids.add(page.id);
    urls.add(page.url);
    assert.ok(["explore", "research", "about", "global", "legacy"].includes(page.section), page.id);
    assert.ok(["live", "planned", "redirect", "retired"].includes(page.status), page.id);
    assert.ok(page.owner && page.source && page.title, page.id);
    if (page.id === "explore-home") assert.equal(page.title, "EIGETSU · Fate/Samurai Remnant Ecosystem");
    else assert.match(page.title, /^[^·]+ · EIGETSU(?: Research)?$/, page.id);
  }
  const byId = new Map(registry.pages.map((page) => [page.id, page]));
  for (const page of registry.pages) {
    if (page.parent !== null) {
      assert.ok(ids.has(page.parent), `missing parent ${page.parent}`);
      assert.equal(byId.get(page.parent).section, page.section, `parent section ${page.id}`);
    }
    for (const legacy of page.redirects ?? []) assert.ok(urls.has(legacy), `missing redirect source ${legacy}`);
  }
  for (const template of registry.templates) {
    assert.ok(ids.has(template.parent), `missing template parent ${template.parent}`);
    assert.match(template.title, /^[^·]+ · EIGETSU(?: Research)?$/);
  }
});
test("the global static files match the registry", async () => {
  const registry = JSON.parse(await readFile(new URL("../../../website/pages.json", import.meta.url), "utf8"));
  const sitemap = await readFile(new URL("../../../website/sitemap.xml", import.meta.url), "utf8");
  const publicPages = registry.pages.filter(
    (page) => page.status === "live" && page.indexable !== false && ["explore", "research", "about"].includes(page.section)
  );
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  assert.deepEqual(locs, publicPages.map((page) => registry.baseUrl + page.url));
  const robots = await readFile(new URL("../../../website/robots.txt", import.meta.url), "utf8");
  assert.ok(robots.includes("Sitemap: " + registry.baseUrl + "/sitemap.xml"));
  const notFound = await readFile(new URL("../../../website/404.html", import.meta.url), "utf8");
  const basePath = new URL(registry.baseUrl).pathname.replace(/\/$/, "");
  assert.ok(notFound.includes(basePath + "/shared/theme/tokens.css"));
  assert.ok(notFound.includes(basePath + "/viewer/"));
  assert.doesNotMatch(notFound, /(?:href|src)="\.\//);
  assert.match(notFound, /<meta name="robots" content="noindex">/);
  assert.match(notFound, /class="eigetsu-site-header/);
  assert.match(notFound, /class="eigetsu-site-footer"/);
});

test("internal links resolve to live pages or explicitly planned registry entries", async () => {
  const root = new URL("../../../", import.meta.url);
  const registry = JSON.parse(await readFile(new URL("website/pages.json", root), "utf8"));
  const known = new Set(registry.pages.map((page) => page.url));
  const planned = new Set(registry.pages.filter((page) => page.status === "planned").map((page) => page.url));
  const pages = [
    "website/index.html",
    "website/archive/index.html",
    "website/viewer/index.html",
    "website/dialogue/index.html",
    "website/dialogue/archive.html",
    "website/research/tools/dialogue-workbench/index.html",
    "website/research/tools/index.html",
    "website/about/index.html",
    "website/404.html",
  ];
  for (const file of pages) {
    const html = await readFile(new URL(file, root), "utf8");
    for (const match of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      const raw = match[1];
      if (/^(?:https?:|mailto:|#|data:)/.test(raw)) continue;
      const pathname = raw.split("#")[0].split("?")[0];
      if (pathname === "" || pathname.startsWith("/shared/")) continue;
      // Resolve relative links from the page's own directory (404.html is
      // served at the requested missing URL; its links are root-absolute).
      const segments = (file === "website/404.html" ? "/EIGETSU/" : "/" + file.slice("website/".length))
        .replace(/[^/]*$/, "");
      const resolved = pathname.startsWith("/")
        ? pathname.replace(/^\/EIGETSU/, "")
        : new URL(pathname, "https://example.invalid" + segments).pathname.replace(/\/$/, "/") || "/";
      if (/\.[a-z0-9]+$/i.test(resolved)) continue; // static assets, not page links
      const url = resolved.endsWith("/") ? resolved : resolved + "/";
      assert.ok(known.has(url), `${file}: unregistered internal target "${raw}" -> ${url}`);
    }
  }
  // Phase E moved the Workbench to a live URL and registered the legacy
  // redirect; the planned allowlist remains explicit.
  const live = new Set(registry.pages.filter((page) => page.status === "live").map((page) => page.url));
  assert.ok(live.has("/about/"));
  assert.ok(live.has("/research/tools/dialogue-workbench/"));
  assert.ok(!planned.has("/research/tools/dialogue-workbench/"));
  for (const page of registry.pages.filter((p) => p.status === "live" && p.section === "research")) {
    assert.ok(known.has(page.url), "live research page must be built: " + page.url);
  }
});

test("the shell stylesheet uses no named colour values", async () => {
  const css = await readFile(new URL("../../../website/shared/site/site-shell.css", import.meta.url), "utf8");
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(
    withoutComments,
    /\b(?:black|white|red|green|blue|yellow|orange|purple|pink|brown|gray|grey|silver|gold|navy|teal|maroon|olive|lime|aqua|fuchsia|cyan|magenta|beige|ivory|khaki|lavender|salmon|tan|violet|indigo)\b/i
  );
});
