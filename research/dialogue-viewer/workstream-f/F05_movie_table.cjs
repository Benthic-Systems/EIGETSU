// F05_movie_table.cjs - decode the full movie table region in 170b1e1e.bin payload.
const fs = require("fs");
const core = require("<DIALOGUE_VIEWER>/arch-core.js");
const p = core.parseArch(fs.readFileSync("<GAME_INSTALL>/ebc8c781/170b1e1e.bin"));
const movieIds = new Set(fs.readdirSync("<GAME_INSTALL>/ebc8c781").filter(n => /^[0-9a-f]{8}\.bin$/.test(n)).map(n => parseInt(n.slice(0, 8), 16)));
const view = new DataView(p.bytes.buffer, p.bytes.byteOffset, p.bytes.byteLength);
const positions = [];
for (let off = 0x20; off + 4 <= p.indexOffset; off += 4) { const v = view.getUint32(off, true); if (movieIds.has(v)) positions.push(off); }
positions.sort((a, b) => a - b);
const gaps = new Map(); for (let i = 1; i < positions.length; i++) { const g = positions[i] - positions[i - 1]; gaps.set(g, (gaps.get(g) || 0) + 1); }
const recs = positions.map(off => ({ off, id: view.getUint32(off, true), value: view.getUint32(off + 4, true) }));
const distinct = new Set(recs.map(r => r.value));
// runs of equal value
const runs = []; for (const r of recs) { const last = runs[runs.length - 1]; if (last && last.value === r.value) { last.n++; last.end = r.off; } else runs.push({ value: r.value, n: 1, start: r.off, end: r.off }); }
// monotonic?
let nondecreasing = 0; for (let i = 1; i < recs.length; i++) if (recs[i].value >= recs[i - 1].value) nondecreasing++;
// MV name mapping (two-part)
function ktHash(text) { const b = Buffer.from(text, "utf8"); let h = 0, power = 31; for (const x of b) { const s = x > 127 ? x - 256 : x; h = (h + Math.imul(power, s)) >>> 0; power = Math.imul(power, 31) >>> 0; } return h >>> 0; }
const mv2 = new Set(); for (const e of p.entries) { const t = core.parseTable(p.bytes, e); if (!t) continue; for (const s of t.strings) if (/^MV\d/.test(s)) mv2.add(s.split("_").slice(0, 2).join("_")); }
const idToName = new Map([...mv2].map(k => [ktHash(k), k]));
const named = recs.filter(r => idToName.has(r.id)).length;
// is value correlated with MV major (xx)?
const pairs = recs.filter(r => idToName.has(r.id)).map(r => { const m = /^MV(\d+)_(\d+)$/.exec(idToName.get(r.id)); return { major: +m[1], minor: +m[2], value: r.value }; });
const majorToValues = new Map(); for (const q of pairs) { if (!majorToValues.has(q.major)) majorToValues.set(q.major, new Set()); majorToValues.get(q.major).add(q.value); }
const majorSummary = [...majorToValues.entries()].sort((a, b) => a[0] - b[0]).map(([k, v]) => [k, v.size, Math.min(...v), Math.max(...v)]);
// region context
const start = positions[0], end = positions[positions.length - 1] + 8;
let hex = ""; for (let off = Math.max(0, start - 64); off < Math.min(p.indexOffset, end + 64); off += 16) hex += off.toString(16).padStart(9, "0") + " " + p.bytes.subarray(off, off + 16).toString("hex") + "\n";
const out = { positions: positions.length, first: positions[0], last: positions[positions.length - 1], span: end - start, gaps: [...gaps.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8),
  distinctValues: distinct.size, minValue: Math.min(...recs.map(r => r.value)), maxValue: Math.max(...recs.map(r => r.value)), nondecreasingSteps: nondecreasing, steps: recs.length - 1,
  runs: runs.length, runSizes: [...new Set(runs.map(r => r.n))].slice(0, 20), firstRuns: runs.slice(0, 20), namedRecords: named, majorSummary, records: recs.map(r => ({ off: r.off, id: r.id.toString(16), value: r.value, mv: idToName.get(r.id) || null })), hex };
fs.writeFileSync("<RESEARCH_ROOT>/workstream-f/movie-table.json", JSON.stringify(out, null, 1));
console.log(JSON.stringify({ ...out, records: out.records.slice(0, 8), hex: undefined }, null, 1));
