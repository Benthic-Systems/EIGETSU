// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("../src/", import.meta.url);
const read = (name) => readFile(new URL(name, root), "utf8");

test("#219 toolbar removes redundant labels and keeps status/privacy info elsewhere", async () => {
  const html = await read("index.html");
  const app = await read("app.js");

  // No redundant breadcrumb.
  assert.doesNotMatch(html, /class="eigetsu-viewer-breadcrumbs"/);
  assert.doesNotMatch(html, /<li><a href="\.\.\/">\s*Explore\s*<\/a><\/li>\s*<li aria-current="page">\s*Asset Viewer\s*<\/li>/);

  // No folder pill / redundant toolbar labels.
  assert.doesNotMatch(html, /id="topbar-folder-button"/);
  assert.doesNotMatch(html, /id="dialogue-link"/);
  assert.doesNotMatch(html, /id="archive-link"/);
  assert.doesNotMatch(html, /class="privacy"[^>]*>[\s\S]*Local only/);

  // Essential header controls remain.
  for (const id of ["folder-tab", "catalog-tab", "open", "viewer-tools", "help"]) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }

  // Privacy/status info remains elsewhere (status bar / help).
  assert.match(html, /class="status-item status-privacy"[\s\S]*Local only/);
  assert.match(html, /Files are read locally on this device\. No game data is uploaded\./);
  assert.match(html, /id="status-folder"/);

  // Removed IDs are guarded in JS.
  assert.match(app, /const dl=\$\("dialogue-link"\); if\(dl\) dl\.hidden=false;/);
  assert.match(app, /const al=\$\("archive-link"\); if\(al\) al\.hidden=false;/);
  assert.match(app, /const topbarFolderButton=\$\("topbar-folder-button"\)/);
});

test("#222 Preview control lives in toolbar, is accessible, and has no duplicate/hidden leftover", async () => {
  const html = await read("index.html");
  const app = await read("app.js");

  const matches = html.match(/id="preview-shortcut"/g) || [];
  assert.equal(matches.length, 1, "preview-shortcut must exist exactly once");

  // In toolbar/header actions, named Preview, accessible label.
  assert.match(html, /class="header-actions"[\s\S]*id="preview-shortcut"[\s\S]*>Preview<\/button>[\s\S]*id="open"/);
  assert.match(html, /id="preview-shortcut"[^>]*aria-label="Return to model or movie preview"[^>]*>Preview<\/button>/);
  // No hidden leftover control in stage; toolbar control uses disabled state (not hidden).
  assert.doesNotMatch(html, /id="preview-shortcut"[^>]*hidden/);
  assert.doesNotMatch(html, /collapsed-preview-shortcut/);

  // Enabled in full-width browse workspaces, and on mobile for returning to
  // the current model/movie preview from the compact session library.
  // One writer owns the pressed state of every workspace button, so Preview,
  // Compare and Studio cannot disagree.
  assert.match(app, /const active=studioMode\?"studio":libraryTab==="folder"\?"folder":libraryTab==="catalog"\?"catalog":compareIsActive\(\)\?"compare":"preview";/);
  assert.match(app, /\["preview-shortcut","preview"\],\["compare-toggle","compare"\],\["studio-toggle","studio"\]/);
  assert.doesNotMatch(app, /(?:ps|browseReturn|compareDom\.toggle)\.setAttribute\("aria-pressed"/);

  // Click handler still returns to preview/files.
  assert.match(app, /\$\("preview-shortcut"\)\.addEventListener\("click",\(\)=>\{if\(studioMode\)\{leaveStudio\(\{history:"push"\}\);return;\}if\(libraryTab==="catalog"\|\|libraryTab==="folder"\)\{setLibraryTab\("files",\{restoreTimeline:true\}\);/);
});

test("#222 session rail tabs show full labels and subtitles wrap without midword truncation", async () => {
  const html = await read("index.html");
  const css = await read("style.css");
  for (const [id, label] of [["files-tab","Session files"],["favorites-tab","Favorites"],["recent-tab","Recent"]]) {
    assert.match(html, new RegExp(`id="${id}"[^>]*aria-label="${label}"`));
    assert.match(html, new RegExp(`id="${id}"[\\s\\S]*?<span class="tab-full">${label}<\\/span>`));
  }
  // No ellipsis truncation on tab labels; compact padding.
  assert.doesNotMatch(css, /\.library-tabs button\{[^}]*text-overflow:ellipsis/);
  assert.match(css, /\.library-tabs button\{[^}]*padding:6px 3px/);
  // Subtitles/names wrap readably (no ellipsis truncation / horizontal scroll).
  assert.match(css, /\.asset-name,\.asset-kind\{[^}]*white-space:normal[^}]*overflow-wrap:break-word/);
  assert.doesNotMatch(css, /\.asset-name,\.asset-kind\{[^}]*text-overflow:ellipsis/);
});

test("Workspace options are grouped and actions have visible names", async () => {
  const html = await read("index.html");
  const css = await read("style.css");
  const app = await read("app.js");
  const tools = html.slice(html.indexOf('<details id="viewer-tools"'), html.indexOf('</details>', html.indexOf('<details id="viewer-tools"')));
  for (const heading of ["Layout", "Workspace", "Controls and help"]) assert.ok(tools.includes(`>${heading}</h2>`), heading);
  for (const text of ["Reset layout", "Enter fullscreen", "Diagnostics", "Help"]) assert.ok(tools.includes(`>${text}`), text);
  assert.doesNotMatch(tools, /(?:Reset layout|fullscreen workspace|Diagnostics)[^>]*>\?\s*</i);
  assert.match(css, /\.viewer-tool-controls\{grid-template-columns:1fr;align-items:stretch/);
  assert.match(css, /\.viewer-tool-group\+\.viewer-tool-group\{border-inline-start:0;border-block-start:1px solid var\(--line\)\}/, "Workspace options groups stack with horizontal separators");
  assert.match(css, /@media\(max-width:600px\)[\s\S]*?\.viewer-tool-controls\{grid-template-columns:1fr/);
  assert.match(app, /button\.textContent=on\?"Exit fullscreen":"Enter fullscreen"/);
});
