// 14: small verifications for the report.
"use strict";
const fs = require("fs");
const { load, arch } = require("./lib.cjs");
const d = load();
// 1) five copies of each ID list identical?
for (const g of d.groups) {
  if (g.length !== 5 || !arch.isIdList(g[0])) continue;
  const same = g.every(t => JSON.stringify(t.strings) === JSON.stringify(g[0].strings));
  console.log("id-list group at", g[0].entry.index, "five copies identical strings:", same);
}
// 2) breakdown of hash-named TEV ids with >1 w4.lo
const grp = d.groups.find(x => x[0].entry.index === 20077);
const t = grp[0];
const hashId = new Map();
for (const [h, ev] of d.events) hashId.set(h, ev.id);
const per = new Map();
for (let i = 0; i < t.count; i++) {
  const id = hashId.get(t.records[i][2]);
  if (!id || !id.startsWith("TEV")) continue;
  if (!per.has(id)) per.set(id, new Set());
  per.get(id).add(t.records[i][4] & 0xffff);
}
const multi = [...per.entries()].filter(([id, s]) => s.size > 1);
const hist = new Map();
for (const [id, s] of multi) hist.set(s.size, (hist.get(s.size) || 0) + 1);
console.log("TEV ids with >1 w4.lo:", multi.length, "histogram of value counts:", JSON.stringify([...hist.entries()].sort((a,b)=>a[0]-b[0])));
console.log("examples:", JSON.stringify(multi.slice(0, 5).map(([id, s]) => [id, [...s]])));
