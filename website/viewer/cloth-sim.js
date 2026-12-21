// SPDX-License-Identifier: GPL-3.0-only
// T2a "topology dynamics demo" for NUNO cloth grids: a pure, deterministic
// XPBD preview over the decoded grid topology (structural edges only).
//
// Evidence (verification/cloth-preview-feasibility-2026-12-20.md and
// verification/chatgpt-research-review-2026-12-21.md, Part 2):
// - Rest shape and structural edge topology come from the file: Verified.
// - The grid flag marking attachment rows is a Hypothesis, not a verified
//   pin meaning.
// - The original solver's mass, stiffness, damping, gravity and time step are
//   Unknown. No stored parameter word feeds this solver.
// - Every number this module invents - normalization by the median rest
//   length L*, compliance, damping half-life, gravity, update rate, substeps
//   and iterations - is Viewer-defined.
//
// This is a plausible approximation, not the game's cloth solver, and it does
// not predict in-game cloth motion.

import {anchorMode} from "./cloth-anchor.js";

const EPS = 1e-12;
export const MAX_COLLISION_WORK = 2_000_000;

// Viewer defaults. None of these is a recovered KTGL value.
export const CLOTH_DEFAULTS = Object.freeze({
  gravity: 1,          // acceleration in L* per second squared, along -Y
  compliance: 1e-6,    // XPBD compliance in normalized units (0 = rigid)
  dampingHalfLife: 0.5, // seconds for velocity to halve
  substeps: 4,         // substeps per 60 Hz update
  iterations: 8,       // constraint iterations per substep
  updateRate: 60,      // fixed simulation updates per second
  maxCatchUp: 4        // updates allowed after a frame gap (tab suspension)
});

// A deliberately stiff preset for acceptance measurements. It is a test/UI
// concept, not a stored value.
export const NEAR_RIGID = Object.freeze({compliance: 0, iterations: 16});

// C3 optional constraints. Each is its own toggle, disabled by default, and
// Viewer-defined: the derived ones come uniformly from the grid's rest
// geometry, never from a stored list (the stored index lists are inspected
// data only), and the tethers reuse the stored distance records as a
// geometric limit, never as a stiffness.
export const DERIVED_CONSTRAINTS = Object.freeze([
  Object.freeze({id: "shear", label: "Derived diagonal shear", evidence: "Viewer-defined",
    note: "Both diagonals of every quad, derived uniformly from the grid. The stored quad-diagonal list never enables this."}),
  Object.freeze({id: "bend", label: "Derived long-range bend", evidence: "Viewer-defined",
    note: "Two-step links (a to a+2 across a row, a to a+2w down a column), derived uniformly from the grid. The stored bend entries never enable this."}),
  Object.freeze({id: "tethers", label: "Stored-distance tethers (experimental)", evidence: "Viewer-defined",
    note: "|x_i - x_a| <= d for every stored distance record; d is the stored rest geodesic (Strongly supported) and a stored length, never a stiffness. With fully inextensible edges and an anchor-connected graph the bound already follows from the triangle inequality at rest, so the tether only matters under finite iterations, compliance and numerical error."})
]);

// C4 optional collision mode. The primitives come from the model's COLL chunk,
// placed with X = W(bone) @ M (Strongly supported by the COLL survey); the
// response is Viewer-defined. The NUNO3 point-pair records are NOT colliders:
// their stored float is the geodesic distance between two control points
// (Verified), so they never feed this mode.
export const COLLISION_EVIDENCE = Object.freeze({
  label: "COLL collision (experimental)",
  evidence: "Viewer-defined",
  note: "Frictionless positional projection against the model's COLL sphere and capsule proxies, placed with X = W(bone) @ M (Strongly supported). No restitution, friction, thickness or contact stiffness: every such value is Unknown in the data, and the original collision response is Unknown. Only the radius equalities of the shape families are Strongly supported. Colliders stay in the bind pose: they do not follow animation or parent-bone anchoring."
});

// Provenance rows for the evidence table. "Viewer-defined" is a separate
// category from the research confidence levels: an invented gravity value is
// not a hypothesis about the original game.
export const CLOTH_EVIDENCE = Object.freeze([
  {label: "Rest geometry", value: "Verified", provenance: "Verified"},
  {label: "Structural connectivity", value: "Verified", provenance: "Verified"},
  {label: "Pinned rows", value: "Hypothesis: the grid flag marks attachment rows", provenance: "Hypothesis"},
  {label: "Original solver parameters", value: "Unknown", provenance: "Unknown"},
  {label: "Preview dynamics (XPBD)", value: "Viewer-defined", provenance: "Viewer-defined"}
]);

// The minimum labelling contract. The viewport badge abbreviates the first
// line; the panel shows all of them.
export const CLOTH_LABEL_TEXT = Object.freeze({
  badge: "Approx.",
  disclaimer: "Plausible approximation - an independent XPBD preview, not the game's cloth solver.",
  data: "Rest shape and topology come from the file (Verified). Mass, stiffness, damping, gravity and time step are viewer defaults; wind is not applied. The file's solver parameters are Unknown.",
  pins: "Pinned rows assume the grid flag marks attachment (Hypothesis).",
  prediction: "This preview does not predict in-game cloth motion."
});

