// SPDX-License-Identifier: GPL-3.0-only
// Unit tests for the Coherent (heuristic) preset: duplicate detection from
// measured structure only, the material-aware guard, the bone/row fail-safes,
// the keeper preference, determinism, the work budget and the summary labels.
// The baseline implementation is kept exported and compared here. The
// real-corpus tests at the end read the private extraction in place (skips
// when absent) and pin the guarded plans of the two audit anchors.
import test from "node:test";
import assert from "node:assert/strict";
import {existsSync, readFileSync, readdirSync} from "node:fs";
import {join} from "node:path";
import {
  COHERENT_LABEL, COHERENT_TAGLINE, COHERENT_HINT, COHERENT_THRESHOLDS, MAX_VERTEX_VISITS,
  coherentPlan, coherentPlanBaseline, coherentSummary, submeshJointSet, materialSignature, preferKeeper
} from "../src/coherent-preset.js";
import {meshGroupRows, triangleCount} from "../src/mesh-groups.js";
import {parseG1M} from "../src/formats.js";

const QUAD = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]];
function paletteOf(joints) {
  return joints.map(joint => ({mappingId:0, physics:0, joint}));
}
// A flat quad submesh. joints are palette entry positions (skinned slots are
// stored as entry * 3, like the decoder's flattened palette indices).
function submesh(source, {offset = [0, 0, 0], material = 0, paletteIndex = 0, joints = [0], extraQuad = false} = {}) {
  const quads = extraQuad ? 2 : 1;
  const positions = new Float32Array(Array.from({length:quads}, (_, q) => QUAD.flatMap(point =>
    [point[0] + offset[0] + q, point[1] + offset[1], point[2] + offset[2]])).flat());
  const normals = new Float32Array(positions.length);
  const skin = joints.length
    ? {weights:new Float32Array(positions.length / 3 * 4), joints:Uint8Array.from(joints.flatMap(joint => [joint * 3, joint * 3, joint * 3, joint * 3]))}
    : null;
  const indices = new Uint16Array(Array.from({length:quads}, (_, q) => [0, 1, 2, 0, 2, 3].map(i => i + q * 4)).flat());
  return {index:source, sourceIndex:source, material, paletteIndex, positions, normals, indices, skin};
}
function modelOf(submeshes, palettes = [paletteOf([0])]) {
  return {submeshes, palettes};
}
function materialRecord(tag) {
  return {flags:0, unknown2:1, unknown3:1,
    textures:[{index:tag, layer:0, type:1, other:0, tileX:0, tileY:0}]};
}
function modelWithMaterials(submeshes, materials, palettes = [paletteOf([0])]) {
  return {submeshes, palettes, materials};
}
function rowsOf(...entries) {
  return entries.map(([key, indices]) => ({key, indices:new Set(indices)}));
}

test("the joint set follows valid skin slots and falls back to the palette", () => {
  const palettes = [paletteOf([5, 6, 7])];
  const skinned = submesh(0, {joints:[0, 1]});
  assert.deepEqual([...submeshJointSet(skinned, palettes)].sort((a, b) => a - b), [5, 6],
    "slots are flattened palette indices, so only multiples of 3 name an entry");
  const rigid = {...submesh(1, {joints:[]}), paletteIndex:0};
  assert.deepEqual([...submeshJointSet(rigid, palettes)].sort((a, b) => a - b), [5, 6, 7],
    "a rigid submesh uses its whole palette");
  assert.deepEqual([...submeshJointSet(skinned, undefined)], []);
});

test("a duplicated surface is hidden only where a row and a bone region remain", () => {
  const model = modelOf([submesh(0), submesh(1), submesh(2)]);
  const rows = rowsOf(["A", [0, 2]], ["B", [1]]);
  const plan = coherentPlan(model, rows);
  assert.deepEqual([...plan.hidden], [2], "the lowest-index coincident surface is the preferred keeper");
  assert.equal(plan.rowsTotal, 2);
  assert.equal(plan.rowsKept, 2, "no row loses its last visible submesh");
  assert.equal(plan.reasons.row, 1);
  assert.equal(plan.examinedPairs, 3);
  assert.equal(plan.unexaminedPairs, 0);
});

test("a duplicate with a bone the keeper does not animate is kept (region fail-safe)", () => {
  const model = modelOf([submesh(0, {joints:[0]}), submesh(1, {joints:[1]})], [paletteOf([0, 1])]);
  const plan = coherentPlan(model, rowsOf(["A", [0, 1]]));
  assert.equal(plan.hidden.size, 0, "the only surface of the second bone region is never hidden");
  assert.ok(plan.reasons.region >= 1, "the refused decision is counted, not silently dropped");
  assert.equal(plan.rowsKept, 1);
});

test("the row fail-safe keeps a single-submesh row visible", () => {
  const model = modelOf([submesh(0), submesh(1)]);
  const plan = coherentPlan(model, rowsOf(["A", [0]], ["B", [1]]));
  assert.equal(plan.hidden.size, 0);
  assert.ok(plan.reasons.row >= 1);
  assert.equal(plan.rowsKept, 2);
  assert.match(coherentSummary(plan), /1 duplicate decision\(s\) not applied/);
});

