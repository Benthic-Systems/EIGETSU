// CS08_state_names.cjs - scan state (A9D23BF1) and sfx-variation (836FBECA) chunks for an
// obfuscated name: try deobfuscating at every offset with seed = bank audio id.
// Usage: node CS08_state_names.cjs <payloads-root> <outdir>
const fs = require("fs");
const path = require("path");
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
const STATE = 0xA9D23BF1, SFXV = 0x836FBECA;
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
const printable = (s) => s.length >= 3 && /^[\x20-\x7e]+$/.test(s);
const [, , payloads, outDir] = process.argv;
const srsa = []; walk(path.join(payloads, "b6e28c40"), ".srsa", srsa); srsa.sort();
const hits = [];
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
    if (type === STATE || type === SFXV) {
      const name = type === STATE ? "STATE" : "SFXV";
      for (let o = 0x08; o < Math.min(size, 0x400); o++) {
        const s = deobfuscate(buf.subarray(at + o, Math.min(at + size, at + o + 48)), audioId).toString("latin1");
        if (printable(s)) hits.push({ bank, at, kind: name, size, nameOffset: o, text: s });
      }
    }
    at += size;
  }
}
fs.writeFileSync(path.join(outDir, "cs08-state-names.json"), JSON.stringify(hits, null, 1));
console.log("hits:", hits.length);
for (const h of hits.slice(0, 40)) console.log(h.kind, h.bank, "at +0x" + h.nameOffset.toString(16), JSON.stringify(h.text));
