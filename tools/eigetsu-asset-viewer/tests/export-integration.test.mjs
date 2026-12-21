// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {parseG1M} from "../src/formats.js";
import {exportDAE} from "../src/export-dae.js";
import {exportFBX} from "../src/export-fbx.js";
import {exportGLTF} from "../src/export-gltf.js";
import {g1m} from "./fixtures.mjs";

function triangle() {
  return {material: 0, positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
    indices: Uint32Array.of(0, 1, 2)};
}
function joint(parent = -1) {
  return {parent, translation: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1]};
}
function firstJoints(gltf, primitive) {
  const accessor = gltf.accessors[primitive.attributes.JOINTS_0];
  const view = gltf.bufferViews[accessor.bufferView];
  const bytes = Buffer.from(gltf.buffers[0].uri.split(",")[1], "base64");
  return Array.from({length: 4}, (_, i) => accessor.componentType === 5121
    ? bytes[view.byteOffset + i] : bytes.readUInt16LE(view.byteOffset + i * 2));
}

test("FBX exports a parsed G1M with its palette-resolved skin", () => {
  const parsed = parseG1M(g1m({skeleton: 2, palettes: [[0], [1, 0]], paletteIndex: 1,
    materialIndex: 0, materials: [[]], blend: true, jointValue: 0}));
  const bytes = Buffer.from(exportFBX(parsed));
  assert.equal(bytes.toString("latin1", 0, 23), "Kaydara FBX Binary  \u0000\u001a\u0000");
  assert.equal(bytes.readUInt32LE(23), 7400);
  const text = bytes.toString("latin1");
  assert.equal(text.split("Cluster\u0000\u0001SubDeformer").length - 1, 1, "Only the palette's used joint has a cluster");
  assert.ok(text.includes("G1M_submesh_0\u0000\u0001Geometry"));
  assert.ok(text.includes("Skin\u0000\u0001Deformer"));
  assert.ok(text.includes("BindPose\u0000\u0001Pose"));
  assert.ok(text.includes("Indexes") && text.includes("Weights"), "The resolved palette weights are written");
});

test("cloth solver submeshes are not exported as ordinary geometry", () => {
  const parsed = parseG1M(g1m({meshGroups: [{name: "solver", kind: 1, indices: [0]}]}));
  assert.equal(parsed.submeshes.length, 0);
  assert.equal(parsed.clothSubmeshes.length, 1);
  assert.throws(() => exportGLTF(parsed), /No geometry to export/);
  assert.throws(() => exportDAE(parsed), /No geometry to export/);
  assert.throws(() => exportFBX(parsed), /No geometry to export/);
});

test("both exporters use the submesh's palette index, independently of material", () => {
  const parsed = parseG1M(g1m({skeleton: 2, palettes: [[0], [1, 0]], paletteIndex: 1,
    materialIndex: 0, materials: [[]], blend: true, jointValue: 0}));
  assert.equal(parsed.submeshes[0].paletteIndex, 1);
  assert.equal(parsed.submeshes[0].material, 0);
  const gltf = exportGLTF(parsed);
  assert.deepEqual(firstJoints(gltf, gltf.meshes[0].primitives[0]), [1, 0, 0, 0]);
  const dae = exportDAE(parsed);
  assert.match(dae, /<v>1 0 /);
  const shape = dae.match(/<bind_shape_matrix>([^<]+)<\/bind_shape_matrix>/)[1].trim().split(/\s+/).map(Number);
  assert.deepEqual(shape, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
});

test("glTF separates static geometry and merges repeated joint influences", () => {
  const skin = {weights: Float32Array.of(0.25, 0.75, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0),
    joints: Uint8Array.of(0, 0, 255, 255, 0, 255, 255, 255, 0, 255, 255, 255)};
  const gltf = exportGLTF({submeshes: [triangle(), {...triangle(), paletteIndex: 0, skin}],
    skeleton: {joints: [joint()]}, palettes: [[{joint: 0}]]});
  assert.equal(gltf.meshes.length, 2);
  const staticNode = gltf.nodes.find(node => node.mesh === 0);
  const skinNode = gltf.nodes.find(node => node.mesh === 1);
  assert.equal(staticNode.skin, undefined);
  assert.equal(skinNode.skin, 0);
  const primitive = gltf.meshes[1].primitives[0];
  assert.deepEqual(firstJoints(gltf, primitive), [0, 0, 0, 0]);
  const accessor = gltf.accessors[primitive.attributes.WEIGHTS_0];
  const view = gltf.bufferViews[accessor.bufferView];
  const bytes = Buffer.from(gltf.buffers[0].uri.split(",")[1], "base64");
  assert.deepEqual([0, 1, 2, 3].map(i => bytes.readFloatLE(view.byteOffset + 4 * i)), [1, 0, 0, 0]);
});

test("glTF gives multiple joint roots a common identity parent", () => {
  const skin = {weights: Float32Array.of(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0),
    joints: new Uint8Array(12)};
  const gltf = exportGLTF({submeshes: [{...triangle(), paletteIndex: 0, skin}],
    skeleton: {joints: [joint(), joint()]}, palettes: [[{joint: 1}]]});
  const root = gltf.skins[0].skeleton;
  assert.deepEqual(gltf.nodes[root].children, [0, 1]);
  assert.equal(gltf.nodes[root].translation, undefined, "The synthetic parent has identity transform");
  assert.ok(gltf.scenes[0].nodes.includes(root));
  assert.ok(!gltf.scenes[0].nodes.includes(0) && !gltf.scenes[0].nodes.includes(1));
});

test("glTF promotes the reserved unsigned-short index to unsigned int", () => {
  const model = {submeshes: [{positions: new Float32Array(65536 * 3), indices: Uint32Array.of(0, 1, 65535)}]};
  const gltf = exportGLTF(model);
  const primitive = gltf.meshes[0].primitives[0], accessor = gltf.accessors[primitive.indices];
  assert.equal(accessor.componentType, 5125);
  assert.deepEqual(accessor.max, [65535]);
});

test("stages with multiple entries label their actual material in both exports", () => {
  const model = {submeshes: [{...triangle(), material: 2}], materialCount: 3,
    textureStages: [{material: 0, type: 3}, {material: 2, type: 3}, {material: 2, type: 1}]};
  assert.match(exportGLTF(model).materials[0].name, /Material 2 - Diffuse/);
  assert.match(exportDAE(model), /Material_2_-_Diffuse/);
});

test("texture assignment without UVs fails clearly in both exporters", () => {
  const model = {submeshes: [triangle()]};
  const options = {textures: [{material: 0, texture: {width: 1, height: 1, rgba: Uint8Array.of(0, 0, 0, 255)}}]};
  for (const exporter of [exportGLTF, exportDAE]) assert.throws(() => exporter(model, options), /no UVs/);
});

test("deep and cyclic hierarchies are handled without recursion", () => {
  const joints = Array.from({length: 4096}, (_, at) => joint(at === 4095 ? -1 : at + 1));
  const model = {submeshes: [triangle()], skeleton: {joints}};
  assert.equal(exportGLTF(model).nodes.length, 4097);
  const dae = exportDAE(model);
  assert.match(dae, /<node id="joint-4095"/);
  assert.ok(dae.length < 2_000_000, "Indentation must remain bounded");
  joints[4095].parent = 0;
  for (const exporter of [exportGLTF, exportDAE]) assert.throws(() => exporter(model), /cycle/);
});
