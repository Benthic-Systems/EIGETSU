// SPDX-License-Identifier: GPL-3.0-only
// Regression tests for the three stage-camera defects fixed after #124:
//   1. collision silently disabled while the camera was inside a volume,
//   2. noclip with independent checkbox / keyboard state,
//   3. focus that did not bring the selected object into view.
// Most tests use only the public API that existed before the fix, so they fail
// on the unpatched code by assertion. Four exercise capabilities introduced by
// the fix itself (the UI state painter, the triangle collider and the real
// corpus surface checks); on the pre-fix code those can only fail with a
// missing export, which is stated where it applies.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {ModelViewport} from "../src/renderer.js";
import {ExploreCamera,CAMERA_MODES,orbitEye,flyForward,integrateFly,moveWithCollision,
  insideAnyBox,normalizeBoxes,boundsFromPositions} from "../src/explore-camera.js";
import {loadBossRoom,BOSS_ROOM_DOCUMENTED} from "../src/stage-bossroom.js";
import {parseG1T,parseKTID,parseKidsobjdb} from "../src/formats.js";
import {createObjectIndex} from "../src/autolink.js";

const EXTRACTION = process.env.FATESR_EXTRACTION ?? "E:\\FateSR-Private-Extraction-f2daff3\\payloads";
const close = (a, b, epsilon = 1e-9) => Math.abs(a - b) <= epsilon;

// ---- Shared fakes (same pattern as explore-camera.test.mjs) ----
function fakeCanvas() {
  const handlers = new Map();
  return {
    handlers,
    addEventListener(name, fn) { const list = handlers.get(name) ?? []; list.push(fn); handlers.set(name, list); },
    removeEventListener(name, fn) { handlers.set(name, (handlers.get(name) ?? []).filter(x => x !== fn)); },
    focus() {},
    dispatch(name, event) { for (const fn of handlers.get(name) ?? []) fn(event); }
  };
}
function fakeViewport() {
  const viewport = Object.create(ModelViewport.prototype);
  Object.assign(viewport, {canvas: {clientWidth: 960, clientHeight: 640}, cameraMode: "orbit",
    yaw: .4, pitch: -.3, distance: 4, pan: [.2, .1, -.3],
    box: {center: [0, 0, 0], scale: 1, radius: 1}, fly: null, requests: 0,
    request() { this.requests++; }});
  return viewport;
}

// A minimal triangle collider matching the documented query contract
// ({count, root, nodes, order, triangles}). Hand-built so these regressions run
// against the pre-fix code, where the collider builder does not exist yet.
function handCollider(coordinates) {
  const count = coordinates.length / 9;
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let t = 0; t < count; t++) for (let k = 0; k < 3; k++) {
    const a = coordinates[t * 9 + k], b = coordinates[t * 9 + 3 + k], c = coordinates[t * 9 + 6 + k];
    min[k] = Math.min(min[k], a, b, c); max[k] = Math.max(max[k], a, b, c);
  }
  return {triangles: Float32Array.from(coordinates), count, order: Uint32Array.from({length: count}, (_, i) => i),
    nodes: [{min, max, start: 0, count}], root: 0, skipped: 0, capped: 0};
}
// A closed 2x2x2 room (six quads) and a single floor quad, as triangle lists.
const ROOM_TRIANGLES = [
  // -X, +X, +Z, -Z, -Y (floor), +Y (ceiling)
  -1,-1,-1, -1,1,-1, -1,1,1,  -1,-1,-1, -1,1,1, -1,-1,1,
  1,-1,1, 1,1,1, 1,1,-1,  1,-1,1, 1,1,-1, 1,-1,-1,
  -1,-1,1, 1,-1,1, 1,1,1,  -1,-1,1, 1,1,1, -1,1,1,
  1,-1,-1, -1,-1,-1, -1,1,-1,  1,-1,-1, -1,1,-1, 1,1,-1,
  -1,-1,-1, 1,-1,-1, 1,-1,1,  -1,-1,-1, 1,-1,1, -1,-1,1,
  -1,1,1, 1,1,1, 1,1,-1,  -1,1,1, 1,1,-1, -1,1,-1
];
const FLOOR_TRIANGLES = [-2,0,-2, 2,0,-2, 2,0,2, -2,0,-2, 2,0,2, -2,0,2];

