// SPDX-License-Identifier: GPL-3.0-only
// Bounded, read-only parser for little-endian PC G1CO collision payloads.
//
// Verified layout (2,632 local .g1co files; see the G1CO format survey):
// a 16-byte container header ("OC1G", u32 version 50, a u32 whose byte 0x0B
// selects the variant family, u32 file size) followed by one of three bodies:
//   - HLP_3: a closed triangle hull (V vertices, T = 2V - 4 triangles).
//   - Primitive: a 1-byte subtype (0 = box-like, 3 = capsule-like) then
//     16-byte [f32 x3][u32 0] records.
//   - HVB_2: a bounding-volume-tree-like payload whose internals are Unknown.
// Fields the bytes do not decide are reported as Unknown instead of guessed.

const MAGIC = "OC1G";
const VERSION = 50;
const TYPE_OFFSET = 0x0b;
const FAMILIES = new Map([[0, "Primitive"], [1, "HVB_2"], [2, "HLP_3"]]);
const MAX_HULL_VERTICES = 65536;
const MAX_HULL_TRIANGLES = 2 * MAX_HULL_VERTICES;
const MAX_HVB_NODES = 65536;
const ORTHONORMAL_TOLERANCE = 1e-3;
const UNIT_TOLERANCE = 1e-3;
const HULL_HEADER = 0x40;

function viewOf(input) {
  if (input instanceof ArrayBuffer) return new DataView(input);
  if (ArrayBuffer.isView(input)) return new DataView(input.buffer, input.byteOffset, input.byteLength);
  throw new Error("Expected a binary buffer.");
}
function span(v, at, size, end = v.byteLength) {
  if (!Number.isSafeInteger(at) || !Number.isSafeInteger(size) || at < 0 ||
      size < 0 || at + size > end || end > v.byteLength) {
    throw new Error("Truncated or invalid G1CO binary range.");
  }
}
function ascii(v, at, length, end) {
  span(v, at, length, end);
  return String.fromCharCode(...new Uint8Array(v.buffer, v.byteOffset + at, length));
}
function u16(v, at, end) { span(v, at, 2, end); return v.getUint16(at, true); }
function u32(v, at, end) { span(v, at, 4, end); return v.getUint32(at, true); }
function f32(v, at, end) { span(v, at, 4, end); return v.getFloat32(at, true); }
function limited(n, limit, label) {
  if (n > limit) throw new Error(label + " exceeds the viewer limit.");
  return n;
}
const hex32 = n => "0x" + n.toString(16).padStart(8, "0");
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function vector(v, at) { return [f32(v, at), f32(v, at + 4), f32(v, at + 8)]; }
function finiteVector(vec, label) {
  if (!vec.every(Number.isFinite)) throw new Error(label + " is not finite.");
  return vec;
}
function boundsOf(positions) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], positions[i + k]);
      max[k] = Math.max(max[k], positions[i + k]);
    }
  }
  const size = max.map((x, i) => x - min[i]);
  return {min, max, size, diagonal: Math.hypot(...size)};
}

function container(v) {
  span(v, 0, 16);
  if (ascii(v, 0, 4) !== MAGIC) throw new Error("Expected a little-endian PC G1CO collision file.");
  const version = u32(v, 4);
  if (version !== VERSION) throw new Error("Unsupported G1CO version " + version + ".");
  const size = u32(v, 0x0c);
  if (size !== v.byteLength) {
    throw new Error("G1CO size field " + size + " does not match the file length " + v.byteLength + ".");
  }
  const type = v.getUint8(TYPE_OFFSET), family = FAMILIES.get(type);
  if (!family) throw new Error("Unknown G1CO type byte 0x" + type.toString(16).padStart(2, "0") + ".");
  return {version, size, family};
}

