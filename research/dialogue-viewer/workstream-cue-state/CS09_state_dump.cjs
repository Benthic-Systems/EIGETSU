// CS09_state_dump.cjs - full annotated dump of the small state containers and every
// decryptable name in the big 366,608-byte state table.
// Usage: node CS09_state_dump.cjs <payloads-root> <outdir>
const fs = require("fs");
const path = require("path");
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
const STATE = 0xA9D23BF1;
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
let text = "";
const bigNames = [];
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
    if (type === STATE) {
      text += "\n######## STATE in " + bank + " at 0x" + at.toString(16) + " size " + size + " audioId=0x" + audioId.toString(16) + "\n";
      if (size <= 4096) {
        // annotate each 16-byte row and mark decryptable names
        for (let o = 0; o < size; o += 16) {
          let row = "  +0x" + o.toString(16).padStart(3, "0") + " " + buf.subarray(at + o, at + o + 16).toString("hex");
          for (let k = 0; k < 16 && o + k < size; k++) {
            const s = deobfuscate(buf.subarray(at + o + k, at + o + k + 48), audioId).toString("latin1");
            if (printable(s)) { row += "   <- name@+0x" + (o + k).toString(16) + " " + JSON.stringify(s); break; }
          }
          text += row + "\n";
        }
      } else {
        for (let o = 0x08; o < size; o++) {
          const s = deobfuscate(buf.subarray(at + o, Math.min(at + size, at + o + 48)), audioId).toString("latin1");
          if (printable(s)) bigNames.push({ bank, offset: o, text: s });
        }
        text += "  (big state: " + bigNames.length + " name hits so far)\n";
      }
    }
    at += size;
  }
}
fs.writeFileSync(path.join(outDir, "cs09-state-dump.txt"), text);
fs.writeFileSync(path.join(outDir, "cs09-big-state-names.json"), JSON.stringify(bigNames, null, 1));
console.log(text.slice(0, 6000));
console.log("... big state name hits:", bigNames.length, "first:", JSON.stringify(bigNames.slice(0, 10)));
