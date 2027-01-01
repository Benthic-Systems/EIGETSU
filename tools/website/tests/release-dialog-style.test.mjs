// SPDX-License-Identifier: GPL-3.0-only
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const cssUrl = new URL("../../../website/shared/site/site-shell.css", import.meta.url);
const jsUrl = new URL("../../../website/shared/site/site-menu.js", import.meta.url);

async function read(url) { return readFile(url, "utf8"); }

test("release dialog uses semantic token hierarchy (no raw colors)", async () => {
  const css = await read(cssUrl);
  const dialog = css.slice(css.indexOf(".eigetsu-release-dialog"));
  // No raw colors anywhere in the release-dialog block.
  assert.doesNotMatch(dialog, /#[0-9a-f]{3,8}\b/i);
  assert.doesNotMatch(dialog, /\b(?:rgb|rgba|hsl|hsla)\(/i);

  // Accent section headings.
  assert.match(css, /\.eigetsu-release-category h3\s*\{[^}]*color:\s*var\(--eigetsu-accent\)/s);
  // Muted note body, with major feature titles standing out.
  assert.match(css, /\.eigetsu-release-dialog li\s*\{[^}]*color:\s*var\(--eigetsu-text-secondary\)/s);
  assert.match(css, /\.eigetsu-release-dialog li strong\s*\{[^}]*color:\s*var\(--eigetsu-text-primary\)/s);
  // Release title / label is a primary major title.
  assert.match(css, /\.eigetsu-release-label\s*\{[^}]*color:\s*var\(--eigetsu-text-primary\)/s);
  // Metadata in an overlay needs secondary text contrast (tertiary is canvas-only).
  assert.match(css, /\.eigetsu-release-status\s*\{[^}]*color:\s*var\(--eigetsu-text-secondary\)/s);
  // Both timestamp positions are readable on the overlay; scale/spacing distinguish metadata.
  assert.match(css, /\.eigetsu-release-timing\s*\{[^}]*color:\s*var\(--eigetsu-text-secondary\)/s);
  assert.match(css, /\.eigetsu-release-relative\s*\{[^}]*color:\s*var\(--eigetsu-text-secondary\)/s);
  assert.match(css, /\.eigetsu-release-highlights\s*\{[^}]*padding-inline-start/s);
  assert.match(css, /\.eigetsu-release-notes\s*> summary\s*\{[^}]*min-height:\s*44px/s);
});

test("release dialog markup keeps semantic classes for titles and timestamps", async () => {
  const js = await read(jsUrl);
  assert.match(js, /lead\.className = "eigetsu-release-note-title"/);
  assert.match(js, /absolute\.className = "eigetsu-release-time"/);
  // Preserve version-aware / candidate / dismissal behavior anchors.
  for (const token of [
    "eigetsu-release-candidate",
    "eigetsu-release-status",
    "Candidate · publication not confirmed",
    "Published ",
    "Built ",
    "Published ",
    "Earlier releases",
    "eigetsu-release-history",
    "eigetsu-release-highlights",
    "eigetsu-release-notes",
    "eigetsu-release-index",
    "eigetsu-website-release",
  ]) assert.ok(js.includes(token), token);
});
