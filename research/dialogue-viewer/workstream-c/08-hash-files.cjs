// 08: analyse data files that contain many known KT hashes.
"use strict";
const fs = require("fs");
const path = require("path");
const { load } = require("./lib.cjs");
const d = load();
const ROOT = "<GAME_INSTALL>";
const hashes = new Map(); // hash -> id
for (const [h, ev] of d.events) hashes.set(h, ev.id);
const targets = ["b6e28c40/data/0xc955745d.file", "b6e28c40/data/0x590f6c1f.file", "FateSamuraiRemnant.exe"];
for (const rel of targets) {
  const f = path.join(ROOT, rel);
  const buf = fs.readFileSync(f);
  const words = Math.floor(buf.length / 4);
  const u32 = new Uint32Array(buf.buffer, buf.byteOffset, words);
  const hits = [];
  for (let i = 0; i < words; i++) { const v = u32[i]; if (hashes.has(v)) hits.push([i, v, hashes.get(v)]); }
  const byFam = new Map();
  for (const [i, v, id] of hits) { const fam = id.match(/^[A-Za-z]+/)[0]; byFam.set(fam, (byFam.get(fam) || 0) + 1); }
  console.log("==", rel, "size", buf.length, "words", words, "hits", hits.length, "distinct", new Set(hits.map(h=>h[1])).size);
  console.log("  by family:", JSON.stringify([...byFam.entries()].sort((a,b)=>b[1]-a[1])));
  console.log("  first 20 hits [wordIndex, id]:", JSON.stringify(hits.slice(0, 20).map(([i, v, id]) => [i, id])));
  const gaps = []; for (let k = 1; k < Math.min(hits.length, 200); k++) gaps.push(hits[k][0] - hits[k-1][0]);
  console.log("  word gaps (first 60):", gaps.slice(0, 60).join(","));
  // neighbours of first hits
  for (const [i, v, id] of hits.slice(0, 5)) {
    const ctx = [];
    for (let k = -4; k <= 4; k++) if (i + k >= 0 && i + k < words) ctx.push((k===0?"*":"") + u32[i+k].toString(16));
    console.log("   ctx", id, ctx.join(" "));
  }
}
// the big file, chunked
const big = path.join(ROOT, "b6e28c40/0x38f972af.fdata");
if (fs.existsSync(big)) {
  const fd = fs.openSync(big, "r");
  const size = fs.fstatSync(fd).size;
  const chunkSize = 256 * 1024 * 1024;
  const b = Buffer.alloc(chunkSize);
  let hits = 0, distinct = new Set(), fams = new Map();
  let readTotal = 0;
  while (readTotal < size) {
    const n = fs.readSync(fd, b, 0, chunkSize, readTotal);
    if (n <= 0) break;
    const words = Math.floor(n / 4);
    const u32 = new Uint32Array(b.buffer, b.byteOffset, words);
    for (let i = 0; i < words; i++) { const v = u32[i]; if (hashes.has(v)) { hits++; distinct.add(v); const fam = hashes.get(v).match(/^[A-Za-z]+/)[0]; fams.set(fam, (fams.get(fam)||0)+1); } }
    readTotal += n;
  }
  fs.closeSync(fd);
  console.log("== big file", path.basename(big), "size", size, "hits", hits, "distinct", distinct.size, "families", JSON.stringify([...fams.entries()].sort((a,b)=>b[1]-a[1]).slice(0,15)));
  console.log("  expected random:", (Math.floor(size/4) * hashes.size / 2**32).toFixed(0));
}
