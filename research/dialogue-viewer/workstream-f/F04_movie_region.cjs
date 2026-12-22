// F04_movie_region.cjs - the movie-id record region inside 170b1e1e.bin's payload.
const fs = require("fs");
const core = require("<DIALOGUE_VIEWER>/arch-core.js");
const p = core.parseArch(fs.readFileSync("<GAME_INSTALL>/ebc8c781/170b1e1e.bin"));
const movieIds = new Set(fs.readdirSync("<GAME_INSTALL>/ebc8c781").filter(n => /^[0-9a-f]{8}\.bin$/.test(n)).map(n => parseInt(n.slice(0, 8), 16)));
const bytes = p.bytes;
const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
// find every aligned u32 that is a movie id, skipping the 32-byte header and index
const positions = [];
for (let off = 0x20; off + 4 <= p.indexOffset; off += 4) { const v = view.getUint32(off, true); if (movieIds.has(v)) positions.push(off); }
// cluster positions with gaps <= 16
const clusters = [];
for (const pos of positions) { const c = clusters[clusters.length - 1]; if (c && pos - c.end <= 16) { c.end = pos; c.n++; } else clusters.push({ start: pos, end: pos, n: 1 }); }
// analyse the biggest cluster
clusters.sort((a, b) => b.n - a.n);
const big = clusters[0];
const records = [];
for (let off = big.start; off + 8 <= big.end + 8; off += 8) {
  const id = view.getUint32(off, true), value = view.getUint32(off + 4, true);
  if (!movieIds.has(id)) break;
  records.push({ off, id, value });
}
// context dump around the first and last record
function hex(start, len) { let s = ""; for (let i = 0; i < len; i += 16) s += (start + i).toString(16).padStart(9, "0") + " " + bytes.subarray(start + i, start + i + 16).toString("hex") + "\n"; return s; }
const values = records.map(r => r.value);
const distinct = new Set(values);
// MV two-part names
const mv2 = new Map();
for (const e of p.entries) { const t = core.parseTable(p.bytes, e); if (!t) continue; for (const s of t.strings) if (/^MV\d/.test(s)) { const k = s.split("_").slice(0, 2).join("_"); mv2.set(k, (mv2.get(k) || 0) + 1); } }
function ktHash(text) { const b = Buffer.from(text, "utf8"); let h = 0, power = 31; for (const x of b) { const s = x > 127 ? x - 256 : x; h = (h + Math.imul(power, s)) >>> 0; power = Math.imul(power, 31) >>> 0; } return h >>> 0; }
const nameToId = new Map([...mv2.keys()].map(k => [ktHash(k), k]));
const named = records.filter(r => nameToId.has(r.id));
// is value related to the MV scene number?
const rel = records.filter(r => nameToId.has(r.id)).slice(0, 30).map(r => ({ mv: nameToId.get(r.id), value: r.value }));
const out = { movieIds: movieIds.size, positions: positions.length, clusters: clusters.slice(0, 5), bigCluster: { start: big.start, end: big.end, n: big.n }, records: records.length,
  distinctValues: distinct.size, valuesMinMax: [Math.min(...values), Math.max(...values)], firstRecords: records.slice(0, 10), lastRecords: records.slice(-5),
  namedRecords: named.length, relSamples: rel,
  valueRuns: (() => { const runs = []; for (const r of records) { const last = runs[runs.length - 1]; if (last && last.value === r.value) last.n++; else runs.push({ value: r.value, n: 1 }); } return runs.slice(0, 30); })(),
  hexFirst: hex(Math.max(0, big.start - 32), 96), hexLast: hex(big.end - 32, 96) };
fs.writeFileSync("<RESEARCH_ROOT>/workstream-f/movie-region.json", JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
