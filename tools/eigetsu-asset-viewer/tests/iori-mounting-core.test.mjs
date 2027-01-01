// SPDX-License-Identifier: GPL-3.0-only
// Iori Mounting Studio pure state/metadata contract tests. All geometry is a
// generated abstract box fixture; no authored prototype or corpus data is read.
import test from "node:test";
import assert from "node:assert/strict";
import {
  IMS_SCHEMA, IMS_EVIDENCE, IMS_ATTRIBUTION, COORDINATE_CONTRACT, IMS_LIMITS, SYNTHETIC_MANIFEST,
  IMS_IDENTITIES, validateManifest, createStudioState, importManifest, setStudioMode,
  setXray, selectPose, selectMountedProps, updateCamera, visibleProps,
  isCharacterXray, serializePreset, loadPreset, fingerprintManifest
} from "../src/iori-mounting-core.js";

const copy = () => structuredClone(SYNTHETIC_MANIFEST);

test("metadata seed is synthetic and has the two artist-labeled entries and contract counts", () => {
  assert.equal(SYNTHETIC_MANIFEST.schema, IMS_SCHEMA);
  assert.equal(SYNTHETIC_MANIFEST.evidence, IMS_EVIDENCE);
  assert.deepEqual(IMS_IDENTITIES.poses, ["pose-neutral", "pose-np"]);
  assert.deepEqual(SYNTHETIC_MANIFEST.poses.map(p => p.modelId), IMS_IDENTITIES.models);
  assert.deepEqual(SYNTHETIC_MANIFEST.poses.map(p => [p.visibleMeshCount,p.meshes.length,p.props.length]), [[54,54,4],[54,54,4]]);
  assert.deepEqual(SYNTHETIC_MANIFEST.dimensions,{approximate:true,units:"unspecified",xyz:null,
    note:"Authored approximate sizing retained; exact numeric extents unavailable in this schema fixture."});
  assert.equal(IMS_ATTRIBUTION.neutral.creator,"Benthic Systems");
  assert.deepEqual(IMS_ATTRIBUTION.np,{label:"NP",creator:"黑盒",url:"https://x.com/blackbox404"});
  assert.deepEqual(COORDINATE_CONTRACT.matrix,[1,0,0,0,0,0,1,0,0,-1,0,0,0,0,0,1]);
  assert.equal(validateManifest(SYNTHETIC_MANIFEST).ok,true);
});

test("validates finite flattened XYZ geometry and rejects malformed counts or out-of-range indices", () => {
  const bad = copy(); bad.poses[0].meshes[0].geometry.vertices[0] = Infinity;
  assert.match(validateManifest(bad).reason,/finite XYZ/);
  const partial = copy(); partial.poses[0].meshes[0].geometry.vertices.pop();
  assert.match(validateManifest(partial).reason,/counts are malformed/);
  const index = copy(); index.poses[1].meshes[2].geometry.triangles[0] = 8;
  assert.match(validateManifest(index).reason,/outside vertex bounds/);
  const count = copy(); count.poses[0].visibleMeshCount = 53;
  assert.match(validateManifest(count).reason,/visible mesh count/);
});

test("rejects unknown variants, identities, duplicate IDs, invalid matrix and incomplete transforms", () => {
  const unknown = copy(); unknown.schema = "other"; assert.match(validateManifest(unknown).reason,/unknown schema/);
  const missing = copy(); missing.poses.pop(); assert.match(validateManifest(missing).reason,/exactly two/);
  const variant = copy(); variant.poses[1].id = "pose-other"; assert.match(validateManifest(variant).reason,/unknown, duplicate/);
  const duplicate = copy(); duplicate.poses[0].meshes[1].id = duplicate.poses[0].meshes[0].id;
  assert.match(validateManifest(duplicate).reason,/duplicate mesh/);
  const matrix = copy(); matrix.coordinate.matrix[0] = 2; assert.match(validateManifest(matrix).reason,/does not match/);
  const transform = copy(); delete transform.poses[0].props[0].transform.parentBone;
  assert.match(validateManifest(transform).reason,/unsupported properties/);
});

test("failed import is atomic and valid import establishes a new source fingerprint", () => {
  const state = createStudioState();
  const before = JSON.stringify(state);
  const bad = copy(); bad.poses[0].modelId = "unknown-model";
  assert.equal(importManifest(state,bad).ok,false);
  assert.equal(JSON.stringify(state),before);
  const next = copy(); next.poses[0].props[0].transform.matrix[3] = 9;
  const accepted = importManifest(state,next);
  assert.equal(accepted.ok,true);
  assert.notEqual(accepted.state.sourceFingerprint,state.sourceFingerprint);
});

