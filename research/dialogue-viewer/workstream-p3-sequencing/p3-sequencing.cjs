// Workstream P3 - narrative sequencing: movie-table ordinals vs TEV major blocks.
// Read-only. Inputs are earlier workstream deliverables; output stays in this folder.
const fs = require("fs");
const path = require("path");

const here = __dirname;
const values = JSON.parse(fs.readFileSync(path.join(here, "..", "workstream-f", "movie-values.json"), "utf8"));
const tevBlocks = JSON.parse(fs.readFileSync(path.join(here, "..", "workstream-c", "09-tev-blocks.json"), "utf8"));

function spearman(xs, ys) {
  const rank = (arr) => {
    const idx = arr.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
    const r = new Array(arr.length);
    let i = 0;
    while (i < idx.length) {
      let j = i;
      while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
      const avg = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) r[idx[k][1]] = avg;
      i = j + 1;
    }
    return r;
  };
  const rx = rank(xs), ry = rank(ys), n = xs.length;
  const mx = rx.reduce((a, b) => a + b, 0) / n, my = ry.reduce((a, b) => a + b, 0) / n;
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) { num += (rx[i] - mx) * (ry[i] - my); dx += (rx[i] - mx) ** 2; dy += (ry[i] - my) ** 2; }
  return num / Math.sqrt(dx * dy);
}

const rows = values.rows;
const named = rows.filter((r) => r.mv).map((r) => {
  const m = r.mv.match(/MV(\d+)_(\d+)/);
  return { mv: r.mv, major: +m[1], minor: +m[2], value: r.value, duration: r.duration, id: r.id };
});
const blockKey = new Map(tevBlocks.blocks.map((b) => [b.major + "_" + b.minor, b]));
const majorFirst = new Map();
for (const b of tevBlocks.blocks) {
  const cur = majorFirst.get(b.major);
  if (cur === undefined || b.rows[0] < cur) majorFirst.set(b.major, b.rows[0]);
}
const alignedAll = named.filter((p) => blockKey.has(p.major + "_" + p.minor))
  .map((p) => ({ ...p, tevRow: blockKey.get(p.major + "_" + p.minor).rows[0], tevMajorFirst: majorFirst.get(p.major) }));
const alignedStory = alignedAll.filter((p) => p.value >= 4 && p.value <= 97).sort((a, b) => a.value - b.value);

const inversions = [];
for (let i = 0; i < alignedStory.length; i++)
  for (let j = i + 1; j < alignedStory.length; j++)
    if (alignedStory[j].tevRow < alignedStory[i].tevRow)
      inversions.push([alignedStory[i].mv + "(" + alignedStory[i].value + ")", alignedStory[j].mv + "(" + alignedStory[j].value + ")"]);

const perMajor = {};
for (const p of alignedStory) (perMajor[p.major] ??= []).push(p);
const perMajorViolations = Object.entries(perMajor).map(([m, ps]) => {
  ps.sort((a, b) => a.minor - b.minor);
  let bad = 0;
  for (let i = 1; i < ps.length; i++) if (ps[i].value <= ps[i - 1].value) bad++;
  return { major: +m, count: ps.length, outOfOrder: bad };
}).filter((x) => x.outOfOrder > 0);

const ordCounts = {};
for (const r of rows) if (r.value > 0) ordCounts[r.value] = (ordCounts[r.value] || 0) + 1;
const duplicates = Object.entries(ordCounts).filter(([, n]) => n > 1).map(([v, n]) => ({ value: +v, rows: n }));

const storyOrd = rows.map((r) => r.value).filter((v) => v >= 4 && v <= 97).sort((a, b) => a - b);
const report = {
  generatedBy: "p3-sequencing.cjs",
  inputs: ["../workstream-f/movie-values.json", "../workstream-c/09-tev-blocks.json"],
  namedMovies: named.length,
  alignedToTevBlock: alignedAll.length,
  unaligned: named.filter((p) => !blockKey.has(p.major + "_" + p.minor)).map((p) => p.mv),
  spearman: {
    ordinalVsTevBlockFirstRowAllAligned: +spearman(alignedAll.map((p) => p.value), alignedAll.map((p) => p.tevRow)).toFixed(4),
    ordinalVsTevBlockFirstRowStory: +spearman(alignedStory.map((p) => p.value), alignedStory.map((p) => p.tevRow)).toFixed(4),
    ordinalVsTevMajorFirstRowStory: +spearman(alignedStory.map((p) => p.value), alignedStory.map((p) => p.tevMajorFirst)).toFixed(4),
  },
  storyRangeRows: storyOrd.length,
  storyOrdinals: storyOrd,
  inversionsStoryPairs: inversions.length,
  inversionExamples: inversions.slice(0, 10),
  perMajorViolations,
  duplicateOrdinalValues: duplicates,
  nonStoryNamed: alignedAll.filter((p) => !(p.value >= 4 && p.value <= 97)).map((p) => ({ mv: p.mv, ordinal: p.value, tevRow: p.tevRow })),
};
fs.writeFileSync(path.join(here, "p3-sequencing.json"), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify({ aligned: report.alignedToTevBlock, rho: report.spearman, inversions: report.inversionsStoryPairs, dupes: report.duplicateOrdinalValues.length, perMajorViolations: perMajorViolations.length }, null, 2));
