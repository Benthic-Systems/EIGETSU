// A07: consolidated measurements for FINDINGS.md.
"use strict";
const fs = require("fs");
const { load, arch } = require("./lib.cjs");
const d = load();
const grp = d.groups.find(g => g[0].entry.index === 19436);
const ja = grp[0];
const hashToId = new Map();
for (const [h, ev] of d.events) hashToId.set(h, ev.id);
const parse = s => { const m = /^ADV(\d+)_(\d+)$/.exec(s); return m ? [+m[1], +m[2]] : null; };
const rows = [];
for (let i = 0; i < ja.count; i++) rows.push({ row: i, id: hashToId.get(ja.records[i][1]), w2: ja.records[i][2], w3: ja.records[i][3], w4: ja.records[i][4], ja: ja.strings[i], en: grp[1].strings[i] });
const perMajor = new Map();
for (const r of rows) { const p = parse(r.id); if (!perMajor.has(p[0])) perMajor.set(p[0], []); perMajor.get(p[0]).push(r); }
const majorStats = [...perMajor.entries()].sort((a,b)=>a[0]-b[0]).map(([k, rs]) => {
  const rowNums = rs.map(r => r.row).sort((a,b)=>a-b);
  let runs = 1;
  for (let i = 1; i < rowNums.length; i++) if (rowNums[i] !== rowNums[i-1] + 1) runs++;
  return { major: k, rows: rs.length, firstRow: rowNums[0], lastRow: rowNums[rowNums.length-1], runs,
    minors: rs.map(r => parse(r.id)[1]).sort((a,b)=>a-b),
    w2lo: [...new Set(rs.map(r => r.w2 & 0xffff))], rowsWithEn: rs.filter(r => r.en).length,
    w2hiEqualsMajor: rs.every(r => (r.w2 >>> 16) === k) };
});
const minorUse = new Map();
for (const m of majorStats) for (const mi of m.minors) minorUse.set(mi, (minorUse.get(mi) || 0) + 1);
const sharedMinors = [...minorUse.entries()].filter(([mi, c]) => c > 1);
// namespace confinement
let advOutside = 0;
for (const t of d.tables) {
  if ([19436,19437,19438,19439,19440].includes(t.entry.index)) continue;
  for (const rec of t.records) for (let w = 0; w < rec.length; w++) { if (t.pointerWords.includes(w)) continue; const id = hashToId.get(rec[w]); if (id && id.startsWith("ADV")) advOutside++; }
}
// TEV hashes in ADV group?
let tevInAdv = 0;
for (const r of rows) for (let w = 0; w < grp[0].wordCount; w++) { if (grp[0].pointerWords.includes(w)) continue; const id = hashToId.get(grp[0].records[r.row][w]); if (id && id.startsWith("TEV")) tevInAdv++; }
const out = {
  advIds: 195, advRows: 195, majors: majorStats.length,
  listOrderEqualsHashOrder: rows.every(r => r.id === d.byIndex.get(22424).strings[r.row]),
  w2hiEqualsMajorAll: majorStats.every(m => m.w2hiEqualsMajor),
  majorsWithSingleRun: majorStats.filter(m => m.runs === 1).length,
  majorsWithMultipleRuns: majorStats.filter(m => m.runs > 1).map(m => ({ major: m.major, runs: m.runs, rows: m.rows })),
  advHashesOutsideAdvGroup: advOutside,
  tevHashesInsideAdvGroup: tevInAdv,
  sharedMinorValues: sharedMinors.length,
  minorReuseExamples: sharedMinors.slice(0, 10),
  majorStats
};
fs.writeFileSync("A07-measurements.json", JSON.stringify(out, null, 1));
console.log(JSON.stringify({ ...out, majorStats: undefined }, null, 1));
console.log("majors:", majorStats.length, "single-run:", out.majorsWithSingleRun, "multi-run:", JSON.stringify(out.majorsWithMultipleRuns));
console.log("shared minor values:", sharedMinors.length, "examples:", JSON.stringify(sharedMinors.slice(0, 10)));
console.log("wrote A07-measurements.json");
