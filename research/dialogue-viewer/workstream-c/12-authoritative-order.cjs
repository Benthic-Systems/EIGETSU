// 12: ordering statistics using hash-attached (authoritative) TEV ids.
"use strict";
const { load, arch } = require("./lib.cjs");
const d = load();
const g = d.groups.find(x => x[0].entry.index === 20077);
const ja = g[0];
const N = ja.count;
const hashId = new Map();
for (const [h, ev] of d.events) hashId.set(h, ev.id);
const re = /^TEV(\d+)_(\d+)_(\d+)$/;
const tup = [];
for (let i = 0; i < N; i++) { const id = hashId.get(ja.records[i][2]); const m = id ? re.exec(id) : null; tup.push(m ? [+m[1], +m[2], +m[3]] : null); }
const w4lo = ja.records.map(r => r[4] & 0xffff);
const valid = tup.filter(Boolean).length;
console.log("hash-named TEV rows:", valid);
// descents
let desc = new Set(), dec = new Set();
for (let i = 1; i < N; i++) { const a = tup[i-1], b = tup[i]; if (a && b && ((a[0]-b[0]) || (a[1]-b[1]) || (a[2]-b[2])) > 0) desc.add(i); if (w4lo[i] < w4lo[i-1]) dec.add(i); }
let inter = 0; for (const i of desc) if (dec.has(i)) inter++;
let best = { shift: 0, n: -1 };
for (let s = 1; s < N; s++) { let n = 0; for (const i of desc) if (dec.has((i + s) % N)) n++; if (n > best.n) best = { shift: s, n }; }
console.log("descents:", desc.size, "w4lo decreases:", dec.size, "intersection:", inter, "expected:", (desc.size*dec.size/N).toFixed(1), "bestShift:", JSON.stringify(best));
// Spearman
const pairs = [];
for (let i = 0; i < N; i++) if (tup[i]) pairs.push([i, ((tup[i][0]*100000)+tup[i][1])*1000000+tup[i][2]]);
const sorted = pairs.slice().sort((a,b)=>a[1]-b[1]);
const rankOf = new Map(sorted.map(([i], k) => [i, k]));
const x = pairs.map(p=>p[0]), y = pairs.map(p=>rankOf.get(p[0]));
const rank = arr => { const s = arr.slice().sort((a,b)=>a-b); const m = new Map(); let r = 0; for (let k = 0; k < s.length; k++) { if (k && s[k] !== s[k-1]) r = k; m.set(s[k], r); } return arr.map(v => m.get(v)); };
const xr = rank(x), yr = rank(y);
const mean = a => a.reduce((s,v)=>s+v,0)/a.length;
const mx = mean(xr), my = mean(yr);
let num = 0, dx = 0, dy = 0;
for (let i = 0; i < xr.length; i++) { num += (xr[i]-mx)*(yr[i]-my); dx += (xr[i]-mx)**2; dy += (yr[i]-my)**2; }
console.log("Spearman:", (num / Math.sqrt(dx*dy)).toFixed(4));
// inversions
const seq = [];
for (let i = 0; i < N; i++) if (tup[i]) seq.push(((tup[i][0]*100000)+tup[i][1])*1000000+tup[i][2]);
let inv = 0;
(function merge(a) { if (a.length < 2) return a; const m = a.length >> 1, l = merge(a.slice(0, m)), r = merge(a.slice(m)); const o = []; let i = 0, j = 0; while (i < l.length && j < r.length) { if (l[i] <= r[j]) o.push(l[i++]); else { inv += l.length - i; o.push(r[j++]); } } while (i < l.length) o.push(l[i++]); while (j < r.length) o.push(r[j++]); return o; })(seq);
const total = seq.length * (seq.length - 1) / 2;
console.log("inversions:", inv, "of", total, "=", (inv/total*100).toFixed(2) + "%");
// w0.hi vs major (hash ids)
const w0hi = ja.records.map(r => r[0] >>> 16);
let hiC = 0, majC = 0, both = 0;
for (let i = 1; i < N; i++) { const hc = w0hi[i] !== w0hi[i-1]; const mc = tup[i] && tup[i-1] && tup[i][0] !== tup[i-1][0]; if (hc) hiC++; if (mc) majC++; if (hc && mc) both++; }
console.log("w0.hi changes:", hiC, "major changes:", majC, "coincide:", both, "expected:", (hiC*majC/N).toFixed(1));
// sequence of majors in archive order (first appearance)
const firstAppearance = [];
const seen = new Set();
for (let i = 0; i < N; i++) if (tup[i] && !seen.has(tup[i][0])) { seen.add(tup[i][0]); firstAppearance.push([tup[i][0], i]); }
console.log("major first appearance:", JSON.stringify(firstAppearance));
