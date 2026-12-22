// CS18_ordering_selectors.cjs - is any bank's config/sound order sorted by id (hash order) or by
// name/number (authoring order)? Do selector (836FBECA) ids appear anywhere in configs/states?
// Usage: node CS18_ordering_selectors.cjs <payloads-root> <outdir>
const fs = require("fs");
const path = require("path");
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
function ktHash(text) { const bytes = Buffer.from(text, "utf8"); let h = 0, power = 31; for (const b of bytes) { const s = b > 127 ? b - 256 : b; h = (h + Math.imul(power, s)) >>> 0; power = Math.imul(power, 31) >>> 0; } return h >>> 0; }
function deobfuscate(bytes, seed) { const out = []; for (const b of bytes) { seed = (Math.imul(seed, 0x343FD) + 0x269EC3) >>> 0; const c = b ^ ((seed >>> 16) & 0xff); if (!c) break; out.push(c); } return Buffer.from(out); }
const SOUND = 0xC5CCCB70, CFG = 0xBD888C36, STATE = 0xA9D23BF1, SFXV = 0x836FBECA;
const [, , payloads, outDir] = process.argv;
const srsa = []; walk(path.join(payloads, "b6e28c40"), ".srsa", srsa); srsa.sort();
const bankStats = [];
const selectorIds = new Map(); // id -> name
const configWords = []; const stateWords = [];
for (const f of srsa) {
  const buf = fs.readFileSync(f);
  if (buf.toString("latin1", 0, 4) !== "ASRS" || buf.toString("latin1", 16, 20) !== "KTSR") continue;
  const base = 16, bank = path.basename(f), audioId = buf.readUInt32LE(base + 0x0c);
  const end = 16 + buf.readUInt32LE(base + 0x18);
  let at = base + 0x40;
  const cfgIds = [], cfgNames = [], sndIds = [];
  while (at + 8 <= end) {
    const type = buf.readUInt32BE(at), size = buf.readUInt32LE(at + 4);
    if (size < 8 || at + size > end) break;
    if (type === SOUND) { sndIds.push(buf.readUInt32LE(at + 8)); }
    else if (type === CFG) {
      const id = buf.readUInt32LE(at + 8), flags = buf.readUInt32LE(at + 0x0c), nameOff = buf.readUInt32LE(at + 0x28);
      let name = "";
      if (nameOff && nameOff < size) name = ((flags & 0x200) ? deobfuscate(buf.subarray(at + nameOff, Math.min(at + size, at + nameOff + 255)), audioId) : buf.subarray(at + nameOff)).toString("utf8").split("\0")[0];
      cfgIds.push(id); cfgNames.push(name);
      for (let o = 0; o + 4 <= size; o += 4) configWords.push(buf.readUInt32LE(at + o));
    } else if (type === STATE) {
      for (let o = 0; o + 4 <= size; o += 4) stateWords.push(buf.readUInt32LE(at + o));
    } else if (type === SFXV) {
      const names = [];
      for (let o = 8; o < size; o++) { const s = deobfuscate(buf.subarray(at + o, Math.min(at + size, at + o + 48)), audioId).toString("latin1"); if (s.length >= 2 && /^[\x20-\x7e]+$/.test(s)) names.push(s); }
      if (names.length) selectorIds.set(buf.readUInt32LE(at + 8), names[0]);
    }
    at += size;
  }
  const sorted = (a) => a.every((v, i) => i === 0 || a[i - 1] < v);
  const numKey = (n) => { const m = /(\d+)/.exec(n); return m ? +m[1] : -1; };
  const nameNumOrder = cfgNames.map(numKey);
  let descNumeric = true; for (let i = 1; i < nameNumOrder.length; i++) if (nameNumOrder[i - 1] !== -1 && nameNumOrder[i] !== -1 && nameNumOrder[i - 1] < nameNumOrder[i]) { descNumeric = false; break; }
  if (cfgIds.length) bankStats.push({ bank, configs: cfgIds.length, sortedById: sorted(cfgIds), soundsSortedById: sorted(sndIds), descendingNumericNames: descNumeric, firstNames: cfgNames.slice(0, 6) });
}
const selHits = [];
for (const [id, name] of selectorIds) {
  const inCfg = configWords.filter(w => w === id).length;
  const inState = stateWords.filter(w => w === id).length;
  if (inCfg || inState) selHits.push({ id: "0x" + id.toString(16), name, inCfg, inState });
}
const out = { banks: bankStats.length, sortedByIdBanks: bankStats.filter(b => b.sortedById).length, descendingNumericNameBanks: bankStats.filter(b => b.descendingNumericNames).length, selectors: selectorIds.size, selectorHits: selHits, bankSample: bankStats.slice(0, 25) };
fs.writeFileSync(path.join(outDir, "cs18-ordering.json"), JSON.stringify(out, null, 1));
console.log(JSON.stringify({ banks: out.banks, sortedByIdBanks: out.sortedByIdBanks, descendingNumericNameBanks: out.descendingNumericNameBanks, selectors: out.selectors, selectorHits: selHits.length }));
console.log("selectorHits:", JSON.stringify(selHits.slice(0, 10)));
console.log("bank sample:", JSON.stringify(bankStats.slice(0, 10), null, 1));
