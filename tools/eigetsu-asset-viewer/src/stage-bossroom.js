// SPDX-License-Identifier: GPL-3.0-only
// First real-geometry stage view: the s011 boss-room cluster.
//
// This module contains ids and transforms from the object database (metadata,
// no payload bytes). The six G1M models, their KTID bind tables and their G1T
// textures are read from the folder the user opened.
//
// Every claim carries an evidence label:
//   Verified   - the six RDOK rows carry WorldPosition (Float32x3),
//                WorldQuaternion (Float32x4, unit length) and WorldScale
//                (Float32x3); the Model -> Textures -> KTID -> texture object
//                -> G1T chain resolves for every material diffuse stage of the
//                six models (verification/stage-environment-reconstruction-2026-12-23.md).
//   Hypothesis - the T*R*S composition order and the (x,y,z,w) quaternion
//                order. Both fit the corpus equally; neither is proven.
//   Unknown    - parent-relative vs absolute (every WorldPQ template stores the
//                identity TRS, so both readings coincide); stage lighting
//                association; material -> G1S shader selection.
//
// The castle exterior is NOT reconstructable from the current extraction:
// its 64 G1M/G1CO/KTID files belong to package 0x4fc531d3, which is not
// installed and not extracted. This view is the boss-room interior only.

import {parseG1M} from "./formats.js";

export const BOSS_ROOM_LABEL = "s011 boss-room cluster";
export const BOSS_ROOM_STAGE = "s011";
export const BOSS_ROOM_CASTLE_NOTE =
  "The castle exterior is NOT reconstructable from this extraction: package 0x4fc531d3 is absent.";

export const BOSS_ROOM_EVIDENCE = Object.freeze({
  trs: Object.freeze({evidence: "Verified", text: "RDOK WorldPosition/WorldQuaternion/WorldScale fields"}),
  composition: Object.freeze({evidence: "Hypothesis", text: "T*R*S composition order"}),
  quaternionOrder: Object.freeze({evidence: "Hypothesis", text: "quaternion read as (x, y, z, w)"}),
  parentRelative: Object.freeze({evidence: "Unknown",
    text: "parent-relative vs absolute; drawn as absolute because every WorldPQ parent stores the identity TRS"}),
  textureChain: Object.freeze({evidence: "Verified",
    text: "Model -> Textures -> KTID -> texture object -> G1T resolves for every diffuse stage of the six models"}),
  lighting: Object.freeze({evidence: "Unknown",
    text: "stage lighting association and material -> G1S shader selection"}),
  castle: Object.freeze({evidence: "Verified", text: BOSS_ROOM_CASTLE_NOTE})
});

