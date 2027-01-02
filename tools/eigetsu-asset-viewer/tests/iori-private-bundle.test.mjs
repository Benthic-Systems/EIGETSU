// SPDX-License-Identifier: GPL-3.0-only
// Private one-click review bundle tests. Synthetic geometry, IDs and pins
// only: these invented bytes establish no real Iori provenance and touch no
// game files, network or GPU. The happy-path replace() behavior behind
// quickLoad is covered by iori-appearance-integration.test.mjs through the
// same code path; here we pin the bundle contract and the quickLoad guards.
import test from "node:test";
import assert from "node:assert/strict";
import {importApprovedIoriFiles} from "../src/iori-approved-import.js";
import {LinkError} from "../src/iori-appearance-source.js";
import {createStudioLinks} from "../src/iori-appearance-ui.js";
import {PRIVATE_BUNDLE_LIMITS, PRIVATE_BUNDLE_SCHEMA,
  bundleImportFiles, parsePrivateReviewBundle} from "../src/iori-private-bundle.js";

const enc = new TextEncoder();
const sha = async bytes => [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
  .map(n => n.toString(16).padStart(2, "0")).join("");
const b64 = bytes => Buffer.from(bytes).toString("base64");
const reason = async promise => {
  try { await promise; return null; }
  catch (error) { assert.ok(error instanceof LinkError, "LinkError required"); return error.message; }
};

// Synthetic component bytes and the synthetic trusted presets that pin them.
const neutralMeshes = enc.encode("synthetic-neutral-meshes-bytes");
const neutralTransforms = enc.encode("synthetic-neutral-transforms-bytes");
const npMeshes = enc.encode("synthetic-np-meshes-bytes");
const npTransforms = enc.encode("synthetic-np-transforms-bytes");
const neutralMap = enc.encode(JSON.stringify({schema: "iori-appearance/1", poseId: "pose-neutral"}));
const npMap = enc.encode(JSON.stringify({schema: "iori-appearance/1", poseId: "pose-np"}));
const PRESETS = Object.freeze([
  Object.freeze({id: "neutral", label: "Synthetic Neutral", poseId: "pose-neutral", version: "v1",
    meshes: await sha(neutralMeshes), transforms: await sha(neutralTransforms), map: await sha(neutralMap)}),
  Object.freeze({id: "np-v2", label: "Synthetic NP", poseId: "pose-np", version: "v2",
    meshes: await sha(npMeshes), transforms: await sha(npTransforms), map: await sha(npMap)})
]);
const bundleBytes = ({preset, meshes, transforms, map}) => enc.encode(JSON.stringify({
  ...(preset === undefined ? {} : {preset}), schema: PRIVATE_BUNDLE_SCHEMA,
  meshes: b64(meshes), transforms: b64(transforms), map: b64(map)
}));

test("accepts a valid bundle and preserves the exact component bytes", async () => {
  const bytes = bundleBytes({preset: "neutral", meshes: neutralMeshes, transforms: neutralTransforms, map: neutralMap});
  const result = await parsePrivateReviewBundle(bytes, {presets: PRESETS, expected: "neutral"});
  assert.equal(result.preset.id, "neutral");
  assert.ok(Buffer.from(result.meshes).equals(neutralMeshes));
  assert.ok(Buffer.from(result.transforms).equals(neutralTransforms));
  assert.ok(Buffer.from(result.map).equals(neutralMap));
});

test("auto-detects the preset from trusted profile pins when undeclared", async () => {
  const bytes = bundleBytes({meshes: npMeshes, transforms: npTransforms, map: npMap});
  const result = await parsePrivateReviewBundle(bytes, {presets: PRESETS});
  assert.equal(result.preset.id, "np-v2");
});

test("rejects a declared preset that contradicts the bundle bytes", async () => {
  const bytes = bundleBytes({preset: "neutral", meshes: npMeshes, transforms: npTransforms, map: npMap});
  assert.equal(await reason(parsePrivateReviewBundle(bytes, {presets: PRESETS})), "preset-mismatch");
});

test("rejects a bundle for the other pose than the labeled button expects", async () => {
  const bytes = bundleBytes({preset: "np-v2", meshes: npMeshes, transforms: npTransforms, map: npMap});
  assert.equal(await reason(parsePrivateReviewBundle(bytes, {presets: PRESETS, expected: "neutral"})),
    "preset-mismatch");
});

test("rejects a mixed or unknown profile pair with one truthful reason", async () => {
  const mixed = bundleBytes({meshes: neutralMeshes, transforms: npTransforms, map: neutralMap});
  assert.equal(await reason(parsePrivateReviewBundle(mixed, {presets: PRESETS})), "profile-or-pose");
  const unknown = bundleBytes({meshes: enc.encode("unknown"), transforms: enc.encode("unknown"), map: neutralMap});
  assert.equal(await reason(parsePrivateReviewBundle(unknown, {presets: PRESETS})), "profile-or-pose");
});

test("rejects a map whose bytes differ from the trusted independent pin", async () => {
  const tampered = bundleBytes({preset: "neutral", meshes: neutralMeshes, transforms: neutralTransforms,
    map: enc.encode(JSON.stringify({schema: "iori-appearance/1", poseId: "pose-neutral", tampered: true}))});
  assert.equal(await reason(parsePrivateReviewBundle(tampered, {presets: PRESETS})), "unreviewed-map");
});

test("rejects self-declared pins and any extra or missing field", async () => {
  const selfPinned = enc.encode(JSON.stringify({schema: PRIVATE_BUNDLE_SCHEMA,
    meshes: b64(neutralMeshes), transforms: b64(neutralTransforms), map: b64(neutralMap),
    sha256: await sha(neutralMap), profilePin: "760c5a17"}));
  assert.equal(await reason(parsePrivateReviewBundle(selfPinned, {presets: PRESETS})), "bundle-schema");
  const missing = enc.encode(JSON.stringify({schema: PRIVATE_BUNDLE_SCHEMA,
    meshes: b64(neutralMeshes), transforms: b64(neutralTransforms)}));
  assert.equal(await reason(parsePrivateReviewBundle(missing, {presets: PRESETS})), "bundle-schema");
  const wrongSchema = enc.encode(JSON.stringify({schema: "iori-appearance/1",
    meshes: b64(neutralMeshes), transforms: b64(neutralTransforms), map: b64(neutralMap)}));
  assert.equal(await reason(parsePrivateReviewBundle(wrongSchema, {presets: PRESETS})), "bundle-schema");
});

test("rejects invalid base64 components", async () => {
  const bad = enc.encode(JSON.stringify({schema: PRIVATE_BUNDLE_SCHEMA,
    meshes: "not base64!!", transforms: b64(neutralTransforms), map: b64(neutralMap)}));
  assert.equal(await reason(parsePrivateReviewBundle(bad, {presets: PRESETS})), "bundle-base64");
  const oddLength = enc.encode(JSON.stringify({schema: PRIVATE_BUNDLE_SCHEMA,
    meshes: b64(neutralMeshes).slice(0, -1), transforms: b64(neutralTransforms), map: b64(neutralMap)}));
  assert.equal(await reason(parsePrivateReviewBundle(oddLength, {presets: PRESETS})), "bundle-base64");
});

test("rejects oversized components and oversized bundle files", async () => {
  const bigMap = new Uint8Array(PRIVATE_BUNDLE_LIMITS.map + 1);
  const oversized = bundleBytes({preset: "neutral", meshes: neutralMeshes,
    transforms: neutralTransforms, map: bigMap});
  assert.equal(await reason(parsePrivateReviewBundle(oversized, {presets: PRESETS})), "bundle-limit");
  const bigFile = new Uint8Array(PRIVATE_BUNDLE_LIMITS.file + 1);
  assert.equal(await reason(parsePrivateReviewBundle(bigFile, {presets: PRESETS})), "bundle-limit");
});

test("bundle files satisfy the strict importer's two-file contract", async () => {
  const bytes = bundleBytes({preset: "neutral", meshes: neutralMeshes, transforms: neutralTransforms, map: neutralMap});
  const {meshes, transforms} = await parsePrivateReviewBundle(bytes, {presets: PRESETS});
  const files = bundleImportFiles({meshes, transforms});
  assert.deepEqual(files.map(file => file.name), ["iori-meshes.json", "approved-mount-transforms.json"]);
  assert.equal(files[0].size, neutralMeshes.length);
  assert.ok(Buffer.from(await files[0].arrayBuffer()).equals(neutralMeshes));
  assert.ok(Buffer.from(await files[1].arrayBuffer()).equals(neutralTransforms));
});

test("the strict approved importer still gates bundle bytes independently", async () => {
  // Defense in depth: even a bundle verified against private synthetic pins is
  // refused by the real importer because it is not an approved profile pair.
  const bytes = bundleBytes({preset: "neutral", meshes: neutralMeshes, transforms: neutralTransforms, map: neutralMap});
  const {meshes, transforms} = await parsePrivateReviewBundle(bytes, {presets: PRESETS});
  const imported = await importApprovedIoriFiles(bundleImportFiles({meshes, transforms}));
  assert.equal(imported.ok, false);
  assert.match(imported.reason, /approved source profile/);
});

function domStub() {
  const ownerDocument = {createElement(tag) {
    return {tag, ownerDocument, children: [], events: {}, value: "", files: [],
      append(...items) { this.children.push(...items); },
      replaceChildren() { this.children = []; },
      setAttribute(key, value) { this[key] = value; },
      addEventListener(key, handler) { this.events[key] = handler; },
      click() { return this.events.click?.(); } };
  }};
  const elements = new Map();
  return id => {
    if (!elements.has(id)) elements.set(id, ownerDocument.createElement(id));
    return elements.get(id);
  };
}
function syntheticScene() {
  const parts = ["body", "prop-a", "prop-b", "prop-c", "prop-d", "prop-unassigned"].map((id, i) => ({
    id, label: id, kind: i === 0 ? "approved-body" : i === 5 ? "unassigned-prop" : "approved-prop",
    position: [0, 0, 0], scale: [1, 1, 1],
    geometry: {positions: new Float32Array(12), indices: new Uint32Array(6),
      normals: new Float32Array(12), uvs: new Float32Array(8)},
    meshRanges: [{firstVertex: 0, vertices: 4, firstIndex: 0, indices: 6}]
  }));
  return {kind: "approved-iori-scene/1", mode: "model", poseId: "pose-neutral", parts};
}

test("quickLoad refuses without an attached target or a ready folder gate", async () => {
  const $ = domStub();
  const ctx = {folder: {connected: false, finished: false, complete: false, indexing: false},
    autoLinkEnabled: false, modelGeneration: 0, folderGeneration: 0};
  const ui = createStudioLinks({$, context: () => ctx, ensureIndex: async () => {},
    readEntry: async () => new Uint8Array(), stage: () => ({value: null, dispose() {}}), refresh: () => {}});
  const bytes = bundleBytes({preset: "neutral", meshes: neutralMeshes, transforms: neutralTransforms, map: neutralMap});
  const {map} = await parsePrivateReviewBundle(bytes, {presets: PRESETS});
  // No scene attached yet.
  assert.equal(ui.quickLoad(map, PRESETS[0].map), false);
  // Attached, but the folder gate is closed: the only unavoidable step is
  // connecting the folder; nothing is imported and no view changes.
  const group = {disposed: false, appearance: null};
  ui.attach(syntheticScene(), "v1", group);
  assert.equal(ui.quickLoad(map, PRESETS[0].map), false);
  // Open the gate with the same trusted pin the bundle carried.
  ctx.folder = {connected: true, finished: true, complete: true, indexing: false};
  ctx.autoLinkEnabled = true;
  assert.equal(ui.quickLoad(map, PRESETS[0].map), true);
  // The replace path ran and failed closed on the synthetic map; the failure
  // is reported and no appearance was claimed.
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.match($("studio-link-status").textContent, /Could not link/);
  assert.equal(group.appearance.active, null);
});