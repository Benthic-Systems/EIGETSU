// SPDX-License-Identifier: GPL-3.0-only
// Binary FBX 7400 export for a parsed G1M model. One binary tree carries the
// geometry, materials, skin clusters and bind pose; textures are embedded as
// PNG bytes in Video nodes. A pose Map is baked into the bone local transforms
// as a static snapshot, never as an animation. Matrices keep the viewer's
// column-major layout: Blender's FBX writer flattens Blender matrices the same
// way, which is the row-major order the FBX SDK expects for its row-vector
// matrices.
import {stageTypeInfo, materialStageMap} from "./materials.js";
import {normalizeQuaternion} from "./motion.js";
import {encodePNG} from "./png.js";

const VERSION = 7400;
const MAGIC = "Kaydara FBX Binary  \u0000\u001a\u0000";
const FOOT_ID = Uint8Array.of(0xFA, 0xBC, 0xAB, 0x09, 0xD0, 0xC8, 0xD4, 0x66, 0xB1, 0x76, 0xFB, 0x83, 0x1C, 0xF7, 0x26, 0x7E);
const FOOT_MAGIC = Uint8Array.of(0xF8, 0x5A, 0x8C, 0x6A, 0xDE, 0xF5, 0xD9, 0x7E, 0xEC, 0xE9, 0x0C, 0xE3, 0x75, 0x8F, 0x29, 0x0B);
const FILE_ID = Uint8Array.of(0x28, 0xB3, 0x2A, 0xEB, 0xB6, 0x24, 0xCC, 0xC2, 0xBF, 0xC8, 0xB0, 0x2A, 0xA9, 0x2B, 0xFC, 0xF1);
// A fixed timestamp keeps the export byte-identical for the same input, the
// same reason Blender pins its FileId and CreationTime before writing.
const CREATION_TIME = "1970-01-01 00:00:00:000";
const SENTINEL = new Uint8Array(13);
const IDENTITY = Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
const SCALAR_BYTES = {Y: 2, C: 1, I: 4, F: 4, D: 8, L: 8};
const ARRAY_BYTES = {f: 4, d: 8, l: 8, i: 4, b: 1};
const ENCODER = new TextEncoder();

function fail(message) { throw new Error(message); }

// Little-endian byte builder with a backpatchable uint32 for node end offsets.
function builder() {
  let data = new Uint8Array(1024), view = new DataView(data.buffer), length = 0;
  function ensure(count) {
    if (length + count <= data.length) return;
    let size = data.length * 2;
    while (size < length + count) size *= 2;
    const next = new Uint8Array(size);
    next.set(data.subarray(0, length));
    data = next; view = new DataView(data.buffer);
  }
  return {
    length: () => length,
    u8(value) { ensure(1); data[length++] = value; },
    i16(value) { ensure(2); view.setInt16(length, value, true); length += 2; },
    i32(value) { ensure(4); view.setInt32(length, value, true); length += 4; },
    u32(value) { ensure(4); view.setUint32(length, value, true); length += 4; },
    f32(value) { ensure(4); view.setFloat32(length, value, true); length += 4; },
    f64(value) { ensure(8); view.setFloat64(length, value, true); length += 8; },
    i64(value) { ensure(8); view.setBigInt64(length, BigInt(value), true); length += 8; },
    raw(bytes) { ensure(bytes.length); data.set(bytes, length); length += bytes.length; },
    patchU32(at, value) { view.setUint32(at, value, true); },
    finish() { return data.slice(0, length); }
  };
}

function node(name, props = [], children = []) { return {name, props, children}; }
const int = value => ["I", value];
const int64 = value => ["L", value];
const dbl = value => ["D", value];
const str = value => ["S", value];
const intArray = value => ["i", value];
const dblArray = value => ["d", value];
const raw = value => ["R", value];

function propertyLength([code, value]) {
  if (code === "S") return 5 + ENCODER.encode(value).length;
  if (code === "R") return 5 + value.length;
  if (ARRAY_BYTES[code] !== undefined) return 13 + value.length * ARRAY_BYTES[code];
  const size = SCALAR_BYTES[code];
  if (!size) fail("Unsupported FBX property code " + code + ".");
  return 1 + size;
}