// The six parts: the five models sharing the boss-room origin plus the nearest
// instance of the rubble model. Instance values are the decoded RDOK fields
// (position, quaternion (x,y,z,w), scale). The rubble model has 63 instances in
// the corpus; only the nearest to the boss origin is part of this cluster, and
// that inclusion is a Hypothesis.
export const BOSS_ROOM_CLUSTER = Object.freeze([
  Object.freeze({name: "obj-s011-boss-01", worldpqId: 0x1142B6A7, modelId: 0x3989A5F9,
    g1mId: 0x86A119F1, ktidFileId: 0x9B0CB2AA,
    instance: Object.freeze({position: Object.freeze([11915, 15425, 22550]),
      quaternion: Object.freeze([0, 0.7071068286895752, 0, 0.7071068286895752]),
      scale: Object.freeze([1, 1, 1])})}),
  Object.freeze({name: "obj-s011-boss-02", worldpqId: 0x4E627AC6, modelId: 0x40EEDB18,
    g1mId: 0xFC1B4032, ktidFileId: 0xD4D75489,
    instance: Object.freeze({position: Object.freeze([11915, 15425, 22550]),
      quaternion: Object.freeze([0, 0.7071067690849304, 0, 0.7071067690849304]),
      scale: Object.freeze([1, 1, 1])})}),
  Object.freeze({name: "obj-s011-boss-rubble-01", worldpqId: 0x35D70EED, modelId: 0x9AFC583F,
    g1mId: 0x7280E36B, ktidFileId: 0x2B261870,
    instance: Object.freeze({position: Object.freeze([11915, 15425, 22550]),
      quaternion: Object.freeze([0, 0.7071067690849304, 0, 0.7071067690849304]),
      scale: Object.freeze([1, 1, 1])})}),
  Object.freeze({name: "obj-s011-boss-ceil-01", worldpqId: 0x0725A604, modelId: 0xEDE9E856,
    g1mId: 0xCCCCC9B4, ktidFileId: 0x1A56FB47,
    instance: Object.freeze({position: Object.freeze([11915, 15425, 22550]),
      quaternion: Object.freeze([0, 0.7071067690849304, 0, 0.7071067690849304]),
      scale: Object.freeze([1, 1, 1])})}),
  Object.freeze({name: "obj-s011-boss-ceil-02", worldpqId: 0x93C5D105, modelId: 0xED738257,
    g1mId: 0xE6E84853, ktidFileId: 0x43AB5088,
    instance: Object.freeze({position: Object.freeze([11915, 15425, 22550]),
      quaternion: Object.freeze([0, 0.7071067690849304, 0, 0.7071067690849304]),
      scale: Object.freeze([1, 1, 1])})}),
  Object.freeze({name: "obj-s011-rubble-wd-bk-m-01", worldpqId: 0x92396D7F, modelId: 0x252804D1,
    g1mId: 0x05E44219, ktidFileId: 0x042E8F82,
    instance: Object.freeze({position: Object.freeze([13186.537109375, 15419.421875, 21046.935546875]),
      quaternion: Object.freeze([0, -0.8433914184570312, 0, 0.5372996926307678]),
      scale: Object.freeze([1, 1, 1])})})
]);

// Documented, measured sizes (bytes read from the extraction). The loader is
// bounded to exactly these files: six G1M, six KTID tables, the G1T files their
// slots name (90 distinct), and one kidsobjdb database (193,344 bytes) that
// holds the six Model records, their Textures states and every texture object.
export const BOSS_ROOM_DOCUMENTED = Object.freeze({
  models: 6,
  instances: 6,
  materials: 81,
  ktidSlots: 317,
  g1mBytes: 18083152,
  g1tFiles: 90,
  g1tBytes: 12107188,
  ktidBytes: 2536,
  databaseFiles: Object.freeze(["000000000360_33e23292.kidsobjdb"]),
  databaseBytes: 193344,
  distinctTextures: 42,
  decodedMaterialTextures: 80,
  decodedTexturePixels: 13565952,
  label: "6 models / 6 instances - 18.1 MB G1M + 12.1 MB G1T"
});

// Property and type hashes reused from the verified object-database chain
// (see stage-tree.js and autolink.js CHAIN).
const CHAIN = Object.freeze({texturesState: 0xF92C5190, bindTable: 0x7A1E1EF8,
  texContext: 0x6C7321D2, typeModel: 0xD40B3C8F, typeTextures: 0x3059B9C3, typeTextureStatic: 0xFF7DBFD4});

export function bossRoomEvidenceText() {
  const E = BOSS_ROOM_EVIDENCE;
  return "TRS fields: " + E.trs.evidence + " - " + E.trs.text + ". " +
    "Composition: " + E.composition.evidence + " - " + E.composition.text + ". " +
    "Quaternion order: " + E.quaternionOrder.evidence + " - " + E.quaternionOrder.text + ". " +
    "Parent-relative vs absolute: " + E.parentRelative.evidence + " - " + E.parentRelative.text + ". " +
    "Texture chain: " + E.textureChain.evidence + " - " + E.textureChain.text + ". " +
    "Lighting and shaders: " + E.lighting.evidence + " - " + E.lighting.text + ". " +
    "Castle exterior: " + E.castle.evidence + " - " + E.castle.text + ".";
}

const hex8 = value => "0x" + (value >>> 0).toString(16).padStart(8, "0");

function normalizeQuaternion(quaternion) {
  const [x = 0, y = 0, z = 0, w = 1] = quaternion ?? [];
  const length = Math.hypot(x, y, z, w);
  if (!(length > 0) || !Number.isFinite(length)) return [0, 0, 0, 1];
  return [x / length, y / length, z / length, w / length];
}

