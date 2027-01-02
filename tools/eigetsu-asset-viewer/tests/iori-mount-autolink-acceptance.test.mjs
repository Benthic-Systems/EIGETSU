// SPDX-License-Identifier: GPL-3.0-only
// Synthetic acceptance contract and negative controls for EIGETSU #203 Iori
// Mounting Studio auto-linking (body + verified swords and scabbards) from an
// already-authorized local folder. Uses invented geometry, IDs and an in-memory
// DOM/GL double only: no game data, private files, network, GPU or browser.
import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {g1m, g1t} from "./fixtures.mjs";
import {parseG1M} from "../src/formats.js";
import {CHAIN, createObjectIndex, resolveModelTextures} from "../src/autolink.js";
import {APPROVED_SOURCE_PROFILES} from "../src/iori-approved-import.js";
import {createIoriAppearance, meshFingerprint} from "../src/iori-appearance.js";
import {completeScan, createStudioLinks} from "../src/iori-appearance-ui.js";
import {LINK_LIMITS} from "../src/iori-appearance-source.js";
import {ModelViewport} from "../src/renderer.js";

const appSource = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const uiSource = readFileSync(new URL("../src/iori-appearance-ui.js", import.meta.url), "utf8");
const htmlSource = readFileSync(new URL("../src/index.html", import.meta.url), "utf8");

const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const hex8 = id => id.toString(16).padStart(8, "0");
const pin = (fileId, bytes) => ({fileId, sha256: sha(bytes)});
const noop = () => {};
const QUAD = [0, 1, 2, 0, 2, 3];

// Invented part-layout constants mirroring approved-iori-scene/1.
// prop-unassigned (charm) is deliberately excluded from auto-link eligibility.
const PART_LAYOUT = Object.freeze([
  ["body", "approved-body", "Body", 2],
  ["prop-a", "approved-prop", "Long Scabbard", 1],
  ["prop-b", "approved-prop", "Short Scabbard", 1],
  ["prop-c", "approved-prop", "Long Sword", 2],
  ["prop-d", "approved-prop", "Short Sword", 2],
  ["prop-unassigned", "unassigned-prop", "Unassigned prop mesh", 1]
]);
const ELIGIBLE_PARTS = Object.freeze(["body", "prop-a", "prop-b", "prop-c", "prop-d"]);

// Group 5 eligible parts across 3 synthetic G1M models (within LINK_LIMITS.models=11):
//   body  -> body mesh
//   long  -> prop-a (Long Scabbard) + prop-c (Long Sword)
//   short -> prop-b (Short Scabbard) + prop-d (Short Sword)
// prop-unassigned (charm) stays excluded. A separate positive control below
// verifies the five-model body + separate props capacity still links after the
// bounded capacity grew to eleven.
const MODEL_GROUPS = Object.freeze({
  body: "body",
  "prop-a": "long",
  "prop-b": "short",
  "prop-c": "long",
  "prop-d": "short"
});
const MODEL_KEYS = Object.freeze(["body", "long", "short"]);
const SYNTHETIC_IDS = Object.freeze({
  body:  {g1m: 0x1001, ktid: 0x1101, g1t: 0x1201, modelObj: 0x1301, stateObj: 0x1401, texObj: 0x1501},
  long:  {g1m: 0x2001, ktid: 0x2101, g1t: 0x2201, modelObj: 0x2301, stateObj: 0x2401, texObj: 0x2501},
  short: {g1m: 0x2002, ktid: 0x2102, g1t: 0x2202, modelObj: 0x2302, stateObj: 0x2402, texObj: 0x2502}
});
// Extra distinct synthetic IDs used exclusively by the 5-model cap negative control.
const EXTRA_FIVE_MODEL_IDS = Object.freeze({
  "prop-c": {g1m: 0x2003, ktid: 0x2103, g1t: 0x2203, modelObj: 0x2303, stateObj: 0x2403, texObj: 0x2503},
  "prop-d": {g1m: 0x2004, ktid: 0x2104, g1t: 0x2204, modelObj: 0x2304, stateObj: 0x2404, texObj: 0x2504}
});

// Bounded Iori mounting capacity (EIGETSU #203): one body plus ten prop files
// = eleven distinct G1M models. Synthetic mirror: the same semantic part can
// carry several disjoint mesh ranges (body x4, prop-c x3, prop-d x2), each
// range allowed to bind its own distinct model. prop-unassigned stays excluded.
const ELEVEN_MODEL_LAYOUT = Object.freeze([
  ["body", "approved-body", "Body", 4],
  ["prop-a", "approved-prop", "Long Scabbard", 1],
  ["prop-b", "approved-prop", "Short Scabbard", 1],
  ["prop-c", "approved-prop", "Long Sword", 3],
  ["prop-d", "approved-prop", "Short Sword", 2],
  ["prop-unassigned", "unassigned-prop", "Unassigned prop mesh", 1]
]);
// One assignment per eligible mesh range ([part, mesh, model key]); every
// range binds a distinct model and no model is shared between ranges.
const ELEVEN_MODEL_ASSIGNMENTS = Object.freeze([
  ["body", 0, "body"], ["body", 1, "long"], ["body", 2, "short"], ["body", 3, "extra-0"],
  ["prop-a", 0, "extra-1"], ["prop-b", 0, "extra-2"],
  ["prop-c", 0, "extra-3"], ["prop-c", 1, "extra-4"], ["prop-c", 2, "extra-5"],
  ["prop-d", 0, "extra-6"], ["prop-d", 1, "extra-7"]
]);
const ELEVEN_EXTRA_MODEL_IDS = Object.freeze(Object.fromEntries(
  Array.from({length:8}, (_, i) => ["extra-" + i, Object.freeze({
    g1m: 0x2003+i, ktid: 0x2103+i, g1t: 0x2203+i,
    modelObj: 0x2303+i, stateObj: 0x2403+i, texObj: 0x2503+i})])));
// A twelfth distinct synthetic model, used only by the capacity-rejection control.
const TWELVETH_MODEL_IDS = Object.freeze({
  g1m: 0x200b, ktid: 0x210b, g1t: 0x220b,
  modelObj: 0x230b, stateObj: 0x240b, texObj: 0x250b});

// Pure executable acceptance contract for a future folder-based Iori Studio
// auto-link resolver (another worker will implement the resolver).
export const AUTO_LINK_ACCEPTANCE_CONTRACT = Object.freeze({
  version: "iori-mount-autolink-contract/1",
  eligibleParts: ELIGIBLE_PARTS,
  excludedParts: Object.freeze(["prop-unassigned"]),
  failClosedReasons: Object.freeze([
    "unavailable", "incomplete-index", "cancelled", "stale",
    "missing-asset", "duplicate-asset", "missing-or-ambiguous-chain",
    "ambiguous-model", "duplicate-slot", "stale-table", "stale-texture-chain",
    "asset-hash", "posed-hash", "source-hash", "source-identity",
    "counts", "correspondence", "topology", "missing-uv", "unresolved-stage",
    "manual-stage-required", "no-unambiguous-links", "invalid-map",
    "profile-or-pose", "import-range", "invalid-local-read", "local-load-or-stage-failed"
  ]),
  requiredInvariants: Object.freeze([
    "exact-id-and-hash-only",
    "no-read-when-unavailable-or-incomplete",
    "reject-missing-and-ambiguous-without-fallback-guess",
    "revalidate-on-reconnect-fresh-generation",
    "discard-stale-and-aborted-results",
    "preserve-unmapped-and-ambiguous-fallback",
    "preserve-pose-camera-and-preview-meshes",
    "exclude-unassigned-charm-part",
    "keep-unverified-hypothesis-evidence-labels"
  ])
});

