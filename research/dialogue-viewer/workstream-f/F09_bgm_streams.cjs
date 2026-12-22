// F09_bgm_streams.cjs - BGM streams, bank/family organisation, direct-vs-sample agreement.
const fs = require("fs");
const core = require("<DIALOGUE_VIEWER>/arch-core.js");
const p = core.parseArch(fs.readFileSync("<GAME_INSTALL>/ebc8c781/170b1e1e.bin"));
const rows = fs.readFileSync("<RESEARCH_ROOT>/workstream-f/stream-ids.csv", "utf8").split(/\r?\n/).slice(1).filter(Boolean).map(l => { const f = l.split(","); return { bank: f[0], index: +f[1], offset: +f[2], eventId: parseInt(f[3], 16), family: f[4], idString: f[5], oggSize: +f[6], blockSize: +f[7], granule: f[8] === "" ? null : +f[8], seconds: f[9] === "" ? null : +f[9], channels: f[10] === "" ? null : +f[10] }; });
const bgm = rows.filter(r => r.family === "bgm").map(r => ({ n: +r.idString.slice(3), name: r.idString, bank: r.bank, index: r.index, seconds: r.seconds, channels: r.channels, granule: r.granule }));
const bankFamilies = new Map();
for (const r of rows) { if (!bankFamilies.has(r.bank)) bankFamilies.set(r.bank, new Map()); const m = bankFamilies.get(r.bank); m.set(r.family, (m.get(r.family) || 0) + 1); }
const bankSummary = [...bankFamilies.entries()].map(([b, m]) => [b, [...m.entries()].sort((a, c) => c[1] - a[1])]).sort((a, c) => c[1][0][1] - a[1][0][1]);
// agreement direct (by stream event id) vs sample-count link
const lines = fs.readFileSync("<RESEARCH_ROOT>/workstream-d/links-tev.csv", "utf8").split(/\r?\n/).slice(1).filter(Boolean).map(l => { const f = l.split(","); return { line: +f[0], bank: f[7], stream: f[8] }; });
const tevIndex = new Map(); core.parseTable(p.bytes, p.entries[22458]).strings.forEach((s, i) => { if (s && s !== "0") { const h = (() => { const b = Buffer.from(s, "utf8"); let h = 0, power = 31; for (const x of b) { const q = x > 127 ? x - 256 : x; h = (h + Math.imul(power, q)) >>> 0; power = Math.imul(power, 31) >>> 0; } return h >>> 0; })(); if (!tevIndex.has(h)) tevIndex.set(h, i); } });
const directByLine = new Map(); for (const r of rows) if (r.family === "TEV") { const line = tevIndex.get(r.eventId); if (line !== undefined) { if (!directByLine.has(line)) directByLine.set(line, []); directByLine.get(line).push(r); } }
let both = 0, sameStream = 0, sameBank = 0, different = 0; const diffExamples = [];
for (const l of lines) { const d = directByLine.get(l.line); if (!d || !l.bank) continue; both++; if (d.some(x => x.bank === l.bank && String(x.index) === l.stream)) sameStream++; else if (d.some(x => x.bank === l.bank)) sameBank++; else { different++; if (diffExamples.length < 5) diffExamples.push({ line: l.line, sample: l.bank + "#" + l.stream, direct: d.map(x => x.bank + "#" + x.index) }); } }
// measure one stream: is its oggSize = 32 + KOVS blockSize?
const oggArithmetic = rows.filter(r => r.oggSize && r.blockSize).map(r => r.oggSize - r.blockSize);
const oggArithmeticTally = new Map(); for (const x of oggArithmetic) oggArithmeticTally.set(x, (oggArithmeticTally.get(x) || 0) + 1);
const out = { streams: rows.length, bgmStreams: bgm.length, bgm: bgm.slice(0, 120), bankSummary: bankSummary.slice(0, 20),
  directVsSample: { linesWithBoth: both, sameStream, sameBank, different, diffExamples },
  oggSizeMinusBlockSize: [...oggArithmeticTally.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5) };
fs.writeFileSync("<RESEARCH_ROOT>/workstream-f/bgm-streams.json", JSON.stringify(out, null, 1));
console.log(JSON.stringify({ ...out, bgm: out.bgm.slice(0, 12), bankSummary: out.bankSummary.slice(0, 12) }, null, 1));
