// E13: verify the collection and identifier-bearing counts against the README.
"use strict";
const { load, arch } = require("./lib.cjs");
const d = load();
const hashId = new Map();
for (const [h, ev] of d.events) hashId.set(h, ev.id);
let entries = 0, eventLines = 0;
for (const g of d.groups) {
  if (g.length !== 5 || arch.isIdList(g[0])) continue;
  const ja = g[0], en = g[1];
  for (let i = 0; i < ja.count; i++) {
    if (arch.isPlaceholder(ja.strings[i]) && arch.isPlaceholder(en.strings[i])) continue;
    entries++;
    if (ja.records[i].some((v, w) => !ja.pointerWords.includes(w) && hashId.has(v))) eventLines++;
  }
}
console.log("collection entries (CLI rule):", entries, "identifier-bearing:", eventLines);
