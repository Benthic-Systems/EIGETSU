// P01: u16 column analysis of the 195 ADV rows (blocks = 30 ADV majors).
// Read-only on the game container. Writes P01-u16-columns.json next to this script.
"use strict";
const fs = require("fs");
const path = require("path");
const { load, arch } = require("../workstream-adv/lib.cjs");

const d = load();
const grp = d.groups.find(g => g[0].entry.index === 19436);
const ja = grp[0];
const hashToId = new Map();
for (const [h, ev] of d.events) hashToId.set(h, ev.id);
const parseId = s => /^ADV(\d+)_(\d+)$/.exec(s);

const rows = [];
for (let i = 0; i < ja.count; i++) {
  const rec = ja.records[i];               // 5 u32 words (20-byte record)
  const id = hashToId.get(rec[1]);
  const m = parseId(id);
  rows.push({ row: i, id, major: +m[1], minor: +m[2], words: rec });
}
const N = rows.length;                     // 195
const blockIds = [...new Set(rows.map(r => r.major))].sort((a, b) => a - b);
const blockOf = new Map(rows.map(r => [r.row, r.major]));
const blockSizes = blockIds.map(b => rows.filter(r => r.major === b).length);

// 10 u16 columns: word 0..4, hi then lo
const colNames = [];
for (let w = 0; w < 5; w++) { colNames.push("w" + w + ".hi"); colNames.push("w" + w + ".lo"); }
const colValue = (row, c) => { const w = row.words[c >> 1]; return (c & 1) === 0 ? (w >>> 16) : (w & 0xffff); };

// name table 21247 (character names, index-addressable), for an auxiliary membership control
const nt = arch.parseTable(d.parsed.bytes, d.parsed.entries[21247]);
const nameNonEmpty = new Set();
for (let i = 0; i < nt.strings.length; i++) if (nt.strings[i]) nameNonEmpty.add(i);
const inName = v => nameNonEmpty.has(v);

// deterministic RNG
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const rng = mulberry32(0x1950AD7);
const SHUFFLES = 10000;
// permutation: reshuffle row order, re-slice into the same block sizes (fixed sizes, fixed marginals)
const order = rows.map(r => r.row);
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } }

const columns = colNames.map((name, c) => {
  const vals = rows.map(r => colValue(r, c));
  const distinct = new Set(vals);
  const byBlock = new Map(blockIds.map(b => [b, []]));
  for (const r of rows) byBlock.get(r.major).push(colValue(r, c));
  const constBlocks = blockIds.filter(b => new Set(byBlock.get(b)).size === 1);
  // reverse test: for block-constant blocks, which other blocks share the same value?
  const valueBlocks = new Map();
  for (const b of constBlocks) { const v = byBlock.get(b)[0]; if (!valueBlocks.has(v)) valueBlocks.set(v, []); valueBlocks.get(v).push(b); }
  const shared = [...valueBlocks.entries()].filter(([, bs]) => bs.length > 1).map(([v, bs]) => ({ value: v, blocks: bs }));
  // partition: 1:1 iff every block constant, every value used by exactly one block
  const oneToOne = constBlocks.length === blockIds.length && [...valueBlocks.values()].every(bs => bs.length === 1);
  // pair agreement: within-block vs cross-block
  let sameEq = 0, sameN = 0, diffEq = 0, diffN = 0;
  const v = rows.map(r => colValue(r, c));
  for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) {
    const eq = v[i] === v[j];
    if (rows[i].major === rows[j].major) { sameN++; if (eq) sameEq++; } else { diffN++; if (eq) diffEq++; }
  }
  const maxVal = Math.max(...vals);
  const range = Math.min(maxVal, 750) + 1;
  let nameInRange = 0; for (const x of nameNonEmpty) if (x < range) nameInRange++;
  const nameObs = [...distinct].filter(inName).length;
  return {
    column: name, distinct: distinct.size, maxValue: maxVal,
    constantBlocks: constBlocks.length, ofBlocks: blockIds.length,
    oneToOnePartition: oneToOne,
    blocksSharingValues: shared,
    withinBlockAgreement: +(sameEq / sameN).toFixed(4), crossBlockAgreement: +(diffEq / diffN).toFixed(4),
    nameTable: { inRange: range, nonEmptyInRange: nameInRange, expectedHits: +((distinct.size * nameInRange) / range).toFixed(2), observedHits: nameObs },
    perBlockValues: Object.fromEntries(blockIds.map(b => [b, [...new Set(byBlock.get(b))]])),
  };
});

// permutation control
const permConst = colNames.map(() => new Array(SHUFFLES).fill(0));
{
  const work = order.slice();
  for (let s = 0; s < SHUFFLES; s++) {
    shuffle(work);
    // work is a row order; slice into blocks of the observed sizes
    let at = 0;
    for (let bi = 0; bi < blockIds.length; bi++) {
      const k = blockSizes[bi];
      for (let c = 0; c < colNames.length; c++) {
        let ok = true; const first = colValue(rows[work[at]], c);
        for (let t = 1; t < k; t++) if (colValue(rows[work[at + t]], c) !== first) { ok = false; break; }
        if (ok) permConst[c][s]++;
      }
      at += k;
    }
  }
}
for (let c = 0; c < colNames.length; c++) {
  const a = permConst[c].slice().sort((x, y) => x - y);
  const obs = columns[c].constantBlocks;
  const p = (1 + a.filter(x => x >= obs).length) / (1 + SHUFFLES);
  columns[c].permutation = { shuffles: SHUFFLES, mean: +(a.reduce((x, y) => x + y, 0) / SHUFFLES).toFixed(2), p95: a[Math.floor(0.95 * SHUFFLES)], max: a[SHUFFLES - 1], pValue: +p.toFixed(4) };
  // membership Monte Carlo: draw the same number of distinct values uniformly from the column's value range
  const vals = [...new Set(rows.map(r => colValue(r, c)))];
  const maxVal = Math.max(...vals);
  const range = Math.min(maxVal, 750) + 1;
  const nameInRange = [...nameNonEmpty].filter(x => x < range).length;
  const MC = 20000; let hits = 0;
  for (let s = 0; s < MC; s++) {
    let h = 0;
    for (let t = 0; t < vals.length; t++) if (nameNonEmpty.has(Math.floor(rng() * range))) h++;
    if (h >= columns[c].nameTable.observedHits) hits++;
  }
  columns[c].nameTable.monteCarlo = { draws: MC, pValue: +((1 + hits) / (1 + MC)).toFixed(4) };
}

const out = {
  source: "group 19436-19440, 195 rows x 20-byte records; blocks = 30 ADV majors",
  rows: N, blocks: blockIds.length, blockSizes,
  columns,
  note: "w2.hi is the block label itself (ADV major) - its block-constancy is circular by construction, not evidence.",
};
const dest = path.join(__dirname, "P01-u16-columns.json");
fs.writeFileSync(dest, JSON.stringify(out, null, 1), "utf8");
console.log("wrote", dest);
for (const c of columns) console.log(c.column.padEnd(6), "distinct=" + String(c.distinct).padEnd(5), "constBlocks=" + String(c.constantBlocks).padEnd(3), "permMean=" + String(c.permutation.mean).padEnd(6), "p95=" + String(c.permutation.p95).padEnd(4), "p=" + c.permutation.pValue, "1:1=" + c.oneToOnePartition, "nameObs=" + c.nameTable.observedHits + "/" + c.distinct + " exp=" + c.nameTable.expectedHits);
