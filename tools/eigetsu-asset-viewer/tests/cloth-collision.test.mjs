// SPDX-License-Identifier: GPL-3.0-only
// C4 optional collision mode: frictionless positional projection of cloth
// nodes against COLL-derived sphere/capsule colliders. Synthetic geometry
// only; no game data is embedded.
import test from "node:test";
import assert from "node:assert/strict";
import {ClothSim, COLLISION_EVIDENCE} from "../src/cloth-sim.js";

// A w x r rectangle of cloth nodes with the verified link arithmetic.
function grid({w = 2, r = 2, spacing = 1, offset = [0, 0, 0], flagRows = 0} = {}) {
  const nodes = [];
  for (let i = 0; i < w * r; i++) {
    const row = Math.floor(i / w), col = i % w;
    nodes.push({
      position: [offset[0] + col * spacing, offset[1] + row * spacing, offset[2]],
      normal: [0, 0, 1],
      left: col ? i - 1 : -1, right: col < w - 1 ? i + 1 : -1,
      down: row ? i - w : -1, up: row < r - 1 ? i + w : -1,
      flag: row < flagRows ? 1 : 0
    });
  }
  return {width: w, rows: r, nodeCount: w * r, edgeCount: 2 * w * r - w - r,
    pinnedNodes: flagRows * w, pinnedRows: flagRows || null, nodes};
}

// One node: the smallest solver state, so a collider test touches exactly one
// point.
function pointGrid(position = [0, 0, 0]) {
  return {width: 1, rows: 1, nodeCount: 1, edgeCount: 0, pinnedNodes: 0, pinnedRows: null,
    nodes: [{position: [...position], normal: [0, 0, 1], left: -1, right: -1, down: -1, up: -1, flag: 0}]};
}

// Model-space state for one node (the solver stores normalized coordinates).
function setNodeModel(sim, index, position, prev = position) {
  for (let k = 0; k < 3; k++) {
    sim.positions[index * 3 + k] = (position[k] - sim.origin[k]) / sim.scale;
    sim.prev[index * 3 + k] = (prev[k] - sim.origin[k]) / sim.scale;
  }
}
function nodeOf(sim, index) {
  const out = new Float64Array(sim.nodeCount * 3);
  sim.copyModelPositions(out);
  return [out[index * 3], out[index * 3 + 1], out[index * 3 + 2]];
}
const close = (a, b, tolerance = 1e-9) => Math.abs(a - b) <= tolerance;

test("collision is off by default and the toggle is independent of the colliders", () => {
  const sim = new ClothSim(grid());
  assert.equal(sim.collisionEnabled, false);
  assert.equal(sim.colliderCount, 0);
  assert.equal(sim.collisionContacts, 0);
  sim.setColliders([{type: "sphere", center: [0.5, 0.5, 0], radius: 10}]);
  assert.equal(sim.colliderCount, 1);
  assert.equal(sim.collisionEnabled, false, "setting colliders never enables the mode");
  assert.equal(sim.projectColliders(), 0, "the projection does nothing while disabled");
  sim.setCollisionEnabled(true);
  assert.ok(sim.projectColliders() > 0, "enabling the mode starts projecting");
  sim.setCollisionEnabled(false);
  assert.equal(sim.projectColliders(), 0);
  // The toggle is separate from the collider list: clearing it keeps the list.
  sim.setCollisionEnabled(true).clearColliders();
  assert.equal(sim.colliderCount, 0);
  assert.equal(sim.collisionEnabled, true);
});

test("collision workload is rejected atomically when over budget", () => {
  const sim = new ClothSim(grid(), {substeps:16, iterations:64});
  const shapes = Array.from({length:500}, () => ({type:"sphere", center:[0,0,0], radius:1}));
  sim.setColliders(shapes);
  assert.ok(sim.collisionWorkEstimate > 2_000_000);
  assert.throws(() => sim.setCollisionEnabled(true), /Collision workload exceeds/);
  assert.equal(sim.collisionEnabled, false);
  sim.setParameters({substeps:1, iterations:1}).setCollisionEnabled(true);
  assert.throws(() => sim.setParameters({substeps:16, iterations:64}), /Collision workload exceeds/);
  assert.equal(sim.params.substeps, 1);
  sim.clearColliders().setParameters({substeps:16, iterations:64});
  assert.throws(() => sim.setColliders(shapes), /Collision workload exceeds/);
  assert.equal(sim.colliderCount, 0);
});

