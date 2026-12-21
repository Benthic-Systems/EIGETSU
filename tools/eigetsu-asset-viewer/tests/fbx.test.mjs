// SPDX-License-Identifier: GPL-3.0-only
// Synthetic binary FBX export tests. No game data is involved; the file is
// parsed by a tiny independent reader so every node record and offset is
// checked against the bytes actually written.
import test from "node:test";
import assert from "node:assert/strict";
import {exportFBX, fbxNode, encodeFBX} from "../src/export-fbx.js";

const half = Math.SQRT1_2;
const HEADER_MAGIC = "Kaydara FBX Binary  \u0000\u001a\u0000";
const FOOT_ID = Buffer.from([0xFA, 0xBC, 0xAB, 0x09, 0xD0, 0xC8, 0xD4, 0x66, 0xB1, 0x76, 0xFB, 0x83, 0x1C, 0xF7, 0x26, 0x7E]);
const FOOT_MAGIC = Buffer.from([0xF8, 0x5A, 0x8C, 0x6A, 0xDE, 0xF5, 0xD9, 0x7E, 0xEC, 0xE9, 0x0C, 0xE3, 0x75, 0x8F, 0x29, 0x0B]);
const PNG_MAGIC = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];

// A G1M-like model: two submeshes sharing a two-joint skeleton, the second
// submesh skinned through a two-entry palette.
function model() {
  return {
    kind: "model",
    submeshes: [
      {index: 0, material: 0, hasUV: true,
        positions: new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]),
        normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
        uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
        indices: Uint32Array.of(0, 1, 2, 0, 2, 3), skin: null},
      {index: 1, material: 1, paletteIndex: 1, hasUV: false,
        positions: new Float32Array([0, 0, 1, 1, 0, 1, 0, 1, 1]),
        normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
        uvs: new Float32Array(0),
        indices: Uint32Array.of(0, 1, 2),
        skin: {
          weights: Float32Array.of(2, 2, 0, 0, 1, 0, 0, 0, 0.25, 0.25, 0.25, 0.25),
          joints: Uint8Array.of(0, 3, 0, 0, 0, 0, 0, 0, 3, 0, 0, 0)
        }}
    ],
    skeleton: {
      joints: [
        {translation: [1, 2, 3], rotation: [0, 0, half, half], scale: [2, 2, 2], parent: -1},
        {translation: [0, 1, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1], parent: 0}
      ],
      mapping: Uint16Array.of(0, 1)
    },
    palettes: [[], [{physics: 0, joint: 0}, {physics: 0, joint: 1}]],
    textureStages: [
      {material: 0, index: 0, layer: 0, type: 3, other: 0, tileX: 0, tileY: 0},
      {material: 1, index: 1, layer: 0, type: 1, other: 0, tileX: 0, tileY: 0}
    ],
    materialCount: 2
  };
}

const RGBA = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 128]);

function find(list, name) {
  const node = (Array.isArray(list) ? list : list.children).find(child => child.name === name);
  assert.ok(node, "Missing FBX node " + name);
  return node;
}
function findAll(list, name) {
  return (Array.isArray(list) ? list : list.children).filter(child => child.name === name);
}
// Skin and Cluster records share the FBX node name "Deformer"; the class
// property (third string) separates them.
function deformerNodes(objects, type) {
  return findAll(objects, "Deformer").filter(node => node.props[2] === type);
}
function property(node, name) {
  const entry = findAll(find(node, "Properties70"), "P").find(candidate => candidate.props[0] === name);
  assert.ok(entry, "Missing property " + name);
  return entry.props.slice(4);
}