// Rotate vector v by quaternion q (x, y, z, w): v + 2w(q.xyz x v) + 2 q.xyz x (q.xyz x v).
export function rotateByQuaternion(quaternion, vector) {
  const [x, y, z, w] = normalizeQuaternion(quaternion);
  const [vx = 0, vy = 0, vz = 0] = vector ?? [];
  const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
  return [vx + w * tx + (y * tz - z * ty), vy + w * ty + (z * tx - x * tz), vz + w * tz + (x * ty - y * tx)];
}

// Apply one instance TRS to a point. Hypothesis: T * R * S.
export function transformPoint(instance, point) {
  const scale = instance?.scale ?? [1, 1, 1], position = instance?.position ?? [0, 0, 0];
  const scaled = [point[0] * (scale[0] ?? 1), point[1] * (scale[1] ?? 1), point[2] * (scale[2] ?? 1)];
  const rotated = rotateByQuaternion(instance?.quaternion, scaled);
  return [rotated[0] + (position[0] ?? 0), rotated[1] + (position[1] ?? 0), rotated[2] + (position[2] ?? 0)];
}

// Merge the six parsed models into one world-space mesh list the existing
// single-model renderer can draw. Each part keeps its own material textures by
// remapping its material indices into one global material space. Skinning is
// dropped: a stage part is static and is drawn in its bind pose.
export function mergeBossRoomModels(parts, {maxMeshes = 4096} = {}) {
  const meshes = [], materialImages = new Map(), partEntries = [];
  let materialBase = 0, meshIndex = 0, vertices = 0, indices = 0, skipped = 0, capped = 0;
  for (const [partIndex, part] of (parts ?? []).entries()) {
    // Each merged mesh keeps its source part, so a caller can resolve one
    // placed object's bounds from the merged mesh data without re-parsing.
    const partName = part?.name ?? "part-" + partIndex;
    const partEntry = {index: partIndex, name: partName, worldpqId: part?.worldpqId ?? null, meshes: 0};
    partEntries.push(partEntry);
    const submeshes = part?.model?.submeshes ?? [];
    for (const submesh of submeshes) {
      if (meshIndex >= maxMeshes) { capped++; continue; }
      const positions = submesh?.positions, sourceIndices = submesh?.indices;
      if (!positions?.length || !sourceIndices?.length) { skipped++; continue; }
      const count = positions.length / 3;
      const world = new Float32Array(positions.length);
      for (let i = 0; i < positions.length; i += 3) {
        const p = transformPoint(part.instance, [positions[i], positions[i + 1], positions[i + 2]]);
        world[i] = p[0]; world[i + 1] = p[1]; world[i + 2] = p[2];
      }
      const sourceNormals = submesh.normals, normals = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        const n = sourceNormals?.length >= (i + 1) * 3
          ? rotateByQuaternion(part.instance?.quaternion,
            [sourceNormals[i * 3], sourceNormals[i * 3 + 1], sourceNormals[i * 3 + 2]])
          : [0, 1, 0];
        normals.set(n, i * 3);
      }
      // Every merged mesh is uploaded as its own vertex buffer and drawn on its
      // own (renderer.js upload()), so its indices stay 0-based into that
      // buffer. Adding the running vertex count here would index past the
      // buffer of every mesh after the first: the GPU then fetches undefined
      // vertices and the part draws as stretched fragments (the s011 boss-room
      // visual defect).
      const mergedIndices = new Uint32Array(sourceIndices);
      meshes.push({index: meshIndex++, positions: world, normals,
        uvs: submesh.uvs ?? new Float32Array(count * 2),
        indices: mergedIndices, material: materialBase + (submesh.material ?? 0),
        paletteIndex: 0, hasUV: submesh.hasUV !== false, leading: null,
        part: partName, partIndex});
      partEntry.meshes++;
      vertices += count; indices += mergedIndices.length;
    }
    const images = part?.textures;
    if (images && typeof images[Symbol.iterator] === "function") {
      for (const [material, image] of images) materialImages.set(materialBase + Number(material), image);
    }
    materialBase += part?.model?.materials?.length ?? 0;
  }
  return {meshes, materialImages, parts: partEntries.filter(entry => entry.meshes > 0),
    stats: {models: parts?.length ?? 0, meshes: meshes.length,
    materials: materialBase, vertices, indices, skipped, capped}};
}

