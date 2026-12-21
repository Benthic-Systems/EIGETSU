// SPDX-License-Identifier: GPL-3.0-only
// T2a cloth dynamics approximation: acceptance gates for the XPBD preview
// over synthetic NUNO grids. No game data is embedded.
import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {parseG1MNuno} from "../src/nuno.js";
import {
  ClothSim, NEAR_RIGID, CLOTH_DEFAULTS, CLOTH_EVIDENCE, CLOTH_LABEL_LINES, CLOTH_LABEL_TEXT,
  clothGridEntries, gridMedianRestLength, restOverlaySegments, rawSolverRows
} from "../src/cloth-sim.js";
import {identityMat4, parentAnchorMatrix, multiplyMat4} from "../src/cloth-anchor.js";
import {nunoFixture} from "./fixtures.mjs";

const u16 = n => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
const i32 = n => { const b = Buffer.alloc(4); b.writeInt32LE(n); return b; };
const f32 = n => { const b = Buffer.alloc(4); b.writeFloatLE(n); return b; };
const cat = (...parts) => Buffer.concat(parts.flat(Infinity));

// Synthetic grid matching the parser's decoded shape:
// w x r nodes {position, normal, left, right, down, up, flag}, row-major, with
// the verified rectangle link arithmetic. flagRows rows are flagged.
function syntheticGrid({w = 2, r = 6, flagRows = 1, spacing = 1, offset = [0, 0, 0], wave = 0} = {}) {
  const nodes = [];
  for (let i = 0; i < w * r; i++) {
    const row = Math.floor(i / w), col = i % w;
    nodes.push({
      position: [offset[0] + col * spacing, offset[1] - row * spacing, offset[2] + wave * Math.sin(i)],
      normal: [0, 1, 0],
      left: col ? i - 1 : -1, right: col < w - 1 ? i + 1 : -1,
      down: row ? i - w : -1, up: row < r - 1 ? i + w : -1,
      flag: row < flagRows ? 1 : 0
    });
  }
  return {width: w, rows: r, nodeCount: w * r, edgeCount: 2 * w * r - w - r, pinnedNodes: flagRows * w, pinnedRows: flagRows, nodes};
}

// 44-byte node records for a synthetic ONUN NUNO5 body.
function gridRecords(options = {}) {
  const grid = syntheticGrid(options);
  return cat(grid.nodes.map(node => cat(...node.position.map(f32), ...node.normal.map(f32),
    i32(node.left), i32(node.right), i32(node.down), i32(node.up), i32(node.flag))));
}
function nuno5Sub({words = [2, 0, 0, 0, 0], body = Buffer.alloc(0)} = {}) {
  return cat(u16(0), u16(0), u32(0), u32(0), ...words.map(i32), body);
}
function parsedGrid(options = {}, words = [2, 0, 0, 0, 0]) {
  const nuno = parseG1MNuno(nunoFixture({sections: [{type: 0x00030005, subs: [nuno5Sub({words, body: gridRecords(options)})]}]}));
  return {nuno, grid: nuno.sections[0].subs[0].grids[0], sub: nuno.sections[0].subs[0]};
}
function bitwiseEqual(a, b) {
  return Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength));
}
function modelPositions(sim) {
  const out = new Float64Array(sim.nodeCount * 3);
  sim.copyModelPositions(out);
  return out;
}
function maxDrift(a, b) {
  let drift = 0;
  for (let i = 0; i < a.length; i++) drift = Math.max(drift, Math.abs(a[i] - b[i]));
  return drift;
}

test("cloth grid entries flatten every decoded NUNO5 grid", () => {
  const {nuno} = parsedGrid({w: 3, r: 4});
  const entries = clothGridEntries(nuno);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].grid.width, 3);
  assert.equal(entries[0].grid.rows, 4);
  assert.equal(entries[0].sub.section, "NUNO5");
  assert.deepEqual(clothGridEntries(null), []);
});

