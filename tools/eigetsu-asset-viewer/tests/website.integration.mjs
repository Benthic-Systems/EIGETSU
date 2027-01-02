// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readFile, readdir, mkdtemp, mkdir, writeFile, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join, dirname, resolve, sep} from "node:path";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {sourceRoots, viewerFiles as files, fontFiles as fonts, sharedTheme, sharedShell, sourceArchiveTests as tests, generatedOutputs, publicBuildProfile, publicViewerHtml} from "../tools/modules.mjs";
import {sourceArchiveBytes} from "../source-archive.mjs";

const site = new URL("../../../website/", import.meta.url);
const source = new URL("../src/", import.meta.url);
const viewer = new URL("viewer/", site);

test("landing page links to the viewer and the viewer uses the shared shell", async () => {
  const landing = await readFile(new URL("../../../tools/website/templates/landing-sections.html", import.meta.url), "utf8");
  const home = await readFile(new URL("index.html", site), "utf8");
  const html = await readFile(new URL("index.html", viewer), "utf8");
  assert.match(home, /href="\.\/viewer\/" class="card"[^>]*>[\s\S]*?<h3>Asset Viewer<\/h3>/, "published landing page links the viewer");
  assert.match(landing, /href="\.\/viewer\/" class="card"[^>]*>[\s\S]*?<h3>Asset Viewer<\/h3>/);
  assert.match(html, /<a class="eigetsu-brand" href="\.\.\/" aria-label="EIGETSU home">/);
  assert.match(html, /<nav class="eigetsu-primary-nav" id="eigetsu-primary-nav" aria-label="Primary">/);
  for (const label of ["Explore", "Research"]) {
    assert.match(html, new RegExp('<button class="eigetsu-nav-trigger"[^>]*aria-expanded="false"[^>]*><span class="eigetsu-nav-trigger__label">' + label + '</span>'));
  }
  assert.match(html, /<li><a href="\.\.\/about\/">About<\/a><\/li>/);
  assert.match(html, /<a class="eigetsu-skip" href="#main">Skip to content<\/a>/);
  assert.match(html, /class="eigetsu-mobile-theme__toggle"[^>]*data-eigetsu-theme-toggle/);
  assert.match(html, /id="eigetsu-mobile-theme-options"[\s\S]*?First Light[\s\S]*?Last Light[\s\S]*?System/);
  assert.match(html, /<main class="stage" id="main"/);
  // The shared shell keeps Explore current without repeating the viewer name
  // in a second breadcrumb row.
  assert.match(html, /<li class="eigetsu-nav-group is-current">\s*<button[^>]*><span class="eigetsu-nav-trigger__label">Explore<\/span>/);
  assert.match(html, /<li><a href="\.\.\/viewer\/" aria-current="page"><span class="eigetsu-nav-link-label">Asset Viewer<\/span><\/a><\/li>/);
  assert.match(html, /<li><a href="\.\.\/archive\/"><span class="eigetsu-nav-link-label">Image Archive<\/span><\/a><\/li>/);
  assert.doesNotMatch(html, /class="eigetsu-nav-icon"/, "viewer nav should use label-only links");
  assert.doesNotMatch(html, /<li aria-current="page">Asset Viewer<\/li>/);
  assert.doesNotMatch(html, /id="dialogue-link"|id="archive-link"/);
  assert.match(html, /is not affiliated with TYPE-MOON, Koei Tecmo or Marvelous\./);
  const shellLinks = new Set(["../", "../viewer/", "../research/", "../about/", "../archive/", "../atlas/", "../dialogue/", "../about/#licensing",
    "../research/computer-graphics/", "../research/dialogue-narrative/", "../research/game-data-formats/",
    "../research/community-modding/", "../research/tools/", "../research/tools/dialogue-workbench/",
    "../research/tools/translation/", "../research/publications/"]);
  for (const link of shellLinks) {
    if (link.includes("#")) continue;
    await readFile(new URL(link.slice(3) + "index.html", site));
  }
  await readFile(new URL("archive/index.html", site));
  await readFile(new URL("dialogue/index.html", site));
  // The help guide links to these three public issue records on explicit
  // user navigation. They are not loaded resources or remote dependencies.
  const roadmapLinks = new Set([194, 202, 213].map(id => "https://github.com/Benthic-Systems/EIGETSU/issues/" + id));
  const studioCredits = new Set(["https://x.com/blackbox404"]);
  for (const link of roadmapLinks) assert.ok(html.includes('<a href="' + link + '">'), "Missing help roadmap link: " + link);
  for (const [, attribute, href] of html.matchAll(/\b(href|src)="([^"]+)"/g)) {
    if (attribute === "href" && (roadmapLinks.has(href) || studioCredits.has(href))) continue;
    if (href.startsWith("#") || href === "https://benthic-systems.github.io/EIGETSU/viewer/" || shellLinks.has(href)) continue;
    if (href.startsWith("../fonts/") || href.startsWith("../shared/")) {
      await readFile(new URL(href.slice(3), site));
      continue;
    }
    assert.ok(href.startsWith("./"), "Unexpected viewer URL: " + href);
    assert.ok([...files, "LICENSE.txt", "eigetsu-source.zip"].includes(href.slice(2)),
      "Missing viewer resource: " + href);
  }
});