test("submeshes that share no space are never compared", () => {
  const model = modelOf([submesh(0), submesh(1, {offset:[1000, 0, 0]})]);
  const plan = coherentPlan(model, rowsOf(["A", [0, 1]]));
  assert.equal(plan.examinedPairs, 0);
  assert.equal(plan.pairs.length, 0);
  assert.equal(plan.hidden.size, 0);
});

test("distinct material content is never hidden by proximity alone", () => {
  const model = modelWithMaterials([submesh(0, {material:0}), submesh(1, {material:1})],
    [materialRecord(10), materialRecord(20)]);
  const plan = coherentPlan(model, rowsOf(["A", [0, 1]]));
  assert.equal(plan.hidden.size, 0, "two different textures at one surface are a layered element, not a duplicate");
  assert.equal(plan.reasons.material, 1);
  assert.equal(plan.refused.length, 1);
  assert.equal(plan.refused[0].reason, "material");
  assert.match(coherentSummary(plan), /1 refused by the material guard/);
});

test("identical material content at different indices is a true duplicate", () => {
  const model = modelWithMaterials([submesh(0, {material:0}), submesh(1, {material:1})],
    [materialRecord(10), materialRecord(10)]);
  const plan = coherentPlan(model, rowsOf(["A", [0, 1]]));
  assert.equal(plan.hidden.size, 1);
  assert.deepEqual([...plan.hidden], [1], "identical content is a duplicate even though the index differs");
  assert.equal(plan.reasons.material, 0);
});

test("the keeper preference preserves material content", () => {
  // Source 1 carries two materials (two primitives), source 0 only one of them.
  const second = {...submesh(1, {material:1}), index:99};
  const model = modelWithMaterials([submesh(0, {material:0}), submesh(1, {material:0}), second],
    [materialRecord(10), materialRecord(20)]);
  const records = [
    {source:0, materialSignatures:new Set([materialSignature(model, 0)]), triangles:2},
    {source:1, materialSignatures:new Set([materialSignature(model, 0), materialSignature(model, 1)]), triangles:4}
  ];
  assert.equal(preferKeeper(records[0], records[1]), records[1], "the richer material carrier is the keeper");
  const plan = coherentPlan(model, rowsOf(["A", [0, 1]]));
  assert.equal(plan.hidden.has(0), true);
  assert.equal(plan.hidden.has(1), false);
});

test("the plan is deterministic and the summary is always labelled heuristic", () => {
  const model = modelOf([submesh(0), submesh(1), submesh(2)]);
  const rows = rowsOf(["A", [0, 2]], ["B", [1]]);
  const first = coherentPlan(model, rows), second = coherentPlan(model, rows);
  assert.deepEqual([...first.hidden], [...second.hidden]);
  assert.deepEqual(first.applied, second.applied);
  const summary = coherentSummary(first);
  assert.ok(summary.startsWith(COHERENT_LABEL));
  assert.ok(summary.includes(COHERENT_TAGLINE));
  assert.match(summary, /clothing or body/);
  assert.match(COHERENT_HINT, /Heuristic - not a game-defined default/);
  assert.match(coherentSummary(coherentPlan(modelOf([]), [])), /nothing hidden/);
});

test("the work budget is reported, never silently exceeded", () => {
  const model = modelOf([submesh(0), submesh(1)]);
  const plan = coherentPlan(model, rowsOf(["A", [0, 1]]), {budget:0});
  assert.equal(plan.work, 0);
  assert.equal(plan.unexaminedPairs, 1);
  assert.equal(plan.hidden.size, 0);
  assert.match(coherentSummary(plan), /1 pair\(s\) not examined/);
  assert.equal(MAX_VERTEX_VISITS, 20000000);
  assert.deepEqual(COHERENT_THRESHOLDS, {closeDistance:1.5, closeFraction:0.95, meanDistance:0.8});
});

// ---- Real corpus: read the private extraction in place, skip when absent ----
const CORPUS = process.env.EIGETSU_MODEL_STATE_CORPUS ?? "E:\\FateSR-Private-Extraction-f2daff3\\payloads";
const ANCHOR = join(CORPUS, "b6e28c40", "0x81cec982", "000000001d30_b5ed3fea.g1m");
const IORI = join(CORPUS, "b6e28c40", "0xb9772fd4", "000000001c50_30d1683c.g1m");
function anchorPath() {
  if (existsSync(ANCHOR)) return ANCHOR;
  if (!existsSync(CORPUS)) return null;
  const stack = [CORPUS];
  while (stack.length) {
    const dir = stack.pop();
    for (const item of readdirSync(dir, {withFileTypes:true})) {
      const full = join(dir, item.name);
      if (item.isDirectory()) stack.push(full);
      else if (/_81cec982\.g1m$/i.test(item.name)) return full;
    }
  }
  return null;
}
function anchorRows(model) {
  const materialOf = new Map();
  for (const mesh of model.submeshes ?? [])
    if (!materialOf.has(mesh.sourceIndex ?? mesh.index)) materialOf.set(mesh.sourceIndex ?? mesh.index, mesh.material);
  return meshGroupRows(model.meshGroups ?? [])
    .map(row => ({...row, indices:new Set([...row.indices].filter(index => materialOf.has(index)))}))
    .filter(row => row.indices.size);
}
function visibleMaterialSignatures(model, rows, hidden) {
  const signatures = new Set();
  for (const row of rows) for (const source of row.indices) {
    if (hidden.has(source)) continue;
    for (const mesh of model.submeshes ?? []) {
      if ((mesh.sourceIndex ?? mesh.index) !== source) continue;
      signatures.add(materialSignature(model, mesh.material));
    }
  }
  return signatures;
}

