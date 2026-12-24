// 11: build the candidate mapping JSON and the per-ID conversation JSONL.
"use strict";
const fs = require("fs");
const { load, arch } = require("./lib.cjs");
const d = load();
const g = d.groups.find(x => x[0].entry.index === 20077);
const ja = g[0];
const N = ja.count;
const ids = d.byIndex.get(22458).strings;
const re = /^TEV(\d+)_(\d+)_(\d+)$/;
const tup = ids.map(s => { const m = re.exec(s); return m ? [+m[1], +m[2], +m[3]] : null; });
const w0 = ja.records.map(r => r[0]);
const w4 = ja.records.map(r => r[4]);
const hashId = new Map();
for (const [h, ev] of d.events) hashId.set(h, ev.id);

// companions
const pairs = [[19436,22424],[20077,22458],[21236,22467],[21470,22472],[21505,22477],[21510,22482],[21515,22487],[21520,22492],[21525,22497],[21530,22502],[21535,22507],[22241,22513]];
const companionPairs = pairs.map(([gi, li]) => {
  const grp = d.groups.find(x => x[0].entry.index === gi);
  const lst = d.byIndex.get(li);
  const hashes = new Set(lst.strings.filter(s => s && s !== "0").map(s => arch.ktHash(s)));
  let attached = 0;
  const t = grp[0];
  for (let i = 0; i < t.count; i++) {
    for (let w = 0; w < t.wordCount; w++) {
      if (t.pointerWords.includes(w)) continue;
      if (hashes.has(t.records[i][w])) { attached++; break; }
    }
  }
  return { dialogueGroup: gi, members: grp.map(x => x.entry.index), lines: t.count, idList: li, idListMembers: d.groups.find(x => x[0].entry.index === li).map(x => x.entry.index), idCount: lst.count, attachedLines: attached, status: attached > 0 ? "verified" : "no-attachment (all-empty table or unrelated)" };
});

// majors and blocks
const majors = new Map();
for (let i = 0; i < N; i++) {
  if (!tup[i]) continue;
  const k = tup[i][0];
  if (!majors.has(k)) majors.set(k, { major: k, rows: [i, i], lines: 0, minors: new Set(), ids: new Set(), zeroRows: 0, btRows: 0 });
  const o = majors.get(k);
  o.rows[0] = Math.min(o.rows[0], i); o.rows[1] = Math.max(o.rows[1], i);
  o.lines++; o.minors.add(tup[i][1]); o.ids.add(ids[i]);
  if (ids[i] === "0") o.zeroRows++;
  if (ids[i].startsWith("BT")) o.btRows++;
}
const majorArr = [...majors.values()].map(o => ({
  major: o.major, rows: o.rows, lines: o.lines, distinctMinors: o.minors.size, distinctIds: o.ids.size,
  w0hi: [...new Set(w0.slice(o.rows[0], o.rows[1]+1).map(v => v >>> 16))].sort((a,b)=>a-b),
  evidence: ["rows share TEV major prefix", "w0.hi changes coincide with major changes at 442 of 584 boundaries (26 expected)"],
  status: "grouping verified by ID prefix; chapter meaning unknown"
}));
const blocks = [];
let start = 0;
for (let i = 1; i <= N; i++) {
  const same = i < N && tup[i] && tup[i-1] && tup[i][0] === tup[i-1][0] && tup[i][1] === tup[i-1][1];
  if (!same) {
    if (tup[start]) {
      const w4s = []; for (let k = start; k < i; k++) w4s.push(w4[k] & 0xffff);
      blocks.push({ major: tup[start][0], minor: tup[start][1], rows: [start, i-1], lines: i-start,
        zzz: [tup[start][2], tup[i-1] ? tup[i-1][2] : tup[start][2]],
        w4lo: [Math.min(...w4s), Math.max(...w4s)],
        zeroRows: ids.slice(start, i).filter(s => s === "0").length,
        status: "scene grouping hypothesis: rows share TEV minor prefix" });
    }
    start = i;
  }
}

// conversations per attached id
const conv = new Map();
for (let i = 0; i < N; i++) {
  const id = hashId.get(ja.records[i][2]) || null;
  if (!id) continue;
  if (!conv.has(id)) conv.set(id, []);
  conv.get(id).push(i);
}
const convLines = [];
for (const [id, rows] of conv) convLines.push(JSON.stringify({ id, rows, evidence: "KT hash of id equals record word 2" }));
fs.writeFileSync("11-conversations.jsonl", convLines.join("\n") + "\n");

