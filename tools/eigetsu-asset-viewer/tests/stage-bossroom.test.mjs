// SPDX-License-Identifier: GPL-3.0-only
// Unit tests for the first real-geometry stage view (s011 boss-room cluster).
//
// The spec and assembly tests always run. The extraction test reads the real
// payloads in place when the extraction is present and skips honestly when it
// is not (the payloads are never committed).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {parseG1M, parseG1T, parseKTID, parseKidsobjdb, decodeTexture} from "../src/formats.js";
import {decodeBC7} from "../src/renderer.js";
import {createObjectIndex} from "../src/autolink.js";
import {modelGeometryBounds} from "../src/stage-placement.js";
import {BOSS_ROOM_CLUSTER, BOSS_ROOM_DOCUMENTED, BOSS_ROOM_CASTLE_NOTE, BOSS_ROOM_EVIDENCE,
  bossRoomEvidenceText, bossRoomSummary, loadBossRoom, mergeBossRoomModels, transformPoint}
  from "../src/stage-bossroom.js";

const EXTRACTION = process.env.FATESR_EXTRACTION ?? "E:\\FateSR-Private-Extraction-f2daff3\\payloads";

test("the cluster spec is the documented six-part boss room", () => {
  assert.equal(BOSS_ROOM_CLUSTER.length, 6);
  assert.equal(new Set(BOSS_ROOM_CLUSTER.map(part => part.g1mId)).size, 6);
  assert.equal(new Set(BOSS_ROOM_CLUSTER.map(part => part.modelId)).size, 6);
  assert.equal(new Set(BOSS_ROOM_CLUSTER.map(part => part.worldpqId)).size, 6);
  for (const part of BOSS_ROOM_CLUSTER) {
    assert.equal(part.instance.position.length, 3);
    assert.equal(part.instance.quaternion.length, 4);
    assert.equal(part.instance.scale.length, 3);
  }
  assert.equal(BOSS_ROOM_DOCUMENTED.models, 6);
  assert.equal(BOSS_ROOM_DOCUMENTED.instances, 6);
  assert.equal(BOSS_ROOM_DOCUMENTED.g1mBytes, 18083152);
  assert.equal(BOSS_ROOM_DOCUMENTED.g1tFiles, 90);
  assert.equal(BOSS_ROOM_DOCUMENTED.databaseFiles.length, 1);
  // Every claim keeps its evidence label, and the castle limit is stated.
  const text = bossRoomEvidenceText();
  for (const label of ["Verified", "Hypothesis", "Unknown"]) assert.match(text, new RegExp(label));
  assert.match(text, /castle exterior is NOT reconstructable/i);
  assert.equal(BOSS_ROOM_EVIDENCE.castle.evidence, "Verified");
  assert.match(BOSS_ROOM_CASTLE_NOTE, /0x4fc531d3/);
});

test("the instance TRS applies scale, then rotation, then translation", () => {
  // 90 degrees about Y: (x,y,z) -> (z,y,-x); scale 2, then translate.
  const instance = {position: [10, 20, 30], quaternion: [0, Math.SQRT1_2, 0, Math.SQRT1_2], scale: [2, 2, 2]};
  const p = transformPoint(instance, [1, 0, 0]);
  assert.ok(Math.abs(p[0] - 10) < 1e-6);
  assert.ok(Math.abs(p[1] - 20) < 1e-6);
  assert.ok(Math.abs(p[2] - 28) < 1e-6);
  assert.deepEqual(transformPoint({position: [5, 6, 7], quaternion: [0, 0, 0, 1], scale: [1, 1, 1]}, [0, 0, 0]), [5, 6, 7]);
});

