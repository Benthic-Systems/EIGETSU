// CS21_unnamed.cjs - +0x28 census for the 968 records with table offset 0x30 (no name region).
const fs = require("fs"); const path = require("path");
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
const srsa = []; walk("<EXTRACTION_ROOT>/b6e28c40", ".srsa", srsa); srsa.sort();
const n28 = new Map(); let total = 0; const examples = [];
for (const f of srsa) {
  const buf = fs.readFileSync(f);
  if (buf.toString("latin1", 0, 4) !== "ASRS" || buf.toString("latin1", 16, 20) !== "KTSR") continue;
  const end = 16 + buf.readUInt32LE(16 + 0x18); let at = 16 + 0x40;
  while (at + 8 <= end) {
    const type = buf.readUInt32BE(at), size = buf.readUInt32LE(at + 4);
    if (size < 8 || at + size > end) break;
    if (type === 0xBD888C36 && buf.readUInt32LE(at + 0x24) === 0x30) {
      total++;
      const v = buf.readUInt32LE(at + 0x28);
      n28.set(v, (n28.get(v) || 0) + 1);
      if (examples.length < 3) examples.push({ bank: path.basename(f), at, v28: v, bytes: buf.subarray(at, at + 0x40).toString("hex") });
    }
    at += size;
  }
}
console.log("records with table 0x30:", total);
console.log("+0x28 census:", JSON.stringify([...n28.entries()].sort((a,b)=>b[1]-a[1]).slice(0, 10)));
console.log("examples:", JSON.stringify(examples, null, 1));
