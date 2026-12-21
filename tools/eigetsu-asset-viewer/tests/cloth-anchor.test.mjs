// SPDX-License-Identifier: GPL-3.0-only
// C2 anchoring: matrix math, parent-bone transform validation and the
// per-node record exposure. Synthetic skeletons only; no game data.
import test from "node:test";
import assert from "node:assert/strict";
import {computeWorlds} from "../src/skeleton.js";
import {
  ANCHOR_MODES, anchorMode, anchorPositions, blendAnchorPoint, identityMat4,
  invertAffineMat4, multiplyMat4, parentAnchorMatrix, perNodeRecordRows,
  perNodeRecordSummary, transformPoint, PER_NODE_EVIDENCE
} from "../src/cloth-anchor.js";

// A small chain: root at the origin, then two children along +Y.
function chain() {
  return [
    {scale: [1, 1, 1], parent: -1, rotation: [0, 0, 0, 1], translation: [0, 0, 0], w: 1},
    {scale: [1, 1, 1], parent: 0, rotation: [0, 0, 0, 1], translation: [0, 2, 0], w: 1},
    {scale: [1, 1, 1], parent: 1, rotation: [0, 0, 0, 1], translation: [0, 3, 0], w: 1}
  ];
}
const rotation = (angle, axis) => {
  const n = Math.hypot(...axis), s = Math.sin(angle / 2);
  return [axis[0] / n * s, axis[1] / n * s, axis[2] / n * s, Math.cos(angle / 2)];
};
const maxDrift = (a, b) => {
  let drift = 0;
  for (let i = 0; i < a.length; i++) drift = Math.max(drift, Math.abs(a[i] - b[i]));
  return drift;
};

test("matrix helpers agree with the skeleton conventions", () => {
  const joints = chain();
  const bind = computeWorlds(joints);
  const m = bind[2]; // root * translate(0,2,0) * translate(0,3,0)
  const identity = identityMat4();
  assert.ok(maxDrift(multiplyMat4(m, identity), m) < 1e-12);
  assert.ok(maxDrift(multiplyMat4(identity, m), m) < 1e-12);
  const inverse = invertAffineMat4(m);
  assert.ok(inverse);
  assert.ok(maxDrift(multiplyMat4(m, inverse), identity) < 1e-12);
  assert.deepEqual(transformPoint(identity, [1, 2, 3]), [1, 2, 3]);
  assert.deepEqual(transformPoint(m, [0, 0, 0]), [0, 5, 0]);
  // A singular matrix is rejected instead of producing garbage.
  assert.equal(invertAffineMat4(new Float64Array(16)), null);
  assert.equal(invertAffineMat4(new Float64Array([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])), null);
});

test("parent anchor is the identity at rest", () => {
  const bind = computeWorlds(chain());
  const rest = new Float64Array([0.5, 1, -2, 4, 5, 6]);
  const matrix = parentAnchorMatrix(bind[1], bind[1]);
  assert.ok(maxDrift(matrix, identityMat4()) < 1e-12);
  assert.ok(maxDrift(anchorPositions(matrix, rest), rest) < 1e-12, "rest identity is necessary");
});

// Coordinate-space validation: a point bound to a bone must move exactly like a
// render-mesh vertex bound to that same bone. Rest identity alone cannot tell
// the two spaces apart, so the check runs under a moved pose, and a point in a
// deliberately different space must fail it.
test("moved-pose consistency validates the shared coordinate space", () => {
  const joints = chain();
  const bind = computeWorlds(joints);
  const pose = new Map([[1, {rotation: rotation(0.7, [1, 0, 0])}]]);
  const worlds = computeWorlds(joints, pose);
  const matrix = parentAnchorMatrix(bind[1], worlds[1]);
  const point = [0.4, 2.1, -1.3];
  // Independent evidence: the renderer's own skinning formula for a vertex
  // fully weighted to joint 1 is world * inverseBind * position.
  const skinned = transformPoint(multiplyMat4(worlds[1], invertAffineMat4(bind[1])), point);
  const anchored = transformPoint(matrix, point);
  assert.ok(maxDrift(anchored, skinned) < 1e-12, "same space, same transform");
  // At rest both are identical for ANY space, so the rest check cannot
  // discriminate - documented by construction:
  assert.ok(maxDrift(transformPoint(parentAnchorMatrix(bind[1], bind[1]), point), point) < 1e-12);
  // A cloth point and a mesh point at a known distance: a rigid anchor
  // transform preserves that distance. If the cloth point were stored in a
  // different space F (here scaled and shifted), treating it as model space
  // would break the preserved distance under the moved pose - while at rest
  // every space still agrees, because the transform is the identity.
  const meshPoint = [0.1, 2.2, -0.9];
  const skinnedMesh = transformPoint(multiplyMat4(worlds[1], invertAffineMat4(bind[1])), meshPoint);
  const restDistance = Math.hypot(point[0] - meshPoint[0], point[1] - meshPoint[1], point[2] - meshPoint[2]);
  const movedDistance = Math.hypot(...transformPoint(matrix, point).map((x, k) => x - skinnedMesh[k]));
  assert.ok(Math.abs(movedDistance - restDistance) < 1e-6, "the same-space distance is preserved");
  const foreign = [point[0] * 2 + 10, point[1] * 2, point[2] * 2 - 5];
  const foreignMoved = Math.hypot(...transformPoint(matrix, foreign).map((x, k) => x - skinned[k]));
  assert.ok(Math.abs(foreignMoved - restDistance) > 1e-3, "the moved-pose check discriminates spaces");
  assert.ok(maxDrift(transformPoint(parentAnchorMatrix(bind[1], bind[1]), foreign), foreign) < 1e-12,
    "the foreign point still passes the rest check");
});