test("state owns a deeply immutable canonical snapshot and presets cannot go stale after caller mutation", () => {
  const candidate = copy();
  candidate.poses[0].meshes[0].geometry.vertices = new Float32Array(candidate.poses[0].meshes[0].geometry.vertices);
  candidate.coordinate.matrix = new Int32Array(candidate.coordinate.matrix);
  const state = createStudioState(candidate);
  const saved = serializePreset(state);
  candidate.poses[0].meshes[0].geometry.vertices[0] = 999;
  candidate.poses[0].props[0].transform.matrix[3] = 999;
  assert.equal(state.manifest.poses[0].meshes[0].geometry.vertices[0], -.5);
  assert.equal(Object.isFrozen(state), true);
  assert.equal(Object.isFrozen(state.manifest.poses[0].meshes[0].geometry.vertices), true);
  assert.equal(loadPreset(state,saved).ok,true);
  const visible = visibleProps(state);
  assert.equal(Object.isFrozen(visible), true);
  assert.equal(Object.isFrozen(visible[0].transform.matrix), true);
  assert.match(state.sourceFingerprint,/^json:/);
  assert.equal(createStudioState(copy(),{sourceSha256:"a".repeat(64)}).sourceFingerprint.startsWith(`source-sha256:${"a".repeat(64)}|json:`),true);
});

test("aggregate geometry caps accept exact totals and reject one over across both poses", () => {
  const exact = validateManifest(SYNTHETIC_MANIFEST,{
    meshes:IMS_LIMITS.meshes, vertices:864, triangles:1296, geometryBytes:51840
  });
  assert.equal(exact.ok,true);
  assert.deepEqual(exact.geometryTotal,{meshes:108,vertices:864,triangles:1296,geometryBytes:51840});
  for (const limits of [
    {meshes:107,vertices:864,triangles:1296,geometryBytes:51840},
    {meshes:108,vertices:863,triangles:1296,geometryBytes:51840},
    {meshes:108,vertices:864,triangles:1295,geometryBytes:51840},
    {meshes:108,vertices:864,triangles:1296,geometryBytes:51839}
  ]) assert.match(validateManifest(SYNTHETIC_MANIFEST,limits).reason,/aggregate geometry limits/);
});

test("evidence classes reject unsupported verified claims and require references for hash or count", () => {
  const unsupported = copy();
  unsupported.evidenceClaims.push({kind:"visual_match",class:"verified",detail:"looks right",evidenceRef:"capture-1"});
  assert.match(validateManifest(unsupported).reason,/unsupported or unreferenced/);
  const noRef = copy();
  noRef.evidenceClaims.push({kind:"source_sha256",class:"verified",value:"b".repeat(64),detail:"tested"});
  assert.match(validateManifest(noRef).reason,/unsupported or unreferenced/);
  const hash = copy();
  hash.evidenceClaims.push({kind:"source_sha256",class:"verified",value:"b".repeat(64),evidenceRef:"fixture-sha256",detail:"source file hash tested"});
  assert.equal(validateManifest(hash).ok,true);
});

test("rejects unknown own keys at every schema level, including a parsed own __proto__ key", () => {
  const top = JSON.parse(JSON.stringify(SYNTHETIC_MANIFEST));
  top.extra = true;
  assert.equal(validateManifest(top).ok,false);
  const nested = copy(); nested.poses[0].meshes[0].geometry.extra = 1;
  assert.equal(validateManifest(nested).ok,false);
  const hostile = JSON.parse(JSON.stringify(SYNTHETIC_MANIFEST));
  Object.defineProperty(hostile.coordinate, "__proto__", {value:{polluted:true}, enumerable:true});
  assert.equal(validateManifest(hostile).ok,false);
  assert.equal(Object.prototype.polluted,undefined);
});

test("rejects accessors, exotic prototypes, sparse arrays, cycles and non-finite JSON numbers before copying", () => {
  const accessor = copy();
  Object.defineProperty(accessor.poses[0], "label", {get(){throw Error("must not run");}, enumerable:true});
  assert.equal(validateManifest(accessor).ok,false);
  const exotic = copy(); exotic.dimensions = Object.assign(Object.create({inherited:true}), exotic.dimensions);
  assert.equal(validateManifest(exotic).ok,false);
  const sparse = copy(); delete sparse.coordinate.matrix[2];
  assert.equal(validateManifest(sparse).ok,false);
  const cycle = copy(); cycle.dimensions.note = "ok"; cycle.unexpected = cycle;
  assert.equal(validateManifest(cycle).ok,false);
  const numeric = copy(); numeric.poses[0].props[0].transform.matrix[3] = Infinity;
  assert.equal(validateManifest(numeric).ok,false);
});

