// 05b: magic census of install files (read-only, samples first 16 bytes).
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = "<GAME_INSTALL>";
function walk(dir, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, out); else out.push(p); } }
const files = []; walk(ROOT, files);
const groups = new Map();
for (const f of files) {
  const ext = path.extname(f).toLowerCase();
  const fd = fs.openSync(f, "r");
  const b = Buffer.alloc(16);
  fs.readSync(fd, b, 0, 16, 0);
  fs.closeSync(fd);
  const magic = b.toString("latin1").replace(/[^\x20-\x7e]/g, ".").slice(0, 8);
  const key = ext + " " + magic;
  if (!groups.has(key)) groups.set(key, { count: 0, bytes: 0, sample: f });
  const g = groups.get(key); g.count++; g.bytes += fs.statSync(f).size;
}
const sorted = [...groups.entries()].sort((a, b) => b[1].count - a[1].count);
for (const [k, g] of sorted.slice(0, 40)) console.log(k, "count=" + g.count, "GB=" + (g.bytes / 1e9).toFixed(2), g.sample.replace(ROOT, ""));
fs.writeFileSync("05b-magic-census.json", JSON.stringify(sorted.map(([k, g]) => ({ key: k, count: g.count, bytes: g.bytes })), null, 1));
console.log("wrote 05b-magic-census.json");