// HLP_3 header offsets are payload-relative: the payload starts at file 0x10.
function parseHull(v) {
  span(v, 0x10, 0x30);
  if (ascii(v, 0x10, 5) !== "HLP_3") throw new Error("Expected an HLP_3 collision hull.");
  const unknown18 = u32(v, 0x18);
  const payloadSize = u32(v, 0x1c);
  if (payloadSize !== v.byteLength - 16) throw new Error("HLP_3 payload size does not match the file length.");
  const triangles = u32(v, 0x20), indexOffset = u32(v, 0x24), vertices = u32(v, 0x28);
  const vertexOffset = u16(v, 0x2c), secondOffset = u16(v, 0x2e);
  limited(vertices, MAX_HULL_VERTICES, "HLP_3 vertex count");
  limited(triangles, MAX_HULL_TRIANGLES, "HLP_3 triangle count");
  if (vertices < 4) throw new Error("HLP_3 vertex count " + vertices + " cannot form a closed hull.");
  if (triangles !== 2 * vertices - 4) {
    throw new Error("HLP_3 counts do not satisfy the closed-hull relation T = 2V - 4 (V " + vertices + ", T " + triangles + ").");
  }
  const payload = v.byteLength - 16;
  const payloadSpan = (offset, size, label) => {
    if (!Number.isSafeInteger(offset) || offset < 0 || size < 0 || offset + size > payload) {
      throw new Error("HLP_3 " + label + " is outside the payload.");
    }
  };
  payloadSpan(indexOffset, triangles * 6, "index block");
  payloadSpan(vertexOffset, vertices * 16, "vertex block");
  payloadSpan(secondOffset, 0, "second table");
  if (indexOffset < HULL_HEADER) throw new Error("HLP_3 index block overlaps the header.");
  if (vertexOffset < HULL_HEADER) throw new Error("HLP_3 vertex block overlaps the header.");
  const warnings = [];
  if (indexOffset !== 0x50) warnings.push("HLP_3 index offset is " + hex32(indexOffset) + " instead of the verified 0x50.");
  if (secondOffset <= vertexOffset) warnings.push("HLP_3 second table offset does not follow the vertex block.");
  if (indexOffset < vertexOffset + vertices * 16 && vertexOffset < indexOffset + triangles * 6) {
    throw new Error("HLP_3 index and vertex blocks overlap.");
  }

  const indices = new Uint32Array(triangles * 3);
  let maxIndex = -1;
  for (let i = 0; i < indices.length; i++) {
    const x = u16(v, 16 + indexOffset + i * 2);
    if (x >= vertices) throw new Error("HLP_3 index " + x + " is out of range for " + vertices + " vertices.");
    indices[i] = x;
    if (x > maxIndex) maxIndex = x;
  }
  let nonZeroW = 0;
  for (let i = 0; i < vertices; i++) {
    if (u32(v, 16 + vertexOffset + i * 16 + 12) !== 0) nonZeroW++;
  }
  const positions = nonZeroW ? null : new Float32Array(vertices * 3);
  for (let i = 0; positions && i < vertices; i++) {
    const at = 16 + vertexOffset + i * 16;
    const xyz = vector(v, at);
    if (!xyz.every(Number.isFinite)) throw new Error("HLP_3 vertex " + i + " has a non-finite coordinate.");
    positions.set(xyz, i * 3);
  }
  const anomalous = nonZeroW > 0;
  if (anomalous) {
    warnings.push(nonZeroW + " of " + vertices + " vertex records have a non-zero w word; the vertex layout appears " +
      "interleaved and is UNKNOWN, so the hull is not drawn.");
  }
  const bounds = anomalous ? null : boundsOf(positions);
  if (bounds && !(bounds.diagonal > 0)) warnings.push("HLP_3 hull bounding box is degenerate.");
  return {
    variant: "HLP_3", subtype: null,
    counts: {vertices, triangles, maxIndex},
    header: {unknown: unknown18, payloadSize, indexOffset, vertexOffset, secondOffset},
    bounds,
    shapes: anomalous ? [] : [{type: "hull", positions, indices}],
    warnings,
    unknown: ["The u32 at 0x18, the record at payload 0x40, the u16 tables and the second table are not decoded."]
  };
}

function validateRotation(rows) {
  for (let i = 0; i < rows.length; i++) {
    const length = Math.hypot(...rows[i]);
    if (Math.abs(length - 1) > ORTHONORMAL_TOLERANCE) {
      throw new Error("Primitive rotation row " + i + " is not unit length (" + length + ").");
    }
  }
  for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
    const d = dot(rows[i], rows[j]);
    if (Math.abs(d) > ORTHONORMAL_TOLERANCE) {
      throw new Error("Primitive rotation rows " + i + " and " + j + " are not orthogonal (dot " + d + ").");
    }
  }
  const det = dot(rows[0], cross(rows[1], rows[2]));
  if (Math.abs(det - 1) > ORTHONORMAL_TOLERANCE) {
    throw new Error("Primitive rotation determinant is " + det + ", not +1.");
  }
}