test("the preview consumes parsed topology exactly (node and edge counts)", () => {
  const {grid} = parsedGrid({w: 4, r: 5});
  const sim = new ClothSim(grid);
  assert.equal(sim.nodeCount, grid.nodeCount);
  assert.equal(sim.edgeCount, grid.edgeCount);
  assert.equal(sim.nodeCount, 20);
  assert.equal(sim.edgeCount, 2 * 20 - 4 - 5);
});

test("rest identity round-trips within 1e-6 L* and the rest residual is zero", () => {
  const {grid} = parsedGrid({w: 4, r: 6, spacing: 2.5, wave: 0.3});
  const sim = new ClothSim(grid);
  const stored = new Float64Array(grid.nodes.flatMap(node => node.position));
  const roundTrip = maxDrift(modelPositions(sim), stored);
  assert.ok(roundTrip <= 1e-6 * sim.scale, "rest round trip " + roundTrip);
  // Constraint residual at rest: |length - rest| / rest for every edge.
  let residual = 0;
  for (let e = 0; e < sim.edgeCount; e++) {
    const a = sim.edgeA[e] * 3, b = sim.edgeB[e] * 3;
    const length = Math.hypot(sim.positions[b] - sim.positions[a],
      sim.positions[b + 1] - sim.positions[a + 1], sim.positions[b + 2] - sim.positions[a + 2]);
    if (sim.restLengths[e] > 0) residual = Math.max(residual, Math.abs(length - sim.restLengths[e]) / sim.restLengths[e]);
  }
  assert.ok(residual <= 1e-6, "rest residual " + residual);
});

test("zero-force updates do not drift", () => {
  const sim = new ClothSim(syntheticGrid({w: 4, r: 6}), {gravity: 0});
  const before = new Float64Array(sim.positions);
  assert.equal(sim.step(600), 600);
  assert.ok(maxDrift(sim.positions, before) <= 1e-5 * sim.scale);
  assert.equal(maxDrift(sim.positions, before), 0);
});

test("pinned nodes track their static and slowly moved targets", () => {
  const sim = new ClothSim(syntheticGrid({w: 2, r: 6}));
  sim.step(600);
  for (let i = 0; i < sim.nodeCount; i++) {
    if (!sim.pinned[i]) continue;
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(sim.positions[i * 3 + k] - sim.targets[i * 3 + k]) <= 1e-6);
  }
  // Small frame-to-frame anchor motion (well below the teleport limit).
  const targets = modelPositions(sim);
  for (let i = 0; i < sim.nodeCount; i++) if (sim.pinned[i]) targets[i * 3] += 0.01;
  const result = sim.setPinTargets(targets);
  assert.equal(result.teleported, false);
  sim.step(1);
  for (let i = 0; i < sim.nodeCount; i++) {
    if (!sim.pinned[i]) continue;
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(sim.positions[i * 3 + k] - sim.targets[i * 3 + k]) <= 1e-9);
  }
});

test("reset restores the initial state exactly", () => {
  const sim = new ClothSim(syntheticGrid({w: 3, r: 8, wave: 0.2}));
  const rest = new Float64Array(sim.positions);
  sim.step(240);
  assert.ok(!bitwiseEqual(sim.positions, rest), "the simulation actually moved");
  sim.reset();
  assert.ok(bitwiseEqual(sim.positions, rest));
  assert.ok(bitwiseEqual(sim.prev, rest));
  assert.ok(bitwiseEqual(sim.targets, rest));
  assert.equal(sim.status, "rest");
  assert.equal(sim.updateCount, 0);
});

test("identical inputs replay identically", () => {
  const a = new ClothSim(syntheticGrid({w: 4, r: 8, wave: 0.5}));
  const b = new ClothSim(syntheticGrid({w: 4, r: 8, wave: 0.5}));
  a.step(100); b.step(100);
  assert.ok(bitwiseEqual(a.positions, b.positions));
  a.advance(0.5); b.advance(0.5);
  assert.ok(bitwiseEqual(a.positions, b.positions));
});

