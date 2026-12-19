// SPDX-License-Identifier: GPL-3.0-only
// Synthetic glTF export tests. No game data is involved.
import test from "node:test";
import assert from "node:assert/strict";
import {inflateSync} from "node:zlib";
import {exportGLTF} from "../src/export-gltf.js";
import {encodePNG} from "../src/png.js";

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

function bufferBytes(gltf) {
  return Buffer.from(gltf.buffers[0].uri.split(",")[1], "base64");
}
function readFloats(gltf, accessor, index, components) {
  const bytes = bufferBytes(gltf), view = gltf.bufferViews[accessor.bufferView];
  const at = view.byteOffset + accessor.byteOffset + index * components * 4;
  return Array.from({length: components}, (_, k) => bytes.readFloatLE(at + k * 4));
}

// Independent column-major TRS and multiply for the inverse bind check.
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

test("glTF export writes geometry, accessors and an aligned embedded buffer", () => {
  const gltf = exportGLTF(model());
  assert.equal(gltf.asset.version, "2.0");
  assert.equal(gltf.meshes.length, 2);
  assert.equal(gltf.meshes[0].primitives.length, 1);
  assert.equal(gltf.meshes[1].primitives.length, 1);
  const first = gltf.meshes[0].primitives[0], second = gltf.meshes[1].primitives[0];
  const position = gltf.accessors[first.attributes.POSITION];
  assert.equal(position.type, "VEC3");
  assert.equal(position.componentType, 5126);
  assert.equal(position.count, 4);
  assert.deepEqual(position.min, [0, 0, 0]);
  assert.deepEqual(position.max, [1, 1, 0]);
  assert.equal(gltf.accessors[second.attributes.POSITION].count, 3);
  assert.equal(gltf.accessors[first.indices].count, 6);
  assert.equal(gltf.accessors[first.indices].componentType, 5123);
  assert.deepEqual(gltf.accessors[first.indices].max, [3]);
  for (const view of gltf.bufferViews) assert.equal(view.byteOffset % 4, 0);
  for (const accessor of gltf.accessors) {
    const bytes = accessor.componentType === 5121 ? 1 : accessor.componentType === 5123 ? 2 : 4;
    assert.equal(accessor.byteOffset % bytes, 0);
    assert.equal(gltf.bufferViews[accessor.bufferView].byteOffset % bytes, 0);
  }
  assert.match(gltf.buffers[0].uri, /^data:application\/octet-stream;base64,/);
  assert.equal(bufferBytes(gltf).length, gltf.buffers[0].byteLength);
  // Procedural meshes without a material share material 0.
  const procedural = exportGLTF({submeshes: [{positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), indices: Uint32Array.of(0, 1, 2)}]});
  assert.equal(procedural.meshes[0].primitives[0].material, 0);
  assert.equal(procedural.materials[0].name, "Material 0 - Unknown (unknown)");
});

test("skin joints and inverse bind matrices follow the bind pose", () => {
  const gltf = exportGLTF(model());
  assert.equal(gltf.skins.length, 1);
  assert.deepEqual(gltf.skins[0].joints, [0, 1]);
  assert.equal(gltf.nodes.at(-1).skin, 0);
  assert.deepEqual(gltf.nodes[0].children, [1]);
  const accessor = gltf.accessors[gltf.skins[0].inverseBindMatrices];
  assert.equal(accessor.type, "MAT4");
  assert.equal(accessor.count, 2);
  const ibm = readFloats(gltf, accessor, 0, 16);
  const world = worldMatrix([1, 2, 3], [0, 0, -half, half], [2, 2, 2]);
  const product = multiply(ibm, world);
  for (let k = 0; k < 16; k++) assert.ok(Math.abs(product[k] - (k % 5 ? 0 : 1)) < 1e-5, "IBM times bind world is identity");
  assert.ok(Math.abs(ibm[12] - 1) < 1e-5 && Math.abs(ibm[13] + 0.5) < 1e-5 && Math.abs(ibm[14] + 1.5) < 1e-5);
});

