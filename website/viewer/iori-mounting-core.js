// SPDX-License-Identifier: GPL-3.0-only
// Iori Mounting Studio metadata and interaction state core. This module is
// deliberately independent of the viewer renderer, UI, filesystem and network.

export const IMS_SCHEMA = "benthic.iori-mounting/1";
export const IMS_EVIDENCE = "Artist-authored prototype metadata; identities, rig semantics, handedness, attachments and visual match are unverified.";
export const IMS_ATTRIBUTION = Object.freeze({
  neutral: Object.freeze({label: "Neutral", creator: "Benthic Systems", url: null}),
  np: Object.freeze({label: "NP", creator: "黑盒", url: "https://x.com/blackbox404"})
});
export const COORDINATE_CONTRACT = Object.freeze({
  source: "Blender XYZ", target: "viewer XYZ", basis: "x=blender_x,y=blender_z,z=-blender_y",
  matrix: Object.freeze([1,0,0,0, 0,0,1,0, 0,-1,0,0, 0,0,0,1])
});

export const IMS_LIMITS = Object.freeze({
  meshes: 108, vertices: 2_000_000, triangles: 2_000_000, geometryBytes: 64 * 1024 * 1024
});
const poseIds = Object.freeze(["pose-neutral", "pose-np"]);
const modelIds = Object.freeze(["model-iori-neutral", "model-iori-np"]);
const propIds = Object.freeze(["prop-a", "prop-b", "prop-c", "prop-d"]);
const finite = n => typeof n === "number" && Number.isFinite(n);
const vec = (v, n) => Array.isArray(v) && v.length === n && v.every(finite);
const fail = reason => ({ok: false, reason});
const clone = value => structuredClone(value);
const isNumericArray = value => Array.isArray(value) || ArrayBuffer.isView(value) && !(value instanceof DataView);

function freezeDeep(value, seen = new WeakSet()) {
  if (!value || typeof value !== "object" || seen.has(value)) return value;
  seen.add(value);
  for (const key of Reflect.ownKeys(value)) freezeDeep(value[key], seen);
  return Object.freeze(value);
}

// Canonicalize typed arrays to ordinary JSON arrays and object keys to a
// deterministic order. This copies caller data before it enters state.
function canonicalize(value, seen = new WeakSet()) {
  if (value === null || typeof value !== "object") return value;
  if (seen.has(value)) throw new TypeError("manifest must not contain cycles");
  seen.add(value);
  let result;
  if (ArrayBuffer.isView(value) && !(value instanceof DataView)) {
    result = Array.from(value, item => canonicalize(item, seen));
  } else if (Array.isArray(value)) {
    result = value.map(item => canonicalize(item, seen));
  } else {
    // A null prototype makes even hostile keys inert. Schema validation below
    // rejects unrecognized keys; this copy is still safe if called directly.
    result = Object.create(null);
    for (const key of Object.keys(value).sort()) {
      Object.defineProperty(result, key, {value:canonicalize(value[key], seen), enumerable:true, writable:true, configurable:true});
    }
  }
  seen.delete(value);
  return result;
}

function dataOnly(value, ancestors = new WeakSet()) {
  if (value === null || ["string", "boolean", "number"].includes(typeof value)) return true;
  if (typeof value !== "object" || ancestors.has(value)) return false;
  const proto = Object.getPrototypeOf(value);
  const array = Array.isArray(value);
  const numericView = ArrayBuffer.isView(value) && !(value instanceof DataView);
  const typedPrototypes = [Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array].map(Type => Type.prototype);
  if (array ? proto !== Array.prototype : numericView ? !typedPrototypes.includes(proto) : proto !== Object.prototype && proto !== null) return false;
  ancestors.add(value);
  const keys = Reflect.ownKeys(value);
  if (array) {
    if (keys.length !== value.length + 1 || !keys.includes("length")) return false;
    for (let i = 0; i < value.length; i++) if (!Object.hasOwn(value, String(i))) return false;
  }
  for (const key of keys) {
    if (typeof key !== "string") return false;
    if (array && key === "length") continue;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !Object.hasOwn(descriptor, "value") || !descriptor.enumerable) return false;
    if (!dataOnly(descriptor.value, ancestors)) return false;
  }
  ancestors.delete(value);
  return true;
}

