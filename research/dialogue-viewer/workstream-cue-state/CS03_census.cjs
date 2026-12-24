// CS03_census.cjs - word-position census of all cue records (BD888C36), from start and end.
// Usage: node CS03_census.cjs <payloads-root> <outdir>
const fs = require("fs");
const path = require("path");
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
const CUE = 0xBD888C36;
const [, , payloads, outDir] = process.argv;
const srsa = []; walk(path.join(payloads, "b6e28c40"), ".srsa", srsa); srsa.sort();
const recs = []; // {bank, off, size, words}
for (const f of srsa) {
  const buf = fs.readFileSync(f);
  if (buf.toString("latin1", 0, 4) !== "ASRS" || buf.toString("latin1", 16, 20) !== "KTSR") continue;
  const end = 16 + buf.readUInt32LE(16 + 0x18);
  let at = 16 + 0x40;
  while (at + 8 <= end) {
    const type = buf.readUInt32BE(at), size = buf.readUInt32LE(at + 4);
    if (size < 8 || at + size > end) break;
    if (type === CUE) {
      const words = [];
      for (let o = 0; o + 4 <= size; o += 4) words.push(buf.readUInt32LE(at + o));
      recs.push({ bank: path.basename(f), off: at, size, words });
    }
    at += size;
  }
}
// per size class census (positions from start and from end)
const bySize = new Map();
for (const r of recs) { if (!bySize.has(r.size)) bySize.set(r.size, []); bySize.get(r.size).push(r); }
function census(records) {
  const n = records[0].words.length;
  const fromStart = [], fromEnd = [];
  for (let i = 0; i < n; i++) {
    const m = new Map(); for (const r of records) { const v = r.words[i]; m.set(v, (m.get(v) || 0) + 1); }
    const top = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    fromStart.push({ i, distinct: m.size, top });
    const j = n - 1 - i; const m2 = new Map(); for (const r of records) { const v = r.words[j]; m2.set(v, (m2.get(v) || 0) + 1); }
    if (j !== i) fromEnd.push({ fromEnd: i, pos: j, distinct: m2.size, top: [...m2.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4) });
  }
  return { n: records.length, words: n, fromStart, fromEnd };
}
const out = { sizes: [...bySize.keys()].sort((a, b) => a - b).map(s => ({ size: s, n: bySize.get(s).length })), census: {} };
for (const s of [224, 240, 288]) {
  if (bySize.has(s)) out.census[s] = census(bySize.get(s));
}
fs.writeFileSync(path.join(outDir, "cs03-census.json"), JSON.stringify(out, null, 1));
console.log("sizes:", JSON.stringify(out.sizes.slice(0, 25)));
for (const s of [224, 240, 288]) {
  if (!out.census[s]) continue;
  const c = out.census[s];
  console.log("\n== size " + s + " n=" + c.n + " words=" + c.words + " ==");
  console.log("from start (first 20 words):");
  for (const w of c.fromStart.slice(0, 20)) console.log("  w" + w.i + " distinct=" + w.distinct + " top=" + w.top.map(t => "0x" + t[0].toString(16) + "x" + t[1]).join(" "));
  console.log("from end (first 20 words from end):");
  for (const w of c.fromEnd.slice(0, 20)) console.log("  -w" + w.fromEnd + " (pos " + w.pos + ") distinct=" + w.distinct + " top=" + w.top.map(t => "0x" + t[0].toString(16) + "x" + t[1]).join(" "));
}
