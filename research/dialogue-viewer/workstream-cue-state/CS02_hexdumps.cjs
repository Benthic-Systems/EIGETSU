// CS02_hexdumps.cjs - dump representative hex for cue/state/sfx-variation chunks.
// Usage: node CS02_hexdumps.cjs <payloads-root> <outdir>
const fs = require("fs");
const path = require("path");
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
const CUE = 0xBD888C36, STATE = 0xA9D23BF1, SFXV = 0x836FBECA;
const [, , payloads, outDir] = process.argv;
const srsa = []; walk(path.join(payloads, "b6e28c40"), ".srsa", srsa); srsa.sort();
const seenCue = new Map(); // size -> count dumped
const cueWanted = new Set([224, 240, 288, 432, 272, 256, 320, 352, 512, 656, 816]);
let stateDumped = 0, sfxvDumped = 0;
let out = "";
const hex = (buf, off, len) => { let s = ""; for (let o = 0; o < len; o += 16) s += "  +0x" + o.toString(16).padStart(3, "0") + " " + buf.subarray(off + o, off + o + 16).toString("hex") + "\n"; return s; };
for (const f of srsa) {
  const buf = fs.readFileSync(f);
  if (buf.toString("latin1", 0, 4) !== "ASRS" || buf.toString("latin1", 16, 20) !== "KTSR") continue;
  const end = 16 + buf.readUInt32LE(16 + 0x18);
  let at = 16 + 0x40;
  while (at + 8 <= end) {
    const type = buf.readUInt32BE(at), size = buf.readUInt32LE(at + 4);
    if (size < 8 || at + size > end) break;
    if (type === CUE && cueWanted.has(size) && !seenCue.has(size)) {
      seenCue.set(size, 1);
      out += "CUE " + path.basename(f) + " at 0x" + at.toString(16) + " size " + size + "\n" + hex(buf, at, size);
    } else if (type === STATE) {
      stateDumped++;
      out += "STATE " + path.basename(f) + " at 0x" + at.toString(16) + " size " + size + "\n" + hex(buf, at, Math.min(size, 512)) + (size > 512 ? "  ... (" + (size - 512) + " more bytes)\n" : "");
    } else if (type === SFXV && sfxvDumped < 3) {
      sfxvDumped++;
      out += "SFXV " + path.basename(f) + " at 0x" + at.toString(16) + " size " + size + "\n" + hex(buf, at, size);
    }
    at += size;
  }
}
fs.writeFileSync(path.join(outDir, "cs02-hexdumps.txt"), out);
console.log("wrote cs02-hexdumps.txt, cue sizes dumped:", [...seenCue.keys()].join(","), "states:", stateDumped, "sfxv:", sfxvDumped);
