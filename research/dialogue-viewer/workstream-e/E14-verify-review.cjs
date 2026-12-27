// E14: verify the reviewer's corrections before applying them.
"use strict";
const { load } = require("./lib.cjs");
const d = load();
// correction 6/7: mismatch rows and where the hash-named id sits in the list
const g = d.groups.find(x => x[0].entry.index === 20077);
const ja = g[0];
const ids = d.byIndex.get(22458).strings;
const hashId = new Map();
for (const [h, ev] of d.events) hashId.set(h, ev.id);
const pos = new Map();
for (let i = 0; i < ids.length; i++) { if (!pos.has(ids[i])) pos.set(ids[i], []); pos.get(ids[i]).push(i); }
let mismatch = 0, namedFound = 0, namedMissing = [];
const offsets = new Map();
for (let i = 0; i < ja.count; i++) {
  const id = hashId.get(ja.records[i][2]);
  if (!id || id === ids[i]) continue;
  mismatch++;
  const p = pos.get(id);
  if (p && p.length) { namedFound++; for (const q of p) offsets.set(q - i, (offsets.get(q - i) || 0) + 1); }
  else namedMissing.push([i, ids[i], id]);
}
console.log("mismatch rows:", mismatch, "hash-named id present in list:", namedFound, "missing:", namedMissing.length, JSON.stringify(namedMissing));
console.log("offsets of named id relative to row:", JSON.stringify([...offsets.entries()].sort((a,b)=>b[1]-a[1]).slice(0, 10)));
// correction 3/4/5: other-language presence per group
for (const start of [19436, 19706, 20024, 20398, 22419]) {
  const grp = d.groups.find(x => x[0].entry.index === start);
  let ko = 0, zh1 = 0, zh2 = 0, enNoJa = 0, jaNoEn = 0, jaOnly = 0;
  for (let i = 0; i < grp[0].count; i++) {
    if (grp[2].strings[i]) ko++;
    if (grp[3].strings[i]) zh1++;
    if (grp[4].strings[i]) zh2++;
    if (!grp[0].strings[i] && grp[1].strings[i]) enNoJa++;
    if (grp[0].strings[i] && !grp[1].strings[i]) jaNoEn++;
    if (grp[0].strings[i] && !grp[1].strings[i] && !grp[2].strings[i] && !grp[3].strings[i] && !grp[4].strings[i]) jaOnly++;
  }
  console.log("group", start, "ko", ko, "zh-Hans", zh1, "zh-Hant", zh2, "enNoJa", enNoJa, "jaNoEn", jaNoEn, "strictJaOnly", jaOnly);
}
// global strict ja-only
let jaNoEn = 0, strictJaOnly = 0, enNoJa = 0, jaEmptyOther = 0;
for (const grp of d.groups) {
  if (grp.length !== 5) continue;
  for (let i = 0; i < grp[0].count; i++) {
    const m = grp.map(t => t.strings[i] !== "");
    if (m[0] && !m[1]) { jaNoEn++; if (!m[2] && !m[3] && !m[4]) strictJaOnly++; }
    if (!m[0] && m[1]) enNoJa++;
    if (!m[0] && (m[1] || m[2] || m[3] || m[4])) jaEmptyOther++;
  }
}
console.log("ja-without-en:", jaNoEn, "strict ja-only:", strictJaOnly, "en-without-ja:", enNoJa, "ja-empty but other present:", jaEmptyOther);
// correction 1: top-level eventId stats in the catalogue
const lines = require("fs").readFileSync("E09-catalogue.jsonl", "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l));
console.log("entries:", lines.length, "top-level eventId present:", lines.filter(e => "eventId" in e).length, "metadata.eventId present:", lines.filter(e => e.metadata && "eventId" in e.metadata).length, "metadata.eventId non-null:", lines.filter(e => e.metadata && e.metadata.eventId).length);
// correction 2: duplicate ids
const idc = new Map();
for (const e of lines) idc.set(e.id, (idc.get(e.id) || 0) + 1);
console.log("duplicate ids:", [...idc.entries()].filter(([, c]) => c > 1).length);