function exactKeys(value, required, optional = []) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const keys = Reflect.ownKeys(value);
  return keys.every(key => typeof key === "string" && (required.includes(key) || optional.includes(key))) &&
    required.every(key => Object.hasOwn(value, key));
}

function manifestShapeValid(input) {
  if (!exactKeys(input, ["schema", "evidence", "evidenceClaims", "attribution", "coordinate", "dimensions", "poses"]) ||
      !exactKeys(input.attribution, ["neutral", "np"]) ||
      !exactKeys(input.attribution.neutral, ["label", "creator", "url"]) ||
      !exactKeys(input.attribution.np, ["label", "creator", "url"]) ||
      !exactKeys(input.coordinate, ["source", "target", "basis", "matrix"]) ||
      !exactKeys(input.dimensions, ["approximate", "units", "xyz", "note"]) || !Array.isArray(input.evidenceClaims) ||
      !Array.isArray(input.poses)) return false;
  for (const claim of input.evidenceClaims) {
    if (!claim || typeof claim !== "object" || Array.isArray(claim)) return false;
    const verified = claim.class === "verified";
    if (!exactKeys(claim, ["kind", "class", "detail"], verified ? ["evidenceRef", "value"] : [])) return false;
  }
  for (const pose of input.poses) {
    if (!exactKeys(pose, ["id", "label", "modelId", "visibleMeshCount", "meshes", "props"]) ||
        !Array.isArray(pose.meshes) || !Array.isArray(pose.props)) return false;
    for (const mesh of pose.meshes) {
      if (!exactKeys(mesh, ["id", "geometry"]) || !exactKeys(mesh.geometry, ["vertices", "triangles"])) return false;
    }
    for (const prop of pose.props) {
      if (!exactKeys(prop, ["id", "transform"]) ||
          !exactKeys(prop.transform, ["id", "parentBone", "localScale", "evaluatedScale", "matrix"])) return false;
    }
  }
  return true;
}

function canonicalNumberIdentity(value) {
  if (Object.is(value, -0)) return "-0";
  return JSON.stringify(value);
}

function canonicalJsonIdentity(value) {
  if (value === null) return "null";
  if (typeof value === "number") return canonicalNumberIdentity(value);
  if (typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (ArrayBuffer.isView(value) && !(value instanceof DataView)) return "[" + Array.from(value, canonicalJsonIdentity).join(",") + "]";
  if (Array.isArray(value)) return "[" + value.map(canonicalJsonIdentity).join(",") + "]";
  return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + canonicalJsonIdentity(value[key])).join(",") + "}";
}

function canonicalJson(value) {
  return JSON.stringify(canonicalize(value));
}

function syntheticBox() {
  return {vertices: [-.5,0,-.5, .5,0,-.5, .5,1,-.5, -.5,1,-.5,
    -.5,0,.5, .5,0,.5, .5,1,.5, -.5,1,.5],
  triangles: [0,1,2,0,2,3, 4,6,5,4,7,6, 0,4,5,0,5,1,
    1,5,6,1,6,2, 2,6,7,2,7,3, 3,7,4,3,4,0]};
}
const abstractGeometry = syntheticBox();

function transform(id, index) {
  return {id, parentBone: `artist-label-${id}`, localScale: [1,1,1], evaluatedScale: [1,1,1],
    matrix: [1,0,0,index*.15, 0,1,0,0, 0,0,1,0, 0,0,0,1]};
}

const seedClaims = Object.freeze([
  Object.freeze({kind:"artist_attribution", class:"declared", detail:"Attribution supplied in metadata; independently unverified."}),
  Object.freeze({kind:"coordinate_basis", class:"declared", detail:"Coordinate basis supplied in metadata."}),
  Object.freeze({kind:"dimensions", class:"accepted_approximate", detail:"Approximate sizing retained; units and numeric extents unavailable."}),
  Object.freeze({kind:"identity_and_rig_semantics", class:"unknown", detail:"Unresolved by the available evidence."})
]);

