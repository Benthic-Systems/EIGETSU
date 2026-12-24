// 09: TEV <-> line association evidence and mapping output.
"use strict";
const fs = require("fs");
const { load, arch } = require("./lib.cjs");
const d = load();
const g = d.groups.find(g => g[0].entry.index === 20077);
const ja = g[0], en = g[1];
const N = ja.count;
const tevTable = d.byIndex.get(22458);
const ids = tevTable.strings;
const re = /^TEV(\d+)_(\d+)_(\d+)$/;
const tup = ids.map(s => { const m = re.exec(s); return m ? [+m[1], +m[2], +m[3]] : null; });
const w4 = ja.records.map(r => r[4]);
const w4lo = w4.map(v => v & 0xffff);
const w0 = ja.records.map(r => r[0]);
const w0hi = w0.map(v => v >>> 16);

// 1) descents of TEV numeric order vs w4.lo decreases
const desc = new Set(), dec = new Set();
for (let i = 1; i < N; i++) {
  const a = tup[i-1], b = tup[i];
  if (a && b && ((a[0]-b[0]) || (a[1]-b[1]) || (a[2]-b[2])) > 0) desc.add(i);
  if (w4lo[i] < w4lo[i-1]) dec.add(i);
}
let inter = 0; for (const i of desc) if (dec.has(i)) inter++;
let bestShift = { shift: 0, n: -1 };
for (let s = 1; s < N; s++) { let n = 0; for (const i of desc) if (dec.has((i + s) % N)) n++; if (n > bestShift.n) bestShift = { shift: s, n }; }
console.log("TEV descents:", desc.size, "w4.lo decreases:", dec.size, "intersection:", inter, "expected:", (desc.size*dec.size/N).toFixed(1), "bestShift:", JSON.stringify(bestShift));

// 2) zzz vs w4.lo step agreement inside a minor run
let pairs = 0, agree = 0;
for (let i = 1; i < N; i++) {
  const a = tup[i-1], b = tup[i];
  if (!a || !b || a[0] !== b[0] || a[1] !== b[1]) continue;
  pairs++;
  if ((b[2] - a[2]) === (w4lo[i] - w4lo[i-1])) agree++;
}
console.log("same-minor consecutive pairs:", pairs, "delta(zzz)==delta(w4.lo):", agree, (agree/pairs*100).toFixed(2) + "%");

// 3) per TEV ID: rows, w4.lo values
const perId = new Map();
for (let i = 0; i < N; i++) {
  const s = ids[i];
  if (!re.test(s)) continue;
  if (!perId.has(s)) perId.set(s, { rows: [], w4lo: new Set(), w0: new Set() });
  const o = perId.get(s);
  o.rows.push(i); o.w4lo.add(w4lo[i]); o.w0.add(w0[i]);
}
const multiW4 = [...perId.entries()].filter(([s, o]) => o.w4lo.size > 1);
console.log("distinct TEV ids:", perId.size, "with more than one w4.lo:", multiW4.length, "max w4.lo values per id:", Math.max(...[...perId.values()].map(o=>o.w4lo.size)));
console.log("ids with most w4.lo values:", JSON.stringify([...perId.entries()].sort((a,b)=>b[1].w4lo.size-a[1].w4lo.size).slice(0,5).map(([s,o])=>[s,o.w4lo.size,o.rows.length])));
const multiW0 = [...perId.entries()].filter(([s, o]) => o.w0.size > 1);
console.log("TEV ids with more than one w0:", multiW0.length);

// 4) duplicate TEV ids vs identical text
let dupPairs = 0, sameJa = 0, sameEn = 0;
for (const [s, o] of perId) {
  for (let k = 1; k < o.rows.length; k++) {
    dupPairs++;
    if (ja.strings[o.rows[k]] === ja.strings[o.rows[0]]) sameJa++;
    if (en.strings[o.rows[k]] === en.strings[o.rows[0]]) sameEn++;
  }
}
console.log("duplicate TEV id pairs:", dupPairs, "identical ja:", sameJa, "identical en:", sameEn);

// 5) w0.hi changes vs TEV major changes
let hiC = 0, majC = 0, both = 0;
for (let i = 1; i < N; i++) {
  const hc = w0hi[i] !== w0hi[i-1];
  const mc = tup[i] && tup[i-1] && tup[i][0] !== tup[i-1][0];
  if (hc) hiC++; if (mc) majC++; if (hc && mc) both++;
}
console.log("w0.hi changes:", hiC, "TEV major changes:", majC, "coincide:", both, "expected:", (hiC*majC/N).toFixed(1));

// 6) ID shapes per family (samples only)
const famSamples = new Map();
for (const t of d.tables) {
  if (!arch.isIdList(t)) continue;
  for (const s of t.strings) {
    if (!s || s === "0") continue;
    const fam = s.match(/^[A-Za-z]+/)[0];
    if (!famSamples.has(fam)) famSamples.set(fam, new Set());
    if (famSamples.get(fam).size < 3) famSamples.get(fam).add(s);
  }
}
console.log("family shapes:", JSON.stringify([...famSamples.entries()].map(([f, s]) => [f, [...s]])));

// 7) write block-level mapping
const blocks = [];
let start = 0;
for (let i = 1; i <= N; i++) {
  const same = i < N && tup[i] && tup[i-1] && tup[i][0] === tup[i-1][0] && tup[i][1] === tup[i-1][1];
  if (!same) {
    const t = tup[start];
    if (t) {
      const zeros = []; for (let k = start; k < i; k++) if (ids[k] === "0") zeros.push(k);
      blocks.push({
        major: t[0], minor: t[1],
        rows: [start, i - 1], lines: i - start,
        zzz: [t[2], tup[i-1] ? tup[i-1][2] : t[2]],
        w0hi: [...new Set(w0hi.slice(start, i))].sort((a,b)=>a-b),
        w4lo: [Math.min(...w4lo.slice(start, i)), Math.max(...w4lo.slice(start, i))],
        zeroRows: zeros.length
      });
    }
    start = i;
  }
}
const out = {
  schemaVersion: 1,
  generated: new Date().toISOString(),
  source: { container: "170b1e1e.bin", dialogueGroup: 20077, idList: 22458 },
  evidence: {
    tevDescents: desc.size, w4loDecreases: dec.size, descentResetCoincidence: inter,
    expectedByChance: +(desc.size*dec.size/N).toFixed(1), bestShiftOverlap: bestShift,
    zzzStepAgreement: { pairs, agree },
    duplicateIdPairs: dupPairs, identicalJapanese: sameJa, identicalEnglish: sameEn,
    w0hiChanges: hiC, tevMajorChanges: majC, w0hiMajorCoincidence: both
  },
  classification: {
    verified: ["TEV/BT/0 identifier list of 13,000 rows is the companion key list of the 13,000-line dialogue group 20077-20081 (hash attachment, row alignment)"],
    stronglySupported: ["TEV numeric order tracks archive line order (Spearman 0.9916, 1.81% inversions)", "rows sharing a TEV id share the same text"],
    hypothesis: ["TEV<major> groups story blocks", "TEV<major>_<minor> groups scenes", "TEV..._<zzz> numbers lines inside a scene", "w0.hi is a coarse grouping index of about 1000-row banks"],
    unknown: ["meaning of each TEV field", "chapter names", "speaker", "voice", "main story vs optional classification"]
  },
  blocks
};
fs.writeFileSync("09-tev-blocks.json", JSON.stringify(out, null, 1));
console.log("blocks written:", blocks.length, "-> 09-tev-blocks.json");
