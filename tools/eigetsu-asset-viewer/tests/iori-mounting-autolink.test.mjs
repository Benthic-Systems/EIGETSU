// SPDX-License-Identifier: GPL-3.0-only
// Synthetic acceptance tests for the fail-closed automatic source resolver.
// Every geometry, file identity and chain here is invented; no game data.
import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {g1m, g1t} from "./fixtures.mjs";
import {CHAIN} from "../src/autolink.js";
import {APPROVED_SOURCE_PROFILES} from "../src/iori-approved-import.js";
import {LinkError} from "../src/iori-appearance-source.js";
import {resolveMountingSources, SOURCE_STATUSES} from "../src/iori-mounting-autolink.js";

const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const square = [0,1,2,0,2,3];
// Distinct topologies stand in for distinct meshes: the body fixture uses a
// different vertex count and corner stream than every prop fixture, exactly
// as real posed meshes differ from each other.
const BODY_INDICES = [0,1,2,0,2,3,2,3,4];
const CORNERS_B = [0,2,1,0,3,2];
const UNIT = [[0,0,0],[1,0,0],[1,1,0],[0,1,0]];
const OTHER = [[0,0,0],[2,0,0],[2,2,0],[0,2,0],[1,1,0]];
// The real approved scene stores Blender-world coordinates while G1M
// submeshes store game object-space coordinates. The fixtures mirror that:
// posed geometry goes through this deterministic world map, the G1M fixtures
// keep the raw source points. Only the corner stream carries identity.
const world = pts => pts.map(([x, y, z]) => [x*40+10, y*40+20, z*40+30]);
const file = id => ({fileId:id.toString(16).padStart(8,"0"), ext:null});

function posedGeometry(pts = UNIT, indices = square) {
  const flat = pts.flat();
  return {positions:Float32Array.from(flat), normals:new Float32Array(flat.length).fill(0.5),
    uvs:new Float32Array(flat.length/3*2), indices:Uint32Array.from(indices)};
}
function object(object, type, props) {
  return [object, [{object, type, props:new Map(props)}]];
}
const row = (id, type, props) => [{object:id, type, props:new Map(props)}];
function table(records) {
  const bytes = Buffer.alloc(records.length*8);
  records.forEach(([slot, id], i) => {
    bytes.writeUInt32LE(slot, i*8);
    bytes.writeUInt32LE(id, i*8+4);
  });
  return bytes;
}