export const SYNTHETIC_MANIFEST = Object.freeze({schema: IMS_SCHEMA, evidence: IMS_EVIDENCE,
  evidenceClaims: seedClaims, attribution: IMS_ATTRIBUTION, coordinate: COORDINATE_CONTRACT,
  dimensions: {approximate: true, units: "unspecified", xyz: null,
    note: "Authored approximate sizing retained; exact numeric extents unavailable in this schema fixture."},
  poses: Object.freeze(poseIds.map((id, i) => Object.freeze({id, label: i ? "NP" : "Neutral",
    modelId: modelIds[i], visibleMeshCount: 54,
    meshes: Object.freeze(Array.from({length:54}, (_, j) => Object.freeze({id:`${modelIds[i]}-mesh-${j+1}`,
      geometry: abstractGeometry}))),
    props: Object.freeze(propIds.map((prop, j) => Object.freeze({id:prop, transform:transform(prop,j)})))})))});

function limitsFor(options) {
  const limits = {...IMS_LIMITS};
  for (const key of Object.keys(IMS_LIMITS)) if (options[key] !== undefined) limits[key] = options[key];
  return Object.keys(IMS_LIMITS).every(key => Number.isSafeInteger(limits[key]) && limits[key] >= 0 && limits[key] <= IMS_LIMITS[key]) ? limits : null;
}

function evidenceClaimsValid(claims) {
  if (!Array.isArray(claims)) return false;
  const seen = new Set();
  for (const claim of claims) {
    if (!claim || typeof claim.kind !== "string" || seen.has(claim.kind) || typeof claim.detail !== "string" || !claim.detail) return false;
    seen.add(claim.kind);
    if (["declared", "accepted_approximate", "unknown"].includes(claim.class)) continue;
    // Only hash and count records can be marked verified, and each must point
    // to a concrete evidence reference. Geometry or identity cannot be upgraded.
    if (claim.class !== "verified" || !["source_sha256", "reported_count"].includes(claim.kind) ||
        typeof claim.evidenceRef !== "string" || !claim.evidenceRef) return false;
    if (claim.kind === "source_sha256" && !/^[a-f0-9]{64}$/i.test(claim.value ?? "")) return false;
    if (claim.kind === "reported_count" && (!Number.isSafeInteger(claim.value) || claim.value < 0)) return false;
  }
  return true;
}