// Independent binary reader: walks every record, checks the backpatched
// absolute end offset against the real position and validates the footer.
function readFBX(input) {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input);
  assert.equal(buffer.toString("latin1", 0, 23), HEADER_MAGIC);
  const version = buffer.readUInt32LE(23);
  assert.equal(version, 7400);
  let offset = 27;
  function readProperty() {
    const code = String.fromCharCode(buffer[offset++]);
    switch (code) {
      case "Y": { const value = buffer.readInt16LE(offset); offset += 2; return value; }
      case "C": { const value = buffer[offset]; offset += 1; return value; }
      case "I": { const value = buffer.readInt32LE(offset); offset += 4; return value; }
      case "F": { const value = buffer.readFloatLE(offset); offset += 4; return value; }
      case "D": { const value = buffer.readDoubleLE(offset); offset += 8; return value; }
      case "L": { const value = buffer.readBigInt64LE(offset); offset += 8; return value; }
      case "S": {
        const length = buffer.readUInt32LE(offset); offset += 4;
        const value = buffer.toString("utf8", offset, offset + length); offset += length;
        return value;
      }
      case "R": {
        const length = buffer.readUInt32LE(offset); offset += 4;
        const value = buffer.subarray(offset, offset + length); offset += length;
        return value;
      }
      case "f": case "d": case "l": case "i": case "b": {
        const count = buffer.readUInt32LE(offset), encoding = buffer.readUInt32LE(offset + 4), length = buffer.readUInt32LE(offset + 8);
        offset += 12;
        assert.equal(encoding, 0, "Expected a raw array");
        const size = code === "d" || code === "l" ? 8 : code === "i" || code === "f" ? 4 : 1;
        assert.equal(length, count * size, "Array byte length matches its count");
        const values = [];
        for (let i = 0; i < count; i++) {
          if (code === "f") values.push(buffer.readFloatLE(offset));
          else if (code === "d") values.push(buffer.readDoubleLE(offset));
          else if (code === "l") values.push(buffer.readBigInt64LE(offset));
          else if (code === "i") values.push(buffer.readInt32LE(offset));
          else values.push(buffer[offset]);
          offset += size;
        }
        return values;
      }
      default: throw new Error("Unexpected FBX property code " + code);
    }
  }
  function readNode(limit) {
    if (offset + 13 > limit) throw new Error("Truncated node record");
    const start = offset, end = buffer.readUInt32LE(offset);
    if (end === 0) {
      assert.ok(buffer.subarray(start, start + 13).every(byte => byte === 0), "Null record is 13 zero bytes");
      offset += 13;
      return null;
    }
    if (end > limit || end <= start + 13) throw new Error("Invalid end offset at " + start);
    const propertyCount = buffer.readUInt32LE(offset + 4), propertyBytes = buffer.readUInt32LE(offset + 8);
    const nameLength = buffer[offset + 12];
    const name = buffer.toString("latin1", offset + 13, offset + 13 + nameLength);
    offset += 13 + nameLength;
    const propertiesAt = offset, props = [];
    for (let i = 0; i < propertyCount; i++) props.push(readProperty());
    assert.equal(offset - propertiesAt, propertyBytes, "Property list length matches for " + name);
    const children = [];
    let closed = false;
    while (offset < end) {
      const child = readNode(end);
      if (!child) { closed = true; break; }
      children.push(child);
    }
    if (children.length && !closed) throw new Error("Missing null record after children of " + name);
    assert.equal(offset, end, "Node " + name + " ends at its backpatched offset");
    return {name, start, end, props, children};
  }
  const nodes = [];
  while (true) {
    const node = readNode(buffer.length);
    if (!node) break;
    nodes.push(node);
  }
  assert.deepEqual([...buffer.subarray(offset, offset + 16)], [...FOOT_ID]);
  offset += 16;
  assert.equal(buffer.readUInt32LE(offset), 0);
  offset += 4;
  let pad = ((offset + 15) & ~15) - offset;
  if (!pad) pad = 16;
  assert.ok(buffer.subarray(offset, offset + pad).every(byte => byte === 0), "Footer padding is zeroed");
  offset += pad;
  assert.equal(buffer.readUInt32LE(offset), 7400);
  offset += 4;
  assert.ok(buffer.subarray(offset, offset + 120).every(byte => byte === 0), "Footer reserved bytes are zeroed");
  offset += 120;
  assert.deepEqual([...buffer.subarray(offset, offset + 16)], [...FOOT_MAGIC]);
  offset += 16;
  assert.equal(offset, buffer.length, "No trailing bytes");
  return {version, nodes};
}

// Independent column-major TRS and multiply for the cluster checks.
function rotationMatrix([x, y, z, w]) {
  const n = Math.hypot(x, y, z, w) || 1;
  x /= n; y /= n; z /= n; w /= n;
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)
  ];
}
function worldMatrix(t, q, s) {
  const r = rotationMatrix(q);
  return [
    r[0] * s[0], r[3] * s[0], r[6] * s[0], 0,
    r[1] * s[1], r[4] * s[1], r[7] * s[1], 0,
    r[2] * s[2], r[5] * s[2], r[8] * s[2], 0,
    t[0], t[1], t[2], 1
  ];
}
function multiply(a, b) {
  const c = new Array(16).fill(0);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++) c[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k];
  return c;
}
// Rebuild R = Rz * Ry * Rx from FBX Euler degrees, independently of the exporter.
function eulerMatrix([x, y, z]) {
  const [cx, sx] = [Math.cos(x * Math.PI / 180), Math.sin(x * Math.PI / 180)];
  const [cy, sy] = [Math.cos(y * Math.PI / 180), Math.sin(y * Math.PI / 180)];
  const [cz, sz] = [Math.cos(z * Math.PI / 180), Math.sin(z * Math.PI / 180)];
  const r = [
    [cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx],
    [sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx],
    [-sy, cy * sx, cy * cx]
  ];
  return [
    r[0][0], r[1][0], r[2][0], 0,
    r[0][1], r[1][1], r[2][1], 0,
    r[0][2], r[1][2], r[2][2], 0,
    0, 0, 0, 1
  ];
}

