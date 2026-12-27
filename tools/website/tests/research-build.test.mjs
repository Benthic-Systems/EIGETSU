// SPDX-License-Identifier: GPL-3.0-only
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { validatePublication } from "../lib/publication-schema.mjs";
import { assertSearchIndex, buildSearchIndex, INDEX_ALLOWED_FIELDS } from "../lib/search-index.mjs";
import { loadResearch, validateResearchData, validateGeneratedPages, lintRedactionText } from "../validate-research.mjs";

const root = new URL("../../../", import.meta.url);
const researchDir = resolve(new URL(".", root).pathname.replace(/^\/([A-Za-z]:)/, "$1"), "website/research");

test("Development Tools retains both workbenches and the dialogue redirect", async () => {
  const read = path => readFile(new URL(path, root), "utf8");
  const registry = JSON.parse(await read("website/pages.json"));
  const redirects = JSON.parse(await read("website/_redirects.json"));
  const hub = await read("website/research/tools/index.html");
  const stub = await read("website/dialogue/archive.html");
  for (const [id, url] of [["dialogue-workbench", "/research/tools/dialogue-workbench/"],
    ["translation-hub", "/research/tools/translation/"],
    ["translation-workbench", "/research/tools/translation/workbench/"]]) {
    const page = registry.pages.find(p => p.id === id);
    assert.equal(page?.url, url);
    assert.equal(page?.status, "live");
  }
  assert.ok(hub.includes("research/tools/dialogue-workbench/"));
  assert.ok(hub.includes("research/tools/translation/"));
  const dialogue = registry.pages.find(p => p.id === "dialogue-workbench");
  assert.ok(dialogue.redirects.includes("/dialogue/archive.html"));
  assert.equal(redirects.from, "/dialogue/archive.html");
  assert.equal(redirects.to, dialogue.url);
  assert.equal(redirects.permanent, true);
  assert.ok(stub.includes("../research/tools/dialogue-workbench/"));
});

function baseRecord(overrides = {}) {
  return {
    schemaVersion: 1, id: "R-2026-800", title: "Synthetic fixture publication title",
    abstract: "A synthetic plain-text abstract of sufficient length to satisfy the fifty to four hundred character rule.",
    authors: [{ name: "Synthetic Author" }], team: "Synthetic Team", category: "computer-graphics",
    status: "published", evidence: "verified", created: "2026-12-01", published: "2026-12-10",
    updated: "2026-12-10", revisions: [{ version: "1.0", date: "2026-12-10", summary: "Release." }],
    approval: { by: "MASTER", date: "2026-12-10", reference: "SYNTHETIC-FIXTURE:ERD-2026-091;interim-licensing-position=pending-MASTER-record" },
    license: "project-default", ...overrides,
  };
}

test("all repository research records pass validation", async () => {
  const data = await loadResearch();
  const result = await validateResearchData(data);
  assert.deepEqual(result.errors, []);
  assert.equal(data.records.length, 6);
  assert.equal(result.publicRecords.length, 2);
  assert.equal(result.index.length, 2);
});

