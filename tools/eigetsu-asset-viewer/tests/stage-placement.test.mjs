// SPDX-License-Identifier: GPL-3.0-only
// Synthetic fixtures only (no game payloads) plus one corpus test that reads
// the private extraction in place and skips when it is absent.
import test from "node:test";
import assert from "node:assert/strict";
import {existsSync, readFileSync, readdirSync} from "node:fs";
import {join, basename} from "node:path";
import {
  normalizeQuaternion, quaternionRotate, transformTRSPoint, instanceTRS, transformBox,
  parentKey, groupInstancesByParent, findParentInstances, findObjectBounds,
  collectDatabasePlacement, mergePlacementScans, modelGeometryBounds, buildStagePlacement,
  stagePlacementSummary, stagePlacementEvidenceText, STAGE_PLACEMENT_PROPERTIES,
  STAGE_PLACEMENT_EVIDENCE, STAGE_PLACEMENT_LABEL, STAGE_OBJECT_TYPE, STAGE_BOX_EDGES
} from "../src/stage-placement.js";
import {parseKidsobjdb} from "../src/kidsobjdb.js";

const close = (a, b, epsilon = 1e-6) => assert.ok(Math.abs(a - b) <= epsilon, a + " != " + b);
const closeVector = (actual, expected, epsilon = 1e-6) => {
  assert.equal(actual.length, expected.length);
  for (let i = 0; i < expected.length; i++) close(actual[i], expected[i], epsilon);
};
const quaternionY = (degrees) => [0, Math.sin(degrees * Math.PI / 360), 0, Math.cos(degrees * Math.PI / 360)];

test("quaternion rotation handles the identity and known axis rotations", () => {
  closeVector(quaternionRotate([0, 0, 0, 1], [1, 2, 3]), [1, 2, 3]);
  // Right-handed +90 degrees about Y maps +X to -Z and +Z to +X.
  closeVector(quaternionRotate(quaternionY(90), [1, 0, 0]), [0, 0, -1]);
  closeVector(quaternionRotate(quaternionY(90), [0, 0, 1]), [1, 0, 0]);
  closeVector(quaternionRotate(quaternionY(180), [1, 0, 0]), [-1, 0, 0]);
  // A non-unit quaternion is normalised first, not scaled into the vector.
  closeVector(quaternionRotate([0, 2, 0, 0], [1, 0, 0]), [-1, 0, 0]);
  // Rotation preserves length even for a skewed input.
  const rotated = quaternionRotate([0.2, 0.3, 0.4, 0.5], [3, -4, 5]);
  close(Math.hypot(...rotated), Math.hypot(3, -4, 5), 1e-9);
});

test("normalizeQuaternion keeps unit quaternions and rejects degenerate ones", () => {
  closeVector(normalizeQuaternion([0, 3, 0, 4]), [0, 0.6, 0, 0.8]);
  closeVector(normalizeQuaternion([0, 0, 0, 0]), [0, 0, 0, 1]);
  closeVector(normalizeQuaternion([NaN, 0, 0, 1]), [0, 0, 0, 1]);
  closeVector(normalizeQuaternion(null), [0, 0, 0, 1]);
});

