// P1-05: do STRTG records reference each other? Order tests + field-as-hash/index tests.
"use strict";
const fs = require("fs");
const path = require("path");
const { load } = require("../workstream-c/lib.cjs");
const OUT = path.join(__dirname, "P1-05-references.json");
const FILE = "<GAME_INSTALL>/b6e28c40/data/0x590f6c1f.file";
const MAGIC = 0x15f4d409;
const d = load();
const hashToId = new Map();
for (const [h, ev] of d.events) hashToId.set(h >>> 0, ev.id);
const strtg = [...d.events.entries()].filter(([, ev]) => ev.id.startsWith("STRTG")).map(([h, ev]) => ({ hash: h >>> 0, id: ev.id, row: ev.refs[0][1] }));
strtg.sort((a, b) => a.id.localeCompare(b.id));
const strtgHashes = new Set(strtg.map(s => s.hash));

const buf = fs.readFileSync(FILE);
const u32 = new Uint32Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 4));
const len = buf.length;

// rebuild streams
const streams = []; let pos = 136;
while (pos < len - 31 && u32[pos / 4] === MAGIC) {
  const w = pos / 4;
  streams.push({ off: pos, size: u32[w + 1], eventId: u32[w + 2], oggSize: u32[w + 4], blockSize: u32[w + 9], sub: [u32[w + 10], u32[w + 11], u32[w + 12], u32[w + 13], u32[w + 14], u32[w + 15]] });
  pos += u32[w + 1];
}

// a) where does every STRTG hash occur? header eventId vs elsewhere
let header = 0, elsewhere = 0; const elsewherePos = [];
for (let i = 2; i < u32.length; i++) {
  if (!strtgHashes.has(u32[i])) continue;
  if (u32[i - 2] === MAGIC && u32[i + 1] === 0x20 && u32[i - 1] === 0x20 || (u32[i - 2] === MAGIC && u32[i + 1] === 0x20)) header++;
  else { elsewhere++; if (elsewherePos.length < 10) elsewherePos.push(i * 4); }
}
// count magic occurrences and verify 1:1 with streams
let magics = 0;
for (let i = 0; i < u32.length; i++) if (u32[i] === MAGIC) magics++;

// b) does any u32 field of any record equal another STRTG hash?
const fieldHits = [];
for (const s of streams) {
  const w = s.off / 4;
  const named = { size: s.size, eventId: s.eventId, oggSize: s.oggSize, blockSize: s.blockSize, sub0: s.sub[0], sub1: s.sub[1], sub2: s.sub[2], sub3: s.sub[3], sub4: s.sub[4], sub5: s.sub[5] };
  for (const [k, v] of Object.entries(named)) if (strtgHashes.has(v >>> 0) && !(k === "eventId")) fieldHits.push({ off: s.off, field: k, value: v.toString(16) });
}

// c) index-shaped fields: any u32 field < 822?
const smallFields = [];
for (const s of streams) {
  for (const [k, v] of Object.entries({ size: s.size, oggSize: s.oggSize, blockSize: s.blockSize, sub0: s.sub[0], sub1: s.sub[1], sub2: s.sub[2] })) if (v < 822) smallFields.push({ off: s.off, field: k, value: v });
}
const smallFieldSet = new Map();
for (const x of smallFields) smallFieldSet.set(x.field + "=" + x.value, (smallFieldSet.get(x.field + "=" + x.value) || 0) + 1);

// d) order: stream order vs numeric ID vs dialogue-list row order
const idNum = id => parseInt(id.slice(5), 10);
const streamIds = streams.map(s => hashToId.get(s.eventId));
const numericOrder = [...strtg].sort((a, b) => idNum(a.id) - idNum(b.id)).map(s => s.id);
const listOrder = [...strtg].sort((a, b) => a.row - b.row).map(s => s.id);
const inversions = arr => { let inv = 0; for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) if (arr[i] > arr[j]) inv++; return inv; };
const rankOf = arr => { const m = new Map(); arr.forEach((x, i) => m.set(x, i)); return m; };
const nr = rankOf(numericOrder), lr = rankOf(listOrder);
const streamRanksN = streamIds.map(x => nr.get(x));
const streamRanksL = streamIds.map(x => lr.get(x));
const descents = arr => { let n = 0; for (let i = 1; i < arr.length; i++) if (arr[i] < arr[i - 1]) n++; return n; };
const spearman = arr => { // correlation of arr with 0..n-1
  const n = arr.length; const mean = (n - 1) / 2;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) { num += (arr[i] - mean) * (i - mean); da += (arr[i] - mean) ** 2; db += (i - mean) ** 2; }
  return num / Math.sqrt(da * db);
};
const numericDescents = descents(strtg.map(s => idNum(s.id)));
const listNumericDescents = descents(listOrder.map(idNum));
// duplicate ids?
const streamIdDup = streamIds.length - new Set(streamIds).size;

