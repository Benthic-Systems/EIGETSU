// CS10_bigstate_dump.cjs - dump the header and first entries of the 366,608-byte BGM state.
const fs = require("fs");
const path = require("path");
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
const STATE = 0xA9D23BF1;
function deobfuscate(bytes, seed) { const out = []; for (const b of bytes) { seed = (Math.imul(seed, 0x343FD) + 0x269EC3) >>> 0; const c = b ^ ((seed >>> 16) & 0xff); if (!c) break; out.push(c); } return Buffer.from(out); }
const printable = (s) => s.length >= 3 && /^[\x20-\x7e]+$/.test(s);
const srsa = []; walk("<EXTRACTION_ROOT>/b6e28c40", ".srsa", srsa); srsa.sort();
for (const f of srsa) {
  if (!f.includes("3a160928")) continue;
  const buf = fs.readFileSync(f);
  const base = 16, audioId = buf.readUInt32LE(base + 0x0c);
  const end = 16 + buf.readUInt32LE(base + 0x18);
  let at = base + 0x40;
  while (at + 8 <= end) {
    const type = buf.readUInt32BE(at), size = buf.readUInt32LE(at + 4);
    if (size < 8 || at + size > end) break;
    if (type === STATE) {
      console.log("bank", path.basename(f), "state at 0x" + at.toString(16), "size", size, "audioId 0x" + audioId.toString(16));
      for (let o = 0; o < 0x300; o += 16) {
        let row = "  +0x" + o.toString(16).padStart(4, "0") + " " + buf.subarray(at + o, at + o + 16).toString("hex");
        for (let k = 0; k < 16 && o + k < size; k++) {
          const s = deobfuscate(buf.subarray(at + o + k, at + o + k + 48), audioId).toString("latin1");
          if (printable(s)) { row += "  <- name@+0x" + (o + k).toString(16) + " " + JSON.stringify(s); break; }
        }
        console.log(row);
      }
      // find all name positions over whole record, and diffs
      const positions = [];
      for (let o = 0x08; o < size; o++) {
        const s = deobfuscate(buf.subarray(at + o, Math.min(at + size, at + o + 48)), audioId).toString("latin1");
        if (printable(s)) positions.push([o, s]);
      }
      console.log("name positions (first 15):", JSON.stringify(positions.slice(0, 15).map(p => p[0].toString(16) + ":" + p[1])));
      const diffs = new Map();
      for (let i = 2; i < positions.length; i++) { const d = positions[i][0] - positions[i-1][0]; diffs.set(d, (diffs.get(d) || 0) + 1); }
      console.log("consecutive name offset diffs:", JSON.stringify([...diffs.entries()].sort((a,b)=>b[1]-a[1]).slice(0,10)));
      console.log("last name positions:", JSON.stringify(positions.slice(-5).map(p => p[0].toString(16) + ":" + p[1])));
    }
    at += size;
  }
}
