// 06b: hash collisions and stray references (fixed group exclusion).
"use strict";
const L = require("./lib.cjs");
const d = L.load();
// collisions: distinct strings with equal hash
const byHash = new Map();
for (const t of d.tables) {
  if (!L.arch.isIdList(t)) continue;
  for (const s of t.strings) {
    if (!L.arch.isIdentifier(s)) continue;
    if (!byHash.has(L.arch.ktHash(s))) byHash.set(L.arch.ktHash(s), new Set());
    byHash.get(L.arch.ktHash(s)).add(s);
  }
}
const collisions = [...byHash.entries()].filter(([h, s]) => s.size > 1);
console.log("hash values with more than one distinct string:", collisions.length);
for (const [h, s] of collisions) console.log("  0x" + (h >>> 0).toString(16), JSON.stringify([...s]));
// duplicate strings within id lists
const allStrings = [];
for (const t of d.tables) if (L.arch.isIdList(t)) allStrings.push(...t.strings);
const uniq = new Set(allStrings);
console.log("id-list strings:", allStrings.length, "distinct strings:", uniq.size, "distinct hashes:", new Set(allStrings.map(s=>L.arch.ktHash(s))).size);

// stray hits: exclude the full id-list group of the id and the full partner group
const groups = d.groups;
const groupOf = new Map();
for (const g of groups) for (const t of g) groupOf.set(t.entry.index, g[0].entry.index);
const partner = new Map([[22458,20077],[22424,19436],[22467,21236],[22472,21470],[22477,21505],[22482,21510],[22487,21515],[22492,21520],[22497,21525],[22502,21530],[22507,21535],[22513,22241]]);
const hashSet = new Set(d.events.keys());
const hits = new Map();
for (const t of d.tables) {
  for (let i = 0; i < t.records.length; i++) {
    const r = t.records[i];
    for (let w = 0; w < r.length; w++) {
      if (t.pointerWords.includes(w)) continue;
      const v = r[w];
      if (!hashSet.has(v)) continue;
      if (!hits.has(v)) hits.set(v, []);
      hits.get(v).push([t.entry.index, i, w]);
    }
  }
}
let stray = 0; const ex = [];
for (const [h, list] of hits) {
  const id = d.events.get(h).id;
  // own id list group: find the id-list group that holds this id
  const own = d.events.get(h).refs.map(([e]) => groupOf.get(e));
  const ownGroups = new Set(own);
  const partnerGroup = partner.get([...ownGroups][0]);
  const outside = list.filter(([e]) => !ownGroups.has(groupOf.get(e)) && groupOf.get(e) !== partnerGroup);
  if (outside.length) { stray++; if (ex.length < 25) ex.push([id, outside.slice(0, 5)]); }
}
console.log("hashes with hits outside their id-list group and partner group:", stray);
console.log(JSON.stringify(ex));