test("canonical JSON identity preserves negative zero and keeps source SHA-256 distinct", () => {
  const negativeZero = copy(), positiveZero = copy();
  negativeZero.poses[0].props[0].transform.matrix[3] = -0;
  positiveZero.poses[0].props[0].transform.matrix[3] = 0;
  assert.notEqual(fingerprintManifest(negativeZero),fingerprintManifest(positiveZero));
  const digest = "a".repeat(64);
  assert.match(fingerprintManifest(negativeZero,digest),new RegExp(`^source-sha256:${digest}\\|json:`));
  assert.throws(()=>fingerprintManifest(negativeZero,"z".repeat(64)),/source SHA-256/);
});

test("mode, pose and x-ray changes preserve geometry and mount selections; props stay outside x-ray", () => {
  let state = createStudioState();
  state = selectMountedProps(state,["prop-b","prop-d"]).state;
  const geometry = state.manifest.poses.map(p => p.meshes);
  state = setStudioMode(state,"silhouette").state;
  assert.equal(state.mode,"silhouette"); assert.equal(state.poseId,"pose-neutral");
  state = selectPose(state,"pose-np").state;
  assert.deepEqual(state.mountedProps,["prop-b","prop-d"]);
  assert.equal(visibleProps(state).length,2);
  state = setXray(state,true).state;
  assert.equal(isCharacterXray(state,"character"),true);
  assert.equal(isCharacterXray(state,"prop"),false);
  assert.equal(isCharacterXray(state,"unknown"),false);
  assert.equal(state.manifest.poses[0].meshes,geometry[0]);
  assert.equal(state.manifest.poses[1].meshes,geometry[1]);
  assert.equal(setStudioMode(state,"wireframe").ok,false);
});

test("camera state is independent and validates finite positive zoom", () => {
  const initial = createStudioState();
  const changed = updateCamera(initial,{position:[2,3,4],target:[0,1,0],zoom:2});
  assert.equal(changed.ok,true);
  assert.deepEqual(initial.camera,{position:[0,0,4],target:[0,0,0],zoom:1});
  assert.deepEqual(changed.state.camera,{position:[2,3,4],target:[0,1,0],zoom:2});
  assert.equal(updateCamera(initial,{position:[NaN,0,0],target:[0,0,0],zoom:1}).ok,false);
  assert.equal(updateCamera(initial,{position:[0,0,0],target:[0,0,0],zoom:0}).ok,false);
});

test("preset roundtrip is local JSON and stale, missing or malformed selections roll back", () => {
  let state = createStudioState();
  state = selectMountedProps(state,["prop-c"]).state;
  state = setXray(state,true).state;
  state = selectPose(state,"pose-np").state;
  state = updateCamera(state,{position:[1,2,3],target:[0,0,0],zoom:1.4}).state;
  const saved = serializePreset(state);
  let loaded = createStudioState();
  const accepted = loadPreset(loaded,saved);
  assert.equal(accepted.ok,true);
  assert.equal(serializePreset(accepted.state),saved);
  const before = JSON.stringify(loaded);
  assert.equal(loadPreset(loaded,"{").ok,false);
  assert.equal(JSON.stringify(loaded),before);
  const stale = JSON.parse(saved); stale.fingerprint = "old-source";
  assert.match(loadPreset(loaded,JSON.stringify(stale)).reason,/stale or mismatched/);
  const missing = JSON.parse(saved); missing.mountedProps = ["removed-prop"];
  assert.match(loadPreset(loaded,JSON.stringify(missing)).reason,/missing or invalid/);
  assert.equal(JSON.stringify(loaded),before);
});

test("import boundary has no file, fetch, worker or network behavior", async () => {
  const source = await import("node:fs/promises").then(fs => fs.readFile(new URL("../src/iori-mounting-core.js",import.meta.url),"utf8"));
  assert.doesNotMatch(source,/\b(fetch|XMLHttpRequest|WebSocket|indexedDB|localStorage|readFileSync|writeFileSync)\b/);
});
