// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { FOOTER_COLUMNS, renderFooter } from "../lib/site-shell.mjs";

test("landing template exposes four live tool cards and Research access", async () => {
  const landing = await readFile(new URL("../templates/landing-sections.html", import.meta.url), "utf8");
  for (const [path, label] of [["./viewer/", "Asset Viewer"], ["./dialogue/", "Dialogue Viewer"], ["./archive/", "Image Archive"], ["./research/tools/translation/", "Translation Hub"]]) {
    assert.match(landing, new RegExp(`href="${path.replaceAll("/", "\\/")}" class="card".*?<h3>${label}<\\/h3>`, "s"));
  }
  assert.match(landing, /href="\.\/research\/">Explore research/);
  const translation = landing.match(/<a href="\.\/research\/tools\/translation\/" class="card".*?<\/a>/s)?.[0] || "";
  assert.match(translation, /Human translation is pending/);
  assert.doesNotMatch(translation, /Spanish.*published|published.*Spanish|workbench/i);
  assert.doesNotMatch(landing, /<footer/, "the shared site footer is the only landing footer");
  const idx = { viewer: landing.indexOf('./viewer/'), dialogue: landing.indexOf('./dialogue/'), archive: landing.indexOf('./archive/'), translation: landing.indexOf('./research/tools/translation/') };
  assert.ok(idx.viewer < idx.dialogue && idx.dialogue < idx.archive && idx.archive < idx.translation);
});

test("footer Explore column includes Translation Hub", () => {
  const explore = FOOTER_COLUMNS.find(c => c.label === "Explore");
  assert.deepEqual(explore.links.map(l => l.label), ["Asset Viewer", "Dialogue Viewer", "Image Archive", "Character Atlas", "Translation Hub"]);
  assert.equal(explore.links[4].path, "research/tools/translation/");
  const footer = renderFooter({ base: "." });
  assert.match(footer, /Translation Hub/);
});
