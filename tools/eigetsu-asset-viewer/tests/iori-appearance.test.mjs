// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
import {g1m, g1t} from "./fixtures.mjs";
import {parseG1M} from "../src/formats.js";
import {CHAIN} from "../src/autolink.js";
import {APPROVED_SOURCE_PROFILES} from "../src/iori-approved-import.js";
import {createIoriAppearance, meshFingerprint} from "../src/iori-appearance.js";
import {LINK_LIMITS, LinkError, localSources} from "../src/iori-appearance-source.js";

const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const pin = (fileId, bytes) => ({fileId, sha256:sha(bytes)});
const zero = "0".repeat(64);
const square = [0,1,2,0,2,3];
const override = (choice, visible = true) => ({part:"body", mesh:0, choice, visible});
function request(map, overrides = []) {
  const review = Buffer.from(JSON.stringify(map));
  // Test-only trust root. Production gets a separate pin from local review.
  return {review, reviewedSha256:sha(review), overrides};
}
function object(object, type, props) {
  return [object, [{object, type, props:new Map(props)}]];
}
function table(records) {
  const bytes = Buffer.alloc(records.length*8);
  records.forEach(([slot, id], i) => {
    bytes.writeUInt32LE(slot, i*8);
    bytes.writeUInt32LE(id, i*8+4);
  });
  return bytes;
}
function posed(v = 4, t = square) {
  return {positions:Float32Array.from({length:v*3}, (_, i) => (i*i%17)-5.25),
    normals:new Float32Array(v*3).fill(0.5), indices:new Uint32Array(t), uvs:new Float32Array(v*2)};
}
const positionHash = g => meshFingerprint({positions:g.positions, indices:g.indices});
async function fixture({model = {}, geometry = posed(), mapping = [0,1,2,3], texture = g1t(),
  profile = APPROVED_SOURCE_PROFILES[1], poseId = "pose-neutral", stage} = {}) {
  const raw = g1m({textureStages:1, ...model}), data = parseG1M(raw);
  const bytes = new Map([[10,raw], [11,table([[0,23]])], [12,texture]]);
  const entries = ["g1m","ktid","g1t"].map((ext,i) => ({
    fileId:(10+i).toString(16).padStart(8,"0"), ext, file:{size:bytes.get(10+i).length}
  }));
  const folder = {connected:true, complete:true, finished:true, indexing:false, entries:[entries[0],entries[2]], databases:[entries[1]]};
  const objects = {skipped:0, truncated:false, objectsByHash:new Map([
    object(21, CHAIN.typeModel, [[CHAIN.modelData,[10]], [CHAIN.texturesState,[22]]]),
    object(22, CHAIN.typeTextures, [[CHAIN.bindTable,[11]]]),
    object(23, CHAIN.typeTextureStatic, [[CHAIN.texContext,[12]]])
  ])};
  const scene = {kind:"approved-iori-scene/1", poseId, mode:"model",
    parts:["body","prop-a","prop-b","prop-c","prop-d","prop-unassigned"].map((id,i) => ({
      id, kind:i === 0 ? "approved-body" : i === 5 ? "unassigned-prop" : "approved-prop",
      geometry:i ? posed() : geometry, position:[i,1,2], scale:[1,2,3],
      world_matrix:[[1,0,0,2],[0,1,0,3],[0,0,1,4],[0,0,0,1]]
    }))};
  const ctx = {scene, version:profile.version, folderGeneration:1, modelGeneration:1, folder, objects,
    autoLinkEnabled:true, indexComplete:true};
  const choice = {model:10, submesh:0, sourceIndex:0, material:0, uvSet:0, stage:0, type:1, texture:12,
    entry:0, slice:0, sourceHash:await meshFingerprint(data.submeshes[0]), sourceByVertex:mapping};
  const range = {part:"body", mesh:0, firstVertex:0, vertices:geometry.positions.length/3, firstIndex:0,
    indices:geometry.indices.length, posedHash:await positionHash(geometry), choices:[choice]};
  const {version, meshes, transforms} = profile;
  const map = {schema:"iori-appearance/1", version, meshes, transforms, poseId,
    models:[{...pin(10,raw), table:pin(11,bytes.get(11)), textures:[pin(12,texture)]}], ranges:[range]};
  const reads = [];
  const host = {async read(entry) {
    assert.ok(entries.includes(entry));
    const id = parseInt(entry.fileId,16);
    reads.push(id);
    return bytes.get(id);
  }};
  const session = createIoriAppearance({current:() => ctx, readEntry:(...args) => host.read(...args), stage});
  const link = (overrides, signal) => session.replace(request(map, overrides), signal);
  return {scene, ctx, folder, entries, objects, bytes, reads, host, session, map, choice, range, link};
}
async function rejected(result, reason) {
  assert.deepEqual(await result, {ok:false, reason});
}