test("non-finite positions are rejected and the simulation stops", () => {
  const sim = new ClothSim(syntheticGrid({w: 2, r: 4}));
  sim.step(10);
  sim.positions[8] = NaN;
  assert.equal(sim.step(1), 0);
  assert.equal(sim.status, "stopped-nonfinite");
  assert.ok(sim.positionsFinite());
  assert.equal(sim.step(1), 0, "a stopped simulation does not restart");
  assert.throws(() => new ClothSim(syntheticGrid({w: 2, r: 3, offset: [NaN, 0, 0]})), /non-finite rest position/);
});

test("zero-length edges stay finite", () => {
  const grid = syntheticGrid({w: 2, r: 4});
  grid.nodes[2].position = [...grid.nodes[0].position];
  const sim = new ClothSim(grid);
  assert.equal(sim.zeroLengthEdges, 1);
  sim.step(240);
  assert.equal(sim.status, "running");
  assert.ok(sim.positionsFinite());
  assert.doesNotThrow(() => sim.strainStats());
  // Entirely coincident grid: L* falls back to 1 and the run stays finite.
  const flat = syntheticGrid({w: 2, r: 3});
  for (const node of flat.nodes) node.position = [1, 2, 3];
  const degenerate = new ClothSim(flat);
  assert.equal(degenerate.scale, 1);
  degenerate.step(240);
  assert.ok(degenerate.positionsFinite());
});

test("near-rigid strain under a defined load stays within the acceptance bounds", () => {
  // Defined load: gravity 500 L*/s^2 (500x the viewer default) on a 2 x 20
  // hanging strip with the near-rigid preset (compliance 0, 16 iterations).
  const sim = new ClothSim(syntheticGrid({w: 2, r: 20}), {gravity: 500, ...NEAR_RIGID});
  sim.step(600);
  const strain = sim.strainStats();
  assert.ok(strain.p95 <= 0.01, "P95 strain " + strain.p95);
  assert.ok(strain.max <= 0.05, "max strain " + strain.max);
  // The same load without constraints would stretch far past the bound; the
  // default soft preset is intentionally allowed to stretch more.
  const soft = new ClothSim(syntheticGrid({w: 2, r: 20}), {gravity: 500});
  soft.step(600);
  assert.ok(soft.strainStats().max >= strain.max);
});

test("extended runs stay bounded", () => {
  for (const grid of [syntheticGrid({w: 2, r: 20}), syntheticGrid({w: 10, r: 10, wave: 0.4}), syntheticGrid({w: 31, r: 57})]) {
    const sim = new ClothSim(grid);
    const rest = new Float64Array(sim.rest);
    sim.step(3600);
    assert.equal(sim.status, "running");
    assert.ok(sim.positionsFinite());
    assert.ok(sim.strainStats().max < 0.05);
    assert.ok(maxDrift(sim.positions, rest) < 100, "positions stay near the rest configuration");
  }
});

test("damping follows the velocity half-life", () => {
  const sim = new ClothSim(syntheticGrid({w: 4, r: 6, flagRows: 0}), {gravity: 1, dampingHalfLife: 0.5});
  sim.step(10);
  sim.setParameters({gravity: 0});
  const velocity = () => {
    let vx = 0, vy = 0, vz = 0;
    for (let i = 0; i < sim.nodeCount; i++) {
      vx += sim.positions[i * 3] - sim.prev[i * 3];
      vy += sim.positions[i * 3 + 1] - sim.prev[i * 3 + 1];
      vz += sim.positions[i * 3 + 2] - sim.prev[i * 3 + 2];
    }
    return Math.hypot(vx, vy, vz) / sim.nodeCount;
  };
  const v0 = velocity();
  sim.step(30);
  assert.ok(Math.abs(velocity() / v0 - 0.5) < 1e-9, "one half-life halves the velocity");
  sim.step(30);
  assert.ok(Math.abs(velocity() / v0 - 0.25) < 1e-9);
});

test("catch-up is clamped after a frame gap", () => {
  const sim = new ClothSim(syntheticGrid({w: 2, r: 4}));
  assert.equal(sim.advance(10), CLOTH_DEFAULTS.maxCatchUp, "a 10 s gap runs at most maxCatchUp updates");
  assert.ok(Math.abs(sim.accumulator) < 1e-12);
  assert.equal(sim.advance(0), 0);
  assert.equal(sim.advance(1 / 60), 1);
});

