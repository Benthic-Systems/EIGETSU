// 04: ordering - archive (list) order vs TEV numeric order vs w0.hi.
"use strict";
const L = require("./lib.cjs");
const d = L.load();
const tev = d.byIndex.get(22458).strings;
const N = tev.length;
const re = /^TEV(\d+)_(\d+)_(\d+)$/;
const tup = tev.map(s => { const m = re.exec(s); return m ? [+m[1], +m[2], +m[3]] : null; });
const g = d.groups.find(g => g[0].entry.index === 20077);
const w0 = g[0].records.map(r => r[0]);
const w0hi = w0.map(v => v >>> 16);
const valid = tup.map(t => t !== null);

// row ranges per TEV major in list order
const ranges = new Map();
for (let i = 0; i < N; i++) {
  if (!tup[i]) continue;
  const k = tup[i][0];
  const r = ranges.get(k);
  if (!r) ranges.set(k, { min: i, max: i, n: 1 });
  else { r.min = Math.min(r.min, i); r.max = Math.max(r.max, i); r.n++; }
}
const majorsByFirst = [...ranges.entries()].sort((a,b)=>a[1].min-b[1].min);
console.log("TEV major row ranges (list order), sorted by first row:");
for (const [k, r] of majorsByFirst) console.log("  TEV" + String(k).padStart(3, "0") + " rows " + r.min + ".." + r.max + " n=" + r.n);
// overlaps between major ranges
let overlapPairs = [];
const keys = [...ranges.keys()];
for (let i = 0; i < keys.length; i++) for (let j = i+1; j < keys.length; j++) {
  const a = ranges.get(keys[i]), b = ranges.get(keys[j]);
  if (a.min <= b.max && b.min <= a.max) overlapPairs.push([keys[i], keys[j]]);
}
console.log("major ranges that overlap in list order:", overlapPairs.length, JSON.stringify(overlapPairs.slice(0, 30)));

// TEV major vs w0.hi contingency
const map = new Map();
for (let i = 0; i < N; i++) {
  if (!tup[i]) continue;
  const k = tup[i][0];
  if (!map.has(k)) map.set(k, new Map());
  const m = map.get(k);
  m.set(w0hi[i], (m.get(w0hi[i]) || 0) + 1);
}
console.log("\nTEV major -> w0.hi distribution (top values):");
for (const [k, m] of [...map.entries()].sort((a,b)=>a[0]-b[0])) {
  const top = [...m.entries()].sort((a,b)=>b[1]-a[1]).slice(0, 5).map(([v, c]) => v + ":" + c).join(" ");
  console.log("  TEV" + String(k).padStart(3, "0") + " -> " + top);
}
// w0.hi -> TEV major set
const rev = new Map();
for (const [k, m] of map) for (const [v, c] of m) { if (!rev.has(v)) rev.set(v, new Map()); rev.get(v).set(k, (rev.get(v).get(k)||0)+c); }
console.log("\nw0.hi -> TEV major distribution:");
for (const [v, m] of [...rev.entries()].sort((a,b)=>a[0]-b[0])) {
  const top = [...m.entries()].sort((a,b)=>b[1]-a[1]).map(([k, c]) => k + ":" + c).join(" ");
  console.log("  hi=" + v + " (" + [...m.values()].reduce((s,c)=>s+c,0) + " rows) -> " + top);
}
// agreement of changes
let hiChanges = 0, majorChanges = 0, agree = 0;
for (let i = 1; i < N; i++) {
  const hc = w0hi[i] !== w0hi[i-1];
  const mc = tup[i] && tup[i-1] && tup[i][0] !== tup[i-1][0];
  if (hc) hiChanges++;
  if (mc) majorChanges++;
  if (hc && mc) agree++;
}
console.log("\nw0.hi changes:", hiChanges, "TEV major changes:", majorChanges, "coincide:", agree, "expected:", (hiChanges*majorChanges/N).toFixed(1));
// w0.hi monotonicity
let inc = 0, dec = 0, same = 0;
for (let i = 1; i < N; i++) { if (w0hi[i] > w0hi[i-1]) inc++; else if (w0hi[i] < w0hi[i-1]) dec++; else same++; }
console.log("w0.hi steps: increases", inc, "decreases", dec, "same", same);
// TEV numeric rank vs row index: Spearman on valid rows
const ranks = [];
for (let i = 0; i < N; i++) if (valid[i]) ranks.push([i, ((tup[i][0]*100000)+tup[i][1])*1000000+tup[i][2]]);
const sortedR = ranks.slice().sort((a,b)=>a[1]-b[1]);
const rOf = new Map(sortedR.map(([i], k) => [i, k]));
function spearman(pairs) {
  const n = pairs.length;
  const xs = pairs.map(([i, v]) => i);
  const ys = pairs.map(([i, v]) => rOf.get(i));
  const rank = arr => { const s = arr.slice().sort((a,b)=>a-b); const m = new Map(); s.forEach((v, k) => { if (!m.has(v)) m.set(v, k); }); return arr.map(v => m.get(v)); };
  const xr = rank(xs), yr = rank(ys);
  const mean = a => a.reduce((s,v)=>s+v,0)/a.length;
  const mx = mean(xr), my = mean(yr);
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) { num += (xr[i]-mx)*(yr[i]-my); dx += (xr[i]-mx)**2; dy += (yr[i]-my)**2; }
  return num / Math.sqrt(dx*dy);
}
console.log("Spearman(row index, TEV numeric rank):", spearman(ranks).toFixed(4));
// where does archive order disagree with numeric order most? top 15 inversion hot spots by descent size
const jumps = [];
for (let i = 1; i < N; i++) { const a = tup[i-1], b = tup[i]; if (a && b) { const dd = ((a[0]-b[0])*100000 + (a[1]-b[1]))*1000000 + (a[2]-b[2]); if (dd > 0) jumps.push([i, dd, tev[i-1], tev[i]]); } }
jumps.sort((a,b)=>b[1]-a[1]);
console.log("largest descents:", JSON.stringify(jumps.slice(0, 10)));
console.log("descents by major pair:", JSON.stringify([...new Set(jumps.map(j=>j[2].slice(0,6)+"->"+j[3].slice(0,6)))].slice(0, 20)));
