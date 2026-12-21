// SPDX-License-Identifier: GPL-3.0-only
// Rest-pose reconstruction of NUN cloth submeshes (0x10009 mesh kind 1).
//
// A kind-1 submesh does not store vertex positions. Every vertex carries four
// 4-component weight sets over a 4x4 window of cloth control points and four
// u8x4 index layers that select the window entries:
//
//   u_l = sum_i controlWeights[i]      * CP[layer_l[i]]
//   v_l = sum_i controlWeights2[i]     * CP[layer_l[i]]      (l = 0..3)
//   base      a = sum_l centerWeights[l]  * u_l
//   crossvec  b = sum_l centerWeights2[l] * u_l
//   sidevec   c = sum_l centerWeights[l]  * v_l
//   position  p = a + normalize(b x c) * depth
//
// The control weights and centre weights are affine (they sum to 1); the
// second weight sets sum to 0 and act as differentials, so b and c are
// tangent vectors and b x c is the surface normal the depth is extruded along.
// When the second control weights are all zero the vertex is an anchor: its
// stored "weights" are the position itself (sem 0 xyz).
//
// The control points are the LOD0 grid nodes of the NUNO5 entry selected by
// the mesh group's externalID (low digits), in the entry's own space, which is
// placed in model space by the entry's parent-bone world transform.
//
// Evidence (all counts over unique payloads, G1M content de-duplicated by
// SHA-256; "weighted" counts every archive copy). See
// verification/lancer-validation-cloth-reconstruct-2026-12-21.md.
// - Index base: 637 of 805 unique cloth submeshes bind to a NUNO5 entry. Of
//   those, 615 have every raw index-layer value below the entry's LOD0 count
//   and 581 reach exactly LOD0 - 1; the 22 exceptions are anchor vertices,
//   whose index layers the reconstruction never reads (all 637 reconstruct).
//   In Saber (0x81cec982) all 13 cloth submeshes saturate, and an
//   anchor-neighbour distance oracle prefers the entry base by 4-10x over the
//   concatenation. Strongly supported.
// - Anchor rule (second weight set all zero <=> 4th position component > 0.5):
//   0 violations over 438,122 unique cloth vertices that carry the weight
//   streams (515,813 weighted). Verified as a rule.
// - Anchors transformed by the parent bone land exactly on body vertices
//   (all 233 within 1e-3 in Saber, median 5e-6; corpus median 3.2e-6 over
//   19,367 anchors, p90 0.28). Strongly supported.
// - Weight structure: the first two weight sets sum to 1 and the second two
//   to 0 with max deviation 4.2e-7 over 418,755 unique non-anchor vertices
//   (493,994 weighted), 0 violations at 1e-3. Verified.
// - The blend formula is prior art (Project-G1M, read for understanding only)
//   and FSR-consistent: reconstructed surfaces sit just outside the body
//   (Saber median 1.35 units on a 256-unit model, 74% outside, 2% inside).
//   There are no ground-truth rest positions to compare against, so the
//   formula and the roles of the four weight sets remain a Hypothesis, as do
//   the normalized b x c extrusion and the weight/index pairing.

const LAYER_SEMS = Object.freeze([[2, 0], [4, 0], [11, 0], [5, 5]]);

export const CLOTH_RECONSTRUCTION_EVIDENCE = Object.freeze([
  Object.freeze({label: "Control-point index base",
    value: "NUNO5 entry LOD0 grid nodes; entry = externalID % 10000 · Strongly supported (637/805 unique cloth submeshes bind; 615 have every raw index below LOD0 and 581 reach LOD0-1; 22 exceptions are anchor vertices whose index layers are never read)"}),
  Object.freeze({label: "Weight structure",
    value: "First two weight sets affine (sum 1), second two zero-sum · Verified (max deviation 4.2e-7 over 418,755 unique non-anchor vertices; 0 violations at 1e-3)"}),
  Object.freeze({label: "Anchor vertices",
    value: "Stored position used directly when the second control weights are all zero · Verified rule (0 violations over 438,122 unique cloth vertices with the weight streams); anchors land on body vertices (Strongly supported)"}),
  Object.freeze({label: "Parent space",
    value: "Entry parent bone world transform applied to the entry's control points and the reconstructed surface · Strongly supported (Saber anchors median 5e-6 from body vertices; identity gives median 18.85)"}),
  Object.freeze({label: "Surface formula",
    value: "Two-level control-point blend + normal extrusion by the stored depth · Hypothesis (prior-art shape, plausible and self-consistent, but no ground-truth rest positions exist to verify it)"}),
  Object.freeze({label: "Extrusion direction",
    value: "normalize(b x c) · Hypothesis (the engine may not normalize)"}),
  Object.freeze({label: "Weight/index pairing",
    value: "Stored order, weight i with index i · Hypothesis (weights are near-symmetric, so the data barely discriminates reversal)"})
]);