// ---- Independent projection (the formulas renderer.js draws with) ----
const sub = (a, b) => a.map((x, i) => x - b[i]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); };
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
function perspective(aspect, fov = Math.PI / 4, far = 100) {
  const f = 1 / Math.tan(fov / 2), n = .02;
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + n) / (n - far), -1, 0, 0, 2 * far * n / (n - far), 0]);
}
function lookAt(eye, target, up = [0, 1, 0]) {
  const z = norm(sub(eye, target));
  let x = cross(up, z);
  if (Math.hypot(...x) < 1e-6) x = cross(Math.abs(z[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], z);
  x = norm(x);
  const y = cross(z, x);
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
    -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
}
function multiply(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let sum = 0;
    for (let k = 0; k < 4; k++) sum += a[k * 4 + r] * b[c * 4 + k];
    out[c * 4 + r] = sum;
  }
  return out;
}
function project(matrix, point) {
  const x = matrix[0] * point[0] + matrix[4] * point[1] + matrix[8] * point[2] + matrix[12];
  const y = matrix[1] * point[0] + matrix[5] * point[1] + matrix[9] * point[2] + matrix[13];
  const z = matrix[2] * point[0] + matrix[6] * point[1] + matrix[10] * point[2] + matrix[14];
  const w = matrix[3] * point[0] + matrix[7] * point[1] + matrix[11] * point[2] + matrix[15];
  return {x: x / w, y: y / w, z: z / w, w};
}
// Every corner of the world AABB must be in front of the camera and inside the
// viewport, and the object's centre must be near the middle of the screen.
function assertFramed(view, bounds, label) {
  const exploring = view.cameraMode !== CAMERA_MODES.ORBIT && !!view.fly;
  const eye = exploring ? view.fly.position : orbitEye({yaw: view.yaw, pitch: view.pitch, pan: view.pan, distance: view.distance});
  const forward = flyForward(exploring ? view.fly.yaw : view.yaw, exploring ? view.fly.pitch : view.pitch);
  const target = exploring ? eye.map((value, i) => value + forward[i]) : view.pan;
  const matrix = multiply(perspective(960 / 640), lookAt(eye, target));
  const normalize = p => p.map((value, i) => (value - view.box.center[i]) * view.box.scale);
  const corners = [];
  for (const x of [bounds.min[0], bounds.max[0]]) for (const y of [bounds.min[1], bounds.max[1]]) for (const z of [bounds.min[2], bounds.max[2]])
    corners.push(project(matrix, normalize([x, y, z])));
  for (const p of corners) {
    assert.ok(p.w > 0, label + ": a corner is behind the camera");
    assert.ok(Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1 && Math.abs(p.z) <= 1,
      label + ": corner outside the viewport (" + p.x.toFixed(2) + ", " + p.y.toFixed(2) + ")");
  }
  const center = project(matrix, normalize(bounds.min.map((value, i) => (value + bounds.max[i]) / 2)));
  assert.ok(Math.abs(center.x) <= .05 && Math.abs(center.y) <= .05,
    label + ": object centre is not centred (" + center.x.toFixed(2) + ", " + center.y.toFixed(2) + ")");
  const extent = Math.max(...corners.map(p => Math.max(Math.abs(p.x), Math.abs(p.y))));
  assert.ok(extent >= .1, label + ": object is visible but tiny (extent " + extent.toFixed(2) + ")");
  return extent;
}

// ================= DEFECT 1: COLLISION =================

test("collision stays active while starting inside a box instead of moving deeper", () => {
  const box = {min: [-1, -1, -1], max: [1, 1, 1]};
  // Moving towards the centre while already inside increases the overlap.
  // The unpatched code returned start + delta (-2.5) because being inside a
  // box disabled collision altogether.
  const deeper = moveWithCollision([.5, 0, 0], [-3, 0, 0], [box]);
  assert.ok(deeper[0] >= .5 - 1e-6, "must not sink deeper into the box: " + deeper[0]);
  // Escaping is still allowed, and a fast step cannot re-enter.
  const escape = moveWithCollision([.5, 0, 0], [3, 0, 0], [box]);
  assert.ok(escape[0] > 1 - 1e-6, "can still leave the box: " + escape[0]);
  assert.equal(insideAnyBox([box], escape), false);
});

