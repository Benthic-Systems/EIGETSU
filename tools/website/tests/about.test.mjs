// SPDX-License-Identifier: GPL-3.0-only
// Phase F contract for the About page and its registry/sitemap integration.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { access, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PRODUCTION_BASE, escapeHtml, renderBreadcrumbs, renderFooter, renderHeader } from "../lib/site-shell.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const read = (relative) => readFile(resolve(root, relative), "utf8");

const REQUIRED_SECTIONS = [
  ["overview", "About EIGETSU"],
  ["philosophy", "Philosophy"],
  ["explore", "Explore"],
  ["research", "Research"],
  ["methodology", "Methodology"],
  ["contributing", "Community"],
  ["credits", "Acknowledgements"],
  ["licensing", "Licensing"],
];

test("the About page is current with its generator", () => {
  execFileSync(process.execPath, ["tools/website/build-about.mjs", "--check"], {
    cwd: root,
    stdio: "pipe",
  });
});

test("the About page has the canonical metadata and shared shell", async () => {
  const html = await read("website/about/index.html");
  assert.match(html, /<html lang="en">/);
  assert.ok(html.includes("<title>About · EIGETSU</title>"));
  const description = html.match(/<meta name="description" content="([^"]+)">/)[1];
  assert.ok(description.length >= 50 && description.length <= 160, "description length " + description.length);
  assert.ok(html.includes('<link rel="canonical" href="' + PRODUCTION_BASE + '/about/">'));
  assert.ok(html.includes('<meta property="og:title" content="About · EIGETSU">'));
  assert.ok(html.includes('<meta property="og:description" content="' + escapeHtml(description) + '">'));
  assert.ok(html.includes('<meta property="og:type" content="website">'));
  assert.ok(html.includes('<meta property="og:url" content="' + PRODUCTION_BASE + '/about/">'));
  assert.ok(html.includes('<meta name="theme-color" content="#EDE6DA">'));

  const firstScript = html.indexOf("<script");
  const tokens = html.indexOf('href="../shared/theme/tokens.css"');
  const aboutCss = html.indexOf('href="./about.css"');
  assert.ok(html.slice(firstScript, firstScript + 80).includes('../shared/theme/theme-boot.js'));
  assert.ok(tokens > firstScript && aboutCss > tokens);
  assert.equal([...html.matchAll(/class="eigetsu-theme-control"/g)].length, 1);
  assert.equal([...html.matchAll(/data-eigetsu-theme-select/g)].length, 1);
  assert.equal([...html.matchAll(/<h1\b/g)].length, 1);
  assert.equal([...html.matchAll(/aria-current="page"/g)].length, 2); // primary nav + breadcrumb

  const normalize = text => text.replaceAll("\r\n", "\n");
  assert.ok(normalize(html).includes(normalize(renderHeader({ section: "about", base: ".." }))));
  assert.ok(normalize(html).includes(normalize(renderBreadcrumbs([{ label: "About" }], { base: ".." }))));
  assert.ok(normalize(html).includes(normalize(renderFooter({ base: ".." }))));
  assert.match(html, /class="eigetsu-skip" href="#main"/);
  assert.match(html, /<main id="main"[^>]*tabindex="-1">/);
});

test("all eight required sections and footer anchor targets are present in order", async () => {
  const html = await read("website/about/index.html");
  const positions = REQUIRED_SECTIONS.map(([id, label]) => {
    const section = html.match(new RegExp('<section class="eigetsu-about-section" id="' + id + '"[^>]*>'));
    assert.ok(section, "missing section #" + id);
    const heading = html.match(new RegExp('<h2 id="' + id + '-heading">' + label + "</h2>"));
    assert.ok(heading, "missing heading for " + label);
    assert.ok(html.indexOf(section[0]) < html.indexOf(heading[0]));
    return html.indexOf(section[0]);
  });
  for (let i = 1; i < positions.length; i++) {
    assert.ok(positions[i] > positions[i - 1], "sections out of order");
  }
  for (const anchor of ["overview", "roadmap", "contributing", "credits", "licensing"]) {
    assert.ok(html.includes('id="' + anchor + '"'), "missing footer anchor #" + anchor);
  }
  assert.ok(html.includes('<h3 id="roadmap">Direction and roadmap</h3>'));
});