test("original transforms, pose buffers, charm and fallback survive a real local parse for each profile/pose", async () => {
  for (const profile of APPROVED_SOURCE_PROFILES) for (const poseId of ["pose-neutral","pose-np"]) {
    const f = await fixture({profile, poseId}), before = structuredClone(f.scene);
    assert.deepEqual(await f.link(), {ok:true, linked:1, bytes:96});
    assert.deepEqual(f.reads, [10,11,12]);
    const {ranges, fallback} = f.session.active, [row] = ranges;
    assert.equal(ranges.length, 1);
    assert.equal(fallback, "unchanged");
    assert.equal(row.status,"linked");
    assert.deepEqual([...row.uvs], [0,0,1,0,1,1,0,1]);
    assert.equal(row.binding.confidence, "unverified");
    assert.equal(row.binding.role.evidence,"Hypothesis");
    assert.equal(row.binding.sampler, "Approximation - Hypothesis");
    assert.deepEqual([...row.binding.image.rgba.slice(0,4)], [255,0,0,255]);
    row.uvs.fill(9);
    assert.deepEqual(f.scene,before);
    f.session.unlink();
    assert.equal(f.session.active,null);
  }
});

test("canonical hash is little endian, includes exact positions, face order and optional UV", async () => {
  const g = posed(), expected = Buffer.alloc(8+12*4+6*4+8*4);
  expected.writeUInt32LE(4,0); expected.writeUInt32LE(6,4);
  g.positions.forEach((x,i) => expected.writeFloatLE(x,8+i*4));
  g.indices.forEach((x,i) => expected.writeUInt32LE(x,56+i*4));
  assert.equal(await meshFingerprint(g), sha(expected));
  assert.notEqual(await positionHash(g), sha(expected));
  g.uvs[0] = Infinity;
  assert.throws(() => meshFingerprint(g), /nonfinite/);
});

test("only the pinned permutation recovers the source UV order", async () => {
  const f = await fixture({geometry:posed(4,[1,3,0,1,0,2]), mapping:[2,0,3,1]});
  assert.equal((await f.link()).ok,true);
  const old = f.session.active;
  assert.deepEqual([...old.ranges[0].uvs], [1,1,0,0,0,1,1,0]);
  f.choice.sourceByVertex = [0,1,2,3];
  await rejected(f.link(), "topology");
  assert.equal(f.session.active,old);
  for (const bad of [[1,1,2,3],[0,1,3,4],[0,1,null,3]]) {
    f.choice.sourceByVertex = bad;
    await rejected(f.link([override(0)]),"correspondence");
  }
});

test("split UV seam stays split even with coincident posed vertices, welded or reordered triangles fail", async () => {
  const geometry = posed(5,[0,1,2,4,2,3]);
  geometry.positions.set(geometry.positions.slice(0,3),12);
  const model = {positions:[[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0.75,0,0]], indices:[0,1,2,4,2,3]};
  const f = await fixture({geometry, model, mapping:[0,1,2,3,4]});
  assert.equal((await f.link()).ok,true);
  const uvs = f.session.active.ranges[0].uvs;
  assert.equal(uvs[0],0);
  assert.equal(uvs[8],0.75);
  await rejected((await fixture({model})).link(), "counts");
  await rejected((await fixture({geometry:posed(4,[0,1,2])})).link(), "counts");
  for (const indices of [[0,2,3,0,1,2],[0,2,1,0,2,3],[0,1,3,1,2,3]]) {
    await rejected((await fixture({model:{indices}})).link(), "topology");
  }
});

