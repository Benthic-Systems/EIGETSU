// E10: supporting details for the report.
"use strict";
const fs = require("fs");
const { load, arch } = require("./lib.cjs");
const d = load();
// all-empty groups
const groups = d.groups.filter(g => g.length === 5 && !arch.isIdList(g[0]));
for (const g of groups) if (g.every(t => t.strings.every(s => s === ""))) console.log("all-empty group:", g[0].entry.index, "lines", g[0].count, "R", g[0].recordSize);
// SCV missing serial ranges
const scv = new Set();
for (const t of d.tables) if (arch.isIdList(t)) for (const s of t.strings) if (/^SCV\d+$/.test(s)) scv.add(Number(s.slice(3)));
const nums = [...scv].sort((a,b)=>a-b);
const max = Math.max(...nums);
const missing = [];
for (let i = 0; i <= max; i++) if (!scv.has(i)) missing.push(i);
const ranges = [];
for (const m of missing) { const last = ranges[ranges.length-1]; if (last && m === last[1]+1) last[1] = m; else ranges.push([m, m]); }
console.log("SCV: present", scv.size, "max", max, "missing", missing.length, "ranges", JSON.stringify(ranges));
// untranslated sum in catalogue
const lines = fs.readFileSync("E09-catalogue.jsonl", "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l));
const unt = lines.filter(l => l.category === "UNTRANSLATED");
console.log("UNTRANSLATED entries:", unt.length, "sum of counts:", unt.reduce((s, e) => s + e.count, 0));
const dev = lines.filter(l => l.type === "debug-string");
const devGroups = new Map();
for (const e of dev) devGroups.set(e.group, (devGroups.get(e.group) || 0) + 1);
console.log("debug-string entries by group:", JSON.stringify([...devGroups.entries()]));
// en-only lines
for (const g of groups) {
  if (g.length !== 5) continue;
  for (let i = 0; i < g[0].count; i++) if (g[0].strings[i] === "" && g[1].strings[i] !== "") console.log("en without ja:", g[0].entry.index, i, JSON.stringify(g[1].strings[i].slice(0, 40)));
}
// bare-number placeholders count (why collection is smaller than non-empty lines)
let bare = 0;
for (const g of groups) for (let i = 0; i < g[0].count; i++) {
  const ph = s => { const t = s.trim(); return t.length === 0 || /^\d+$/.test(t); };
  if (ph(g[0].strings[i]) && ph(g[1].strings[i])) { if (g[0].strings[i] || g[1].strings[i]) bare++; }
}
console.log("rows dropped as bare-number placeholders:", bare);