test("FBX export writes the exact 7400 header, node order and footer", () => {
  const bytes = Buffer.from(exportFBX(model()));
  assert.equal(bytes.toString("latin1", 0, 23), HEADER_MAGIC);
  assert.equal(bytes.readUInt32LE(23), 7400);
  assert.deepEqual([...bytes.subarray(-16)], [...FOOT_MAGIC]);
  const {nodes} = readFBX(bytes);
  assert.deepEqual(nodes.map(node => node.name),
    ["FBXHeaderExtension", "FileId", "CreationTime", "Creator", "GlobalSettings", "Documents",
      "References", "Definitions", "Objects", "Connections", "Takes"]);
  assert.deepEqual([...find(nodes, "FileId").props[0]], [...Buffer.from("28b32aebb624ccc2bfc8b02aa92bfcf1", "hex")]);
  assert.equal(find(find(nodes, "FBXHeaderExtension"), "FBXVersion").props[0], 7400);
  assert.deepEqual(exportFBX(model()), exportFBX(model()), "Exports are deterministic");
});

test("node records backpatch absolute end offsets and follow the null-record rule", () => {
  const {nodes} = readFBX(Buffer.from(exportFBX(model())));
  const walk = (node, limit) => {
    assert.ok(node.start >= 27 && node.end <= limit, "Node " + node.name + " stays inside its parent");
    for (const child of node.children) walk(child, node.end);
  };
  for (const node of nodes) walk(node, Infinity);
  // An empty node that is not the last sibling carries its own null record.
  const references = find(nodes, "References");
  assert.equal(references.end - references.start, 13 + "References".length + 13);
  // A node with properties and no children does not.
  const fileId = find(nodes, "FileId");
  assert.equal(fileId.end - fileId.start, 13 + "FileId".length + (1 + 4 + 16));
});

test("the null record is omitted after a childless, property-less last sibling", () => {
  const bytes = Buffer.from(encodeFBX([
    fbxNode("Parent", [["I", 7]], [fbxNode("Empty"), fbxNode("Last")])
  ]));
  const {nodes} = readFBX(bytes);
  const parent = find(nodes, "Parent");
  assert.equal(parent.children.length, 2);
  const [empty, last] = parent.children;
  assert.equal(empty.end - empty.start, 13 + "Empty".length + 13, "A non-last empty node is followed by a null record");
  assert.equal(last.end - last.start, 13 + "Last".length, "The last empty sibling has no null record");
  assert.ok(bytes.subarray(parent.end - 13, parent.end).every(byte => byte === 0), "Parent closes its child list");
  assert.ok(bytes.subarray(parent.end, parent.end + 13).every(byte => byte === 0), "The file-level null record terminates the root list");
  assert.deepEqual([...bytes.subarray(parent.end + 13, parent.end + 29)], [...FOOT_ID]);
});

test("the binary writer encodes every property code", () => {
  const bytes = Buffer.from(encodeFBX([
    fbxNode("Props", [
      ["Y", -2], ["C", 1], ["I", -3], ["F", 1.5], ["D", -2.25], ["L", 9007199254740993n],
      ["S", "text"], ["R", Uint8Array.of(1, 2, 3)],
      ["f", Float32Array.of(0.5, -1.5)], ["d", Float64Array.of(0.25)],
      ["i", Int32Array.of(-1, 2)], ["l", BigInt64Array.of(-2n, 3n)], ["b", Uint8Array.of(1, 0)]
    ])
  ]));
  const props = find(readFBX(bytes).nodes, "Props").props;
  assert.deepEqual(props.slice(0, 3), [-2, 1, -3]);
  assert.ok(Math.abs(props[3] - 1.5) < 1e-7);
  assert.equal(props[4], -2.25);
  assert.equal(props[5], 9007199254740993n);
  assert.equal(props[6], "text");
  assert.deepEqual([...props[7]], [1, 2, 3]);
  assert.deepEqual(props[8], [Math.fround(0.5), Math.fround(-1.5)]);
  assert.deepEqual(props[9], [0.25]);
  assert.deepEqual(props[10], [-1, 2]);
  assert.deepEqual(props[11], [-2n, 3n]);
  assert.deepEqual(props[12], [1, 0]);
});