// One invented folder: a primary G1M (id 10) behind Model 21 -> Textures 22 ->
// KTID 11 -> slot texture objects -> G1T files, plus any extra rows/files a
// case needs. prop-c carries the matchable range; body carries a non-matching
// range so the honest per-part status is observable by default.
function env({geometry = posedGeometry(world(UNIT)), model = {}, modelFiles = {},
  slots = [[0,23]], textureObjects = {}, textureFiles = {}, extraRows = [],
  profile = APPROVED_SOURCE_PROFILES[1], poseId = "pose-neutral"} = {}) {
  const raw = g1m({textureStages:1, ...model});
  const texFiles = Object.keys(textureFiles).length ? textureFiles : {12:g1t()};
  const texObjects = Object.keys(textureObjects).length ? textureObjects :
    Object.fromEntries(slots.map(([, hash]) => [hash, 12]));
  const bytes = new Map([[10,raw], [11,table(slots)]]);
  for (const [id, data] of Object.entries(texFiles)) bytes.set(Number(id), data);
  for (const [id, data] of Object.entries(modelFiles)) bytes.set(Number(id), data);
  const files = [{fileId:"0000000a", ext:"g1m"}, {fileId:"0000000b", ext:"ktid"},
    ...Object.keys(texFiles).map(Number).map(id => ({...file(id), ext:"g1t"})),
    ...Object.keys(modelFiles).map(Number).map(id => ({...file(id), ext:"g1m"}))];
  const withSize = entry => ({...entry, file:{size:bytes.get(parseInt(entry.fileId,16)).length}});
  const folder = {connected:true, complete:true, finished:true, indexing:false,
    entries:files.filter(entry => entry.ext !== "ktid").map(withSize),
    databases:files.filter(entry => entry.ext === "ktid").map(withSize)};
  const objects = {skipped:0, truncated:false, objectsByHash:new Map([
    object(21, CHAIN.typeModel, [[CHAIN.modelData,[10]], [CHAIN.texturesState,[22]]]),
    object(22, CHAIN.typeTextures, [[CHAIN.bindTable,[11]]]),
    ...slots.map(([slot, hash]) => object(hash, CHAIN.typeTextureStatic,
      [[CHAIN.texContext,[texObjects[hash]]]])),
    ...extraRows
  ])};
  const scene = {kind:"approved-iori-scene/1", poseId, mode:"model",
    parts:["body","prop-a","prop-b","prop-c","prop-d","prop-unassigned"].map((id,i) => ({
      id, kind:i === 0 ? "approved-body" : i === 5 ? "unassigned-prop" : "approved-prop",
      geometry:i === 3 ? geometry : posedGeometry(world(OTHER), BODY_INDICES),
      position:[i,1,2], scale:[1,2,3],
      meshRanges:i === 0 ? [{firstVertex:0, vertices:5, firstIndex:0, indices:9}]
        : i === 3 ? [{firstVertex:0, vertices:4, firstIndex:0, indices:6}] : [],
      world_matrix:[[1,0,0,2],[0,1,0,3],[0,0,1,4],[0,0,0,1]]
    }))};
  const ctx = {scene, version:profile.version, folderGeneration:1, modelGeneration:1,
    folder, objects, autoLinkEnabled:true, indexComplete:true};
  const readEntry = async entry => bytes.get(parseInt(entry.fileId,16));
  const resolve = options => resolveMountingSources({scene, version:profile.version, folder,
    objects, readEntry, ...options});
  return {bytes, scene, ctx, folder, objects, readEntry, profile, poseId, resolve};
}
const statusOf = (result, part) => result.statuses.find(row => row.part === part);

test("unique topology and complete chain require source-to-pose correspondence for every profile and pose", async () => {
  for (const profile of APPROVED_SOURCE_PROFILES) for (const poseId of ["pose-neutral","pose-np"]) {
    const f = env({profile, poseId});
    const result = await f.resolve();
    assert.equal(result.ok, true);
    assert.equal(result.authority, "UNREVIEWED-candidate-diagnostics");
    assert.equal("digest" in result, false);
    assert.deepEqual(result.statuses.map(row => [row.part, row.status]),
      [["body","no-exact-match"], ["prop-c","correspondence-required"]]);
    assert.ok(SOURCE_STATUSES.includes("correspondence-required"));
    assert.equal(result.map, null);
    assert.equal(result.linked, 0);
    assert.equal(result.scanned.parsed, 1);
  }
});

test("byte-identical duplicate geometry stays ambiguous without identity evidence", async () => {
  // Two distinct files carrying the same verified geometry: exactly the
  // guard long/short situation. Byte equality alone never links either.
  const twin = g1m({textureStages:1});
  const f = env({modelFiles:{13:twin}, extraRows:[object(30, CHAIN.typeModel,
    [[CHAIN.modelData,[13]], [CHAIN.texturesState,[22]]])]});
  const result = await f.resolve();
  assert.equal(result.ok, true);
  assert.equal(result.map, null);
  assert.equal(result.linked, 0);
  const row = statusOf(result, "prop-c");
  assert.equal(row.status, "ambiguous-source");
  assert.deepEqual(row.matches, ["0x0000000a","0x0000000d"]);
  assert.equal(statusOf(result, "body").status, "no-exact-match");
});