function parsePrimitive(v) {
  span(v, 0x10, 1);
  const subtype = v.getUint8(0x10);
  const record = index => {
    const at = 0x11 + index * 16;
    span(v, at, 16);
    return {vector: vector(v, at), word: u32(v, at + 12), at};
  };
  if (subtype === 0) {
    const expected = 0x11 + 5 * 16;
    if (v.byteLength !== expected) throw new Error("Primitive subtype 0 must be " + expected + " bytes, found " + v.byteLength + ".");
    const records = Array.from({length: 5}, (_, i) => record(i));
    records.forEach((r, i) => { if (r.word) throw new Error("Primitive record " + i + " has an unexpected non-zero trailer word."); });
    const center = finiteVector(records[0].vector, "Primitive centre");
    const rotation = [1, 2, 3].map(i => finiteVector(records[i].vector, "Primitive rotation row " + (i - 1)));
    validateRotation(rotation);
    const extents = finiteVector(records[4].vector, "Primitive extents");
    if (!extents.every(x => x > 0)) throw new Error("Primitive extents must be positive.");
    return {
      variant: "Primitive", subtype,
      counts: {shapes: 1},
      bounds: null,
      shapes: [{type: "box", center, rotation, extents}],
      warnings: [],
      unknown: ["Extents may be half or full sizes; they are drawn as half-extents.",
        "Whether the first vector is a centre or a pivot is not proven.",
        "The rotation row/column convention is not proven: both readings are valid rotations, and hull/box pairs sharing a file ID do not nest under either."]
    };
  }
  if (subtype === 3) {
    const expected = 0x11 + 2 * 16 + 8;
    if (v.byteLength !== expected) throw new Error("Primitive subtype 3 must be " + expected + " bytes, found " + v.byteLength + ".");
    const first = record(0), second = record(1);
    if (first.word || second.word) throw new Error("Primitive capsule records have unexpected non-zero trailer words.");
    const position = finiteVector(first.vector, "Primitive capsule position");
    const axis = finiteVector(second.vector, "Primitive capsule axis");
    const length = Math.hypot(...axis);
    if (Math.abs(length - 1) > UNIT_TOLERANCE) {
      throw new Error("Primitive capsule axis is not a unit vector (length " + length + ").");
    }
    const scalars = [f32(v, 0x31), f32(v, 0x35)];
    if (!scalars.every(x => Number.isFinite(x) && x > 0)) {
      throw new Error("Primitive capsule scalars must be positive and finite.");
    }
    return {
      variant: "Primitive", subtype,
      counts: {shapes: 1},
      bounds: null,
      shapes: [{type: "capsule", position, axis, scalars}],
      warnings: [],
      unknown: ["Which scalar is the radius and which is the length is Unknown; the axis line uses the larger scalar."]
    };
  }
  return {
    variant: "Primitive", subtype,
    counts: {shapes: 0},
    bounds: null,
    shapes: [],
    warnings: ["Primitive subtype " + subtype + " is not decoded."],
    unknown: ["This subtype's record layout is Unknown."]
  };
}

function parseBvh(v) {
  span(v, 0x10, 0x28);
  if (ascii(v, 0x10, 5) !== "HVB_2") throw new Error("Expected an HVB_2 collision tree.");
  const unknown18 = u32(v, 0x18);
  const payloadSize = u32(v, 0x1c);
  if (payloadSize !== v.byteLength - 16) throw new Error("HVB_2 payload size does not match the file length.");
  const nodes = u32(v, 0x20);
  const nodeStride = u32(v, 0x24);
  const unknown28 = u32(v, 0x28);
  const nodeTable = u32(v, 0x2c);
  const unknown30 = u32(v, 0x30);
  const unknown34 = u32(v, 0x34);
  limited(nodes, MAX_HVB_NODES, "HVB_2 node count");
  if (nodes * 48 > payloadSize - 0x28) throw new Error("HVB_2 node table does not fit the payload.");
  if (nodeStride !== 48) throw new Error("HVB_2 header field 0x24 is " + nodeStride + " instead of the verified 48.");
  if (nodeTable !== (nodes + 1) * 48) throw new Error("HVB_2 header field 0x2C does not equal (N + 1) * 48.");
  return {
    variant: "HVB_2", subtype: null,
    counts: {nodes},
    header: {unknown: unknown18, payloadSize, nodeStride, unknown28, nodeTable, unknown30, unknown34},
    bounds: null,
    shapes: [],
    warnings: [],
    unknown: ["HVB_2 node and child internals are Unknown; only the verified header constants are decoded."]
  };
}

export function parseG1CO(input) {
  const v = viewOf(input);
  const head = container(v);
  const body = head.family === "HLP_3" ? parseHull(v) :
    head.family === "HVB_2" ? parseBvh(v) : parsePrimitive(v);
  return {kind: "g1co", format: "G1CO", version: head.version, size: head.size,
    bounds: null, shapes: [], warnings: [], unknown: [], ...body};
}

// The parser retains decoded geometry, not the source view.
export function estimateG1COBytes(data) {
  let bytes = 2048;
  for (const shape of data.shapes ?? []) {
    bytes += 1024;
    bytes += shape.positions?.byteLength ?? 0;
    bytes += shape.indices?.byteLength ?? 0;
  }
  return bytes;
}