test("a pose Map is baked into joint nodes without touching inverse bind matrices", () => {
  const bind = exportGLTF(model());
  const gltf = exportGLTF(model(), {pose: new Map([
    [1, {rotation: [0, 0, half, half], translation: [5, 6, 7]}],
    [0, [0, 0, 0, 2]]
  ])});
  assert.deepEqual(gltf.nodes[1].translation, [5, 6, 7]);
  assert.ok(Math.abs(gltf.nodes[1].rotation[3] - half) < 1e-6);
  assert.ok(Math.abs(gltf.nodes[0].rotation[3] - 1) < 1e-6, "legacy quaternions are normalized");
  assert.deepEqual(gltf.nodes[0].translation, [1, 2, 3]);
  assert.deepEqual(gltf.nodes[0].scale, [2, 2, 2]);
  assert.deepEqual(gltf.accessors[gltf.skins[0].inverseBindMatrices], bind.accessors[bind.skins[0].inverseBindMatrices]);
  assert.equal(gltf.animations, undefined);
});

test("materials carry stage labels and only assigned textures become baseColorTextures", () => {
  const textured = model();
  textured.submeshes[1].hasUV = true;
  textured.submeshes[1].uvs = new Float32Array(6);
  const gltf = exportGLTF(textured, {textures: [{material: 1, texture: {width: 2, height: 2, rgba: RGBA}}]});
  assert.equal(gltf.materials.length, 2);
  assert.equal(gltf.materials[0].name, "Material 0 - Normal map (verified)");
  assert.equal(gltf.materials[1].name, "Material 1 - Diffuse (unverified)");
  assert.equal(gltf.materials[0].pbrMetallicRoughness.baseColorTexture, undefined);
  assert.equal(gltf.materials[1].pbrMetallicRoughness.baseColorTexture.index, 0);
  assert.equal(gltf.materials[1].doubleSided, false);
  const uri = gltf.images[0].uri;
  assert.match(uri, /^data:image\/png;base64,/);
  const png = Buffer.from(uri.split(",")[1], "base64");
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(png.readUInt32BE(16), 2);
  assert.equal(png.readUInt32BE(20), 2);
  const idat = [];
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at);
    if (png.toString("ascii", at + 4, at + 8) === "IDAT") idat.push(png.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  assert.deepEqual([...inflateSync(Buffer.concat(idat))], [
    0, 255, 0, 0, 255, 0, 255, 0, 255,
    0, 0, 0, 255, 255, 255, 255, 255, 128
  ]);
});

test("skinned primitives export JOINTS_0, WEIGHTS_0 and normalized weights", () => {
  const gltf = exportGLTF(model());
  const first = gltf.meshes[0].primitives[0], second = gltf.meshes[1].primitives[0];
  assert.equal(first.attributes.JOINTS_0, undefined);
  assert.equal(first.attributes.WEIGHTS_0, undefined);
  const jointsAccessor = gltf.accessors[second.attributes.JOINTS_0];
  const weightsAccessor = gltf.accessors[second.attributes.WEIGHTS_0];
  assert.equal(jointsAccessor.componentType, 5121);
  assert.equal(jointsAccessor.type, "VEC4");
  assert.equal(weightsAccessor.componentType, 5126);
  assert.equal(weightsAccessor.type, "VEC4");
  const bytes = bufferBytes(gltf), jointsView = gltf.bufferViews[jointsAccessor.bufferView];
  const joints = Array.from({length: 4}, (_, k) => bytes[jointsView.byteOffset + k]);
  assert.deepEqual(joints, [0, 1, 0, 0], "palette slots map to skeleton joints");
  const weights = readFloats(gltf, weightsAccessor, 0, 4);
  assert.ok(Math.abs(weights[0] - 0.5) < 1e-6 && Math.abs(weights[1] - 0.5) < 1e-6);
  const last = readFloats(gltf, weightsAccessor, 2, 4);
  assert.ok(Math.abs(last.reduce((a, b) => a + b, 0) - 1) < 1e-6);
});

test("invalid exports fail with clear errors", () => {
  assert.throws(() => exportGLTF(null), /G1M model/);
  assert.throws(() => exportGLTF({submeshes: []}), /No geometry/);
  const nan = model();
  nan.submeshes[0].positions[0] = NaN;
  assert.throws(() => exportGLTF(nan), /non-finite/);
  const badMaterial = model();
  badMaterial.materialCount = 1;
  assert.throws(() => exportGLTF(badMaterial), /material 1 beyond the model's 1 materials/);
  const badIndex = model();
  badIndex.submeshes[0].indices = Uint32Array.of(0, 1, 9);
  assert.throws(() => exportGLTF(badIndex), /index outside/);
  assert.throws(() => exportGLTF(model(), {textures: [{material: 0, texture: {width: 2, height: 2, rgba: new Uint8Array(3)}}]}), /RGBA bytes/);
  assert.throws(() => encodePNG(new Uint8Array(3), 1, 1), /RGBA/);
});