test("an anchor teleport pauses the simulation", () => {
  const sim = new ClothSim(syntheticGrid({w: 2, r: 4}));
  const targets = modelPositions(sim);
  targets[1] += 100;
  const result = sim.setPinTargets(targets);
  assert.equal(result.teleported, true);
  assert.equal(sim.status, "paused-teleport");
  assert.equal(sim.step(1), 0);
  sim.reset();
  assert.equal(sim.status, "rest");
});

test("uniform translation leaves the relative configuration unchanged", () => {
  const offset = [10, -5, 3];
  const a = new ClothSim(syntheticGrid({w: 4, r: 6}));
  const b = new ClothSim(syntheticGrid({w: 4, r: 6, offset}));
  a.step(120); b.step(120);
  assert.ok(maxDrift(a.positions, b.positions) <= 1e-9, "normalization is translation invariant");
});

test("stored parameter words never reach the solver", () => {
  const first = parsedGrid({w: 2, r: 4}, [2, 0, 0, 0, 0]);
  const second = parsedGrid({w: 2, r: 4}, [7, 3, 1, 9, 5]);
  assert.notDeepEqual(rawSolverRows(first.sub), rawSolverRows(second.sub));
  const a = new ClothSim(first.grid), b = new ClothSim(second.grid);
  a.step(120); b.step(120);
  assert.ok(bitwiseEqual(a.positions, b.positions), "changing stored words never changes the simulation");
});

test("raw solver rows are labelled Unknown with offset and both interpretations", () => {
  const {sub} = parsedGrid({w: 2, r: 3}, [2, -1, 0x7fc00000 | 0, 1000, 0]);
  const rows = rawSolverRows(sub);
  assert.equal(rows.length, 5);
  assert.equal(rows[0].offset, sub.offset + 12);
  assert.equal(rows[1].offset, sub.offset + 16);
  assert.match(rows[0].raw, /^0x[0-9a-f]{8}$/);
  assert.equal(rows[0].u32, "2");
  assert.equal(rows[1].u32, String((-1) >>> 0));
  assert.ok(rows.every(row => row.meaning === "Unknown"));
  assert.equal(rawSolverRows(null).length, 0);
});

test("the evidence table carries every provenance category", () => {
  assert.deepEqual(CLOTH_EVIDENCE.map(row => row.provenance),
    ["Verified", "Verified", "Hypothesis", "Unknown", "Viewer-defined"]);
  const text = CLOTH_LABEL_LINES.join(" ");
  for (const phrase of ["Plausible approximation", "not the game's cloth solver", "viewer defaults",
    "solver parameters are Unknown", "Hypothesis", "does not predict in-game cloth motion"])
    assert.ok(text.includes(phrase), "missing label phrase: " + phrase);
  assert.equal(CLOTH_LABEL_TEXT.badge, "Approx.");
  assert.equal(CLOTH_LABEL_LINES.length, 4);
});

