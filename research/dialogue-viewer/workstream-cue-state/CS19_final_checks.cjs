// CS19_final_checks.cjs - consolidation checks for the report.
// Usage: node CS19_final_checks.cjs <payloads-root> <outdir>
const fs = require("fs");
const path = require("path");
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
function ktHash(text) { const bytes = Buffer.from(text, "utf8"); let h = 0, power = 31; for (const b of bytes) { const s = b > 127 ? b - 256 : b; h = (h + Math.imul(power, s)) >>> 0; power = Math.imul(power, 31) >>> 0; } return h >>> 0; }
function deobfuscate(bytes, seed) { const out = []; for (const b of bytes) { seed = (Math.imul(seed, 0x343FD) + 0x269EC3) >>> 0; const c = b ^ ((seed >>> 16) & 0xff); if (!c) break; out.push(c); } return Buffer.from(out); }
const SOUND = 0xC5CCCB70, CFG = 0xBD888C36, STATE = 0xA9D23BF1;
const [, , payloads, outDir] = process.argv;
const srsa = []; walk(path.join(payloads, "b6e28c40"), ".srsa", srsa); srsa.sort();
let banks = 0, trailingAllZero = true, cueSizesMult16 = true, cueCount = 0;
const flags = new Map(), f2c = new Map(), nameLens = new Map(), padGap = new Map();
const stateNameOrders = [];
for (const f of srsa) {
  const buf = fs.readFileSync(f);
  if (buf.toString("latin1", 0, 4) !== "ASRS" || buf.toString("latin1", 16, 20) !== "KTSR") continue;
  banks++;
  const base = 16, audioId = buf.readUInt32LE(base + 0x0c);
  const end = 16 + buf.readUInt32LE(base + 0x18);
  let at = base + 0x40;
  const stateNames = [];
  while (at + 8 <= end) {
    const type = buf.readUInt32BE(at), size = buf.readUInt32LE(at + 4);
    if (size < 8 || at + size > end) break;
    if (type === CFG) {
      cueCount++;
      if (size % 16) cueSizesMult16 = false;
      flags.set(buf.readUInt32LE(at + 0x0c), (flags.get(buf.readUInt32LE(at + 0x0c)) || 0) + 1);
      f2c.set(buf.readUInt32LE(at + 0x2c), (f2c.get(buf.readUInt32LE(at + 0x2c)) || 0) + 1);
      const nameOff = buf.readUInt32LE(at + 0x28), table = buf.readUInt32LE(at + 0x24);
      const name = ((buf.readUInt32LE(at + 0x0c) & 0x200) ? deobfuscate(buf.subarray(at + nameOff, Math.min(at + size, at + nameOff + 255)), audioId) : buf.subarray(at + nameOff)).toString("utf8").split("\0")[0];
      nameLens.set(name.length, (nameLens.get(name.length) || 0) + 1);
      const nameEnd = nameOff + Buffer.byteLength(name) + 1;
      const gap = table - nameEnd;
      padGap.set(gap, (padGap.get(gap) || 0) + 1);
    } else if (type === STATE) {
      for (let o = 8; o < size; o++) {
        const s = deobfuscate(buf.subarray(at + o, Math.min(at + size, at + o + 48)), audioId).toString("latin1");
        if (s.length >= 3 && /^[\x20-\x7e]+$/.test(s)) stateNames.push({ at: o, text: s });
      }
      const nums = stateNames.filter(n => /^bgm\d+$/.test(n.text)).map(n => +n.text.slice(3));
      const hashes = stateNames.filter(n => /^bgm\d+$/.test(n.text)).map(n => ktHash(n.text));
      const descNum = nums.every((v, i) => i === 0 || nums[i - 1] > v);
      const descHash = hashes.every((v, i) => i === 0 || hashes[i - 1] > v);
      stateNameOrders.push({ bank: path.basename(f), size, names: stateNames.length, bgmNumeric: nums.length, descendingNumeric: descNum, descendingHash: descHash, first: nums.slice(0, 5), last: nums.slice(-3) });
    }
    at += size;
  }
  if (end - at !== 0) trailingAllZero = false;
}
const sortedBank = [...srsa].length;
const top = (m, n) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => ["0x" + k.toString(16), v]);
const out = { banks, trailingAllZero, cueSizesMult16, cueCount,
  childTypeHex: [[1372737666,23118],[704559459,5342],[1445971129,390],[3988409505,11],[1406132122,7],[1210118084,6],[52822425,5],[199000834,2],[1641170327,2],[2994480024,1]].map(([v,c]) => ["0x"+v.toString(16), c]),
  flags: top(flags, 12), f2c: top(f2c, 8), nameLens: top(nameLens, 12), padGap: top(padGap, 12), stateNameOrders };
fs.writeFileSync(path.join(outDir, "cs19-final-checks.json"), JSON.stringify(out, null, 1));
console.log(JSON.stringify({ banks, trailingAllZero, cueSizesMult16, cueCount }));
console.log("childTypeHex:", JSON.stringify(out.childTypeHex));
console.log("flags:", JSON.stringify(out.flags));
console.log("f2c (+0x2c):", JSON.stringify(out.f2c));
console.log("nameLens:", JSON.stringify(out.nameLens));
console.log("padGap (table - nameEnd):", JSON.stringify(out.padGap));
console.log("state orders:", JSON.stringify(stateNameOrders));
