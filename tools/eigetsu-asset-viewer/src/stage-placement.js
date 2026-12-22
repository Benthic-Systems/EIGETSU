// SPDX-License-Identifier: GPL-3.0-only
// Stage instance placement: RDOK world transforms applied to a stage
// object's LocalMinMax box (see verification/stage-transforms-2026-12-22.md).
//
// Every claim carries an evidence label:
//   Verified   - RDOK records carry WorldPosition (Float32x3),
//                WorldQuaternion (Float32x4, unit length in 42,896/42,896) and
//                WorldScale (Float32x3); LocalMinMax (77D82803) is the local
//                model AABB (it equals the G1M AABB for 1,205/1,300 objects).
//   Hypothesis - the T*R*S composition order and the (x,y,z,w) quaternion
//                order. Both fit the corpus equally; neither is proven.
//   Unknown    - whether the RDOK transform is absolute or parent-relative.
//                Every WorldPQ stage object stores the identity TRS, so the
//                two readings coincide today; the overlay applies it as
//                absolute and says so.
// The overlay is therefore an INFERRED spatial reconstruction, never the
// exact game placement, and it is display-only (it never reaches exports).

import {readKidsobjdbRecord, compactRecord} from "./kidsobjdb.js";

export const STAGE_PLACEMENT_LABEL = "INFERRED spatial reconstruction";
export const STAGE_OBJECT_TYPE = 0xC4B9B28D; // WorldPQ
export const STAGE_PLACEMENT_PROPERTIES = Object.freeze({
  position: 0x27D889E5, // WorldPosition
  quaternion: 0xF52EA910, // WorldQuaternion
  scale: 0xFEA9E4F8, // WorldScale
  localMinMax: 0x77D82803 // LocalMinMax
});
export const STAGE_PLACEMENT_EVIDENCE = Object.freeze({
  trsFields: Object.freeze({evidence: "Verified",
    text: "RDOK records carry WorldPosition Float32x3, WorldQuaternion Float32x4 (unit length) and WorldScale Float32x3"}),
  composition: Object.freeze({evidence: "Hypothesis", text: "T*R*S composition order"}),
  quaternionOrder: Object.freeze({evidence: "Hypothesis", text: "quaternion read as (x, y, z, w)"}),
  parentRelative: Object.freeze({evidence: "Unknown",
    text: "parent-relative vs absolute; drawn as absolute because every WorldPQ parent stores the identity TRS"}),
  bounds: Object.freeze({evidence: "Verified", text: "LocalMinMax is the local model AABB, not a transform"})
});

// The box edges of the renderer's box shape, in corner order.
const BOX_CORNERS = Object.freeze([[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]]);
export const STAGE_BOX_EDGES = Object.freeze([[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]]
  .map(edge => Object.freeze(edge)));

// Normalise a stored quaternion. A zero or non-finite quaternion falls back
// to the identity rotation instead of producing NaNs.
export function normalizeQuaternion(quaternion) {
  const [x = 0, y = 0, z = 0, w = 1] = quaternion ?? [];
  const length = Math.hypot(x, y, z, w);
  if (!(length > 0) || !Number.isFinite(length)) return [0, 0, 0, 1];
  return [x / length, y / length, z / length, w / length];
}

// Rotate vector v by quaternion q, given as (x, y, z, w):
//   v' = v + 2w (q.xyz x v) + 2 q.xyz x (q.xyz x v)
export function quaternionRotate(quaternion, vector) {
  const [x, y, z, w] = normalizeQuaternion(quaternion);
  const [vx = 0, vy = 0, vz = 0] = vector ?? [];
  const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
  return [vx + w * tx + (y * tz - z * ty),
    vy + w * ty + (z * tx - x * tz),
    vz + w * tz + (x * ty - y * tx)];
}