test("partial ranges in concatenated body and named prop use part-relative offsets with no charm selection", async () => {
  const f = await fixture(), g = f.scene.parts[0].geometry;
  const pair = posed(8,[...square,...square.map(i => i+4)]);
  pair.positions.set(g.positions,12);
  f.scene.parts[0].geometry = pair;
  f.map.ranges.push({...f.range, part:"prop-c"});
  Object.assign(f.range, {firstVertex:4, firstIndex:6, mesh:1});
  assert.equal((await f.link()).linked,2);
  const [body,prop] = f.session.active.ranges;
  assert.equal(body.firstIndex,6);
  assert.equal(body.binding.image,prop.binding.image);
  assert.equal(f.session.active.bytes,128);
  pair.indices[0] = 5;
  await rejected(f.link(),"cross-range");
  pair.indices[0] = 0;
  f.range.part = "prop-unassigned";
  await rejected(f.link(),"invalid-map");
  f.range.part = "body";
  f.map.ranges.push({...f.range,mesh:2});
  await rejected(f.link(),"overlap");
});

test("explicit alternate submesh and material selection, unlink and hidden state remain separate", async () => {
  const primitives = [{primitive:3,vertexStart:0,vertexCount:4,indexStart:0,indexCount:6}];
  const f = await fixture({model:{materials:[[0],[0]],submeshes:[{primitives},{materialIndex:1,primitives}]}});
  f.range.choices.push({...f.choice,submesh:1,sourceIndex:1,material:1,stage:1});
  await rejected(f.link(),"no-unambiguous-links");
  assert.deepEqual(f.reads,[]);
  assert.equal((await f.link([override(1,false)])).ok,true);
  const row = f.session.active.ranges[0];
  assert.equal(row.status,"manual");
  assert.equal(row.binding.submesh,1);
  assert.equal(row.binding.material,1);
  assert.equal(row.visible,false);
  assert.equal((await f.link([override(null)])).linked,0);
  assert.equal(f.session.active.ranges[0].status,"unlinked");
  assert.equal(f.session.active.ranges[0].binding,undefined);
  f.map.ranges.push({...f.range,part:"prop-a",choices:[f.choice]});
  assert.equal((await f.link()).linked,1);
  assert.equal(f.session.active.ranges[0].status,"ambiguous");
  assert.equal(f.session.active.ranges[0].uvs,undefined);
});

test("invalid or stale evidence never falls through to a guessed mesh, stage or UV", async () => {
  const cases = [
    [f => f.map.transforms = APPROVED_SOURCE_PROFILES[0].transforms,"profile-or-pose"],
    [f => f.map.poseId = "pose-np","profile-or-pose"],
    [f => f.map.models[0].path = "forbidden","invalid-map"],
    [f => f.map.models[0].fileId = "10","invalid-map"],
    [f => f.map.models[0].sha256 = zero,"asset-hash"],
    [f => f.map.models[0].textures[0].sha256 = zero,"asset-hash"],
    [f => f.choice.sourceHash = zero,"source-hash"],
    [f => f.range.posedHash = zero,"posed-hash"],
    [f => f.scene.parts[0].geometry.positions[0] += 1,"posed-hash"],
    [f => f.scene.parts[0].geometry.positions[0] = NaN,"invalid-scene"],
    [f => f.scene.parts[0].geometry.indices[0] = 99,"invalid-scene"],
    [f => f.choice.sourceIndex = 1,"source-identity"],
    [f => f.choice.material = 1,"source-identity"],
    [f => f.choice.uvSet = 1,"missing-uv"],
    [f => f.choice.stage = 1,"unresolved-stage"],
    [f => f.choice.entry = 1,"unresolved-stage"],
    [f => f.choice.slice = 1,"invalid-slice"],
    [f => delete f.choice.sourceByVertex,"invalid-map"]
  ];
  for (const [change,reason] of cases) {
    const f = await fixture(); change(f);
    await rejected(f.link(),reason);
    assert.equal(f.session.active,null);
  }
  const f = await fixture(), q = request(f.map);
  q.review[1] ^= 1;
  await rejected(f.session.replace(q),"unreviewed-map");
  assert.deepEqual(f.reads,[]);
});

