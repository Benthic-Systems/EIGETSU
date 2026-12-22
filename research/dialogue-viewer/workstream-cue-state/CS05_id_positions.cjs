// CS05_id_positions.cjs - where does a cue's own id (+0x08) reappear in the same record?
// Also tests cue-id <-> cue-id equality across the whole corpus.
// Usage: node CS05_id_positions.cjs <payloads-root> <outdir>
const fs = require("fs");
const path = require("path");
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
const CUE = 0xBD888C36;
const [, , payloads, outDir] = process.argv;
const srsa = []; walk(path.join(payloads, "b6e28c40"), ".srsa", srsa); srsa.sort();
const recs = []; // {bank, at, words, size}
const perBankSoundIds = new Map();
for (const f of srsa) {
  const buf = fs.readFileSync(f);
  if (buf.toString("latin1", 0, 4) !== "ASRS" || buf.toString("latin1", 16, 20) !== "KTSR") continue;
  const end = 16 + buf.readUInt32LE(16 + 0x18);
  let at = 16 + 0x40;
  const soundIds = new Set();
  while (at + 8 <= end) {
    const type = buf.readUInt32BE(at), size = buf.readUInt32LE(at + 4);
    if (size < 8 || at + size > end) break;
    if (type === CUE) {
      const words = []; for (let o = 0; o + 4 <= size; o += 4) words.push(buf.readUInt32LE(at + o));
      recs.push({ bank: path.basename(f), at, words, size });
    } else if (type === 0xC5CCCB70) soundIds.add(buf.readUInt32LE(at + 8));
    at += size;
  }
  perBankSoundIds.set(path.basename(f), soundIds);
}
const allCueIds = new Set(recs.map(r => r.words[2]));
const posCount = new Map(), posCountEnd = new Map(), comboDist = new Map();
const selfInSound = { yes: 0, no: 0 };
let selfRepeat = 0, otherCueRefs = 0; const otherExamples = [];
for (const r of recs) {
  const w = r.words, id = w[2];
  const positions = [];
  for (let i = 3; i < w.length; i++) if (w[i] === id) positions.push(i);
  if (positions.length) selfRepeat++;
  for (const p of positions) {
    posCount.set(p, (posCount.get(p) || 0) + 1);
    posCountEnd.set(w.length - 1 - p, (posCountEnd.get(w.length - 1 - p) || 0) + 1);
  }
  const key = r.size + ":" + positions.join(",");
  comboDist.set(key, (comboDist.get(key) || 0) + 1);
  if (perBankSoundIds.get(r.bank).has(id)) selfInSound.yes++; else selfInSound.no++;
  for (let i = 3; i < w.length; i++) {
    if (w[i] !== id && allCueIds.has(w[i])) {
      otherCueRefs++;
      if (otherExamples.length < 10) otherExamples.push({ bank: r.bank, at: r.at, ref: w[i].toString(16), pos: i });
    }
  }
}
const top = (m, n) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => [k, v]);
const out = {
  records: recs.length, selfRepeatRecords: selfRepeat,
  idPositionsFromStart: top(posCount, 30),
  idPositionsFromEnd: top(posCountEnd, 30),
  idPositionCombos: top(comboDist, 40),
  idIsSoundIdOfSameBank: selfInSound,
  otherCueIdOccurrences: otherCueRefs, otherExamples,
};
fs.writeFileSync(path.join(outDir, "cs05-id-positions.json"), JSON.stringify(out, null, 1));
console.log(JSON.stringify({ records: recs.length, selfRepeatRecords: selfRepeat, idIsSoundIdOfSameBank: selfInSound, otherCueIdOccurrences: otherCueRefs }));
console.log("id positions from start:", JSON.stringify(top(posCount, 15)));
console.log("id positions from end:", JSON.stringify(top(posCountEnd, 15)));
console.log("top combos:", JSON.stringify(top(comboDist, 20)));
