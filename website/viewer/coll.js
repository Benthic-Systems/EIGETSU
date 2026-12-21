// SPDX-License-Identifier: GPL-3.0-only
// Bounded, read-only parser for the G1M COLL (LLOC) collision chunk.
//
// Verified layout (Fate/Samurai Remnant extraction, 174 distinct payloads /
// 395 instances, 100% byte coverage; see
// verification/coll-chunk-survey-2026-12-20.md):
//
//   char[4] "LLOC", char[4] "4100" (version 0x0041), u32 chunkSize,
//   u32 objectCount (1), u32 unknown1 (0x00020001), u32 dataSize (= chunkSize - 16),
//   u32 setCount,
//   per set: u32 usage, u32 entryCount,
//     per entry (112 bytes): i32 type, i32 boneId, i32 childSetId, i32 unknown,
//       f32 scale[4], f32 matrix[16] (column-major here), u32 color, u32 zero[3].
//
// boneId is a global bone id resolved through the G1MS joint mapping. The
// primitive frame is X = W(bone) @ M with W the bind-pose bone world matrix
// and M the stored matrix; that composition is strongly supported by the
// survey's skeleton oracle, while the individual shape semantics stay
// hypotheses and are labelled as such.
import {multiply} from "./skeleton.js";

const MAGIC = "LLOC";
const VERSION = "4100";
const VERSION_NUMBER = 0x41;
const HEADER = 28;
const ENTRY = 112;
const MAX_SETS = 4096;
const MAX_PRIMITIVES = 65536;
const ORTHONORMAL_TOLERANCE = 1e-2;

function viewOf(input) {
  if (input instanceof ArrayBuffer) return new DataView(input);
  if (ArrayBuffer.isView(input)) return new DataView(input.buffer, input.byteOffset, input.byteLength);
  throw new Error("Expected a binary buffer.");
}
function span(v, at, size, end) {
  if (!Number.isSafeInteger(at) || !Number.isSafeInteger(size) || at < 0 ||
      size < 0 || at + size > end || end > v.byteLength) {
    throw new Error("Truncated or invalid COLL binary range.");
  }
}
function tag(v, at, end) {
  span(v, at, 4, end);
  return String.fromCharCode(...new Uint8Array(v.buffer, v.byteOffset + at, 4));
}
function u32(v, at, end) { span(v, at, 4, end); return v.getUint32(at, true); }
function i32(v, at, end) { span(v, at, 4, end); return v.getInt32(at, true); }
function f32(v, at, end) { span(v, at, 4, end); return v.getFloat32(at, true); }
function limited(n, limit, label) {
  if (n > limit) throw new Error(label + " exceeds the viewer limit.");
  return n;
}
const hex = n => "0x" + n.toString(16).padStart(2, "0");

// Shape-family labels. Only the radius equalities are measured: type 5 has
// x == z (a capsule's perpendicular radii) and type 6 has x == y == z (a
// sphere). Type 2 is drawn as a box because the viewer suggested it, not
// because the bytes prove it.
const TYPE_NAMES = new Map([
  [2, "Box-like"],
  [5, "Capsule-like"],
  [6, "Sphere-like"]
]);

export function collTypeName(type) {
  return TYPE_NAMES.get(type) ?? "Unknown";
}

export function collTypeEvidence(type) {
  if (type === 5) return "Strongly supported: scale.x equals scale.z bitwise in the corpus";
  if (type === 6) return "Strongly supported: all three radii are equal in the corpus";
  if (type === 2) return "Hypothesis: drawn as a box from the viewer survey, not proven";
  return "Unknown shape family";
}