// Transform one point by a TRS. Hypothesis: the game composes T * R * S
// (scale first, then rotation, then translation).
export function transformTRSPoint(trs, point) {
  const scale = trs?.scale ?? [1, 1, 1], position = trs?.position ?? [0, 0, 0];
  const scaled = [point[0] * (scale[0] ?? 1), point[1] * (scale[1] ?? 1), point[2] * (scale[2] ?? 1)];
  const rotated = quaternionRotate(trs?.quaternion, scaled);
  return [rotated[0] + (position[0] ?? 0), rotated[1] + (position[1] ?? 0), rotated[2] + (position[2] ?? 0)];
}

// The TRS carried by one RDOK record's decoded property Map. Missing
// properties fall back to the identity defaults and are named, so a defaulted
// instance is never silently presented as measured.
export function instanceTRS(properties) {
  const values = name => properties?.get?.(name) ?? null;
  const position = values(STAGE_PLACEMENT_PROPERTIES.position);
  const quaternion = values(STAGE_PLACEMENT_PROPERTIES.quaternion);
  const scale = values(STAGE_PLACEMENT_PROPERTIES.scale);
  const missing = [];
  if (!position) missing.push("position");
  if (!quaternion) missing.push("quaternion");
  if (!scale) missing.push("scale");
  return {
    position: position?.length === 3 ? position.map(Number) : [0, 0, 0],
    quaternion: quaternion?.length === 4 ? quaternion.map(Number) : [0, 0, 0, 1],
    scale: scale?.length === 3 ? scale.map(Number) : [1, 1, 1],
    missing
  };
}