test("the labelling contract is wired into the viewer DOM", async () => {
  const html = await readFile(new URL("../src/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../src/app.js", import.meta.url), "utf8");
  assert.match(html, /id="approx-badge"[^>]*>Approx\.</);
  assert.match(html, /id="dynamics-panel"/);
  assert.match(html, /id="dynamics-evidence"/);
  assert.match(html, /id="dynamics-raw-rows"/);
  assert.match(html, /id="dynamics-labels"/);
  // The badge and panel are shown exactly while the dynamics toggle is on.
  assert.match(app, /\$\("approx-badge"\)\.hidden=!on/);
  assert.match(app, /\$\("dynamics-panel"\)\.hidden=!on/);
  assert.match(app, /\$\("dynamics-labels"\)\.replaceChildren\(\.\.\.CLOTH_LABEL_LINES/);
});

test("all-grids rest segments reproduce the stored topology", () => {
  const grid = syntheticGrid({w: 3, r: 5});
  const part = restOverlaySegments(grid);
  assert.equal(part.edgeVertices, grid.edgeCount * 2);
  assert.equal(part.pinVertices, grid.pinnedNodes * 6);
  assert.deepEqual([...part.edges.slice(0, 6)], grid.nodes[0].position.concat(grid.nodes[1].position));
  assert.ok(Math.abs(gridMedianRestLength(grid) - 1) < 1e-12);
});

test("reset replaces the recovery state with the rest pose",()=>{
  const sim=new ClothSim(syntheticGrid({w:2,r:4}));
  sim.step(60);
  sim.reset();
  sim.positions[0]=NaN;
  assert.equal(sim.step(),0);
  assert.ok(bitwiseEqual(sim.positions,sim.rest));
  assert.ok(bitwiseEqual(sim.prev,sim.rest));
});

test("a failed update retains the count of completed updates",()=>{
  const sim=new ClothSim(syntheticGrid({w:2,r:4}));
  const integrate=sim.integrateAndSolve.bind(sim);
  let calls=0;
  sim.integrateAndSolve=()=>++calls===3?false:integrate();
  assert.equal(sim.step(5),2);
  assert.equal(sim.updateCount,2);
});

// ---- C2 anchoring ----
const ClampGrid = (options = {}) => new ClothSim(syntheticGrid({w: 4, r: 6, ...options}));
test("static pins are the default anchoring mode", () => {
  const sim = new ClothSim(syntheticGrid({w: 2, r: 4}));
  assert.equal(sim.anchorMode, "static");
  assert.equal(sim.parentMatrix, null);
  assert.deepEqual(sim.updateAnchorTargets(), {teleported: false, maxMove: 0});
});

test("parent anchoring is the identity at rest and tracks a moved parent bone", () => {
  const sim = ClampGrid();
  // Rest identity: B(0) B(0)^-1 = I leaves every target bitwise at rest.
  sim.setAnchorMode("parent");
  sim.setParentAnchorMatrix(parentAnchorMatrix(identityMat4(), identityMat4()));
  sim.updateAnchorTargets();
  assert.deepEqual([...sim.targets], [...sim.rest], "identity anchor keeps the rest targets");
  // A modest rigid motion of the parent bone (below the teleport limit).
  const angle = 0.2, c = Math.cos(angle), s = Math.sin(angle);
  const world = new Float64Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0.5, 0.25, -0.5, 1]);
  const matrix = parentAnchorMatrix(identityMat4(), world);
  sim.setParentAnchorMatrix(matrix);
  const result = sim.updateAnchorTargets();
  assert.equal(result.teleported, false);
  // The targets are exactly the stored rest positions through the matrix.
  for (let i = 0; i < sim.nodeCount; i++) {
    const p = [sim.modelRest[i * 3], sim.modelRest[i * 3 + 1], sim.modelRest[i * 3 + 2]];
    const expected = [
      matrix[0] * p[0] + matrix[4] * p[1] + matrix[8] * p[2] + matrix[12],
      matrix[1] * p[0] + matrix[5] * p[1] + matrix[9] * p[2] + matrix[13],
      matrix[2] * p[0] + matrix[6] * p[1] + matrix[10] * p[2] + matrix[14]
    ];
    for (let k = 0; k < 3; k++)
      assert.ok(Math.abs(sim.targets[i * 3 + k] - (expected[k] - sim.origin[k]) / sim.scale) <= 1e-9);
  }
  // After stepping, every pinned node sits on its target.
  sim.step(30);
  for (let i = 0; i < sim.nodeCount; i++) {
    if (!sim.pinned[i]) continue;
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(sim.positions[i * 3 + k] - sim.targets[i * 3 + k]) <= 1e-9);
  }
  // Switching back to static restores the rest targets exactly.
  sim.setAnchorMode("static");
  assert.deepEqual([...sim.targets], [...sim.rest]);
});

test("a parent anchor jump pauses the preview like any teleport", () => {
  const sim = ClampGrid();
  sim.setAnchorMode("parent");
  sim.setParentAnchorMatrix(parentAnchorMatrix(identityMat4(), new Float64Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 500,0,0,1])));
  assert.equal(sim.updateAnchorTargets().teleported, true);
  assert.equal(sim.status, "paused-teleport");
  assert.equal(sim.step(1), 0);
});