const column = (m, k) => [m[k * 4], m[k * 4 + 1], m[k * 4 + 2]];
const length3 = a => Math.hypot(a[0], a[1], a[2]);
const normalized = a => {
  const l = length3(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

// A stored COLL matrix is 16 floats in row-major order with the translation in
// the last row. Read as a column-major mat4 (the viewer's convention) that is
// the transpose, i.e. a proper affine matrix whose translation sits at
// [12..14] - exactly the matrix the survey composed as X = W(bone) @ M.
function readMatrix(v, at, end) {
  const m = new Float32Array(16);
  for (let i = 0; i < 16; i++) m[i] = f32(v, at + i * 4, end);
  return m;
}

function rigidity(m) {
  const rows = [0, 1, 2].map(k => column(m, k));
  let maxLengthError = 0, maxDot = 0;
  for (const row of rows) maxLengthError = Math.max(maxLengthError, Math.abs(length3(row) - 1));
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) {
    maxDot = Math.max(maxDot, Math.abs(rows[i][0] * rows[j][0] + rows[i][1] * rows[j][1] + rows[i][2] * rows[j][2]));
  }
  const det = rows[0][0] * (rows[1][1] * rows[2][2] - rows[1][2] * rows[2][1])
    - rows[1][0] * (rows[0][1] * rows[2][2] - rows[0][2] * rows[2][1])
    + rows[2][0] * (rows[0][1] * rows[1][2] - rows[0][2] * rows[1][1]);
  return {rigid: maxLengthError <= ORTHONORMAL_TOLERANCE && maxDot <= ORTHONORMAL_TOLERANCE &&
    Math.abs(det - 1) <= ORTHONORMAL_TOLERANCE, det, maxLengthError, maxDot};
}

// input is the whole chunk (or file) view; start/end delimit the LLOC chunk.
// mapping is the G1MS global-id table and worlds its bind-pose world matrices;
// both are optional so a COLL chunk can be inspected without a skeleton.
export function parseG1MColl(input, {start = 0, end, mapping = null, worlds = null} = {}) {
  const v = viewOf(input);
  if (end === undefined) end = v.byteLength;
  span(v, start, HEADER, end);
  if (tag(v, start, end) !== MAGIC) throw new Error("Expected a little-endian G1M COLL chunk.");
  const version = tag(v, start + 4, end);
  if (version !== VERSION) throw new Error("Unsupported COLL version " + JSON.stringify(version) + ".");
  const chunkSize = u32(v, start + 8, end);
  if (chunkSize !== end - start) {
    throw new Error("COLL chunk size " + chunkSize + " does not match its directory entry " + (end - start) + ".");
  }
  const objectCount = u32(v, start + 12, end);
  if (objectCount !== 1) throw new Error("Unsupported COLL object count " + objectCount + ".");
  const unknown1 = u32(v, start + 16, end);
  const dataSize = u32(v, start + 20, end);
  if (dataSize !== chunkSize - 16) {
    throw new Error("COLL data size " + dataSize + " does not equal chunkSize - 16 (" + (chunkSize - 16) + ").");
  }
  const setCount = limited(u32(v, start + 24, end), MAX_SETS, "COLL set count");
  let p = start + HEADER, primitiveCount = 0;
  const sets = [], warnings = [];
  let omittedWarnings = 0;
  const warn = message => { if (warnings.length < 16) warnings.push(message); else omittedWarnings++; };
  const bones = {resolved: 0, absent: 0, outOfRange: 0};
  let nonRigid = 0;
  for (let s = 0; s < setCount; s++) {
    const usage = u32(v, p, end), entryCount = u32(v, p + 4, end);
    p += 8;
    primitiveCount = limited(primitiveCount + entryCount, MAX_PRIMITIVES, "COLL primitive count");
    span(v, p, entryCount * ENTRY, end);
    const primitives = [];
    for (let i = 0; i < entryCount; i++) {
      const at = p;
      const type = i32(v, at, end), boneId = i32(v, at + 4, end);
      const childSetId = i32(v, at + 8, end), unknown = i32(v, at + 12, end);
      const scale = [f32(v, at + 16, end), f32(v, at + 20, end), f32(v, at + 24, end), f32(v, at + 28, end)];
      const matrix = readMatrix(v, at + 32, end);
      const color = u32(v, at + 96, end);
      const trailer = [u32(v, at + 100, end), u32(v, at + 104, end), u32(v, at + 108, end)];
      if (!scale.every(Number.isFinite) || !matrix.every(Number.isFinite)) {
        throw new Error("COLL primitive " + i + " of set " + s + " has a non-finite value.");
      }
      if (scale[3] !== 0) warn("COLL primitive " + i + " of set " + s + " has a non-zero fourth scale component.");
      if (childSetId !== -1) warn("COLL primitive " + i + " of set " + s + " links child set " + childSetId + "; set links are not expected.");
      if (unknown !== 0) warn("COLL primitive " + i + " of set " + s + " has a non-zero unknown word.");
      if (trailer.some(x => x !== 0)) warn("COLL primitive " + i + " of set " + s + " has non-zero trailer words.");
      const shape = rigidity(matrix);
      if (!shape.rigid) {
        nonRigid++;
        if (nonRigid === 1) warn("COLL primitive " + i + " of set " + s + " has a non-rigid matrix (det " + shape.det.toFixed(4) + ").");
      }
      let local = null, boneState = "outOfRange";
      if (boneId === 0xffff) boneState = "absent";
      else if (boneId >= 0 && mapping && boneId < mapping.length) {
        const mapped = mapping[boneId];
        if (mapped === 0xffff || mapped >= (worlds?.length ?? Infinity)) boneState = "absent";
        else {local = mapped; boneState = "resolved";}
      }
      bones[boneState]++;
      const world = local !== null && worlds?.[local] ? multiply(worlds[local], matrix) : null;
      primitives.push({type, typeName: collTypeName(type), boneId, local, boneState,
        childSetId, unknown, scale, matrix, color, world, rigid: shape.rigid, determinant: shape.det});
      p += ENTRY;
    }
    sets.push({index: s, usage, primitives});
  }
  if (p !== end) throw new Error("COLL chunk has " + (end - p) + " trailing bytes after the last set.");
  if (omittedWarnings) warnings.push(omittedWarnings + " additional COLL warnings omitted.");
  return {
    kind: "coll", version, versionNumber: VERSION_NUMBER, objectCount, unknown1, dataSize,
    setCount, primitiveCount, sets, bones, warnings,
    unknown: [
      "The meaning of the set usage values (1, 3, 4 in the corpus) is Unknown.",
      "unknown1 (0x00020001 in the corpus) is not decoded.",
      "Shape families: only the type 5 (x == z) and type 6 (all radii equal) equalities are measured.",
      "The colour word and whether the runtime solver applies further transforms are Unknown."
    ]
  };
}

// One display shape for a COLL primitive placed by matrix m, or null when the
// stored values cannot describe a shape. Shared by the overlay and the cloth
// collision mode so the shape interpretation never diverges.
function primitiveShape(primitive, m) {
  const ex = length3(column(m, 0)), ey = length3(column(m, 1)), ez = length3(column(m, 2));
  const center = [m[12], m[13], m[14]];
  if (!center.every(Number.isFinite)) return null;
  if (primitive.type === 6) {
    const radius = Math.abs(primitive.scale[0]) * (ex + ey + ez) / 3;
    if (radius > 0 && Number.isFinite(radius)) return {type: "sphere", center, radius, boneId: primitive.boneId, local: primitive.local};
  } else if (primitive.type === 5) {
    const axis = column(m, 1);
    const scalars = [Math.abs(primitive.scale[0]) * (ex + ez) / 2, Math.abs(primitive.scale[1]) * ey];
    if (scalars.every(x => x > 0 && Number.isFinite(x))) return {type: "capsule", position: center, axis, scalars, boneId: primitive.boneId, local: primitive.local};
  } else if (primitive.type === 2) {
    const extents = [Math.abs(primitive.scale[0]) * ex, Math.abs(primitive.scale[1]) * ey, Math.abs(primitive.scale[2]) * ez];
    if (extents.every(x => x > 0 && Number.isFinite(x))) {
      return {type: "box", center, rotation: [normalized(column(m, 0)), normalized(column(m, 1)), normalized(column(m, 2))], extents, boneId: primitive.boneId, local: primitive.local};
    }
  }
  return null;
}

// Display-only line shapes for the COLL primitives, in the same frame the
// model is drawn in. A primitive whose bone does not resolve uses its stored
// matrix alone, which is the chunk's own frame.
export function collOverlayShapes(coll) {
  const shapes = [];
  for (const set of coll?.sets ?? []) {
    for (const primitive of set.primitives) {
      const shape = primitiveShape(primitive, primitive.world ?? primitive.matrix);
      if (shape) shapes.push(shape);
    }
  }
  return shapes;
}

// Collision-usable shapes in model space for the optional cloth collision
// mode: only the measured sphere (type 6) and capsule (type 5) families, and
// only when the bone resolved so X = W(bone) @ M is the validated world frame.
// The overlay's stored-matrix fallback is not used here: an unresolved
// primitive is counted, never placed at a guessed frame. Shapes other than
// sphere/capsule are counted as unsupported (their shape family is Unknown).
// The capsule is returned as a segment (a, b) plus radius; radius and
// half-length use exactly the overlay's scale-component reading.
export function collColliderShapes(coll) {
  const shapes = [];
  let unresolved = 0, unsupported = 0;
  for (const set of coll?.sets ?? []) {
    for (const primitive of set.primitives) {
      if (primitive.type !== 5 && primitive.type !== 6) { unsupported++; continue; }
      if (!primitive.world) { unresolved++; continue; }
      const shape = primitiveShape(primitive, primitive.world);
      if (!shape) { unresolved++; continue; }
      if (shape.type === "sphere") {
        shapes.push({type: "sphere", center: shape.center, radius: shape.radius, boneId: shape.boneId, local: shape.local});
      } else {
        const [radius, halfLength] = shape.scalars;
        const axis = shape.axis, axisLength = length3(axis);
        if (!(axisLength > 0) || !(halfLength >= 0)) { unresolved++; continue; }
        const ux = axis[0] / axisLength, uy = axis[1] / axisLength, uz = axis[2] / axisLength;
        shapes.push({type: "capsule",
          a: [shape.position[0] - ux * halfLength, shape.position[1] - uy * halfLength, shape.position[2] - uz * halfLength],
          b: [shape.position[0] + ux * halfLength, shape.position[1] + uy * halfLength, shape.position[2] + uz * halfLength],
          radius, boneId: shape.boneId, local: shape.local});
      }
    }
  }
  return {shapes, unresolved, unsupported};
}

// Rows for the COLL listing panel: one row per usage aggregate, then one row
// per set. Kept pure so the panel is testable without a DOM.
export function collRows(coll) {
  const rows = [];
  const byUsage = new Map();
  for (const set of coll?.sets ?? []) {
    const entry = byUsage.get(set.usage) ?? {usage: set.usage, sets: 0, primitives: 0, types: new Map(), resolved: 0, total: 0};
    entry.sets++;
    for (const primitive of set.primitives) {
      entry.primitives++;
      entry.types.set(primitive.type, (entry.types.get(primitive.type) ?? 0) + 1);
      entry.total++;
      if (primitive.boneState === "resolved") entry.resolved++;
    }
    byUsage.set(set.usage, entry);
  }
  const typeText = types => [...types.entries()].sort((a, b) => a[0] - b[0])
    .map(([type, count]) => type + "×" + count).join(" ") || "none";
  for (const entry of [...byUsage.values()].sort((a, b) => a.usage - b.usage)) {
    rows.push({scope: "Usage " + entry.usage, usage: entry.usage, primitives: entry.primitives,
      types: typeText(entry.types), bones: entry.resolved + " / " + entry.total + " resolved",
      summary: entry.sets + " set" + (entry.sets === 1 ? "" : "s")});
  }
  for (const set of coll?.sets ?? []) {
    const types = new Map();
    let resolved = 0;
    for (const primitive of set.primitives) {
      types.set(primitive.type, (types.get(primitive.type) ?? 0) + 1);
      if (primitive.boneState === "resolved") resolved++;
    }
    rows.push({scope: "Set " + set.index, usage: set.usage, primitives: set.primitives.length,
      types: typeText(types), bones: resolved + " / " + set.primitives.length + " resolved", summary: ""});
  }
  return rows;
}