function writeProperty(b, [code, value]) {
  b.u8(code.charCodeAt(0));
  switch (code) {
    case "Y": b.i16(value); return;
    case "C": b.u8(value ? 1 : 0); return;
    case "I": b.i32(value); return;
    case "F": b.f32(value); return;
    case "D": b.f64(value); return;
    case "L": b.i64(value); return;
    case "S": {
      const bytes = ENCODER.encode(value);
      b.u32(bytes.length); b.raw(bytes); return;
    }
    case "R": b.u32(value.length); b.raw(value); return;
    default: {
      const size = ARRAY_BYTES[code];
      if (!size) fail("Unsupported FBX property code " + code + ".");
      b.u32(value.length); b.u32(0); b.u32(value.length * size);
      for (const x of value) {
        if (code === "f") b.f32(x);
        else if (code === "d") b.f64(x);
        else if (code === "i") b.i32(x);
        else if (code === "l") b.i64(x);
        else b.u8(x);
      }
    }
  }
}

// A node record is sealed once its children are written: the absolute end
// offset is backpatched over the placeholder. The 13-byte null record closes a
// child list, and also an empty node that is not the last sibling.
function writeNode(b, element, lastSibling) {
  const start = b.length();
  b.u32(0);
  b.u32(element.props.length);
  let properties = 0;
  for (const prop of element.props) properties += propertyLength(prop);
  b.u32(properties);
  const name = ENCODER.encode(element.name);
  if (name.length > 255) fail("FBX node name is too long: " + element.name);
  b.u8(name.length);
  b.raw(name);
  for (const prop of element.props) writeProperty(b, prop);
  element.children.forEach((child, at) => writeNode(b, child, at === element.children.length - 1));
  if (element.children.length || (!element.props.length && !lastSibling)) b.raw(SENTINEL);
  b.patchU32(start, b.length());
}

function serialize(root) {
  const b = builder();
  b.raw(ENCODER.encode(MAGIC));
  b.u32(VERSION);
  root.forEach((element, at) => writeNode(b, element, at === root.length - 1));
  b.raw(SENTINEL);
  b.raw(FOOT_ID);
  b.u32(0);
  let pad = ((b.length() + 15) & ~15) - b.length();
  if (!pad) pad = 16;
  b.raw(new Uint8Array(pad));
  b.u32(VERSION);
  b.raw(new Uint8Array(120));
  b.raw(FOOT_MAGIC);
  return b.finish();
}

function finite(values, length, label) {
  if (!values || typeof values.length !== "number" || values.length < length) {
    fail(label + " must have " + length + " components.");
  }
  const out = new Array(length);
  for (let i = 0; i < length; i++) {
    const x = Number(values[i]);
    if (!Number.isFinite(x)) fail(label + " has a non-finite component.");
    out[i] = x;
  }
  return out;
}

// Column-major 4x4 helpers, matching the viewer's skinning math.
function quatMatrix([x, y, z, w]) {
  const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, xw = x * w, yw = y * w, zw = z * w;
  return new Float64Array([
    1 - 2 * (yy + zz), 2 * (xy + zw), 2 * (xz - yw), 0,
    2 * (xy - zw), 1 - 2 * (xx + zz), 2 * (yz + xw), 0,
    2 * (xz + yw), 2 * (yz - xw), 1 - 2 * (xx + yy), 0,
    0, 0, 0, 1
  ]);
}
function localMatrix(translation, rotation, scale) {
  const m = quatMatrix(rotation);
  for (let i = 0; i < 3; i++) { m[i] *= scale[0]; m[4 + i] *= scale[1]; m[8 + i] *= scale[2]; }
  m[12] = translation[0]; m[13] = translation[1]; m[14] = translation[2];
  return m;
}
function multiply(a, b) {
  const c = new Float64Array(16);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++) c[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k];
  return c;
}
function invertAffine(m) {
  const a = m[0], b = m[1], c = m[2], d = m[4], e = m[5], f = m[6], g = m[8], h = m[9], i = m[10];
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (!det || !Number.isFinite(det)) fail("A joint has a non-invertible bind transform.");
  const s = 1 / det;
  const r00 = A * s, r01 = (c * h - b * i) * s, r02 = (b * f - c * e) * s;
  const r10 = B * s, r11 = (a * i - c * g) * s, r12 = (c * d - a * f) * s;
  const r20 = C * s, r21 = (b * g - a * h) * s, r22 = (a * e - b * d) * s;
  const tx = m[12], ty = m[13], tz = m[14];
  return new Float64Array([
    r00, r01, r02, 0,
    r10, r11, r12, 0,
    r20, r21, r22, 0,
    -(r00 * tx + r10 * ty + r20 * tz), -(r01 * tx + r11 * ty + r21 * tz), -(r02 * tx + r12 * ty + r22 * tz), 1
  ]);
}