test("per-node anchoring is refused while its index space is Unknown", () => {
  const sim = new ClothSim(syntheticGrid({w: 2, r: 4}));
  assert.throws(() => sim.setAnchorMode("per-node"), /not selectable/);
  assert.throws(() => sim.setAnchorMode("nope"), /Unknown anchoring mode/);
  assert.equal(sim.anchorMode, "static");
  assert.throws(() => sim.setParentAnchorMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 2]), /affine/);
  assert.throws(() => sim.setParentAnchorMatrix([NaN, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]), /finite/);
});


// ---- C3 derived constraints and stored-distance tethers ----
// A synthetic grid carrying stored distance records {node, anchor, d} with
// d = the column geodesic of a uniform grid. No game data.
function tetheredGrid({w = 2, r = 6, flagRows = 1, spacing = 1} = {}) {
  const grid = syntheticGrid({w, r, flagRows, spacing});
  const V = w * r, count = V - flagRows * w;
  const node = new Uint32Array(count), anchor = new Uint32Array(count), d = new Float32Array(count);
  for (let k = 0; k < count; k++) {
    const n = flagRows * w + k;
    node[k] = n; anchor[k] = (flagRows - 1) * w + n % w;
    d[k] = (Math.floor(n / w) - flagRows + 1) * spacing;
  }
  grid.distance = {offset: 0, count, node, anchor, d};
  return grid;
}
const tetherRatio = sim => {
  const records = sim.distanceRecords;
  let worst = 0;
  for (let k = 0; k < records.count; k++) {
    const n = records.node[k] * 3, a = records.anchor[k] * 3;
    const length = Math.hypot(sim.positions[n] - sim.positions[a], sim.positions[n + 1] - sim.positions[a + 1], sim.positions[n + 2] - sim.positions[a + 2]);
    worst = Math.max(worst, length / (records.d[k] / sim.scale));
  }
  return worst;
};

test("derived constraints and tethers are independent toggles, off by default", () => {
  const sim = new ClothSim(tetheredGrid({w: 2, r: 6}));
  assert.deepEqual(sim.constraintSummary(), {structural: sim.edgeCount, shear: 0, bend: 0, tethers: 0});
  assert.equal(sim.shearEnabled, false);
  assert.equal(sim.bendEnabled, false);
  assert.equal(sim.tethersEnabled, false);
  assert.equal(sim.derived, null, "nothing is derived while the toggles are off");
  assert.equal(sim.tethers, null, "stored records do not build tether state by themselves");
  sim.setShearEnabled(true);
  assert.deepEqual(sim.constraintSummary(), {structural: sim.edgeCount, shear: 10, bend: 0, tethers: 0});
  sim.setBendEnabled(true);
  assert.deepEqual(sim.constraintSummary(), {structural: sim.edgeCount, shear: 10, bend: 8, tethers: 0});
  sim.setTethersEnabled(true);
  assert.deepEqual(sim.constraintSummary(), {structural: sim.edgeCount, shear: 10, bend: 8, tethers: 10});
  sim.setShearEnabled(false);
  assert.deepEqual(sim.constraintSummary(), {structural: sim.edgeCount, shear: 0, bend: 8, tethers: 10});
  sim.setBendEnabled(false);
  assert.deepEqual(sim.constraintSummary(), {structural: sim.edgeCount, shear: 0, bend: 0, tethers: 10});
  // They are toggles, not stored parameters.
  assert.throws(() => sim.setParameters({shear: true}), /Unknown cloth parameter/);
});

test("derived shear and bend come uniformly from the grid, not from stored lists", () => {
  const plain = new ClothSim(syntheticGrid({w: 3, r: 5}));
  const stored = new ClothSim(tetheredGrid({w: 3, r: 5}));
  plain.setShearEnabled(true).setBendEnabled(true);
  stored.setShearEnabled(true).setBendEnabled(true);
  assert.deepEqual(plain.constraintSummary(), stored.constraintSummary());
  assert.equal(plain.constraintSummary().shear, 2 * (3 - 1) * (5 - 1), "both diagonals of every quad");
  assert.equal(plain.constraintSummary().bend, (3 - 2) * 5 + 3 * (5 - 2), "two-step row and column links");
  assert.deepEqual([...plain.derived.shearRest], [...stored.derived.shearRest]);
  assert.deepEqual([...plain.derived.bendRest], [...stored.derived.bendRest]);
});

