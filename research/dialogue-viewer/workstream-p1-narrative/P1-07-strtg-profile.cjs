// P1-07: profile the STRTG family - id shape, dialogue rows, text samples, language coverage.
"use strict";
const fs = require("fs");
const path = require("path");
const { load } = require("../workstream-c/lib.cjs");
const OUT = path.join(__dirname, "P1-07-strtg-profile.json");
const d = load();

const strtg = [];
for (const [h, ev] of d.events) if (ev.id.startsWith("STRTG")) strtg.push({ hash: h >>> 0, id: ev.id, row: ev.refs[0][1] });
strtg.sort((a, b) => a.row - b.row);
const nums = strtg.map(s => parseInt(s.id.slice(5), 10)).sort((a, b) => a - b);
const shapes = new Map();
for (const s of strtg) { const m = s.id.replace(/\d/g, "#"); shapes.set(m, (shapes.get(m) || 0) + 1); }
const gaps = [];
for (let i = 1; i < nums.length; i++) if (nums[i] !== nums[i - 1] + 1) gaps.push([nums[i - 1], nums[i]]);

// group members: identify language by first non-empty strings
const members = [22241, 22242, 22243, 22244, 22245];
const langSamples = members.map(m => ({ entry: m, firstStrings: d.byIndex.get(m).strings.slice(0, 3).map(x => x.slice(0, 40)) }));
const ja = d.byIndex.get(22241).strings;
const perLang = members.map(m => {
  const t = d.byIndex.get(m).strings;
  let nonEmpty = 0, chars = 0;
  for (const s of t) { const x = (s || "").replace(/\0/g, ""); if (x) { nonEmpty++; chars += Array.from(x).length; } }
  return { entry: m, rows: t.length, nonEmpty, chars };
});
// samples with text (ja + en side by side)
const samples = [];
for (const s of strtg) {
  if (samples.length >= 12) break;
  const t = (ja[s.row] || "").replace(/\0/g, "");
  if (t) samples.push({ id: s.id, row: s.row, ja: t, en: (d.byIndex.get(22242).strings[s.row] || "").replace(/\0/g, "") });
}
// rows with empty text among the 823
const emptyIds = strtg.filter(s => !(ja[s.row] || "").replace(/\0/g, "")).map(s => s.id);
// what do the 92 zero rows hold?
const zeroRows = [];
for (let r = 0; r < ja.length; r++) if (!strtg.some(s => s.row === r)) zeroRows.push({ row: r, ja: (ja[r] || "").slice(0, 30) });
const zeroNonEmpty = zeroRows.filter(z => z.ja).length;

const out = {
  count: strtg.length,
  min: nums[0], max: nums[nums.length - 1],
  range: nums[nums.length - 1] - nums[0] + 1,
  gaps, duplicateNumeric: nums.length - new Set(nums).size,
  shapes: [...shapes.entries()],
  langSamples, perLang,
  samples,
  emptyTextIds: emptyIds,
  zeroRows: zeroRows.length, zeroRowsWithText: zeroNonEmpty,
};
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log(JSON.stringify({ count: out.count, min: out.min, max: out.max, range: out.range, gaps: out.gaps, shapes: out.shapes, perLang: out.perLang, emptyTextIds: out.emptyTextIds, zeroRows: out.zeroRows, zeroRowsWithText: out.zeroRowsWithText }, null, 1));
console.log("\nsamples:");
for (const s of samples) console.log(s.id + " [" + s.row + "]\n  ja: " + s.ja.slice(0, 90) + "\n  en: " + s.en.slice(0, 90));