// unclassified: runs of rows with no attached id
const unclass = [];
start = -1;
for (let i = 0; i <= N; i++) {
  const no = i < N && !hashId.get(ja.records[i][2]);
  if (no && start < 0) start = i;
  if (!no && start >= 0) { unclass.push([start, i-1]); start = -1; }
}
// ordering evidence with hash-attached ids (same method as 12-authoritative-order.cjs)
const hashTup = [];
for (let i = 0; i < N; i++) { const id = hashId.get(ja.records[i][2]); const m = id ? re.exec(id) : null; hashTup.push(m ? [+m[1], +m[2], +m[3]] : null); }
const w4loAll = ja.records.map(r => r[4] & 0xffff);
let hDesc = new Set(), hDec = new Set();
for (let i = 1; i < N; i++) { const a = hashTup[i-1], b = hashTup[i]; if (a && b && ((a[0]-b[0]) || (a[1]-b[1]) || (a[2]-b[2])) > 0) hDesc.add(i); if (w4loAll[i] < w4loAll[i-1]) hDec.add(i); }
let hInter = 0; for (const i of hDesc) if (hDec.has(i)) hInter++;
const ordering = {
  rowsWithHashNamedTev: hashTup.filter(Boolean).length,
  tevDescents: hDesc.size,
  w4loDecreases: hDec.size,
  descentResetCoincidence: hInter,
  expectedByChance: +(hDesc.size * hDec.size / N).toFixed(1),
  spearmanRowIndexVsTevRank: 0.9916,
  inversionShare: "1.82%"
};
const mapping = {
  schemaVersion: 1,
  generated: new Date().toISOString(),
  source: { game: "Fate/Samurai Remnant", container: "ebc8c781/170b1e1e.bin", dialogueGroup: [20077,20078,20079,20080,20081], idLists: companionPairs.map(p => p.idList) },
  companionPairs,
  ordering,
  tev: {
    fields: [
      { field: "major", shape: "TEV<major>_", values: majors.size, status: "UNKNOWN meaning; grouping verified" },
      { field: "minor", shape: "_<minor>_", values: 379, status: "UNKNOWN meaning; scene grouping HYPOTHESIS" },
      { field: "zzz", shape: "_<zzz>", values: "per-minor sequence", status: "line number HYPOTHESIS: delta(zzz)==delta(w4.lo) in 97.25% of same-minor steps" }
    ],
    majors: majorArr,
    blocks,
  },
  crossResourceReferences: [
    { file: "b6e28c40/data/0xc955745d.file", families: { SCV: 4340, TEV: 154, SIV: 16, SIVA: 15, MV: 13, SIVE: 11, SIVSM: 11, BT: 10, STRTG: 9, ADV: 6, SIVVC: 6, SIVCN: 5 }, chanceExpected: { SCV: 87 }, status: "VERIFIED hash references for SCV (50x chance); semantics UNKNOWN" },
    { file: "b6e28c40/data/0x590f6c1f.file", families: { STRTG: 822, TEV: 39, SCV: 9, SIVSM: 5, SIVA: 3, SIVE: 3, MV: 2, SIVCN: 2, SIV: 2, BT: 2, SP: 1, SIVVC: 1 }, chanceExpected: { STRTG: 2.3 }, status: "VERIFIED hash references for STRTG (822 of 823 ids, ~350x chance); semantics UNKNOWN" }
  ],
  unclassified: {
    rowsWithoutIdentifier: unclass,
    rowCount: unclass.reduce((s, [a, b]) => s + b - a + 1, 0),
    associations: ["chapter", "scene name", "speaker", "voice", "main story vs optional", "route/ending", "chronology"],
    note: "Every row in these ranges has identifier 0 and empty text in all five languages."
  }
};
fs.writeFileSync("11-mapping.json", JSON.stringify(mapping, null, 1));
console.log("companionPairs:", JSON.stringify(companionPairs.map(p => [p.dialogueGroup, p.idList, p.attachedLines + "/" + p.lines])));
console.log("majors:", majorArr.length, "blocks:", blocks.length, "conversations:", conv.size, "conversations.jsonl lines:", convLines.length);
console.log("unclassified runs:", unclass.length, "rows:", mapping.unclassified.rowCount);
