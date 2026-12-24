// 14_descriptor_multiplicity.cjs - how ambiguous is the descriptor -> stream link?
const fs = require("fs");
const path = require("path");
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
const csv = fs.readFileSync("<RESEARCH_ROOT>/workstream-d/sound-streams.csv", "utf8").split(/\r?\n/).slice(1).filter(Boolean);
const streams = csv.map(l => { const f = l.split(","); return { bank: f[0], index: +f[2], granule: f[11] === "" ? null : +f[11] }; });
const byGranule = new Map(); for (const s of streams) if (s.granule) { const a = byGranule.get(s.granule) || []; a.push(s); byGranule.set(s.granule, a); }
const srsa = []; walk("<EXTRACTION_ROOT>", ".srsa", srsa);
const descByCount = new Map(); let n = 0;
for (const f of srsa) {
  const buf = fs.readFileSync(f);
  if (buf.toString("latin1", 0, 4) !== "ASRS" || buf.toString("latin1", 16, 20) !== "KTSR") continue;
  const end = 16 + buf.readUInt32LE(16 + 0x18);
  let at = 16 + 0x40;
  while (at + 8 <= end) {
    const type = buf.readUInt32BE(at), size = buf.readUInt32LE(at + 4);
    if (size < 8 || at + size > end) break;
    if (type === 0xC5CCCB70 && size >= 0x50 && buf.readUInt32LE(at + 0x48) === 48000) {
      const c = buf.readUInt32LE(at + 0x4C); n++;
      descByCount.set(c, (descByCount.get(c) || 0) + 1);
    }
    at += size;
  }
}
const matchedCounts = [...descByCount.keys()].filter(c => byGranule.has(c));
const multi = matchedCounts.map(c => ({ count: c, descriptors: descByCount.get(c), streams: byGranule.get(c).length }));
const hist = new Map();
for (const m of multi) { const k = "d" + m.descriptors + "/s" + m.streams; hist.set(k, (hist.get(k) || 0) + 1); }
let uniqueStreamLinks = 0, ambiguous = 0;
for (const m of multi) { if (m.streams === 1) uniqueStreamLinks += m.descriptors; else ambiguous += m.descriptors; }
const out = { descriptors48k: n, distinctCounts: descByCount.size, matchedCounts: matchedCounts.length,
  streamsTotal: streams.length, streamsMatched: new Set(multi.map(m => byGranule.get(m.count)[0]).size) === 0 ? 0 : [...new Set(multi.flatMap(m => byGranule.get(m.count).map(s => s.bank + "#" + s.index)))].length,
  descriptorsInUniqueStreamLinks: uniqueStreamLinks, descriptorsAmbiguous: ambiguous,
  shapeHistogram: [...hist.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12),
  examplesMulti: multi.filter(m => m.streams > 1).slice(0, 8) };
fs.writeFileSync("<RESEARCH_ROOT>/workstream-d/descriptor-multiplicity.json", JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