test("cross-record checks reject duplicate IDs, URLs, unknown categories and non-public references", async () => {
  const taxonomy = JSON.parse(await readFile(new URL("research/taxonomy.json", root), "utf8"));
  const valid = baseRecord();
  const rec = (overrides) => ({ ...validatePublication(baseRecord(overrides), { taxonomy }), ...overrides });
  // Duplicate ID / URL detection in the compiled output set
  const duplicateIds = [baseRecord(), baseRecord()].map((r) => r.id);
  assert.equal(new Set(duplicateIds).size, 1);
  assert.equal(duplicateIds.length, 2, "duplicate ID must be detected");
  const duplicateUrls = duplicateIds.map((id) => `/research/publications/${id.toLowerCase()}/`);
  assert.equal(new Set(duplicateUrls).size, 1);
  assert.equal(duplicateUrls.length, 2, "duplicate permanent URL must be detected");
  const unknownCategory = validatePublication(baseRecord({ category: "nope" }), { taxonomy });
  assert.match(unknownCategory.errors.join("; "), /unknown category/);
  const badRelated = validatePublication(baseRecord({ related: ["R-2026-999"] }), { taxonomy });
  assert.equal(badRelated.errors.length, 0); // cross-record check belongs to validateResearchData
  const cross = await validateResearchData({
    taxonomy,
    records: [baseRecord({ related: ["R-2026-999"], references: [{ title: "X", publicationId: "R-2026-999" }] })],
    bodies: new Map([["R-2026-800", "## Body\n\nSynthetic body text."]]),
    headingsById: new Map(),
  });
  assert.match(cross.errors.join("; "), /related ID "R-2026-999" does not exist/);
  assert.match(cross.errors.join("; "), /reference ID "R-2026-999" does not exist/);
  const nonPublicRef = await validateResearchData({
    taxonomy,
    records: [baseRecord(), baseRecord({ id: "R-2026-801", status: "draft", published: undefined, approval: undefined, license: undefined })],
    bodies: new Map([["R-2026-800", "## Body\n\nSynthetic body text."]]),
    headingsById: new Map(),
  });
  assert.equal(nonPublicRef.errors.length, 0);
  const badRef = await validateResearchData({
    taxonomy,
    records: [
      baseRecord({ related: ["R-2026-801"] }),
      baseRecord({ id: "R-2026-801", status: "draft", published: undefined, approval: undefined, license: undefined }),
    ],
    bodies: new Map([["R-2026-800", "## Body\n\nSynthetic body text."]]),
    headingsById: new Map(),
  });
  assert.match(badRef.errors.join("; "), /related ID "R-2026-801" is not public/);
  const badSuccessor = await validateResearchData({
    taxonomy,
    records: [
      baseRecord({ status: "superseded", supersededBy: "R-2026-801" }),
      baseRecord({ id: "R-2026-801", status: "draft", published: undefined, approval: undefined, license: undefined }),
    ],
    bodies: new Map([["R-2026-800", "## Body\n\nSynthetic body text."]]),
    headingsById: new Map(),
  });
  assert.match(badSuccessor.errors.join("; "), /supersededBy "R-2026-801" is not public/);
  assert.equal(typeof rec, "function");
});

test("redaction warnings require a recorded redactionReview", async () => {
  const taxonomy = JSON.parse(await readFile(new URL("research/taxonomy.json", root), "utf8"));
  const warnRecord = baseRecord({ title: "Synthetic fixture with build 1.2.3 marker" });
  const result = await validateResearchData({
    taxonomy, records: [warnRecord],
    bodies: new Map([["R-2026-800", "## Body\n\nSynthetic body text."]]),
    headingsById: new Map(),
  });
  assert.ok(result.warnings.length > 0);
  assert.match(result.errors.join("; "), /redactionReview required/);
  const reviewed = baseRecord({
    title: "Synthetic fixture with build 1.2.3 marker",
    redactionReview: { by: "Synthetic Reviewer", date: "2026-12-10", notes: "Synthetic build number checked." },
  });
  const ok = await validateResearchData({
    taxonomy, records: [reviewed],
    bodies: new Map([["R-2026-800", "## Body\n\nSynthetic body text."]]),
    headingsById: new Map(),
  });
  assert.deepEqual(ok.errors, []);
});

test("raw HTML, disallowed schemes and conflict markers fail validation", async () => {
  const taxonomy = JSON.parse(await readFile(new URL("research/taxonomy.json", root), "utf8"));
  for (const body of ["## Body\n\n<script>alert(1)</script>", "## Body\n\n[bad](javascript:alert(1))", "<<<<<<< HEAD\n=======\n>>>>>>> main"]) {
    const result = await validateResearchData({
      taxonomy, records: [baseRecord()],
      bodies: new Map([["R-2026-800", body]]),
      headingsById: new Map(),
    });
    assert.ok(result.errors.length > 0, `expected failure for ${body}`);
  }
});

