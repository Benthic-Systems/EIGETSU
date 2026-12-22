// CS12_crossrefs.cjs - examine cross-record id occurrences in config records, and where
// config ids that are not same-bank sound ids resolve. Read-only.
// Usage: node CS12_crossrefs.cjs <payloads-root> <research-root> <outdir>
const fs = require("fs");
const path = require("path");
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
function ktHashBuffer(bytes) { let h = 0, power = 31; for (const b of bytes) { const s = b > 127 ? b - 256 : b; h = (h + Math.imul(power, s)) >>> 0; power = Math.imul(power, 31) >>> 0; } return h >>> 0; }
const SOUND = 0xC5CCCB70, CFG = 0xBD888C36;
function deobfuscate(bytes, seed) { const out = []; for (const b of bytes) { seed = (Math.imul(seed, 0x343FD) + 0x269EC3) >>> 0; const c = b ^ ((seed >>> 16) & 0xff); if (!c) break; out.push(c); } return Buffer.from(out); }
const [, , payloads, research, outDir] = process.argv;
const srsa = []; walk(path.join(payloads, "b6e28c40"), ".srsa", srsa); srsa.sort();
const sounds = new Map(); // id -> [{bank, name}]
const configs = [];
for (const f of srsa) {
  const buf = fs.readFileSync(f);
  if (buf.toString("latin1", 0, 4) !== "ASRS" || buf.toString("latin1", 16, 20) !== "KTSR") continue;
  const base = 16, bank = path.basename(f);
  const audioId = buf.readUInt32LE(base + 0x0c);
  const end = 16 + buf.readUInt32LE(base + 0x18);
  let at = base + 0x40;
  while (at + 8 <= end) {
    const type = buf.readUInt32BE(at), size = buf.readUInt32LE(at + 4);
    if (size < 8 || at + size > end) break;
    if (type === SOUND) {
      const flags = buf.readUInt32LE(at + 0x0c), nameOff = buf.readUInt32LE(at + 0x18), id = buf.readUInt32LE(at + 8);
      let name = "";
      if (nameOff && nameOff < size) { const raw = buf.subarray(at + nameOff, Math.min(at + size, at + nameOff + 255)); name = ((flags & 8) ? deobfuscate(raw, audioId) : raw).toString("utf8").split("\0")[0]; }
      if (!sounds.has(id)) sounds.set(id, []);
      sounds.get(id).push({ bank, name });
    } else if (type === CFG) {
      const flags = buf.readUInt32LE(at + 0x0c), nameOff = buf.readUInt32LE(at + 0x28);
      let name = "";
      if (nameOff && nameOff < size) { const raw = buf.subarray(at + nameOff, Math.min(at + size, at + nameOff + 255)); name = ((flags & 0x200) ? deobfuscate(raw, audioId) : raw).toString("utf8").split("\0")[0]; }
      const words = []; for (let o = 0; o + 4 <= size; o += 4) words.push(buf.readUInt32LE(at + o));
      configs.push({ bank, at, size, id: buf.readUInt32LE(at + 8), name, words });
    }
    at += size;
  }
}
const cfgById = new Map();
for (const c of configs) { if (!cfgById.has(c.id)) cfgById.set(c.id, []); cfgById.get(c.id).push(c); }
const soundIds = new Set(sounds.keys());
// 1) configs whose id is not a same-bank sound id
let noLocal = 0, globalYes = 0, notAnywhere = 0;
const noLocalExamples = [];
for (const c of configs) {
  const local = (sounds.get(c.id) || []).some(s => s.bank === c.bank);
  if (local) continue;
  noLocal++;
  if (soundIds.has(c.id)) { globalYes++; if (noLocalExamples.length < 10) noLocalExamples.push({ bank: c.bank, name: c.name, id: "0x" + c.id.toString(16), soundIn: (sounds.get(c.id) || []).map(s => s.bank + ":" + s.name).slice(0, 3) }); }
  else { notAnywhere++; if (noLocalExamples.length < 25) noLocalExamples.push({ bank: c.bank, name: c.name, id: "0x" + c.id.toString(16), soundIn: [] }); }
}
// 2) other-config-id occurrences inside config records
const occ = [];
for (const c of configs) {
  for (let i = 3; i < c.words.length; i++) {
    const w = c.words[i];
    if (w === c.id) continue;
    if (cfgById.has(w)) {
      occ.push({ bank: c.bank, at: c.at, recordName: c.name, refId: "0x" + w.toString(16), refNames: cfgById.get(w).map(x => x.name).slice(0, 4), pos: i, alsoSound: soundIds.has(w) });
    }
  }
}
const refCounts = new Map();
for (const o of occ) refCounts.set(o.refId, (refCounts.get(o.refId) || 0) + 1);
const out = {
  configs: configs.length, noLocalSoundId: noLocal, ofThoseGlobalSoundId: globalYes, notAnywhere,
  noLocalExamples,
  otherCueIdOccurrences: occ.length,
  otherCueIdDistinct: refCounts.size,
  otherCueIdTop: [...refCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20),
  otherCueIdExamples: occ.slice(0, 30),
};
fs.writeFileSync(path.join(outDir, "cs12-crossrefs.json"), JSON.stringify(out, null, 1));
console.log(JSON.stringify({ configs: out.configs, noLocalSoundId: noLocal, ofThoseGlobalSoundId: globalYes, notAnywhere, otherCueIdOccurrences: occ.length, otherCueIdDistinct: refCounts.size }));
console.log("top refs:", JSON.stringify(out.otherCueIdTop.slice(0, 12)));
console.log("examples:", JSON.stringify(occ.slice(0, 10), null, 1));
console.log("no-local examples:", JSON.stringify(noLocalExamples.slice(0, 12), null, 1));