test("two index rows referencing one G1M stay ambiguous-model", async () => {
  const f = env({extraRows:[object(30, CHAIN.typeModel,
    [[CHAIN.modelData,[10]], [CHAIN.texturesState,[22]]])]});
  const result = await f.resolve();
  assert.equal(result.map, null);
  const row = statusOf(result, "prop-c");
  assert.equal(row.status, "ambiguous-model");
});

test("candidate cap prevents a partial scan from claiming source uniqueness", async () => {
  const f = env({modelFiles:{13:g1m({positions:OTHER, indices:BODY_INDICES})},
    extraRows:[object(30, CHAIN.typeModel,
      [[CHAIN.modelData,[13]], [CHAIN.texturesState,[22]]])]});
  const result = await f.resolve({limits:{candidates:1}});
  const row = statusOf(result, "prop-c");
  assert.equal(result.ok, true);
  assert.equal(result.scanned.capped, true);
  assert.equal(row.status, "candidate-limit");
});

test("incomplete local chains fail closed per range, not per folder", async () => {
  {
    const f = env();
    f.folder.databases = []; // the KTID entry is gone
    const result = await f.resolve();
    assert.equal(result.ok, true);
    assert.equal(statusOf(result, "prop-c").status, "chain-unresolved");
    assert.equal(result.map, null);
  }
  {
    const f = env();
    f.objects.objectsByHash.delete(23); // slot texture object missing
    const result = await f.resolve();
    assert.equal(statusOf(result, "prop-c").status, "chain-unresolved");
  }
  {
    const f = env();
    f.bytes.set(12, Buffer.alloc(52)); // same length, unparseable G1T
    const result = await f.resolve();
    assert.equal(statusOf(result, "prop-c").status, "chain-unresolved");
  }
  {
    const f = env({slots:[[0,23],[0,24]], textureObjects:{23:12,24:12}});
    const result = await f.resolve();
    assert.equal(statusOf(result, "prop-c").status, "chain-unresolved");
  }
  {
    const f = env();
    f.bytes.set(12, Buffer.alloc(40)); // length mismatch with the indexed size
    const result = await f.resolve();
    assert.equal(statusOf(result, "prop-c").status, "chain-unresolved");
  }
});
test("UV layer ambiguity, missing UV and material/stage ambiguity fail closed", async () => {
  {
    const f = env({model:{uv1Offset:32}}); // two UV layers: no verified choice
    const result = await f.resolve();
    assert.equal(statusOf(result, "prop-c").status, "ambiguous-uv");
  }
  {
    const f = env({model:{textureStages:[0], stageTypes:[2]}}); // no type-1 stage
    const result = await f.resolve();
    assert.equal(statusOf(result, "prop-c").status, "ambiguous-stage");
  }
  {
    // One material with two assigned type-1 stages: both are plausible and
    // nothing verified chooses between them.
    const f = env({model:{textureStages:[0,1], stageTypes:[1,1]},
      slots:[[0,23],[1,23]], textureObjects:{23:12}});
    const result = await f.resolve();
    assert.equal(statusOf(result, "prop-c").status, "ambiguous-stage");
  }
  {
    const f = env({model:{textureStages:0}}); // no material stages at all
    const result = await f.resolve();
    assert.equal(statusOf(result, "prop-c").status, "no-material");
  }
});

test("a multi-slice G1T entry is never silently reduced to one slice", async () => {
  const f = env({textureFiles:{12:g1t({system:1, blocks:Buffer.alloc(16)})}});
  const result = await f.resolve();
  const row = statusOf(result, "prop-c");
  assert.equal(row.status, "ambiguous-slice");
  assert.match(row.detail, /slices/);
});

test("corner order differences do not match; topology candidates still need correspondence", async () => {
  // Posed and source positions may use different spaces. A matching corner
  // stream identifies only a candidate; it never proves vertex identity.
  const candidate = env();
  assert.equal(statusOf(await candidate.resolve(), "prop-c").status, "correspondence-required");
  // A reordered corner stream is not even a topology candidate.
  const reordered = env({geometry:posedGeometry(world(UNIT), [0,2,1,0,3,2])});
  assert.equal(statusOf(await reordered.resolve(), "prop-c").status, "no-exact-match");
  // A truncated corner stream (count mismatch) never matches either.
  const truncated = env();
  truncated.scene.parts[3].meshRanges = [{firstVertex:0, vertices:3, firstIndex:0, indices:3}];
  assert.equal(statusOf(await truncated.resolve(), "prop-c").status, "no-exact-match");
});