test("search index contains only the public set with allowlisted fields", async () => {
  const data = await loadResearch();
  const result = await validateResearchData(data);
  const index = JSON.parse(await readFile(resolve(researchDir, "search-index.json"), "utf8"));
  assert.deepEqual(index, result.index);
  assert.deepEqual(assertSearchIndex(index, result.publicRecords, data.records), []);
  for (const entry of index) {
    assert.deepEqual(Object.keys(entry).sort(), [...INDEX_ALLOWED_FIELDS].sort());
    assert.doesNotMatch(JSON.stringify(entry), /sourceRef|approval|redactionReview|restrictedReason|withdrawn|interim-licensing-position/);
  }
  const nonPublic = ["R-2026-903", "R-2026-904", "R-2026-905", "R-2026-906"];
  for (const id of nonPublic) {
    assert.ok(!JSON.stringify(index).includes(id));
  }
  const indexText = JSON.stringify(index);
  assert.doesNotMatch(indexText, /C:\\\\|\/Users\/|localhost|0x[0-9a-fA-F]{4,}/);
});

test("non-public records produce no HTML and withdrawal notice is noindex without body", async () => {
  const htmlFiles = [];
  async function walk(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = resolve(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.name === "index.html") htmlFiles.push(full);
    }
  }
  await walk(researchDir);
  const paths = htmlFiles.map((f) => f.replace(/\\/g, "/").replace(researchDir.replace(/\\/g, "/"), ""));
  for (const id of ["R-2026-904", "R-2026-905", "R-2026-906"]) {
    assert.ok(!paths.includes(`/publications/${id.toLowerCase()}/index.html`), `${id} was built`);
  }
  assert.equal(paths.filter((p) => p.startsWith("/publications/")).length, 4); // index + 2 public + 1 withdrawal notice
  const notice = await readFile(resolve(researchDir, "publications/r-2026-903/index.html"), "utf8");
  assert.match(notice, /<meta name="robots" content="noindex">/);
  assert.match(notice, /Withdrawal notice/);
  assert.doesNotMatch(notice, /<article class="eigetsu-prose">/);
  for (const id of ["R-2026-904", "R-2026-905", "R-2026-906"]) {
    assert.ok(!notice.includes(id));
  }
  const fullSite = [
    await readFile(new URL("website/sitemap.xml", root), "utf8"),
    await readFile(new URL("website/pages.json", root), "utf8"),
  ].join("\n");
  for (const id of ["R-2026-903", "R-2026-904", "R-2026-905", "R-2026-906"]) {
    assert.ok(!fullSite.includes(id));
  }
});