test("geometry keeps positions and marks the last corner of each polygon with ~idx", () => {
  const {nodes} = readFBX(Buffer.from(exportFBX(model())));
  const geometry = find(find(nodes, "Objects"), "Geometry");
  assert.deepEqual(find(geometry, "Vertices").props[0], [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]);
  assert.deepEqual(find(geometry, "PolygonVertexIndex").props[0], [0, 1, -3, 0, 2, -4]);
  const normals = find(geometry, "LayerElementNormal");
  assert.equal(find(normals, "MappingInformationType").props[0], "ByPolygonVertex");
  assert.equal(find(normals, "ReferenceInformationType").props[0], "IndexToDirect");
  assert.deepEqual(find(normals, "NormalsIndex").props[0], [0, 1, 2, 0, 2, 3]);
  const uv = find(geometry, "LayerElementUV");
  assert.equal(find(uv, "UV").props[0].length, 8);
  assert.deepEqual(find(uv, "UVIndex").props[0], [0, 1, 2, 0, 2, 3]);
  const material = find(geometry, "LayerElementMaterial");
  assert.equal(find(material, "MappingInformationType").props[0], "AllSame");
  assert.deepEqual(find(material, "Materials").props[0], [0]);
  assert.deepEqual(findAll(find(geometry, "Layer"), "LayerElement").map(element => find(element, "Type").props[0]),
    ["LayerElementNormal", "LayerElementUV", "LayerElementMaterial"]);
});

test("skin clusters carry bone-space transforms and weighted vertex indexes", () => {
  const {nodes} = readFBX(Buffer.from(exportFBX(model())));
  const clusters = deformerNodes(find(nodes, "Objects"), "Cluster");
  assert.equal(clusters.length, 2);
  const world0 = worldMatrix([1, 2, 3], [0, 0, half, half], [2, 2, 2]);
  const world1 = multiply(world0, worldMatrix([0, 1, 0], [0, 0, 0, 1], [1, 1, 1]));
  [world0, world1].forEach((world, at) => {
    const link = find(clusters[at], "TransformLink").props[0];
    for (let k = 0; k < 16; k++) assert.ok(Math.abs(link[k] - world[k]) < 1e-6, "TransformLink is the bind world of bone " + at);
    const product = multiply(find(clusters[at], "Transform").props[0], link);
    for (let k = 0; k < 16; k++) assert.ok(Math.abs(product[k] - (k % 5 ? 0 : 1)) < 1e-6, "Transform is the inverse bind world of bone " + at);
  });
  assert.deepEqual(find(clusters[0], "Indexes").props[0], [0, 1, 2]);
  const weights = find(clusters[0], "Weights").props[0];
  [0.5, 1, 0.75].forEach((expected, at) => assert.ok(Math.abs(weights[at] - expected) < 1e-6));
  assert.deepEqual(find(clusters[1], "Indexes").props[0], [0, 2]);
  assert.ok(Math.abs(find(clusters[1], "Weights").props[0][1] - 0.25) < 1e-6);
});

// Three joints with 90-degree rotations about X, Y and Z and one
// single-influence vertex per joint, for analytic bind-matrix checks.
function rotatedModel() {
  const s = Math.SQRT1_2;
  return {
    submeshes: [{index: 0, material: 0,
      positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
      indices: Uint32Array.of(0, 1, 2),
      skin: {
        weights: Float32Array.of(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0),
        joints: Uint8Array.of(0, 0, 0, 0, 3, 0, 0, 0, 6, 0, 0, 0)
      }}],
    skeleton: {joints: [
      {translation: [0, 0, 0], rotation: [s, 0, 0, s], scale: [1, 1, 1], parent: -1},
      {translation: [0, 1, 0], rotation: [0, s, 0, s], scale: [1, 1, 1], parent: 0},
      {translation: [1, 0, 0], rotation: [0, 0, s, s], scale: [1, 1, 1], parent: 1}
    ], mapping: Uint16Array.of(0, 1, 2)},
    palettes: [[{joint: 0}, {joint: 1}, {joint: 2}]],
    materialCount: 1
  };
}

