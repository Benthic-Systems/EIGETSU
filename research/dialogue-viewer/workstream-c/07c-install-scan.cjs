// 07c: scan install data files for known identifier strings and KT hashes.
// Read-only. Skips video .bin files (Matroska/WebM) and .bmp.
"use strict";
const fs = require("fs");
const path = require("path");
const { load } = require("./lib.cjs");
const d = load();
const ROOT = "<GAME_INSTALL>";
function walk(dir, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, out); else out.push(p); } }
const files = []; walk(ROOT, files);
const exts = new Set([".fdata", ".file", ".rdb", ".rdx", ".exe", ".dll"]);
const targets = files.filter(f => exts.has(path.extname(f).toLowerCase()));

// hash prefilter
const hashes = new Set(d.events.keys());
const bitmap = new Uint8Array(1 << 21); // 2^24 bits
for (const h of hashes) { const idx = h & 0xFFFFFF; bitmap[idx >>> 3] |= 1 << (idx & 7); }
// identifier strings for the text scan
const idSet = new Set();
for (const t of d.tables) if (require("./lib.cjs").arch.isIdList(t)) for (const s of t.strings) if (s && s !== "0") idSet.add(s);
console.log("targets:", targets.length, "bytes:", targets.reduce((s,f)=>s+fs.statSync(f).size,0), "hashes:", hashes.size, "ids:", idSet.size);

const results = { files: [], hashHits: [], stringHits: [] };
let done = 0, bytesDone = 0;
for (const f of targets) {
  const rel = path.relative(ROOT, f);
  let buf;
  try { buf = fs.readFileSync(f); } catch (e) { console.log("SKIP", rel, e.message); continue; }
  // --- string scan: find uppercase tokens and validate against known IDs
  const s = buf.toString("latin1");
  let count = 0;
  const re = /[A-Z][A-Z0-9_]{2,20}/g;
  let m;
  while ((m = re.exec(s)) !== null) {
    const tok = m[0];
    if (!/[A-Z]{2}/.test(tok)) continue;
    // try the token and prefixes of it against the id set
    let hit = null;
    for (let len = Math.min(tok.length, 16); len >= 4 && !hit; len--) {
      const cand = tok.slice(0, len);
      if (idSet.has(cand)) hit = cand;
    }
    if (hit) {
      count++;
      if (results.stringHits.length < 200) results.stringHits.push({ file: rel, offset: m.index, id: hit });
      if (count > 50) break;
    }
  }
  // --- aligned u32 hash scan
  const words = Math.floor(buf.length / 4);
  const u32 = new Uint32Array(buf.buffer, buf.byteOffset, words);
  let hashCount = 0;
  for (let i = 0; i < words; i++) {
    const v = u32[i];
    const idx = v & 0xFFFFFF;
    if (bitmap[idx >>> 3] & (1 << (idx & 7))) {
      if (hashes.has(v)) {
        hashCount++;
        if (results.hashHits.length < 300) results.hashHits.push({ file: rel, offset: i * 4, hash: v, id: d.events.get(v) ? d.events.get(v).id : null });
      }
    }
  }
  if (count > 0 || hashCount > 0) console.log(rel, "size", buf.length, "stringHits", count, "hashHits", hashCount);
  results.files.push({ file: rel, size: buf.length, stringHits: count, hashHits: hashCount });
  done++; bytesDone += buf.length;
  if (done % 100 === 0) console.log("progress:", done + "/" + targets.length, (bytesDone / 1e9).toFixed(2) + " GB");
}
fs.writeFileSync("07c-install-scan.json", JSON.stringify(results, null, 1));
console.log("DONE. files scanned:", done, "hash hits:", results.hashHits.length, "string hits:", results.stringHits.length);
