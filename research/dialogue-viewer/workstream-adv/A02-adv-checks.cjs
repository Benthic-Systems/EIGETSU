// A02: independent checks on the ADV group: w2.hi vs major, text reuse, anomalies.
"use strict";
const { load, arch } = require("./lib.cjs");
const d = load();
const grp = d.groups.find(g => g[0].entry.index === 19436);
const ja = grp[0];
const parse = s => { const m = /^ADV(\d+)_(\d+)$/.exec(s); return m ? [+m[1], +m[2]] : null; };
const hashToId = new Map();
for (const [h, ev] of d.events) hashToId.set(h, ev.id);
let ok = 0, bad = [];
for (let i = 0; i < ja.count; i++) {
  const id = hashToId.get(ja.records[i][1]);
  const p = parse(id);
  const hi = ja.records[i][2] >>> 16;
  if (p && p[0] === hi) ok++; else bad.push([i, id, hi]);
}
console.log("w2.hi == ADV major:", ok, "of", ja.count, "bad:", JSON.stringify(bad.slice(0, 10)));
// rows 160-195
console.log("-- rows 160-195");
for (let i = 160; i < ja.count; i++) {
  const id = hashToId.get(ja.records[i][1]);
  console.log(String(i).padStart(3), id, "w2=" + ja.records[i][2], "w3=" + ja.records[i][3], "w4=" + ja.records[i][4], "jaLen=" + ja.strings[i].length, "enLen=" + grp[1].strings[i].length);
}
// exact text reuse with other groups
const textIndex = new Map();
for (const g of d.groups) {
  if (g.length !== 5 || arch.isIdList(g[0]) || g[0].entry.index === 19436) continue;
  for (let i = 0; i < g[0].count; i++) { const t = g[0].strings[i]; if (!t) continue; if (!textIndex.has(t)) textIndex.set(t, []); textIndex.get(t).push([g[0].entry.index, i]); }
}
let reuse = [];
for (let i = 0; i < ja.count; i++) {
  const t = ja.strings[i];
  if (t && textIndex.has(t)) reuse.push([i, hashToId.get(ja.records[i][1]), textIndex.get(t).slice(0, 3)]);
}
console.log("ADV lines whose ja text also occurs in another group:", reuse.length, JSON.stringify(reuse.slice(0, 15)));
// same English-only reuse
const enIndex = new Map();
for (const g of d.groups) {
  if (g.length !== 5 || arch.isIdList(g[0]) || g[0].entry.index === 19436) continue;
  for (let i = 0; i < g[0].count; i++) { const t = g[1].strings[i]; if (!t || t.length < 8) continue; if (!enIndex.has(t)) enIndex.set(t, []); enIndex.get(t).push([g[0].entry.index, i]); }
}
let reuseEn = [];
for (let i = 0; i < ja.count; i++) { const t = grp[1].strings[i]; if (t && enIndex.has(t)) reuseEn.push([i, hashToId.get(ja.records[i][1]), enIndex.get(t).slice(0, 3)]); }
console.log("ADV lines whose en text also occurs in another group:", reuseEn.length, JSON.stringify(reuseEn.slice(0, 10)));
// w4 anomalies
const w4 = ja.records.map(r => r[4]);
console.log("w4 values != row+1:", w4.filter((v, i) => v !== i + 1).length, "sample:", JSON.stringify(w4.map((v,i)=>[i,v]).filter(([i,v])=>v!==i+1).slice(0, 30)));
