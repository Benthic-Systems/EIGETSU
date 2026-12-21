// SPDX-License-Identifier: GPL-3.0-only
// C2 anchoring for the T2a cloth preview: the parent-bone anchor transform,
// the anchoring-mode descriptors and the read-only exposure of the per-node
// records. Pure math over caller-supplied matrices; nothing here reads a
// stored solver parameter.
//
// Evidence (research/cloth-anchoring-2026-12-21.md):
// - The cloth sub-section's parent bone id resolves through the G1MS mapping
//   to a local joint: Verified.
// - Stored grid positions, render-mesh vertices and bone world matrices share
//   one model space: Strongly supported (grids sit near mesh and joints, and a
//   moved-pose consistency check preserves those distances; rest identity
//   alone is necessary but not sufficient).
// - p(t) = B(t) B(0)^-1 p(0) is exactly the skinning transform of a point
//   rigidly bound to one bone: Verified as a transform. That the flagged pin
//   rows are attachments is a Hypothesis, not a verified meaning.
// - The per-node record index space is Unknown: the records are displayed
//   read-only and never drive the preview.

// Column-major 4x4 matrices, the same convention as skeleton.js: element
// (row i, column j) is m[j*4+i] and the translation is m[12..14].

export function identityMat4() {
  return new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
}

export function multiplyMat4(a, b) {
  const c = new Float64Array(16);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++)
    c[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k];
  return c;
}

// Affine inverse of a 4x4 with last row (0, 0, 0, 1). Returns null for a
// non-finite or (near-)singular matrix, so a bad bind pose can never turn into
// a silently wrong anchor.
export function invertAffineMat4(m) {
  if (!m || m.length !== 16 || !Array.from(m).every(Number.isFinite) ||
      m[3] !== 0 || m[7] !== 0 || m[11] !== 0 || m[15] !== 1) return null;
  const a = m[0], b = m[1], c = m[2], d = m[4], e = m[5], f = m[6], g = m[8], h = m[9], i = m[10];
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g;
  const det = a * A + b * B + c * C;
  const magnitude = Math.hypot(a, b, c) * Math.hypot(d, e, f) * Math.hypot(g, h, i);
  if (!magnitude || !Number.isFinite(det) || Math.abs(det) <= magnitude * 1e-6) return null;
  const s = 1 / det;
  const r00 = A * s, r01 = (c * h - b * i) * s, r02 = (b * f - c * e) * s;
  const r10 = B * s, r11 = (a * i - c * g) * s, r12 = (c * d - a * f) * s;
  const r20 = C * s, r21 = (b * g - a * h) * s, r22 = (a * e - b * d) * s;
  const tx = m[12], ty = m[13], tz = m[14];
  const inverse = new Float64Array([r00, r01, r02, 0, r10, r11, r12, 0, r20, r21, r22, 0,
    -(r00 * tx + r10 * ty + r20 * tz), -(r01 * tx + r11 * ty + r21 * tz), -(r02 * tx + r12 * ty + r22 * tz), 1]);
  return Array.from(inverse).every(Number.isFinite) ? inverse : null;
}

export function transformPoint(m, p) {
  return [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
    m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]
  ];
}

// The parent-bone anchor matrix M(t) = B(t) B(0)^-1. Applied to a stored rest
// position it reproduces exactly the shader's skinning of a vertex that is
// 100% bound to that bone. At rest (t = 0) M is the identity.
export function parentAnchorMatrix(bindWorld, world) {
  const inverseBind = invertAffineMat4(bindWorld);
  if (!inverseBind) throw new Error("The parent bone's bind transform is not invertible; anchoring is disabled.");
  if (!world || world.length !== 16 || !Array.from(world).every(Number.isFinite) ||
      world[3] !== 0 || world[7] !== 0 || world[11] !== 0 || world[15] !== 1)
    throw new Error("The parent bone's current transform must be finite and affine.");
  return multiplyMat4(world, inverseBind);
}

// Anchored model-space positions for every rest point: out = M * rest.
export function anchorPositions(matrix, rest, out = new Float64Array(rest.length)) {
  if (rest.length % 3) throw new Error("Rest positions must be a flat xyz array.");
  for (let i = 0; i < rest.length; i += 3) {
    out[i] = matrix[0] * rest[i] + matrix[4] * rest[i + 1] + matrix[8] * rest[i + 2] + matrix[12];
    out[i + 1] = matrix[1] * rest[i] + matrix[5] * rest[i + 1] + matrix[9] * rest[i + 2] + matrix[13];
    out[i + 2] = matrix[2] * rest[i] + matrix[6] * rest[i + 1] + matrix[10] * rest[i + 2] + matrix[14];
  }
  return out;
}