function ktidBytes(records) {
  const buf = Buffer.alloc(records.length * 8);
  records.forEach(([slot, objectId], i) => {
    buf.writeUInt32LE(slot, i * 8);
    buf.writeUInt32LE(objectId, i * 8 + 4);
  });
  return buf;
}

function objectEntry(object, type, props) {
  return [object, [{object, type, props: new Map(props)}]];
}

function makeDom() {
  const ownerDocument = {
    createElement(tag) {
      return {
        tag, ownerDocument, children: [], events: {}, value: "",
        append(...items) { this.children.push(...items); },
        replaceChildren() { this.children = []; },
        setAttribute(k, v) { this[k] = v; },
        addEventListener(k, v) { this.events[k] = v; },
        click() {
          assert.ok(!this.disabled && !this.hidden, `button ${tag} is not interactive`);
          return this.events.click();
        }
      };
    }
  };
  const elements = new Map();
  return id => {
    assert.ok(htmlSource.includes(`id="${id}"`), `missing DOM id: ${id}`);
    if (!elements.has(id)) elements.set(id, ownerDocument.createElement(id));
    return elements.get(id);
  };
}

function makeViewport() {
  const view = Object.create(ModelViewport.prototype);
  const draws = [], owned = new Set(), freed = [], uploads = [];
  const make = () => { const resource = {}; owned.add(resource); return resource; };
  const free = item => {
    if (item) {
      assert.ok(owned.delete(item), "foreign or duplicate GL resource release");
      freed.push(item);
    }
  };
  let textured = 0, current = null, error = 0;
  const gl = {
    NO_ERROR: 0, TRIANGLES: 4, LINES: 1, MAX_TEXTURE_SIZE: 9,
    ARRAY_BUFFER: 11, ELEMENT_ARRAY_BUFFER: 12,
    createVertexArray: make, createBuffer: make, createTexture: make,
    deleteVertexArray: free, deleteBuffer: free, deleteTexture: free,
    getParameter: k => k === 9 ? 4096 : null,
    getError: () => { const e = error; error = 0; return e; },
    isContextLost: () => false,
    viewport: noop, clearColor: noop, clear: noop, enable: noop, disable: noop,
    useProgram: noop, uniformMatrix4fv: noop, uniform3fv: noop, uniform1f: noop,
    uniform4fv: noop, bindVertexArray: noop, bindBuffer: noop, pixelStorei: noop,
    texParameteri: noop, activeTexture: noop,
    texImage2D() { if (gl.fail) error = 1; },
    bindTexture: (_, t) => { current = t; },
    vertexAttribPointer: noop, enableVertexAttribArray: noop,
    bufferData: (_, bytes) => uploads.push(bytes),
    uniform1i: (loc, v) => { if (loc === "tex") textured = v; },
    drawElements: (mode, count, _, offset) =>
      draws.push({mode, count, offset, texture: textured ? current : null})
  };
  const cameraOverride = {eye: [0, 1, 5], at: [0, 0, 0], up: [0, 1, 0], fov: 0.7};
  Object.assign(view, {
    gl, attrs: [0, 1, 2], request: noop,
    canvas: {clientWidth: 120, clientHeight: 100},
    loc: {uTextured: "tex"}, wire: false, grid: false,
    pan: [0.15, -0.25, 0.35], pitch: 0.22, yaw: 1.05, distance: 4.4,
    cameraOverride,
    selected: 1, hidden: new Set([3]),
    texture: {preview: true},
    materialTextures: new Map([[0, {material: true}]]),
    meshes: [{normal: true, index: 0}]
  });
  const snapshotCamera = () => ({
    yaw: view.yaw, pitch: view.pitch, distance: view.distance,
    pan: [...view.pan], cameraOverride: view.cameraOverride,
    cameraOverrideCopy: structuredClone(view.cameraOverride)
  });
  const snapshotPreview = () => ({
    meshesRef: view.meshes, meshesCopy: structuredClone(view.meshes),
    selected: view.selected, hidden: [...view.hidden],
    textureRef: view.texture, materialTexturesRef: view.materialTextures
  });
  function draw() {
    const prev = globalThis.devicePixelRatio;
    try {
      globalThis.devicePixelRatio = 1;
      draws.length = 0;
      view.draw();
      return draws.slice();
    } finally {
      if (prev === undefined) delete globalThis.devicePixelRatio;
      else globalThis.devicePixelRatio = prev;
    }
  }
  return {view, draw, owned, freed, uploads, snapshotCamera, snapshotPreview, setError: e => { error = e; }};
}

function makePoseScene(poseId, profile = APPROVED_SOURCE_PROFILES[1], layout = PART_LAYOUT) {
  const offset = poseId === "pose-np" ? 3 : 0;
  const parts = layout.map(([id, kind, label, count], pi) => {
    const positions = Float32Array.from({length: 12 * count}, (_, j) => ((j * j) % 13) * 0.25 + pi + offset);
    const indices = Uint32Array.from(
      Array.from({length: count}, (_, k) => QUAD.map(v => v + 4 * k)).flat()
    );
    const meshRanges = Array.from({length: count}, (_, k) => ({
      firstVertex: 4 * k, vertices: 4, firstIndex: 6 * k, indices: 6
    }));
    return {
      id, kind, label, position: [pi * 0.5, 1, 2], scale: [1, 1, 1], meshRanges,
      geometry: {
        positions, indices,
        normals: new Float32Array(12 * count).fill(0.5),
        uvs: new Float32Array(8 * count)
      }
    };
  });
  return {
    kind: "approved-iori-scene/1", mode: "model", poseId, parts,
    attachmentSource: Object.freeze({meshSha256: profile.meshes, transformSha256: profile.transforms})
  };
}