test("missing, unsupported, shifted, duplicate or ambiguous texture evidence fails closed", async () => {
  const cases = [
    [f => f.folder.entries.pop(),"missing-asset"],
    [f => f.folder.entries.push({...f.entries[2]}),"duplicate-asset"],
    [f => f.objects.truncated = true,"incomplete-index"],
    [f => f.objects.objectsByHash.get(23)[0].props.get(CHAIN.texContext).push(13),"missing-or-ambiguous-chain"],
    [f => f.objects.objectsByHash.get(21).push(f.objects.objectsByHash.get(21)[0]),"missing-or-ambiguous-chain"],
    [f => { f.bytes.set(11,table([[0,23],[0,23]])); f.entries[1].file.size = 16; f.map.models[0].table = pin(11,f.bytes.get(11)); },"duplicate-slot"],
    [f => f.map.models[0].textures.push(pin(13,g1t())),"stale-texture-chain"]
  ];
  for (const [change,reason] of cases) {
    const f = await fixture(); change(f);
    await rejected(f.link([override(0)]),reason);
    assert.ok(!f.reads.includes(12));
  }
  await rejected((await fixture({texture:g1t({format:255})})).link(),"unresolved-stage");
  const f = await fixture({model:{textureStages:[0,0]}});
  await rejected(f.link(),"manual-stage-required");
  assert.equal((await f.link([override(0)])).ok,true);
  const unknown = await fixture({model:{stageTypes:[65535]}});
  unknown.choice.type = 65535;
  await rejected(unknown.link(),"manual-stage-required");
  assert.equal((await unknown.link([override(0)])).ok,true);
  assert.equal(unknown.session.active.ranges[0].binding.confidence,"unknown");
});