test("overlapping boxes never let the camera move deeper", () => {
  // Two slabs crossing at the origin: a step that leaves one can enter the
  // other. The unpatched code ignored both because the start was inside.
  const boxes = [{min: [-.5, -2, -2], max: [.5, 2, 2]}, {min: [-2, -.5, -.5], max: [2, .5, .5]}];
  const depth = point => {
    let deepest = 0;
    for (const box of boxes) {
      if (!insideAnyBox([box], point)) continue;
      deepest = Math.max(deepest, Math.min(...[0, 1, 2].map(axis =>
        Math.min(point[axis] - box.min[axis], box.max[axis] - point[axis]))));
    }
    return deepest;
  };
  const start = [0, 0, 0], before = depth(start);
  const result = moveWithCollision(start, [2, 2, 0], boxes);
  assert.ok(depth(result) <= before + 1e-9, "the overlap never grows: " + depth(result) + " vs " + before);
});

test("triangle collision blocks a closed room at every direction and speed", () => {
  // Hand-built collider: the pre-fix code ignores the collider option, so the
  // camera leaves the room and this assertion fails.
  const collider = handCollider(ROOM_TRIANGLES), radius = .01;
  const start = [0, 0, 0];
  for (let i = 0; i < 24; i++) {
    const yaw = i / 24 * Math.PI * 2;
    let state = {position: start, yaw, pitch: 0, velocity: [0, 0, 0]};
    for (let step = 0; step < 120; step++) state = integrateFly(state, {forward: 1},
      {dt: .016, speed: 24, smoothing: Infinity, collider, colliderTransform: {center: [0, 0, 0], scale: 1}, triangleRadius: radius});
    for (let axis = 0; axis < 3; axis++)
      assert.ok(Math.abs(state.position[axis]) <= 1 + 1e-3,
        "direction " + i + " escaped on axis " + axis + ": " + state.position[axis]);
  }
});

test("the floor holds at the default and the fastest speed", () => {
  // Walks straight down into a floor quad. The pre-fix substep (0.025) was
  // larger than the triangle radius (0.01), so the camera crossed the floor
  // between two sphere tests; this asserts it never does.
  const collider = handCollider(FLOOR_TRIANGLES), radius = .01;
  for (const speed of [1.2, 24]) {
    let state = {position: [0, .3, 0], yaw: 0, pitch: 0, velocity: [0, 0, 0]};
    let lowest = Infinity;
    for (let step = 0; step < 200; step++) {
      state = integrateFly(state, {up: -1},
        {dt: .016, speed, smoothing: 14, collider, colliderTransform: {center: [0, 0, 0], scale: 1}, triangleRadius: radius});
      lowest = Math.min(lowest, state.position[1]);
    }
    assert.ok(lowest >= 0, "speed " + speed + " never crosses the floor: " + lowest);
    assert.ok(lowest < .05, "speed " + speed + " actually reaches the floor: " + lowest);
  }
});

// ================= DEFECT 2: NOCLIP =================

test("disabling noclip inside geometry pushes out (bounded) instead of trapping", () => {
  const view = fakeViewport(), canvas = fakeCanvas();
  const camera = new ExploreCamera(view, {canvas, windowRef: null});
  camera.setMode(CAMERA_MODES.FLY);
  view.setFlyCamera({position: [0, 0, 0], yaw: 0, pitch: 0, velocity: [0, 0, 0]});
  camera.setBoxes([{min: [-.2, -.2, -.2], max: [.2, .2, .2]}]);
  camera.setCollision(true);
  assert.equal(camera.effectiveCollision(), false, "noclip defaults on");
  camera.setNoclip(false);
  assert.equal(camera.effectiveCollision(), true);
  assert.equal(insideAnyBox(camera.boxes, view.fly.position), false, "the camera is out of the box");
  assert.ok(camera.lastResolve.pushed > 0 && camera.lastResolve.pushed <= 2,
    "the push is bounded and reported: " + camera.lastResolve.pushed);
  // Not trapped: it can now move normally.
  const before = [...view.fly.position];
  canvas.dispatch("keydown", {key: "w", target: canvas, preventDefault() {}});
  for (let i = 0; i < 20; i++) camera.update(.05);
  assert.ok(Math.hypot(...view.fly.position.map((v, i) => v - before[i])) > 0, "movement resumes after the push");
});