test("bone bind worlds use the stored G1MS rotation directly", () => {
  const {nodes} = readFBX(Buffer.from(exportFBX(rotatedModel())));
  const clusters = deformerNodes(find(nodes, "Objects"), "Cluster");
  assert.equal(clusters.length, 3);
  // Hand-computed column-major worlds for R = parent R * local R and
  // t = parent t + parent R * local t: Rx(90), then Ry(90), then Rz(90).
  const expected = [
    [1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1],
    [0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 1, 1],
    [0, 0, 1, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 1, 1, 1]
  ];
  expected.forEach((world, at) => {
    const link = find(clusters[at], "TransformLink").props[0];
    for (let k = 0; k < 16; k++) assert.ok(Math.abs(link[k] - world[k]) < 1e-6, "TransformLink " + at + "[" + k + "]");
    const product = multiply(find(clusters[at], "Transform").props[0], link);
    for (let k = 0; k < 16; k++) assert.ok(Math.abs(product[k] - (k % 5 ? 0 : 1)) < 1e-6, "Transform is the inverse bind world " + at);
  });
  const bones = findAll(find(nodes, "Objects"), "Model").filter(node => node.props[2] === "LimbNode");
  const euler = [[90, 0, 0], [0, 90, 0], [0, 0, 90]];
  bones.forEach((bone, at) => property(bone, "Lcl Rotation").forEach((value, k) =>
    assert.ok(Math.abs(value - euler[at][k]) < 1e-6, "Lcl Rotation " + at + "[" + k + "]")));
});

// Consistency check, not a regression test: the pre-fix exporter passes it
// too, because its Lcl, TransformLink and PoseNode records are all conjugated
// together. It pins the invariants between the records of one export.
test("the bind pose is consistent across bone Lcl TRS, cluster links and PoseNode matrices", () => {
  const {nodes} = readFBX(Buffer.from(exportFBX(rotatedModel())));
  const objects = find(nodes, "Objects");
  const bones = findAll(objects, "Model").filter(node => node.props[2] === "LimbNode");
  const clusters = deformerNodes(objects, "Cluster");
  const poseNodes = findAll(find(objects, "Pose"), "PoseNode");
  assert.equal(poseNodes.length, 4, "one mesh node plus one node per bone");
  const compose = (translation, rotation, scale) => {
    const m = new Array(16).fill(0);
    for (let c = 0; c < 3; c++) for (let row = 0; row < 3; row++) m[c * 4 + row] = rotation[c * 4 + row] * scale[c];
    m[15] = 1; m[12] = translation[0]; m[13] = translation[1]; m[14] = translation[2];
    return m;
  };
  const parents = [-1, 0, 1], worlds = [];
  bones.forEach((bone, at) => {
    const local = compose(property(bone, "Lcl Translation"), eulerMatrix(property(bone, "Lcl Rotation")), property(bone, "Lcl Scaling"));
    worlds[at] = parents[at] < 0 ? local : multiply(worlds[parents[at]], local);
    const link = find(clusters[at], "TransformLink").props[0];
    for (let k = 0; k < 16; k++) assert.ok(Math.abs(worlds[at][k] - link[k]) < 1e-6, "Lcl TRS composes to TransformLink " + at + "[" + k + "]");
    const matrix = find(poseNodes[at + 1], "Matrix").props[0];
    for (let k = 0; k < 16; k++) assert.ok(Math.abs(matrix[k] - link[k]) < 1e-6, "PoseNode matches TransformLink " + at + "[" + k + "]");
  });
});

test("vertices with no influences keep the bind pose on joint 0", () => {
  const zero = model();
  zero.submeshes[1].skin = {
    weights: Float32Array.of(0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0),
    joints: Uint8Array.of(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)
  };
  const clusters = deformerNodes(find(readFBX(Buffer.from(exportFBX(zero))).nodes, "Objects"), "Cluster");
  assert.equal(clusters.length, 1, "Only the used joint gets a cluster");
  assert.deepEqual(find(clusters[0], "Indexes").props[0], [0, 1, 2]);
  assert.deepEqual(find(clusters[0], "Weights").props[0], [1, 1, 1]);
});

test("Definitions counts match the object records", () => {
  const textures = [{material: 0, texture: {width: 2, height: 2, rgba: RGBA}}];
  const {nodes} = readFBX(Buffer.from(exportFBX(model(), {textures})));
  const objects = find(nodes, "Objects");
  const definitions = find(nodes, "Definitions");
  assert.equal(find(definitions, "Count").props[0], objects.children.length);
  const expected = new Map();
  for (const object of objects.children) expected.set(object.name, (expected.get(object.name) ?? 0) + 1);
  const actual = new Map(findAll(definitions, "ObjectType").map(type => [type.props[0], find(type, "Count").props[0]]));
  assert.deepEqual([...actual].sort(), [...expected].sort());
  assert.deepEqual([...expected.keys()].sort(),
    ["Deformer", "Geometry", "Material", "Model", "NodeAttribute", "Pose", "Texture", "Video"]);
});