function makeMountAssets({modelOverrides = {}, textureOverrides = {}, extraModels = []} = {}) {
  const bytes = new Map();
  const entries = [];
  const databases = [];
  const objectEntries = [];
  const addModel = (key, ids, color) => {
    const rawG1M = g1m({
      textureStages: 1,
      positions: [[0, 0, color], [1, 0, color], [1, 1, color], [0, 1, color]],
      ...modelOverrides[key]
    });
    const rawKTID = ktidBytes([[0, ids.texObj]]);
    const rawG1T = g1t({
      blocks: Buffer.from([0x00 + color * 8, 0xf8, 0xe0, 0x07, 0, 0, 0, 0]),
      ...textureOverrides[key]
    });
    bytes.set(ids.g1m, rawG1M);
    bytes.set(ids.ktid, rawKTID);
    bytes.set(ids.g1t, rawG1T);
    entries.push(
      {ext: "g1m", fileId: hex8(ids.g1m), file: {size: rawG1M.length}},
      {ext: "g1t", fileId: hex8(ids.g1t), file: {size: rawG1T.length}}
    );
    databases.push({ext: "ktid", fileId: hex8(ids.ktid), file: {size: rawKTID.length}});
    objectEntries.push(
      objectEntry(ids.modelObj, CHAIN.typeModel, [[CHAIN.modelData, [ids.g1m]], [CHAIN.texturesState, [ids.stateObj]]]),
      objectEntry(ids.stateObj, CHAIN.typeTextures, [[CHAIN.bindTable, [ids.ktid]]]),
      objectEntry(ids.texObj, CHAIN.typeTextureStatic, [[CHAIN.texContext, [ids.g1t]]])
    );
  };
  MODEL_KEYS.forEach((key, i) => addModel(key, SYNTHETIC_IDS[key], i));
  extraModels.forEach(([key, ids], i) => addModel(key, ids, i + MODEL_KEYS.length));
  const folder = {connected: true, complete: true, finished: true, indexing: false, entries, databases};
  const objects = {skipped: 0, truncated: false, objectsByHash: new Map(objectEntries)};
  return {bytes, entries, databases, folder, objects};
}

async function buildSyntheticMap({scene, profile = APPROVED_SOURCE_PROFILES[1], bytes,
  parts = ELIGIBLE_PARTS, meshIndex = () => 0, rangeMutator = noop, choiceMutator = noop}) {
  const usedParts = [...new Set(parts)];
  const models = [];
  const addedModels = new Set();
  const ranges = [];
  for (const partId of usedParts) {
    const ids = SYNTHETIC_IDS[MODEL_GROUPS[partId]];
    const part = scene.parts.find(p => p.id === partId);
    const meshIdx = meshIndex(partId, part);
    const mr = part.meshRanges[meshIdx];
    const submesh = parseG1M(bytes.get(ids.g1m)).submeshes[0];
    const posedHash = await meshFingerprint({
      positions: part.geometry.positions.subarray(mr.firstVertex * 3, (mr.firstVertex + mr.vertices) * 3),
      indices: part.geometry.indices.subarray(mr.firstIndex, mr.firstIndex + mr.indices).map(v => v - mr.firstVertex)
    });
    if (!addedModels.has(ids.g1m)) {
      addedModels.add(ids.g1m);
      models.push({
        ...pin(ids.g1m, bytes.get(ids.g1m)),
        table: pin(ids.ktid, bytes.get(ids.ktid)),
        textures: [pin(ids.g1t, bytes.get(ids.g1t))]
      });
    }
    const choice = {
      model: ids.g1m, submesh: 0, sourceIndex: 0,
      sourceHash: await meshFingerprint(submesh),
      sourceByVertex: [0, 1, 2, 3],
      material: 0, uvSet: 0, type: 1, stage: 0,
      texture: ids.g1t, entry: 0, slice: 0
    };
    choiceMutator(partId, choice, submesh);
    const range = {part: partId, mesh: meshIdx, ...mr, posedHash, choices: [choice]};
    rangeMutator(partId, range, choice);
    ranges.push(range);
  }
  const map = {
    schema: "iori-appearance/1",
    version: profile.version,
    meshes: profile.meshes,
    transforms: profile.transforms,
    poseId: scene.poseId,
    models,
    ranges
  };
  return map;
}

// Builds one reviewed-map range per assignment entry ([part, mesh, modelKey]).
// Each range binds its own distinct synthetic model, so same-part ranges stay
// disjoint and no texture is shared or reassigned between ranges.
async function buildDistinctModelMap({scene, profile = APPROVED_SOURCE_PROFILES[1], bytes,
  assignments, rangeMutator = noop}) {
  const idsFor = key => SYNTHETIC_IDS[key] ?? ELEVEN_EXTRA_MODEL_IDS[key];
  const models = [], added = new Set(), ranges = [];
  for (const [partId, mesh, key] of assignments) {
    const ids = idsFor(key);
    const part = scene.parts.find(p => p.id === partId);
    const mr = part.meshRanges[mesh];
    const submesh = parseG1M(bytes.get(ids.g1m)).submeshes[0];
    const posedHash = await meshFingerprint({
      positions: part.geometry.positions.subarray(mr.firstVertex * 3, (mr.firstVertex + mr.vertices) * 3),
      indices: part.geometry.indices.subarray(mr.firstIndex, mr.firstIndex + mr.indices).map(v => v - mr.firstVertex)
    });
    if (!added.has(ids.g1m)) {
      added.add(ids.g1m);
      models.push({
        ...pin(ids.g1m, bytes.get(ids.g1m)),
        table: pin(ids.ktid, bytes.get(ids.ktid)),
        textures: [pin(ids.g1t, bytes.get(ids.g1t))]
      });
    }
    const choice = {
      model: ids.g1m, submesh: 0, sourceIndex: 0,
      sourceHash: await meshFingerprint(submesh),
      sourceByVertex: [0, 1, 2, 3],
      material: 0, uvSet: 0, type: 1, stage: 0,
      texture: ids.g1t, entry: 0, slice: 0
    };
    const range = {part: partId, mesh, ...mr, posedHash, choices: [choice]};
    rangeMutator(partId, mesh, range, choice);
    ranges.push(range);
  }
  return {
    schema: "iori-appearance/1",
    version: profile.version,
    meshes: profile.meshes,
    transforms: profile.transforms,
    poseId: scene.poseId,
    models,
    ranges
  };
}

async function createMountHarness({profile = APPROVED_SOURCE_PROFILES[1], modelOverrides, textureOverrides, extraModels, layout} = {}) {
  const $ = makeDom();
  const gpu = makeViewport();
  const {view} = gpu;
  const assets = makeMountAssets({modelOverrides, textureOverrides, extraModels});
  const ctx = {
    folder: assets.folder,
    objects: assets.objects,
    indexComplete: true,
    autoLinkEnabled: true,
    modelGeneration: 0,
    folderGeneration: 1
  };
  const reads = [];
  const host = {
    index: noop,
    read: async (entry) => {
      const id = parseInt(entry.fileId, 16);
      reads.push(id);
      return assets.bytes.get(id);
    }
  };
  const ui = createStudioLinks({
    $,
    context: () => ctx,
    ensureIndex: signal => { reads.push("index"); return host.index(signal); },
    readEntry: (entry, signal) => host.read(entry, signal),
    stage: (...args) => view.stageStudioAppearance(...args),
    refresh: noop
  });
  const scenes = [makePoseScene("pose-neutral", profile, layout), makePoseScene("pose-np", profile, layout)];
  async function show(i) {
    const old = ctx.group;
    ctx.group = view.stageStudioScene(scenes[i]);
    view.presentStudioScene(ctx.group, new Set(ctx.group.partMeshes.keys()));
    if (old) view.disposeStudioScene(old);
    ctx.modelGeneration++;
    await ui.attach(scenes[i], profile.version, ctx.group);
  }
  function submitMap(map, pinOverride = null) {
    const buf = Buffer.from(JSON.stringify(map));
    $("studio-map").files = [{size: buf.length, arrayBuffer: async () => buf}];
    $("studio-pin").value = pinOverride ?? sha(buf);
    return $("studio-link").click();
  }
  async function linkWithMap(i = 0, options = {}) {
    const map = await buildSyntheticMap({scene: scenes[i], profile, bytes: assets.bytes, ...options});
    return {map, promise: submitMap(map, options.pinOverride)};
  }
  await show(0);
  return {...gpu, $, ui, ctx, assets, scenes, reads, host, show, submitMap, linkWithMap};
}