test("merging remaps materials and places each part at its instance", () => {
  const quad = offset => ({submeshes: [{positions: new Float32Array([offset, 0, 0, offset + 1, 0, 0, offset, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), uvs: new Float32Array([0, 0, 1, 0, 0, 1]),
    indices: new Uint32Array([0, 1, 2]), material: 0, hasUV: true}],
  materials: [{}, {}]});
  const merged = mergeBossRoomModels([
    {name: "a", model: quad(0), instance: {position: [0, 0, 0], quaternion: [0, 0, 0, 1], scale: [1, 1, 1]},
      textures: new Map([[0, {width: 2, height: 2}]])},
    {name: "b", model: quad(10), instance: {position: [100, 0, 0], quaternion: [0, 0, 0, 1], scale: [1, 1, 1]},
      textures: new Map([[0, {width: 2, height: 2}]])}
  ]);
  assert.equal(merged.stats.models, 2);
  assert.equal(merged.meshes.length, 2);
  assert.equal(merged.meshes[0].material, 0);
  assert.equal(merged.meshes[1].material, 2, "the second part's material is remapped past the first part's two materials");
  assert.equal(merged.meshes[1].positions[0], 110);
  assert.deepEqual([...merged.materialImages.keys()].sort(), [0, 2]);
  assert.equal(merged.stats.vertices, 6);
  assert.equal(merged.stats.indices, 6);
});

test("every merged mesh indexes only its own vertex buffer", () => {
  // The renderer uploads each mesh as its own vertex buffer and draws it on its
  // own, so a merged mesh's indices must stay 0-based. A running global offset
  // silently makes every mesh after the first fetch vertices past its buffer,
  // which the GPU draws as stretched fragments (the s011 boss-room defect).
  const triangle = vertices => ({submeshes: [{positions: new Float32Array(vertices),
    normals: new Float32Array(vertices.length), uvs: new Float32Array(vertices.length / 3 * 2),
    indices: Uint32Array.from({length: vertices.length / 3}, (_, i) => i), material: 0, hasUV: true}], materials: [{}]});
  const merged = mergeBossRoomModels([
    {name: "a", model: triangle([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      instance: {position: [0, 0, 0], quaternion: [0, 0, 0, 1], scale: [1, 1, 1]}, textures: new Map()},
    {name: "b", model: triangle([5, 0, 0, 6, 0, 0, 5, 1, 0, 7, 0, 0]),
      instance: {position: [100, 0, 0], quaternion: [0, 0, 0, 1], scale: [1, 1, 1]}, textures: new Map()}
  ]);
  assert.equal(merged.meshes.length, 2);
  for (const mesh of merged.meshes) {
    const vertexCount = mesh.positions.length / 3;
    for (const index of mesh.indices) {
      assert.ok(index < vertexCount, "mesh " + mesh.index + " indexes vertex " + index + " of " + vertexCount);
    }
  }
  // The second mesh keeps its own 0-based triangle list, not the first mesh's count plus it.
  assert.deepEqual([...merged.meshes[1].indices], [0, 1, 2, 3]);
});

// Independent 4x4 matrix product T*R*S for a quaternion read as (x, y, z, w).
function matrixApply({position, quaternion, scale}, point) {
  const [x, y, z, w] = quaternion;
  const n = Math.hypot(x, y, z, w) || 1, qx = x / n, qy = y / n, qz = z / n, qw = w / n;
  const r = [
    1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy - qw * qz), 2 * (qx * qz + qw * qy),
    2 * (qx * qy + qw * qz), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz - qw * qx),
    2 * (qx * qz - qw * qy), 2 * (qy * qz + qw * qx), 1 - 2 * (qx * qx + qy * qy)
  ];
  const scaled = [point[0] * scale[0], point[1] * scale[1], point[2] * scale[2]];
  return [0, 1, 2].map(row =>
    r[row * 3] * scaled[0] + r[row * 3 + 1] * scaled[1] + r[row * 3 + 2] * scaled[2] + position[row]);
}

test("transformPoint equals an independent T*R*S matrix product", () => {
  const cases = [
    {position: [10, -20, 30], quaternion: [0, Math.SQRT1_2, 0, Math.SQRT1_2], scale: [2, 3, 4]},
    {position: [-5, 2, 0.5], quaternion: [0.2, 0.3, 0.4, 0.5], scale: [1, 1, 1]},
    {position: [0, 0, 0], quaternion: [0, 0, 0, 1], scale: [-1, 2, 0.5]}
  ];
  for (const trs of cases) for (const point of [[1, 1, 1], [-3, 2, 0.5], [0, 0, 0]]) {
    const expected = matrixApply(trs, point), actual = transformPoint(trs, point);
    for (let i = 0; i < 3; i++) {
      assert.ok(Math.abs(actual[i] - expected[i]) < 1e-4,
        "component " + i + ": " + actual[i] + " != " + expected[i]);
    }
  }
});

test("a missing model fails the load instead of drawing a partial cluster", async () => {
  const result = await loadBossRoom({
    assetFor: () => null,
    readAsset: async () => null,
    objectIndex: {objectsByHash: new Map()},
    ktid: () => null,
    g1t: async () => null,
    decode: () => ({width: 1, height: 1, rgba: new Uint8Array(4)})
  });
  assert.equal(result.ok, false);
  assert.match(result.reason, /Missing 6 cluster dependencies/);
  assert.equal(result.merged, null);
  assert.match(bossRoomSummary(result), /not loaded|Missing|cluster/i);
});

// Read the extraction in place: extension -> (file id -> path). Metadata only.
function extractionIndex(root) {
  const byExtension = new Map();
  const walk = dir => {
    for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { walk(full); continue; }
      const match = /_([0-9a-f]{8})\.([a-z0-9]+)$/i.exec(entry.name);
      if (!match) continue;
      const ext = match[2].toLowerCase();
      if (!byExtension.has(ext)) byExtension.set(ext, new Map());
      byExtension.get(ext).set(parseInt(match[1], 16) >>> 0, full);
    }
  };
  walk(root);
  return byExtension;
}

