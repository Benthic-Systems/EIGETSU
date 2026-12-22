// CS07_name_census.cjs - decrypt all sound and config names; group by prefix family;
// test ktHash(name) against stored ids; compare config names with sound names.
// Usage: node CS07_name_census.cjs <payloads-root> <outdir>
const fs = require("fs");
const path = require("path");
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
const SOUND = 0xC5CCCB70, CFG = 0xBD888C36, SFXV = 0x836FBECA, STATE = 0xA9D23BF1;
function ktHash(text) { const bytes = Buffer.from(text, "utf8"); let h = 0, power = 31; for (const b of bytes) { const s = b > 127 ? b - 256 : b; h = (h + Math.imul(power, s)) >>> 0; power = Math.imul(power, 31) >>> 0; } return h >>> 0; }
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
function decodeText(raw) {
  for (const enc of ["utf-8", "cp932"]) { try { const dec = new TextDecoder(enc, { fatal: true }); return { text: dec.decode(raw), enc }; } catch (e) {} }
  return { text: raw.toString("latin1"), enc: "latin1" };
}
const [, , payloads, outDir] = process.argv;
const srsa = []; walk(path.join(payloads, "b6e28c40"), ".srsa", srsa); srsa.sort();
const sounds = [], configs = [], sfxvs = [];
const audioIds = new Map();
for (const f of srsa) {
  const buf = fs.readFileSync(f);
  if (buf.toString("latin1", 0, 4) !== "ASRS" || buf.toString("latin1", 16, 20) !== "KTSR") continue;
  const base = 16, bank = path.basename(f);
  const audioId = buf.readUInt32LE(base + 0x0c); audioIds.set(bank, audioId);
  const end = 16 + buf.readUInt32LE(base + 0x18);
  let at = base + 0x40, index = 0;
  while (at + 8 <= end) {
    const type = buf.readUInt32BE(at), size = buf.readUInt32LE(at + 4);
    if (size < 8 || at + size > end) break;
    if (type === SOUND) {
      const flags = buf.readUInt32LE(at + 0x0c), nameOff = buf.readUInt32LE(at + 0x18), id = buf.readUInt32LE(at + 8);
      let name = null, enc = null;
      if (nameOff && nameOff < size) {
        const raw = buf.subarray(at + nameOff, Math.min(at + size, at + nameOff + 255));
        const dec = decodeText((flags & 8) ? deobfuscate(raw, audioId) : raw.subarray(0, raw.indexOf(0) < 0 ? raw.length : raw.indexOf(0)));
        name = dec.text; enc = dec.enc;
      }
      sounds.push({ bank, index: index++, id, flags, name, enc, size });
    } else if (type === CFG) {
      const flags = buf.readUInt32LE(at + 0x0c), nameOff = buf.readUInt32LE(at + 0x28), id = buf.readUInt32LE(at + 8);
      let name = null, enc = null;
      if (nameOff && nameOff < size) {
        const raw = buf.subarray(at + nameOff, Math.min(at + size, at + nameOff + 255));
        const dec = decodeText((flags & 0x200) ? deobfuscate(raw, audioId) : raw.subarray(0, raw.indexOf(0) < 0 ? raw.length : raw.indexOf(0)));
        name = dec.text; enc = dec.enc;
      }
      configs.push({ bank, index: index++, id, flags, name, enc, size });
    } else if (type === SFXV) {
      sfxvs.push({ bank, index: index++, size, hex: buf.subarray(at, at + size).toString("hex") });
    }
    at += size;
  }
}
// prefix family: leading letters before the first digit/underscore
const family = (n) => { const m = /^([A-Za-z]+)/.exec(n || ""); return m ? m[1] : (n ? "?" : "(none)"); };
const fam = (list) => { const m = new Map(); for (const x of list) { const k = family(x.name); m.set(k, (m.get(k) || 0) + 1); } return [...m.entries()].sort((a, b) => b[1] - a[1]); };
const hashEq = (list) => { let eq = 0, named = 0; for (const x of list) if (x.name) { named++; if (ktHash(x.name) === x.id) eq++; } return { named, eq }; };
// config name vs sound name in same bank
const soundNamesByBank = new Map();
for (const s of sounds) { if (!s.name) continue; if (!soundNamesByBank.has(s.bank)) soundNamesByBank.set(s.bank, new Set()); soundNamesByBank.get(s.bank).add(s.name); }
let cfgNameEqSound = 0, cfgNamePrefixSound = 0, cfgNamed = 0;
for (const c of configs) {
  if (!c.name) continue; cfgNamed++;
  const set = soundNamesByBank.get(c.bank);
  if (!set) continue;
  if (set.has(c.name)) cfgNameEqSound++;
  else { for (const s of set) if (s.startsWith(c.name)) { cfgNamePrefixSound++; break; } }
}
const dupNames = (list) => { const m = new Map(); for (const x of list) if (x.name) m.set(x.name, (m.get(x.name) || 0) + 1); return [...m.entries()].filter(([, v]) => v > 1).sort((a, b) => b[1] - a[1]).slice(0, 30); };
const out = {
  counts: { sounds: sounds.length, configs: configs.length, sfxv: sfxvs.length },
  named: { sounds: sounds.filter(s => s.name).length, configs: cfgNamed },
  encodings: { sounds: [...new Set(sounds.map(s => s.enc))], configs: [...new Set(configs.map(c => c.enc))] },
  soundFamilies: fam(sounds), configFamilies: fam(configs),
  soundHashMatches: hashEq(sounds), configHashMatches: hashEq(configs),
  configNameEqualsSoundNameSameBank: cfgNameEqSound,
  configNamePrefixOfSoundNameSameBank: cfgNamePrefixSound,
  duplicateConfigNames: dupNames(configs),
  duplicateSoundNames: dupNames(sounds),
  nonAsciiConfigNames: configs.filter(c => c.name && /[^\x20-\x7e]/.test(c.name)).slice(0, 20),
  nonAsciiSoundNames: sounds.filter(s => s.name && /[^\x20-\x7e]/.test(s.name)).slice(0, 20),
};
fs.writeFileSync(path.join(outDir, "cs07-name-census.json"), JSON.stringify(out, null, 1));
fs.writeFileSync(path.join(outDir, "cs07-names-sounds.json"), JSON.stringify(sounds));
fs.writeFileSync(path.join(outDir, "cs07-names-configs.json"), JSON.stringify(configs));
fs.writeFileSync(path.join(outDir, "cs07-sfxv.json"), JSON.stringify(sfxvs));
console.log(JSON.stringify({ counts: out.counts, named: out.named, encodings: out.encodings }));
console.log("sound families:", JSON.stringify(out.soundFamilies.slice(0, 30)));
console.log("config families:", JSON.stringify(out.configFamilies.slice(0, 30)));
console.log("soundHashMatches:", JSON.stringify(out.soundHashMatches), "configHashMatches:", JSON.stringify(out.configHashMatches));
console.log("configNameEqualsSoundNameSameBank:", cfgNameEqSound, "configNamePrefixOfSoundNameSameBank:", cfgNamePrefixSound);
console.log("duplicate config names (top):", JSON.stringify(out.duplicateConfigNames.slice(0, 15)));
console.log("non-ascii config names:", JSON.stringify(out.nonAsciiConfigNames.slice(0, 5)));