test("the noclip shortcut changes the one state and the guide follows", () => {
  const view = fakeViewport(), canvas = fakeCanvas();
  const camera = new ExploreCamera(view, {canvas, windowRef: null});
  camera.setMode(CAMERA_MODES.FLY);
  const changes = [];
  camera.onChange = state => changes.push(state.noclip);
  canvas.dispatch("keydown", {key: "n", target: canvas, preventDefault() {}});
  assert.equal(camera.noclip, false);
  assert.equal(changes.at(-1), false, "the change is emitted for the UI");
  assert.match(camera.guideText(), /collision on|noclip/);
  // Mode switches keep the intended setting.
  camera.setCollision(true);
  for (const mode of [CAMERA_MODES.WALK, CAMERA_MODES.ORBIT, CAMERA_MODES.FLY]) camera.setMode(mode);
  assert.equal(camera.noclip, false);
  assert.equal(camera.collision, true);
  assert.equal(camera.effectiveCollision(), true);
});

test("the UI painter is the single source for the noclip checkbox", async () => {
  // New capability: the pre-fix code has no shared painter, so this fails
  // with a missing export there.
  const {applyStageCameraControls} = await import("../src/explore-camera.js");
  const view = fakeViewport(), canvas = fakeCanvas();
  const camera = new ExploreCamera(view, {canvas, windowRef: null});
  const elements = {mode: {value: ""}, speed: {value: ""}, look: {value: ""},
    collision: {checked: false}, noclip: {checked: false}, guide: {textContent: ""}};
  applyStageCameraControls(camera, elements);
  assert.equal(elements.noclip.checked, true);
  canvas.dispatch("keydown", {key: "n", target: canvas, preventDefault() {}});
  applyStageCameraControls(camera, elements);
  assert.equal(elements.noclip.checked, false, "the checkbox follows the shortcut");
  camera.setNoclip(true);
  applyStageCameraControls(camera, elements);
  assert.equal(elements.noclip.checked, true, "the checkbox follows its own handler");
});

test("N shortcut is ignored while typing text but works from the checkbox", () => {
  const view = fakeViewport(), canvas = fakeCanvas();
  const camera = new ExploreCamera(view, {canvas, windowRef: null});
  canvas.dispatch("keydown", {key: "n", target: {tagName: "INPUT", type: "text"}, preventDefault() {}});
  assert.equal(camera.noclip, true, "typing n in a text field never toggles");
  canvas.dispatch("keydown", {key: "n", target: {tagName: "INPUT", type: "checkbox"}, preventDefault() {}});
  assert.equal(camera.noclip, false, "the checkbox target accepts the shortcut");
});

// ================= DEFECT 3: FOCUS =================

test("free-fly focus looks at the normalized selection centre, not box.center", () => {
  const view = fakeViewport(), canvas = fakeCanvas();
  const camera = new ExploreCamera(view, {canvas, windowRef: null});
  view.box = {center: [3, 0, 0], radius: 1, scale: 1};
  camera.setMode(CAMERA_MODES.FLY);
  assert.equal(camera.focus(), true);
  const forward = flyForward(view.fly.yaw, view.fly.pitch);
  const toCenter = view.fly.position.map(value => -value);
  const distance = Math.hypot(...toCenter);
  // The unpatched code flew towards box.center ([3,0,0] in camera space).
  for (let i = 0; i < 3; i++)
    assert.ok(close(toCenter[i] / distance, forward[i], 1e-9), "component " + i);
});

