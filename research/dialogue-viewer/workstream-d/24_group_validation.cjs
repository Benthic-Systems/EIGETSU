// 24_group_validation.cjs - link validation and voicing cross-tabs for all 24-byte groups.
const fs = require("fs");
const path = require("path");
const core = require("<DIALOGUE_VIEWER>/arch-core.js");
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
function ktHash(text) { const bytes = Buffer.from(text, "utf8"); let h = 0, power = 31; for (const b of bytes) { const s = b > 127 ? b - 256 : b; h = (h + Math.imul(power, s)) >>> 0; power = Math.imul(power, 31) >>> 0; } return h >>> 0; }
const csv = fs.readFileSync("<RESEARCH_ROOT>/workstream-d/sound-streams.csv", "utf8").split(/\r?\n/).slice(1).filter(Boolean);
const streams = csv.map(l => { const f = l.split(","); return { bank: f[0], index: +f[2], channels: +f[9], granule: f[11] === "" ? null : +f[11], seconds: f[12] === "" ? null : +f[12] }; });
const byGranule = new Map(); for (const s of streams) if (s.granule) { const a = byGranule.get(s.granule) || []; a.push(s); byGranule.set(s.granule, a); }
const srsa = []; walk("<EXTRACTION_ROOT>", ".srsa", srsa);
const desc = new Map();
for (const f of srsa) {
  const buf = fs.readFileSync(f);
  if (buf.toString("latin1", 0, 4) !== "ASRS" || buf.toString("latin1", 16, 20) !== "KTSR") continue;
  const end = 16 + buf.readUInt32LE(16 + 0x18); let at = 16 + 0x40;
  while (at + 8 <= end) {
    const type = buf.readUInt32BE(at), size = buf.readUInt32LE(at + 4);
    if (size < 8 || at + size > end) break;
    if (type === 0xC5CCCB70 && size >= 0x50) desc.set(buf.readUInt32LE(at + 8), { f1c: buf.readUInt32LE(at + 0x1C), f4c: buf.readUInt32LE(at + 0x4C) });
    at += size;
  }
}
const b = fs.readFileSync("<GAME_INSTALL>/ebc8c781/170b1e1e.bin");
const p = core.parseArch(b);
function pearson(xs, ys) { const n = xs.length; const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n; let sxy = 0, sxx = 0, syy = 0; for (let i = 0; i < n; i++) { const dx = xs[i] - mx, dy = ys[i] - my; sxy += dx * dy; sxx += dx * dx; syy += dy * dy; } return sxy / Math.sqrt(sxx * syy); }
let seed = 7; const rnd = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296;
const groups = [[20077, "TEV", 22458], [21470, "SCV", 22472], [22241, "STRTG", 22513], [19436, "ADV", 22424]];
const out = [];
for (const [g, label, listAt] of groups) {
  const t = core.parseTable(p.bytes, p.entries[g]);
  const ja = core.parseTable(p.bytes, p.entries[g + 1]).strings;
  const ids = core.parseTable(p.bytes, p.entries[listAt]).strings;
  const r = { group: g, label, lines: t.count, linked: 0, id0: 0, textEmpty: 0, soundNoText: 0,
    textNoSound: [], textNoSoundTotal: 0, emptyNoSoundWithId: 0, zeroIdNoSound: 0, zeroIdWithSound: 0, banks: new Set(), packages: new Set() };
  const xs = [], ys = [];
  for (let i = 0; i < t.count; i++) {
    const id = ids[i]; const text = (ja[i] || "").trim();
    const d = id && id !== "0" ? desc.get(ktHash(id)) : null;
    const list = d ? byGranule.get(d.f4c) : null;
    const stream = list && list.length === 1 ? list[0] : null;
    if (stream) { r.linked++; r.banks.add(stream.bank); r.packages.add(d.f1c); if (text && stream.seconds) { xs.push([...text].length); ys.push(stream.seconds); } }
    if (!id || id === "0") { r.id0++; if (d) r.zeroIdWithSound++; else r.zeroIdNoSound++; }
    if (!text) { r.textEmpty++; if (d) r.soundNoText++; else if (id && id !== "0") r.emptyNoSoundWithId++; }
    if (text && !d) { r.textNoSoundTotal++; if (r.textNoSound.length < 12) r.textNoSound.push({ line: i, id, ja: text.slice(0, 50), en: (core.parseTable(p.bytes, p.entries[g + 1]).strings[i] || "").slice(0, 50) }); }
  }
  const corr = xs.length > 2 ? pearson(xs, ys) : null;
  const shuffled = ys.slice(); for (let i = shuffled.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]; }
  const corrShuffled = xs.length > 2 ? pearson(xs, shuffled) : null;
  out.push({ ...r, textNoSoundExamples: r.textNoSound,
    banks: r.banks.size, packages: r.packages.size, corrCharsSeconds: corr, corrShuffled });
}
fs.writeFileSync("<RESEARCH_ROOT>/workstream-d/group-validation.json", JSON.stringify(out, null, 1));
console.log(JSON.stringify(out.map(o => ({ group: o.group, label: o.label, lines: o.lines, linked: o.linked, corrCharsSeconds: o.corrCharsSeconds && o.corrCharsSeconds.toFixed(3), corrShuffled: o.corrShuffled && o.corrShuffled.toFixed(3), textNoSound: o.textNoSoundExamples.length, id0: o.id0, textEmpty: o.textEmpty, soundNoText: o.soundNoText, emptyNoSoundWithId: o.emptyNoSoundWithId, zeroIdNoSound: o.zeroIdNoSound, zeroIdWithSound: o.zeroIdWithSound, banks: o.banks, packages: o.packages })), null, 1));