test("materials, embedded textures and connections follow the diffuse chain", () => {
  const textures = [{material: 0, texture: {width: 2, height: 2, rgba: RGBA}}];
  const {nodes} = readFBX(Buffer.from(exportFBX(model(), {textures})));
  const objects = find(nodes, "Objects");
  const material = findAll(objects, "Material")[0];
  const texture = findAll(objects, "Texture")[0];
  const video = findAll(objects, "Video")[0];
  const png = find(video, "Content").props[0];
  assert.deepEqual([...png.subarray(0, 8)], PNG_MAGIC);
  assert.equal(png.readUInt32BE(16), 2);
  assert.equal(png.readUInt32BE(20), 2);
  assert.equal(find(texture, "Media").props[0], video.props[1]);
  const connections = findAll(find(nodes, "Connections"), "C").map(connection => connection.props);
  const linked = (kind, child, parent) => connections.some(props =>
    props[0] === kind && props[1] === child && props[2] === parent);
  const op = connections.find(props => props[0] === "OP");
  assert.equal(op[3], "DiffuseColor");
  assert.equal(op[1], texture.props[0]);
  assert.equal(op[2], material.props[0]);
  assert.ok(linked("OO", video.props[0], texture.props[0]), "Video feeds the texture");
  const models = findAll(objects, "Model");
  const meshModels = models.filter(node => node.props[2] === "Mesh");
  for (const mesh of meshModels) assert.ok(linked("OO", mesh.props[0], 0n), "Mesh model is parented to the root");
  const geometry = findAll(objects, "Geometry")[0];
  assert.ok(linked("OO", geometry.props[0], meshModels[0].props[0]), "Geometry belongs to its model");
  assert.ok(linked("OO", material.props[0], meshModels[0].props[0]), "Material belongs to its model");
  const skin = deformerNodes(objects, "Skin")[0];
  assert.ok(linked("OO", skin.props[0], findAll(objects, "Geometry")[1].props[0]), "Skin belongs to the skinned geometry");
  const clusters = deformerNodes(objects, "Cluster");
  const bones = models.filter(node => node.props[2] === "LimbNode");
  for (const cluster of clusters) assert.ok(linked("OO", cluster.props[0], skin.props[0]), "Cluster belongs to the skin");
  for (const cluster of clusters) assert.ok(connections.some(props => props[0] === "OO" && props[2] === cluster.props[0] &&
    bones.some(bone => bone.props[0] === props[1])), "Every cluster has a bone");
});

test("a pose Map is baked into bone local transforms without touching clusters", () => {
  const bind = readFBX(Buffer.from(exportFBX(model())));
  const posed = readFBX(Buffer.from(exportFBX(model(), {pose: new Map([
    [1, {rotation: [0, 0, half, half], translation: [5, 6, 7]}],
    [0, [0, 0, 0, 2]]
  ])})));
  const bones = findAll(find(posed.nodes, "Objects"), "Model").filter(node => node.props[2] === "LimbNode");
  assert.deepEqual(property(bones[1], "Lcl Translation"), [5, 6, 7]);
  assert.deepEqual(property(bones[0], "Lcl Rotation"), [0, 0, 0]);
  assert.deepEqual(property(bones[0], "Lcl Translation"), [1, 2, 3]);
  assert.deepEqual(property(bones[0], "Lcl Scaling"), [2, 2, 2]);
  assert.ok(Math.abs(property(bones[1], "Lcl Rotation")[2] - 90) < 1e-6, "Z rotation is a quarter turn");
  const clusters = deformerNodes(find(posed.nodes, "Objects"), "Cluster");
  const bindClusters = deformerNodes(find(bind.nodes, "Objects"), "Cluster");
  assert.deepEqual(find(clusters[0], "TransformLink").props[0], find(bindClusters[0], "TransformLink").props[0]);
  assert.deepEqual(property(bones[0], "RotationOrder"), [0], "Euler order is explicit");
  const pose = find(find(posed.nodes, "Objects"), "Pose");
  assert.equal(find(pose, "NbPoseNodes").props[0], 4);
  const poseId = pose.props[0];
  const connections = findAll(find(posed.nodes, "Connections"), "C").map(connection => connection.props);
  assert.ok(!connections.some(props => props[1] === poseId || props[2] === poseId), "The Pose is not connected (Blender writes none)");
});