test("abort cancels and a stale host aborts the whole run", async () => {
  const f = env();
  const controller = new AbortController();
  controller.abort();
  assert.deepEqual(await f.resolve({signal:controller.signal}), {ok:false, reason:"cancelled"});
  assert.deepEqual(await f.resolve({live:() => { throw new LinkError("stale"); }}),
    {ok:false, reason:"stale"});
});

test("host gates fail closed with fixed reasons", async () => {
  const f = env();
  assert.deepEqual(await f.resolve({version:"no-such-profile"}), {ok:false, reason:"profile-or-pose"});
  f.folder.connected = false;
  assert.deepEqual(await f.resolve(), {ok:false, reason:"unavailable"});
  f.folder.connected = true;
  f.objects.truncated = true;
  assert.deepEqual(await f.resolve(), {ok:false, reason:"incomplete-index"});
  f.objects.truncated = false;
  f.scene.parts[0].meshRanges = undefined;
  assert.deepEqual(await f.resolve(), {ok:false, reason:"import-range"});
});

test("multiple topology candidates remain unapplied without correspondence", async () => {
  const RAW_B = [[3,0,0],[4,0,0],[4,1,0],[3,1,0]];
  const sceneA = posedGeometry(world(UNIT)), sceneB = posedGeometry(world(RAW_B), CORNERS_B);
  const f = env({geometry:sceneA, modelFiles:{}});
  f.bytes.set(14, g1m({textureStages:1, positions:RAW_B, indices:CORNERS_B}));
  f.objects.objectsByHash.set(31, row(31, CHAIN.typeModel,
    [[CHAIN.modelData,[14]], [CHAIN.texturesState,[22]]]));
  f.folder.entries.push({...file(14), ext:"g1m", file:{size:f.bytes.get(14).length}});
  f.scene.parts[0].geometry = {positions:Float32Array.from([...sceneA.positions, ...sceneB.positions]),
    normals:new Float32Array(24).fill(0.5), uvs:new Float32Array(16),
    indices:Uint32Array.from([...square, ...CORNERS_B.map(i => i + 4)])};
  f.scene.parts[0].meshRanges = [{firstVertex:0, vertices:4, firstIndex:0, indices:6},
    {firstVertex:4, vertices:4, firstIndex:6, indices:6}];
  const result = await f.resolve();
  assert.equal(result.map, null);
  assert.equal(result.linked, 0);
  assert.deepEqual(result.statuses.map(row => [row.part, row.mesh, row.status]),
    [["body",0,"correspondence-required"], ["body",1,"correspondence-required"],
      ["prop-c",0,"correspondence-required"]]);
});

test("shared range chains read and parse each local asset only once per scan", async () => {
  const f = env();
  f.scene.parts[3].meshRanges = [
    {firstVertex:0, vertices:4, firstIndex:0, indices:6},
    {firstVertex:0, vertices:4, firstIndex:0, indices:6}
  ];
  const counts = new Map();
  const readEntry = async entry => {
    const id = parseInt(entry.fileId, 16);
    counts.set(id, (counts.get(id) ?? 0) + 1);
    return f.bytes.get(id);
  };
  const result = await f.resolve({readEntry});
  assert.equal(result.ok, true);
  assert.deepEqual(result.statuses.filter(row => row.part === "prop-c").map(row => row.status),
    ["correspondence-required", "correspondence-required"]);
  assert.deepEqual([...counts.entries()].sort((a,b) => a[0]-b[0]), [[10,1], [11,1], [12,1]]);
});
// __PART4__