// Flatten the control-point lists of a NUNO chunk into bindable entries.
// NUNO5 entries are used when the chunk has any (their index base is the only
// one measured); otherwise the NUNO3/NUNO4 sub-section control points are
// used in ONUN order. `complete` is false when a section had sub-sections the
// viewer could not parse (their entries would be missing from the list).
export function clothControlPointEntries(nuno) {
  const entries = [];
  let complete = true;
  let hasNuno5 = false;
  for (const section of nuno?.sections ?? []) {
    if (section.type !== 0x00030005) continue;
    for (const sub of section.subs ?? []) {
      if (!sub.entries) { complete = false; continue; }
      hasNuno5 = true;
      for (const entry of sub.entries) entries.push({kind: "NUNO5", entryID: entry.entryID,
        parentLocal: entry.parentLocal, controlPoints: entry.controlPoints});
    }
  }
  if (hasNuno5) return {entries, complete};
  entries.length = 0;
  for (const section of nuno?.sections ?? []) {
    if (section.type === 0x00030005) continue;
    if (section.subCount > (section.subs?.length ?? 0)) complete = false;
    for (const sub of section.subs ?? []) {
      const points = (sub.points ?? []).map(point => point.position);
      if (points.length) entries.push({kind: sub.section, parentLocal: sub.parentLocal, controlPoints: points});
    }
  }
  return {entries, complete};
}

// Read the four index layers of one vertex in their stored order.
export function clothIndexLayers(cloth, vertex) {
  return LAYER_SEMS.map((_, layer) => Array.from(cloth.indexLayers[layer].subarray(vertex * 4, vertex * 4 + 4)));
}

function transformPoint(matrix, point) {
  if (!matrix) return point;
  return [
    matrix[0] * point[0] + matrix[4] * point[1] + matrix[8] * point[2] + matrix[12],
    matrix[1] * point[0] + matrix[5] * point[1] + matrix[9] * point[2] + matrix[13],
    matrix[2] * point[0] + matrix[6] * point[1] + matrix[10] * point[2] + matrix[14]
  ];
}

// Weighted sum of four control points; null when an index is out of range.
function blend(weights, indices, controlPoints) {
  const out = [0, 0, 0];
  for (let k = 0; k < 4; k++) {
    const point = controlPoints[indices[k]];
    if (!point) return null;
    const w = weights[k];
    if (!w) continue;
    for (let m = 0; m < 3; m++) out[m] += w * point[m];
  }
  return out;
}

// Reconstruct one kind-1 submesh in model space.
//   submesh      a cloth submesh record from parseG1M (needs .cloth and .indices)
//   entry        {controlPoints} from clothControlPointEntries
//   parentMatrix optional 4x4 column-major parent-bone bind world matrix
// Returns {positions, anchors, vertices, reason} or {reason} only when it
// cannot be reconstructed; a partial reconstruction is never returned.
export function reconstructClothMesh(submesh, entry, {parentMatrix = null} = {}) {
  const cloth = submesh?.cloth;
  if (!cloth) return {reason: "no reconstruction streams"};
  const controlPoints = entry?.controlPoints;
  if (!controlPoints?.length) return {reason: "no control points for the selected cloth entry"};
  const vertices = cloth.controlWeights.length / 4;
  const positions = new Float32Array(vertices * 3);
  let anchors = 0;
  for (let vertex = 0; vertex < vertices; vertex++) {
    const at = vertex * 4;
    const controlWeights = [0, 1, 2, 3].map(k => cloth.controlWeights[at + k]);
    const controlWeights2 = [0, 1, 2, 3].map(k => cloth.controlWeights2[at + k]);
    const centerWeights = [0, 1, 2, 3].map(k => cloth.centerWeights[at + k]);
    const centerWeights2 = [0, 1, 2, 3].map(k => cloth.centerWeights2[at + k]);
    const indices = clothIndexLayers(cloth, vertex);
    let position;
    if (controlWeights2.every(w => w === 0)) {
      // Anchor: the "weights" are the stored position. The index layers are
      // deliberately not read here - in the corpus they can hold values beyond
      // the entry's control-point count at anchor vertices, which is harmless
      // because anchors never consume them.
      anchors++;
      position = controlWeights.slice(0, 3);
    } else {
      const u = [], v = [];
      for (let layer = 0; layer < 4; layer++) {
        const uu = blend(controlWeights, indices[layer], controlPoints);
        const vv = blend(controlWeights2, indices[layer], controlPoints);
        if (!uu || !vv) return {reason: "control-point index out of range (vertex " + vertex + ")"};
        u.push(uu); v.push(vv);
      }
      const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0];
      for (let layer = 0; layer < 4; layer++) for (let m = 0; m < 3; m++) {
        a[m] += centerWeights[layer] * u[layer][m];
        b[m] += centerWeights2[layer] * u[layer][m];
        c[m] += centerWeights[layer] * v[layer][m];
      }
      const d = [b[1] * c[2] - b[2] * c[1], b[2] * c[0] - b[0] * c[2], b[0] * c[1] - b[1] * c[0]];
      const length = Math.hypot(d[0], d[1], d[2]);
      const depth = cloth.depth[vertex];
      if (!Number.isFinite(depth)) return {reason: "non-finite extrusion depth (vertex " + vertex + ")"};
      position = length > 1e-20
        ? [a[0] + d[0] / length * depth, a[1] + d[1] / length * depth, a[2] + d[2] / length * depth]
        : a;
    }
    const world = transformPoint(parentMatrix, position);
    if (!world.every(Number.isFinite)) return {reason: "non-finite reconstructed position (vertex " + vertex + ")"};
    positions[vertex * 3] = world[0];
    positions[vertex * 3 + 1] = world[1];
    positions[vertex * 3 + 2] = world[2];
  }
  return {positions, anchors, vertices};
}
