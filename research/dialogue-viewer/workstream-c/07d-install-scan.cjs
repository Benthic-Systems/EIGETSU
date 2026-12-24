// 07d: scan install data files for identifier strings and KT hashes (v2, chunked strings, cluster analysis).
// Read-only. Skips video .bin (Matroska/WebM) and .bmp.
"use strict";
const fs = require("fs");
const path = require("path");
const { load, arch } = require("./lib.cjs");
const d = load();
const ROOT = "<GAME_INSTALL>";
function walk(dir, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, out); else out.push(p); } }
const files = []; walk(ROOT, files);
const exts = new Set([".fdata", ".file", ".rdb", ".rdx", ".exe", ".dll"]);
const targets = files.filter(f => exts.has(path.extname(f).toLowerCase()));

const hashes = new Set(d.events.keys());
const bitmap = new Uint8Array(1 << 21); // 2^24 bits
for (const h of hashes) { const idx = h & 0xFFFFFF; bitmap[idx >>> 3] |= 1 << (idx & 7); }
const idSet = new Set();
for (const t of d.tables) if (arch.isIdList(t)) for (const s of t.strings) if (s && s !== "0") idSet.add(s);

const results = { scanned: 0, bytes: 0, filesWithClusters: [], hashTotal: 0, expectedRandom: 0, stringHits: [] };
let done = 0, bytesDone = 0, hashTotalAll = 0;
for (const f of targets) {
  const rel = path.relative(ROOT, f);
  let buf;
  try { buf = fs.readFileSync(f); } catch (e) { console.log("SKIP", rel, e.message); continue; }
  // --- string scan in 256 MB chunks (32-byte overlap)
  const CH = 256 * 1024 * 1024;
  let stringCount = 0;
  const re = /[A-Z][A-Z0-9_]{2,20}/g;
  for (let off = 0; off < buf.length; off += CH) {
    const end = Math.min(buf.length, off + CH + 32);
    const chunk = buf.subarray(off, end).toString("latin1");
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(chunk)) !== null) {
      const tok = m[0];
      let hit = null;
      for (let len = Math.min(tok.length, 16); len >= 4 && !hit; len--) { const cand = tok.slice(0, len); if (idSet.has(cand)) hit = cand; }
      if (hit) {
        stringCount++;
        if (results.stringHits.length < 100) results.stringHits.push({ file: rel, offset: off + m.index, id: hit });
        if (stringCount > 50) break;
      }
    }
    if (stringCount > 50) break;
  }
  // --- aligned u32 hash scan
  const words = Math.floor(buf.length / 4);
  const u32 = new Uint32Array(buf.buffer, buf.byteOffset, words);
  const offsets = [];
  for (let i = 0; i < words; i++) {
    const v = u32[i];
    const idx = v & 0xFFFFFF;
    if (bitmap[idx >>> 3] & (1 << (idx & 7)) && hashes.has(v)) offsets.push(i * 4);
  }
  hashTotalAll += offsets.length;
  // cluster analysis: hits within 64 bytes of another hit
  offsets.sort((a, b) => a - b);
  let clustered = 0, maxCluster = 0, cur = 1;
  for (let i = 1; i < offsets.length; i++) {
    if (offsets[i] - offsets[i-1] <= 64) { cur++; clustered++; }
    else { maxCluster = Math.max(maxCluster, cur); cur = 1; }
  }
  maxCluster = Math.max(maxCluster, cur);
  const expectedRandom = (words * hashes.size) / 2 ** 32;
  if (offsets.length >= 3 && (clustered > 0 || maxCluster >= 3)) {
    results.filesWithClusters.push({ file: rel, size: buf.length, hits: offsets.length, expectedRandom: +expectedRandom.toFixed(2), clusteredHits: clustered, maxCluster, firstOffsets: offsets.slice(0, 12) });
    console.log("CLUSTER", rel, "size", buf.length, "hits", offsets.length, "exp", expectedRandom.toFixed(1), "clustered", clustered, "maxCluster", maxCluster);
  } else if (stringCount > 0) console.log("STRING", rel, "size", buf.length, "stringHits", stringCount);
  done++; bytesDone += buf.length; results.scanned = done; results.bytes = bytesDone;
  if (done % 200 === 0) console.log("progress:", done + "/" + targets.length, (bytesDone / 1e9).toFixed(2) + " GB, hash hits so far " + hashTotalAll);
}
results.hashTotal = hashTotalAll;
results.expectedRandom = Math.round(targets.reduce((s, f) => s + Math.floor(fs.statSync(f).size / 4), 0) * hashes.size / 2 ** 32);
fs.writeFileSync("07d-install-scan.json", JSON.stringify(results, null, 1));
console.log("DONE files:", done, "bytes:", bytesDone, "hash hits:", hashTotalAll, "expected random:", results.expectedRandom, "string hits:", results.stringHits.length, "files with clusters:", results.filesWithClusters.length);
