const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const dir = path.resolve(__dirname, "..");
const integration = require("../native-catalogue-integration.js");

test("verified catalogue path is exact and normalized without guessing containers", () => {
  assert.equal(integration.CATALOGUE_PATH, "ebc8c781/170b1e1e.bin");
  for (const valid of [
    "ebc8c781/170b1e1e.bin", "FateSamuraiRemnant/ebc8c781/170b1e1e.bin",
    "C:\\Games\\FateSamuraiRemnant\\ebc8c781\\170b1e1e.bin", "/root/ebc8c781/170b1e1e.bin"
  ]) assert.equal(integration.isVerifiedCataloguePath(valid), true, valid);
  for (const invalid of [
    "ebc8c781/other.bin", "other/170b1e1e.bin", "ebc8c781/170b1e1e.bin.bak",
    "170b1e1e.bin", "", null, undefined, 42
  ]) assert.equal(integration.isVerifiedCataloguePath(invalid), false, String(invalid));
});

test("dialogue profile exposes the physical table start used for approved identity", () => {
  assert.equal(integration.dialogueProfile.start, 20077);
  assert.equal(integration.dialogueProfile.languageCount, 5);
  assert.equal(integration.dialogueProfile.recordSize, 24);
});

test("source, site and styles carry the alignment, scroll and responsive-measure corrections", () => {
  const js = fs.readFileSync(path.join(dir, "fatesr.js"), "utf8");
  const css = fs.readFileSync(path.join(dir, "fatesr.css"), "utf8");
  const html = fs.readFileSync(path.join(dir, "fatesr.html"), "utf8");
  assert.match(js, /function anchorCorpusIndex\(line\)/);
  assert.match(js, /line\.nativeRowIdentity !== profile\.id \+ "\/dialogue\/" \+ line\.lineIndex/);
  assert.match(js, /function autoLoadCatalogue\(/);
  assert.match(js, /function catalogueReaderKeydown\(/);
  assert.match(js, /function catalogueDetailActive\(/);
  assert.doesNotMatch(js, /const index = aligned \? line\.lineIndex : -1/);
  assert.match(html, /id="catalogue-reader-detail-body"[^>]*tabindex="0"[^>]*role="region"/);
  assert.match(css, /--catalogue-reader-measure: min\(860px, 100%\)/);
  assert.match(css, /\.catalogue-reader-detail-body \{[\s\S]*?overflow-y: auto/);
  for (const name of ["fatesr.js", "fatesr.css", "fatesr.html", "native-catalogue.js", "native-catalogue-integration.js", "native-catalogue-worker.js", "catalogue-navigation.js", "game-folder.js"]) {
    const source = fs.readFileSync(path.join(dir, name), "utf8");
    const site = fs.readFileSync(path.resolve(dir, "..", "..", "website", "dialogue", name === "fatesr.html" ? "index.html" : name), "utf8");
    if (name === "fatesr.html") {
      assert.match(site, /id="catalogue-reader-detail-body"[^>]*tabindex="0"/);
    } else {
      const expected = name === "fatesr.css" ? source.replaceAll('url("fonts/', 'url("../fonts/') : source;
      assert.equal(site, expected, name + " source/site parity");
    }
  }
});