test("a sphere collider projects outside, inside and zero-distance nodes", () => {
  const sim = new ClothSim(pointGrid());
  sim.setColliders([{type: "sphere", center: [0, 0, 0], radius: 2}]).setCollisionEnabled(true);
  // Outside (and exactly on the surface): untouched.
  setNodeModel(sim, 0, [3, 0, 0]);
  assert.equal(sim.projectColliders(), 0);
  assert.deepEqual(nodeOf(sim, 0), [3, 0, 0]);
  setNodeModel(sim, 0, [2, 0, 0]);
  assert.equal(sim.projectColliders(), 0, "a node on the surface is not inside");
  // Inside: the nearest surface point is along the radial direction.
  setNodeModel(sim, 0, [1, 0, 0]);
  assert.equal(sim.projectColliders(), 1);
  assert.deepEqual(nodeOf(sim, 0), [2, 0, 0]);
  // Deep inside, off the centre.
  setNodeModel(sim, 0, [0.3, -0.4, 0]);
  sim.projectColliders();
  const p = nodeOf(sim, 0);
  assert.ok(close(Math.hypot(...p), 2));
  assert.ok(close(p[0] / p[1], 0.3 / -0.4), "the direction is preserved");
  // Zero distance (exact centre): deterministic +Y tie-break.
  setNodeModel(sim, 0, [0, 0, 0]);
  sim.projectColliders();
  assert.deepEqual(nodeOf(sim, 0), [0, 2, 0]);
});

test("a capsule collider projects onto the nearest point of its axis segment", () => {
  const sim = new ClothSim(pointGrid());
  sim.setColliders([{type: "capsule", a: [0, 0, 0], b: [4, 0, 0], radius: 1}]).setCollisionEnabled(true);
  // Beside the axis: radial projection.
  setNodeModel(sim, 0, [2, 0.5, 0]);
  assert.equal(sim.projectColliders(), 1);
  assert.deepEqual(nodeOf(sim, 0), [2, 1, 0]);
  // Zero distance on the axis: deterministic perpendicular (+Z for an X axis).
  setNodeModel(sim, 0, [2, 0, 0]);
  sim.projectColliders();
  assert.deepEqual(nodeOf(sim, 0), [2, 0, 1]);
  // At the segment end the nearest axis point is the endpoint itself.
  setNodeModel(sim, 0, [4, 0, 0]);
  sim.projectColliders();
  assert.deepEqual(nodeOf(sim, 0), [4, 0, 1]);
  // Outside the radius: untouched.
  setNodeModel(sim, 0, [2, 2, 0]);
  assert.equal(sim.projectColliders(), 0);
  // A degenerate capsule (a == b) behaves exactly like a sphere.
  sim.setColliders([{type: "capsule", a: [1, 0, 0], b: [1, 0, 0], radius: 2}]);
  setNodeModel(sim, 0, [1, 0, 0]);
  sim.projectColliders();
  assert.deepEqual(nodeOf(sim, 0), [1, 2, 0]);
});

test("short capsules still use their segment interior", () => {
  const sim = new ClothSim(pointGrid());
  sim.setColliders([{type:"capsule", a:[0,0,0], b:[1e-7,0,0], radius:1e-8}]).setCollisionEnabled(true);
  setNodeModel(sim, 0, [5e-8, 5e-9, 0]);
  assert.equal(sim.projectColliders(), 1);
  assert.ok(close(nodeOf(sim,0)[1], 1e-8, 1e-15));
});