// Quaternion to FBX Euler degrees for R = Rz * Ry * Rx (RotationOrder 0).
// The input must be a unit quaternion (bind and pose rotations are normalized
// before they reach this function). At |m[2]| = 1 the rotation is gimbal
// locked and the ordinary atan2 pair is 0/0, so the fallback reconstructs the
// twist from m[4], m[5] instead, which is exact there. Near gimbal the
// ordinary branch stays exact for a unit quaternion: its error grows only as
// the double rounding eps / sqrt(1 - |m[2]|) (eps = 2.2e-16), while the
// fallback is off by O(sqrt(1 - |m[2]|)) - at 1 - |m[2]| = 1e-6 that is ~3e-13
// versus ~3e-3, measured. The two cross over around 1e-16, so the threshold
// below is deliberately tight: widening it would make near-gimbal joints less
// accurate, not more.
function eulerDegrees(rotation) {
  const m = quatMatrix(rotation);
  // atan2 instead of asin: asin has an infinite derivative at +-1, so next to
  // gimbal lock it turns 1e-16 of matrix rounding into ~1e-8 of angle error.
  const y = Math.atan2(-m[2], Math.hypot(m[0], m[1]));
  const x = Math.abs(m[2]) < 1 - 1e-9
    ? Math.atan2(m[6], m[10])
    : Math.atan2(m[2] < 0 ? m[4] : -m[4], m[5]);
  const z = Math.abs(m[2]) < 1 - 1e-9 ? Math.atan2(m[1], m[0]) : 0;
  return [x, y, z].map(value => {
    const degrees = value * 180 / Math.PI;
    return degrees === 0 ? 0 : degrees;
  });
}

// A pose value is either a legacy rotation quaternion or a partial
// {rotation, translation, scale} override, exactly as the viewer accepts.
function poseValue(value, at) {
  if (value === undefined || value === null) return null;
  if (Array.isArray(value) || ArrayBuffer.isView(value)) {
    return {rotation: normalizeQuaternion(finite(value, 4, "Pose rotation for joint " + at))};
  }
  if (typeof value !== "object") fail("Pose for joint " + at + " is invalid.");
  const out = {};
  if (value.rotation !== undefined) out.rotation = normalizeQuaternion(finite(value.rotation, 4, "Pose rotation for joint " + at));
  if (value.translation !== undefined) out.translation = finite(value.translation, 3, "Pose translation for joint " + at);
  if (value.scale !== undefined) out.scale = finite(value.scale, 3, "Pose scale for joint " + at);
  return out;
}

function floatData(values, label, length = null) {
  if (!values || typeof values.length !== "number") fail(label + " are missing.");
  if (length !== null && values.length !== length) fail(label + " do not match the vertex count.");
  const out = values instanceof Float32Array ? values : Float32Array.from(values);
  for (let i = 0; i < out.length; i++) if (!Number.isFinite(out[i])) fail(label + " contain a non-finite value.");
  return out;
}

// FBX normals should be unit length. A degenerate source normal has no
// defined direction, so use a stable fallback for that vertex.
function normalData(values, label, length) {
  const input = floatData(values, label, length), out = new Float32Array(length);
  for (let i = 0; i < length; i += 3) {
    const norm = Math.hypot(input[i], input[i + 1], input[i + 2]);
    if (norm) {
      out[i] = input[i] / norm; out[i + 1] = input[i + 1] / norm; out[i + 2] = input[i + 2] / norm;
    } else out[i + 2] = 1;
  }
  return out;
}

function indexData(values, at, vertexCount) {
  if (!values || typeof values.length !== "number") fail("Submesh " + at + " has no indices.");
  if (!values.length || values.length % 3) fail("Submesh " + at + " indices must form complete triangles.");
  const out = new Uint32Array(values.length);
  for (let i = 0; i < values.length; i++) {
    const x = values[i];
    if (!Number.isInteger(x) || x < 0 || x >= vertexCount) fail("Submesh " + at + " has an index outside its vertex buffer.");
    out[i] = x;
  }
  return out;
}

