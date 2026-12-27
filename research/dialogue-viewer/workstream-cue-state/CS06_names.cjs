// CS06_names.cjs - verify the documented name obfuscation (rand seed = bank audio id) on sound
// chunks, then decrypt config (cue) names at +0x28 and print a sample.
// Usage: node CS06_names.cjs <payloads-root> <outdir>
const fs = require("fs");
const path = require("path");
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
const SOUND = 0xC5CCCB70, CFG = 0xBD888C36;
function deobfuscate(bytes, seed) {
  const out = [];
  for (const b of bytes) {
    seed = (Math.imul(seed, 0x343FD) + 0x269EC3) >>> 0;
    const c = b ^ ((seed >>> 16) & 0xff);
    if (!c) break;
    out.push(c);
  }
  return Buffer.from(out);
}
const [, , payloads, outDir] = process.argv;
const srsa = []; walk(path.join(payloads, "b6e28c40"), ".srsa", srsa); srsa.sort();
const soundNames = [], cfgNames = [];
let soundCount = 0, cfgCount = 0, soundNamed = 0, cfgNamed = 0;
const soundNameLen = new Map(), cfgNameLen = new Map();
const cfgNameSamples = [];
for (const f of srsa) {
  const buf = fs.readFileSync(f);
  if (buf.toString("latin1", 0, 4) !== "ASRS" || buf.toString("latin1", 16, 20) !== "KTSR") continue;
  const base = 16;
  const audioId = buf.readUInt32LE(base + 0x0c);
  const end = 16 + buf.readUInt32LE(base + 0x18);
  let at = base + 0x40;
  while (at + 8 <= end) {
    const type = buf.readUInt32BE(at), size = buf.readUInt32LE(at + 4);
    if (size < 8 || at + size > end) break;
    if (type === SOUND) {
      soundCount++;
      const flags = buf.readUInt32LE(at + 0x0c), nameOff = buf.readUInt32LE(at + 0x18);
      if (nameOff && nameOff < size) {
        const raw = buf.subarray(at + nameOff, Math.min(at + size, at + nameOff + 64));
        const name = (flags & 8) ? deobfuscate(raw, audioId) : raw.subarray(0, raw.indexOf(0) < 0 ? raw.length : raw.indexOf(0));
        if (name.length) { soundNamed++; soundNameLen.set(name.length, (soundNameLen.get(name.length) || 0) + 1); soundNames.push(name.toString("utf8")); }
      }
    } else if (type === CFG) {
      cfgCount++;
      const flags = buf.readUInt32LE(at + 0x0c), nameOff = buf.readUInt32LE(at + 0x28);
      if (nameOff && nameOff < size) {
        const raw = buf.subarray(at + nameOff, Math.min(at + size, at + nameOff + 64));
        const name = (flags & 0x200) ? deobfuscate(raw, audioId) : raw.subarray(0, raw.indexOf(0) < 0 ? raw.length : raw.indexOf(0));
        if (name.length) { cfgNamed++; cfgNameLen.set(name.length, (cfgNameLen.get(name.length) || 0) + 1); cfgNames.push(name.toString("utf8")); if (cfgNameSamples.length < 40) cfgNameSamples.push({ bank: path.basename(f), name: name.toString("utf8"), hex: name.toString("hex") }); }
      }
    }
    at += size;
  }
}
const top = (m, n) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
const out = {
  soundChunks: soundCount, soundNamed, soundNameLengths: top(soundNameLen, 10),
  cfgChunks: cfgCount, cfgNamed, cfgNameLengths: top(cfgNameLen, 10),
  soundNameSamples: soundNames.slice(0, 20), cfgNameSamples,
};
fs.writeFileSync(path.join(outDir, "cs06-names.json"), JSON.stringify(out, null, 1));
console.log(JSON.stringify({ soundChunks: soundCount, soundNamed, cfgChunks: cfgCount, cfgNamed }));
console.log("sound name lengths:", JSON.stringify(top(soundNameLen, 10)));
console.log("cfg name lengths:", JSON.stringify(top(cfgNameLen, 10)));
console.log("sound name samples:", JSON.stringify(soundNames.slice(0, 10)));
console.log("cfg name samples:", JSON.stringify(cfgNameSamples.slice(0, 20), null, 1));
