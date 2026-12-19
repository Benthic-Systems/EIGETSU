// SPDX-License-Identifier: GPL-3.0-only
// Synthetic COLLADA export tests. No game data is involved, and the document
// is inspected as text so no XML parser is needed.
import test from "node:test";
import assert from "node:assert/strict";
import {exportDAE} from "../src/export-dae.js";

const half = Math.SQRT1_2;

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

function occurrences(text, pattern) {
  return (text.match(pattern) || []).length;
}
function assertBalanced(xml, tag) {
  const open = occurrences(xml, new RegExp("<" + tag + "[\\s>]", "g"));
  const close = occurrences(xml, new RegExp("</" + tag + ">", "g"));
  assert.ok(open > 0, "Expected at least one <" + tag + ">");
  assert.equal(open, close, "Unbalanced <" + tag + ">");
  return open;
}

// Read one <source> array by id, checking its declared count.
function source(xml, id) {
  const block = xml.match(new RegExp('<source id="' + id + '"[^>]*>([\\s\\S]*?)</source>'));
  assert.ok(block, "Missing source " + id);
  const array = block[1].match(/<(float_array|Name_array) id="[^"]+" count="(\d+)">([^<]*)<\/\1>/);
  assert.ok(array, "Missing array in source " + id);
  const values = array[3].trim().split(/\s+/).filter(Boolean);
  assert.equal(values.length, Number(array[2]), "Array length matches count for " + id);
  return {type: array[1], count: Number(array[2]), values};
}

function triangles(xml, geometry) {
  const block = xml.match(new RegExp('<geometry id="geometry-' + geometry + '"[\\s\\S]*?</geometry>'));
  assert.ok(block, "Missing geometry " + geometry);
  const match = block[0].match(/<triangles material="([^"]+)" count="(\d+)">([\s\S]*?)<\/triangles>/);
  assert.ok(match, "Missing triangles in geometry " + geometry);
  const inputs = occurrences(match[3], /<input /g);
  const p = match[3].match(/<p>([^<]*)<\/p>/)[1].trim().split(/\s+/);
  assert.equal(p.length, Number(match[2]) * 3 * inputs, "Triangle index stream length");
  return {material: match[1], count: Number(match[2]), inputs, p};
}