export const CLOTH_LABEL_LINES = Object.freeze([
  CLOTH_LABEL_TEXT.disclaimer, CLOTH_LABEL_TEXT.data, CLOTH_LABEL_TEXT.pins, CLOTH_LABEL_TEXT.prediction
]);

// Flatten the NUNO5 grids of a parsed NUNO chunk, keeping the sub-section each
// grid came from (the raw word table needs it).
export function clothGridEntries(nuno) {
  const entries = [];
  for (const section of nuno?.sections ?? []) {
    for (const sub of section.subs ?? []) {
      for (const grid of sub.grids ?? []) {
        entries.push({index: entries.length, section: section.index, sub, grid});
      }
    }
  }
  return entries;
}

function median(values) {
  if (!values.length) return 1;
  const sorted = values.slice().sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

// Grid width and row count. The decoded fields are used when present; the
// Verified link arithmetic is the fallback (node 0's row runs until right=-1).
function gridShape(grid) {
  if (Number.isInteger(grid?.width) && grid.width > 0 && Number.isInteger(grid?.rows) && grid.rows > 0)
    return {width: grid.width, rows: grid.rows};
  const nodes = grid?.nodes ?? [];
  let width = 1;
  while (width < nodes.length && nodes[width - 1]?.right === width) width++;
  return {width, rows: Math.floor(nodes.length / width)};
}

// Read the grid's stored node positions and structural links. The link
// arithmetic is Verified; each undirected edge is taken once from right/up.
function gridGeometry(grid) {
  const nodes = grid?.nodes ?? [];
  if (!nodes.length) throw new Error("A NUNO cloth grid must have at least one node.");
  const nodeCount = nodes.length;
  const rest = new Float64Array(nodeCount * 3);
  for (let i = 0; i < nodeCount; i++) {
    const position = nodes[i]?.position;
    if (!position || position.length !== 3 || !position.every(Number.isFinite))
      throw new Error("NUNO grid node " + i + " has a non-finite rest position.");
    rest[i * 3] = position[0]; rest[i * 3 + 1] = position[1]; rest[i * 3 + 2] = position[2];
  }
  const edgeA = [], edgeB = [];
  for (let i = 0; i < nodeCount; i++) {
    const node = nodes[i];
    for (const next of [node.right, node.up]) {
      if (!Number.isInteger(next) || next < 0 || next >= nodeCount) continue;
      edgeA.push(i); edgeB.push(next);
    }
  }
  return {nodeCount, rest, edgeA: Uint32Array.from(edgeA), edgeB: Uint32Array.from(edgeB)};
}

// Median structural rest length in model units. This is the per-grid
// normalization scale L*; it is a viewer-defined normalization unrelated to
// the unexplained scale factor in the stored distance records.
export function gridMedianRestLength(grid) {
  const {rest, edgeA, edgeB} = gridGeometry(grid);
  const lengths = [];
  for (let e = 0; e < edgeA.length; e++) {
    const a = edgeA[e] * 3, b = edgeB[e] * 3;
    const length = Math.hypot(rest[b] - rest[a], rest[b + 1] - rest[a + 1], rest[b + 2] - rest[a + 2]);
    if (length > 0) lengths.push(length);
  }
  const value = median(lengths);
  return value > 0 ? value : 1;
}

function validateParameters(params) {
  const finite = (key, min) => {
    const value = params[key];
    if (!Number.isFinite(value) || value < min) throw new Error("Cloth parameter " + key + " must be a finite number >= " + min + ".");
  };
  const integer = (key, min, max) => {
    if (!Number.isInteger(params[key]) || params[key] < min || params[key] > max)
      throw new Error("Cloth parameter " + key + " must be an integer in [" + min + ", " + max + "].");
  };
  finite("gravity", 0); finite("compliance", 0); finite("dampingHalfLife", 0);
  integer("substeps", 1, 16); integer("iterations", 1, 64);
  integer("updateRate", 1, 240); integer("maxCatchUp", 1, 120);
}

// A deterministic XPBD preview over one decoded grid.
//
// Coordinates: the solver runs in normalized space X = (p - origin) / L*.
// origin is the rest centroid, so cancellation errors stay object-local, and
// L* is the median structural rest length. Display positions are mapped back
// with p = X * L* + origin.
export class ClothSim {
  constructor(grid, options = {}) {
    const {nodeCount, rest, edgeA, edgeB} = gridGeometry(grid);
    const {width, rows} = gridShape(grid);
    this.width = width; this.rows = rows;
    this.nodeCount = nodeCount;
    this.edgeA = edgeA; this.edgeB = edgeB;
    this.edgeCount = edgeA.length;

    const origin = [0, 0, 0];
    for (let i = 0; i < nodeCount; i++) for (let k = 0; k < 3; k++) origin[k] += rest[i * 3 + k] / nodeCount;
    this.origin = origin;
    const lengths = [];
    for (let e = 0; e < this.edgeCount; e++) {
      const a = edgeA[e] * 3, b = edgeB[e] * 3;
      lengths.push(Math.hypot(rest[b] - rest[a], rest[b + 1] - rest[a + 1], rest[b + 2] - rest[a + 2]));
    }
    const positive = lengths.filter(length => length > 0);
    const scale = median(positive);
    this.scale = scale > 0 ? scale : 1;
    this.zeroLengthEdges = lengths.filter(length => !(length > 0)).length;

    // Per-node records (C2): exposed read-only. They never drive the solver -
    // their index space is Unknown (see cloth-anchor.js).
    this.skin = grid.skin ?? null;
    // Stored distance records (C3): {node, anchor, d} per record, read-only.
    // They feed only the optional tethers, as a geometric limit.
    this.distanceRecords = grid.distance ?? null;
    // Anchoring (C2): static pins by default; parent-bone following is an
    // explicitly labelled approximation.
    this.anchorMode = "static";
    this.parentMatrix = null;

    // Normalized rest state, the immutable reference for reset and identity.
    this.rest = new Float64Array(nodeCount * 3);
    for (let i = 0; i < nodeCount * 3; i++) this.rest[i] = (rest[i] - origin[i % 3]) / this.scale;
    this.modelRest = rest;
    this.positions = new Float64Array(this.rest);
    this.prev = new Float64Array(this.rest);
    this.targets = new Float64Array(this.rest);
    this.restLengths = new Float64Array(this.edgeCount);
    for (let e = 0; e < this.edgeCount; e++) this.restLengths[e] = lengths[e] / this.scale;

    this.pinned = new Uint8Array(nodeCount);
    for (let i = 0; i < nodeCount; i++) this.pinned[i] = (grid.nodes[i]?.flag ?? 0) ? 1 : 0;
    this.pinnedNodeCount = this.pinned.reduce((sum, value) => sum + value, 0);
    this.invMass = new Float64Array(nodeCount);
    this.pinRows = true;
    this.refreshInverseMass();

    this.lambda = new Float64Array(this.edgeCount);
    this.lastGood = new Float64Array(this.positions);
    this.strainScratch = new Float64Array(this.edgeCount);
    this.accumulator = 0;
    this.updateCount = 0;
    this.status = "rest";
    this.params = {...CLOTH_DEFAULTS};
    // C3 toggles: independent, all disabled by default.
    this.shearEnabled = false;
    this.bendEnabled = false;
    this.tethersEnabled = false;
    // C4 collision: independent toggle, disabled by default. Colliders are
    // model-space spheres/capsules converted to normalized space on input.
    this.colliders = null;
    this.collisionEnabled = false;
    this.collisionContacts = 0;
    this.derived = null;
    this.tethers = null;
    this.shearLambda = null;
    this.bendLambda = null;
    if (Object.keys(options).length) this.setParameters(options);
  }

  // ---- C3: optional derived constraints and stored-distance tethers --------
  setShearEnabled(enabled) {
    this.shearEnabled = !!enabled;
    if (this.shearEnabled) this.buildDerived();
    return this;
  }

  setBendEnabled(enabled) {
    this.bendEnabled = !!enabled;
    if (this.bendEnabled) this.buildDerived();
    return this;
  }

  setTethersEnabled(enabled) {
    this.tethersEnabled = !!enabled;
    if (this.tethersEnabled) this.buildTethers();
    return this;
  }

  // ---- C4: optional collision against COLL primitives ----------------------
  // shapes are model-space {type:"sphere", center, radius} or
  // {type:"capsule", a, b, radius} (the capsule is every point within radius of
  // segment ab). They are converted to this solver's normalized space here.
  // Setting colliders never enables the mode.
  setColliders(shapes = []) {
    if (!Array.isArray(shapes)) throw new Error("Colliders must be an array.");
    const toLocal = (point, label) => {
      if (!point || point.length !== 3 || !Array.from(point).every(Number.isFinite))
        throw new Error(label + " is not a finite 3D point.");
      return [(point[0] - this.origin[0]) / this.scale,
        (point[1] - this.origin[1]) / this.scale,
        (point[2] - this.origin[2]) / this.scale];
    };
    const radiusOf = (radius, label) => {
      if (!Number.isFinite(radius) || !(radius > 0))
        throw new Error(label + " radius must be a finite positive number.");
      return radius / this.scale;
    };
    const converted = [];
    for (const shape of shapes) {
      if (shape?.type === "sphere") {
        converted.push({type: "sphere", center: toLocal(shape.center, "Sphere center"),
          radius: radiusOf(shape.radius, "Sphere")});
      } else if (shape?.type === "capsule") {
        converted.push({type: "capsule", a: toLocal(shape.a, "Capsule endpoint a"),
          b: toLocal(shape.b, "Capsule endpoint b"), radius: radiusOf(shape.radius, "Capsule")});
      } else {
        throw new Error("Unknown collider shape " + JSON.stringify(shape?.type) + ".");
      }
    }
    if (this.collisionEnabled) this.checkCollisionWork(this.params, converted.length);
    this.colliders = converted;
    return this;
  }

  clearColliders() {
    this.colliders = null;
    this.collisionContacts = 0;
    return this;
  }

  // Independent toggle, disabled by default.
  setCollisionEnabled(enabled) {
    if (enabled) this.checkCollisionWork();
    this.collisionEnabled = !!enabled;
    this.collisionContacts = 0;
    return this;
  }

  get colliderCount() { return this.colliders?.length ?? 0; }

  // Count worst-case node/collider tests in one fixed update. Reject the
  // entire mode when over budget so no collider is silently omitted.
  get collisionWorkEstimate() {
    return this.nodeCount * this.colliderCount * this.params.substeps * this.params.iterations;
  }

  checkCollisionWork(params = this.params, count = this.colliderCount) {
    if (this.nodeCount * count * params.substeps * params.iterations > MAX_COLLISION_WORK)
      throw new Error("Collision workload exceeds " + MAX_COLLISION_WORK.toLocaleString("en-US") +
        " node/collider tests per update. Reduce substeps or iterations, or use a smaller grid.");
  }

  // Shear: both diagonals of every quad. Bend: two-step row and column links.
  // Both are derived uniformly from the grid and use the same rest geometry.
  buildDerived() {
    if (this.derived) return this.derived;
    const w = this.width, rows = this.rows;
    const shearA = [], shearB = [], bendA = [], bendB = [];
    for (let row = 0; row < rows - 1; row++) for (let col = 0; col < w - 1; col++) {
      const i = row * w + col;
      shearA.push(i, i + 1); shearB.push(i + w + 1, i + w);
    }
    for (let row = 0; row < rows; row++) for (let col = 0; col < w; col++) {
      const i = row * w + col;
      if (col + 2 < w) { bendA.push(i); bendB.push(i + 2); }
      if (row + 2 < rows) { bendA.push(i); bendB.push(i + 2 * w); }
    }
    const restOf = (A, B) => {
      const out = new Float64Array(A.length);
      for (let k = 0; k < A.length; k++) {
        const a = A[k] * 3, b = B[k] * 3;
        out[k] = Math.hypot(this.rest[b] - this.rest[a], this.rest[b + 1] - this.rest[a + 1], this.rest[b + 2] - this.rest[a + 2]);
      }
      return out;
    };
    this.derived = {
      shearA: Uint32Array.from(shearA), shearB: Uint32Array.from(shearB), shearRest: restOf(shearA, shearB),
      bendA: Uint32Array.from(bendA), bendB: Uint32Array.from(bendB), bendRest: restOf(bendA, bendB)
    };
    this.shearLambda = new Float64Array(shearA.length);
    this.bendLambda = new Float64Array(bendA.length);
    return this.derived;
  }

  // One tether per stored distance record: |x_node - x_anchor| <= d. d is
  // divided by the grid's L* to run in the normalized space; the unexplained
  // per-run scale factor is NOT applied and d is never used as a stiffness.
  buildTethers() {
    const records = this.distanceRecords;
    if (!records || !records.count) { this.tethers = null; return null; }
    const node = new Uint32Array(records.count), anchor = new Uint32Array(records.count), limit = new Float64Array(records.count);
    for (let k = 0; k < records.count; k++) {
      node[k] = records.node[k]; anchor[k] = records.anchor[k]; limit[k] = records.d[k] / this.scale;
    }
    this.tethers = {node, anchor, limit};
    return this.tethers;
  }

  // Counts of the constraints actually active this step.
  constraintSummary() {
    return {
      structural: this.edgeCount,
      shear: this.shearEnabled && this.derived ? this.derived.shearA.length : 0,
      bend: this.bendEnabled && this.derived ? this.derived.bendA.length : 0,
      tethers: this.tethersEnabled && this.tethers ? this.tethers.node.length : 0
    };
  }

  projectDistanceConstraints(A, B, rest, lambda, alphaTilde) {
    const pos = this.positions, inv = this.invMass;
    for (let e = 0; e < A.length; e++) {
      const i = A[e], j = B[e], wi = inv[i], wj = inv[j], wSum = wi + wj;
      if (wSum === 0) continue;
      const a = i * 3, b = j * 3;
      const dx = pos[b] - pos[a], dy = pos[b + 1] - pos[a + 1], dz = pos[b + 2] - pos[a + 2];
      const length = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (!(length > EPS)) continue;
      const constraint = length - rest[e];
      const delta = (-constraint - alphaTilde * lambda[e]) / (wSum + alphaTilde);
      lambda[e] += delta;
      const factor = delta / length;
      pos[a] -= wi * dx * factor; pos[a + 1] -= wi * dy * factor; pos[a + 2] -= wi * dz * factor;
      pos[b] += wj * dx * factor; pos[b + 1] += wj * dy * factor; pos[b + 2] += wj * dz * factor;
    }
  }

  // One-sided max-distance projection: only a violated bound moves the nodes.
  projectTethers() {
    const {node, anchor, limit} = this.tethers, pos = this.positions, inv = this.invMass;
    for (let e = 0; e < node.length; e++) {
      const i = node[e], j = anchor[e], wi = inv[i], wj = inv[j], wSum = wi + wj;
      if (wSum === 0) continue;
      const a = i * 3, b = j * 3;
      const dx = pos[a] - pos[b], dy = pos[a + 1] - pos[b + 1], dz = pos[a + 2] - pos[b + 2];
      const length = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (!(length > limit[e]) || !(length > EPS)) continue;
      const factor = (length - limit[e]) / (length * wSum);
      pos[a] -= wi * dx * factor; pos[a + 1] -= wi * dy * factor; pos[a + 2] -= wi * dz * factor;
      pos[b] += wj * dx * factor; pos[b + 1] += wj * dy * factor; pos[b + 2] += wj * dz * factor;
    }
  }

  // Frictionless positional projection: a node inside a collider is moved to
  // the nearest surface point, and the inward normal part of its Verlet
  // velocity is removed (no restitution, no friction). A zero-distance contact
  // has no direction in the data; it is resolved along a fixed, documented
  // tie-break: +Y for a sphere (or a degenerate capsule), and a deterministic
  // perpendicular of the axis for a capsule. Returns the projected node count.
  projectColliders() {
    if (!this.collisionEnabled || !this.colliders?.length) return 0;
    const pos = this.positions, prev = this.prev, inv = this.invMass;
    let contacts = 0;
    for (const collider of this.colliders) {
      for (let i = 0; i < this.nodeCount; i++) {
        if (inv[i] === 0) continue;
        const at = i * 3;
        const px = pos[at], py = pos[at + 1], pz = pos[at + 2];
        let qx, qy, qz;
        if (collider.type === "sphere") {
          qx = collider.center[0]; qy = collider.center[1]; qz = collider.center[2];
        } else {
          // Nearest point on the capsule's axis segment.
          const ax = collider.a[0], ay = collider.a[1], az = collider.a[2];
          const bx = collider.b[0] - ax, by = collider.b[1] - ay, bz = collider.b[2] - az;
          const length2 = bx * bx + by * by + bz * bz;
          let t = 0;
          if (length2 > EPS * EPS) t = ((px - ax) * bx + (py - ay) * by + (pz - az) * bz) / length2;
          t = Math.max(0, Math.min(1, t));
          qx = ax + bx * t; qy = ay + by * t; qz = az + bz * t;
        }
        const dx = px - qx, dy = py - qy, dz = pz - qz;
        const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (!(distance < collider.radius)) continue; // outside or exactly on the surface
        let nx, ny, nz;
        if (distance > EPS) {
          nx = dx / distance; ny = dy / distance; nz = dz / distance;
        } else if (collider.type === "sphere") {
          nx = 0; ny = 1; nz = 0;
        } else {
          const ax = collider.b[0] - collider.a[0], ay = collider.b[1] - collider.a[1], az = collider.b[2] - collider.a[2];
          const axisLength = Math.sqrt(ax * ax + ay * ay + az * az);
          if (!(axisLength > EPS)) { nx = 0; ny = 1; nz = 0; }
          else {
            const ux = ax / axisLength, uy = ay / axisLength, uz = az / axisLength;
            const helper = Math.abs(ux) < 0.9 ? [1, 0, 0] : [0, 1, 0];
            nx = uy * helper[2] - uz * helper[1];
            ny = uz * helper[0] - ux * helper[2];
            nz = ux * helper[1] - uy * helper[0];
            const nLength = Math.sqrt(nx * nx + ny * ny + nz * nz);
            nx /= nLength; ny /= nLength; nz /= nLength;
          }
        }
        const tx = qx + nx * collider.radius, ty = qy + ny * collider.radius, tz = qz + nz * collider.radius;
        // Verlet velocity v = x - prev. Drop only its inward normal part so the
        // next step cannot turn the projection into an artificial bounce.
        let vx = px - prev[at], vy = py - prev[at + 1], vz = pz - prev[at + 2];
        const vn = vx * nx + vy * ny + vz * nz;
        if (vn < 0) { vx -= vn * nx; vy -= vn * ny; vz -= vn * nz; }
        pos[at] = tx; pos[at + 1] = ty; pos[at + 2] = tz;
        prev[at] = tx - vx; prev[at + 1] = ty - vy; prev[at + 2] = tz - vz;
        contacts++;
      }
    }
    this.collisionContacts = Math.max(this.collisionContacts, contacts);
    return contacts;
  }

  refreshInverseMass() {
    for (let i = 0; i < this.nodeCount; i++) this.invMass[i] = this.pinRows && this.pinned[i] ? 0 : 1;
  }

  // Pinned rows are a Hypothesis: the toggle lets the preview show unpinned
  // behavior without asserting what the flag means.
  setPinRows(enabled) {
    this.pinRows = !!enabled;
    this.refreshInverseMass();
    return this;
  }

  // C2 anchoring modes. "static" restores the C1 behavior; "parent" applies a
  // caller-supplied B(t) B(0)^-1 matrix to the pin targets; "per-node" is
  // rejected because the record index space is Unknown.
  setAnchorMode(mode) {
    const info = anchorMode(mode);
    if (!info.selectable) throw new Error("Anchoring mode " + JSON.stringify(mode) + " is not selectable: " + info.note);
    this.anchorMode = mode;
    if (mode === "static") {
      this.parentMatrix = null;
      this.setPinTargets(null);
    }
    return this;
  }

  // The parent joint's anchor matrix M = B(t) B(0)^-1 (column-major mat4), as
  // composed by cloth-anchor.js parentAnchorMatrix. A non-finite or
  // non-affine matrix is rejected.
  setParentAnchorMatrix(matrix) {
    if (!matrix || matrix.length !== 16 || !Array.from(matrix).every(Number.isFinite))
      throw new Error("The parent anchor matrix must be a finite 4x4 matrix.");
    if (matrix[3] !== 0 || matrix[7] !== 0 || matrix[11] !== 0 || matrix[15] !== 1)
      throw new Error("The parent anchor matrix must be affine (last row 0, 0, 0, 1).");
    this.parentMatrix = Float64Array.from(matrix);
    return this;
  }

  clearParentAnchorMatrix() {
    this.parentMatrix = null;
    return this;
  }

  // Recompute the pin targets from the current anchoring mode. Returns the
  // setPinTargets result ({teleported, maxMove}) so the caller can react to a
  // teleport exactly like any other anchor jump.
  updateAnchorTargets({teleportLimit = 4} = {}) {
    if (this.anchorMode !== "parent" || !this.parentMatrix) return {teleported: false, maxMove: 0};
    const m = this.parentMatrix, rest = this.modelRest;
    const next = new Float64Array(rest.length);
    for (let i = 0; i < rest.length; i += 3) {
      next[i] = m[0] * rest[i] + m[4] * rest[i + 1] + m[8] * rest[i + 2] + m[12];
      next[i + 1] = m[1] * rest[i] + m[5] * rest[i + 1] + m[9] * rest[i + 2] + m[13];
      next[i + 2] = m[2] * rest[i] + m[6] * rest[i + 1] + m[10] * rest[i + 2] + m[14];
    }
    return this.setPinTargets(next, {teleportLimit});
  }

  setParameters(partial = {}) {
    const next = {...this.params};
    for (const [key, value] of Object.entries(partial)) {
      if (!(key in CLOTH_DEFAULTS)) throw new Error("Unknown cloth parameter " + key + ".");
      next[key] = value;
    }
    validateParameters(next);
    if (this.collisionEnabled) this.checkCollisionWork(next);
    this.params = next;
    return this;
  }

  // Static pins are the C1 anchoring mode. This hook moves the pin targets
  // (for a later skeleton-following mode and for tests); a jump larger than
  // teleportLimit * L* in one call is treated as a teleport, not as motion:
  // the targets snap, the solver pauses, and the caller must reset.
  setPinTargets(modelPositions = null, {teleportLimit = 4} = {}) {
    if (!modelPositions) {
      this.targets.set(this.rest);
      return {teleported: false, maxMove: 0};
    }
    if (modelPositions.length !== this.nodeCount * 3)
      throw new Error("Pin targets must have one 3D position per grid node.");
    let maxMove = 0;
    const next = new Float64Array(this.targets.length);
    for (let i = 0; i < this.nodeCount; i++) {
      for (let k = 0; k < 3; k++) {
        const value = modelPositions[i * 3 + k];
        if (!Number.isFinite(value)) throw new Error("Pin target " + i + " is not finite.");
        next[i * 3 + k] = (value - this.origin[k]) / this.scale;
      }
      if (this.pinned[i]) {
        const dx = next[i * 3] - this.targets[i * 3];
        const dy = next[i * 3 + 1] - this.targets[i * 3 + 1];
        const dz = next[i * 3 + 2] - this.targets[i * 3 + 2];
        maxMove = Math.max(maxMove, Math.hypot(dx, dy, dz) * this.scale);
      }
    }
    this.targets.set(next);
    if (maxMove > teleportLimit * this.scale) {
      for (let i = 0; i < this.nodeCount; i++) {
        if (!this.pinned[i]) continue;
        for (let k = 0; k < 3; k++) {
          this.positions[i * 3 + k] = this.targets[i * 3 + k];
          this.prev[i * 3 + k] = this.targets[i * 3 + k];
        }
      }
      this.status = "paused-teleport";
      return {teleported: true, maxMove};
    }
    return {teleported: false, maxMove};
  }

  projectPins() {
    if (!this.pinRows) return;
    for (let i = 0; i < this.nodeCount; i++) {
      if (!this.pinned[i]) continue;
      const at = i * 3;
      this.positions[at] = this.targets[at];
      this.positions[at + 1] = this.targets[at + 1];
      this.positions[at + 2] = this.targets[at + 2];
    }
  }

  positionsFinite() {
    for (let i = 0; i < this.positions.length; i++)
      if (!Number.isFinite(this.positions[i]) || !Number.isFinite(this.prev[i])) return false;
    return true;
  }

  // One fixed update consists of substeps of XPBD. Lambda is reset per
  // substep, as XPBD requires. Non-finite positions are rejected: the last
  // good state is restored and the simulation stops.
  integrateAndSolve() {
    const {substeps, iterations, gravity, compliance, dampingHalfLife, updateRate} = this.params;
    const V = this.nodeCount, E = this.edgeCount;
    const pos = this.positions, prev = this.prev, inv = this.invMass;
    const edgeA = this.edgeA, edgeB = this.edgeB, rest = this.restLengths, lambda = this.lambda;
    const dt = 1 / (updateRate * substeps), dt2 = dt * dt;
    const damp = dampingHalfLife > 0 ? Math.pow(2, -dt / dampingHalfLife) : 0;
    const alphaTilde = compliance / dt2;
    const gravityStep = -gravity * dt2;
    this.collisionContacts = 0;
    for (let s = 0; s < substeps; s++) {
      for (let i = 0; i < V; i++) {
        if (inv[i] === 0) continue;
        const at = i * 3;
        const x0 = pos[at], x1 = pos[at + 1], x2 = pos[at + 2];
        const p0 = prev[at], p1 = prev[at + 1], p2 = prev[at + 2];
        prev[at] = x0; prev[at + 1] = x1; prev[at + 2] = x2;
        pos[at] = x0 + (x0 - p0) * damp;
        pos[at + 1] = x1 + (x1 - p1) * damp + gravityStep;
        pos[at + 2] = x2 + (x2 - p2) * damp;
      }
      this.projectPins();
      lambda.fill(0);
      this.shearLambda?.fill(0);
      this.bendLambda?.fill(0);
      for (let it = 0; it < iterations; it++) {
        for (let e = 0; e < E; e++) {
          const i = edgeA[e], j = edgeB[e], wi = inv[i], wj = inv[j], wSum = wi + wj;
          if (wSum === 0) continue;
          const a = i * 3, b = j * 3;
          const dx = pos[b] - pos[a], dy = pos[b + 1] - pos[a + 1], dz = pos[b + 2] - pos[a + 2];
          const length = Math.sqrt(dx * dx + dy * dy + dz * dz);
          // A zero-length edge has no defined direction; skip it rather than
          // dividing by zero. It becomes active again once the nodes separate.
          if (!(length > EPS)) continue;
          const constraint = length - rest[e];
          const delta = (-constraint - alphaTilde * lambda[e]) / (wSum + alphaTilde);
          lambda[e] += delta;
          const factor = delta / length;
          pos[a] -= wi * dx * factor; pos[a + 1] -= wi * dy * factor; pos[a + 2] -= wi * dz * factor;
          pos[b] += wj * dx * factor; pos[b + 1] += wj * dy * factor; pos[b + 2] += wj * dz * factor;
        }
        if (this.shearEnabled && this.derived)
          this.projectDistanceConstraints(this.derived.shearA, this.derived.shearB, this.derived.shearRest, this.shearLambda, alphaTilde);
        if (this.bendEnabled && this.derived)
          this.projectDistanceConstraints(this.derived.bendA, this.derived.bendB, this.derived.bendRest, this.bendLambda, alphaTilde);
        if (this.tethersEnabled && this.tethers) this.projectTethers();
        if (this.collisionEnabled && this.colliders) this.projectColliders();
        this.projectPins();
      }
      // Pinned nodes carry no velocity; keep the Verlet history consistent so
      // a later unpin does not invent one.
      if (this.pinRows) {
        for (let i = 0; i < V; i++) {
          if (!this.pinned[i]) continue;
          const at = i * 3;
          prev[at] = pos[at]; prev[at + 1] = pos[at + 1]; prev[at + 2] = pos[at + 2];
        }
      }
      if (!this.positionsFinite()) {
        this.positions.set(this.lastGood);
        this.prev.set(this.lastGood);
        this.status = "stopped-nonfinite";
        return false;
      }
    }
    return true;
  }

  step(updates = 1) {
    if (this.status === "stopped-nonfinite" || this.status === "paused-teleport") return 0;
    // A caller-supplied non-finite state (or one left by an aborted update)
    // is rejected before it can poison the Verlet history.
    if (!this.positionsFinite()) {
      const restore = this.lastGood.every(Number.isFinite) ? this.lastGood : this.rest;
      this.positions.set(restore);
      this.prev.set(restore);
      this.status = "stopped-nonfinite";
      return 0;
    }
    let done = 0;
    for (let update = 0; update < updates; update++) {
      this.lastGood.set(this.positions);
      if (!this.integrateAndSolve()) return done;
      done++;
      this.updateCount++;
    }
    if (done) this.status = "running";
    return done;
  }

  // Fixed-step driver: accumulate real time, clamp the backlog after a frame
  // gap (tab suspension) to maxCatchUp updates, then step whole updates.
  advance(elapsedSeconds) {
    if (!(elapsedSeconds > 0) || !Number.isFinite(elapsedSeconds)) return 0;
    const rate = this.params.updateRate;
    this.accumulator = Math.min(this.accumulator + elapsedSeconds, this.params.maxCatchUp / rate);
    const updates = Math.floor(this.accumulator * rate + 1e-9);
    if (updates <= 0) return 0;
    this.accumulator = Math.max(0, this.accumulator - updates / rate);
    return this.step(updates);
  }

  // Reset to the rest shape in the current anchor frame. Static mode restores
  // the original normalized arrays bit for bit; parent mode moves the entire
  // grid before restarting so the free nodes and pins share the same frame.
  reset() {
    if (this.anchorMode === "parent" && this.parentMatrix) {
      const m = this.parentMatrix, rest = this.modelRest;
      for (let i = 0; i < rest.length; i += 3) {
        for (let k = 0; k < 3; k++) {
          const value = m[k] * rest[i] + m[4 + k] * rest[i + 1] +
            m[8 + k] * rest[i + 2] + m[12 + k];
          this.positions[i + k] = (value - this.origin[k]) / this.scale;
        }
      }
      this.prev.set(this.positions);
      this.targets.set(this.positions);
      this.lastGood.set(this.positions);
    } else {
      this.positions.set(this.rest);
      this.prev.set(this.rest);
      this.targets.set(this.rest);
      this.lastGood.set(this.rest);
    }
    this.lambda.fill(0);
    this.shearLambda?.fill(0);
    this.bendLambda?.fill(0);
    this.accumulator = 0;
    this.updateCount = 0;
    this.status = "rest";
  }

  // Copy model-space positions into a caller-owned buffer (float32 is what
  // the line overlay uploads).
  copyModelPositions(out) {
    if (out.length < this.nodeCount * 3) throw new Error("Position buffer is too small.");
    for (let i = 0; i < this.nodeCount; i++) {
      for (let k = 0; k < 3; k++) out[i * 3 + k] = this.positions[i * 3 + k] * this.scale + this.origin[k];
    }
    return out;
  }

  // Fill two line vertices per structural edge (model space).
  fillEdgeSegments(out) {
    if (out.length < this.edgeCount * 6) throw new Error("Edge segment buffer is too small.");
    const {positions, origin, scale, edgeA, edgeB} = this;
    let at = 0;
    for (let e = 0; e < this.edgeCount; e++) {
      const a = edgeA[e] * 3, b = edgeB[e] * 3;
      out[at++] = positions[a] * scale + origin[0];
      out[at++] = positions[a + 1] * scale + origin[1];
      out[at++] = positions[a + 2] * scale + origin[2];
      out[at++] = positions[b] * scale + origin[0];
      out[at++] = positions[b + 1] * scale + origin[1];
      out[at++] = positions[b + 2] * scale + origin[2];
    }
    return at / 3;
  }

  // Fill a three-axis cross per pinned node; returns the vertex count.
  fillPinSegments(out, size = 0.06) {
    if (!this.pinRows) return 0;
    const half = size * this.scale;
    const {positions, origin, scale, pinned} = this;
    let at = 0;
    for (let i = 0; i < this.nodeCount; i++) {
      if (!pinned[i]) continue;
      const x = positions[i * 3] * scale + origin[0];
      const y = positions[i * 3 + 1] * scale + origin[1];
      const z = positions[i * 3 + 2] * scale + origin[2];
      for (let k = 0; k < 3; k++) {
        out[at++] = x - (k === 0 ? half : 0);
        out[at++] = y - (k === 1 ? half : 0);
        out[at++] = z - (k === 2 ? half : 0);
        out[at++] = x + (k === 0 ? half : 0);
        out[at++] = y + (k === 1 ? half : 0);
        out[at++] = z + (k === 2 ? half : 0);
      }
    }
    return at / 3;
  }

  get edgeVertexCapacity() { return this.edgeCount * 2; }
  get pinVertexCapacity() { return this.pinnedNodeCount * 6; }

  // Structural strain relative to rest length. Zero-length rest edges are
  // excluded (their relative strain is undefined).
  strainStats() {
    const scratch = this.strainScratch;
    let count = 0;
    for (let e = 0; e < this.edgeCount; e++) {
      const rest = this.restLengths[e];
      if (!(rest > 0)) continue;
      const a = this.edgeA[e] * 3, b = this.edgeB[e] * 3;
      const length = Math.hypot(this.positions[b] - this.positions[a],
        this.positions[b + 1] - this.positions[a + 1], this.positions[b + 2] - this.positions[a + 2]);
      scratch[count++] = Math.abs(length - rest) / rest;
    }
    if (!count) return {max: 0, p95: 0, mean: 0};
    const view = scratch.subarray(0, count);
    let sum = 0;
    for (let i = 0; i < count; i++) sum += view[i];
    view.sort();
    return {max: view[count - 1], p95: view[Math.min(count - 1, Math.floor(0.95 * (count - 1)))], mean: sum / count};
  }
}


// Rest-state line segments for one grid in model space, used by the
// all-grids-at-rest inspection mode. At rest the stored positions are the
// display positions, so no solver state is needed.
export function restOverlaySegments(grid, pinSize = 0.06) {
  const {nodeCount, rest, edgeA, edgeB} = gridGeometry(grid);
  const edges = new Float32Array(edgeA.length * 6);
  let at = 0;
  for (let e = 0; e < edgeA.length; e++) {
    for (const node of [edgeA[e], edgeB[e]]) {
      edges[at++] = rest[node * 3];
      edges[at++] = rest[node * 3 + 1];
      edges[at++] = rest[node * 3 + 2];
    }
  }
  const half = pinSize * gridMedianRestLength(grid);
  let pinned = 0;
  for (let i = 0; i < nodeCount; i++) if (grid.nodes[i]?.flag) pinned++;
  const pins = new Float32Array(pinned * 18);
  let p = 0;
  for (let i = 0; i < nodeCount; i++) {
    if (!grid.nodes[i]?.flag) continue;
    for (let k = 0; k < 3; k++) {
      for (const sign of [-1, 1]) {
        pins[p++] = rest[i * 3] + (k === 0 ? sign * half : 0);
        pins[p++] = rest[i * 3 + 1] + (k === 1 ? sign * half : 0);
        pins[p++] = rest[i * 3 + 2] + (k === 2 ? sign * half : 0);
      }
    }
  }
  return {edges, pins, edgeVertices: edges.length / 3, pinVertices: pins.length / 3};
}

function floatText(value) {
  if (Number.isNaN(value)) return "NaN";
  if (value === Infinity) return "Infinity";
  if (value === -Infinity) return "-Infinity";
  return String(value);
}

// Raw stored words of a NUNO5 sub-section for the collapsed inspector table.
// These words are unnamed: every meaning is Unknown and nothing here is wired
// to a solver control.
export function rawSolverRows(sub) {
  if (!sub || !Array.isArray(sub.words)) return [];
  const start = Number.isInteger(sub.offset) ? sub.offset : 0;
  const view = new DataView(new ArrayBuffer(4));
  return sub.words.map((word, index) => {
    const bits = word >>> 0;
    view.setUint32(0, bits, true);
    return {
      offset: start + 12 + index * 4,
      raw: "0x" + bits.toString(16).padStart(8, "0"),
      f32: floatText(view.getFloat32(0, true)),
      u32: String(bits),
      meaning: "Unknown"
    };
  });
}
