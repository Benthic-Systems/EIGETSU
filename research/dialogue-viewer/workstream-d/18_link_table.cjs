// 18_link_table.cjs - join dialogue lines -> sound descriptor -> Ogg stream, then test groupers.
const fs = require("fs");
const path = require("path");
const core = require("<DIALOGUE_VIEWER>/arch-core.js");
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
function ktHash(text) { const bytes = Buffer.from(text, "utf8"); let h = 0, power = 31; for (const b of bytes) { const s = b > 127 ? b - 256 : b; h = (h + Math.imul(power, s)) >>> 0; power = Math.imul(power, 31) >>> 0; } return h >>> 0; }
// stream table
const csv = fs.readFileSync("<RESEARCH_ROOT>/workstream-d/sound-streams.csv", "utf8").split(/\r?\n/).slice(1).filter(Boolean);
const streams = csv.map(l => { const f = l.split(","); return { bank: f[0], index: +f[2], blockSize: +f[3], channels: +f[9], granule: f[11] === "" ? null : +f[11], seconds: f[12] === "" ? null : +f[12] }; });
const byGranule = new Map(); for (const s of streams) if (s.granule) { const a = byGranule.get(s.granule) || []; a.push(s); byGranule.set(s.granule, a); }
// descriptors
const srsa = []; walk("<EXTRACTION_ROOT>", ".srsa", srsa);
const desc = new Map();
for (const f of srsa) {
  const buf = fs.readFileSync(f);
  if (buf.toString("latin1", 0, 4) !== "ASRS" || buf.toString("latin1", 16, 20) !== "KTSR") continue;
  const end = 16 + buf.readUInt32LE(16 + 0x18);
  let at = 16 + 0x40;
  while (at + 8 <= end) {
    const type = buf.readUInt32BE(at), size = buf.readUInt32LE(at + 4);
    if (size < 8 || at + size > end) break;
    if (type === 0xC5CCCB70 && size >= 112) {
      desc.set(buf.readUInt32LE(at + 8), { size, f1c: buf.readUInt32LE(at + 0x1C), f20: buf.readUInt32LE(at + 0x20), f24: buf.readUInt32LE(at + 0x24),
        f30: buf.readUInt32LE(at + 0x30), f38: buf.readUInt32LE(at + 0x38), f40: buf.readUInt32LE(at + 0x40), f44: buf.readUInt32LE(at + 0x44),
        f48: buf.readUInt32LE(at + 0x48), f4c: buf.readUInt32LE(at + 0x4C), f68: buf.readUInt32LE(at + 0x68) });
    }
    at += size;
  }
}
// dialogue group 20077
const b = fs.readFileSync("<GAME_INSTALL>/ebc8c781/170b1e1e.bin");
const p = core.parseArch(b);
const t = core.parseTable(p.bytes, p.entries[20077]);
const ja = core.parseTable(p.bytes, p.entries[20078]).strings;
const rows = [];
for (let i = 0; i < t.count; i++) {
  const rec = t.records[i];
  const id = (() => { for (const s of core.parseTable(p.bytes, p.entries[22458]).strings) {} return null; })();
  rows.push({ line: i, w0: rec[0] >>> 0, w2: rec[2] >>> 0, w3: rec[3] >>> 0, w4: rec[4] >>> 0, w5: rec[5] >>> 0, text: ja[i] || "" });
}
// TEV ids by line
const tev = core.parseTable(p.bytes, p.entries[22458]).strings;
for (const r of rows) r.tev = tev[r.line];
// link by unique granule
for (const r of rows) {
  const d = desc.get(r.w2);
  r.f1c = d ? d.f1c : null; r.f20 = d ? d.f20 : null; r.f24 = d ? d.f24 : null; r.f68 = d ? d.f68 : null;
  const list = d ? byGranule.get(d.f4c) : null;
  if (list && list.length === 1) { r.bank = list[0].bank; r.stream = list[0].index; r.seconds = list[0].seconds; r.granule = list[0].granule; }
}
const linked = rows.filter(r => r.bank);
// text length vs duration correlation
function pearson(xs, ys) { const n = xs.length; const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n; let sxy = 0, sxx = 0, syy = 0; for (let i = 0; i < n; i++) { const dx = xs[i] - mx, dy = ys[i] - my; sxy += dx * dy; sxx += dx * dx; syy += dy * dy; } return sxy / Math.sqrt(sxx * syy); }
const pairs = linked.filter(r => r.text.trim() && r.seconds);
const corr = pearson(pairs.map(r => [...r.text].length), pairs.map(r => r.seconds));
// shuffled control
let seed = 12345; const rnd = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296;
const shuffled = pairs.map(r => r.seconds).slice(); for (let i = shuffled.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]; }
const corrShuffled = pearson(pairs.map(r => [...r.text].length), shuffled);
// purity of a grouper toward bank
function purity(keyFn, targetFn, subset) { const groups = new Map(); for (const r of subset) { const k = keyFn(r), v = targetFn(r); if (k === null || v === null) continue; let g = groups.get(k); if (!g) { g = new Map(); groups.set(k, g); } g.set(v, (g.get(v) || 0) + 1); } let correct = 0, total = 0; for (const g of groups.values()) { const max = Math.max(...g.values()); correct += max; total += [...g.values()].reduce((a, b) => a + b, 0); } return { groups: groups.size, purity: total ? correct / total : null, total }; }
const bankOf = r => r.bank ?? null;
const f1cOf = r => r.f1c ?? null;
const groupers = {
  "w0.hi": r => r.w0 >>> 16, "w0.lo": r => r.w0 & 0xffff,
  "w3.hi": r => r.w3 >>> 16, "w3.lo": r => r.w3 & 0xffff,
  "w4.hi": r => r.w4 >>> 16, "w5.hi": r => r.w5 >>> 16, "w5.lo": r => r.w5 & 0xffff,
  "TEV block (TEVxx_yy)": r => r.tev ? r.tev.slice(0, 8) : null,
  "TEV major (TEVxx)": r => r.tev ? r.tev.slice(0, 5) : null
};
const grouperStats = {};
for (const [name, fn] of Object.entries(groupers)) grouperStats[name] = { toBank: purity(fn, bankOf, linked), toF1c: purity(fn, f1cOf, linked) };
// bank <-> f1c
const bankF1c = purity(bankOf, f1cOf, linked);
const f1cBank = purity(f1cOf, bankOf, linked);
const out = { linkedLines: linked.length, totalLines: rows.length, pairsWithTextAndDuration: pairs.length, corrCharsSeconds: corr, corrShuffled, bankF1c, f1cBank, grouperStats,
  f1cDistinct: new Set(linked.map(r => r.f1c)).size, bankDistinct: new Set(linked.map(r => r.bank)).size };
fs.writeFileSync("<RESEARCH_ROOT>/workstream-d/link-analysis.json", JSON.stringify(out, null, 1));
fs.writeFileSync("<RESEARCH_ROOT>/workstream-d/links-tev.csv",
  "line,tev,w0,w2,w3,w4,w5,bank,stream,granule,seconds,chars,text\n" +
  rows.map(r => [r.line, r.tev, r.w0, r.w2, r.w3, r.w4, r.w5, r.bank || "", r.stream ?? "", r.granule ?? "", r.seconds ?? "", [...r.text].length, JSON.stringify(r.text.slice(0, 30))].join(",")).join("\n"));
console.log(JSON.stringify(out, null, 1));