// e) durations and text-length cross-check (Japanese rows of group 22241)
const ja = d.byIndex.get(22241).strings;
function parseOggGranule(s) {
  const b = Buffer.from(buf.subarray(s.off + 0x40, s.off + 0x40 + s.blockSize));
  for (let i = 0; i < Math.min(0x100, b.length); i++) b[i] ^= i & 0xff;
  let p = 0, g = 0;
  while (p + 27 <= b.length && b.toString("latin1", p, p + 4) === "OggS") {
    const segs = b[p + 26]; let body = 0; for (let i = 0; i < segs; i++) body += b[p + 27 + i];
    g = Number(b.readBigUInt64LE(p + 6));
    p += 27 + segs + body;
  }
  return g;
}
const rowOf = new Map(strtg.map(s => [s.id, s.row]));
const pairs = [];
let totalSamples = 0;
for (const s of streams) {
  const g = parseOggGranule(s); totalSamples += g;
  const row = rowOf.get(hashToId.get(s.eventId));
  const text = (ja[row] || "").replace(/\0/g, "");
  if (text) pairs.push({ len: Array.from(text).length, dur: g / 48000 });
}
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
const pearson = (xs, ys) => { const mx = mean(xs), my = mean(ys); let n = 0, dx = 0, dy = 0; for (let i = 0; i < xs.length; i++) { n += (xs[i] - mx) * (ys[i] - my); dx += (xs[i] - mx) ** 2; dy += (ys[i] - my) ** 2; } return n / Math.sqrt(dx * dy); };
const r = pearson(pairs.map(p => p.len), pairs.map(p => p.dur));
// shuffled control
const durs = pairs.map(p => p.dur); const lens = pairs.map(p => p.len);
let seed = 12345; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const shuf = [...durs]; for (let i = shuf.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [shuf[i], shuf[j]] = [shuf[j], shuf[i]]; }
const rShuffled = pearson(lens, shuf);

// f) STRTG00608: is its dialogue row empty?
const missing = strtg.find(s => s.id === "STRTG00608");
const missingText = (ja[missing.row] || "").replace(/\0/g, "");
let emptyRows = 0;
for (const s of strtg) if (!(ja[s.row] || "").replace(/\0/g, "")) emptyRows++;

const out = {
  strtgIds: strtg.length,
  a_allHits: { header, elsewhere, elsewherePos, magicOccurrences: magics, streams: streams.length },
  b_fieldHits: fieldHits,
  c_smallFields: [...smallFieldSet.entries()],
  d_order: {
    streamIdsFirst10: streamIds.slice(0, 10), streamIdsLast5: streamIds.slice(-5),
    streamOrderEqualsNumeric: streamIds.join() === numericOrder.join(),
    streamOrderEqualsList: streamIds.join() === listOrder.join(),
    descentsStreamVsNumeric: descents(streamRanksN), descentsStreamVsList: descents(streamRanksL),
    spearmanStreamVsNumeric: spearman(streamRanksN), spearmanStreamVsList: spearman(streamRanksL),
    numericDescentsInIdList: numericDescents, descentsOfListOrderNumeric: listNumericDescents,
    duplicateIdsAmongStreams: streamIdDup,
  },
  e_durations: { totalSamples, totalSeconds: totalSamples / 48000, pairs: pairs.length, pearsonLenDur: r, pearsonShuffled: rShuffled },
  f_missing: { id: missing.id, row: missing.row, japaneseText: missingText.slice(0, 80), emptyTextRowsAmongStrtg: emptyRows },
};
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
