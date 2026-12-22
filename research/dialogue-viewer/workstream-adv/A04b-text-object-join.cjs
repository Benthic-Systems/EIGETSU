// A04b: join test between ADV identifiers and object DB text objects.
"use strict";
const fs = require("fs");
const { load, arch } = require("./lib.cjs");
const d = load();
const objects = JSON.parse(fs.readFileSync("<RESEARCH_ROOT>/workstream-d/text-objects.json", "utf8"));
const ktids = new Set(objects.map(o => parseInt(o.ktid, 16) >>> 0));
console.log("text objects:", objects.length, "distinct ktids:", ktids.size);
const advIds = new Set();
for (const t of d.tables) if (arch.isIdList(t)) for (const s of t.strings) if (/^ADV/.test(s)) advIds.add(s);
let hits = 0;
for (const id of advIds) if (ktids.has(arch.ktHash(id))) hits++;
console.log("ADV ids:", advIds.size, "whose KT hash equals a text-object ktid:", hits);
// any text object containing ADV-like text?
console.log("text objects containing 'ADV':", objects.filter(o => /ADV/i.test(o.text)).length);
// any text object text equal to an ADV line text?
const advTexts = new Set();
for (const g of d.groups) if (g.length === 5 && g[0].entry.index === 19436) for (const s of g[0].strings) if (s) advTexts.add(s);
const inter = objects.filter(o => advTexts.has(o.text));
console.log("text objects whose text equals an ADV line text:", inter.length, JSON.stringify(inter.slice(0, 5)));
// do the text objects contain character names that could be speakers?
const names = objects.filter(o => /^[\u3040-\u30ff\u4e00-\u9fff]{2,8}$/.test(o.text)).map(o => o.text);
console.log("short Japanese text objects:", names.length, "sample:", JSON.stringify(names.slice(0, 30)));
