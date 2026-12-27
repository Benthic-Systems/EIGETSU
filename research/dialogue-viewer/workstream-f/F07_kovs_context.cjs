// F07_kovs_context.cjs - locate event-ID hashes inside .file banks and dump their context.
const fs = require("fs");
const core = require("<DIALOGUE_VIEWER>/arch-core.js");
function ktHash(text) { const b = Buffer.from(text, "utf8"); let h = 0, power = 31; for (const x of b) { const s = x > 127 ? x - 256 : x; h = (h + Math.imul(power, s)) >>> 0; power = Math.imul(power, 31) >>> 0; } return h >>> 0; }
const p = core.parseArch(fs.readFileSync("<GAME_INSTALL>/ebc8c781/170b1e1e.bin"));
const strtg = new Set(core.parseTable(p.bytes, p.entries[22513]).strings.filter(s => s && s !== "0").map(ktHash));
const scv = new Set(core.parseTable(p.bytes, p.entries[22472]).strings.filter(s => s && s !== "0").map(ktHash));
let out = "";
for (const [bankName, set, label] of [["0x590f6c1f.file", strtg, "STRTG"], ["0xc955745d.file", scv, "SCV"]]) {
  const buf = fs.readFileSync("<GAME_INSTALL>/b6e28c40/data/" + bankName);
  out += "=== " + bankName + " (" + label + ")\n";
  // aligned scan
  const hits = [];
  for (let off = 0; off + 4 <= buf.length; off += 4) if (set.has(buf.readUInt32LE(off))) hits.push(off);
  out += "aligned hits: " + hits.length + "\n";
  for (const off of hits.slice(0, 4)) {
    out += "--- hit at 0x" + off.toString(16) + "\n";
    const start = Math.max(0, off - 32);
    for (let o = start; o < Math.min(buf.length, off + 48); o += 16) out += "  " + o.toString(16).padStart(8, "0") + " " + buf.subarray(o, o + 16).toString("hex") + "\n";
  }
  // KOVS headers
  const base = (() => { const span = Number(buf.readBigUInt64LE(8)), packed = Number(buf.readBigUInt64LE(16)); const payload = span - packed; return payload + 16; })();
  const end = base + buf.readUInt32LE(base + 0x18);
  let at = base + 0x60, index = 0, headerHits = new Map();
  while (at + 32 <= end) {
    let kovs = -1;
    for (let i = at; i + 32 <= Math.min(end, at + 256); i++) if (buf.toString("latin1", i, i + 4) === "KOVS") { kovs = i; break; }
    if (kovs < 0) break;
    const blockSize = buf.readUInt32LE(kovs + 4);
    if (blockSize < 27 || kovs + 32 + blockSize > end) break;
    for (let w = 0; w < 8; w++) { const v = buf.readUInt32LE(kovs + w * 4); if (set.has(v)) headerHits.set(w * 4, (headerHits.get(w * 4) || 0) + 1); }
    index++;
    at = kovs + 32 + blockSize;
  }
  out += "KOVS blocks: " + index + " header hits by offset: " + JSON.stringify([...headerHits.entries()]) + "\n\n";
}
fs.writeFileSync("<RESEARCH_ROOT>/workstream-f/kovs-context.txt", out, "utf8");
console.log(out.split("\n").slice(0, 60).join("\n"));
