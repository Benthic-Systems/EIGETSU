// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PUBLIC_BUILD} from "../src/build-profile.js";
import {PRIVATE_REVIEW_PRESETS,NATIVE_IORI_CONFIG} from "../src/iori-private-review-presets.js";
import {publicBuildProfile, publicViewerHtml} from "../tools/modules.mjs";

const sourceHtml = new URL("../src/index.html", import.meta.url);

test("source builds keep the Studio review workspace isolated to development", async () => {
  assert.equal(PUBLIC_BUILD, false, "source profile keeps local Studio review available");
  assert.deepEqual(PRIVATE_REVIEW_PRESETS, [], "source tree ships no trusted personal pins");
  assert.equal(NATIVE_IORI_CONFIG, null, "native preview requires a separate trusted local configuration");
  const html = await readFile(sourceHtml, "utf8");
  for (const marker of ['id="studio-toggle"', 'id="studio-panel"', 'id="studio-title"', 'id="i-studio"']) {
    assert.ok(html.includes(marker), "source markup retains " + marker);
  }
  assert.match(publicBuildProfile, /export const PUBLIC_BUILD = true;/);
  assert.doesNotMatch(publicBuildProfile, /PUBLIC_BUILD = false/);
  const generated = await import("data:text/javascript," + encodeURIComponent(publicBuildProfile));
  assert.equal(generated.PUBLIC_BUILD, true, "generated hosted profile enables the public guard");
});

test("public viewer HTML removes every Studio entry while preserving normal controls", async () => {
  const source = await readFile(sourceHtml, "utf8");
  const published = publicViewerHtml(source);
  for (const marker of ['id="studio-toggle"', 'id="studio-panel"', 'id="studio-title"', 'id="i-studio"',
    'class="studio-panel"', 'class="studio-inspector"', 'studio-return', 'studio-viewport',
    'data-studio-preset', 'Iori Mounting Studio', 'blackbox404', 'iori-native-panel', 'data-native-pose', 'native-iori-frame']) {
    assert.ok(!published.includes(marker), "published markup excludes " + marker);
  }
  assert.ok(published.includes('id="studio-preset-label"'), "normal preview lighting stays available");
  for (const id of ["folder-tab", "catalog-tab", "preview-shortcut", "compare-toggle", "folder-panel",
    "catalog-panel", "preview-panel", "lighting-popover", "viewer-start-choose"]) {
    assert.ok(published.includes('id="' + id + '"'), "published markup retains #" + id);
  }
  assert.match(published, /<\/div>\n      <section id="folder-panel" class="catalog-panel" aria-label="Game folder workspace" hidden>/);
  assert.match(published, /src="\.\.\/shared\/theme\/theme-boot\.js"/);
  assert.match(published, /href="\.\.\/fonts\//);
  assert.ok(published.length < source.length, "Studio markup is removed");
  assert.throws(() => publicViewerHtml(published), /could not locate/,
    "the public transform requires the source Studio controls instead of silently accepting stripped markup");
});
