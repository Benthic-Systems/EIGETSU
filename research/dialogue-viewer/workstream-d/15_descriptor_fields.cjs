// 15_descriptor_fields.cjs - tally fields of the 112-byte sound descriptors.
const fs = require("fs");
const path = require("path");
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
const srsa = []; walk("<EXTRACTION_ROOT>", ".srsa", srsa);
const fields = [0x1C,0x20,0x24,0x30,0x38,0x40,0x44,0x48,0x4C,0x50,0x54,0x58,0x60,0x64,0x68,0x6C];
const tallies = new Map(fields.map(o => [o, new Map()]));
let n = 0, bankIds = new Map();
for (const f of srsa) {
  const buf = fs.readFileSync(f);
  if (buf.toString("latin1", 0, 4) !== "ASRS" || buf.toString("latin1", 16, 20) !== "KTSR") continue;
  const end = 16 + buf.readUInt32LE(16 + 0x18);
  let at = 16 + 0x40;
  while (at + 8 <= end) {
    const type = buf.readUInt32BE(at), size = buf.readUInt32LE(at + 4);
    if (size < 8 || at + size > end) break;
    if (type === 0xC5CCCB70 && size >= 112) {
      n++;
      for (const o of fields) { const v = buf.readUInt32LE(at + o); const m = tallies.get(o); m.set(v, (m.get(v) || 0) + 1); }
    }
    at += size;
  }
}
const out = { descriptors: n, fields: {} };
for (const o of fields) { const m = tallies.get(o); out.fields["0x" + o.toString(16)] = { distinct: m.size, top: [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([v, c]) => ["0x" + (v >>> 0).toString(16).padStart(8, "0"), c]) }; }
fs.writeFileSync("<RESEARCH_ROOT>/workstream-d/descriptor-fields.json", JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
