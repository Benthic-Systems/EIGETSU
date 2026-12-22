// E11: are the 50 unattached TEV ids exactly the 50 list/hash mismatches?
"use strict";
const { load, arch } = require("./lib.cjs");
const d = load();
const g = d.groups.find(x => x[0].entry.index === 20077);
const ja = g[0];
const ids = d.byIndex.get(22458).strings;
const hashId = new Map();
for (const [h, ev] of d.events) hashId.set(h, ev.id);
const referenced = new Set();
for (const gg of d.groups) {
  if (gg.length !== 5 || arch.isIdList(gg[0])) continue;
  for (const t of gg) for (const r of t.records) for (let w = 0; w < r.length; w++) { if (t.pointerWords.includes(w)) continue; referenced.add(r[w]); }
}
const unattached = new Set([...new Set(ids.filter(s => arch.isIdentifier(s)))].filter(s => !referenced.has(arch.ktHash(s))));
const mismatch = new Set();
for (let i = 0; i < ja.count; i++) { const id = hashId.get(ja.records[i][2]); if (id && id !== ids[i] && arch.isIdentifier(ids[i])) mismatch.add(ids[i]); }
console.log("unattached TEV ids:", unattached.size, "mismatch list strings:", mismatch.size);
console.log("equal sets:", unattached.size === mismatch.size && [...unattached].every(s => mismatch.has(s)));
console.log("in mismatch not unattached:", [...mismatch].filter(s => !unattached.has(s)));
console.log("in unattached not mismatch:", [...unattached].filter(s => !mismatch.has(s)));
