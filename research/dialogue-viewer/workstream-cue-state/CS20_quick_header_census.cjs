// CS20_quick_header_census.cjs - flags (+0x0c) and +0x2c census over all cue chunks (fast).
const fs = require("fs"); const path = require("path");
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
const srsa = []; walk("<EXTRACTION_ROOT>/b6e28c40", ".srsa", srsa); srsa.sort();
const flags = new Map(), f2c = new Map(), f24 = new Map(); let n = 0; const sizes = new Set();
for (const f of srsa) {
  const buf = fs.readFileSync(f);
  if (buf.toString("latin1", 0, 4) !== "ASRS" || buf.toString("latin1", 16, 20) !== "KTSR") continue;
  const end = 16 + buf.readUInt32LE(16 + 0x18); let at = 16 + 0x40;
  while (at + 8 <= end) {
    const type = buf.readUInt32BE(at), size = buf.readUInt32LE(at + 4);
    if (size < 8 || at + size > end) break;
    if (type === 0xBD888C36) { n++; sizes.add(size);
      flags.set(buf.readUInt32LE(at + 0x0c), (flags.get(buf.readUInt32LE(at + 0x0c)) || 0) + 1);
      f2c.set(buf.readUInt32LE(at + 0x2c), (f2c.get(buf.readUInt32LE(at + 0x2c)) || 0) + 1);
      f24.set(buf.readUInt32LE(at + 0x24), (f24.get(buf.readUInt32LE(at + 0x24)) || 0) + 1);
    }
    at += size;
  }
}
const top = (m) => [...m.entries()].sort((a,b)=>b[1]-a[1]).slice(0, 12).map(([k,v]) => ["0x"+k.toString(16), v]);
const sizesArr = [...sizes].sort((a,b)=>a-b);
console.log(JSON.stringify({ cueChunks: n, distinctSizes: sizesArr.length, minSize: sizesArr[0], maxSize: sizesArr[sizesArr.length-1], allMult16: sizesArr.every(s=>s%16===0) }));
console.log("flags:", JSON.stringify(top(flags)));
console.log("+0x2c:", JSON.stringify(top(f2c)));
console.log("+0x24 (table offset):", JSON.stringify(top(f24)));