test("projection keeps tangential velocity and removes only the inward normal part", () => {
  const sim = new ClothSim(pointGrid());
  sim.setColliders([{type: "sphere", center: [0, 0, 0], radius: 2}]).setCollisionEnabled(true);
  const velocity = () => [0, 1, 2].map(k => sim.positions[k] - sim.prev[k]);
  // Moving inward: the normal component is removed (no restitution).
  setNodeModel(sim, 0, [1, 0, 0], [2, 0, 0]);
  sim.projectColliders();
  assert.deepEqual(nodeOf(sim, 0), [2, 0, 0]);
  assert.ok(close(velocity()[0], 0), "inward velocity removed");
  // Moving tangentially: the velocity survives.
  setNodeModel(sim, 0, [1, 0, 0], [1, -1, 0]);
  sim.projectColliders();
  assert.ok(close(velocity()[1], 1), "tangential velocity kept");
  // Moving outward: the velocity survives.
  setNodeModel(sim, 0, [1, 0, 0], [0, 0, 0]);
  sim.projectColliders();
  assert.ok(close(velocity()[0], 1), "outward velocity kept");
});

test("a pinned node is never moved by a collider", () => {
  const g = pointGrid();
  g.nodes[0].flag = 1;
  const sim = new ClothSim(g);
  sim.setColliders([{type: "sphere", center: [0, 0, 0], radius: 2}]).setCollisionEnabled(true);
  setNodeModel(sim, 0, [0, 0, 0]);
  assert.equal(sim.projectColliders(), 0);
  assert.deepEqual(nodeOf(sim, 0), [0, 0, 0]);
});

test("colliders are converted from model space into the solver's normalized space", () => {
  const sim = new ClothSim(grid({w: 2, r: 2, spacing: 2, offset: [10, 20, 30]}));
  sim.setColliders([{type: "sphere", center: [10, 20, 30], radius: 4}]);
  const collider = sim.colliders[0];
  for (let k = 0; k < 3; k++)
    assert.ok(close(collider.center[k], ([10, 20, 30][k] - sim.origin[k]) / sim.scale));
  assert.equal(collider.radius, 4 / sim.scale);
  setNodeModel(sim, 0, [10, 20, 30]);
  sim.setCollisionEnabled(true);
  sim.projectColliders();
  const p = nodeOf(sim, 0);
  assert.ok(close(Math.hypot(p[0] - 10, p[1] - 20, p[2] - 30), 4), "the surface is at the model-space radius");
});

test("invalid collider shapes are rejected instead of guessed", () => {
  const sim = new ClothSim(pointGrid());
  assert.throws(() => sim.setColliders([{type: "sphere", center: [0, 0, 0], radius: 0}]), /radius/);
  assert.throws(() => sim.setColliders([{type: "sphere", center: [0, 0, 0], radius: -1}]), /radius/);
  assert.throws(() => sim.setColliders([{type: "sphere", center: [NaN, 0, 0], radius: 1}]), /finite/);
  assert.throws(() => sim.setColliders([{type: "sphere", center: [0, 0], radius: 1}]), /finite/);
  assert.throws(() => sim.setColliders([{type: "capsule", a: [0, 0, 0], b: [1, 0], radius: 1}]), /finite/);
  assert.throws(() => sim.setColliders([{type: "box", center: [0, 0, 0]}]), /Unknown collider/);
  assert.throws(() => sim.setColliders("nope"), /array/);
});

test("a falling node settles on the sphere without bouncing", () => {
  const sim = new ClothSim(pointGrid([0, 5, 0]), {gravity: 10});
  sim.setColliders([{type: "sphere", center: [0, 0, 0], radius: 2}]).setCollisionEnabled(true);
  sim.step(600);
  assert.ok(sim.positionsFinite());
  const p = nodeOf(sim, 0);
  assert.ok(Math.hypot(...p) >= 2 - 1e-9, "never inside the sphere");
  const vy = sim.positions[1] - sim.prev[1];
  assert.ok(vy > -1e-9, "no inward velocity is retained at the contact");
  assert.ok(p[1] <= 5.0001, "the node never gains height");
});

test("the collision mode is labelled experimental and Viewer-defined", () => {
  assert.match(COLLISION_EVIDENCE.label, /experimental/);
  assert.equal(COLLISION_EVIDENCE.evidence, "Viewer-defined");
  for (const phrase of ["Frictionless positional projection", "No restitution", "Unknown", "bind pose"])
    assert.ok(COLLISION_EVIDENCE.note.includes(phrase), "missing label phrase: " + phrase);
});
