// 09b: is w4 (or w4.lo) a function of the attached ID? all companion pairs.
"use strict";
const fs = require("fs");
const { load, arch } = require("./lib.cjs");
const d = load();
// rebuild id -> hash set
const hashToId = new Map();
for (const [h, ev] of d.events) hashToId.set(h, ev.id);
const pairs = [[20077,22458],[19436,22424],[21236,22467],[21470,22472],[21505,22477],[21510,22482],[21515,22487],[21520,22492],[21525,22497],[21530,22502],[21535,22507],[22241,22513]];
for (const [gi, li] of pairs) {
  const g = d.groups.find(x => x[0].entry.index === gi);
  const lst = d.byIndex.get(li);
  const idset = new Set(lst.strings);
  const t = g[0];
  // find the word holding the hash: first word whose values are in the id hash set
  const idHashes = new Set([...idset].filter(s => s && s !== "0").map(s => arch.ktHash(s)));
  let hw = -1;
  for (let w = 0; w < t.wordCount && hw < 0; w++) {
    if (t.pointerWords.includes(w)) continue;
    if (t.records.some(r => idHashes.has(r[w]))) hw = w;
  }
  if (hw < 0) { console.log("group", gi, "no hash word"); continue; }
  const per = new Map();
  for (let i = 0; i < t.count; i++) {
    const id = hashToId.get(t.records[i][hw]);
    if (!id) continue;
    if (!per.has(id)) per.set(id, { w4: new Set(), w4lo: new Set(), w4hi: new Set(), rows: 0 });
    const o = per.get(id);
    o.rows++;
    if (t.recordSize >= 20 && t.wordCount > 4) { o.w4.add(t.records[i][4]); o.w4lo.add(t.records[i][4] & 0xffff); o.w4hi.add(t.records[i][4] >>> 16); }
  }
  let multiW4lo = 0, multiW4 = 0, multiW4hi = 0;
  for (const [id, o] of per) { if (o.w4lo.size > 1) multiW4lo++; if (o.w4.size > 1) multiW4++; if (o.w4hi.size > 1) multiW4hi++; }
  console.log("group", gi, "idlist", li, "hashWord", hw, "ids", per.size, "| ids with >1 w4.lo:", multiW4lo, ">1 w4:", multiW4, ">1 w4.hi:", multiW4hi);
}