// Independent column-vector TRS and multiply for the bind pose check.
function worldMatrix(t, q, s) {
  const n = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  const [x, y, z, w] = q.map(value => value / n);
  const r = [
    [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
    [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
    [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]
  ];
  return [
    [r[0][0] * s[0], r[0][1] * s[1], r[0][2] * s[2], t[0]],
    [r[1][0] * s[0], r[1][1] * s[1], r[1][2] * s[2], t[1]],
    [r[2][0] * s[0], r[2][1] * s[1], r[2][2] * s[2], t[2]],
    [0, 0, 0, 1]
  ];
}
function multiply(a, b) {
  return Array.from({length: 4}, (_, r) => Array.from({length: 4}, (_, c) =>
    a[r].reduce((sum, value, k) => sum + value * b[k][c], 0)));
}
// COLLADA float4x4 is row-major, so the serialized values read as values[r*4+c].
function rowMajor(values) {
  return Array.from({length: 4}, (_, r) => Array.from({length: 4}, (_, c) => Number(values[r * 4 + c])));
}

test("DAE export writes COLLADA 1.4.1 geometry, controllers and an embedded texture", () => {
  const xml = exportDAE(model(), {textures: [{material: 0, texture: {width: 2, height: 2, rgba: RGBA}}]});
  assert.match(xml, /^<\?xml version="1\.0" encoding="utf-8"\?>\n<COLLADA /);
  assert.match(xml, /version="1\.4\.1"/);
  assert.match(xml, /<unit meter="1" name="meter"\/>/);
  assert.match(xml, /<up_axis>Y_UP<\/up_axis>/);
  for (const tag of ["COLLADA", "asset", "library_images", "library_effects", "library_materials",
    "library_geometries", "library_controllers", "library_visual_scenes", "geometry", "controller",
    "skin", "triangles", "source", "float_array", "Name_array", "vertex_weights", "visual_scene"]) {
    assertBalanced(xml, tag);
  }
  assert.equal(assertBalanced(xml, "geometry"), 2);
  assert.equal(assertBalanced(xml, "controller"), 1);

  // Sources carry exactly their declared element counts.
  const positions = source(xml, "geometry-0-positions");
  assert.equal(positions.count, 12);
  assert.equal(source(xml, "geometry-0-normals").count, 12);
  assert.equal(source(xml, "geometry-0-uvs").count, 8);
  assert.equal(source(xml, "geometry-1-positions").count, 9);
  assert.equal(occurrences(xml, /geometry-1-uvs/g), 0, "The untextured submesh has no UV source");
  assert.match(xml, /<accessor source="#geometry-0-positions-array" count="4" stride="3">/);

  // Triangles reuse the vertex index for every input.
  const first = triangles(xml, 0), second = triangles(xml, 1);
  assert.equal(first.count, 2);
  assert.equal(first.inputs, 3);
  assert.deepEqual(first.p.slice(0, 9), ["0", "0", "0", "1", "1", "1", "2", "2", "2"]);
  assert.equal(second.count, 1);
  assert.equal(second.inputs, 2);

  // Skin joints, inverse bind poses and per-vertex weights.
  const joints = source(xml, "controller-1-joints");
  assert.equal(joints.type, "Name_array");
  assert.deepEqual(joints.values, ["joint-0", "joint-1"]);
  const bindposes = source(xml, "controller-1-bindposes");
  assert.equal(bindposes.count, 32);
  const weights = source(xml, "controller-1-weights");
  assert.equal(weights.count, 12);
  const vertexWeights = xml.match(/<vertex_weights count="(\d+)">[\s\S]*?<vcount>([^<]*)<\/vcount>[\s\S]*?<v>([^<]*)<\/v>/);
  assert.equal(Number(vertexWeights[1]), 3);
  assert.deepEqual(vertexWeights[2].trim().split(/\s+/), ["4", "4", "4"]);
  assert.equal(vertexWeights[3].trim().split(/\s+/).length, 24);

  // One bind pose matrix, checked against the independently built bind world.
  const inverseBind = rowMajor(bindposes.values.slice(0, 16));
  const product = multiply(inverseBind, worldMatrix([1, 2, 3], [0, 0, -half, half], [2, 2, 2]));
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      assert.ok(Math.abs(product[r][c] - (r === c ? 1 : 0)) < 1e-5, "IBM times bind world is identity");
    }
  }
  assert.ok(Math.abs(inverseBind[0][3] - 1) < 1e-5 && Math.abs(inverseBind[1][3] + 0.5) < 1e-5 &&
    Math.abs(inverseBind[2][3] + 1.5) < 1e-5);

  // Materials keep the stage label and confidence.
  assert.match(xml, /<material id="material-0" name="Material_0_-_Normal_map_verified">/);
  assert.match(xml, /<material id="material-1" name="Material_1_-_Diffuse_unverified">/);

  // The assigned texture is embedded PNG data.
  const uri = xml.match(/<init_from>data:image\/png;base64,([^<]+)<\/init_from>/);
  assert.ok(uri, "Expected an embedded PNG");
  const png = Buffer.from(uri[1], "base64");
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(png.readUInt32BE(16), 2);
  assert.equal(png.readUInt32BE(20), 2);

  // The skinned node instantiates its controller with a skeleton reference.
  assert.match(xml, /<instance_controller url="#controller-1">/);
  assert.match(xml, /<skeleton>#joint-0<\/skeleton>/);
  assert.match(xml, /<instance_geometry url="#geometry-0">/);
});

test("a pose Map is baked into joint nodes without touching bind poses", () => {
  const bind = exportDAE(model());
  const xml = exportDAE(model(), {pose: new Map([
    [1, {rotation: [0, 0, half, half], translation: [5, 6, 7]}],
    [0, [0, 0, 0, 2]]
  ])});
  assert.match(xml, /<translate>5\.000000 6\.000000 7\.000000<\/translate>/);
  assert.match(xml, /<rotate>0\.000000 0\.000000 1\.000000 90\.000000<\/rotate>/);
  assert.match(xml, /<rotate>0\.000000 0\.000000 1\.000000 0\.000000<\/rotate>/, "Legacy quaternions normalize");
  assert.match(xml, /<translate>1\.000000 2\.000000 3\.000000<\/translate>/, "Untouched joints keep the bind pose");
  assert.match(xml, /<scale>2\.000000 2\.000000 2\.000000<\/scale>/);
  assert.deepEqual(source(xml, "controller-1-bindposes").values, source(bind, "controller-1-bindposes").values);
  assert.equal(occurrences(xml, /<library_animations>/g), 0);
});

test("names are valid COLLADA NCNames", () => {
  const hostile = model();
  hostile.skeleton.joints[0].name = `<&"`;
  hostile.skeleton.joints[1].name = "左 手";
  const xml = exportDAE(hostile);
  assert.ok(!xml.includes('<&"'));
  assert.match(xml, /<node id="joint-0" sid="joint-0" name="Joint_0" type="JOINT">/);
  assert.match(xml, /<node id="joint-1" sid="joint-1" name="左_手" type="JOINT">/);
});

test("a model without materials or skeleton still exports", () => {
  const xml = exportDAE({submeshes: [{positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), indices: Uint32Array.of(0, 1, 2)}]});
  assert.match(xml, /<material id="material-0" name="Material_0_-_Unknown_unknown">/);
  assert.equal(occurrences(xml, /<library_controllers>/g), 0);
  assert.equal(occurrences(xml, /<node id="joint-/g), 0);
  assertBalanced(xml, "triangles");
});

test("invalid exports fail with clear errors", () => {
  assert.throws(() => exportDAE(null), /G1M model/);
  assert.throws(() => exportDAE({submeshes: []}), /No geometry/);
  const nan = model();
  nan.submeshes[0].positions[0] = NaN;
  assert.throws(() => exportDAE(nan), /non-finite/);
  const badIndex = model();
  badIndex.submeshes[0].indices = Uint32Array.of(0, 1, 9);
  assert.throws(() => exportDAE(badIndex), /index outside/);
  const orphan = model();
  orphan.skeleton = null;
  assert.throws(() => exportDAE(orphan), /no skeleton/);
  assert.throws(() => exportDAE(model(), {textures: [{material: 0, texture: {width: 2, height: 2, rgba: new Uint8Array(3)}}]}), /RGBA bytes/);
  assert.throws(() => exportDAE(model(), {pose: new Map([[9, [0, 0, 0, 1]]])}), /outside the skeleton/);
  const hostile = model();
  hostile.skeleton.joints[0].name = 7;
  assert.throws(() => exportDAE(hostile), /name must be a string/);
});
