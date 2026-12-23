// SPDX-License-Identifier: GPL-3.0-only
// Unit tests for the Coherent (heuristic) preset: duplicate detection from
// measured structure only, the bone/row fail-safes, determinism, the work
// budget and the summary labels. The real-corpus test at the end reads the
// private extraction in place (skips when absent) and reproduces the
// investigation's anchors: 14 rows, 114,185 triangles and its coincident
// pairs.
import test from "node:test";
import assert from "node:assert/strict";
import {existsSync, readFileSync, readdirSync} from "node:fs";
import {join} from "node:path";
import {
  COHERENT_LABEL, COHERENT_TAGLINE, COHERENT_HINT, COHERENT_THRESHOLDS, MAX_VERTEX_VISITS,
  coherentPlan, coherentSummary, submeshJointSet
} from "../src/coherent-preset.js";
import {meshGroupRows, triangleCount} from "../src/mesh-groups.js";
import {parseG1M} from "../src/formats.js";

const QUAD = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]];
function paletteOf(joints) {
  return joints.map(joint => ({mappingId:0, physics:0, joint}));
}
// A flat quad submesh. joints are palette entry positions (skinned slots are
// stored as entry * 3, like the decoder's flattened palette indices).
function submesh(source, {offset = [0, 0, 0], material = 0, paletteIndex = 0, joints = [0]} = {}) {
  const positions = new Float32Array(QUAD.flatMap(point =>
    [point[0] + offset[0], point[1] + offset[1], point[2] + offset[2]]));
  const normals = new Float32Array(QUAD.flatMap(() => [0, 0, 1]));
  const skin = joints.length
    ? {weights:new Float32Array(QUAD.length * 4), joints:Uint8Array.from(joints.flatMap(joint => [joint * 3, joint * 3, joint * 3, joint * 3]))}
    : null;
  return {index:source, sourceIndex:source, material, paletteIndex, positions, normals,
    indices:new Uint16Array([0, 1, 2, 0, 2, 3]), skin};
}
function modelOf(submeshes, palettes = [paletteOf([0])]) {
  return {submeshes, palettes};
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
  assert.deepEqual([...plan.hidden], [0], "one of the coincident submeshes is hidden");
  assert.equal(plan.rowsTotal, 2);
  assert.equal(plan.rowsKept, 2, "no row loses its last visible submesh");
  assert.equal(plan.reasons.row, 1);
  assert.equal(plan.reasons.keeper, 3);
  assert.equal(plan.examinedPairs, 3);
  assert.equal(plan.unexaminedPairs, 0);
});

test("a duplicate with a bone the keeper does not animate is kept (region fail-safe)", () => {
  const model = modelOf([submesh(0, {joints:[0]}), submesh(1, {joints:[1]}), submesh(2, {joints:[0]})],
    [paletteOf([0, 1])]);
  const rows = rowsOf(["A", [0, 2]], ["B", [1]]);
  const plan = coherentPlan(model, rows);
  assert.equal(plan.hidden.has(1), false, "the only surface of the second bone region is never hidden");
  assert.ok(plan.reasons.region >= 1, "the refused decision is counted, not silently dropped");
  assert.equal(plan.rowsKept, 2);
});

test("the row fail-safe keeps a single-submesh row visible", () => {
  const model = modelOf([submesh(0), submesh(1)]);
  const plan = coherentPlan(model, rowsOf(["A", [0]], ["B", [1]]));
  assert.equal(plan.hidden.size, 0);
  assert.ok(plan.reasons.row >= 1);
  assert.equal(plan.rowsKept, 2);
  assert.match(coherentSummary(plan), /2 duplicate decision\(s\) not applied/);
});

test("submeshes that share no space are never compared", () => {
  const model = modelOf([submesh(0), submesh(1, {offset:[1000, 0, 0]})]);
  const plan = coherentPlan(model, rowsOf(["A", [0, 1]]));
  assert.equal(plan.examinedPairs, 0);
  assert.equal(plan.pairs.length, 0);
  assert.equal(plan.hidden.size, 0);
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

test("real corpus: the demo Saber anchors reproduce on the coherent plan",
  {skip: !anchorPath() ? "extraction not present" : false, timeout: 600000}, () => {
    const path = anchorPath();
    const model = parseG1M(readFileSync(path));
    const materialOf = new Map();
    for (const mesh of model.submeshes ?? [])
      if (!materialOf.has(mesh.sourceIndex ?? mesh.index)) materialOf.set(mesh.sourceIndex ?? mesh.index, mesh.material);
    const rows = meshGroupRows(model.meshGroups ?? [])
      .map(row => ({...row, indices:new Set([...row.indices].filter(index => materialOf.has(index)))}))
      .filter(row => row.indices.size);
    assert.equal(rows.length, 14, "the investigation's 14 inspector rows");
    assert.equal(triangleCount(model.submeshes).total, 114185, "the investigation's 114,185 ordinary triangles");
    let clothTriangles = 0;
    for (const mesh of model.clothSubmeshes ?? []) clothTriangles += Math.floor((mesh.indices?.length ?? 0) / 3);
    assert.equal(clothTriangles, 4416);
    assert.equal(114185 + clothTriangles, 118601, "total triangles in the file");

    const plan = coherentPlan(model, rows);
    const pair = (source, keeper) => plan.pairs.find(entry => entry.source === source && entry.keeper === keeper);
    // Feet layers #34/#63. The investigation's sampled estimate was ~0.5
    // units; the exact nearest-vertex mean is lower, so the sub-unit anchor
    // holds either way.
    const feet = pair(34, 63);
    assert.ok(feet, "feet pair #34/#63 detected");
    assert.equal(feet.closeFraction, 1);
    assert.ok(feet.meanDistance <= COHERENT_THRESHOLDS.meanDistance, "feet pair separated by less than one unit");
    assert.ok(plan.hidden.has(34));
    // Face triple #36/#38/#39 (list-2 only).
    assert.ok(pair(36, 38), "face pair #36/#38 detected");
    assert.ok(pair(36, 39) && pair(38, 39), "face pair #36/#39 and #38/#39 detected");
    assert.ok(plan.hidden.has(36) && plan.hidden.has(38), "two of the three face layers are hidden");
    // Arm layers #47/#48/#49: 48 and 49 are duplicates of 47; 49 is the only
    // submesh of its row, so the row fail-safe keeps it and counts the skip.
    assert.ok(pair(48, 47), "arm pair #48/#47 detected");
    assert.ok(pair(49, 47), "arm pair #49/#47 detected");
    assert.ok(plan.hidden.has(48));
    assert.equal(plan.hidden.has(49), false, "the only submesh of its row is never hidden");
    assert.ok(plan.reasons.row >= 1);

    assert.equal(plan.rowsTotal, 14);
    assert.equal(plan.rowsKept, 14, "every material row keeps a visible submesh");
    assert.equal(plan.unexaminedPairs, 0, "the demo model fits the work budget");
    assert.deepEqual([...coherentPlan(model, rows).hidden], [...plan.hidden], "deterministic");
  });