function validateManifestUnsafe(input, options = {}) {
  const limits = limitsFor(options);
  if (!limits) return fail("geometry limits must be non-negative safe integers");
  if (!input || typeof input !== "object" || Array.isArray(input)) return fail("manifest must be an object");
  if (!dataOnly(input)) return fail("manifest must contain only acyclic data properties, dense arrays and supported plain objects");
  if (!manifestShapeValid(input)) return fail("manifest contains missing or unsupported properties");
  if (input.schema !== IMS_SCHEMA) return fail("unknown schema or variant");
  if (typeof input.evidence !== "string" || !input.evidence || typeof input.dimensions.approximate !== "boolean" ||
      typeof input.dimensions.units !== "string" || typeof input.dimensions.note !== "string" ||
      (input.dimensions.xyz !== null && !vec(input.dimensions.xyz,3))) return fail("evidence and dimensions metadata are malformed");
  if (!evidenceClaimsValid(input.evidenceClaims)) return fail("evidence claims use an unsupported or unreferenced classification");
  if (!Array.isArray(input.poses) || input.poses.length !== 2) return fail("exactly two known pose entries are required");
  if (!input.coordinate || input.coordinate.basis !== COORDINATE_CONTRACT.basis ||
      !isNumericArray(input.coordinate.matrix) || input.coordinate.matrix.length !== 16 ||
      !input.coordinate.matrix.every(finite)) return fail("coordinate basis and finite 4x4 matrix are required");
  if (input.coordinate.matrix.some((v,i) => v !== COORDINATE_CONTRACT.matrix[i])) return fail("coordinate matrix does not match the declared basis");
  const poseSeen = new Set(), modelSeen = new Set();
  const total = {meshes:0, vertices:0, triangles:0, geometryBytes:0};
  for (let p = 0; p < input.poses.length; p++) {
    const pose = input.poses[p];
    if (!pose || pose.id !== poseIds[p] || poseSeen.has(pose.id)) return fail("unknown, duplicate, or reordered pose identity");
    poseSeen.add(pose.id);
    if (typeof pose.modelId !== "string" || pose.modelId !== modelIds[p] || modelSeen.has(pose.modelId)) return fail("unknown or duplicate model identity");
    modelSeen.add(pose.modelId);
    if (pose.visibleMeshCount !== 54 || !Array.isArray(pose.meshes) || pose.meshes.length !== pose.visibleMeshCount) return fail("visible mesh count must match 54 metadata entries");
    const meshSeen = new Set();
    for (const mesh of pose.meshes) {
      if (!mesh || typeof mesh.id !== "string" || meshSeen.has(mesh.id)) return fail("missing or duplicate mesh identity");
      meshSeen.add(mesh.id);
      const g = mesh.geometry;
      if (!g || !isNumericArray(g.vertices) || !isNumericArray(g.triangles)) return fail("geometry arrays must contain finite XYZ coordinates and integer triangle indices");
      if (!g.vertices.every(finite) || !g.triangles.every(Number.isSafeInteger)) return fail("geometry arrays must contain finite XYZ coordinates and integer triangle indices");
      if (g.vertices.length % 3 || g.triangles.length % 3) return fail("geometry counts are malformed or exceed limits");
      const vertexCount = g.vertices.length / 3, triangleCount = g.triangles.length / 3;
      if (!Number.isSafeInteger(vertexCount) || !Number.isSafeInteger(triangleCount) ||
          vertexCount > limits.vertices || triangleCount > limits.triangles ||
          vertexCount > Number.MAX_SAFE_INTEGER - total.vertices || triangleCount > Number.MAX_SAFE_INTEGER - total.triangles) return fail("geometry counts are malformed or exceed limits");
      if (g.triangles.some(index => index < 0 || index >= vertexCount)) return fail("triangle index is outside vertex bounds");
      const bytes = g.vertices.length * 8 + g.triangles.length * 8;
      if (![total.meshes + 1, total.vertices + vertexCount, total.triangles + triangleCount, total.geometryBytes + bytes].every(Number.isSafeInteger)) return fail("aggregate geometry counts overflow safe integer bounds");
      total.meshes++; total.vertices += vertexCount; total.triangles += triangleCount; total.geometryBytes += bytes;
      if (total.meshes > limits.meshes || total.vertices > limits.vertices || total.triangles > limits.triangles || total.geometryBytes > limits.geometryBytes) return fail("aggregate geometry limits exceeded");
    }
    if (!Array.isArray(pose.props) || pose.props.length !== propIds.length) return fail("exactly four paired prop transforms are required");
    const seen = new Set();
    for (let i = 0; i < pose.props.length; i++) {
      const prop = pose.props[i], tr = prop?.transform;
      if (!prop || prop.id !== propIds[i] || seen.has(prop.id)) return fail("unknown or duplicate prop identity");
      seen.add(prop.id);
      if (!tr || tr.id !== prop.id || typeof tr.parentBone !== "string" || !tr.parentBone ||
          !vec(tr.localScale,3) || !vec(tr.evaluatedScale,3) || !vec(tr.matrix,16)) return fail("prop transform requires identity, raw parent label, scales and finite matrix");
    }
  }
  return {ok:true, manifest:input, geometryTotal:total};
}

export function validateManifest(input, options = {}) {
  try { return validateManifestUnsafe(input, options); }
  catch { return fail("manifest could not be safely inspected"); }
}

export function fingerprintManifest(manifest, sourceSha256 = null) {
  if (!dataOnly(manifest)) throw new TypeError("manifest must contain only acyclic data properties, dense arrays and supported plain objects");
  const canonical = canonicalJsonIdentity(manifest);
  if (sourceSha256 !== null && !/^[a-f0-9]{64}$/i.test(sourceSha256)) throw new TypeError("source SHA-256 must be 64 hexadecimal characters");
  // The JSON identity is deterministic, not cryptographic. A supplied local
  // SHA-256 is retained as a separate bound source identifier, not recomputed.
  return sourceSha256 ? `source-sha256:${sourceSha256.toLowerCase()}|json:${canonical}` : `json:${canonical}`;
}

function makeState(fields) { return freezeDeep(fields); }

