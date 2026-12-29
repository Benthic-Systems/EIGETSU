// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { FOOTER_COLUMNS, renderFooter } from "../lib/site-shell.mjs";

test("landing template exposes Translation Hub card alongside tool cards", async () => {
  const landing = await readFile(new URL("../templates/landing-sections.html", import.meta.url), "utf8");
  assert.match(landing, /href="\.\/viewer\/">.*Asset viewer/s);
  assert.match(landing, /href="\.\/dialogue\/">.*Dialogue viewer/s);
  assert.match(landing, /href="\.\/archive\/">.*Image archive/s);
  const card = landing.match(/<a class="getting-item" href="\.\/research\/tools\/translation\/">.*?<\/a>/s)?.[0] || "";
  assert.match(card, /<strong>Translation Hub<\/strong>/);
  assert.match(card, /Human translation is pending/);
  assert.doesNotMatch(card, /Spanish.*published|published.*Spanish/i);
  assert.doesNotMatch(card, /workbench/);
  const idx = { viewer: landing.indexOf('./viewer/'), dialogue: landing.indexOf('./dialogue/'), archive: landing.indexOf('./archive/'), translation: landing.indexOf('./research/tools/translation/') };
  assert.ok(idx.viewer < idx.dialogue && idx.dialogue < idx.archive && idx.archive < idx.translation);
});

test("footer Explore column includes Translation Hub", () => {
  const explore = FOOTER_COLUMNS.find(c => c.label === "Explore");
  assert.deepEqual(explore.links.map(l => l.label), ["Asset Viewer", "Dialogue Viewer", "Image Archive", "Translation Hub"]);
  assert.equal(explore.links[3].path, "research/tools/translation/");
  const footer = renderFooter({ base: "." });
  assert.match(footer, /Translation Hub/);
});