test("the six real boss-room models and their textures load from the extraction", async t => {
  if (!fs.existsSync(EXTRACTION)) {
    t.skip("FateSR extraction not present at " + EXTRACTION + " (set FATESR_EXTRACTION to run this test).");
    return;
  }
  const byExtension = extractionIndex(EXTRACTION);
  const assetFor = id => {
    for (const [ext, map] of byExtension) if (map.has(id >>> 0)) return {ext};
    return null;
  };
  const readAsset = async id => {
    const asset = assetFor(id);
    return fs.readFileSync(byExtension.get(asset.ext).get(id >>> 0));
  };
  const ktidCache = new Map();
  const ktid = id => {
    const file = byExtension.get("ktid")?.get(id >>> 0);
    if (!file) return null;
    if (!ktidCache.has(file)) ktidCache.set(file, parseKTID(fs.readFileSync(file)));
    return ktidCache.get(file);
  };
  const g1tCache = new Map();
  const g1t = async id => {
    const file = byExtension.get("g1t")?.get(id >>> 0);
    if (!file) return null;
    if (!g1tCache.has(file)) g1tCache.set(file, parseG1T(fs.readFileSync(file)));
    return g1tCache.get(file);
  };
  const decode = (data, index) => {
    let image = decodeTexture(data, index, 0);
    if (image.compressed) image = decodeBC7(image);
    return image;
  };
  const databaseHash = parseInt(BOSS_ROOM_DOCUMENTED.databaseFiles[0].split("_")[1].split(".")[0], 16);
  const database = byExtension.get("kidsobjdb").get(databaseHash);
  const index = createObjectIndex();
  index.addPayload(parseKidsobjdb(fs.readFileSync(database)));
  const objectIndex = index.finish();
  assert.equal(objectIndex.truncated, false);

  const result = await loadBossRoom({assetFor, readAsset, objectIndex, ktid, g1t, decode, decodeBC7});
  assert.equal(result.reason, null);
  assert.equal(result.ok, true);
  assert.equal(result.stats.models, 6);
  assert.equal(result.stats.g1tFiles, BOSS_ROOM_DOCUMENTED.g1tFiles);
  assert.equal(result.stats.bytes, BOSS_ROOM_DOCUMENTED.g1mBytes);
  assert.equal(result.merged.stats.meshes, 164);
  assert.equal(result.merged.stats.materials, 81);
  assert.equal(result.merged.stats.vertices, 331409);
  assert.equal(result.merged.stats.indices, 651012);
  // BC7 textures need a browser canvas, so at most one material stays empty in node.
  assert.ok(result.merged.materialImages.size >= 80, "decoded " + result.merged.materialImages.size + " material textures");
  assert.ok(result.stats.distinctTextures >= 41);
  for (const mesh of result.merged.meshes) {
    for (const value of mesh.positions) assert.ok(Number.isFinite(value));
  }
  // Boss-room geometry sits around the placed origin, not at (0,0,0).
  const xs = result.merged.meshes.map(mesh => mesh.positions[0]);
  assert.ok(Math.min(...xs) > 1000);
});

test("each boss-room G1M's geometry bounds equal its s011 LocalMinMax", async t => {
  // LocalMinMax (property 0x77D82803) of the six WorldPQ records, read from the
  // s011 object database 000000018e10_e8498916.kidsobjdb: [minX, minY, minZ,
  // maxX, maxY, maxZ]. Equal bounds mean the G1M positions and the stage
  // placement fields are in the same unit and coordinate space (no axis swap,
  // scale factor or bind-pose offset).
  const LOCAL_MIN_MAX = {
    "obj-s011-boss-01": [-632.7, -1205.3, -2410.9, 10703.7, 2146.9, 12551.7],
    "obj-s011-boss-02": [-6626.6, -503.3, -7788.4, 18595.0, 1637.9, 19448.9],
    "obj-s011-boss-rubble-01": [989.0, -99.3, 3634.4, 4450.2, 319.6, 11597.2],
    "obj-s011-boss-ceil-01": [426.1, 1010.0, 2.4, 5629.9, 1612.5, 12309.8],
    "obj-s011-boss-ceil-02": [5485.0, 991.7, 5742.7, 10711.6, 1076.3, 8624.5],
    "obj-s011-rubble-wd-bk-m-01": [-284.9, -26.9, -256.3, 254.1, 175.2, 268.3]
  };
  if (!fs.existsSync(EXTRACTION)) {
    t.skip("FateSR extraction not present at " + EXTRACTION + " (set FATESR_EXTRACTION to run this test).");
    return;
  }
  const byExtension = extractionIndex(EXTRACTION);
  for (const part of BOSS_ROOM_CLUSTER) {
    const file = byExtension.get("g1m")?.get(part.g1mId >>> 0);
    assert.ok(file, part.name + " G1M is in the extraction");
    const bounds = modelGeometryBounds(parseG1M(fs.readFileSync(file)));
    const expected = LOCAL_MIN_MAX[part.name];
    assert.ok(bounds, part.name + " has geometry");
    for (let i = 0; i < 6; i++) {
      assert.ok(Math.abs(bounds[i] - expected[i]) < 0.1,
        part.name + " component " + i + ": geometry " + bounds[i] + " vs LocalMinMax " + expected[i]);
    }
  }
});
