// SPDX-License-Identifier: GPL-3.0-only
// Invented geometry and IDs only. These establish no Iori correspondence.
import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {g1m, g1t} from "./fixtures.mjs";
import {CHAIN} from "../src/autolink.js";
import {APPROVED_SOURCE_PROFILES} from "../src/iori-approved-import.js";
import {createIoriAppearance, meshFingerprint} from "../src/iori-appearance.js";
import {buildReviewCandidate} from "../tools/iori-review-candidate.mjs";

const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const pin = (fileId, bytes) => ({fileId, sha256:sha(bytes)});
const square = [0,1,2,0,2,3];
const object = (id, type, props) => [id, [{object:id, type, props:new Map(props)}]];

// Two meshes per part, so a claim must be placed at a nonzero offset.
function part(id, i, triangles) {
  const positions = Float32Array.from({length:24}, (_, k) => (k*k%17)-5.25+i);
  return {id, kind:i === 0 ? "approved-body" : i === 5 ? "unassigned-prop" : "approved-prop",
    position:[0,0,0], scale:[1,1,1],
    meshRanges:[0,1].map(k => ({firstVertex:4*k, vertices:4, firstIndex:6*k, indices:6})),
    geometry:{positions, normals:new Float32Array(24).fill(.5), uvs:new Float32Array(16),
      indices:new Uint32Array([...triangles, ...triangles.map(n => n+4)])}};
}
async function fixture({profile = APPROVED_SOURCE_PROFILES[1], poseId = "pose-np",
  triangles = square, mapping = [0,1,2,3], model = {}} = {}) {
  const table = Buffer.alloc(8);
  table.writeUInt32LE(23,4);
  const bytes = new Map([[10,g1m({textureStages:1, ...model})], [11,table], [12,g1t()]]);
  const entries = ["g1m","ktid","g1t"].map((ext,i) => ({ext, fileId:(10+i).toString(16).padStart(8,"0"),
    file:{size:bytes.get(10+i).length}}));
  const parts = ["body","prop-a","prop-b","prop-c","prop-d","prop-unassigned"].map((id,i) => part(id,i,triangles));
  const ctx = {version:profile.version, folderGeneration:1, modelGeneration:1, autoLinkEnabled:true, indexComplete:true,
    scene:{kind:"approved-iori-scene/1", poseId, mode:"model", parts,
      attachmentSource:{meshSha256:profile.meshes, transformSha256:profile.transforms}},
    folder:{connected:true, complete:true, finished:true, indexing:false, entries:[entries[0],entries[2]], databases:[entries[1]]},
    objects:{skipped:0, truncated:false, objectsByHash:new Map([
      object(21, CHAIN.typeModel, [[CHAIN.modelData,[10]], [CHAIN.texturesState,[22]]]),
      object(22, CHAIN.typeTextures, [[CHAIN.bindTable,[11]]]),
      object(23, CHAIN.typeTextureStatic, [[CHAIN.texContext,[12]]])])}};
  const g = parts[0].geometry;
  const choice = {model:10, submesh:0, material:0, uvSet:0, stage:0, type:1, texture:12, entry:0, slice:0, sourceByVertex:mapping};
  const range = {part:"body", mesh:1, choices:[choice],
    posedHash:await meshFingerprint({positions:g.positions.slice(12), indices:new Uint32Array(triangles)})};
  const claim = {schema:"iori-correspondence/1", version:profile.version, meshes:profile.meshes,
    transforms:profile.transforms, poseId,
    models:[{...pin(10,bytes.get(10)), table:pin(11,table), textures:[pin(12,bytes.get(12))]}], ranges:[range]};
  const host = {current:() => ctx, readEntry:async e => bytes.get(parseInt(e.fileId,16))};
  const build = signal => buildReviewCandidate(Buffer.from(JSON.stringify(claim)), host, signal);
  return {ctx, bytes, claim, range, choice, host, build};
}
const rejects = async (f, reason) => assert.deepEqual(await f.build(), {ok:false, reason});

