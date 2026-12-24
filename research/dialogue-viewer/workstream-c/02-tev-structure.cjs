// 02: TEV identifier structure.
"use strict";
const L = require("./lib.cjs");
const d = L.load();
const tevTable = d.byIndex.get(22458);
const ids = tevTable.strings;
const N = ids.length;
const re = /^TEV(\d+)_(\d+)_(\d+)$/;
const tup = ids.map(s => { const m = re.exec(s); return m ? [+m[1], +m[2], +m[3]] : null; });
const valid = tup.map(t => t !== null);

// field inventories
const majors = new Map(), minors = new Map();
for (const t of tup) {
  if (!t) continue;
  majors.set(t[0], (majors.get(t[0]) || 0) + 1);
  const k = t[0] + "_" + t[1];
  minors.set(k, (minors.get(k) || 0) + 1);
}
console.log("TEV rows:", N, "valid:", valid.filter(Boolean).length);
console.log("distinct majors:", majors.size, "->", JSON.stringify([...majors.entries()].sort((a,b)=>a[0]-b[0])));
console.log("distinct minors:", minors.size);

// runs in list order (same major_minor)
const runs = [];
let start = 0;
for (let i = 1; i <= N; i++) {
  const same = i < N && tup[i] && tup[i-1] && tup[i][0] === tup[i-1][0] && tup[i][1] === tup[i-1][1];
  if (!same) { runs.push({ start, end: i - 1, len: i - start, key: tup[start] ? tup[start][0] + "_" + tup[start][1] : null }); start = i; }
}
console.log("minor runs in list order:", runs.length);
const tevRuns = runs.filter(r => r.key);
// zzz at run start/end, contiguity
let runStats = { startsAt0: 0, startsAt1: 0, otherStart: 0, contiguous: 0, nonContiguous: 0, maxLen: 0, examples: [] };
for (const r of tevRuns) {
  const zs = [];
  for (let i = r.start; i <= r.end; i++) if (tup[i]) zs.push(tup[i][2]);
  const sorted = [...zs].sort((a,b)=>a-b);
  if (zs[0] === 0) runStats.startsAt0++; else if (zs[0] === 1) runStats.startsAt1++; else runStats.otherStart++;
  const contiguous = sorted.every((v,k)=>k===0 || v === sorted[k-1] + 1);
  if (contiguous) runStats.contiguous++; else { runStats.nonContiguous++; if (runStats.examples.length < 8) runStats.examples.push({ run: r.key, start: r.start, zs }); }
  runStats.maxLen = Math.max(runStats.maxLen, r.len);
}
console.log("minor run stats:", JSON.stringify({...runStats, examples: runStats.examples.map(e=>({run:e.run,start:e.start,zs:e.zs.slice(0,12)}))}));
console.log("run length distribution:", JSON.stringify([...new Set(tevRuns.map(r=>r.len))].sort((a,b)=>a-b).slice(0,40)));

// per TEV ID frequency in the list
const freq = new Map();
for (const s of ids) if (re.test(s)) freq.set(s, (freq.get(s) || 0) + 1);
const dupIds = [...freq.entries()].filter(([s, c]) => c > 1);
console.log("distinct TEV ids:", freq.size, "ids appearing more than once:", dupIds.length, "max frequency:", Math.max(...freq.values()));
console.log("duplicated TEV ids (first 20):", JSON.stringify(dupIds.slice(0, 20)));

// list order vs numeric order
let descents = 0;
for (let i = 1; i < N; i++) { const a = tup[i-1], b = tup[i]; if (a && b && ((a[0]-b[0]) || (a[1]-b[1]) || (a[2]-b[2])) > 0) descents++; }
console.log("descents between consecutive TEV rows:", descents);
// inversions: count pairs out of order among valid rows (O(n log n) via merge count)
const seq = [];
for (let i = 0; i < N; i++) if (tup[i]) seq.push(((tup[i][0] * 100000) + tup[i][1]) * 1000000 + tup[i][2]);
function invCount(arr) {
  let count = 0;
  const a = arr.slice();
  function sort(lo, hi) {
    if (hi - lo < 2) return a.slice(lo, hi);
    const mid = (lo + hi) >> 1;
    const left = sort(lo, mid), right = sort(mid, hi), out = [];
    let i = 0, j = 0;
    while (i < left.length && j < right.length) {
      if (left[i] <= right[j]) out.push(left[i++]);
      else { count += left.length - i; out.push(right[j++]); }
    }
    while (i < left.length) out.push(left[i++]);
    while (j < right.length) out.push(right[j++]);
    return out;
  }
  sort(0, a.length);
  return count;
}
const pairs = seq.length * (seq.length - 1) / 2;
const inv = invCount(seq);
console.log("inversions:", inv, "of", pairs, "pairs =", (inv / pairs * 100).toFixed(2) + "% out of numeric order");