test("no read on disconnect, disabled autolink, unready index, pre-abort or oversized files", async () => {
  for (const change of [f => f.folder.connected = false, f => f.folder.finished = false,
    f => f.folder.indexing = true, f => f.ctx.autoLinkEnabled = false,
    f => f.folder.complete = false, f => f.ctx.indexComplete = false]) {
    const f = await fixture(); change(f);
    await rejected(f.link(),"unavailable");
    assert.deepEqual(f.reads,[]);
  }
  const f = await fixture();
  await rejected(f.link([], AbortSignal.abort()),"cancelled");
  await rejected(f.session.replace({review:new Uint8Array(LINK_LIMITS.review+1),reviewedSha256:zero}),
    "review-limit-or-pin");
  f.entries[0].file.size = LINK_LIMITS.file + 1;
  await rejected(f.link(),"input-limit");
  delete f.entries[0].file;
  f.entries[0].descriptor = {raw:1, packed:LINK_LIMITS.file+1};
  await rejected(f.link(),"input-limit");
  assert.deepEqual(f.reads,[]);
  const modules = await Promise.all(["iori-appearance","iori-appearance-source"].map(name =>
    readFile(new URL("../src/"+name+".js",import.meta.url),"utf8")));
  assert.doesNotMatch(modules.join(" "), /\b(fetch|XMLHttpRequest|WebSocket|showDirectoryPicker|localStorage|indexedDB|sendBeacon|import\s*\()\b/);
});

test("abort or generation change while reading drops late results and stops further reads", async () => {
  for (const change of [f => f.ctx.folderGeneration++, f => f.ctx.modelGeneration++,
    f => f.folder.connected = false, f => f.ctx.scene = structuredClone(f.scene),
    f => f.ctx.objects = structuredClone(f.objects), (_, controller) => controller.abort()]) {
    const f = await fixture(), controller = new AbortController();
    const read = f.host.read;
    f.host.read = async entry => { const bytes = await read(entry); change(f,controller); return bytes; };
    const result = await f.link([],controller.signal);
    await rejected(result,controller.signal.aborted ? "cancelled" : "stale");
    assert.deepEqual(f.reads,[10]);
    assert.equal(f.session.active,null);
  }
});

test("late stage disposes once, failed replacement preserves prior appearance and stale scope drops it", async () => {
  const gate = Promise.withResolvers(), waiting = Promise.withResolvers(), disposed = [];
  let next = 0;
  const f = await fixture({stage:async plan => {
    const id = ++next;
    if (id === 2) throw new Error("sensitive host diagnostic");
    if (id === 3) { waiting.resolve(); await gate.promise; }
    return {value:{id,plan},dispose:() => disposed.push(id)};
  }});
  await f.link();
  const previous = f.session.active;
  await rejected(f.link(),"local-load-or-stage-failed");
  assert.equal(f.session.active,previous);
  const late = f.link();
  await waiting.promise;
  const skipped = f.link(), final = f.link();
  await rejected(skipped,"cancelled");
  assert.equal(f.session.active,previous);
  gate.resolve();
  await rejected(late,"cancelled");
  assert.equal((await final).ok,true);
  assert.equal(f.session.active.id,4);
  assert.deepEqual(disposed,[3,1]);
  f.ctx.modelGeneration++;
  assert.equal(f.session.active,null);
  f.session.close(); f.session.close();
  assert.deepEqual(disposed,[3,1,4]);
  await rejected(f.link(),"cancelled");
});

test("114 repeated slots retain exact resolver order without duplicate container reads", async () => {
  const f = await fixture({model:{stageIndices:[113]}});
  const slots = Array.from({length:114}, (_, i) => [i,23]);
  f.bytes.set(11,table(slots.reverse()));
  f.entries[1].file.size = f.bytes.get(11).length;
  const model = f.map.models[0];
  model.table = pin(11, f.bytes.get(11));
  model.textures = Array(114).fill(model.textures[0]);
  assert.equal((await f.link()).ok,true);
  assert.equal(f.session.active.ranges[0].binding.containerOrdinal,113);
  assert.deepEqual(f.reads,[10,11,12]);
  f.bytes.get(11)[0] ^= 1;
  await rejected(f.link(),"asset-hash");
});

test("decoded appearance bytes are reserved before allocation, compressed images are owned slices", async () => {
  const large = await fixture({texture:g1t({widthExp:12,heightExp:12,blocks:Buffer.alloc(8*1024*1024)})});
  // A 4096x4096 RGBA reserve (64 MiB) plus UV bytes fits the 96 MiB limit
  // while no other view is retained.
  assert.equal((await large.link()).ok,true);
  assert.equal(large.session.active.bytes,4096*4096*4+4*2*4);
  // The retained view exhausts the combined budget: the next 64 MiB candidate
  // fails closed and the prior view stays active.
  await rejected(large.link(),"appearance-combined-limit");
  assert.ok(large.session.active);
  large.session.unlink();
  assert.equal(large.session.active,null);
  const small = await fixture({texture:g1t({format:0x5f,blocks:Buffer.alloc(16)})});
  assert.equal((await small.link()).ok,true);
  const {compressed} = small.session.active.ranges[0].binding.image;
  assert.equal(compressed.buffer.byteLength,16);
});

test("close during async staging prevents late presentation and releases both owned handles", async () => {
  const gate = Promise.withResolvers(), waiting = Promise.withResolvers(), disposed = [];
  let next = 0;
  const f = await fixture({stage:async (value, signal) => {
    const id = ++next;
    if (id === 2) { waiting.resolve(signal); await gate.promise; }
    return {value,dispose:() => disposed.push(id)};
  }});
  await f.link();
  const late = f.link(), signal = await waiting.promise;
  f.session.close();
  assert.equal(signal.aborted,true);
  assert.equal(f.session.active,null);
  gate.resolve();
  await rejected(late,"cancelled");
  assert.deepEqual(disposed,[1,2]);
});

test("a second model can supply a prop without changing the body, a bad prop invalidates the whole swap", async () => {
  const f = await fixture();
  const second = g1m({textureStages:1, uv1Offset:32});
  const source = parseG1M(second).submeshes[0];
  const entry = {ext:"g1m",fileId:"0000000d",descriptor:{raw:second.length,packed:second.length}};
  f.folder.entries.push(entry);
  f.entries.push(entry);
  f.bytes.set(13,second);
  f.objects.objectsByHash.set(...object(24,CHAIN.typeModel,[[CHAIN.modelData,[13]],[CHAIN.texturesState,[22]]]));
  f.map.models.push({...f.map.models[0], ...pin(13,second)});
  const alternate = {...f.choice,model:13,uvSet:1,
    sourceHash:await meshFingerprint({...source,uvs:source.uvs1})};
  f.map.ranges.push({...f.range,part:"prop-a",choices:[alternate]});
  assert.equal((await f.link()).linked,2);
  const old = f.session.active;
  assert.deepEqual(old.ranges[1].uvs,source.uvs1);
  assert.notDeepEqual(old.ranges[0].uvs,source.uvs1);
  assert.equal(f.reads.filter(id => id === 12).length,1);
  second[0] ^= 1;
  await rejected(f.link(),"asset-hash");
  assert.equal(f.session.active,old);
});

test("a partial index, wrong-length read or host error cannot install a candidate or leak diagnostics", async () => {
  const f = await fixture();
  await f.link();
  const old = f.session.active;
  f.host.read = async () => new Uint8Array(1);
  await rejected(f.link(),"invalid-local-read");
  f.host.read = async () => { throw new Error("private"); };
  await rejected(f.link(),"local-load-or-stage-failed");
  assert.equal(f.session.active,old);
  f.ctx.indexComplete = false;
  assert.equal(f.session.active,null);
});

test("reservation budget is exact-limit, fail-closed oversize and combined-aware", async () => {
  const f = await fixture();
  const live = () => {}, signal = new AbortController().signal;
  const bounded = localSources({folder:f.folder, objects:f.objects}, f.map.models,
    f.host.read, live, signal, 100);
  bounded.reserve(96);
  bounded.reserve(4); // Exactly 100: the boundary itself is accepted.
  assert.throws(() => bounded.reserve(1),
    e => e instanceof LinkError && e.message === "appearance-combined-limit");
  const full = localSources({folder:f.folder, objects:f.objects}, f.map.models,
    f.host.read, live, signal);
  full.reserve(LINK_LIMITS.appearance);
  assert.throws(() => full.reserve(1),
    e => e instanceof LinkError && e.message === "appearance-limit");
  assert.equal(bounded.bytes(), 100, "a rejected reservation must not enter the retained-byte count");
  assert.equal(full.bytes(), LINK_LIMITS.appearance, "the rejected byte is not retained");
});

test("combined budget rejects oversize candidates fail-closed and restores after unlink", async () => {
  const f = await fixture({texture:g1t({widthExp:12,heightExp:12,blocks:Buffer.alloc(8*1024*1024)})});
  assert.equal((await f.link()).ok,true);
  const prior = f.session.active;
  assert.equal(prior.bytes,4096*4096*4+4*2*4);
  // The retained 64 MiB view leaves about 33.5 MiB: an identical candidate
  // fails closed mid-plan without touching the prior view.
  await rejected(f.link(),"appearance-combined-limit");
  assert.equal(f.session.active,prior); // Negative control: prior view retained.
  const controller = new AbortController();
  const cancelled = f.link([],controller.signal);
  controller.abort();
  assert.deepEqual(await cancelled,{ok:false,reason:"cancelled"});
  assert.equal(f.session.active,prior); // Cancellation keeps the accounting.
  await rejected(f.link(),"appearance-combined-limit");
  f.session.unlink();
  assert.equal(f.session.active,null);
  assert.equal((await f.link()).ok,true); // Unlink restores the full budget.
  assert.equal(f.session.active.bytes,prior.bytes);
});

test("two pose switches swap handles with the combined budget reset by scope", async () => {
  const neutral = await fixture({poseId:"pose-neutral"});
  const np = await fixture({poseId:"pose-np"});
  const disposed = [];
  let ctx = neutral.ctx;
  const session = createIoriAppearance({current:() => ctx,
    readEntry:entry => (ctx === neutral.ctx ? neutral.host.read(entry) : np.host.read(entry)),
    stage:value => ({value, dispose:() => disposed.push(value)})});
  assert.equal((await session.replace(request(neutral.map))).ok,true);
  const first = session.active;
  ctx = np.ctx; // Pose switch invalidates the scope; the prior handle is released.
  assert.equal((await session.replace(request(np.map))).ok,true);
  const second = session.active;
  assert.notEqual(second,first);
  assert.equal(second.ranges[0].status,"linked");
  assert.deepEqual(disposed,[first]);
  session.close();
  assert.deepEqual(disposed,[first,second]);
});
