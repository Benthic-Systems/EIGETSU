// F03_bgm_detail.cjs - BGM sound descriptors: fields, stream links, track-number clues.
const fs = require("fs");
const path = require("path");
const core = require("<DIALOGUE_VIEWER>/arch-core.js");
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
function ktHash(text) { const bytes = Buffer.from(text, "utf8"); let h = 0, power = 31; for (const b of bytes) { const s = b > 127 ? b - 256 : b; h = (h + Math.imul(power, s)) >>> 0; power = Math.imul(power, 31) >>> 0; } return h >>> 0; }
// stream granules (D inventory)
const csv = fs.readFileSync("<RESEARCH_ROOT>/workstream-d/sound-streams.csv", "utf8").split(/\r?\n/).slice(1).filter(Boolean);
const streams = csv.map(l => { const f = l.split(","); return { bank: f[0], index: +f[2], channels: +f[9], granule: f[11] === "" ? null : +f[11], seconds: f[12] === "" ? null : +f[12] }; });
const byGranule = new Map(); for (const s of streams) if (s.granule) { const a = byGranule.get(s.granule) || []; a.push(s); byGranule.set(s.granule, a); }
// srsa walk
const srsa = []; walk("<EXTRACTION_ROOT>", ".srsa", srsa);
const records = new Map();
for (const f of srsa) {
  const buf = fs.readFileSync(f);
  if (buf.toString("latin1", 0, 4) !== "ASRS" || buf.toString("latin1", 16, 20) !== "KTSR") continue;
  const end = 16 + buf.readUInt32LE(16 + 0x18); let at = 16 + 0x40;
  while (at + 8 <= end) {
    const type = buf.readUInt32BE(at), size = buf.readUInt32LE(at + 4);
    if (size < 8 || at + size > end) break;
    if (type === 0xC5CCCB70) {
      const id = buf.readUInt32LE(at + 8);
      if (!records.has(id)) records.set(id, []);
      records.get(id).push({ bank: path.basename(f), size,
        f1c: buf.readUInt32LE(at + 0x1C), f20: buf.readUInt32LE(at + 0x20), f24: buf.readUInt32LE(at + 0x24),
        f30: buf.readUInt32LE(at + 0x30), f38: buf.readUInt32LE(at + 0x38), f40: buf.readUInt32LE(at + 0x40),
        f44: buf.readUInt32LE(at + 0x44), f48: buf.readUInt32LE(at + 0x48), f4c: buf.readUInt32LE(at + 0x4C), f68: buf.readUInt32LE(at + 0x68) });
    }
    at += size;
  }
}
const rows = [];
for (let n = 1; n <= 200; n++) {
  const name = "bgm" + String(n).padStart(3, "0");
  const id = ktHash(name);
  const recs = records.get(id);
  if (!recs) continue;
  for (const rec of recs) {
    const list = byGranule.get(rec.f4c);
    const stream = list && list.length === 1 ? list[0] : null;
    rows.push({ n, name, id: id.toString(16), bank: rec.bank, size: rec.size, fields: rec,
      stream: stream ? { bank: stream.bank, index: stream.index, seconds: stream.seconds, channels: stream.channels } : (list ? { ambiguous: list.length } : null),
      fieldEqualsN: Object.entries(rec).filter(([k, v]) => typeof v === "number" && v === n).map(([k]) => k) });
  }
}
// MV name variants vs movie ids
const p = core.parseArch(fs.readFileSync("<GAME_INSTALL>/ebc8c781/170b1e1e.bin"));
const mv = new Set();
for (const e of p.entries) { const t = core.parseTable(p.bytes, e); if (!t) continue; for (const s of t.strings) if (/^MV\d/.test(s)) mv.add(s); }
const movieIds = new Set(fs.readdirSync("<GAME_INSTALL>/ebc8c781").filter(n => /^[0-9a-f]{8}\.bin$/.test(n)).map(n => parseInt(n.slice(0, 8), 16)));
const variants = {
  full: s => s, lower: s => s.toLowerCase(), twoPart: s => s.split("_").slice(0, 2).join("_"),
  twoPartLower: s => s.split("_").slice(0, 2).join("_").toLowerCase(), noUnderscore: s => s.replace(/_/g, ""),
  firstPart: s => s.split("_")[0]
};
const variantCounts = {};
for (const [k, fn] of Object.entries(variants)) variantCounts[k] = [...mv].filter(s => movieIds.has(ktHash(fn(s)))).length;
fs.writeFileSync("<RESEARCH_ROOT>/workstream-f/bgm-detail.json", JSON.stringify({ bgmRows: rows, mvVariants: variantCounts }, null, 1));
console.log(JSON.stringify({ bgmEntries: rows.length, withUniqueStream: rows.filter(r => r.stream && !r.stream.ambiguous).length,
  seconds: rows.filter(r => r.stream && !r.stream.ambiguous).map(r => r.stream.seconds).slice(0, 20),
  fieldEqualsN: rows.filter(r => r.fieldEqualsN.length).slice(0, 10).map(r => ({ n: r.n, fields: r.fieldEqualsN })),
  mvVariants: variantCounts }, null, 1));