function skinAttributes(submesh, at, vertexCount, jointCount, palettes) {
  const entries = Array.isArray(palettes) ? palettes[submesh.paletteIndex ?? 0] : null;
  if (!Array.isArray(entries) || !entries.length) fail("Submesh " + at + " has skin data but the model has no palette entries.");
  const weightsIn = submesh.skin.weights, jointsIn = submesh.skin.joints;
  if (!weightsIn || weightsIn.length !== vertexCount * 4) fail("Submesh " + at + " skin weights do not match the vertex count.");
  if (!jointsIn || jointsIn.length !== vertexCount * 4) fail("Submesh " + at + " skin joints do not match the vertex count.");
  const jointValues = new Uint16Array(vertexCount * 4), weights = new Float32Array(vertexCount * 4);
  for (let v = 0; v < vertexCount; v++) {
    const influences = [];
    let sum = 0;
    for (let k = 0; k < 4; k++) {
      const i = v * 4 + k, weight = weightsIn[i];
      if (!Number.isFinite(weight) || weight < 0) fail("Submesh " + at + " has an invalid skin weight.");
      if (weight === 0) continue;
      const rawIndex = jointsIn[i];
      if (!Number.isInteger(rawIndex) || rawIndex < 0 || rawIndex % 3) fail("Submesh " + at + " has an invalid blend index.");
      const entry = entries[rawIndex / 3];
      if (!entry || !Number.isInteger(entry.joint) || entry.joint < 0 || entry.joint >= jointCount || entry.joint > 65535) {
        fail("Submesh " + at + " references a joint outside the skeleton.");
      }
      // A joint may appear more than once in the source. Merge its weights
      // so the exported vertex has only one nonzero influence per joint.
      const existing = influences.find(influence => influence.joint === entry.joint);
      if (existing) existing.weight += weight;
      else influences.push({joint: entry.joint, weight});
      sum += weight;
    }
    if (!Number.isFinite(sum)) fail("Submesh " + at + " has an invalid skin weight sum.");
    // A vertex with no usable influence stays at the bind pose: weight 1 on
    // joint 0, which always exists because skinning requires a skeleton.
    if (!sum) { weights[v * 4] = 1; continue; }
    influences.forEach((influence, k) => {
      jointValues[v * 4 + k] = influence.joint;
      weights[v * 4 + k] = influence.weight / sum;
    });
  }
  return {joints: jointValues, weights};
}

function p(name, type, label, flags, values = []) {
  return node("P", [str(name), str(type), str(label), str(flags), ...values]);
}

function headerExtension() {
  return node("FBXHeaderExtension", [], [
    node("FBXHeaderVersion", [int(1003)]),
    node("FBXVersion", [int(VERSION)]),
    node("EncryptionType", [int(0)]),
    node("CreationTimeStamp", [], [
      node("Version", [int(1000)]),
      node("Year", [int(1970)]),
      node("Month", [int(1)]),
      node("Day", [int(1)]),
      node("Hour", [int(0)]),
      node("Minute", [int(0)]),
      node("Second", [int(0)]),
      node("Millisecond", [int(0)])
    ]),
    node("Creator", [str("EIGETSU Asset Viewer")])
  ]);
}

function globalSettings() {
  return node("GlobalSettings", [], [
    node("Version", [int(1000)]),
    node("Properties70", [], [
      p("UpAxis", "int", "Integer", "", [int(1)]),
      p("UpAxisSign", "int", "Integer", "", [int(1)]),
      p("FrontAxis", "int", "Integer", "", [int(2)]),
      p("FrontAxisSign", "int", "Integer", "", [int(-1)]),
      p("CoordAxis", "int", "Integer", "", [int(0)]),
      p("CoordAxisSign", "int", "Integer", "", [int(1)]),
      p("OriginalUpAxis", "int", "Integer", "", [int(1)]),
      p("OriginalUpAxisSign", "int", "Integer", "", [int(1)]),
      p("UnitScaleFactor", "double", "Number", "", [dbl(1)]),
      p("OriginalUnitScaleFactor", "double", "Number", "", [dbl(1)]),
      p("AmbientColor", "ColorRGB", "Color", "", [dbl(0), dbl(0), dbl(0)]),
      p("DefaultCamera", "KString", "", "", [str("Producer Perspective")]),
      p("TimeMode", "enum", "", "", [int(0)]),
      p("TimeSpanStart", "KTime", "Time", "", [int64(0)]),
      p("TimeSpanStop", "KTime", "Time", "", [int64(46186158000)]),
      p("CustomFrameRate", "double", "Number", "", [dbl(24)])
    ])
  ]);
}

