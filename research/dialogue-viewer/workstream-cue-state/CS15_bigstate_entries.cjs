// CS15_bigstate_entries.cjs - parse the 92 named entries of the big BGM state; test the
// duration float against stream granules; census per-entry fields. Also config child counts.
// Usage: node CS15_bigstate_entries.cjs <payloads-root> <research-root> <outdir>
const fs = require("fs");
const path = require("path");
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
function deobfuscate(bytes, seed) { const out = []; for (const b of bytes) { seed = (Math.imul(seed, 0x343FD) + 0x269EC3) >>> 0; const c = b ^ ((seed >>> 16) & 0xff); if (!c) break; out.push(c); } return Buffer.from(out); }
const CFG = 0xBD888C36, STATE = 0xA9D23BF1;
const [, , payloads, research, outDir] = process.argv;
const srsa = []; walk(path.join(payloads, "b6e28c40"), ".srsa", srsa); srsa.sort();
// stream seconds per bgm id
const csv = fs.readFileSync(path.join(research, "workstream-f", "stream-ids.csv"), "utf8").split(/\r?\n/).slice(1).filter(Boolean);
const bgm = new Map();
for (const line of csv) { const c = line.split(","); if (c[4] === "bgm") bgm.set(c[5], { granule: +c[8], seconds: +c[8] / 48000 }); }
let bigBuf = null, bigAudio = null;
const configChildCounts = new Map();
for (const f of srsa) {
  const buf = fs.readFileSync(f);
  if (buf.toString("latin1", 0, 4) !== "ASRS" || buf.toString("latin1", 16, 20) !== "KTSR") continue;
  const base = 16, audioId = buf.readUInt32LE(base + 0x0c);
  const end = 16 + buf.readUInt32LE(base + 0x18);
  let at = base + 0x40;
  while (at + 8 <= end) {
    const type = buf.readUInt32BE(at), size = buf.readUInt32LE(at + 4);
    if (size < 8 || at + size > end) break;
    if (type === CFG) {
      const count = buf.readUInt32LE(at + 0x20);
      configChildCounts.set(count, (configChildCounts.get(count) || 0) + 1);
    } else if (type === STATE && size > 4096) { bigBuf = buf.subarray(at, at + size); bigAudio = audioId; }
    at += size;
  }
}
const st = bigBuf;
const audioId = bigAudio;
const names = [];
for (let o = 8; o < st.length; o++) {
  const s = deobfuscate(st.subarray(o, Math.min(st.length, o + 48)), audioId).toString("latin1");
  if (s.length >= 3 && /^[\x20-\x7e]+$/.test(s)) names.push({ at: o, text: s });
}
// keep names that are track names (bgm...)
const trackNames = names.filter(n => /^bgm/.test(n.text));
const entries = [];
for (const n of trackNames) {
  const start = n.at - 0x34;
  const w = []; for (let o = 0; o + 4 <= 0xfb8 && start + o + 4 <= st.length; o += 4) w.push(st.readUInt32LE(start + o));
  const fl = []; for (let o = 0; o + 4 <= 0xfb8 && start + o + 4 <= st.length; o += 4) { const v = st.readFloatLE(start + o); if (Number.isFinite(v) && Math.abs(v) > 1e-6 && Math.abs(v) < 1e9) fl.push({ o, v }); }
  const info = bgm.get(n.text);
  const durHits = info ? fl.filter(x => Math.abs(x.v - info.seconds) < 1e-2) : [];
  entries.push({ name: n.text, nameAt: n.at, start, rate: w[2], w3: w[3], w3float: st.readFloatLE(start + 0x0c), durSeconds: info ? info.seconds : null, durFloatHits: durHits, firstFloats: fl.slice(0, 16) });
}
// aggregate: at each offset, how many entries have the same value?
const byOffset = new Map();
for (const e of entries) {
  const w = []; for (let o = 0; o + 4 <= 0xfb8 && e.start + o + 4 <= st.length; o += 4) w.push(st.readUInt32LE(e.start + o));
  for (let i = 0; i < w.length; i++) { if (!byOffset.has(i)) byOffset.set(i, new Map()); const m = byOffset.get(i); m.set(w[i], (m.get(w[i]) || 0) + 1); }
}
const constantOffsets = [], commonOffsets = [];
for (const [i, m] of [...byOffset.entries()].sort((a, b) => a[0] - b[0])) {
  const top = [...m.entries()].sort((a, b) => b[1] - a[1])[0];
  if (top[1] === entries.length) constantOffsets.push({ off: i * 4, value: "0x" + top[0].toString(16) });
  else if (top[1] >= entries.length * 0.9) commonOffsets.push({ off: i * 4, value: "0x" + top[0].toString(16), hits: top[1] });
}
const rateHits = entries.filter(e => e.rate === 0xbb80).length;
const durHits1 = entries.filter(e => e.durFloatHits.length >= 1).length;
const out = {
  trackEntries: entries.length,
  entryStride: 0xfb8,
  rateIs48000: rateHits,
  entriesWithDurationFloat: durHits1,
  ofThoseWithKnownStream: entries.filter(e => e.durSeconds !== null).length,
  entriesWithKnownStream: entries.filter(e => e.durSeconds !== null).length,
  entriesWithKnownStreamAndHit: entries.filter(e => e.durSeconds !== null && e.durFloatHits.length).length,
  constantOffsets, commonOffsets,
  configChildCounts: [...configChildCounts.entries()].sort((a, b) => b[1] - a[1]),
  sampleEntries: entries.slice(0, 6),
};
fs.writeFileSync(path.join(outDir, "cs15-bigstate-entries.json"), JSON.stringify(out, null, 1));
console.log(JSON.stringify({ trackEntries: entries.length, rateIs48000: rateHits, entriesWithDurationFloat: durHits1, knownStream: out.entriesWithKnownStream, knownAndHit: out.entriesWithKnownStreamAndHit }));
console.log("config child counts:", JSON.stringify(out.configChildCounts));
console.log("constant offsets (first 60):", JSON.stringify(constantOffsets.slice(0, 60)));
console.log("common offsets:", JSON.stringify(commonOffsets.slice(0, 40)));
console.log("sample entry:", JSON.stringify(entries[1], null, 1).slice(0, 1500));