// One instance's LocalMinMax box as a renderer box shape: the transformed
// centre, the half extents and the rotated (and scaled) basis vectors. The
// corners are kept for tests and listings.
export function transformBox(trs, minMax) {
  const [minX, minY, minZ, maxX, maxY, maxZ] = (minMax ?? []).map(Number);
  const center = [(minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2];
  const half = [(maxX - minX) / 2, (maxY - minY) / 2, (maxZ - minZ) / 2];
  const scale = trs?.scale ?? [1, 1, 1];
  const rotation = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
    .map(axis => quaternionRotate(trs?.quaternion, [axis[0] * scale[0], axis[1] * scale[1], axis[2] * scale[2]]));
  const corners = BOX_CORNERS.map(([sx, sy, sz]) => transformTRSPoint(trs,
    [center[0] + sx * half[0], center[1] + sy * half[1], center[2] + sz * half[2]]));
  return {type: "box", center: transformTRSPoint(trs, center), extents: half, rotation, corners};
}

// Canonical grouping key for an instance's parent: the parent file id and the
// parent object id. With no file id the object id alone is used and labelled.
export function parentKey(fileId, object) {
  const id = object >>> 0;
  if (fileId === null || fileId === undefined || !Number.isFinite(Number(fileId))) return "object:" + id;
  return "file:" + (Number(fileId) >>> 0) + ":" + id;
}

// Group decoded instances by their parent stage object.
export function groupInstancesByParent(instances = []) {
  const grouped = new Map();
  for (const instance of instances) {
    const key = parentKey(instance.parentFile, instance.parentObject);
    const list = grouped.get(key);
    if (list) list.push(instance); else grouped.set(key, [instance]);
  }
  return grouped;
}

// Instances of one stage object. With a known database file id the match is
// exact (parent file and object); without one, every same-object group is
// returned and fileMatched stays false so the UI can say the file is Unknown.
export function findParentInstances(grouped, {fileId = null, object} = {}) {
  const id = object >>> 0;
  if (fileId !== null && fileId !== undefined && Number.isFinite(Number(fileId))) {
    return {instances: grouped.get(parentKey(fileId, id)) ?? [], fileMatched: true, otherFiles: 0};
  }
  const instances = [], files = new Set();
  for (const [key, rows] of grouped) {
    const match = /^file:(\d+):(\d+)$/.exec(key) ?? /^object:(\d+)$/.exec(key);
    if (!match) continue;
    const matchObject = match.length === 3 ? Number(match[2]) : Number(match[1]);
    if (matchObject !== id) continue;
    instances.push(...rows);
    if (match.length === 3) files.add(match[1]);
  }
  return {instances, fileMatched: false, otherFiles: files.size};
}

// Bounds of a stage object from the scan. found distinguishes "the object was
// seen and has no LocalMinMax" (bounds null) from "the object was not seen".
export function findObjectBounds(boundsByObject, {fileId = null, object} = {}) {
  const id = object >>> 0;
  if (fileId !== null && fileId !== undefined && Number.isFinite(Number(fileId))) {
    const key = parentKey(fileId, id);
    return boundsByObject.has(key) ? {found: true, bounds: boundsByObject.get(key)} : {found: false, bounds: null};
  }
  for (const [key, value] of boundsByObject) {
    const match = /^(?:file:\d+|object):(\d+)$/.exec(key);
    if (match && Number(match[1]) === id) return {found: true, bounds: value};
  }
  return {found: false, bounds: null};
}

// Decode the RDOK instance transforms and the WorldPQ LocalMinMax bounds of
// one parsed kidsobjdb payload. fileId is the database's own id: RDOK records
// store it as parentFile, and the bounds are keyed the same way so the two
// sides join. Reading is bounded by maxInstances; a truncated result is
// reported, never silently assumed complete.
export function collectDatabasePlacement(data, {fileId = null, read = readKidsobjdbRecord,
  maxInstances = 100000} = {}) {
  const instances = [], bounds = new Map();
  const compact = data?.compact;
  if (!compact?.words) return {instances, bounds, truncated: false};
  const trsOnly = new Set([STAGE_PLACEMENT_PROPERTIES.position,
    STAGE_PLACEMENT_PROPERTIES.quaternion, STAGE_PLACEMENT_PROPERTIES.scale]);
  for (let i = 0; i < compact.count; i++) {
    if (instances.length >= maxInstances) return {instances, bounds, truncated: true};
    const record = compactRecord(compact, i);
    if (record.kind === "RDOK") {
      let full = null;
      try { full = read(data.view, record.offset, {decodeOnly: trsOnly, maxValuesPerProperty: 8, maxValuesTotal: 24}); }
      catch { continue; }
      const properties = new Map(full.properties.filter(p => p.decoded?.length).map(p => [p.name, p.decoded]));
      instances.push({object: record.object >>> 0, parentFile: record.parentFile,
        parentObject: record.parentObject, ...instanceTRS(properties)});
    } else if (record.kind === "IDOK" && record.typeInfo === STAGE_OBJECT_TYPE) {
      let full = null;
      try { full = read(data.view, record.offset,
        {decodeOnly: new Set([STAGE_PLACEMENT_PROPERTIES.localMinMax]), maxValuesPerProperty: 8, maxValuesTotal: 8}); }
      catch { continue; }
      const property = full.properties.find(p => p.name === STAGE_PLACEMENT_PROPERTIES.localMinMax &&
        p.decoded?.length === 6);
      bounds.set(parentKey(fileId, record.object), property ? property.decoded.map(Number) : null);
    }
  }
  return {instances, bounds, truncated: false};
}

// Merge per-database scans into one instance/bounds index.
export function mergePlacementScans(scans = []) {
  const instancesByParent = new Map(), boundsByObject = new Map();
  let databases = 0, instances = 0, truncated = false;
  for (const scan of scans) {
    if (!scan) continue;
    databases++;
    if (scan.truncated) truncated = true;
    for (const instance of scan.instances ?? []) {
      instances++;
      const key = parentKey(instance.parentFile, instance.parentObject);
      const list = instancesByParent.get(key);
      if (list) list.push(instance); else instancesByParent.set(key, [instance]);
    }
    for (const [key, value] of scan.bounds ?? []) boundsByObject.set(key, value);
  }
  return {instancesByParent, boundsByObject, databases, instances, truncated};
}

// A parsed model's geometry AABB [minX,minY,minZ,maxX,maxY,maxZ], the G1M
// fallback when a stage object has no LocalMinMax. Null when it has no
// vertices.
export function modelGeometryBounds(model) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const submesh of model?.submeshes ?? []) {
    const positions = submesh?.positions ?? [];
    for (let i = 0; i < positions.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        const value = positions[i + k];
        if (!Number.isFinite(value)) continue;
        lo[k] = Math.min(lo[k], value); hi[k] = Math.max(hi[k], value);
      }
    }
  }
  return Number.isFinite(lo[0]) ? [...lo, ...hi] : null;
}