// Helper for direct createIoriAppearance contract tests.
function directSession(harness, stage) {
  const {ctx, host, scenes} = harness;
  let activePose = 0;
  const session = createIoriAppearance({
    current: () => ({...ctx, scene: scenes[activePose], version: APPROVED_SOURCE_PROFILES[1].version}),
    readEntry: (entry, signal) => host.read(entry, signal),
    stage
  });
  return {
    session,
    setPose: i => { activePose = i; },
    replace: async (map, overrides = [], signal, pinOverride = null) => {
      const review = Buffer.from(JSON.stringify(map));
      return session.replace({review, reviewedSha256: pinOverride ?? sha(review), overrides}, signal);
    }
  };
}

// Executable validator for a future folder-based auto-link resolver.
async function assertAutoLinkContractScenario({harness, map, overrides = [], expectOk, expectReason,
  expectLinked, expectStatuses = null, signal}) {
  const beforeCamera = harness.snapshotCamera();
  const beforePreview = harness.snapshotPreview();
  const beforeScenes = structuredClone(harness.scenes);
  const direct = directSession(harness);
  try {
    const result = await direct.replace(map, overrides, signal);
    assert.equal(result.ok, expectOk, `expected ok=${expectOk}, got ${JSON.stringify(result)}`);
    if (expectOk) {
      assert.equal(result.linked, expectLinked);
      assert.equal(direct.session.active.fallback, "unchanged");
      assert.match(direct.session.active.evidence, /Pinned local map bytes/);
      for (const range of direct.session.active.ranges) {
        assert.notEqual(range.part, "prop-unassigned");
        if (range.binding) {
          assert.equal(range.binding.confidence, "unverified");
          assert.equal(range.binding.role.evidence, "Hypothesis");
          assert.equal(range.binding.sampler, "Approximation - Hypothesis");
        }
      }
      if (expectStatuses) {
        const got = Object.fromEntries(direct.session.active.ranges.map(r => [r.part, r.status]));
        assert.deepEqual(got, expectStatuses);
      }
    } else {
      assert.equal(result.reason, expectReason);
      assert.equal(direct.session.active, null);
    }
    assert.deepEqual(harness.snapshotCamera(), beforeCamera, "camera must be preserved");
    assert.deepEqual(harness.snapshotPreview(), beforePreview, "preview meshes/state must be preserved");
    assert.deepEqual(harness.scenes, beforeScenes, "pose scene buffers and transforms must be preserved");
  } finally {
    direct.session.close();
  }
}