test("focus frames a whole object in free-fly (orbit keeps its own framing)", () => {
  const view = fakeViewport(), canvas = fakeCanvas();
  const camera = new ExploreCamera(view, {canvas, windowRef: null});
  const bounds = {min: [10, -2, 4], max: [14, 2, 8]};
  // Frame the object as its own selection first: that is the pre-existing path.
  view.box = {center: [12, 0, 6], scale: .5, radius: Math.hypot(4, 4, 4) / 2};
  view.fly = {position: [.8, -.2, .3], yaw: 1.2, pitch: -.3, velocity: [0, 0, 0]};
  view.cameraMode = CAMERA_MODES.FLY;
  const before = {yaw: view.fly.yaw, pitch: view.fly.pitch};
  assert.equal(camera.focus(), true);
  assert.deepEqual({yaw: view.fly.yaw, pitch: view.fly.pitch}, before, "the angles are preserved");
  assertFramed(view, bounds, "free-fly");
  // Orbit keeps its angles too and centres the same object.
  view.cameraMode = CAMERA_MODES.ORBIT;
  view.yaw = 2.1; view.pitch = -.4; view.pan = [.3, -.2, .5]; view.distance = 4;
  assert.equal(camera.focus(), true);
  assertFramed(view, bounds, "orbit");
});

test("an unresolvable selection is reported, not pretended", () => {
  const view = fakeViewport(), canvas = fakeCanvas();
  const camera = new ExploreCamera(view, {canvas, windowRef: null});
  camera.setMode(CAMERA_MODES.FLY);
  view.box = null;
  assert.equal(camera.focus(), false);
  assert.match(camera.guideText(), /no resolvable bounds/);
});

// ================= REAL CORPUS (gated on the extraction) =================
// Read the extraction in place: extension -> (file id -> path). Metadata only.
function extractionIndex(root) {
  const byExtension = new Map();
  const walk = dir => {
    for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { walk(full); continue; }
      const match = /_([0-9a-f]{8})\.([a-z0-9]+)$/i.exec(entry.name);
      if (!match) continue;
      const ext = match[2].toLowerCase();
      if (!byExtension.has(ext)) byExtension.set(ext, new Map());
      byExtension.get(ext).set(parseInt(match[1], 16) >>> 0, full);
    }
  };
  walk(root);
  return byExtension;
}
let bossFixture = null;
async function loadBossRoomFixture() {
  if (bossFixture) return bossFixture;
  const byExtension = extractionIndex(EXTRACTION);
  const assetFor = id => { for (const [ext, map] of byExtension) if (map.has(id >>> 0)) return {ext}; return null; };
  const readAsset = id => {
    const asset = assetFor(id);
    return asset ? fs.readFileSync(byExtension.get(asset.ext).get(id >>> 0)) : null;
  };
  const ktid = id => {
    const file = byExtension.get("ktid")?.get(id >>> 0);
    return file ? parseKTID(fs.readFileSync(file)) : null;
  };
  const g1tCache = new Map();
  const g1t = async id => {
    const file = byExtension.get("g1t")?.get(id >>> 0);
    if (!file) return null;
    if (!g1tCache.has(file)) g1tCache.set(file, parseG1T(fs.readFileSync(file)));
    return g1tCache.get(file);
  };
  const databaseHash = parseInt(BOSS_ROOM_DOCUMENTED.databaseFiles[0].split("_")[1].split(".")[0], 16);
  const index = createObjectIndex();
  index.addPayload(parseKidsobjdb(readAsset(databaseHash)));
  // Textures are irrelevant to collision and focus; decode returns null in node.
  const result = await loadBossRoom({assetFor, readAsset, objectIndex: index.finish(), ktid, g1t,
    decode: () => null, decodeBC7: null});
  assert.equal(result.ok, true, result.reason ?? "");
  const meshes = result.merged.meshes;
  let min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const mesh of meshes) for (let i = 0; i < mesh.positions.length; i += 3) for (let k = 0; k < 3; k++) {
    min[k] = Math.min(min[k], mesh.positions[i + k]);
    max[k] = Math.max(max[k], mesh.positions[i + k]);
  }
  const center = min.map((value, i) => (value + max[i]) / 2);
  const size = max.map((value, i) => value - min[i]);
  const viewBox = {center, scale: 2 / Math.max(...size), radius: Math.hypot(...size) / 2};
  bossFixture = {meshes, viewBox, parts: result.merged.parts};
  return bossFixture;
}
function partBounds(meshes, name) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const mesh of meshes) {
    if (mesh.part !== name) continue;
    for (let i = 0; i < mesh.positions.length; i += 3) for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], mesh.positions[i + k]);
      max[k] = Math.max(max[k], mesh.positions[i + k]);
    }
  }
  return Number.isFinite(min[0]) ? {min, max} : null;
}
const extractionPresent = () => fs.existsSync(EXTRACTION);