test("About content honours the Phase F content boundaries", async () => {
  const html = await read("website/about/index.html");
  assert.doesNotMatch(html, /FateSR Enhanced/i);
  assert.match(html, /not affiliated with, endorsed by, or sponsored by TYPE-MOON, Koei Tecmo, Marvelous/i);
  assert.ok(html.includes("Licensing remains pending legal review (decision D4)"));
  assert.match(html, /grants no rights or permissions/i);
  assert.match(html, /synthetic demonstration fixtures/i);
  assert.match(html, /Real technical research remains unpublished/i);
  assert.match(html, /Asset Viewer/);
  assert.match(html, /Dialogue Viewer/);
  assert.match(html, /Image Archive/);
  assert.match(html, /Story, Reader and Research/);
  assert.match(html, /No individual contributor roster, formal partnership or permission from a rights holder is asserted/i);
});

test("About internal links and anchors resolve", async () => {
  const html = await read("website/about/index.html");
  const anchors = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  const baseDir = resolve(root, "website/about");
  for (const match of html.matchAll(/href="([^"]+)"/g)) {
    const raw = match[1];
    if (/^(?:https?:|mailto:|#|data:)/.test(raw)) continue;
    const [pathname, fragment] = raw.split("#");
    const directory = pathname === "" || pathname.endsWith("/");
    const target = resolve(baseDir, directory ? pathname + "index.html" : pathname);
    await access(target);
    if (fragment) {
      const targetHtml = await readFile(target, "utf8");
      const targetAnchors = new Set([...targetHtml.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
      assert.ok(targetAnchors.has(fragment), raw + ": missing anchor #" + fragment);
    }
    assert.ok(anchors.size > 0);
  }
  for (const asset of html.matchAll(/src="([^"]+)"/g)) {
    const raw = asset[1];
    if (/^(?:https?:|data:)/.test(raw)) continue;
    await access(resolve(baseDir, raw));
  }
});

test("the About stylesheet uses only semantic tokens", async () => {
  const css = await read("website/about/about.css");
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b/i);
  assert.doesNotMatch(css, /\b(?:rgb|rgba|hsl|hsla)\(/i);
});

test("Phase F registry and sitemap are consistent and boundaries remain intact", async () => {
  const registry = JSON.parse(await read("website/pages.json"));
  const byId = new Map(registry.pages.map((page) => [page.id, page]));
  assert.equal(byId.get("about").status, "live");
  assert.equal(byId.get("dialogue-workbench").status, "live");
  assert.equal(byId.get("legacy-workbench").status, "redirect");
  const sitemap = await read("website/sitemap.xml");
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.ok(locs.includes(PRODUCTION_BASE + "/about/"));
  assert.ok(locs.includes(PRODUCTION_BASE + "/research/tools/dialogue-workbench/"));
  assert.ok(!locs.some((loc) => loc.endsWith("/dialogue/archive.html")));
  const pageRegistry = await read("docs/website/PAGE-REGISTRY.md");
  assert.ok(pageRegistry.includes("| `about` | `/about/` | About · EIGETSU | about | - | live |"));
  // Phase E: legacy workbench is a permanent redirect stub to the canonical URL.
  const legacy = await readFile(resolve(root, "website/dialogue/archive.html"), "utf8");
  assert.match(legacy, /<title>Dialogue Workbench has moved · EIGETSU<\/title>/);
  assert.match(legacy, /<meta name="robots" content="noindex, follow">/);
  assert.match(legacy, /<meta http-equiv="refresh" content="0; url=\.\.\/research\/tools\/dialogue-workbench\/">/);
});