export function createStudioState(manifest = SYNTHETIC_MANIFEST, {sourceSha256 = null} = {}) {
  const valid = validateManifest(manifest);
  if (!valid.ok) throw new TypeError(valid.reason);
  const snapshot = canonicalize(manifest);
  return makeState({manifest:freezeDeep(snapshot), sourceFingerprint:fingerprintManifest(snapshot, sourceSha256), poseId:poseIds[0], mode:"model",
    xray:false, camera:{position:[0,0,4], target:[0,0,0], zoom:1}, mountedProps:propIds.slice(), revision:0});
}

export function importManifest(state, candidate, {sourceSha256 = null} = {}) {
  const checked = validateManifest(candidate);
  if (!checked.ok) return fail(checked.reason);
  let snapshot;
  try { snapshot = canonicalize(candidate); fingerprintManifest(snapshot, sourceSha256); }
  catch (error) { return fail(error instanceof Error ? error.message : "manifest could not be canonicalized"); }
  return {ok:true, state:makeState({...state, manifest:freezeDeep(snapshot), sourceFingerprint:fingerprintManifest(snapshot, sourceSha256),
    poseId:poseIds[0], revision:state.revision + 1})};
}

export function setStudioMode(state, mode) {
  if (mode !== "model" && mode !== "silhouette") return fail("unknown display mode");
  return {ok:true, state:makeState({...state, mode, revision:state.revision + 1})};
}
export function setXray(state, enabled) {
  if (typeof enabled !== "boolean") return fail("x-ray flag must be boolean");
  return {ok:true, state:makeState({...state, xray:enabled, revision:state.revision + 1})};
}
export function selectPose(state, poseId) {
  if (!poseIds.includes(poseId)) return fail("unknown pose identity");
  return {ok:true, state:makeState({...state, poseId, revision:state.revision + 1})};
}
export function selectMountedProps(state, ids) {
  if (!Array.isArray(ids) || ids.some(id => !propIds.includes(id)) || new Set(ids).size !== ids.length) return fail("mount selection contains unknown or duplicate prop identity");
  return {ok:true, state:makeState({...state, mountedProps:ids.slice(), revision:state.revision + 1})};
}
export function updateCamera(state, camera) {
  if (!camera || !vec(camera.position,3) || !vec(camera.target,3) || !finite(camera.zoom) || camera.zoom <= 0) return fail("invalid independent camera state");
  return {ok:true, state:makeState({...state, camera:clone(camera), revision:state.revision + 1})};
}
export function visibleProps(state) {
  const props = state.manifest.poses.find(p => p.id === state.poseId).props.filter(p => state.mountedProps.includes(p.id));
  return freezeDeep(clone(props));
}
export function isCharacterXray(state, objectKind) { return state.xray && objectKind === "character"; }

export function serializePreset(state) {
  return JSON.stringify({schema:IMS_SCHEMA, fingerprint:state.sourceFingerprint, poseId:state.poseId,
    mode:state.mode, xray:state.xray, camera:state.camera, mountedProps:state.mountedProps});
}
export function loadPreset(state, text) {
  let preset;
  try { preset = JSON.parse(text); } catch { return fail("preset is not valid JSON"); }
  if (!preset || preset.schema !== IMS_SCHEMA) return fail("unknown preset schema");
  if (preset.fingerprint !== state.sourceFingerprint) return fail("preset source fingerprint is stale or mismatched");
  if (!poseIds.includes(preset.poseId) || !["model","silhouette"].includes(preset.mode) || typeof preset.xray !== "boolean" ||
      !vec(preset.camera?.position,3) || !vec(preset.camera?.target,3) || !finite(preset.camera?.zoom) || preset.camera.zoom <= 0 ||
      !Array.isArray(preset.mountedProps) || preset.mountedProps.some(id => !propIds.includes(id)) || new Set(preset.mountedProps).size !== preset.mountedProps.length) return fail("preset contains missing or invalid local selections");
  return {ok:true, state:makeState({...state, poseId:preset.poseId, mode:preset.mode, xray:preset.xray,
    camera:clone(preset.camera), mountedProps:preset.mountedProps.slice(), revision:state.revision + 1})};
}

export const IMS_IDENTITIES = Object.freeze({poses:poseIds, models:modelIds, props:propIds});
