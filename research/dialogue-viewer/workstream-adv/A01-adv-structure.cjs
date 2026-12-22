// A01: ADV identifier structure and distribution.
"use strict";
const fs = require("fs");
const { load, arch } = require("./lib.cjs");
const d = load();
const advList = d.byIndex.get(22424);
const advGrp = d.groups.find(g => g[0].entry.index === 19436);
const ja = advGrp[0], en = advGrp[1];
const ids = advList.strings;
console.log("ADV list count:", advList.count, "dialogue rows:", ja.count, "R:", ja.recordSize, "pointer:", JSON.stringify(ja.pointerWords));
// list order
const rows = [];
for (let i = 0; i < ja.count; i++) {
  const hash = ja.records[i][1];
  const idAtRow = [...d.events.entries()].find(([h, ev]) => h === hash && ev.id.startsWith("ADV"));
  rows.push({ row: i, listId: ids[i], hashId: idAtRow ? idAtRow[1].id : null, hash, w2: ja.records[i][2], w3: ja.records[i][3], w4: ja.records[i][4], ja: ja.strings[i], en: en.strings[i] });
}
console.log("first 25 rows:", JSON.stringify(rows.slice(0, 25).map(r => [r.row, r.listId, r.hashId, r.w4])));
// 1:1 list vs hash
const listIds = ids.filter(s => arch.isIdentifier(s));
const hashIds = rows.map(r => r.hashId).filter(Boolean);
console.log("list ids:", listIds.length, "distinct:", new Set(listIds).size, "| rows with ADV hash:", hashIds.length, "distinct:", new Set(hashIds).size);
console.log("list order equals hash order:", rows.every(r => r.listId === r.hashId));
const mism = rows.filter(r => r.listId !== r.hashId);
console.log("rows where list id != hash id:", mism.length, JSON.stringify(mism.slice(0, 10).map(r => [r.row, r.listId, r.hashId])));
// majors/minors
const parse = s => { const m = /^ADV(\d+)_(\d+)$/.exec(s); return m ? [+m[1], +m[2]] : null; };
const perMajor = new Map();
for (const r of rows) {
  const p = parse(r.hashId || r.listId);
  if (!p) continue;
  if (!perMajor.has(p[0])) perMajor.set(p[0], []);
  perMajor.get(p[0]).push({ row: r.row, minor: p[1], w4: r.w4, ja: r.ja, en: r.en });
}
console.log("ADV majors:", perMajor.size, "->", JSON.stringify([...perMajor.entries()].map(([k, v]) => [k, v.length, Math.min(...v.map(x => x.row)), Math.max(...v.map(x => x.row))])));
console.log("ADV minors global sequence:", JSON.stringify(rows.map(r => { const p = parse(r.hashId || r.listId); return p ? p[1] : null; }).slice(0, 60)));
// contiguous runs of each major
for (const [k, v] of [...perMajor.entries()].sort((a,b)=>a[0]-b[0])) {
  const rowSet = v.map(x => x.row).sort((a,b)=>a-b);
  let runs = 1;
  for (let i = 1; i < rowSet.length; i++) if (rowSet[i] !== rowSet[i-1] + 1) runs++;
  console.log("ADV" + String(k).padStart(3, "0"), "rows", rowSet.length, "runs", runs, "first-last", rowSet[0] + "-" + rowSet[rowSet.length-1], "minors", Math.min(...v.map(x=>x.minor)) + "-" + Math.max(...v.map(x=>x.minor)));
}
// w4 relation
console.log("w4 equals row+1:", rows.filter(r => r.w4 === r.row + 1).length, "of", rows.length);
// do ADV hashes occur in any other table?
for (const t of d.tables) {
  if ([19436,19437,19438,19439,19440].includes(t.entry.index)) continue;
  for (let i = 0; i < t.records.length; i++) for (let w = 0; w < t.records[i].length; w++) {
    if (t.pointerWords.includes(w)) continue;
    if (d.events.has(t.records[i][w]) && d.events.get(t.records[i][w]).id.startsWith("ADV")) console.log("ADV hash outside ADV group:", t.entry.index, i, w, d.events.get(t.records[i][w]).id);
  }
}
fs.writeFileSync("A01-adv-structure.json", JSON.stringify({ listCount: advList.count, rows: rows.map(r => ({ row: r.row, listId: r.listId, hashId: r.hashId, w2: r.w2, w3: r.w3, w4: r.w4, jaLen: r.ja.length, enLen: r.en.length })), majors: [...perMajor.entries()].map(([k, v]) => ({ major: k, rows: v.map(x => x.row) })) }, null, 1));
console.log("wrote A01-adv-structure.json");
