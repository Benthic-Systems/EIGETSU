// E02: orphaned / unreferenced identifiers and rows without identifiers (v2).
"use strict";
const fs = require("fs");
const { load, arch, family } = require("./lib.cjs");
const d = load();
// hashes that occur as non-pointer words in dialogue (non-id-list) tables
const referenced = new Set();
for (const g of d.groups) {
  if (g.length !== 5 || arch.isIdList(g[0])) continue;
  for (const t of g) for (const r of t.records) for (let w = 0; w < r.length; w++) { if (t.pointerWords.includes(w)) continue; referenced.add(r[w]); }
}
const out = { families: [], rowsWithoutId: [] };
for (const g of d.groups) {
  if (g.length !== 5 || !arch.isIdList(g[0])) continue;
  const t = g[0];
  const distinct = new Set(t.strings.filter(s => arch.isIdentifier(s)));
  const attached = new Set([...distinct].filter(s => referenced.has(arch.ktHash(s))));
  const unattached = [...distinct].filter(s => !attached.has(s));
  const fams = new Map(), famAtt = new Map(), famUn = new Map();
  for (const s of distinct) { const f = family(s); fams.set(f, (fams.get(f)||0)+1); if (attached.has(s)) famAtt.set(f, (famAtt.get(f)||0)+1); else famUn.set(f, (famUn.get(f)||0)+1); }
  out.families.push({ idList: g[0].entry.index, count: t.count, distinct: distinct.size, attached: attached.size, unattached: unattached.length, families: Object.fromEntries(fams), attachedFamilies: Object.fromEntries(famAtt), unattachedFamilies: Object.fromEntries(famUn), unattachedSample: unattached.slice(0, 20) });
  console.log("idList", g[0].entry.index, "distinct", distinct.size, "attached", attached.size, "unattached", unattached.length, "by family", JSON.stringify(Object.fromEntries(famUn)), "sample", JSON.stringify(unattached.slice(0, 8)));
}
// rows without identifier, only for groups that have a companion list
const companions = new Set([19436, 20077, 21236, 21470, 21505, 21510, 21515, 21520, 21525, 21530, 21535, 22241]);
for (const g of d.groups) {
  if (g.length !== 5 || arch.isIdList(g[0]) || !companions.has(g[0].entry.index)) continue;
  const t = g[0];
  let noId = 0; const runs = []; let start = -1;
  for (let i = 0; i <= t.count; i++) {
    let found = false;
    if (i < t.count) for (let w = 0; w < t.wordCount && !found; w++) { if (t.pointerWords.includes(w)) continue; if (d.events.has(t.records[i][w])) found = true; }
    const no = i < t.count && !found;
    if (no && start < 0) start = i;
    if (!no && start >= 0) { runs.push([start, i - 1]); start = -1; }
    if (no) noId++;
  }
  out.rowsWithoutId.push({ group: t.entry.index, lines: t.count, rowsWithoutId: noId, runs });
  console.log("group", t.entry.index, "lines", t.count, "rows without identifier", noId, "runs", runs.length);
}
fs.writeFileSync("E02-orphans.json", JSON.stringify(out, null, 1));
console.log("wrote E02-orphans.json");
