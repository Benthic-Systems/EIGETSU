// E01: language coverage of five-member dialogue groups.
"use strict";
const fs = require("fs");
const { load, arch } = require("./lib.cjs");
const d = load();
const LANG = ["ja", "en", "ko", "zh-Hans", "zh-Hant"];
const groups = d.groups.filter(g => g.length === 5 && !arch.isIdList(g[0]));
const maskNames = [];
for (let m = 0; m < 32; m++) maskNames.push(LANG.filter((_, k) => m & (1 << k)).join("+") || "(none)");
const maskHist = new Array(32).fill(0);
const perLangEmpty = [0, 0, 0, 0, 0];
const rows = [];
let total = 0;
for (const g of groups) {
  const stats = { group: g[0].entry.index, lines: g[0].count, empty: [0,0,0,0,0], jaOnlyEn: 0, enWithoutJa: 0, allEmpty: 0, anyButJa: 0 };
  for (let i = 0; i < g[0].count; i++) {
    let mask = 0;
    for (let k = 0; k < 5; k++) { if (g[k].strings[i] !== "") mask |= 1 << k; else stats.empty[k]++; }
    maskHist[mask]++;
    for (let k = 0; k < 5; k++) if (!(mask & (1 << k))) perLangEmpty[k]++;
    if ((mask & 1) && !(mask & 2)) stats.jaOnlyEn++;
    if (!(mask & 1) && (mask & 30)) stats.enWithoutJa++;
    if (mask === 0) stats.allEmpty++;
    total++;
  }
  rows.push(stats);
}
console.log("five-member dialogue lines:", total);
console.log("mask histogram:", JSON.stringify(maskHist.map((c, m) => [maskNames[m], c]).filter(x => x[1] > 0).sort((a,b)=>b[1]-a[1])));
console.log("empty per language:", JSON.stringify(Object.fromEntries(LANG.map((l, k) => [l, perLangEmpty[k]]))));
console.log("groups with ja text but empty en:", rows.filter(r => r.jaOnlyEn > 0).map(r => [r.group, r.jaOnlyEn]).sort((a,b)=>b[1]-a[1]).slice(0, 20));
console.log("groups with en but empty ja:", rows.filter(r => r.enWithoutJa > 0).map(r => [r.group, r.enWithoutJa]));
console.log("ja-only total:", rows.reduce((s, r) => s + r.jaOnlyEn, 0));
fs.writeFileSync("E01-languages.json", JSON.stringify({ total, maskHist: maskHist.map((c, m) => ({ mask: m, languages: maskNames[m], count: c })), perLanguageEmpty: Object.fromEntries(LANG.map((l, k) => [l, perLangEmpty[k]])), groups: rows }, null, 1));
console.log("wrote E01-languages.json");