test("real corpus: the demo Saber anchors reproduce on the baseline plan",
  {skip: !anchorPath() ? "extraction not present" : false, timeout: 600000}, () => {
    const model = parseG1M(readFileSync(anchorPath()));
    const rows = anchorRows(model);
    assert.equal(rows.length, 14, "the investigation's 14 inspector rows");
    assert.equal(triangleCount(model.submeshes).total, 114185, "the investigation's 114,185 ordinary triangles");
    let clothTriangles = 0;
    for (const mesh of model.clothSubmeshes ?? []) clothTriangles += Math.floor((mesh.indices?.length ?? 0) / 3);
    assert.equal(clothTriangles, 4416);
    assert.equal(114185 + clothTriangles, 118601, "total triangles in the file");

    const baseline = coherentPlanBaseline(model, rows);
    assert.deepEqual([...baseline.hidden].sort((a, b) => a - b),
      [1, 3, 6, 7, 8, 11, 13, 18, 20, 22, 33, 34, 36, 38, 48, 61], "the pre-remediation plan, kept comparable");
    const pair = (plan, source, keeper) => plan.pairs.find(entry => entry.source === source && entry.keeper === keeper);
    assert.ok(pair(baseline, 34, 63), "feet pair #34/#63 detected");
    assert.ok(pair(baseline, 36, 38) && pair(baseline, 38, 39), "face triple detected");
    assert.ok(pair(baseline, 48, 47), "arm pair #48/#47 detected");
    assert.equal(baseline.hidden.has(49), false, "the only submesh of its row is never hidden");
  });

test("real corpus: the material guard protects Saber's layered surfaces",
  {skip: !anchorPath() ? "extraction not present" : false, timeout: 600000}, () => {
    const model = parseG1M(readFileSync(anchorPath()));
    const rows = anchorRows(model);
    const plan = coherentPlan(model, rows);
    const baseline = coherentPlanBaseline(model, rows);
    for (const source of [6, 7, 8, 33]) {
      assert.equal(baseline.hidden.has(source), true, "#" + source + " was hidden before the remediation");
      assert.equal(plan.hidden.has(source), false, "#" + source + " keeps its surface after the remediation");
    }
    const visible = visibleMaterialSignatures(model, rows, plan.hidden);
    for (const source of [6, 7, 8, 33]) for (const mesh of model.submeshes ?? []) {
      if ((mesh.sourceIndex ?? mesh.index) !== source) continue;
      assert.ok(visible.has(materialSignature(model, mesh.material)), "#" + source + " material content still visible");
    }
    assert.deepEqual([...plan.hidden].sort((a, b) => a - b), [11, 22], "the guarded plan is pinned");
    assert.equal(plan.reasons.material, 38, "every former hide with different material content is refused");
    assert.equal(plan.refused.length, 38);
    assert.equal(plan.rowsKept, 14);
    assert.equal(plan.unexaminedPairs, 0);
    assert.deepEqual([...coherentPlan(model, rows).hidden], [...plan.hidden], "deterministic");
  });

test("real corpus: the material guard protects Iori's layered surfaces",
  {skip: !existsSync(IORI) ? "extraction not present" : false, timeout: 600000}, () => {
    const model = parseG1M(readFileSync(IORI));
    const rows = anchorRows(model);
    assert.equal(rows.length, 11);
    const baseline = coherentPlanBaseline(model, rows);
    const plan = coherentPlan(model, rows);
    for (const source of [42, 44, 45, 46]) {
      assert.equal(baseline.hidden.has(source), true, "#" + source + " was hidden before the remediation");
    }
    for (const source of [42, 44, 45]) assert.equal(plan.hidden.has(source), false);
    // #46 is hidden against #44, whose material content is byte-identical, so
    // its material content survives even though the submesh itself does not.
    assert.equal(plan.hidden.has(46), true);
    const visible = visibleMaterialSignatures(model, rows, plan.hidden);
    for (const source of [42, 44, 45, 46]) for (const mesh of model.submeshes ?? []) {
      if ((mesh.sourceIndex ?? mesh.index) !== source) continue;
      assert.ok(visible.has(materialSignature(model, mesh.material)), "#" + source + " material content still visible");
    }
    assert.deepEqual([...plan.hidden].sort((a, b) => a - b), [13, 29, 46], "the guarded plan is pinned");
    assert.equal(plan.refused.length, 38);
    assert.equal(plan.reasons.material, 38);
  });
