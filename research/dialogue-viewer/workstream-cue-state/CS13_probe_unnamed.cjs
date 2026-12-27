// CS13_probe_unnamed.cjs - full dump of the unnamed config that repeats a sound id, plus
// family profile of configs with no same-bank sound.
const fs = require("fs");
const path = require("path");
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
function deobfuscate(bytes, seed) { const out = []; for (const b of bytes) { seed = (Math.imul(seed, 0x343FD) + 0x269EC3) >>> 0; const c = b ^ ((seed >>> 16) & 0xff); if (!c) break; out.push(c); } return Buffer.from(out); }
const SOUND = 0xC5CCCB70, CFG = 0xBD888C36;
const srsa = []; walk("<EXTRACTION_ROOT>/b6e28c40", ".srsa", srsa); srsa.sort();
const family = (n) => { const m = /^([A-Za-z]+)/.exec(n || ""); return m ? m[1] : "(none)"; };
const noLocalFam = new Map(); const namedFam = new Map();
const soundIdsGlobal = new Set();
const perBank = [];
for (const f of srsa) {
  const buf = fs.readFileSync(f);
  if (buf.toString("latin1", 0, 4) !== "ASRS" || buf.toString("latin1", 16, 20) !== "KTSR") continue;
  const base = 16, bank = path.basename(f), audioId = buf.readUInt32LE(base + 0x0c);
  const end = 16 + buf.readUInt32LE(base + 0x18);
  let at = base + 0x40;
  const localSounds = new Set();
  const cfgs = [];
  while (at + 8 <= end) {
    const type = buf.readUInt32BE(at), size = buf.readUInt32LE(at + 4);
    if (size < 8 || at + size > end) break;
    if (type === SOUND) { const id = buf.readUInt32LE(at + 8); localSounds.add(id); soundIdsGlobal.add(id); }
    else if (type === CFG) cfgs.push({ at, size });
    at += size;
  }
  for (const c of cfgs) {
    const id = buf.readUInt32LE(c.at + 8), flags = buf.readUInt32LE(c.at + 0x0c), nameOff = buf.readUInt32LE(c.at + 0x28);
    let name = "";
    if (nameOff && nameOff < c.size) name = ((flags & 0x200) ? deobfuscate(buf.subarray(c.at + nameOff, Math.min(c.at + c.size, c.at + nameOff + 255)), audioId) : buf.subarray(c.at + nameOff)).toString("utf8").split("\0")[0];
    if (localSounds.has(id)) { namedFam.set(family(name), (namedFam.get(family(name)) || 0) + 1); }
    else noLocalFam.set(family(name), (noLocalFam.get(family(name)) || 0) + 1);
    if (bank === "000036986aa0_fd858c86.srsa" && c.at === 124096) {
      console.log("record at 0x" + c.at.toString(16) + " size " + c.size + " id 0x" + id.toString(16) + " name " + JSON.stringify(name));
      for (let o = 0; o < c.size; o += 16) console.log("  +0x" + o.toString(16).padStart(4, "0") + " " + buf.subarray(c.at + o, c.at + Math.min(o + 16, c.size)).toString("hex"));
    }
  }
}
console.log("no-local families:", JSON.stringify([...noLocalFam.entries()].sort((a,b)=>b[1]-a[1]).slice(0, 25)));
console.log("matched families:", JSON.stringify([...namedFam.entries()].sort((a,b)=>b[1]-a[1]).slice(0, 25)));
console.log("global sound ids:", soundIdsGlobal.size);