test("TRS composition is T*R*S (Hypothesis) and order matters", () => {
  const trs = {position: [10, 20, 30], quaternion: quaternionY(90), scale: [2, 3, 4]};
  // Scale first: (1,1,1) -> (2,3,4); rotate 90 about Y: (2,3,4) -> (4,3,-2); translate.
  closeVector(transformTRSPoint(trs, [1, 1, 1]), [14, 23, 28]);
  // The alternative T*S*R order would scale the rotated vector instead.
  const rotated = quaternionRotate(trs.quaternion, [1, 1, 1]);
  const alternative = [rotated[0] * 2 + 10, rotated[1] * 3 + 20, rotated[2] * 4 + 30];
  assert.notDeepEqual(transformTRSPoint(trs, [1, 1, 1]), alternative);
  // A missing quaternion is the identity rotation, named as defaulted.
  const defaults = instanceTRS(new Map());
  assert.deepEqual(defaults.position, [0, 0, 0]);
  assert.deepEqual(defaults.quaternion, [0, 0, 0, 1]);
  assert.deepEqual(defaults.scale, [1, 1, 1]);
  assert.deepEqual(defaults.missing, ["position", "quaternion", "scale"]);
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

test("transformTRSPoint equals an independent T*R*S matrix product", () => {
  const cases = [
    {position: [10, -20, 30], quaternion: quaternionY(90), scale: [2, 3, 4]},
    {position: [-5, 2, 0.5], quaternion: [0.2, 0.3, 0.4, 0.5], scale: [1, 1, 1]},
    {position: [0, 0, 0], quaternion: [0, 0, 0, 1], scale: [-1, 2, 0.5]}
  ];
  for (const trs of cases) for (const point of [[1, 1, 1], [-3, 2, 0.5], [0, 0, 0]]) {
    const expected = matrixApply(trs, point), actual = transformTRSPoint(trs, point);
    for (let i = 0; i < 3; i++) {
      assert.ok(Math.abs(actual[i] - expected[i]) < 1e-4,
        "component " + i + ": " + actual[i] + " != " + expected[i]);
    }
  }
});

test("box corners transform with the instance TRS", () => {
  const identity = transformBox({position: [0, 0, 0], quaternion: [0, 0, 0, 1], scale: [1, 1, 1]},
    [-1, -2, -3, 1, 2, 3]);
  assert.deepEqual(identity.center, [0, 0, 0]);
  assert.deepEqual(identity.extents, [1, 2, 3]);
  assert.equal(identity.corners.length, 8);
  assert.deepEqual(identity.corners[0], [-1, -2, -3]);
  assert.deepEqual(identity.corners[6], [1, 2, 3]);
  // 12 edges cover every corner exactly three times (the three faces meet there).
  const uses = new Map();
  for (const [a, b] of STAGE_BOX_EDGES) {
    for (const index of [a, b]) uses.set(index, (uses.get(index) ?? 0) + 1);
  }
  assert.deepEqual([...uses.keys()].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.ok([...uses.values()].every(count => count === 3));
  // Known rotation: +90 about Y maps (x,y,z) to (z,y,-x).
  const rotated = transformBox({position: [0, 0, 0], quaternion: quaternionY(90), scale: [1, 1, 1]},
    [-1, -2, -3, 1, 2, 3]);
  closeVector(rotated.corners[0], [-3, -2, 1]);
  closeVector(rotated.corners[6], [3, 2, -1]);
  // Translation moves the centre and every corner.
  const moved = transformBox({position: [100, 200, 300], quaternion: [0, 0, 0, 1], scale: [1, 1, 1]},
    [-1, -2, -3, 1, 2, 3]);
  assert.deepEqual(moved.center, [100, 200, 300]);
  assert.deepEqual(moved.corners[0], [99, 198, 297]);
});

test("a 90-degree Y rotation swaps the box's x and z extents in world space", () => {
  // Local box: x -1..4 (5 wide), y -2..5 (7 tall), z -3..6 (9 deep).
  const box = transformBox({position: [0, 0, 0], quaternion: quaternionY(90), scale: [1, 1, 1]},
    [-1, -2, -3, 4, 5, 6]);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const corner of box.corners) for (let i = 0; i < 3; i++) {
    lo[i] = Math.min(lo[i], corner[i]); hi[i] = Math.max(hi[i], corner[i]);
  }
  // +90 about Y maps (x,y,z) to (z,y,-x): the world x extent is the local z
  // extent (9) and the world z extent is the local x extent (5).
  closeVector([hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]], [9, 7, 5]);
});

test("instances group by parent and match with or without a file id", () => {
  const rows = [
    {object: 1, parentFile: 0x10, parentObject: 0x50},
    {object: 2, parentFile: 0x10, parentObject: 0x50},
    {object: 3, parentFile: 0x11, parentObject: 0x50},
    {object: 4, parentFile: 0x10, parentObject: 0x51}
  ];
  const grouped = groupInstancesByParent(rows);
  assert.equal(grouped.size, 3);
  assert.equal(grouped.get(parentKey(0x10, 0x50)).length, 2);
  const exact = findParentInstances(grouped, {fileId: 0x10, object: 0x50});
  assert.equal(exact.fileMatched, true);
  assert.deepEqual(exact.instances.map(row => row.object), [1, 2]);
  const unknownFile = findParentInstances(grouped, {fileId: null, object: 0x50});
  assert.equal(unknownFile.fileMatched, false);
  assert.equal(unknownFile.otherFiles, 2);
  assert.deepEqual(unknownFile.instances.map(row => row.object), [1, 2, 3]);
  assert.deepEqual(findParentInstances(grouped, {fileId: 0x10, object: 0x99}).instances, []);
});

test("bounds lookup distinguishes a missing object from a missing LocalMinMax", () => {
  const bounds = new Map([
    [parentKey(0x10, 0x50), [-1, -1, -1, 1, 1, 1]],
    [parentKey(0x10, 0x51), null]
  ]);
  assert.deepEqual(findObjectBounds(bounds, {fileId: 0x10, object: 0x50}), {found: true, bounds: [-1, -1, -1, 1, 1, 1]});
  assert.deepEqual(findObjectBounds(bounds, {fileId: 0x10, object: 0x51}), {found: true, bounds: null});
  assert.deepEqual(findObjectBounds(bounds, {fileId: 0x10, object: 0x99}), {found: false, bounds: null});
  // Without a file id the object id alone is matched and labelled Unknown.
  assert.deepEqual(findObjectBounds(bounds, {fileId: null, object: 0x50}), {found: true, bounds: [-1, -1, -1, 1, 1, 1]});
});

test("placement skips without bounds, counts defaults and caps the box list", () => {
  const instance = {object: 1, parentFile: 0x10, parentObject: 0x50,
    position: [1, 2, 3], quaternion: [0, 0, 0, 1], scale: [1, 1, 1], missing: ["quaternion"]};
  const noBounds = buildStagePlacement({localMinMax: null, instances: [instance, instance]});
  assert.equal(noBounds.placed, 0);
  assert.equal(noBounds.skipped, 2);
  assert.equal(noBounds.skipReason, "no local bounds");
  assert.equal(noBounds.missingFields.quaternion, 2);
  const placed = buildStagePlacement({localMinMax: [-1, -1, -1, 1, 1, 1], instances: [instance, instance]});
  assert.equal(placed.placed, 2);
  assert.equal(placed.shapes.length, 2);
  assert.equal(placed.shapes[0].type, "box");
  assert.equal(placed.shapes[0].instanceObject, 1);
  const capped = buildStagePlacement({localMinMax: [-1, -1, -1, 1, 1, 1], instances: [instance, instance, instance], maxBoxes: 1});
  assert.equal(capped.placed, 1);
  assert.equal(capped.capped, 2);
  const invalid = buildStagePlacement({localMinMax: [-1, -1, -1, 1, 1, 1],
    instances: [{...instance, position: [NaN, 0, 0]}]});
  assert.equal(invalid.placed, 0);
  assert.equal(invalid.invalid, 1);
  assert.equal(invalid.skipped, 1);
});

test("the summary and evidence text keep every label", () => {
  const summary = stagePlacementSummary({placed: 2, instances: 3, skipped: 1, skipReason: "invalid transform",
    missingFields: {position: 0, quaternion: 1, scale: 0}, boundsSource: "LocalMinMax (Verified local model AABB)",
    fileMatched: false, otherFiles: 2, scan: {truncated: true, reason: "Instance database byte cap reached."}});
  assert.match(summary, new RegExp(STAGE_PLACEMENT_LABEL));
  assert.match(summary, /2 boxes from 3 RDOK instances/);
  assert.match(summary, /1 defaulted value \(position 0, quaternion 1, scale 0\)/);
  assert.match(summary, /1 box skipped \(invalid transform\)/);
  assert.match(summary, /TRS fields Verified, composition T\*R\*S Hypothesis, quaternion \(x,y,z,w\) Hypothesis, parent-relative vs absolute Unknown \(drawn as absolute\)/);
  assert.match(summary, /parent file id Unknown - matched by object id across 2 file\(s\)/);
  assert.match(summary, /scan truncated: Instance database byte cap reached\./);
  const evidence = stagePlacementEvidenceText();
  assert.match(evidence, /TRS fields: Verified/);
  assert.match(evidence, /Composition: Hypothesis/);
  assert.match(evidence, /Quaternion order: Hypothesis/);
  assert.match(evidence, /Parent-relative vs absolute: Unknown/);
  assert.match(evidence, /Bounds: Verified/);
  assert.equal(STAGE_PLACEMENT_EVIDENCE.composition.evidence, "Hypothesis");
  assert.equal(STAGE_PLACEMENT_PROPERTIES.localMinMax, 0x77D82803);
});

test("model geometry bounds cover every submesh and reject empty models", () => {
  const bounds = modelGeometryBounds({submeshes: [
    {positions: Float32Array.of(-1, 2, 3, 4, -5, 6)},
    {positions: Float32Array.of(0, 0, 0)}
  ]});
  assert.deepEqual(bounds, [-1, -5, 0, 4, 2, 6]);
  assert.equal(modelGeometryBounds({submeshes: []}), null);
  assert.equal(modelGeometryBounds(null), null);
});

// ---- Synthetic kidsobjdb payloads (same record grammar as the corpus) ----
function valueBytes(descriptors) {
  const sizes = {0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 8: 4};
  const parts = [];
  for (const descriptor of descriptors) {
    for (const value of descriptor.values ?? []) {
      const width = sizes[descriptor.type];
      const b = Buffer.alloc(width);
      if (descriptor.type === 8) b.writeFloatLE(value);
      else if (width === 4) b.writeUInt32LE(value >>> 0);
      else if (width === 2) b.writeUInt16LE(value);
      else b.writeUInt8(value);
      parts.push(b);
    }
  }
  return Buffer.concat(parts);
}
function record(kind, {object, typeInfo = 0, parentFile = 0, parentObject = 0, descriptors = []}) {
  const head = kind === "IDOK" ? 24 : 28, values = valueBytes(descriptors);
  const size = head + descriptors.length * 12 + values.length;
  const bytes = Buffer.alloc(size);
  bytes.write(kind, 0, "ascii"); bytes.write("0000", 4, "ascii"); bytes.writeUInt32LE(size, 8);
  bytes.writeUInt32LE(object, 12);
  if (kind === "IDOK") bytes.writeUInt32LE(typeInfo, 16);
  else { bytes.writeUInt32LE(parentFile, 16); bytes.writeUInt32LE(parentObject, 20); }
  bytes.writeUInt32LE(descriptors.length, head - 4);
  descriptors.forEach((descriptor, i) => {
    const at = head + i * 12;
    bytes.writeUInt32LE(descriptor.type, at);
    bytes.writeUInt32LE(descriptor.values?.length ?? 0, at + 4);
    bytes.writeUInt32LE(descriptor.name, at + 8);
  });
  values.copy(bytes, head + descriptors.length * 12);
  return bytes;
}
function database(records) {
  const body = Buffer.concat(records.flatMap(r => [r, Buffer.alloc((4 - r.length % 4) % 4)]));
  const header = Buffer.alloc(28);
  header.write("_DOK0000", 0, "ascii");
  header.writeUInt32LE(28, 8); header.writeUInt32LE(10, 12);
  header.writeUInt32LE(records.length, 16); header.writeUInt32LE(0x00191e74, 20);
  header.writeUInt32LE(28 + body.length, 24);
  return Buffer.concat([header, body]);
}

test("one database contributes its RDOK instances and WorldPQ bounds", () => {
  const P = STAGE_PLACEMENT_PROPERTIES;
  const stage = 0x50, other = 0x51;
  const bytes = database([
    record("IDOK", {object: stage, typeInfo: STAGE_OBJECT_TYPE, descriptors: [
      {type: 8, name: P.localMinMax, values: [-1, -2, -3, 1, 2, 3]}
    ]}),
    record("IDOK", {object: other, typeInfo: STAGE_OBJECT_TYPE, descriptors: []}),
    record("RDOK", {object: 0x70, parentFile: 0x12dc4a1d, parentObject: stage, descriptors: [
      {type: 8, name: P.position, values: [10, 20, 30]},
      {type: 8, name: P.quaternion, values: [0, 0, 0, 1]},
      {type: 8, name: P.scale, values: [2, 2, 2]}
    ]}),
    record("RDOK", {object: 0x71, parentFile: 0x12dc4a1d, parentObject: stage, descriptors: [
      {type: 8, name: P.position, values: [0, 0, 0]}
    ]})
  ]);
  const parsed = parseKidsobjdb(bytes, {compact: true});
  const scan = collectDatabasePlacement(parsed, {fileId: 0x12dc4a1d});
  assert.equal(scan.instances.length, 2);
  assert.equal(scan.truncated, false);
  assert.deepEqual(scan.bounds.get(parentKey(0x12dc4a1d, stage)), [-1, -2, -3, 1, 2, 3]);
  assert.equal(scan.bounds.get(parentKey(0x12dc4a1d, other)), null);
  const merged = mergePlacementScans([scan]);
  assert.equal(merged.instances, 2);
  const found = findParentInstances(merged.instancesByParent, {fileId: 0x12dc4a1d, object: stage});
  assert.equal(found.instances.length, 2);
  assert.equal(found.instances[0].missing.length, 0);
  assert.deepEqual(found.instances[1].missing, ["quaternion", "scale"]);
  const placement = buildStagePlacement({localMinMax: findObjectBounds(merged.boundsByObject,
    {fileId: 0x12dc4a1d, object: stage}).bounds, instances: found.instances});
  assert.equal(placement.placed, 2);
  // The first instance is the identity rotation at (10,20,30) with x2 scale:
  // its [-1,-2,-3] corner lands at (8,16,24).
  closeVector(placement.shapes[0].corners[0], [8, 16, 24]);
  // The second defaults to identity: the corner is the raw LocalMinMax corner.
  closeVector(placement.shapes[1].corners[0], [-1, -2, -3]);
});

// ---- Real corpus: read the private extraction in place, skip when absent ----
const CORPUS = "E:\\FateSR-Private-Extraction-f2daff3\\payloads";
function walk(dir, out = []) {
  for (const entry of readdirSync(dir, {withFileTypes: true})) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name.toLowerCase().endsWith(".kidsobjdb")) out.push(full);
  }
  return out;
}
test("real corpus: RDOK instances join their WorldPQ parents and transform finitely",
  {skip: !existsSync(CORPUS) ? "extraction not present" : false, timeout: 600000}, () => {
    const files = walk(CORPUS);
    assert.equal(files.length, 3775);
    let unitQuaternions = 0, quaternionRows = 0;
    const scans = [];
    for (const file of files) {
      const match = /_([0-9a-f]{8})\.kidsobjdb$/i.exec(basename(file));
      const fileId = match ? parseInt(match[1], 16) : null;
      const db = parseKidsobjdb(readFileSync(file), {compact: true});
      const scan = collectDatabasePlacement(db, {fileId});
      for (const instance of scan.instances) {
        if (instance.missing.includes("quaternion")) continue;
        quaternionRows++;
        if (Math.abs(Math.hypot(...instance.quaternion) - 1) < 1e-4) unitQuaternions++;
      }
      scans.push(scan);
    }
    const merged = mergePlacementScans(scans);
    // The probe's counts: 54,609 RDOK records, 43,546 parented to a WorldPQ.
    assert.equal(merged.instances, 54609);
    let worldpq = 0;
    for (const [key, rows] of merged.instancesByParent) if (merged.boundsByObject.has(key)) worldpq += rows.length;
    assert.equal(worldpq, 43546);
    // Every stored RDOK quaternion is unit length in the probe; the viewer may
    // only normalise, never invent a rotation.
    assert.equal(quaternionRows, 42896);
    assert.equal(unitQuaternions, 42896);
    // Transform the most populated parent that has bounds and check every box.
    let pick = null;
    for (const [key, rows] of merged.instancesByParent) {
      const bounds = merged.boundsByObject.get(key);
      if (!bounds || rows.length < 10) continue;
      if (!pick || rows.length > pick.rows.length) pick = {key, rows, bounds};
    }
    assert.ok(pick, "at least one WorldPQ parent with bounds and instances");
    const placement = buildStagePlacement({localMinMax: pick.bounds, instances: pick.rows});
    assert.equal(placement.placed, pick.rows.length);
    assert.equal(placement.invalid, 0);
    for (const shape of placement.shapes) {
      assert.ok(shape.corners.flat().every(Number.isFinite));
      assert.ok(shape.center.every(Number.isFinite));
    }
    // An identity instance reproduces its bounds translated by the position.
    const instance = pick.rows.find(row => !row.missing.length && row.quaternion[0] === 0 &&
      row.quaternion[1] === 0 && row.quaternion[2] === 0 && row.scale.every(x => x === 1));
    if (instance) {
      const box = transformBox(instance, pick.bounds);
      closeVector(box.center, pick.bounds.slice(0, 3).map((x, i) => (x + pick.bounds[i + 3]) / 2 + instance.position[i]), 1e-3);
    }
  });