test("gimbal-locked rotations reconstruct from Euler angles", () => {
  const cases = [
    ["Y +90", [0, half, 0, half]],
    ["Y -90", [0, -half, 0, half]],
    ["near gimbal Y +89.9", [0, Math.sin(Math.PI * 89.9 / 360), 0, Math.cos(Math.PI * 89.9 / 360)]],
    ["X 180", [1, 0, 0, 0]]
  ];
  for (const [label, q] of cases) {
    const source = {submeshes: [{positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), indices: Uint32Array.of(0, 1, 2)}],
      skeleton: {joints: [{translation: [0, 0, 0], rotation: q, scale: [1, 1, 1], parent: -1}]}};
    const bone = findAll(find(readFBX(Buffer.from(exportFBX(source))).nodes, "Objects"), "Model")[0];
    const euler = property(bone, "Lcl Rotation");
    const got = eulerMatrix(euler), want = worldMatrix([0, 0, 0], q, [1, 1, 1]);
    const error = Math.max(...got.map((value, at) => Math.abs(value - want[at])));
    assert.ok(error < 1e-6, label + " Euler " + JSON.stringify(euler) + " reconstructs the rotation (error " + error + ")");
  }
});

test("120-degree gimbal rotations reconstruct exactly", () => {
  // 120 degrees about -(1,1,1)/sqrt 3: m2 is +-1, the ordinary Euler branch is
  // 0/0, and the fallback must reproduce the twist. The second quaternion is
  // the stored float32 form from a real G1MS skeleton: it is not unit length,
  // so this also covers the normalization done before the decomposition.
  const cases = [
    ["120 deg gimbal", [-0.5, -0.5, -0.5, 0.5], 1e-9],
    ["120 deg gimbal, stored float32", [-0.5, -0.4999999701976776, -0.5, 0.5], 1e-6]
  ];
  for (const [label, q, tolerance] of cases) {
    const source = {submeshes: [{positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), indices: Uint32Array.of(0, 1, 2)}],
      skeleton: {joints: [{translation: [0, 0, 0], rotation: q, scale: [1, 1, 1], parent: -1}]}};
    const bone = findAll(find(readFBX(Buffer.from(exportFBX(source))).nodes, "Objects"), "Model")[0];
    const euler = property(bone, "Lcl Rotation");
    const got = eulerMatrix(euler), want = worldMatrix([0, 0, 0], q, [1, 1, 1]);
    const error = Math.max(...got.map((value, at) => Math.abs(value - want[at])));
    assert.ok(error < tolerance, label + " Euler " + JSON.stringify(euler) + " reconstructs the rotation (error " + error + ")");
  }
});

test("non-unit bind quaternions are normalized before use", () => {
  // A stored quaternion with a non-zero vector part and length 2 is not a
  // rotation until it is normalized: without normalization every matrix
  // element is wrong, not merely rescaled.
  const source = {submeshes: [{positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), indices: Uint32Array.of(0, 1, 2),
      skin: {weights: Float32Array.of(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0), joints: new Uint8Array(12)}}],
    skeleton: {joints: [{translation: [1, 2, 3], rotation: [0.3, 0.4, 0, 0.5], scale: [1, 1, 1], parent: -1}]},
    palettes: [[{joint: 0}]]};
  const {nodes} = readFBX(Buffer.from(exportFBX(source)));
  const objects = find(nodes, "Objects");
  const bone = findAll(objects, "Model").find(node => node.props[2] === "LimbNode");
  const n = Math.hypot(0.3, 0.4, 0.5), q = [0.3 / n, 0.4 / n, 0, 0.5 / n];
  const expected = rotationMatrix(q), actual = eulerMatrix(property(bone, "Lcl Rotation"));
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++)
    assert.ok(Math.abs(actual[j * 4 + i] - expected[i * 3 + j]) < 1e-9, "Lcl Rotation is the normalized rotation at " + i + "," + j);
  const link = find(deformerNodes(objects, "Cluster")[0], "TransformLink").props[0];
  const world = worldMatrix([1, 2, 3], q, [1, 1, 1]);
  for (let k = 0; k < 16; k++) assert.ok(Math.abs(link[k] - world[k]) < 1e-12, "TransformLink is the normalized bind world " + k);
});

test("duplicate bone names are made unique", () => {
  const named = model();
  named.skeleton.joints[0].name = "Bone";
  named.skeleton.joints[1].name = "Bone";
  const {nodes} = readFBX(Buffer.from(exportFBX(named)));
  const names = findAll(find(nodes, "Objects"), "Model").filter(node => node.props[2] === "LimbNode").map(node => node.props[1]);
  assert.deepEqual(names, ["Bone\u0000\u0001Model", "Bone_2\u0000\u0001Model"]);
});