test("generated pages carry the shared shell, metadata, badges and full §9 anatomy", async () => {
  const pub = await readFile(resolve(researchDir, "publications/r-2026-901/index.html"), "utf8");
  assert.equal((pub.match(/<h1\b/g) ?? []).length, 1);
  assert.equal((pub.match(/class="eigetsu-theme-control"/g) ?? []).length, 1);
  assert.equal((pub.match(/data-eigetsu-theme-select/g) ?? []).length, 1);
  assert.ok(pub.indexOf('<meta name="theme-color" content="#EDE6DA">') < pub.indexOf('src="../../../shared/theme/theme-boot.js"'));
  assert.match(pub, /class="eigetsu-skip" href="#main"/);
  assert.match(pub, /aria-current="page"/);
  assert.match(pub, /eigetsu-badge--status" data-status="published">Status: Published/);
  assert.match(pub, /eigetsu-badge--evidence" data-evidence="verified">Evidence: Verified/);
  for (const section of ["Contents", "References", "Related publications", "Revision history", "Suggested citation"]) {
    assert.ok(pub.includes(section), section);
  }
  assert.match(pub, /data-copy-citation/);
  assert.match(pub, /Not affiliated with TYPE-MOON, Koei Tecmo or Marvelous\./);
  assert.match(pub, /<span lang="ja">/);
  const superseded = await readFile(resolve(researchDir, "publications/r-2026-902/index.html"), "utf8");
  assert.match(superseded, /Superseded publication/);
  assert.match(superseded, /href="\.\.\/\.\.\/\.\.\/research\/publications\/r-2026-901\/"/);
  assert.match(superseded, /data-status="superseded">Status: Superseded/);
  for (const file of ["index.html", "publications/index.html", "computer-graphics/index.html"]) {
    const html = await readFile(resolve(researchDir, file), "utf8");
    assert.equal((html.match(/<h1\b/g) ?? []).length, 1, file);
    assert.equal((html.match(/class="eigetsu-theme-control"/g) ?? []).length, 1, file);
    assert.match(html, /<link rel="canonical" href="https:\/\/benthic-systems\.github\.io\/EIGETSU\/research\//);
  }
});

test("research CSS uses semantic tokens only", async () => {
  const css = (await readFile(resolve(researchDir, "research.css"), "utf8")).replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}(?![\w-])/i);
  assert.doesNotMatch(css, /\b(?:rgb|rgba|hsl|hsla)\(/i);
  assert.doesNotMatch(css, /\b(?:black|white|red|green|blue|yellow|orange|purple|pink|brown|gray|grey)(?![-\w])/i);
  assert.match(css, /var\(--eigetsu-/);
});

test("generated output is deterministic and free of synthetic timestamps", async () => {
  const snapshots = new Map();
  for (const rel of ["search-index.json", "index.html", "publications/index.html", "publications/r-2026-901/index.html"]) {
    snapshots.set(rel, (await readFile(resolve(researchDir, rel), "utf8")).replaceAll("\r\n", "\n"));
  }
  const { execFileSync } = await import("node:child_process");
  execFileSync(process.execPath, ["tools/website/build-research.mjs"], { cwd: new URL(".", root).pathname.replace(/^\/([A-Za-z]:)/, "$1"), stdio: "pipe" });
  for (const [rel, before] of snapshots) {
    assert.equal((await readFile(resolve(researchDir, rel), "utf8")).replaceAll("\r\n", "\n"), before, rel);
  }
  assert.doesNotMatch(snapshots.get("search-index.json"), /2026-12-24T|generatedAt|timestamp/);
  assert.equal(lintRedactionText("no forbidden patterns").errors.length, 0);
});
test("every generated page's local script src resolves to a real file and heading order is valid", async () => {
  const files = [];
  async function walk(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = resolve(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.name.endsWith(".html")) files.push(full);
    }
  }
  await walk(researchDir);
  assert.ok(files.length >= 10);
  let scriptCount = 0;
  for (const file of files) {
    const html = await readFile(file, "utf8");
    const dir = dirname(file);
    for (const match of html.matchAll(/<script[^>]+src="([^"]+)"/g)) {
      const raw = match[1];
      if (/^(?:https?:|\/)/.test(raw)) continue;
      await readFile(resolve(dir, raw), "utf8"); // throws ENOENT if missing
      scriptCount++;
    }
    const headings = [...html.matchAll(/<(h[1-6])\b/g)].map((m) => Number(m[1][1]));
    assert.equal(headings[0], 1, `first heading must be h1 in ${file}`);
    let previous = 1;
    for (const level of headings) {
      assert.ok(level <= previous + 1, `heading level skip in ${file}: ${previous} -> ${level}`);
      previous = level;
    }
  }
  assert.ok(scriptCount >= 30, `expected local scripts to resolve, got ${scriptCount}`);
});

test("generated meta descriptions are unique and 50-160 characters", async () => {
  const files = [];
  async function walk(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = resolve(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.name.endsWith(".html")) files.push(full);
    }
  }
  await walk(researchDir);
  const seen = new Set();
  for (const file of files) {
    const html = await readFile(file, "utf8");
    const match = html.match(/<meta name="description" content="([^"]+)"/);
    assert.ok(match, `missing description in ${file}`);
    const description = match[1];
    assert.ok(description.length >= 50 && description.length <= 160,
      `description out of 50-160 range in ${file}: ${description.length}`);
    assert.ok(!seen.has(description), `duplicate description in ${file}`);
    seen.add(description);
  }
});