test("negative control: current Studio has no folder-only Iori mount auto-link resolver without manual map and pin", async () => {
  const h = await createMountHarness();
  const beforeCamera = h.snapshotCamera();
  const beforePreview = h.snapshotPreview();
  // With a ready, complete, connected folder and autoLinkEnabled=true,
  // Studio still cannot auto-link without a user-supplied JSON map and SHA-256 pin.
  h.$("studio-map").files = [];
  h.$("studio-pin").value = "";
  await h.$("studio-link").click();
  assert.deepEqual(h.reads, [], "no index or asset read should happen without a map and pin");
  assert.match(h.$("studio-link-status").textContent, /select-map-and-reviewed-sha256/);
  assert.equal(h.draw().some(call => !!call.texture), false, "original untextured fallback remains");
  assert.deepEqual(h.snapshotCamera(), beforeCamera);
  assert.deepEqual(h.snapshotPreview(), beforePreview);

  // Confirm the current source exposes only manual file/pin intake and no mount resolver.
  assert.match(uiSource, /select-map-and-reviewed-sha256/);
  assert.doesNotMatch(appSource, /resolveIoriMount|autoLinkIoriMount|mountResolver/);
  assert.doesNotMatch(uiSource, /resolveIoriMount|autoLinkIoriMount|mountResolver/);
  assert.match(appSource, /void studioLinks\.attach\(/, "attach return promise is currently fire-and-forget");
  assert.match(appSource, /studioLinks\?\.reset\(\);\s*\n\s*folderGeneration\+\+/, "resetFolder runs studioLinks.reset before incrementing folderGeneration");
});

test("negative control: autolink.js tolerates multi-owner and missing slots while Studio strictChain fails closed", async () => {
  const h = await createMountHarness();
  const ids = SYNTHETIC_IDS.long; // Long scabbard/sword model group
  // Add a second model owner referencing the same Long Sword G1M.
  h.assets.objects.objectsByHash.set(0x9901, [{
    object: 0x9901, type: CHAIN.typeModel,
    props: new Map([[CHAIN.modelData, [ids.g1m]], [CHAIN.texturesState, [ids.stateObj]]])
  }]);
  // General viewer autolink intentionally tolerates ambiguity and still resolves.
  const general = await resolveModelTextures({
    g1mFileId: ids.g1m,
    objects: h.assets.objects,
    ktid: id => id === ids.ktid ? {records: [{slot: 0, object: ids.texObj}]} : null,
    g1t: id => id === ids.g1t
  });
  assert.deepEqual(general.g1tIds, [ids.g1t]);
  assert.equal(general.missing.length, 0);

  // Studio appearance contract MUST reject the duplicate model owner.
  const map = await buildSyntheticMap({scene: h.scenes[0], bytes: h.assets.bytes, parts: ["prop-c"]});
  await assertAutoLinkContractScenario({
    harness: h, map, expectOk: false, expectReason: "missing-or-ambiguous-chain"
  });
});

test("Resolve from game folder scans synthetic candidates but never applies topology without correspondence", async () => {
  const h = await createMountHarness();
  const beforeCamera = h.snapshotCamera();
  const beforePreview = h.snapshotPreview();
  assert.ok(h.$("studio-source-resolve"), "folder scan is available from the Studio controls");
  await h.$("studio-source-resolve").click();
  assert.match(h.$("studio-source-status").textContent,
    /Topology matches do not prove vertex identity/);
  assert.match(h.$("studio-link-status").textContent,
    /No appearance was changed because verified source-to-pose correspondence is not available/);
  assert.equal(h.draw().some(call => !!call.texture), false, "the original appearance stays active");
  assert.deepEqual(h.snapshotCamera(), beforeCamera);
  assert.deepEqual(h.snapshotPreview(), beforePreview);
});

test("five distinct G1M models still link body plus separate swords and scabbards", async () => {
  // The bounded capacity grew from five to eleven models; the smaller
  // five-model map must keep working unchanged.
  assert.equal(LINK_LIMITS.models, 11);
  const h = await createMountHarness({extraModels: Object.entries(EXTRA_FIVE_MODEL_IDS)});
  const map = await buildSyntheticMap({scene: h.scenes[0], bytes: h.assets.bytes});
  for (const [partId, ids] of Object.entries(EXTRA_FIVE_MODEL_IDS)) {
    const rawG1M = h.assets.bytes.get(ids.g1m);
    const submesh = parseG1M(rawG1M).submeshes[0];
    map.models.push({
      ...pin(ids.g1m, rawG1M),
      table: pin(ids.ktid, h.assets.bytes.get(ids.ktid)),
      textures: [pin(ids.g1t, h.assets.bytes.get(ids.g1t))]
    });
    const range = map.ranges.find(r => r.part === partId);
    range.choices[0].model = ids.g1m;
    range.choices[0].texture = ids.g1t;
    range.choices[0].sourceHash = await meshFingerprint(submesh);
  }
  assert.equal(map.models.length, 5);
  await assertAutoLinkContractScenario({harness: h, map, expectOk: true, expectLinked: 5});
});

test("eleven distinct models link with disjoint same-part ranges across the capacity", async () => {
  assert.equal(LINK_LIMITS.models, 11);
  const h = await createMountHarness({
    layout: ELEVEN_MODEL_LAYOUT,
    extraModels: Object.entries(ELEVEN_EXTRA_MODEL_IDS)
  });
  const map = await buildDistinctModelMap({scene: h.scenes[0], bytes: h.assets.bytes,
    assignments: ELEVEN_MODEL_ASSIGNMENTS});
  assert.equal(map.models.length, 11, "one body plus ten prop files fit the bounded capacity");
  assert.equal(new Set(map.models.map(m => m.fileId)).size, 11);
  assert.equal(map.ranges.length, 11);
  // Every range binds its own distinct model: no sharing between ranges.
  assert.equal(new Set(map.ranges.map(r => r.choices[0].model)).size, 11);
  // Same semantic part across several ranges: each same-part pair has
  // non-overlapping vertex/index windows (disjoint ranges).
  for (const partId of new Set(ELEVEN_MODEL_ASSIGNMENTS.map(a => a[0]))) {
    const own = map.ranges.filter(r => r.part === partId).sort((a, b) => a.mesh - b.mesh);
    assert.ok(own.length >= 1);
    for (let i = 1; i < own.length; i++) {
      assert.ok(own[i].firstVertex >= own[i - 1].firstVertex + own[i - 1].vertices,
        partId + " mesh ranges must not overlap vertices");
      assert.ok(own[i].firstIndex >= own[i - 1].firstIndex + own[i - 1].indices,
        partId + " mesh ranges must not overlap indices");
    }
  }
  await assertAutoLinkContractScenario({harness: h, map, expectOk: true, expectLinked: 11});
});

test("a twelfth distinct model exceeds the bounded capacity and fails closed", async () => {
  const h = await createMountHarness({
    layout: ELEVEN_MODEL_LAYOUT,
    extraModels: [...Object.entries(ELEVEN_EXTRA_MODEL_IDS), ["twelfth", TWELVETH_MODEL_IDS]]
  });
  const map = await buildDistinctModelMap({scene: h.scenes[0], bytes: h.assets.bytes,
    assignments: ELEVEN_MODEL_ASSIGNMENTS});
  const ids = TWELVETH_MODEL_IDS;
  map.models.push({
    ...pin(ids.g1m, h.assets.bytes.get(ids.g1m)),
    table: pin(ids.ktid, h.assets.bytes.get(ids.ktid)),
    textures: [pin(ids.g1t, h.assets.bytes.get(ids.g1t))]
  });
  assert.equal(map.models.length, 12);
  await assertAutoLinkContractScenario({harness: h, map, expectOk: false, expectReason: "invalid-map"});
  assert.equal(h.draw().some(c => !!c.texture), false, "no partial appearance from an oversized map");
});

test("duplicate model pins, oversized reviews and per-model slot caps fail closed", async () => {
  // Duplicate model fileId in the reviewed map: one model, two identities.
  {
    const h = await createMountHarness();
    const map = await buildSyntheticMap({scene: h.scenes[0], bytes: h.assets.bytes});
    map.models.push({...map.models[0]});
    await assertAutoLinkContractScenario({harness: h, map, expectOk: false, expectReason: "invalid-map"});
    assert.equal(h.draw().some(c => !!c.texture), false);
  }
  // The same texture fileId with conflicting hashes across models.
  {
    const h = await createMountHarness();
    const map = await buildSyntheticMap({scene: h.scenes[0], bytes: h.assets.bytes});
    map.models[1].textures[0] = {fileId: map.models[0].textures[0].fileId, sha256: "0".repeat(64)};
    await assertAutoLinkContractScenario({harness: h, map, expectOk: false, expectReason: "invalid-map"});
    assert.equal(h.draw().some(c => !!c.texture), false);
  }
  // Oversized review: one byte over the 4 MiB reviewed-map cap never parses.
  {
    const h = await createMountHarness();
    const review = Buffer.alloc(LINK_LIMITS.review + 1, 0x20);
    const direct = directSession(h);
    const result = await direct.session.replace({review, reviewedSha256: sha(review), overrides: []});
    assert.deepEqual(result, {ok: false, reason: "review-limit-or-pin"});
    direct.session.close();
    assert.equal(h.draw().some(c => !!c.texture), false);
  }
  // Slot cap: 257 texture slots exceed the 256-per-model cap.
  {
    const h = await createMountHarness();
    const map = await buildSyntheticMap({scene: h.scenes[0], bytes: h.assets.bytes});
    map.models[0].textures = Array.from({length: LINK_LIMITS.slots + 1}, (_, i) =>
      ({fileId: 0x3000 + i, sha256: sha(Buffer.from("slot-" + i))}));
    await assertAutoLinkContractScenario({harness: h, map, expectOk: false, expectReason: "invalid-map"});
    assert.equal(h.draw().some(c => !!c.texture), false);
  }
});

test("an ambiguous range keeps its fallback and never borrows another range's texture", async () => {
  const h = await createMountHarness({
    layout: ELEVEN_MODEL_LAYOUT,
    extraModels: Object.entries(ELEVEN_EXTRA_MODEL_IDS)
  });
  const assigned = new Map(ELEVEN_MODEL_ASSIGNMENTS.map(([part, mesh, key]) =>
    [part + ":" + mesh, SYNTHETIC_IDS[key] ?? ELEVEN_EXTRA_MODEL_IDS[key]]));
  const map = await buildDistinctModelMap({
    scene: h.scenes[0], bytes: h.assets.bytes, assignments: ELEVEN_MODEL_ASSIGNMENTS,
    rangeMutator: (partId, mesh, range, choice) => {
      if (partId === "body" && mesh === 1) range.choices.push({...choice, submesh: 5});
    }
  });
  // Contract level: ten ranges link; the duplicated-choice body range is
  // ambiguous and keeps its fallback instead of guessing a texture.
  await assertAutoLinkContractScenario({harness: h, map, expectOk: true, expectLinked: 10});

  // No reassignment: every linked range still binds exactly its own assigned
  // model and texture; the ambiguous range binds nothing.
  const direct = directSession(h);
  const review = Buffer.from(JSON.stringify(map));
  const result = await direct.session.replace({review, reviewedSha256: sha(review), overrides: []});
  assert.equal(result.ok, true);
  assert.equal(result.linked, 10);
  const ranges = direct.session.active.ranges;
  assert.equal(ranges.length, 11);
  for (const r of ranges) {
    const ids = assigned.get(r.part + ":" + r.mesh);
    if (r.part === "body" && r.mesh === 1) {
      assert.equal(r.status, "ambiguous");
      assert.equal(r.binding, undefined, "ambiguous range must not bind any texture");
    } else {
      assert.equal(r.status, "linked");
      assert.equal(r.binding.model, ids.g1m);
      assert.equal(r.binding.texture, ids.g1t);
    }
  }
  direct.session.close();

  // UI level: ten textured draws, each with its own model texture; the
  // ambiguous body range and the charm keep untextured fallbacks.
  const beforeCamera = h.snapshotCamera();
  const beforePreview = h.snapshotPreview();
  await h.submitMap(map);
  assert.match(h.$("studio-link-status").textContent, /Linked 10 of 11 map ranges/);
  const calls = h.draw();
  const textured = calls.filter(c => !!c.texture);
  assert.equal(textured.length, 10, "only the ten unambiguous ranges are textured");
  assert.equal(new Set(textured.map(c => c.texture)).size, 10,
    "each linked range keeps its own model texture; nothing is reassigned");
  assert.deepEqual(h.snapshotCamera(), beforeCamera);
  assert.deepEqual(h.snapshotPreview(), beforePreview);
});

test("exact multi-asset resolution links body, both scabbards and both swords while preserving charm fallback, pose, camera and preview", async () => {
  const h = await createMountHarness();
  const beforeCamera = h.snapshotCamera();
  const beforePreview = h.snapshotPreview();
  const beforeScenes = structuredClone(h.scenes);
  const beforeBoxes = h.scenes.map(() => structuredClone(h.ctx.group.box));
  const {map, promise} = await h.linkWithMap(0);
  await promise;

  assert.equal(map.models.length, 3);
  assert.equal(map.ranges.length, 5);
  assert.match(h.$("studio-link-status").textContent, /Linked 5 of 5 map ranges/);
  assert.match(h.$("studio-link-status").textContent, /no game fidelity claim/);

  const calls = h.draw();
  const texturedCalls = calls.filter(c => !!c.texture);
  assert.equal(texturedCalls.length, 5, "exactly body + 2 scabbards + 2 swords should be textured");
  assert.equal(new Set(texturedCalls.map(c => c.texture)).size, 3, "shared synthetic model textures are reused per image key");
  // Every eligible part has one textured draw; unassigned charm stays untextured.
  const charmDraw = calls.at(-1);
  assert.equal(charmDraw.texture, null, "prop-unassigned charm must keep fallback");
  assert.equal(charmDraw.count, 6);

  // Reads include index plus exact g1m, ktid, g1t for all 3 model groups (no duplicate reads).
  assert.equal(h.reads[0], "index");
  const expectedReads = MODEL_KEYS.flatMap(k => [SYNTHETIC_IDS[k].g1m, SYNTHETIC_IDS[k].ktid, SYNTHETIC_IDS[k].g1t]);
  assert.deepEqual([...h.reads.slice(1)].sort((a, b) => a - b), expectedReads.sort((a, b) => a - b));

  // Preservation checks: camera, preview meshes, scene geometry/transforms, and group bounds.
  assert.deepEqual(h.snapshotCamera(), beforeCamera);
  assert.deepEqual(h.snapshotPreview(), beforePreview);
  assert.deepEqual(h.scenes, beforeScenes);
  assert.deepEqual(h.ctx.group.box, beforeBoxes[0]);

  // Wireframe mode draws untextured LINES without losing underlying appearance.
  h.view.wire = true;
  assert.ok(h.draw().every(c => c.mode === 1 && c.texture === null));
  h.view.wire = false;
  assert.equal(h.draw().filter(c => !!c.texture).length, 5);

  // Part visibility toggles remain independent of appearance state.
  h.view.setStudioScenePartVisible(h.ctx.group, "prop-c", false);
  assert.equal(h.draw().filter(c => !!c.texture).length, 4);
  h.view.setStudioScenePartVisible(h.ctx.group, "prop-c", true);
  assert.equal(h.draw().filter(c => !!c.texture).length, 5);

  // Cross-pose isolation: switching to NP leaves NP untextured and rejects the neutral map.
  await h.show(1);
  assert.equal(h.draw().some(c => !!c.texture), false);
  assert.deepEqual(h.snapshotCamera(), beforeCamera);
  await h.submitMap(map);
  assert.match(h.$("studio-link-status").textContent, /profile-or-pose/);
  assert.equal(h.draw().some(c => !!c.texture), false);

  // Returning to Neutral restores the linked 5-part appearance; unlink clears both.
  await h.show(0);
  assert.equal(h.draw().filter(c => !!c.texture).length, 5);
  h.$("studio-unlink").click();
  assert.equal(h.draw().some(c => !!c.texture), false);
  assert.deepEqual(h.snapshotCamera(), beforeCamera);
  assert.deepEqual(h.snapshotPreview(), beforePreview);
});

test("missing IDs for body, scabbard or sword fail closed with zero partial swaps", async () => {
  const missingCases = [
    ["missing sword/scabbard G1M file entry", h => {
      const i = h.assets.entries.findIndex(e => e.fileId === hex8(SYNTHETIC_IDS.long.g1m));
      h.assets.entries.splice(i, 1);
    }, "missing-asset"],
    ["missing long-set KTID entry", h => {
      const i = h.assets.databases.findIndex(e => e.fileId === hex8(SYNTHETIC_IDS.long.ktid));
      h.assets.databases.splice(i, 1);
    }, "missing-asset"],
    ["missing short-set G1T entry", h => {
      const i = h.assets.entries.findIndex(e => e.fileId === hex8(SYNTHETIC_IDS.short.g1t));
      h.assets.entries.splice(i, 1);
    }, "missing-asset"],
    ["missing body model object in kidsobjdb", h => {
      h.assets.objects.objectsByHash.delete(SYNTHETIC_IDS.body.modelObj);
    }, "missing-or-ambiguous-chain"],
    ["missing short-set texture render-state object", h => {
      h.assets.objects.objectsByHash.delete(SYNTHETIC_IDS.short.stateObj);
    }, "missing-or-ambiguous-chain"],
    ["missing long-set static texture object", h => {
      h.assets.objects.objectsByHash.delete(SYNTHETIC_IDS.long.texObj);
    }, "missing-or-ambiguous-chain"]
  ];
  for (const [label, mutate, reason] of missingCases) {
    const h = await createMountHarness();
    const map = await buildSyntheticMap({scene: h.scenes[0], bytes: h.assets.bytes});
    mutate(h);
    await assertAutoLinkContractScenario({harness: h, map, expectOk: false, expectReason: reason});
    assert.equal(h.draw().some(c => !!c.texture), false, label);
  }
});

test("ambiguous IDs, duplicate assets, duplicate KTID slots and multi-choice ranges never guess", async () => {
  const ambiguousCases = [
    ["duplicate long-set G1M entry in folder", h => {
      const entry = h.assets.entries.find(e => e.fileId === hex8(SYNTHETIC_IDS.long.g1m));
      h.assets.entries.push({...entry});
    }, "duplicate-asset"],
    ["duplicate long-set model owner in index", h => {
      const ids = SYNTHETIC_IDS.long;
      h.assets.objects.objectsByHash.set(0x8801, [{
        object: 0x8801, type: CHAIN.typeModel,
        props: new Map([[CHAIN.modelData, [ids.g1m]], [CHAIN.texturesState, [ids.stateObj]]])
      }]);
    }, "missing-or-ambiguous-chain"],
    ["ambiguous texContext on short-set", h => {
      const ids = SYNTHETIC_IDS.short;
      h.assets.objects.objectsByHash.get(ids.texObj)[0].props.get(CHAIN.texContext).push(0x9999);
    }, "missing-or-ambiguous-chain"],
    ["duplicate KTID slot on long-set", (h, map) => {
      const ids = SYNTHETIC_IDS.long;
      const dup = ktidBytes([[0, ids.texObj], [0, ids.texObj]]);
      h.assets.bytes.set(ids.ktid, dup);
      h.assets.databases.find(e => e.fileId === hex8(ids.ktid)).file.size = dup.length;
      map.models.find(m => m.fileId === ids.g1m).table = pin(ids.ktid, dup);
    }, "duplicate-slot"],
    ["mismatched asset SHA-256 on short-set", (h, map) => {
      map.models.find(m => m.fileId === SYNTHETIC_IDS.short.g1m).sha256 = "0".repeat(64);
    }, "asset-hash"],
    ["unassigned charm range included in map", (h, map) => {
      map.ranges.push({...map.ranges[0], part: "prop-unassigned", mesh: 0});
    }, "invalid-map"]
  ];
  for (const [label, mutate, reason] of ambiguousCases) {
    const h = await createMountHarness();
    const map = await buildSyntheticMap({scene: h.scenes[0], bytes: h.assets.bytes});
    mutate(h, map);
    await assertAutoLinkContractScenario({harness: h, map, expectOk: false, expectReason: reason});
    assert.equal(h.draw().some(c => !!c.texture), false, label);
  }

  // Wholly ambiguous prop range alongside unambiguous body: body links, prop keeps fallback.
  const h = await createMountHarness();
  const map = await buildSyntheticMap({
    scene: h.scenes[0], bytes: h.assets.bytes, parts: ["body", "prop-c"],
    rangeMutator: (partId, range, choice) => {
      if (partId === "prop-c") range.choices.push({...choice, submesh: 5});
    }
  });
  await assertAutoLinkContractScenario({
    harness: h, map, expectOk: true, expectLinked: 1,
    expectStatuses: {body: "linked", "prop-c": "ambiguous"}
  });
});

test("reconnect lifecycle clears prior links, blocks while indexing, re-validates on fresh generation and rejects mutated folder", async () => {
  const h = await createMountHarness();
  const beforeCamera = h.snapshotCamera();
  const beforePreview = h.snapshotPreview();
  const {map, promise} = await h.linkWithMap(0);
  await promise;
  assert.equal(h.draw().filter(c => !!c.texture).length, 5);

  // Simulate app.js resetFolder() lifecycle ordering:
  // studioLinks.reset() -> folderGeneration++ -> disconnected folder object.
  h.ui.reset();
  h.ctx.folderGeneration++;
  h.ctx.folder = {connected: false, complete: false, finished: false, indexing: false, entries: [], databases: []};
  h.ctx.objects = null;
  h.ctx.indexComplete = false;
  h.ui.availability();
  assert.equal(h.draw().some(c => !!c.texture), false, "disconnect clears active appearance");
  assert.equal(h.$("studio-link").disabled, true);
  assert.deepEqual(h.snapshotCamera(), beforeCamera);
  assert.deepEqual(h.snapshotPreview(), beforePreview);

  // Reconnect begins indexing: still blocked, zero reads.
  const freshAssets = makeMountAssets();
  h.ctx.folderGeneration++;
  h.ctx.folder = {...freshAssets.folder, finished: false, complete: false, indexing: true};
  h.ui.availability();
  assert.equal(h.$("studio-link").disabled, true);
  h.reads.length = 0;
  await assertAutoLinkContractScenario({harness: h, map, expectOk: false, expectReason: "unavailable"});
  assert.deepEqual(h.reads, []);

  // Reconnect finishes cleanly on fresh folderGeneration.
  h.assets.bytes.clear();
  for (const [k, v] of freshAssets.bytes) h.assets.bytes.set(k, v);
  h.ctx.folder = freshAssets.folder;
  h.ctx.objects = freshAssets.objects;
  h.ctx.indexComplete = true;
  h.ui.availability();
  assert.equal(h.$("studio-link").disabled, false);

  // Negative control: current Studio does NOT automatically re-link after reconnect;
  // submitting empty fields after reconnect still fails with select-map-and-reviewed-sha256.
  h.$("studio-map").files = [];
  h.$("studio-pin").value = "";
  await h.$("studio-link").click();
  assert.match(h.$("studio-link-status").textContent, /select-map-and-reviewed-sha256/);
  assert.equal(h.draw().some(c => !!c.texture), false);

  // Explicit re-link on reconnected generation re-indexes and binds all 5 assets.
  h.reads.length = 0;
  await h.submitMap(map);
  assert.equal(h.reads[0], "index", "reconnect must run ensureIndex for the new generation");
  assert.equal(h.draw().filter(c => !!c.texture).length, 5);
  assert.deepEqual(h.snapshotCamera(), beforeCamera);
  assert.deepEqual(h.snapshotPreview(), beforePreview);

  // Reconnect to a mutated folder (short sword G1M bytes altered) fails closed and drops prior view.
  h.ui.reset();
  h.ctx.folderGeneration++;
  const mutatedAssets = makeMountAssets();
  const shortSetId = SYNTHETIC_IDS.short.g1m;
  const tampered = Buffer.from(mutatedAssets.bytes.get(shortSetId));
  tampered[tampered.length - 1] ^= 0xff;
  mutatedAssets.bytes.set(shortSetId, tampered);
  for (const [k, v] of mutatedAssets.bytes) h.assets.bytes.set(k, v);
  h.ctx.folder = mutatedAssets.folder;
  h.ctx.objects = mutatedAssets.objects;
  h.ctx.indexComplete = true;
  h.ui.availability();
  await h.submitMap(map);
  assert.match(h.$("studio-link-status").textContent, /asset-hash/);
  assert.equal(h.draw().some(c => !!c.texture), false, "mutated folder on reconnect stays on fallback");
});

test("completeScan refuses to certify reconnect scans with mid-flight mutation, reordering or indexing", () => {
  const folder = {connected: true, complete: true, finished: true, indexing: false};
  const start = {
    folder, generation: 2, token: 5, folderGeneration: 2,
    connected: true, complete: true, finished: true, indexing: false,
    databaseOrder: ["a|db1|4", "b|db2|8"],
    archives: [{path: "arch1", size: 10, lastModified: 1}],
    loose: [{path: "db1", name: "db1", size: 4, lastModified: 1}]
  };
  const cleanIndex = {truncated: false, skipped: 0};
  const base = {failed: false, stopped: false, files: 2, expected: 2, start, end: {...start, folder}};

  assert.equal(completeScan(cleanIndex, folder, base), true);
  assert.equal(completeScan(cleanIndex, folder, {...base, end: {...base.end, folderGeneration: 3}}), false);
  assert.equal(completeScan(cleanIndex, folder, {...base, end: {...base.end, databaseOrder: ["b|db2|8", "a|db1|4"]}}), false);
  assert.equal(completeScan(cleanIndex, folder, {...base, end: {...base.end, archives: [{path: "arch1", size: 11, lastModified: 1}]}}), false);
  assert.equal(completeScan(cleanIndex, folder, {...base, end: {...base.end, loose: [{path: "db1", name: "db1", size: 5, lastModified: 1}]}}), false);
  assert.equal(completeScan(cleanIndex, folder, {...base, end: {...base.end, indexing: true}}), false);
  assert.equal(completeScan(cleanIndex, folder, {...base, files: 1}), false);
  assert.equal(completeScan({truncated: false, skipped: 1}, folder, base), false);
  assert.equal(completeScan({truncated: true, skipped: 0}, folder, base), false);
});

test("stale results and aborts across index, read and stage never publish or leak handles", async () => {
  // 1. Pre-aborted signal reads nothing.
  {
    const h = await createMountHarness();
    const map = await buildSyntheticMap({scene: h.scenes[0], bytes: h.assets.bytes});
    await assertAutoLinkContractScenario({harness: h, map, signal: AbortSignal.abort(), expectOk: false, expectReason: "cancelled"});
    assert.deepEqual(h.reads, []);
  }

  // 2. Generation/folder/scene/abort changes mid-read stop further reads and drop late result.
  const mutations = [
    ["folderGeneration bump", h => { h.ctx.folderGeneration++; }, "stale"],
    ["modelGeneration bump", h => { h.ctx.modelGeneration++; }, "stale"],
    ["folder disconnect", h => { h.ctx.folder.connected = false; }, "stale"],
    ["autoLinkEnabled disabled", h => { h.ctx.autoLinkEnabled = false; }, "stale"],
    ["objects index replaced", h => { h.ctx.objects = {...h.ctx.objects}; }, "stale"],
    ["caller abort", (_, controller) => { controller.abort(); }, "cancelled"]
  ];
  for (const [label, mutate, reason] of mutations) {
    const h = await createMountHarness();
    const map = await buildSyntheticMap({scene: h.scenes[0], bytes: h.assets.bytes});
    const controller = new AbortController();
    const origRead = h.host.read;
    h.host.read = async (entry, signal) => {
      const data = await origRead(entry, signal);
      mutate(h, controller);
      return data;
    };
    const direct = directSession(h);
    const result = await direct.replace(map, [], controller.signal);
    assert.deepEqual(result, {ok: false, reason}, label);
    assert.equal(h.reads.length, 1, `${label} must stop after the first read`);
    assert.equal(direct.session.active, null, label);
    direct.session.close();
  }

  // 3. Overlapping async stage: stale winner is disposed once; only latest commits.
  {
    const h = await createMountHarness();
    const map = await buildSyntheticMap({scene: h.scenes[0], bytes: h.assets.bytes});
    const gate = Promise.withResolvers(), entered = Promise.withResolvers(), disposed = [];
    let serial = 0;
    const direct = directSession(h, async plan => {
      const id = ++serial;
      if (id === 2) { entered.resolve(); await gate.promise; }
      return {value: {id, plan}, dispose: () => disposed.push(id)};
    });
    assert.equal((await direct.replace(map)).ok, true);
    assert.equal(direct.session.active.id, 1);

    const staleJob = direct.replace(map);
    await entered.promise;
    const skippedJob = direct.replace(map);
    const latestJob = direct.replace(map);
    assert.deepEqual(await skippedJob, {ok: false, reason: "cancelled"});
    assert.equal(direct.session.active.id, 1, "prior valid appearance remains while latest runs");
    gate.resolve();
    assert.deepEqual(await staleJob, {ok: false, reason: "cancelled"});
    assert.equal((await latestJob).ok, true);
    assert.equal(direct.session.active.id, 3);
    assert.deepEqual(disposed, [2, 1]);
    direct.session.close();
    assert.deepEqual(disposed, [2, 1, 3]);
  }
});

test("partial fallback and failed replacement retain original or previous appearance without corrupting allocations", async () => {
  const h = await createMountHarness();
  const beforeCamera = h.snapshotCamera();
  const beforePreview = h.snapshotPreview();

  // Partial map: link body + Long Scabbard (prop-a) + Long Sword (prop-c);
  // Short Scabbard (prop-b), Short Sword (prop-d) and charm remain fallback.
  const partial = await buildSyntheticMap({
    scene: h.scenes[0], bytes: h.assets.bytes, parts: ["body", "prop-a", "prop-c"]
  });
  await h.submitMap(partial);
  const firstDraws = h.draw();
  assert.equal(firstDraws.filter(c => !!c.texture).length, 3);
  const firstTextures = new Set(firstDraws.filter(c => !!c.texture).map(c => c.texture));
  const ownedAfterFirst = h.owned.size;

  // Failed replacement (GL upload error) rolls back owned allocations and preserves the 3 linked textures.
  h.view.gl.fail = true;
  const full = await buildSyntheticMap({scene: h.scenes[0], bytes: h.assets.bytes});
  await h.submitMap(full);
  h.view.gl.fail = false;
  assert.equal(h.owned.size, ownedAfterFirst);
  assert.deepEqual(
    new Set(h.draw().filter(c => !!c.texture).map(c => c.texture)),
    firstTextures
  );
  assert.match(h.$("studio-link-status").textContent, /Previous appearance retained/);

  // Failed replacement due to missing prop resource also preserves the prior 3-part link.
  const badPropId = SYNTHETIC_IDS.short.g1m;
  const savedIdx = h.assets.entries.findIndex(e => e.fileId === hex8(badPropId));
  h.assets.entries.splice(savedIdx, 1);
  await h.submitMap(full);
  assert.equal(h.owned.size, ownedAfterFirst);
  assert.deepEqual(
    new Set(h.draw().filter(c => !!c.texture).map(c => c.texture)),
    firstTextures
  );
  assert.match(h.$("studio-link-status").textContent, /missing-asset/);
  assert.deepEqual(h.snapshotCamera(), beforeCamera);
  assert.deepEqual(h.snapshotPreview(), beforePreview);
});
