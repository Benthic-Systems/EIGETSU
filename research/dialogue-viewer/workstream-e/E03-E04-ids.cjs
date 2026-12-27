// E03/E04: identifier shapes, serial gaps, sequence gaps, unused groups.
"use strict";
const fs = require("fs");
const { load, arch, family } = require("./lib.cjs");
const d = load();
const out = { families: {}, tev: {}, others: {} };
// collect all distinct identifier strings by family
const byFam = new Map();
for (const t of d.tables) {
  if (!arch.isIdList(t)) continue;
  for (const s of t.strings) {
    if (!s || s === "0" || !arch.isIdentifier(s)) continue;
    const f = family(s);
    if (!byFam.has(f)) byFam.set(f, new Set());
    byFam.get(f).add(s);
  }
}
function serialStats(values, label) {
  // values are numeric tails after the family prefix, may be multi-part
  const nums = values.map(v => v);
  const min = Math.min(...nums), max = Math.max(...nums);
  const set = new Set(nums);
  const missing = [];
  for (let k = min; k <= max && missing.length < 400; k++) if (!set.has(k)) missing.push(k);
  console.log(label, "distinct", set.size, "min", min, "max", max, "span", max - min + 1, "missing", (max - min + 1) - set.size, "first missing", JSON.stringify(missing.slice(0, 20)));
  return { distinct: set.size, min, max, missing: (max - min + 1) - set.size, firstMissing: missing.slice(0, 20) };
}
for (const [f, set] of [...byFam.entries()].sort((a, b) => b[1].size - a[1].size)) {
  const arr = [...set];
  const shapes = new Map();
  for (const s of arr) { const shape = s.replace(/\d+/g, "#"); shapes.set(shape, (shapes.get(shape) || 0) + 1); }
  out.families[f] = { distinct: arr.length, shapes: Object.fromEntries(shapes), sample: arr.slice(0, 3) };
  console.log(f, "distinct", arr.length, "shapes", JSON.stringify(Object.fromEntries(shapes)));
}
// numeric structure per family
function tail(f, re) { return [...byFam.get(f) || []].map(s => { const m = re.exec(s); return m ? m.slice(1).map(Number) : null; }).filter(Boolean); }
console.log("-- serial ranges");
out.serials = {};
out.serials.SCV = serialStats(tail("SCV", /^SCV(\d+)$/).map(x => x[0]), "SCV");
out.serials.STRTG = serialStats(tail("STRTG", /^STRTG(\d+)$/).map(x => x[0]), "STRTG");
// TEV: per-major minor ranges, per-minor zzz ranges
const tevStrings = [...byFam.get("TEV")];
const tevTup = tevStrings.map(s => { const m = /^TEV(\d+)_(\d+)_(\d+)$/.exec(s); return m ? m.slice(1).map(Number) : null; }).filter(Boolean);
const perMajor = new Map();
for (const [a, b, c] of tevTup) {
  if (!perMajor.has(a)) perMajor.set(a, { minors: new Set(), zzz: new Map(), n: 0 });
  const o = perMajor.get(a); o.minors.add(b); o.n++;
  if (!o.zzz.has(b)) o.zzz.set(b, new Set());
  o.zzz.get(b).add(c);
}
const majors = [...perMajor.keys()].sort((a, b) => a - b);
console.log("-- TEV majors:", majors.length, JSON.stringify(majors));
const majorGaps = [];
for (let k = 1; k < majors.length; k++) if (majors[k] !== majors[k-1] + 1) majorGaps.push([majors[k-1], majors[k]]);
console.log("TEV major numeric gaps (adjacent pairs):", JSON.stringify(majorGaps));
let minorGaps = 0, zzzGaps = 0, zzzDup = 0;
const minorGapEx = [], zzzGapEx = [];
for (const [a, o] of perMajor) {
  const ms = [...o.minors].sort((x, y) => x - y);
  for (let k = 1; k < ms.length; k++) if (ms[k] !== ms[k-1] + 1) { minorGaps++; if (minorGapEx.length < 10) minorGapEx.push([a, ms[k-1], ms[k]]); }
  for (const [b, zs] of o.zzz) {
    const z = [...zs].sort((x, y) => x - y);
    const span = z[z.length-1] - z[0] + 1;
    if (span > z.length) { zzzGaps++; if (zzzGapEx.length < 12) zzzGapEx.push([a + "_" + b, z.length, z[0], z[z.length-1]]); }
    // duplicates can only be seen in the raw list, not the distinct set
  }
}
console.log("TEV minor gaps (within a major):", minorGaps, JSON.stringify(minorGapEx));
console.log("TEV zzz gaps (within a minor):", zzzGaps, JSON.stringify(zzzGapEx));
out.tev = { majors, majorGaps, minorGaps, zzzGaps, minorGapEx, zzzGapEx };
// duplicates in the raw lists
console.log("-- duplicates in raw lists");
for (const g of d.groups) {
  if (g.length !== 5 || !arch.isIdList(g[0])) continue;
  const t = g[0];
  const ids = t.strings.filter(s => arch.isIdentifier(s));
  const freq = new Map();
  for (const s of ids) freq.set(s, (freq.get(s) || 0) + 1);
  const dups = [...freq.entries()].filter(([s, c]) => c > 1);
  if (dups.length) console.log("idList", t.entry.index, "rows", ids.length, "distinct", freq.size, "duplicated ids", dups.length, "max freq", Math.max(...dups.map(x => x[1])), "sample", JSON.stringify(dups.slice(0, 5)));
}
fs.writeFileSync("E03-E04-ids.json", JSON.stringify(out, null, 1));
console.log("wrote E03-E04-ids.json");
