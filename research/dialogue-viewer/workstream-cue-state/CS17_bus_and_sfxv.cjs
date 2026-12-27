// CS17_bus_and_sfxv.cjs - verify sgcbin bus id scheme (stored u32 vs ktHash(name)),
// re-test state words against verified bus ids only, and dump all 95 sfx-variation chunks.
// Usage: node CS17_bus_and_sfxv.cjs <payloads-root> <outdir>
const fs = require("fs");
const path = require("path");
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
function ktHash(text) { const bytes = Buffer.from(text, "utf8"); let h = 0, power = 31; for (const b of bytes) { const s = b > 127 ? b - 256 : b; h = (h + Math.imul(power, s)) >>> 0; power = Math.imul(power, 31) >>> 0; } return h >>> 0; }
function deobfuscate(bytes, seed) { const out = []; for (const b of bytes) { seed = (Math.imul(seed, 0x343FD) + 0x269EC3) >>> 0; const c = b ^ ((seed >>> 16) & 0xff); if (!c) break; out.push(c); } return Buffer.from(out); }
const STATE = 0xA9D23BF1, SFXV = 0x836FBECA;
const [, , payloads, outDir] = process.argv;
const sgPath = path.join(payloads, "b6e28c40", "0x8baaa1ce", "00003b2cf2b0_68f10cd6.sgcbin");
const sg = fs.readFileSync(sgPath);
const pairs = [];
let re = /[\x20-\x7e]{4,}/g, m;
while ((m = re.exec(sg.toString("latin1")))) {
  const name = m[0];
  if (/^[A-Za-z][A-Za-z0-9_]+$/.test(name) && /Bus|Comp|Trigger|Preset|Master|Equalizer/.test(name)) {
    pairs.push({ name, stored: sg.readUInt32LE(m.index - 4), hash: ktHash(name) });
  }
}
const verified = pairs.filter(p => p.stored === p.hash);
const busIds = new Set(verified.map(p => p.hash));
const srsa = []; walk(path.join(payloads, "b6e28c40"), ".srsa", srsa); srsa.sort();
const sfxv = [];
let stateHits = [];
for (const f of srsa) {
  const buf = fs.readFileSync(f);
  if (buf.toString("latin1", 0, 4) !== "ASRS" || buf.toString("latin1", 16, 20) !== "KTSR") continue;
  const base = 16, bank = path.basename(f), audioId = buf.readUInt32LE(base + 0x0c);
  const end = 16 + buf.readUInt32LE(base + 0x18);
  let at = base + 0x40;
  while (at + 8 <= end) {
    const type = buf.readUInt32BE(at), size = buf.readUInt32LE(at + 4);
    if (size < 8 || at + size > end) break;
    if (type === STATE) {
      const words = []; for (let o = 0; o + 4 <= size; o += 4) words.push(buf.readUInt32LE(at + o));
      const hits = [];
      for (let i = 0; i < words.length; i++) if (busIds.has(words[i])) hits.push({ i, byteOff: i * 4, value: "0x" + words[i].toString(16) });
      stateHits.push({ bank, at, size, hits });
    } else if (type === SFXV) {
      const words = []; for (let o = 0; o + 4 <= size; o += 4) words.push(buf.readUInt32LE(at + o));
      const names = [];
      for (let o = 8; o < size; o++) {
        const s = deobfuscate(buf.subarray(at + o, Math.min(at + size, at + o + 48)), audioId).toString("latin1");
        if (s.length >= 2 && /^[\x20-\x7e]+$/.test(s)) names.push({ at: o, text: s });
      }
      sfxv.push({ bank, at, words, names, hex: buf.subarray(at, at + size).toString("hex") });
    }
    at += size;
  }
}
const out = { busPairs: pairs, verifiedBusIds: [...busIds].map(v => "0x" + v.toString(16)), stateHits, sfxvCount: sfxv.length, sfxv: sfxv.slice(0, 0) };
fs.writeFileSync(path.join(outDir, "cs17-bus-sfxv.json"), JSON.stringify(out, null, 1));
console.log("bus pairs:", JSON.stringify(pairs.map(p => ({ name: p.name, stored: "0x" + p.stored.toString(16), hash: "0x" + p.hash.toString(16), ok: p.stored === p.hash }))));
console.log("verified bus ids:", verified.length, "of", pairs.length);
console.log("state hits with verified ids:", JSON.stringify(stateHits.map(h => h.hits.length)));
console.log("sfxv sample names:", JSON.stringify(sfxv.slice(0, 4).map(s => ({ bank: s.bank, names: s.names, words: s.words.slice(0, 10).map(w => "0x" + w.toString(16)) }))));
console.log("sfxv id at w2 equals ktHash(name0)?", sfxv.filter(s => s.names.length && s.words[2] === ktHash(s.names[0].text)).length, "of", sfxv.length);
console.log("sfxv word counts:", JSON.stringify([...new Set(sfxv.map(s => s.words.length))]));