// The discriminating test for the per-node index space: at rest every
// candidate assignment is identical (B(0) B(0)^-1 = I), so only an isolated
// bone movement can separate them.
test("isolated bone movement discriminates index assignments", () => {
  const joints = chain();
  const bind = computeWorlds(joints);
  const pose = new Map([[1, {rotation: rotation(0.6, [0, 1, 0])}]]);
  const worlds = computeWorlds(joints, pose);
  const deltas = worlds.map((world, j) => multiplyMat4(world, invertAffineMat4(bind[j])));
  const point = [1, 2, 3];
  const weights = [0.8, 0.2, 0, 0];
  // Joint 0 (the root) stays fixed while joint 1 rotates; a child of joint 1
  // would share its delta, so the discriminating pair uses the root.
  const restA = blendAnchorPoint(weights, [1, 0, 0, 0], bind.map((_, j) => identityMat4()), point);
  const restB = blendAnchorPoint(weights, [0, 1, 0, 0], bind.map((_, j) => identityMat4()), point);
  assert.ok(maxDrift(restA, restB) < 1e-12, "rest identity cannot discriminate the assignments");
  const movedA = blendAnchorPoint(weights, [1, 0, 0, 0], deltas, point);
  const movedB = blendAnchorPoint(weights, [0, 1, 0, 0], deltas, point);
  assert.ok(maxDrift(movedA, movedB) > 1e-3, "the isolated movement separates them");
  // The moving joint's contribution is exactly its delta.
  const onlyOne = blendAnchorPoint([1, 0, 0, 0], [1, 0, 0, 0], deltas, point);
  assert.ok(maxDrift(onlyOne, transformPoint(deltas[1], point)) < 1e-12);
  // An index without a delta is refused, never silently dropped.
  assert.equal(blendAnchorPoint([1, 0, 0, 0], [9, 0, 0, 0], deltas, point), null);
});

test("anchoring modes label their evidence", () => {
  assert.deepEqual(ANCHOR_MODES.map(mode => mode.id), ["static", "parent", "per-node"]);
  assert.equal(anchorMode("static").selectable, true);
  assert.equal(anchorMode("parent").selectable, true);
  assert.match(anchorMode("parent").label, /approximation/);
  assert.equal(anchorMode("per-node").selectable, false);
  assert.equal(anchorMode("per-node").evidence, "Unknown");
  assert.match(anchorMode("per-node").note, /index space is Unknown/);
  assert.throws(() => anchorMode("nope"), /Unknown anchoring mode/);
});

test("per-node records are exposed read-only with evidence labels", () => {
  const V = 4;
  const grid = {
    nodeCount: V,
    nodes: [{flag: 1}, {flag: 1}, {flag: 0}, {flag: 0}],
    skin: {
      weights: Float32Array.from([1, 0, 0, 0, 0.25, 0.75, 0, 0, 0, 0, 0, 0, 0.5, 0.5, 0, 0]),
      counts: Uint32Array.from([1, 2, 0, 2]),
      indices: Uint8Array.from([0, 0, 0, 0, 1, 2, 0, 0, 0, 0, 0, 0, 3, 4, 0, 0])
    }
  };
  const {rows, total, shown} = perNodeRecordRows(grid, {limit: 3});
  assert.equal(total, V);
  assert.equal(shown, 3);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0].weights, [1, 0, 0, 0]);
  assert.deepEqual(rows[1].indices, [1, 2, 0, 0]);
  assert.equal(rows[0].pinned, true);
  assert.equal(rows[2].pinned, false);
  const summary = perNodeRecordSummary(grid);
  assert.match(summary, /4 records/);
  assert.match(summary, /index space Unknown/);
  assert.equal(perNodeRecordSummary({nodeCount: V, nodes: []}), "No per-node records decoded for this grid.");
  assert.deepEqual(perNodeRecordRows({nodeCount: 0, nodes: []}), {rows: [], total: 0, shown: 0});
  assert.ok(PER_NODE_EVIDENCE.some(row => row.value.startsWith("Unknown")));
  assert.ok(PER_NODE_EVIDENCE.some(row => row.value.startsWith("Strongly supported")));
  assert.ok(PER_NODE_EVIDENCE.some(row => row.value.startsWith("Hypothesis")));
  assert.ok(PER_NODE_EVIDENCE.some(row => row.value.startsWith("Verified")));
});

test("parent anchors reject perspective matrices",()=>{
  const perspective=identityMat4();
  perspective[3]=0.25;
  assert.equal(invertAffineMat4(perspective),null);
  assert.throws(()=>parentAnchorMatrix(identityMat4(),perspective),/finite and affine/);
});
