// 06: where do identifier hashes appear inside the text container?
"use strict";
const L = require("./lib.cjs");
const d = L.load();
const tableByIndex = d.byIndex;
// reverse index: hash -> list of (entry, line, word)
const hits = new Map();
const hashSet = new Set(d.events.keys());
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
console.log("distinct hashes found in container:", hits.size, "of", hashSet.size);
// per family: how many distinct hashes, how many table groups, list of entries
const fam = new Map();
for (const [h, list] of hits) {
  const id = d.events.get(h).id;
  const f = L.family(id);
  if (!fam.has(f)) fam.set(f, { hashes: 0, entries: new Map(), lines: 0 });
  const o = fam.get(f);
  o.hashes++;
  o.lines += list.length;
  for (const [e] of list) o.entries.set(e, (o.entries.get(e) || 0) + 1);
}
for (const [f, o] of [...fam.entries()].sort((a,b)=>b[1].hashes-a[1].hashes)) {
  const top = [...o.entries.entries()].sort((a,b)=>b[1]-a[1]).slice(0, 12).map(([e,c])=>e+":"+c).join(" ");
  console.log(f, "hashes=" + o.hashes, "word-hits=" + o.lines, "entries=" + o.entries.size, "|", top);
}
// Which hashes appear outside their own id-list and the partner dialogue group?
// partner map by count match from 01
const partner = new Map([[22458,20077],[22424,19436],[22467,21236],[22472,21470],[22477,21505],[22482,21510],[22487,21515],[22492,21520],[22497,21525],[22502,21530],[22507,21535],[22513,22241]]);
const ownLists = new Set([...partner.keys()]);
const partnerGroups = new Set([...partner.values()]);
let stray = 0; const strayEx = [];
for (const [h, list] of hits) {
  const outside = list.filter(([e]) => !ownLists.has(e) && !partnerGroups.has(e));
  if (outside.length) { stray++; if (strayEx.length < 20) strayEx.push([d.events.get(h).id, outside.slice(0,5)]); }
}
console.log("hashes with hits outside their id-list and partner group:", stray);
console.log(JSON.stringify(strayEx));