function unique(values) {
  const seen = new Set(), out = [];
  for (const value of values) if (!seen.has(value)) { seen.add(value); out.push(value); }
  return out;
}

// Load the six models and their diffuse textures through the verified chain.
// Every dependency is injected so the same code runs against the real folder
// (app.js) and against the extraction in tests:
//   assetFor(fileId) -> {ext} | null
//   readAsset(fileId) -> Uint8Array (async)
//   objectIndex -> {objectsByHash: Map<id, [{object, type, props: Map}>]}
//   ktid(fileId) -> parseKTID() table | null
//   g1t(fileId) -> parseG1T() data | null (async)
//   decode(g1tData, entryIndex) -> decoded image (throws when unsupported)
// Bounded: at most the six models, their KTID tables and the G1T files those
// tables name; a missing model fails the whole load instead of drawing a
// partial cluster.
export async function loadBossRoom({assetFor, readAsset, objectIndex, ktid, g1t, decode,
  decodeBC7 = null, maxG1T = 256, maxBytes = 96 * 1024 * 1024} = {}) {
  const objectsByHash = objectIndex?.objectsByHash ?? null;
  const result = {ok: false, reason: null, missing: [], parts: [], merged: null,
    stats: {models: 0, g1tFiles: 0, bytes: 0, textures: 0, decodedPixels: 0}};
  if (!objectsByHash || typeof assetFor !== "function" || typeof readAsset !== "function" ||
      typeof ktid !== "function" || typeof g1t !== "function" || typeof decode !== "function") {
    result.reason = "The cluster loader needs the folder assets, the object index, KTID and G1T readers.";
    return result;
  }
  const g1tCache = new Map(), images = new Map(), loaded = [];
  let bytes = 0;
  for (const part of BOSS_ROOM_CLUSTER) {
    const entry = assetFor(part.g1mId);
    if (!entry || entry.ext !== "g1m") {
      result.missing.push({part: part.name, hop: "g1m", id: hex8(part.g1mId)});
      continue;
    }
    let modelBytes;
    try { modelBytes = await readAsset(part.g1mId); } catch { modelBytes = null; }
    if (!modelBytes) { result.missing.push({part: part.name, hop: "g1m-read", id: hex8(part.g1mId)}); continue; }
    bytes += modelBytes.byteLength ?? modelBytes.length ?? 0;
    if (bytes > maxBytes) { result.reason = "Cluster payload cap reached."; return result; }
    let model;
    try { model = parseG1M(modelBytes); }
    catch { result.missing.push({part: part.name, hop: "g1m-parse", id: hex8(part.g1mId)}); continue; }
    const modelRecords = (objectsByHash.get(part.modelId >>> 0) ?? []).filter(x => x.type === CHAIN.typeModel);
    if (!modelRecords.length) { result.missing.push({part: part.name, hop: "model-record", id: hex8(part.modelId)}); continue; }
    const texturesObjects = unique(modelRecords.flatMap(x => x.props.get(CHAIN.texturesState) ?? []))
      .flatMap(id => (objectsByHash.get(id >>> 0) ?? []).filter(x => x.type === CHAIN.typeTextures));
    const ktidIds = unique(texturesObjects.flatMap(x => x.props.get(CHAIN.bindTable) ?? []));
    if (!ktidIds.length) { result.missing.push({part: part.name, hop: "ktid", id: hex8(part.ktidFileId)}); continue; }
    // KTID record order defines the texture-entry order (autolink.js sorts and
    // de-duplicates slots; these six tables are already sorted and unique).
    const segments = [];
    let entries = 0, partMissing = false;
    for (const ktidId of ktidIds) {
      const table = await ktid(ktidId);
      if (!table?.records) { result.missing.push({part: part.name, hop: "ktid-read", id: hex8(ktidId)}); partMissing = true; continue; }
      for (const record of table.records) {
        const textureObjects = (objectsByHash.get(record.object >>> 0) ?? []).filter(x => x.type === CHAIN.typeTextureStatic);
        if (!textureObjects.length) { result.missing.push({part: part.name, hop: "texture-object", id: hex8(record.object)}); partMissing = true; continue; }
        for (const textureObject of textureObjects) {
          const contexts = textureObject.props.get(CHAIN.texContext) ?? [];
          if (!contexts.length) { result.missing.push({part: part.name, hop: "g1t-id", id: hex8(record.object)}); partMissing = true; }
          for (const g1tId of contexts) {
            const asset = assetFor(g1tId);
            if (!asset || asset.ext !== "g1t") { result.missing.push({part: part.name, hop: "g1t", id: hex8(g1tId)}); partMissing = true; continue; }
            if (g1tCache.has(g1tId)) { const cached = g1tCache.get(g1tId); segments.push({id: g1tId, start: entries, count: cached.textures.length}); entries += cached.textures.length; continue; }
            if (g1tCache.size >= maxG1T) { result.reason = "Cluster texture cap reached."; return result; }
            let data = null;
            try { data = await g1t(g1tId); } catch { data = null; }
            if (!data?.textures) { result.missing.push({part: part.name, hop: "g1t-read", id: hex8(g1tId)}); partMissing = true; continue; }
            g1tCache.set(g1tId, data);
            segments.push({id: g1tId, start: entries, count: data.textures.length});
            entries += data.textures.length;
          }
        }
      }
    }
    if (partMissing) continue;
    const firstDiffuse = new Map();
    for (const stage of model.textureStages ?? []) {
      if (stage.type !== 1 || firstDiffuse.has(stage.material)) continue;
      firstDiffuse.set(stage.material, stage);
    }
    const textures = new Map();
    let resolved = 0;
    for (const [material, stage] of firstDiffuse) {
      const segment = segments.find(s => stage.index >= s.start && stage.index < s.start + s.count);
      if (!segment) { result.missing.push({part: part.name, hop: "stage-index", id: String(stage.index)}); continue; }
      const key = segment.id + ":" + (stage.index - segment.start);
      let image = images.get(key);
      if (!image) {
        try {
          image = decode(g1tCache.get(segment.id), stage.index - segment.start);
          if (image?.compressed && decodeBC7) image = decodeBC7(image);
        } catch { image = null; }
        if (image) images.set(key, image);
      }
      if (image) { textures.set(material, image); resolved++; }
    }
    loaded.push({name: part.name, worldpqId: part.worldpqId, model, instance: part.instance, textures});
    result.parts.push({name: part.name, materials: model.materials?.length ?? 0, diffuseResolved: resolved});
    result.stats.models++;
    result.stats.textures += resolved;
  }
  result.stats.g1tFiles = g1tCache.size;
  result.stats.bytes = bytes;
  result.stats.distinctTextures = images.size;
  for (const image of images.values()) result.stats.decodedPixels += (image.width ?? 0) * (image.height ?? 0);
  if (result.missing.length) {
    result.reason = "Missing " + result.missing.length + " cluster " + (result.missing.length === 1 ? "dependency" : "dependencies") +
      " (first: " + result.missing[0].part + " " + result.missing[0].hop + " " + result.missing[0].id + ").";
    return result;
  }
  if (result.stats.models !== BOSS_ROOM_CLUSTER.length) {
    result.reason = "Only " + result.stats.models + " of " + BOSS_ROOM_CLUSTER.length + " cluster models loaded.";
    return result;
  }
  result.merged = mergeBossRoomModels(loaded);
  result.ok = true;
  return result;
}

export function bossRoomSummary(result) {
  if (!result?.ok) return BOSS_ROOM_LABEL + ": " + (result?.reason ?? "not loaded.");
  const s = result.merged?.stats ?? {};
  return BOSS_ROOM_LABEL + ": " + (s.models ?? 0) + " models, " + (s.meshes ?? 0) + " meshes, " +
    (s.materials ?? 0) + " materials, " + (result.stats?.g1tFiles ?? 0) + " G1T files, " +
    (result.stats?.textures ?? 0) + " diffuse textures.";
}
