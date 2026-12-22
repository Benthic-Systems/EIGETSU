// 13_descriptor_link.cjs - test whether .srsa sound descriptors reference .file Ogg streams.
const fs = require("fs");
const path = require("path");
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
// stream table from the earlier inventory
const csv = fs.readFileSync("<RESEARCH_ROOT>/workstream-d/sound-streams.csv", "utf8").split(/\r?\n/).slice(1).filter(Boolean);
const streams = csv.map(l => { const f = l.split(","); return { bank: f[0], index: +f[2], blockSize: +f[3], pages: +f[4], channels: +f[9], sampleRate: +f[10], granule: f[11] === "" ? null : +f[11], seconds: f[12] === "" ? null : +f[12] }; });
const granuleSet = new Set(streams.map(s => s.granule).filter(x => x));
const blockSizeSet = new Set(streams.map(s => s.blockSize));
const byGranule = new Map(); for (const s of streams) if (s.granule) { const a = byGranule.get(s.granule) || []; a.push(s); byGranule.set(s.granule, a); }

const srsa = []; walk("<EXTRACTION_ROOT>", ".srsa", srsa);
const rateTally = new Map(), sizeTally = new Map();
let descriptors = 0, withRate = 0, countFieldMatchesGranule = 0, blockSizeMatches = 0, matchedIds = new Set();
const examples = [];
let tevLines = 0, tevWithGranule = 0;
// TEV id set for context
function ktHash(text) { const bytes = Buffer.from(text, "utf8"); let h = 0, power = 31; for (const b of bytes) { const s = b > 127 ? b - 256 : b; h = (h + Math.imul(power, s)) >>> 0; power = Math.imul(power, 31) >>> 0; } return h >>> 0; }
const core = require("<DIALOGUE_VIEWER>/arch-core.js");
const b = fs.readFileSync("<GAME_INSTALL>/ebc8c781/170b1e1e.bin");
const p = core.parseArch(b);
const tev = new Set(core.parseTable(p.bytes, p.entries[22458]).strings.filter(s => s && s !== "0").map(ktHash));
for (const f of srsa) {
  const buf = fs.readFileSync(f);
  if (buf.toString("latin1", 0, 4) !== "ASRS" || buf.toString("latin1", 16, 20) !== "KTSR") continue;
  const end = 16 + buf.readUInt32LE(16 + 0x18);
  let at = 16 + 0x40;
  while (at + 8 <= end) {
    const type = buf.readUInt32BE(at), size = buf.readUInt32LE(at + 4);
    if (size < 8 || at + size > end) break;
    if (type === 0xC5CCCB70) {
      descriptors++;
      sizeTally.set(size, (sizeTally.get(size) || 0) + 1);
      if (size >= 0x50) {
        const id = buf.readUInt32LE(at + 8);
        const rate = buf.readUInt32LE(at + 0x48);
        rateTally.set(rate, (rateTally.get(rate) || 0) + 1);
        if (rate === 48000) withRate++;
        const count = buf.readUInt32LE(at + 0x4C);
        if (granuleSet.has(count)) { countFieldMatchesGranule++; matchedIds.add(id);
          if (examples.length < 10 && byGranule.has(count)) { const s = byGranule.get(count)[0]; examples.push({ id: id.toString(16), count, stream: s.bank + "#" + s.index, seconds: s.seconds, channels: s.channels }); } }
        if (blockSizeSet.has(count)) blockSizeMatches++;
        if (tev.has(id)) { tevLines++; if (granuleSet.has(count)) tevWithGranule++; }
      }
    }
    at += size;
  }
}
const top = m => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
const out = { streams: streams.length, descriptors, withRate48000: withRate, rateTally: top(rateTally).slice(0, 5), countFieldMatchesGranule, distinctMatchedIds: matchedIds.size, blockSizeMatches, tevMatchedIds: tevLines, tevWithGranule, examples, sizeTally: top(sizeTally) };
fs.writeFileSync("<RESEARCH_ROOT>/workstream-d/descriptor-link.json", JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
