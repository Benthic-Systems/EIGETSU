// 13: verify the collection and event-line counts.
"use strict";
const { load, arch } = require("./lib.cjs");
const d = load();
const hashId = new Map();
for (const [h, ev] of d.events) hashId.set(h, ev.id);
let entries = 0, eventLines = 0, allText = 0;
for (const g of d.groups) {
  if (g.length !== 5 || arch.isIdList(g[0])) continue;
  const ja = g[0], en = g[1];
  for (let i = 0; i < ja.count; i++) {
    const a = ja.strings[i], b = en.strings[i];
    if (a || b) allText++;
    if (arch.isPlaceholder(a) && arch.isPlaceholder(b)) continue;
    entries++;
    if (hashId.has(ja.records[i][1]) || hashId.has(ja.records[i][2]) || hashId.has(ja.records[i][3]) || hashId.has(ja.records[i][4]) || hashId.has(ja.records[i][5]) || hashId.has(ja.records[i][0])) eventLines++;
  }
}
console.log("collection entries (CLI rule):", entries, "identifier-bearing:", eventLines, "lines with any text:", allText);
// browser rule: text in any language
let browser = 0;
for (const g of d.groups) {
  if (g.length !== 5 || arch.isIdList(g[0])) continue;
  for (let i = 0; i < g[0].count; i++) if (g.some(m => m.strings[i] !== "")) browser++;
}
console.log("browser view entries (text in any language):", browser);
