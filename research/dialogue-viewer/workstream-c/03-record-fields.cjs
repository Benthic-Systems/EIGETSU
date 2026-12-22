// 03: what are w0 and w3 in the 24-byte dialogue records? Cumulative-offset test.
"use strict";
const L = require("./lib.cjs");
const d = L.load();
const g = d.groups.find(g => g[0].entry.index === 20077);
const ja = g[0], en = g[1], ko = g[2], zh1 = g[3], zh2 = g[4];
const N = ja.count;
const w0 = ja.records.map(r => r[0]);
const w3 = ja.records.map(r => r[3]);
const w5 = ja.records.map(r => r[5]);
const enc = new TextEncoder();
const lens = langs => langs.map(t => t.strings.map(s => enc.encode(s).length));

// For each language, test delta(w0) == len(prev string) + 1 on positive deltas
const L5 = [ja, en, ko, zh1, zh2];
const names = ["ja", "en", "ko", "zh-Hans", "zh-Hant"];
for (let k = 0; k < 5; k++) {
  const ls = L5[k].strings.map(s => enc.encode(s).length);
  let pos = 0, match = 0;
  for (let i = 1; i < N; i++) {
    const delta = w0[i] - w0[i-1];
    if (delta > 0 && delta < 100000) { pos++; if (delta === ls[i-1] + 1) match++; }
  }
  console.log("w0 delta == utf8len(" + names[k] + " prev)+1:", match, "of", pos, "positive deltas =", (match/pos*100).toFixed(1) + "%");
}
// baseline: random string pairing (use ja lengths against en deltas)
{
  const ls = ja.strings.map(s => enc.encode(s).length);
  let pos = 0, match = 0;
  for (let i = 1; i < N; i++) { const delta = w0[i] - w0[i-1]; if (delta > 0 && delta < 100000) { pos++; if (delta === ls[i] + 1) match++; } }
  console.log("baseline (ja length at wrong row):", match, "of", pos);
}
// w0 hi changes vs w0 lo resets
let hiChanges = 0, loResets = 0, both = 0;
for (let i = 1; i < N; i++) {
  const hc = (w0[i] >>> 16) !== (w0[i-1] >>> 16);
  const lr = (w0[i] & 0xffff) < (w0[i-1] & 0xffff);
  if (hc) hiChanges++;
  if (lr) loResets++;
  if (hc && lr) both++;
}
console.log("w0 hi changes:", hiChanges, "lo decreases:", loResets, "both at same row:", both);
// w0 == 0 rows
console.log("rows with w0 == 0:", w0.filter(v => v === 0).length);
// w0 hi run lengths
const runs = [];
let start = 0;
for (let i = 1; i <= N; i++) if (i === N || (w0[i] >>> 16) !== (w0[start] >>> 16) ) { runs.push([w0[start] >>> 16, start, i - 1, i - start]); start = i; }
console.log("w0 hi runs:", runs.length, "first 15:", JSON.stringify(runs.slice(0, 15)));

// w3 lo/hi structure
const w3lo = w3.map(v => v & 0xffff), w3hi = w3.map(v => v >>> 16);
console.log("w3 hi distinct:", new Set(w3hi).size, "lo distinct:", new Set(w3lo).size);
console.log("w3 first 30:", w3.slice(0, 30).map(v => (v>>>16) + ":" + (v&0xffff)).join(" "));
let loInc = 0, loSame = 0, loDec = 0;
for (let i = 1; i < N; i++) { const dd = w3lo[i] - w3lo[i-1]; if (dd === 1) loInc++; else if (dd === 0) loSame++; else if (dd < 0) loDec++; }
console.log("w3 lo +1:", loInc, "same:", loSame, "decrease:", loDec, "other:", N-1-loInc-loSame-loDec);
// w5
console.log("w5 distinct:", new Set(w5).size, "first 30:", w5.slice(0, 30).join(","));
console.log("w5 hi distinct:", new Set(w5.map(v => v>>>16)).size, "lo distinct:", new Set(w5.map(v => v&0xffff)).size);