test("published files match the public viewer build and include matching GPL source", async () => {
  assert.deepEqual((await readdir(viewer)).sort(), [...files, ...generatedOutputs.map(output=>output.file)].sort());
  for (const name of files) {
    const expected = name === "build-profile.js" ? Buffer.from(publicBuildProfile) :
      name === "index.html" ? Buffer.from(publicViewerHtml(await readFile(new URL(name, source), "utf8"))) :
      await readFile(new URL(name, source));
    assert.deepEqual(await readFile(new URL(name, viewer)), expected, name);
  }
  const publishedHtml = await readFile(new URL("index.html", viewer), "utf8");
  assert.doesNotMatch(publishedHtml, /id="studio-(?:toggle|panel|title)"/, "published viewer has no Studio entry");
  assert.match(await readFile(new URL("build-profile.js", viewer), "utf8"), /export const PUBLIC_BUILD = true;/);
  assert.match(await readFile(new URL("build-profile.js", source), "utf8"), /export const PUBLIC_BUILD = false;/);
  const zip = await readFile(new URL("eigetsu-source.zip", viewer));
  const entries = new Map();
  let offset = 0;
  while (zip.readUInt32LE(offset) === 0x04034b50) {
    assert.equal(zip.readUInt16LE(offset + 8), 0, "Expected stored ZIP entry");
    const size = zip.readUInt32LE(offset + 18), nameLength = zip.readUInt16LE(offset + 26);
    const extraLength = zip.readUInt16LE(offset + 28);
    const name = zip.toString("utf8", offset + 30, offset + 30 + nameLength);
    const start = offset + 30 + nameLength + extraLength;
    assert.ok(!entries.has(name), "Duplicate ZIP entry: " + name);
    entries.set(name, zip.subarray(start, start + size));
    offset = start + size;
  }
  assert.equal(zip.readUInt32LE(offset), 0x02014b50);
  const expected = [...sourceRoots, ...files.map(n => "src/" + n), ...tests.map(n => "tests/" + n),
    ...fonts.map(n => "fonts/" + n), ...sharedTheme.map(n => "shared/theme/" + n),
    ...sharedShell.map(n => "shared/site/" + n)];
  assert.deepEqual([...entries.keys()].sort(), expected.sort(), "Source ZIP file set");
  for (const name of expected) {
    const url = name.startsWith("fonts/") || name.startsWith("shared/") ? new URL(name, site) : new URL("../" + name, import.meta.url);
    assert.deepEqual(entries.get(name), sourceArchiveBytes(name, await readFile(url)), "Source ZIP: " + name);
    if (!name.endsWith(".ttf")) {
      assert.doesNotMatch(entries.get(name).toString("utf8"), /Private-Extraction|BEGIN (?:RSA |OPENSSH )?PRIVATE KEY/i, name);
    }
  }
  const css = await readFile(new URL("style.css", viewer), "utf8");
  for (const name of fonts.filter(n => n.endsWith(".ttf"))) {
    assert.ok(css.includes('url("../fonts/' + name + '")'), name);
  }
  assert.deepEqual(await readFile(new URL("LICENSE.txt", viewer)), await readFile(new URL("../LICENSE", import.meta.url)));
  // The downloaded source must rebuild without a repository checkout.
  const temporary = await mkdtemp(join(tmpdir(), "eigetsu-source-check-"));
  try {
    for (const [name, bytes] of entries) {
      const file = resolve(temporary, name);
      assert.ok(file.startsWith(resolve(temporary) + sep), "Unsafe archive entry");
      await mkdir(dirname(file), {recursive:true});
      await writeFile(file, bytes);
    }
    await promisify(execFile)(process.execPath, ["build.mjs"], {cwd:temporary});
    assert.deepEqual(await readFile(join(temporary, "dist/eigetsu-source.zip")), zip, "Standalone source rebuild");
    // The downloaded source still builds a local Studio review workspace.
    assert.match(await readFile(join(temporary, "dist/build-profile.js"), "utf8"), /export const PUBLIC_BUILD = false;/);
    const standaloneHtml = await readFile(join(temporary, "dist/index.html"), "utf8");
    assert.match(standaloneHtml, /id="studio-toggle"/);
    assert.match(standaloneHtml, /id="studio-panel"/);
  } finally {
    await rm(temporary, {recursive:true, force:true, maxRetries:5, retryDelay:200});
  }
});