function geometryNode(id, mesh, at) {
  const polygons = new Int32Array(mesh.indices.length);
  for (let i = 0; i < mesh.indices.length; i++) polygons[i] = i % 3 === 2 ? ~mesh.indices[i] : mesh.indices[i];
  const children = [
    node("Vertices", [dblArray(Float64Array.from(mesh.positions))]),
    node("PolygonVertexIndex", [intArray(polygons)])
  ];
  const layerElements = [];
  if (mesh.normals) {
    layerElements.push("LayerElementNormal");
    children.push(node("LayerElementNormal", [], [
      node("Version", [int(101)]),
      node("Name", [str("")]),
      node("MappingInformationType", [str("ByPolygonVertex")]),
      node("ReferenceInformationType", [str("IndexToDirect")]),
      node("Normals", [dblArray(Float64Array.from(mesh.normals))]),
      node("NormalsIndex", [intArray(mesh.indices)])
    ]));
  }
  if (mesh.uvs) {
    layerElements.push("LayerElementUV");
    children.push(node("LayerElementUV", [], [
      node("Version", [int(101)]),
      node("Name", [str("UVMap")]),
      node("MappingInformationType", [str("ByPolygonVertex")]),
      node("ReferenceInformationType", [str("IndexToDirect")]),
      node("UV", [dblArray(Float64Array.from(mesh.uvs))]),
      node("UVIndex", [intArray(mesh.indices)])
    ]));
  }
  layerElements.push("LayerElementMaterial");
  children.push(node("LayerElementMaterial", [], [
    node("Version", [int(101)]),
    node("Name", [str("")]),
    node("MappingInformationType", [str("AllSame")]),
    node("ReferenceInformationType", [str("IndexToDirect")]),
    node("Materials", [intArray(Int32Array.of(0))])
  ]));
  children.push(node("Layer", [int(0)], [
    node("Version", [int(100)]),
    ...layerElements.map(type => node("LayerElement", [], [
      node("Type", [str(type)]),
      node("TypedIndex", [int(0)])
    ]))
  ]));
  return node("Geometry", [int64(id), str("G1M_submesh_" + at + "\u0000\u0001Geometry"), str("Mesh")], children);
}

function meshModelNode(id, at) {
  return node("Model", [int64(id), str("G1M_submesh_" + at + "\u0000\u0001Model"), str("Mesh")], [
    node("Version", [int(232)]),
    node("Properties70", [], [
      p("RotationOrder", "enum", "", "", [int(0)]),
      p("InheritType", "enum", "", "", [int(1)]),
      p("DefaultAttributeIndex", "int", "Integer", "", [int(0)])
    ])
  ]);
}

function boneModelNode(id, name, local) {
  const euler = eulerDegrees(local.rotation);
  return node("Model", [int64(id), str(name + "\u0000\u0001Model"), str("LimbNode")], [
    node("Version", [int(232)]),
    node("Properties70", [], [
      p("Lcl Translation", "Lcl Translation", "", "A", local.translation.map(dbl)),
      p("Lcl Rotation", "Lcl Rotation", "", "A", euler.map(dbl)),
      p("Lcl Scaling", "Lcl Scaling", "", "A", local.scale.map(dbl)),
      p("RotationOrder", "enum", "", "", [int(0)]),
      p("InheritType", "enum", "", "", [int(1)])
    ])
  ]);
}

function nodeAttributeNode(id, name) {
  return node("NodeAttribute", [int64(id), str(name + "\u0000\u0001NodeAttribute"), str("LimbNode")], [
    node("Properties70", [], [p("DefaultAttributeIndex", "int", "Integer", "", [int(0)])]),
    node("TypeFlags", [str("Skeleton")])
  ]);
}

function skinNode(id) {
  return node("Deformer", [int64(id), str("Skin\u0000\u0001Deformer"), str("Skin")], [
    node("Version", [int(101)]),
    node("Link_DeformAcuracy", [dbl(50)])
  ]);
}

function clusterNode(id, indexes, weights, transform, link) {
  const children = [
    node("Version", [int(100)]),
    node("UserData", [str(""), str("")])
  ];
  if (indexes.length) {
    children.push(node("Indexes", [intArray(indexes)]), node("Weights", [dblArray(weights)]));
  }
  children.push(node("Transform", [dblArray(transform)]), node("TransformLink", [dblArray(link)]));
  return node("Deformer", [int64(id), str("Cluster\u0000\u0001SubDeformer"), str("Cluster")], children);
}

function poseNode(id, matrix) {
  return node("PoseNode", [], [
    node("Node", [int64(id)]),
    node("Matrix", [dblArray(Float64Array.from(matrix))])
  ]);
}

function materialNode(id, name) {
  return node("Material", [int64(id), str(name + "\u0000\u0001Material"), str("")], [
    node("Version", [int(102)]),
    node("ShadingModel", [str("phong")]),
    node("MultiLayer", [int(0)]),
    node("Properties70", [], [
      p("DiffuseColor", "Color", "", "A", [dbl(1), dbl(1), dbl(1)]),
      p("AmbientColor", "Color", "", "A", [dbl(0), dbl(0), dbl(0)]),
      p("SpecularColor", "Color", "", "A", [dbl(0.2), dbl(0.2), dbl(0.2)]),
      p("Shininess", "double", "Number", "", [dbl(20)]),
      p("Opacity", "double", "Number", "", [dbl(1)])
    ])
  ]);
}

