// E05b: detail for IDs attached to rows with differing text.
"use strict";
const { load, arch } = require("./lib.cjs");
const d = load();
const hashId = new Map();
for (const [h, ev] of d.events) hashId.set(h, ev.id);
const rows = [];
for (const g of d.groups) {
  if (g.length !== 5 || arch.isIdList(g[0])) continue;
  const ja = g[0], en = g[1];
  for (let i = 0; i < ja.count; i++) {
    let id = null;
    for (let w = 0; w < ja.wordCount && !id; w++) { if (ja.pointerWords.includes(w)) continue; id = hashId.get(ja.records[i][w]) || null; }
    rows.push({ group: ja.entry.index, line: i, ja: ja.strings[i], en: en.strings[i], id });
  }
}
const byId = new Map();
for (const r of rows) { if (!r.id) continue; if (!byId.has(r.id)) byId.set(r.id, []); byId.get(r.id).push(r); }
const diff = [...byId.entries()].filter(([id, rs]) => new Set(rs.map(r => r.ja)).size > 1 || new Set(rs.map(r => r.en)).size > 1);
console.log("IDs with differing text:", diff.length);
for (const [id, rs] of diff) {
  console.log("==", id);
  for (const r of rs.slice(0, 3)) console.log("   ", r.group + "/" + r.line, "ja:", JSON.stringify(r.ja.slice(0, 30)), "en:", JSON.stringify(r.en.slice(0, 30)));
  if (rs.length > 3) console.log("    ... " + (rs.length - 3) + " more rows");
}
