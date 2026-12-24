// 01: inventory of identifier lists and their attachment to dialogue groups.
"use strict";
const L = require("./lib.cjs");
const d = L.load();
const out = [];
const idGroups = d.groups.filter(g => L.arch.isIdList(g[0]));
const dlgGroups = d.groups.filter(g => !L.arch.isIdList(g[0]));
console.log("identifier-list groups:", idGroups.length, "dialogue groups:", dlgGroups.length);
for (const g of idGroups) {
  const t = g[0];
  const fams = new Map();
  for (const s of t.strings) { const f = L.family(s); if (f) fams.set(f, (fams.get(f) || 0) + 1); }
  out.push({ entries: g.map(x => x.entry.index), members: g.length, count: t.count, R: t.recordSize, families: Object.fromEntries([...fams.entries()].sort((a,b)=>b[1]-a[1])) });
}
console.log("ID-list groups:");
for (const o of out) console.log("  entries", JSON.stringify(o.entries), "count", o.count, "families", JSON.stringify(o.families));

// attach per dialogue group: hash lookup over all non-pointer words
function attach(group) {
  const found = new Map(); // hash -> [{member, line, word}]
  const first = group[0];
  for (let i = 0; i < first.count; i++) {
    for (let w = 0; w < first.wordCount; w++) {
      if (group.some(t => t.pointerWords.includes(w))) continue;
      const v = group[0].records[i][w];
      const ev = d.events.get(v);
      if (!ev) continue;
      if (!found.has(v)) found.set(v, { id: ev.id, hit: [] });
      found.get(v).hit.push([i, w]);
    }
  }
  return found;
}
console.log("\nDialogue groups with count-matching ID list and hash attachment:");
const rows = [];
for (const g of dlgGroups) {
  const t = g[0];
  const sameCount = out.filter(o => o.count === t.count);
  const found = attach(g);
  const fams = new Map();
  for (const [h, f] of found) { const fam = L.family(f.id); fams.set(fam, (fams.get(fam) || 0) + f.hit.length); }
  rows.push({ group: t.entry.index, members: g.length, count: t.count, R: t.recordSize, idListCounts: sameCount.map(o => o.count + ":" + Object.keys(o.families).join("/")), attachedLines: [...found.values()].reduce((s, f) => s + f.hit.length, 0), distinctHashes: found.size, families: Object.fromEntries(fams) });
}
for (const r of rows) if (r.distinctHashes > 0 || r.idListCounts.length > 0) console.log(" ", JSON.stringify(r));
require("fs").writeFileSync("01-id-lists.json", JSON.stringify({ idListGroups: out, dialogueGroups: rows }, null, 1));
console.log("\nwrote 01-id-lists.json");
