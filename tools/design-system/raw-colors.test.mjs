// SPDX-License-Identifier: GPL-3.0-only
// Ratchet: the design system owns the palette. Application stylesheets may
// keep a recorded number of legacy literal colours, but the count may never
// grow and a new stylesheet may not start with any.
import test from "node:test";
import assert from "node:assert/strict";
import {readFile, readdir} from "node:fs/promises";

const root = new URL("../../", import.meta.url);

// Lower these numbers as files are migrated; never raise them without a
// DESIGN-SYSTEM.md decision.
const BASELINE = {
  "tools/eigetsu-asset-viewer/src/style.css": 4,
  "tools/dialogue-viewer/styles.css": 77,
  "tools/dialogue-viewer/fatesr.css": 21,
  "tools/dialogue-viewer/site.css": 31,
  "website/index.html": 0,
  "website/archive/archive.css": 0,
};

const COLOR = /#[0-9a-fA-F]{3,8}(?![\w-])|\brgba?\(|\bhsla?\(/g;
const count = text => (text.match(COLOR) || []).length;

async function textOf(file) {
  const raw = await readFile(new URL(file, root), "utf8");
  if (!file.endsWith(".html")) return raw;
  // Only inline styles count; meta values and HTML entities do not.
  return [...raw.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join("\n");
}

test("recorded legacy palettes never grow", async () => {
  for (const [file, ceiling] of Object.entries(BASELINE)) {
    const found = count(await textOf(file));
    assert.ok(found <= ceiling, file + ": " + found + " raw colours > recorded " + ceiling);
  }
});

test("no new stylesheet introduces a private palette", async () => {
  const groups = [
    ["tools/eigetsu-asset-viewer/src/", ".css"],
    ["tools/dialogue-viewer/", ".css"],
  ];
  for (const [dir, suffix] of groups) {
    for (const entry of await readdir(new URL(dir, root))) {
      if (!entry.endsWith(suffix)) continue;
      const file = dir + entry;
      if (file in BASELINE) continue;
      assert.equal(count(await textOf(file)), 0, file + " must use semantic tokens");
    }
  }
});