// Candidate per-node formula p(t) = sum_k w_k B_k(t) B_k(0)^-1 p(0), with the
// delta matrices already composed. This is NOT used by the preview: the index
// space of the record's u8 values is Unknown, so applying it would assign the
// node to arbitrary joints. It exists so tests can demonstrate that a
// candidate assignment is only meaningful under isolated bone movement, and
// so the formula is documented next to the data.
export function blendAnchorPoint(weights, indices, deltaMatrices, point) {
  const out = [0, 0, 0];
  let sum = 0;
  for (let k = 0; k < 4; k++) {
    const w = weights[k];
    if (!(w > 0)) continue;
    const delta = deltaMatrices[indices[k]];
    if (!delta) return null;
    const q = transformPoint(delta, point);
    out[0] += w * q[0]; out[1] += w * q[1]; out[2] += w * q[2];
    sum += w;
  }
  return sum > 0 ? out : null;
}

// Anchoring modes shown in the cloth panel. "Viewer-defined" is a separate
// provenance category: these modes are implementation choices, not claims
// about the original engine.
export const ANCHOR_MODES = Object.freeze([
  Object.freeze({
    id: "static", label: "Static pins", evidence: "Viewer-defined", selectable: true,
    note: "Pins stay at the stored rest positions (the C1 behavior, the default)."
  }),
  Object.freeze({
    id: "parent", label: "Parent-bone following (approximation)", evidence: "Strongly supported", selectable: true,
    note: "Pins follow the sub-section's stored parent bone: p(t) = B(t) B(0)^-1 p(0). The transform is validated in the shared model space; that the pinned rows attach to that bone is a Hypothesis, and the parent bone is usually the skeleton root, so this is a rigid whole-model anchor, not per-garment attachment."
  }),
  Object.freeze({
    id: "per-node", label: "Per-node records (experimental)", evidence: "Unknown", selectable: false,
    note: "Each node stores 4 blend weights and 4 index bytes, but the index space is Unknown, so the records are shown read-only and never drive the preview."
  })
]);

export function anchorMode(id) {
  const mode = ANCHOR_MODES.find(entry => entry.id === id);
  if (!mode) throw new Error("Unknown anchoring mode " + JSON.stringify(id) + ".");
  return mode;
}

// Evidence rows for the per-node record table. The record layout is measured
// (nuno.js reads {f32 w[4], u32 field, u8 index[4], 8 zero bytes}); the labels
// keep every unproven meaning explicit.
export const PER_NODE_EVIDENCE = Object.freeze([
  Object.freeze({label: "4 blend weights", value: "Strongly supported: in [0, 1]; they sum to 1 within 1e-4 for 88% of records"}),
  Object.freeze({label: "Count-like u32 field", value: "Hypothesis: equals the number of nonzero weights in 88% of records; never above 4. It is not a joint index (all skeletons have more than 4 joints)."}),
  Object.freeze({label: "4 index bytes", value: "Unknown index space: not grid nodes, not the nearby render-mesh palette joints, and isolated bone movement does not support them as the mesh's local joints."}),
  Object.freeze({label: "8 trailing bytes", value: "Verified: zero in every measured record"})
]);

// Read-only rows for the selected grid's per-node records. Record fields are
// reported as stored; nothing is labelled with a physical name.
export function perNodeRecordRows(grid, {limit = 64} = {}) {
  const skin = grid?.skin;
  if (!skin) return {rows: [], total: 0, shown: 0};
  const V = grid.nodeCount;
  const rows = [];
  const total = V;
  for (let i = 0; i < Math.min(V, limit); i++) {
    rows.push({
      node: i,
      pinned: !!grid.nodes[i]?.flag,
      weights: [0, 1, 2, 3].map(k => skin.weights[i * 4 + k]),
      count: skin.counts[i],
      indices: [0, 1, 2, 3].map(k => skin.indices[i * 4 + k])
    });
  }
  return {rows, total, shown: rows.length};
}

// One-line summary of the record block for the panel.
export function perNodeRecordSummary(grid) {
  const skin = grid?.skin;
  if (!skin) return "No per-node records decoded for this grid.";
  const V = grid.nodeCount;
  let sumOnes = 0, maxIndex = 0, maxCount = 0;
  for (let i = 0; i < V; i++) {
    let sum = 0;
    for (let k = 0; k < 4; k++) { sum += skin.weights[i * 4 + k]; maxIndex = Math.max(maxIndex, skin.indices[i * 4 + k]); }
    if (Math.abs(sum - 1) <= 1e-4) sumOnes++;
    maxCount = Math.max(maxCount, skin.counts[i]);
  }
  return V + " record" + (V === 1 ? "" : "s") + " · weights sum to 1 in " + sumOnes + "/" + V +
    " · count field max " + maxCount + " · largest index byte " + maxIndex + " · index space Unknown";
}