// Build the overlay shapes for one stage object. The box placement is an
// inferred reconstruction: the fields are measured, the composition is not.
export function buildStagePlacement({localMinMax = null, instances = [], maxBoxes = 20000} = {}) {
  const result = {shapes: [], placed: 0, skipped: 0, capped: 0, invalid: 0,
    instances: instances.length, missingFields: {position: 0, quaternion: 0, scale: 0},
    skipReason: null};
  for (const instance of instances) {
    for (const field of instance.missing ?? []) if (field in result.missingFields) result.missingFields[field]++;
  }
  if (!Array.isArray(localMinMax) || localMinMax.length !== 6 || !localMinMax.every(Number.isFinite)) {
    result.skipped = instances.length;
    result.skipReason = "no local bounds";
    return result;
  }
  for (let i = 0; i < instances.length; i++) {
    if (result.shapes.length >= maxBoxes) { result.capped = instances.length - i; break; }
    const instance = instances[i];
    const box = transformBox(instance, localMinMax);
    const finite = [...box.center, ...box.extents, ...box.rotation.flat(), ...box.corners.flat()]
      .every(Number.isFinite);
    if (!finite) { result.invalid++; continue; }
    result.shapes.push({...box, instanceObject: instance.object, parentFile: instance.parentFile});
    result.placed++;
  }
  result.skipped = result.invalid;
  return result;
}

// The evidence line for the placement panel. Every claim keeps its label.
export function stagePlacementEvidenceText() {
  const E = STAGE_PLACEMENT_EVIDENCE;
  return "TRS fields: " + E.trsFields.evidence + " - " + E.trsFields.text + ". " +
    "Composition: " + E.composition.evidence + " - " + E.composition.text + ". " +
    "Quaternion order: " + E.quaternionOrder.evidence + " - " + E.quaternionOrder.text + ". " +
    "Parent-relative vs absolute: " + E.parentRelative.evidence + " - " + E.parentRelative.text + ". " +
    "Bounds: " + E.bounds.evidence + " - " + E.bounds.text + ".";
}

// The one-line summary under the overlay: counts plus the evidence labels.
export function stagePlacementSummary(result = {}) {
  const count = (n, one, many) => n + " " + (n === 1 ? one : many);
  const parts = [STAGE_PLACEMENT_LABEL + ": " + count(result.placed ?? 0, "box", "boxes") +
    " from " + count(result.instances ?? 0, "RDOK instance", "RDOK instances")];
  const missing = result.missingFields ?? {};
  const defaulted = (missing.position ?? 0) + (missing.quaternion ?? 0) + (missing.scale ?? 0);
  if (defaulted) parts.push(count(defaulted, "defaulted value", "defaulted values") +
    " (position " + (missing.position ?? 0) + ", quaternion " + (missing.quaternion ?? 0) +
    ", scale " + (missing.scale ?? 0) + ")");
  if (result.skipped) parts.push(count(result.skipped, "box", "boxes") + " skipped (" +
    (result.skipReason ?? "invalid transform") + ")");
  if (result.capped) parts.push(count(result.capped, "box", "boxes") + " beyond the display cap");
  parts.push("TRS fields Verified, composition T*R*S Hypothesis, quaternion (x,y,z,w) Hypothesis, " +
    "parent-relative vs absolute Unknown (drawn as absolute)");
  if (result.boundsSource) parts.push("bounds: " + result.boundsSource);
  if (result.fileMatched === false) parts.push("parent file id Unknown - matched by object id across " +
    (result.otherFiles ?? 0) + " file(s)");
  if (result.scan?.truncated) parts.push("scan truncated: " + (result.scan.reason ?? "a size cap was reached"));
  return parts.join(" · ");
}