test("a model without materials or skeleton still exports", () => {
  const bytes = exportFBX({submeshes: [{positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), indices: Uint32Array.of(0, 1, 2)}]});
  const {nodes} = readFBX(Buffer.from(bytes));
  const objects = find(nodes, "Objects");
  assert.equal(findAll(objects, "Geometry").length, 1);
  assert.equal(findAll(objects, "Model").length, 1);
  assert.equal(findAll(objects, "Material").length, 1);
  assert.equal(findAll(objects, "Deformer").length, 0);
  assert.equal(findAll(objects, "Pose").length, 0);
  assert.equal(find(find(nodes, "Definitions"), "Count").props[0], 3);
});

test("truncated files fail instead of parsing partially", () => {
  const bytes = Buffer.from(exportFBX(model()));
  for (const cut of [10, 100, Math.floor(bytes.length / 2), bytes.length - 1]) {
    assert.throws(() => readFBX(bytes.subarray(0, cut)), undefined, "Truncation at " + cut + " must fail");
  }
});

test("invalid exports fail with clear errors", () => {
  assert.throws(() => exportFBX(null), /G1M model/);
  assert.throws(() => exportFBX({submeshes: []}), /No geometry/);
  const nan = model();
  nan.submeshes[0].positions[0] = NaN;
  assert.throws(() => exportFBX(nan), /non-finite/);
  const badMaterial = model();
  badMaterial.materialCount = 1;
  assert.throws(() => exportFBX(badMaterial), /material 1 beyond the model's 1 materials/);
  const badIndex = model();
  badIndex.submeshes[0].indices = Uint32Array.of(0, 1, 9);
  assert.throws(() => exportFBX(badIndex), /index outside/);
  const orphan = model();
  orphan.skeleton = null;
  assert.throws(() => exportFBX(orphan), /no skeleton/);
  assert.throws(() => exportFBX(model(), {textures: [{material: 0, texture: {width: 2, height: 2, rgba: new Uint8Array(3)}}]}), /RGBA bytes/);
  assert.throws(() => exportFBX(model(), {pose: new Map([[9, [0, 0, 0, 1]]])}), /outside the skeleton/);
  assert.throws(() => exportFBX(model(), {textures: [{material: 1, texture: {width: 1, height: 1, rgba: Uint8Array.of(0, 0, 0, 255)}}]}), /no UVs/);
});

test("near-gimbal bind rotations preserve mixed-axis twists", () => {
  for (const y of [89.999, -89.999, 89.99999, -89.99999]) {
    const [xHalf, yHalf, zHalf] = [35, y, 20].map(v => v * Math.PI / 360);
    const [sx, sy, sz] = [xHalf, yHalf, zHalf].map(Math.sin);
    const [cx, cy, cz] = [xHalf, yHalf, zHalf].map(Math.cos);
    const q = [sx*cy*cz-cx*sy*sz, cx*sy*cz+sx*cy*sz,
      cx*cy*sz-sx*sy*cz, cx*cy*cz+sx*sy*sz];
    const source = {submeshes: [{positions: new Float32Array([0,0,0,1,0,0,0,1,0]), indices: Uint32Array.of(0,1,2)}],
      skeleton: {joints: [{translation:[0,0,0], rotation:q, scale:[1,1,1], parent:-1}]}};
    const bone = findAll(find(readFBX(Buffer.from(exportFBX(source))).nodes, "Objects"), "Model")[0];
    const actual = eulerMatrix(property(bone, "Lcl Rotation"));
    const expected = worldMatrix([0,0,0], q, [1,1,1]);
    const error = Math.max(...actual.map((v, i) => Math.abs(v - expected[i])));
    assert.ok(error < 1e-8, `Y=${y} degrees: matrix error ${error}`);
  }
});

test("Euler export reconstructs arbitrary quaternion rotations", () => {
  let seed = 123456789;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000 * 2 - 1;
  };
  for (let i = 0; i < 100; i++) {
    const q = Array.from({length: 4}, random);
    const source = {submeshes: [{positions: new Float32Array([0,0,0,1,0,0,0,1,0]), indices: Uint32Array.of(0,1,2)}],
      skeleton: {joints: [{translation:[0,0,0], rotation:q, scale:[1,1,1], parent:-1}]}};
    const bone = findAll(find(readFBX(Buffer.from(exportFBX(source))).nodes, "Objects"), "Model")[0];
    const actual = eulerMatrix(property(bone, "Lcl Rotation"));
    const expected = worldMatrix([0,0,0], q, [1,1,1]);
    assert.ok(Math.max(...actual.map((v, k) => Math.abs(v - expected[k]))) < 1e-9, "rotation " + i);
  }
});
