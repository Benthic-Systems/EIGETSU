// 12_sound_record.cjs - inspect sound/cue records and chunk size distribution.
const fs = require("fs");
const path = require("path");
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
function ktHash(text) { const bytes = Buffer.from(text, "utf8"); let h = 0, power = 31; for (const b of bytes) { const s = b > 127 ? b - 256 : b; h = (h + Math.imul(power, s)) >>> 0; power = Math.imul(power, 31) >>> 0; } return h >>> 0; }
const target = ktHash("TEV00_00_000");
const srsa = []; walk("<EXTRACTION_ROOT>", ".srsa", srsa);
const sizeHist = new Map(); let total = 0, n = 0, max = 0; const perBank = [];
let dump = "";
for (const f of srsa) {
  const buf = fs.readFileSync(f);
  if (buf.toString("latin1", 0, 4) !== "ASRS" || buf.toString("latin1", 16, 20) !== "KTSR") continue;
  const end = 16 + buf.readUInt32LE(16 + 0x18);
  let at = 16 + 0x40; const types = new Map(); let bankBytes = 0;
  while (at + 8 <= end) {
    const type = buf.readUInt32BE(at), size = buf.readUInt32LE(at + 4);
    if (size < 8 || at + size > end) break;
    types.set(type, (types.get(type) || 0) + 1); bankBytes += size;
    if (type === 0xC5CCCB70) {
      n++; total += size; max = Math.max(max, size);
      const bucket = size <= 112 ? "112" : size <= 160 ? "113-160" : size <= 512 ? "161-512" : size <= 4096 ? "513-4K" : ">4K";
      sizeHist.set(bucket, (sizeHist.get(bucket) || 0) + 1);
      if (buf.readUInt32LE(at + 8) === target && !dump) {
        dump += "FILE " + path.basename(f) + " sound chunk at 0x" + at.toString(16) + " size " + size + "\n";
        for (let o = 0; o < Math.min(size, 256); o += 16) dump += "  +0x" + o.toString(16).padStart(3, "0") + " " + buf.subarray(at + o, at + o + 16).toString("hex") + "\n";
        // find the cue record that repeats this id
        let c = 16 + 0x40;
        while (c + 8 <= end) {
          const ct = buf.readUInt32BE(c), cs = buf.readUInt32LE(c + 4);
          if (cs < 8 || c + cs > end) break;
          if (ct === 0xBD888C36 && buf.readUInt32LE(c + 8) === target) {
            dump += "CUE record at 0x" + c.toString(16) + " size " + cs + "\n";
            for (let o = 0; o < Math.min(cs, 256); o += 16) dump += "  +0x" + o.toString(16).padStart(3, "0") + " " + buf.subarray(c + o, c + o + 16).toString("hex") + "\n";
            break;
          }
          c += cs;
        }
      }
    }
    at += size;
  }
  perBank.push({ bank: path.basename(f), bytes: buf.length, chunks: bankBytes, types: [...types.entries()].map(([k, v]) => "0x" + k.toString(16) + ":" + v).join(" ") });
}
perBank.sort((a, b) => b.bytes - a.bytes);
console.log(JSON.stringify({ soundChunks: n, totalBytes: total, max, sizeHist: [...sizeHist.entries()] }));
fs.writeFileSync("<RESEARCH_ROOT>/workstream-d/sound-record-dump.txt", dump + "\n\n=== largest banks ===\n" + perBank.slice(0, 12).map(b => JSON.stringify(b)).join("\n"), "utf8");