test("derived constraints are projected by the solver", () => {
  const measure = enabled => {
    const sim = new ClothSim(syntheticGrid({w: 4, r: 10}), {gravity: 50, ...NEAR_RIGID});
    sim.setShearEnabled(true).setBendEnabled(true);
    const probe = sim.derived;
    sim.setShearEnabled(enabled).setBendEnabled(enabled);
    sim.step(240);
    let worst = 0;
    const check = (A, B, rest) => {
      for (let k = 0; k < A.length; k++) {
        const a = A[k] * 3, b = B[k] * 3;
        const length = Math.hypot(sim.positions[b] - sim.positions[a], sim.positions[b + 1] - sim.positions[a + 1], sim.positions[b + 2] - sim.positions[a + 2]);
        worst = Math.max(worst, Math.abs(length - rest[k]) / rest[k]);
      }
    };
    check(probe.shearA, probe.shearB, probe.shearRest);
    check(probe.bendA, probe.bendB, probe.bendRest);
    return worst;
  };
  const off = measure(false), on = measure(true);
  assert.ok(on < off * 0.5, "derived strains shrink when enabled: " + on + " vs " + off);
});

test("stored-distance tethers become active under stretch and stay off by default", () => {
  const make = () => new ClothSim(tetheredGrid({w: 2, r: 8}), {gravity: 200, compliance: 1e-4});
  const off = make();
  off.step(300);
  const on = make();
  on.setTethersEnabled(true);
  on.step(300);
  assert.ok(tetherRatio(off) > 1.05, "the load actually violates the stored bounds: " + tetherRatio(off));
  assert.ok(tetherRatio(on) <= 1.02, "the tethers hold the bound: " + tetherRatio(on));
});

test("stored distance records never reach the solver while the tether toggle is off", () => {
  const a = new ClothSim(syntheticGrid({w: 2, r: 6}));
  const b = new ClothSim(tetheredGrid({w: 2, r: 6}));
  a.step(120); b.step(120);
  assert.ok(bitwiseEqual(a.positions, b.positions));
  assert.ok(bitwiseEqual(a.prev, b.prev));
});

test("the tether limit is the stored d in normalized units, not a stiffness", () => {
  const grid = tetheredGrid({w: 2, r: 6, spacing: 2.5});
  const sim = new ClothSim(grid);
  sim.setTethersEnabled(true);
  for (let k = 0; k < grid.distance.count; k++)
    assert.equal(sim.tethers.limit[k], grid.distance.d[k] / sim.scale);
  assert.equal(sim.tethers.node.length, grid.distance.count);
});

test("reset in parent mode restores the whole grid in the current frame",()=>{
  const sim=ClampGrid();
  sim.setAnchorMode("parent");
  const matrix=new Float64Array([0,1,0,0, -1,0,0,0, 0,0,1,0, 2,1,0,1]);
  sim.setParentAnchorMatrix(matrix);
  sim.updateAnchorTargets({teleportLimit:Infinity});
  sim.step(3);
  sim.reset();
  const positions=sim.copyModelPositions(new Float64Array(sim.nodeCount*3));
  for(let i=0;i<sim.nodeCount;i++){
    const at=i*3, x=sim.modelRest[at], y=sim.modelRest[at+1], z=sim.modelRest[at+2];
    const expected=[2-y,1+x,z];
    for(let k=0;k<3;k++)assert.ok(Math.abs(positions[at+k]-expected[k])<1e-9);
  }
  assert.deepEqual([...sim.prev],[...sim.positions]);
  assert.deepEqual([...sim.targets],[...sim.positions]);
  assert.deepEqual([...sim.lastGood],[...sim.positions]);
  assert.equal(sim.status,"rest");
});