function textureNode(id, name, file, media) {
  return node("Texture", [int64(id), str(name + "\u0000\u0001Texture"), str("")], [
    node("Type", [str("")]),
    node("Version", [int(202)]),
    node("TextureName", [str(name + "\u0000\u0001Texture")]),
    node("Media", [str(media)]),
    node("FileName", [str(file)]),
    node("RelativeFilename", [str(file)]),
    node("ModelUVTranslation", [dbl(0), dbl(0)]),
    node("ModelUVScaling", [dbl(1), dbl(1)]),
    node("Texture_Alpha_Source", [str("None")]),
    node("Cropping", [int(0), int(0), int(0), int(0)])
  ]);
}

function videoNode(id, name, file, png) {
  return node("Video", [int64(id), str(name + "\u0000\u0001Video"), str("Clip")], [
    node("Type", [str("Clip")]),
    node("Version", [int(103)]),
    node("UseMipMap", [int(0)]),
    node("Filename", [str(file)]),
    node("RelativeFilename", [str(file)]),
    node("Content", [raw(png)])
  ]);
}

// Group the four normalized influences per vertex in one pass. skinAttributes
// already merges duplicate joints and assigns zero-weight vertices to joint 0.
function clusterWeights(skin) {
  const clusters = new Map();
  for (let vertex = 0; vertex < skin.weights.length / 4; vertex++) {
    for (let k = 0; k < 4; k++) {
      const i = vertex * 4 + k, weight = skin.weights[i];
      if (!weight) continue;
      const bone = skin.joints[i];
      let cluster = clusters.get(bone);
      if (!cluster) { cluster = {indexes: [], weights: []}; clusters.set(bone, cluster); }
      cluster.indexes.push(vertex); cluster.weights.push(weight);
    }
  }
  return clusters;
}