test("real s011 boss room: focus frames each of the six placed objects in both modes", {timeout: 300000}, async t => {
  if (!extractionPresent()) { t.skip("FateSR extraction not present (set FATESR_EXTRACTION)."); return; }
  const {meshes, viewBox, parts} = await loadBossRoomFixture();
  assert.equal(parts.length, 6, "the six placed objects are tagged through the merge");
  for (const part of parts) {
    const bounds = partBounds(meshes, part.name);
    assert.ok(bounds, part.name + " has world bounds from the merged meshes");
    for (const mode of [CAMERA_MODES.ORBIT, CAMERA_MODES.FLY]) {
      const view = fakeViewport();
      view.box = viewBox;
      view.cameraMode = mode;
      view.yaw = 2.1; view.pitch = -.4; view.pan = [.3, -.2, .5];
      if (mode === CAMERA_MODES.FLY) view.fly = {position: [.5, .2, -.4], yaw: 2.1, pitch: -.4, velocity: [1, 1, 1]};
      // Focus the object's own selection box: no new API needed, and the
      // unpatched fly camera flies at box.center instead of the object.
      view.box = {center: bounds.min.map((value, i) => (value + bounds.max[i]) / 2),
        scale: 2 / Math.max(...bounds.max.map((value, i) => value - bounds.min[i])),
        radius: Math.hypot(...bounds.max.map((value, i) => value - bounds.min[i])) / 2};
      const camera = new ExploreCamera(view, {canvas: fakeCanvas(), windowRef: null});
      assert.equal(camera.focus(), true);
      assertFramed(view, bounds, part.name + " " + mode);
    }
  }
});

test("real s011 boss room: the floor holds the camera at the default speed", {timeout: 300000}, async t => {
  // New surface capability: the collider is introduced by this fix.
  if (!extractionPresent()) { t.skip("FateSR extraction not present (set FATESR_EXTRACTION)."); return; }
  const {meshes, viewBox} = await loadBossRoomFixture();
  const {buildTriangleCollider,nearestTriangleOverlap} = await import("../src/explore-camera.js");
  const collider = buildTriangleCollider(meshes), radius = .01;
  const floor = [11915, 15425, 22550].map((value, i) => (value - viewBox.center[i]) * viewBox.scale);
  let state = {position: [floor[0], floor[1] + .04, floor[2]], yaw: 0, pitch: 0, velocity: [0, 0, 0]};
  let lowest = Infinity, maxDepth = 0;
  for (let step = 0; step < 188; step++) {
    state = integrateFly(state, {up: -1}, {dt: .016, speed: 1.2, smoothing: 14,
      collider, colliderTransform: viewBox, triangleRadius: radius});
    lowest = Math.min(lowest, state.position[1]);
    maxDepth = Math.max(maxDepth, nearestTriangleOverlap(state.position, collider, radius, {transform: viewBox}).depth);
  }
  assert.ok(lowest >= floor[1] - 1e-3, "the camera never falls through the floor: " + lowest + " vs " + floor[1]);
  assert.ok(maxDepth <= radius + 1e-3, "no penetration beyond the radius: " + maxDepth);
});

