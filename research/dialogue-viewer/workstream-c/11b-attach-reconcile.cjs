// 11b: reconcile hash attachment counts.
"use strict";
const { load, arch } = require("./lib.cjs");
const d = load();
const g = d.groups.find(x => x[0].entry.index === 20077);
const ja = g[0];
const ids = d.byIndex.get(22458).strings;
const hashId = new Map();
for (const [h, ev] of d.events) hashId.set(h, ev.id);
let nonZero = 0, attached = 0, notAttached = [], attachedHashButDiffString = [];
for (let i = 0; i < ja.count; i++) {
  if (ids[i] !== "0") nonZero++;
  const id = hashId.get(ja.records[i][2]);
  if (id) attached++;
  if (ids[i] !== "0" && !id) notAttached.push([i, ids[i], ja.records[i][2].toString(16)]);
  if (id && id !== ids[i]) attachedHashButDiffString.push([i, ids[i], id]);
}
console.log("non-zero list strings:", nonZero, "rows attached by hash:", attached, "non-zero but unattached:", notAttached.length, JSON.stringify(notAttached));
console.log("rows where hash names a different id than the list:", attachedHashButDiffString.length, JSON.stringify(attachedHashButDiffString.slice(0, 20)));
// family breakdown of attached ids
const fam = new Map();
for (let i = 0; i < ja.count; i++) { const id = hashId.get(ja.records[i][2]); if (!id) continue; const f = id.match(/^[A-Za-z]+/)[0]; fam.set(f, (fam.get(f)||0)+1); }
console.log("attached rows by family:", JSON.stringify([...fam.entries()].sort((a,b)=>b[1]-a[1])));