export function exportFBX(model, options = {}) {
  if (!model || typeof model !== "object") fail("Expected a parsed G1M model.");
  if (!options || typeof options !== "object") fail("options must be an object.");
  const submeshes = Array.isArray(model.submeshes) ? model.submeshes : [];
  if (!submeshes.length) fail("No geometry to export.");
  const textureList = options.textures ?? [];
  if (!Array.isArray(textureList)) fail("textures must be an array of {material, texture} entries.");
  const pose = options.pose ?? null;
  if (pose !== null && !(pose instanceof Map)) fail("pose must be a Map of joint overrides or null.");

  const materialCount = Number.isInteger(model.materialCount) && model.materialCount >= 0 ? model.materialCount : null;
  const stages = materialStageMap(model.textureStages);
  const materialIndices = [], materialSet = new Set();
  submeshes.forEach((submesh, at) => {
    // Procedural demo meshes carry no material; they share material 0.
    const material = submesh?.material ?? 0;
    if (!Number.isInteger(material) || material < 0) fail("Submesh " + at + " has an invalid material index.");
    if (materialCount !== null && material >= materialCount) {
      fail("Submesh " + at + " references material " + material + " beyond the model's " + materialCount + " materials.");
    }
    if (!materialSet.has(material)) { materialSet.add(material); materialIndices.push(material); }
  });
  materialIndices.sort((a, b) => a - b);

  const texturesByMaterial = new Map();
  let totalPixels = 0;
  textureList.forEach((entry, at) => {
    if (!entry || typeof entry !== "object") fail("Texture entry " + at + " is invalid.");
    const material = entry.material, texture = entry.texture;
    if (!Number.isInteger(material) || material < 0) fail("Texture entry " + at + " has an invalid material index.");
    if (!texture || !Number.isSafeInteger(texture.width) || !Number.isSafeInteger(texture.height) ||
        texture.width <= 0 || texture.height <= 0) fail("Texture entry " + at + " has invalid dimensions.");
    const rgba = texture.rgba;
    if (!ArrayBuffer.isView(rgba) || rgba.BYTES_PER_ELEMENT !== 1 || rgba.length !== texture.width * texture.height * 4) {
      fail("Texture entry " + at + " must carry width \u00d7 height RGBA bytes.");
    }
    if (materialSet.has(material) && !texturesByMaterial.has(material)) {
      totalPixels += texture.width * texture.height;
      if (!Number.isSafeInteger(totalPixels) || totalPixels > 16 * 1024 * 1024) fail("Textures exceed the 16 Mi-pixel PNG encoder limit.");
      texturesByMaterial.set(material, texture);
    }
  });

  const skeleton = model.skeleton ?? null;
  const joints = Array.isArray(skeleton?.joints) ? skeleton.joints : null;
  if (skeleton && (!joints || !joints.length)) fail("The model skeleton has no joints.");
  if (pose && !joints) fail("A pose requires a model skeleton.");
  const parents = [], bindLocals = [], locals = [], worlds = [];
  if (joints) {
    joints.forEach((joint, at) => {
      if (!joint || typeof joint !== "object") fail("Joint " + at + " is invalid.");
      const parent = joint.parent;
      if (Number.isInteger(parent) && parent >= 0 && parent < joints.length) {
        if (parent === at) fail("Joint " + at + " is its own parent.");
        parents.push(parent);
      } else parents.push(-1);
      bindLocals.push({
        translation: finite(joint.translation, 3, "Joint " + at + " translation"),
        // G1MS quaternions are stored with limited precision; normalize so
        // the bind worlds stay orthogonal and the Euler decomposition is
        // exact (the old bindRotation normalized internally as well).
        rotation: normalizeQuaternion(finite(joint.rotation, 4, "Joint " + at + " rotation")),
        scale: finite(joint.scale, 3, "Joint " + at + " scale")
      });
    });
    for (const key of pose?.keys() ?? []) {
      if (!Number.isInteger(key) || key < 0 || key >= joints.length) fail("Pose references joint " + key + " outside the skeleton.");
    }
    bindLocals.forEach((local, at) => {
      const override = poseValue(pose?.get(at), at);
      locals.push({
        translation: override?.translation ?? local.translation,
        rotation: override?.rotation ?? local.rotation,
        scale: override?.scale ?? local.scale
      });
    });
    const bindMatrices = bindLocals.map(local => localMatrix(local.translation, local.rotation, local.scale));
    const state = new Uint8Array(joints.length);
    for (let at = 0; at < joints.length; at++) {
      if (worlds[at]) continue;
      const chain = [];
      let index = at;
      while (index >= 0 && !worlds[index] && state[index] === 0) {
        state[index] = 1;
        chain.push(index);
        index = parents[index];
      }
      if (index >= 0 && state[index] === 1) fail("The skeleton joint hierarchy contains a cycle.");
      let parent = index >= 0 ? worlds[index] : null;
      while (chain.length) {
        const joint = chain.pop();
        parent = worlds[joint] = parent ? multiply(parent, bindMatrices[joint]) : bindMatrices[joint];
        state[joint] = 2;
      }
    }
  }

  const meshes = submeshes.map((submesh, at) => {
    if (!submesh || typeof submesh !== "object") fail("Submesh " + at + " is invalid.");
    const positions = floatData(submesh.positions, "Submesh " + at + " positions");
    if (!positions.length || positions.length % 3) fail("Submesh " + at + " positions must form complete vertices.");
    const vertexCount = positions.length / 3;
    const indices = indexData(submesh.indices, at, vertexCount);
    const normals = submesh.normals ? normalData(submesh.normals, "Submesh " + at + " normals", vertexCount * 3) : null;
    const uvs = submesh.hasUV !== false && submesh.uvs ? floatData(submesh.uvs, "Submesh " + at + " UVs", vertexCount * 2) : null;
    if (texturesByMaterial.has(submesh.material ?? 0) && !uvs) fail("Submesh " + at + " has an assigned texture but no UVs.");
    let skin = null;
    if (submesh.skin) {
      if (!joints) fail("Submesh " + at + " has skin data but the model has no skeleton.");
      skin = skinAttributes(submesh, at, vertexCount, joints.length, model.palettes);
    }
    return {material: submesh.material ?? 0, positions, normals, uvs, indices, skin};
  });

  const objects = [], connections = [];
  let nextId = 1000;
  const takeId = () => nextId++;
  const connect = (kind, child, parent, property) => {
    const props = [str(kind), int64(child), int64(parent)];
    if (property !== undefined) props.push(str(property));
    connections.push(node("C", props));
  };

  const boneNames = [];
  if (joints) {
    const used = new Set();
    joints.forEach((joint, at) => {
      let base = typeof joint.name === "string" ? joint.name.replace(/[\u0000-\u001f]/g, " ").trim() : "";
      if (!base) base = "Joint " + at;
      let name = base;
      for (let n = 2; used.has(name); n++) name = base + "_" + n;
      used.add(name);
      boneNames.push(name);
    });
  }

  const boneIds = joints ? joints.map(() => takeId()) : [];
  const attributeIds = joints ? joints.map(() => takeId()) : [];
  const meshIds = meshes.map(() => takeId());
  const geometryIds = meshes.map(() => takeId());
  const skinIds = meshes.map(mesh => mesh.skin ? takeId() : 0);
  const clusters = meshes.map(mesh => mesh.skin ? clusterWeights(mesh.skin) : null);
  const clusterIds = clusters.map(groups => groups ? new Map([...groups.keys()].map(bone => [bone, takeId()])) : null);
  const materialIds = new Map(materialIndices.map(material => [material, takeId()]));
  const textureIds = new Map(), videoIds = new Map();
  for (const material of materialIndices) {
    if (!texturesByMaterial.has(material)) continue;
    textureIds.set(material, takeId());
    videoIds.set(material, takeId());
  }
  const poseId = joints ? takeId() : 0;
  const documentId = takeId();

  if (joints) joints.forEach((joint, at) => {
    objects.push({type: "Model", node: boneModelNode(boneIds[at], boneNames[at], locals[at])});
    objects.push({type: "NodeAttribute", node: nodeAttributeNode(attributeIds[at], boneNames[at])});
    connect("OO", attributeIds[at], boneIds[at]);
    connect("OO", boneIds[at], parents[at] >= 0 ? boneIds[parents[at]] : 0);
  });

  // The viewer has no separate mesh object transform; the mesh sits at the
  // origin, so a cluster's Transform is bone_world^-1 * mesh_world.
  const meshWorld = IDENTITY;
  meshes.forEach((mesh, at) => {
    objects.push({type: "Geometry", node: geometryNode(geometryIds[at], mesh, at)});
    objects.push({type: "Model", node: meshModelNode(meshIds[at], at)});
    connect("OO", geometryIds[at], meshIds[at]);
    connect("OO", meshIds[at], 0);
    if (mesh.skin) {
      objects.push({type: "Deformer", node: skinNode(skinIds[at])});
      connect("OO", skinIds[at], geometryIds[at]);
      clusters[at].forEach(({indexes, weights}, bone) => {
        const clusterId = clusterIds[at].get(bone);
        // The file node name is "Deformer" for skins and clusters alike; the
        // Definitions template is shared too (Blender writes one Deformer type).
        objects.push({type: "Deformer", node: clusterNode(clusterId, Int32Array.from(indexes), Float64Array.from(weights),
          multiply(invertAffine(worlds[bone]), meshWorld), worlds[bone])});
        connect("OO", clusterId, skinIds[at]);
        connect("OO", boneIds[bone], clusterId);
      });
    }
    connect("OO", materialIds.get(mesh.material), meshIds[at]);
  });

  if (joints) {
    const poseNodes = [
      ...meshes.map((mesh, at) => poseNode(meshIds[at], meshWorld)),
      ...joints.map((joint, at) => poseNode(boneIds[at], worlds[at]))
    ];
    objects.push({type: "Pose", node: node("Pose", [int64(poseId), str("BindPose\u0000\u0001Pose"), str("BindPose")], [
      node("Type", [str("BindPose")]),
      node("Version", [int(100)]),
      node("NbPoseNodes", [int(poseNodes.length)]),
      ...poseNodes
    ])});
  }

  materialIndices.forEach((material, at) => {
    const info = stageTypeInfo(stages.get(material)?.type);
    const name = "Material " + material + " - " + info.label + " (" + info.confidence + ")";
    const materialId = materialIds.get(material);
    objects.push({type: "Material", node: materialNode(materialId, name)});
    const texture = texturesByMaterial.get(material);
    if (!texture) return;
    const textureId = textureIds.get(material), videoId = videoIds.get(material);
    const file = "Material_" + material + ".png";
    objects.push({type: "Texture", node: textureNode(textureId, "Texture " + material, file, "Video " + material + "\u0000\u0001Video")});
    objects.push({type: "Video", node: videoNode(videoId, "Video " + material, file, encodePNG(texture.rgba, texture.width, texture.height))});
    connect("OO", videoId, textureId);
    connect("OP", textureId, materialId, "DiffuseColor");
  });

  const counts = new Map();
  for (const object of objects) counts.set(object.type, (counts.get(object.type) ?? 0) + 1);
  const definitions = node("Definitions", [], [
    node("Version", [int(100)]),
    node("Count", [int(objects.length)]),
    ...[...counts].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([type, count]) =>
      node("ObjectType", [str(type)], [node("Count", [int(count)])]))
  ]);

  return serialize([
    headerExtension(),
    node("FileId", [raw(FILE_ID)]),
    node("CreationTime", [str(CREATION_TIME)]),
    node("Creator", [str("EIGETSU Asset Viewer")]),
    globalSettings(),
    node("Documents", [], [
      node("Count", [int(1)]),
      node("Document", [int64(documentId), str(""), str("Scene")], [
        node("Properties70", [], [p("SourceObject", "object", "", "")]),
        node("RootNode", [int64(0)])
      ])
    ]),
    node("References", []),
    definitions,
    node("Objects", [], objects.map(object => object.node)),
    node("Connections", [], connections),
    node("Takes", [], [node("Current", [str("")])])
  ]);
}

// Low-level record API, shared with exportFBX and pinned directly by the
// binary record tests (sentinel rules and property codes).
export {node as fbxNode, serialize as encodeFBX};