test("real s011 boss room: a wall blocks the walk and noclip passes it", {timeout: 300000}, async t => {
  // New surface capability: the collider is introduced by this fix.
  if (!extractionPresent()) { t.skip("FateSR extraction not present (set FATESR_EXTRACTION)."); return; }
  const {meshes, viewBox} = await loadBossRoomFixture();
  const {buildTriangleCollider,nearestTriangleOverlap} = await import("../src/explore-camera.js");
  const collider = buildTriangleCollider(meshes), radius = .01;
  const origin = [11915, 15425, 22550].map((value, i) => (value - viewBox.center[i]) * viewBox.scale);
  let start = null, best = -1;
  for (let x = -.2; x <= .2; x += .05) for (let y = .02; y <= .1; y += .02) for (let z = -.2; z <= .2; z += .05) {
    const point = [origin[0] + x, origin[1] + y, origin[2] + z];
    const hit = nearestTriangleOverlap(point, collider, .05, {transform: viewBox});
    const distance = Number.isFinite(hit.distance) ? hit.distance : .05;
    if (distance > best) { best = distance; start = point; }
  }
  assert.ok(start && best > radius, "found a free start with clearance " + best);
  // Walk horizontally in many directions; the shortest blocked one is a wall
  // (the nearest surface overall may be the floor, which only lets it slide).
  const travel = (yaw, collide) => {
    let state = {position: start, yaw, pitch: 0, velocity: [0, 0, 0]};
    let maxDepth = 0;
    for (let i = 0; i < 94; i++) {
      state = integrateFly(state, {forward: 1}, {dt: .016, speed: 2, smoothing: Infinity,
        collider: collide ? collider : null, colliderTransform: viewBox, triangleRadius: radius});
      maxDepth = Math.max(maxDepth, nearestTriangleOverlap(state.position, collider, radius, {transform: viewBox}).depth);
    }
    return {position: state.position, distance: Math.hypot(...state.position.map((value, i) => value - start[i])), maxDepth};
  };
  let wallDirection = null;
  for (let i = 0; i < 24; i++) {
    const yaw = i / 24 * Math.PI * 2;
    const result = travel(yaw, true);
    assert.ok(result.maxDepth <= radius + 1e-3, "no penetration in direction " + i);
    if (!wallDirection || result.distance < wallDirection.result.distance) wallDirection = {yaw, result};
  }
  assert.ok(wallDirection.result.distance < 1.4, "a direction is blocked by the room: " + wallDirection.result.distance);
  const free = travel(wallDirection.yaw, false);
  assert.ok(free.distance > wallDirection.result.distance + .2,
    "noclip passes the wall: " + free.distance + " vs blocked " + wallDirection.result.distance);
});

test("real s011 boss room: the merged triangles are far tighter than the mesh AABBs", {timeout: 300000}, async t => {
  // New surface capability: the collider is introduced by this fix. The
  // sampling grid is the one below; the measured fractions are printed in the
  // assertion messages so the PR can quote exact numbers.
  if (!extractionPresent()) { t.skip("FateSR extraction not present (set FATESR_EXTRACTION)."); return; }
  const {meshes, viewBox} = await loadBossRoomFixture();
  const {buildTriangleCollider,nearestTriangleOverlap} = await import("../src/explore-camera.js");
  const collider = buildTriangleCollider(meshes);
  const meshBoxes = normalizeBoxes(meshes.map(mesh => boundsFromPositions(mesh.positions)).filter(Boolean), viewBox);
  const origin = [11915, 15425, 22550].map((value, i) => (value - viewBox.center[i]) * viewBox.scale);
  let samples = 0, inAabb = 0, nearTriangle = 0;
  for (let x = -.3; x <= .3 + 1e-9; x += .05) for (let y = -.02; y <= .1 + 1e-9; y += .02) for (let z = -.3; z <= .3 + 1e-9; z += .05) {
    const point = [origin[0] + x, origin[1] + y, origin[2] + z];
    samples++;
    if (insideAnyBox(meshBoxes, point)) inAabb++;
    if (nearestTriangleOverlap(point, collider, .01, {transform: viewBox}).index !== null) nearTriangle++;
  }
  const aabbFraction = inAabb / samples, triangleFraction = nearTriangle / samples;
  assert.ok(aabbFraction > .5, "the coarse AABBs call most of the room solid: " + inAabb + "/" + samples);
  assert.ok(triangleFraction < aabbFraction / 2,
    "triangles are tighter: " + nearTriangle + "/" + samples + " vs " + inAabb + "/" + samples);
});
