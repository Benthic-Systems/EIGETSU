// 28_all_groups.cjs - voice-link validation for every five-member group with a companion ID list.
const fs = require("fs");
const path = require("path");
const core = require("<DIALOGUE_VIEWER>/arch-core.js");
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
function ktHash(text) { const bytes = Buffer.from(text, "utf8"); let h = 0, power = 31; for (const b of bytes) { const s = b > 127 ? b - 256 : b; h = (h + Math.imul(power, s)) >>> 0; power = Math.imul(power, 31) >>> 0; } return h >>> 0; }
const csv = fs.readFileSync("<RESEARCH_ROOT>/workstream-d/sound-streams.csv", "utf8").split(/\r?\n/).slice(1).filter(Boolean);
const streams = csv.map(l => { const f = l.split(","); return { bank: f[0], index: +f[2], granule: f[11] === "" ? null : +f[11], seconds: f[12] === "" ? null : +f[12] }; });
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
    if (type === 0xC5CCCB70 && size >= 0x50) desc.set(buf.readUInt32LE(at + 8), { f4c: buf.readUInt32LE(at + 0x4C) });
    at += size;
  }
}
const p = core.parseArch(fs.readFileSync("<GAME_INSTALL>/ebc8c781/170b1e1e.bin"));
const PAIRS = [[19436, 22424, "ADV"], [20077, 22458, "TEV"], [21236, 22467, "SP"], [21470, 22472, "SCV"], [21505, 22477, "SIVA"], [21510, 22482, "SIVCN"], [21515, 22487, "SIV"], [21520, 22492, "SIVE"], [21525, 22497, "SIVM"], [21530, 22502, "SIVSM"], [21535, 22507, "SIVVC"], [22241, 22513, "STRTG"]];
function pearson(xs, ys) { const n = xs.length; if (!n) return null; const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n; let sxy = 0, sxx = 0, syy = 0; for (let i = 0; i < n; i++) { const dx = xs[i] - mx, dy = ys[i] - my; sxy += dx * dy; sxx += dx * dx; syy += dy * dy; } return sxy / Math.sqrt(sxx * syy); }
const out = [];
for (const [g, listAt, label] of PAIRS) {
  const t = core.parseTable(p.bytes, p.entries[g]);
  const ja = core.parseTable(p.bytes, p.entries[g]).strings;
  const ids = core.parseTable(p.bytes, p.entries[listAt]).strings;
  const idWord = t.pointerWords[0] + 1;
  let linked = 0, textNoSound = 0, emptyWithSound = 0, zeroId = 0;
  const xs = [], ys = [];
  for (let i = 0; i < t.count; i++) {
    const id = ids[i]; const text = (ja[i] || "").trim();
    if (!id || id === "0") zeroId++;
    const d = id && id !== "0" ? desc.get(ktHash(id)) : null;
    const list = d ? byGranule.get(d.f4c) : null;
    const stream = list && list.length === 1 ? list[0] : null;
    if (stream) { linked++; if (text && stream.seconds) { xs.push([...text].length); ys.push(stream.seconds); } if (!text) emptyWithSound++; }
    if (text && !d) textNoSound++;
  }
  out.push({ group: g, list: label, lines: t.count, idWord, zeroId, linked, textNoSound, emptyWithSound, corr: xs.length > 2 ? +pearson(xs, ys).toFixed(3) : null, pairs: xs.length });
}
fs.writeFileSync("<RESEARCH_ROOT>/workstream-d/all-groups.json", JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
