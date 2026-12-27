// E05: duplicate and alternate versions of conversations.
"use strict";
const fs = require("fs");
const { load, arch } = require("./lib.cjs");
const d = load();
const hashId = new Map();
for (const [h, ev] of d.events) hashId.set(h, ev.id);
function normalize(s) {
  return s.replace(/\^[0-9A-Fa-f]{2}/g, "").replace(/<[^>]{1,24}>/g, "").replace(/\s+/g, " ").trim();
}
const rows = []; // { group, line, ja, en, id }
for (const g of d.groups) {
  if (g.length !== 5 || arch.isIdList(g[0])) continue;
  const ja = g[0], en = g[1];
  let id = null;
  for (let w = 0; w < ja.wordCount && !id; w++) { if (ja.pointerWords.includes(w)) continue; id = hashId.get(ja.records[i0(ja)] ? null : null) || null; }
  for (let i = 0; i < ja.count; i++) {
    let lid = null;
    for (let w = 0; w < ja.wordCount && !lid; w++) { if (ja.pointerWords.includes(w)) continue; lid = hashId.get(ja.records[i][w]) || null; }
    rows.push({ group: ja.entry.index, line: i, ja: ja.strings[i], en: en.strings[i], id: lid });
  }
}
function i0(t) { return 0; }
console.log("dialogue rows:", rows.length);
// exact duplicates of ja text (non-empty)
function dupGroups(keyFn, label, minLen) {
  const map = new Map();
  for (const r of rows) { const k = keyFn(r); if (!k || k.length < (minLen || 1)) continue; if (!map.has(k)) map.set(k, []); map.get(k).push(r); }
  const groups = [...map.values()].filter(g => g.length > 1);
  const rowCount = groups.reduce((s, g) => s + g.length, 0);
  console.log(label, "groups:", groups.length, "rows:", rowCount, "max size:", groups.length ? Math.max(...groups.map(g => g.length)) : 0);
  return groups;
}
const exJa = dupGroups(r => r.ja, "exact duplicate ja", 1);
const exEn = dupGroups(r => r.en, "exact duplicate en", 1);
const nearJa = dupGroups(r => normalize(r.ja), "near-duplicate ja (tags removed)", 2);
// groups where same normalized text but different raw text
const nearDiff = nearJa.filter(g => new Set(g.map(r => r.ja)).size > 1);
console.log("near-dup groups whose raw text differs:", nearDiff.length, "sample:", JSON.stringify(nearDiff.slice(0, 3).map(g => g.slice(0, 2).map(r => [r.group, r.line, r.ja.slice(0, 18)]))));
// cross-group duplicates: same ja text in different groups
const cross = exJa.filter(g => new Set(g.map(r => r.group)).size > 1);
console.log("exact ja dup groups spanning different groups:", cross.length, "sample:", JSON.stringify(cross.slice(0, 3).map(g => g.map(r => [r.group, r.line]))));
// same ID attached to different text
const byId = new Map();
for (const r of rows) { if (!r.id) continue; if (!byId.has(r.id)) byId.set(r.id, []); byId.get(r.id).push(r); }
const sameIdDiffText = [...byId.entries()].filter(([id, rs]) => new Set(rs.map(r => r.ja)).size > 1 || new Set(rs.map(r => r.en)).size > 1);
console.log("IDs attached to rows with differing text:", sameIdDiffText.length, "sample:", JSON.stringify(sameIdDiffText.slice(0, 5).map(([id, rs]) => [id, rs.map(r => [r.line, r.ja.length, r.en.length])])));
// identical text with different IDs
const sameTextDiffId = exJa.filter(g => new Set(g.map(r => r.id)).size > 1 && g.some(r => r.id));
console.log("exact ja dup groups with different IDs:", sameTextDiffId.length, "sample:", JSON.stringify(sameTextDiffId.slice(0, 3).map(g => g.map(r => [r.group, r.line, r.id]))));
fs.writeFileSync("E05-duplicates.json", JSON.stringify({
  exactJa: exJa.length, exactEn: exEn.length, nearJa: nearJa.length,
  crossGroup: cross.length, sameIdDiffText: sameIdDiffText.length, sameTextDiffId: sameTextDiffId.length,
  nearDiffExamples: nearDiff.slice(0, 20).map(g => g.slice(0, 3).map(r => ({ group: r.group, line: r.line, ja: r.ja.slice(0, 60) }))),
  sameIdDiffTextExamples: sameIdDiffText.slice(0, 20).map(([id, rs]) => ({ id, rows: rs.slice(0, 5).map(r => ({ line: r.line, jaLen: r.ja.length, enLen: r.en.length })) }))
}, null, 1));
console.log("wrote E05-duplicates.json");