test("explicit exporter records become a map the unchanged Studio consumer links, for each profile and pose", async () => {
  for (const profile of APPROVED_SOURCE_PROFILES) for (const poseId of ["pose-neutral","pose-np"]) {
    const f = await fixture({profile, poseId, triangles:[1,3,0,1,0,2], mapping:[2,0,3,1]});
    const before = structuredClone(f.ctx.scene), built = await f.build();
    assert.equal(built.ok, true, built.reason);
    assert.deepEqual(f.ctx.scene, before);
    const {review, ...report} = built;
    assert.deepEqual(report, {ok:true, authority:"UNREVIEWED", ranges:1, ambiguous:0, unmapped:52});
    assert.deepEqual((await f.build()).review, review);
    const session = createIoriAppearance(f.host);
    assert.equal((await session.replace({review, reviewedSha256:sha(review)})).ok, true);
    const [row] = session.active.ranges;
    assert.deepEqual([row.firstVertex,row.firstIndex,row.status], [4,6,"linked"]);
    assert.deepEqual([...row.uvs], [1,1,0,0,0,1,1,0]);
    assert.equal(row.binding.texture, 12);
    session.close();
  }
});

test("missing or contradictory correspondence is refused, never repaired", async () => {
  const cases = [
    [f => delete f.choice.sourceByVertex, "invalid-claim"],
    [f => f.choice.sourceByVertex = null, "invalid-map"],
    [f => f.choice.sourceByVertex = [1,0,2,3], "topology"],
    [f => f.choice.sourceByVertex = [0,1,2,2], "correspondence"],
    [f => f.range.mesh = 0, "posed-hash"],
    [f => f.range.mesh = 2, "import-range"],
    [f => f.range.part = "prop-unassigned", "invalid-map"],
    [f => f.choice.submesh = 7, "source-identity"],
    [f => f.choice.material = 1, "source-identity"],
    [f => f.choice.uvSet = 1, "missing-uv"],
    [f => f.choice.stage = 1, "unresolved-stage"],
    [f => f.choice.confidence = "verified", "invalid-claim"],
    [f => f.claim.poseId = "pose-neutral", "profile-or-pose"],
    [f => f.ctx.scene.attachmentSource = undefined, "profile-or-pose"],
    [f => f.claim.models[0].sha256 = "0".repeat(64), "asset-hash"],
    [f => f.claim.models[0].textures.push(f.claim.models[0].textures[0]), "stale-texture-chain"],
    [f => f.ctx.objects.objectsByHash.delete(22), "missing-or-ambiguous-chain"],
    [f => f.ctx.indexComplete = false, "unavailable"]
  ];
  for (const [change, reason] of cases) {
    const f = await fixture();
    change(f);
    await rejects(f, reason);
  }
});

test("nothing is read unless auto-link is enabled and the object index is complete", async () => {
  const counted = async () => {
    const f = await fixture(), read = f.host.readEntry;
    f.reads = 0;
    f.host.readEntry = e => { f.reads++; return read(e); };
    return f;
  };
  const allowed = await counted(), built = await allowed.build();
  assert.equal(built.ok, true, built.reason);
  assert.ok(allowed.reads > 0);

  const changes = [["scene missing", ctx => delete ctx.scene]];
  for (const key of ["autoLinkEnabled","indexComplete"]) {
    changes.push([key+" missing", ctx => delete ctx[key]]);
    for (const value of [false, undefined, null, 1, "true"])
      changes.push([`${key} ${JSON.stringify(value)}`, ctx => ctx[key] = value]);
  }
  for (const [name, change] of changes) {
    const f = await counted();
    change(f.ctx);
    assert.deepEqual(await f.build(), {ok:false, reason:"unavailable"}, name);
    assert.equal(f.reads, 0, name);
  }
});

test("every ambiguous alternative is verified, not only the first", async () => {
  const f = await fixture();
  f.range.choices.push({...f.choice});
  const built = await f.build();
  assert.equal(built.ambiguous, 1);
  f.range.choices[1].sourceByVertex = [1,0,2,3];
  await rejects(f, "topology");
});

test("identical topology cannot prove which source submesh is right, so output stays unreviewed", async () => {
  const primitives = [{primitive:3,vertexStart:0,vertexCount:4,indexStart:0,indexCount:6}];
  const f = await fixture({model:{submeshes:[{primitives},{primitives}]}});
  for (const submesh of [0,1]) {
    f.choice.submesh = submesh;
    const built = await f.build();
    assert.equal(built.ok, true, built.reason);
    assert.equal(built.authority, "UNREVIEWED");
  }
});

test("a scene change or cancellation during a read returns no candidate", async () => {
  const f = await fixture(), read = f.host.readEntry;
  f.host.readEntry = async e => { f.ctx.modelGeneration++; return read(e); };
  await rejects(f, "stale");
  const g = await fixture(), controller = new AbortController(), original = g.host.readEntry;
  g.host.readEntry = async e => { controller.abort(); return original(e); };
  assert.deepEqual(await g.build(controller.signal), {ok:false, reason:"cancelled"});
});
