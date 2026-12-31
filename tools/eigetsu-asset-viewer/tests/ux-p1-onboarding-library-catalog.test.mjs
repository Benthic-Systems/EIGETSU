// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const html = readFileSync(new URL("../src/index.html", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/style.css", import.meta.url), "utf8");

test("P1 onboarding keeps clear returning next action and reconnect/index state", () => {
  assert.match(html, /id="viewer-start-saved-status"/);
  assert.match(html, /id="viewer-start-reconnect"/);
  // Returning state makes reconnect the primary next action and clarifies state.
  assert.match(app, /action\.className=\"primary\"/);
  assert.match(app, /Saved folder:/);
  assert.match(app, /Permission needed to reconnect\./);
  assert.match(app, /Saved local index ready to reconnect\./);
  assert.match(app, /Reconnecting…/);
  assert.match(app, /Indexing locally…/);
  // Reconnect/index state remains visible in folder browser.
  assert.match(app, /Indexing continues — you can browse results already found\./);
  assert.match(app, /Local index ready\./);
});

test("P1 library browsing is identified-first with aligned columns and duplicate IDs", () => {
  // Identified-first ordering is preserved.
  assert.match(app, /const identityRank=entry=>\(entry\.catalogMatch\|\|entry\.reference\)\?0:1/);
  assert.match(app, /entries\.sort\(\(a,b\)=>identityRank\(a\)-identityRank\(b\)\)/);
  // List/grid has a real size column and header.
  assert.match(html, /class="folder-list-header-name">Name</);
  assert.match(html, /class="folder-list-header-size">Size</);
  assert.match(app, /"asset-size"/);
  // Duplicate IDs are surfaced clearly.
  assert.match(app, /Duplicate ID/);
  assert.match(app, /idText=entry\.fileId/);
  // Selection remains explicit.
  assert.match(app, /setAttribute\("aria-current",String\(folderBrowserSelectionKey===entry\.key\)\)/);
  // CSS aligns list columns.
  assert.match(css, /\.workspace\[data-library-view=\"folder\"\] #library-list\[data-folder-layout=\"list\"\] \.asset-size\{display:block;text-align:right\}/);
});

test("P1 catalog match card is fail-closed and uses manual/locate fallbacks", () => {
  // Manual fallback exists.
  assert.match(html, /id="catalog-manual"/);
  assert.match(html, /id="asset-manual"/);
  // Open in Preview is reserved for an already verified local match (SHA-known/opened), never ID-only.
  assert.match(app, /const shaVerified=connectedReady&&!!entry\.sha256&&folder\.entries\.some\(e=>e\.ext==="g1m"&&\(e\.sha256===entry\.sha256\|\|\(knownHashes&&knownHashes\.get\(e\.key\)===entry\.sha256\)\)\)/);
  assert.match(app, /const verifiedLocal=opened\|\|shaVerified/);
  assert.match(app, /const idCandidate=!verifiedLocal&&connectedReady&&!!entry\.sha256&&!!entry\.fileId&&folder\.entries\.some\(e=>e\.ext==="g1m"&&e\.fileId===entry\.fileId\)/);
  assert.match(app, /const canCheck=connectedReady&&!!entry\.sha256/);
  assert.match(app, /const canVerify=verifiedLocal\|\|canCheck/);
  assert.match(app, /\$\("catalog-open"\)\.hidden=!canVerify/);
  assert.match(app, /\$\("catalog-open"\)\.textContent=verifiedLocal\?"Open in Preview":\(idCandidate\?"Verify and open":"Check local file"\)/);
  // No false local matches while disconnected.
  assert.match(app, /No local match is claimed while disconnected\./);
  assert.match(app, /No local match is claimed until verified\./);
  // Candidate path is explicit and still requires click-time verification.
  assert.match(app, /A local candidate was found in the connected folder\. Verify and open checks the complete SHA-256 before opening\./);
  // Locate/open manually fallbacks remain.
  assert.match(app, /\$\("catalog-manual"\)\.textContent=\"Open manually\"/);
  assert.match(app, /\$\("catalog-folder"\)\.textContent=\"Locate in game folder\"/);
  // Asset detail card uses the same fail-closed split: Open in Preview only for SHA-verified/opened match.
  assert.match(app, /idCandidateG1m=!verifiedLocal&&asset\.ext==="g1m"&&connectedReady&&!!asset\.sha256&&!!asset\.fileId&&folder\.entries\.some\(e=>e\.ext==="g1m"&&e\.fileId===asset\.fileId\)/);
  assert.match(app, /\$\("asset-open"\)\.textContent=verifiedLocal\?"Open in Preview":\(idCandidateG1m\?"Verify and open":\(canCheckG1m\?"Check local file":"Open files"\)\)/);
  // Technical identity remains collapsed.
  assert.match(html, /Identity and technical details/);
});
