const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const core = require("../core.js");
const root = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const app = fs.readFileSync(path.join(root, "app.js"), "utf8");

test("all static UI IDs are unique and app targets exist", () => {
  const ids = Array.from(html.matchAll(/\bid="([^"]+)"/g), match => match[1]);
  assert.equal(new Set(ids).size, ids.length);
  const targets = Array.from(app.matchAll(/\$\("([^"]+)"\)/g), match => match[1]);
  for (const target of targets) assert.ok(ids.includes(target), "Missing target " + target);
  for (const match of html.matchAll(/href="#(i-[^"]+)"/g)) assert.ok(ids.includes(match[1]), "Missing icon " + match[1]);
});

test("page assets exist locally", () => {
  const assets = Array.from(html.matchAll(/(?:src|href)="([^"#]+\.(?:js|css))"/g), match => match[1]);
  assert.equal(assets.length, 4);
  for (const asset of assets) assert.ok(fs.existsSync(path.join(root, asset)), "Missing asset " + asset);
});

test("fictional sample is valid and includes both complete and incomplete pairs", () => {
  require("../demo.js");
  const demo = globalThis.DialogueDemo;
  const entries = core.parseFile(JSON.stringify(demo.entries), "json");
  assert.equal(demo.sample, true);
  assert.equal(new Set(entries.map(entry => entry.id)).size, entries.length);
  assert.ok(entries.some(entry => core.hasText(entry.ja) && core.hasText(entry.en)));
  assert.ok(entries.some(entry => !core.hasText(entry.ja)));
  assert.ok(entries.some(entry => !core.hasText(entry.en)));
});

test("dialogue source page assets and IDs are consistent", () => {
  const page = fs.readFileSync(path.join(root, "fatesr.html"), "utf8");
  const script = fs.readFileSync(path.join(root, "fatesr.js"), "utf8");
  const ids = Array.from(page.matchAll(/\bid="([^"]+)"/g), match => match[1]);
  assert.equal(new Set(ids).size, ids.length);
  const targets = Array.from(script.matchAll(/\$\("([^"]+)"\)/g), match => match[1]);
  for (const target of targets) assert.ok(ids.includes(target), "Missing target " + target);
  for (const match of page.matchAll(/href="#(i-[^"]+)"/g)) assert.ok(ids.includes(match[1]), "Missing icon " + match[1]);
  const assets = Array.from(page.matchAll(/(?:src|href)="([^"#]+\.(?:js|css))"/g), match => match[1]);
  for (const asset of assets) assert.ok(fs.existsSync(path.join(root, asset)), "Missing asset " + asset);
  assert.ok(fs.existsSync(path.join(root, "fatesr-worker.js")), "Missing worker");
});
