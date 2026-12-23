// SPDX-License-Identifier: GPL-3.0-only
// Unit tests for the free exploration camera (explore-camera.js).
//
// The camera math is pure: integration, look, collision proxies, mode state.
// One integration test drives the real ModelViewport methods on a prototype
// object with stubbed GL calls, so mode switches are checked against the same
// code the browser runs.
import test from "node:test";
import assert from "node:assert/strict";
import {ModelViewport} from "../src/renderer.js";
import {ExploreCamera,CAMERA_MODES,EXPLORE_DEFAULTS,orbitEye,flyForward,flyBasis,lookDelta,
  createFlyState,movementAxes,integrateFly,aabbContains,insideAnyBox,moveWithCollision,
  boxesFromShapes,boundsFromPositions,isEditableTarget,normalizeBox,normalizeBoxes} from "../src/explore-camera.js";

const close = (a, b, epsilon = 1e-9) => Math.abs(a - b) <= epsilon;
const closeVec = (a, b, epsilon = 1e-9) => a.length === b.length && a.every((x, i) => close(x, b[i], epsilon));

test("orbitEye is the orbit camera's eye formula", () => {
  const eye = orbitEye({yaw: .65, pitch: .32, distance: 4, pan: [1, 2, 3]});
  const cp = Math.cos(.32);
  assert.ok(closeVec(eye, [1 + 4 * Math.sin(.65) * cp, 2 + 4 * Math.sin(.32), 3 + 4 * Math.cos(.65) * cp]));
  assert.deepEqual(orbitEye(), [0, 0, 4]);
});

test("fly basis is orthonormal and flyForward is the reversed orbit offset", () => {
  for (const yaw of [0, .3, -2.1, Math.PI]) {
    const {forward, right} = flyBasis(yaw);
    assert.ok(close(Math.hypot(...forward), 1));
    assert.ok(close(Math.hypot(...right), 1));
    assert.ok(close(forward[0] * right[0] + forward[1] * right[1] + forward[2] * right[2], 0));
    assert.ok(closeVec(flyForward(yaw, 0), forward, 1e-12));
  }
  assert.ok(closeVec(flyForward(0, 0), [0, 0, -1]));
  assert.ok(flyForward(0, .5)[1] < 0, "positive pitch looks down, like the orbit camera");
});

test("lookDelta turns with the drag and clamps the pitch", () => {
  assert.deepEqual(lookDelta(0, 0, 10, 0, .01), {yaw: -.1, pitch: 0});
  assert.deepEqual(lookDelta(0, 0, 0, 10, .01), {yaw: 0, pitch: .1});
  assert.equal(lookDelta(0, 0, 0, 1000, .01).pitch, EXPLORE_DEFAULTS.pitchLimit);
  assert.equal(lookDelta(0, 0, 0, -1000, .01).pitch, -EXPLORE_DEFAULTS.pitchLimit);
  assert.deepEqual(lookDelta(NaN, NaN, NaN, NaN, .01), {yaw: 0, pitch: 0});
});

test("createFlyState starts at the orbit view", () => {
  const orbit = {yaw: .4, pitch: -.2, distance: 3, pan: [1, -2, .5]};
  const state = createFlyState(orbit);
  assert.deepEqual(state.position, orbitEye(orbit));
  assert.equal(state.yaw, .4);
  assert.equal(state.pitch, -.2);
  assert.deepEqual(state.velocity, [0, 0, 0]);
});

test("integrateFly moves on the horizontal plane and vertically with Q/E", () => {
  const start = {position: [0, 0, 0], yaw: 0, pitch: .6, velocity: [0, 0, 0]};
  const forward = integrateFly(start, {forward: 1}, {dt: 1, speed: 1, smoothing: Infinity});
  assert.ok(closeVec(forward.position, [0, 0, -1]), "W moves along -Z at yaw 0 regardless of pitch");
  const up = integrateFly(start, {up: 1}, {dt: 1, speed: 1, smoothing: Infinity});
  assert.ok(closeVec(up.position, [0, 1, 0]), "E moves up");
  const down = integrateFly(start, {up: -1}, {dt: 1, speed: 1, smoothing: Infinity});
  assert.ok(closeVec(down.position, [0, -1, 0]), "Q moves down");
  const strafe = integrateFly(start, {right: 1}, {dt: 1, speed: 1, smoothing: Infinity});
  assert.ok(closeVec(strafe.position, [1, 0, 0]), "D strafes right");
});

test("integrateFly applies the fast multiplier and normalizes diagonals", () => {
  const start = {position: [0, 0, 0], yaw: 0, pitch: 0, velocity: [0, 0, 0]};
  const fast = integrateFly(start, {forward: 1, fast: true}, {dt: 1, speed: 1, smoothing: Infinity});
  assert.ok(closeVec(fast.position, [0, 0, -3]));
  const diagonal = integrateFly(start, {forward: 1, right: 1}, {dt: 1, speed: 1, smoothing: Infinity});
  assert.ok(close(Math.hypot(...diagonal.position), 1), "diagonal speed equals straight speed");
  assert.ok(close(diagonal.position[0], Math.SQRT1_2));
});

test("integrateFly ignores non-positive dt and keeps its input state", () => {
  const start = {position: [1, 2, 3], yaw: .5, pitch: .1, velocity: [.2, 0, 0]};
  const zero = integrateFly(start, {forward: 1}, {dt: 0, smoothing: Infinity});
  assert.ok(closeVec(zero.position, start.position));
  assert.notEqual(zero.position, start.position, "returns a copy");
  const negative = integrateFly(start, {forward: 1}, {dt: -1});
  assert.ok(closeVec(negative.position, start.position));
  assert.ok(closeVec(negative.velocity, start.velocity));
});

test("integrateFly smooths the velocity toward the input", () => {
  const start = {position: [0, 0, 0], yaw: 0, pitch: 0, velocity: [0, 0, 0]};
  const first = integrateFly(start, {forward: 1}, {dt: .016, speed: 1, smoothing: 14});
  assert.ok(close(first.velocity[2], -(1 - Math.exp(-14 * .016)), 1e-12), "starts slow, following the approach rate");
  let state = first;
  for (let i = 0; i < 200; i++) state = integrateFly(state, {forward: 1}, {dt: .016, speed: 1, smoothing: 14});
  assert.ok(close(state.velocity[2], -1, 1e-3), "converges to the target speed");
});

test("walk mode locks the eye height but keeps horizontal movement", () => {
  const start = {position: [0, 2, 0], yaw: 0, pitch: .3, velocity: [0, 0, 0]};
  const step = integrateFly(start, {forward: 1, up: 1}, {dt: 1, speed: 1, smoothing: Infinity, mode: CAMERA_MODES.WALK});
  assert.equal(step.position[1], 2, "height stays at the entered eye level");
  assert.ok(step.position[2] < 0, "horizontal movement still applies");
  assert.equal(step.velocity[1], 0);
});

test("AABB collision blocks, slides and can always escape", () => {
  const box = {min: [-1, -1, -2], max: [1, 1, -1]};
  assert.equal(aabbContains(box, [0, 0, -1.5]), true);
  assert.equal(aabbContains(box, [0, 0, -1]), true, "boundary counts as inside");
  assert.equal(aabbContains(box, [0, 0, 0]), false);
  assert.equal(aabbContains(box, [0, 0, -1.1], .2), true, "radius expands the box");
  assert.equal(insideAnyBox([box], [0, 0, 0]), false);
  // A small step stops at the face instead of entering the box.
  assert.deepEqual(moveWithCollision([0, 0, 0], [0, 0, -.5], [box]), [0, 0, -.5]);
  const stopped = moveWithCollision([0, 0, -.5], [0, 0, -.6], [box]);
  assert.ok(stopped[2] > -1 && stopped[2] <= -.5, "blocked axis stops short of the face");
  // Blocked Z does not cancel X (sliding along the wall).
  const slid = moveWithCollision([0, 0, -.5], [.4, 0, -.6], [box]);
  assert.ok(close(slid[0], .4) && slid[2] > -1, "the free axis still moves");
  // A long step is subdivided instead of tunnelling through the box.
  const long = moveWithCollision([0, 0, 0], [0, 0, -4], [box]);
  assert.ok(long[2] > -1, "a fast step cannot pass through the box");
  // Starting inside a box lets the camera escape instead of trapping it.
  assert.deepEqual(moveWithCollision([0, 0, -1.5], [0, 0, .1], [box]), [0, 0, -1.4]);
  // Noclip is the caller passing no boxes (or collide:false).
  const start = {position: [0, 0, 0], yaw: 0, pitch: 0, velocity: [0, 0, 0]};
  const through = integrateFly(start, {forward: 1}, {dt: 1, speed: 4, smoothing: Infinity, boxes: [box], collide: false});
  assert.ok(through.position[2] < -1.5, "noclip passes through the box");
  const blocked = integrateFly(start, {forward: 1}, {dt: 1, speed: 4, smoothing: Infinity, boxes: [box], collide: true});
  assert.ok(blocked.position[2] > -1 && blocked.position[2] < 0, "collision stops the step before the box");
});

test("collision proxies come from loaded shapes and mesh positions", () => {
  const shape = {corners: [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]
    .map(corner => [corner[0] + 10, corner[1] * 2, corner[2]])};
  assert.deepEqual(boxesFromShapes([shape]), [{min: [9, -2, -1], max: [11, 2, 1]}]);
  assert.deepEqual(boxesFromShapes([{corners: [[0, 0, NaN]]}, null, {}]), []);
  assert.deepEqual(boundsFromPositions(Float32Array.of(-1, 2, 3, 4, -5, 6)), {min: [-1, -5, 3], max: [4, 2, 6]});
  assert.equal(boundsFromPositions(new Float32Array()), null);
  assert.equal(boundsFromPositions(Float32Array.of(NaN, 1, 1)), null);
});

test("normalizeBox maps loaded world proxies into the camera's normalized space", () => {
  assert.deepEqual(normalizeBox({min: [-1, -2, -3], max: [1, 2, 3]}, {center: [1, 2, 3], scale: .5}),
    {min: [-1, -2, -3], max: [0, 0, 0]});
  // The stored corners are ordered before scaling.
  assert.deepEqual(normalizeBox({min: [2, 2, 2], max: [0, 0, 0]}, {center: [1, 1, 1], scale: 1}),
    {min: [-1, -1, -1], max: [1, 1, 1]});
  assert.equal(normalizeBox(null), null);
  assert.deepEqual(normalizeBoxes([{min: [0, 0, 0], max: [1, 1, 1]}, null], {center: [0, 0, 0], scale: 2}),
    [{min: [0, 0, 0], max: [2, 2, 2]}]);
});

test("movementAxes reads the pressed keys", () => {
  assert.deepEqual(movementAxes(new Set()), {forward: 0, right: 0, up: 0, fast: false});
  assert.deepEqual(movementAxes(new Set(["w", "d", "e", "shift"])), {forward: 1, right: 1, up: 1, fast: true});
  assert.deepEqual(movementAxes(new Set(["s", "a", "q"])), {forward: -1, right: -1, up: -1, fast: false});
});

test("isEditableTarget guards inspector controls", () => {
  for (const tagName of ["INPUT", "SELECT", "TEXTAREA", "BUTTON", "OPTION"]) assert.equal(isEditableTarget({tagName}), true, tagName);
  assert.equal(isEditableTarget({isContentEditable: true}), true);
  assert.equal(isEditableTarget({tagName: "CANVAS"}), false);
  assert.equal(isEditableTarget(null), false);
});

// ---- Controller and viewport integration ----

function fakeCanvas() {
  const handlers = new Map();
  return {
    handlers, focused: 0,
    addEventListener(name, fn) { const list = handlers.get(name) ?? []; list.push(fn); handlers.set(name, list); },
    removeEventListener(name, fn) { handlers.set(name, (handlers.get(name) ?? []).filter(x => x !== fn)); },
    focus() { this.focused++; },
    dispatch(name, event) { for (const fn of handlers.get(name) ?? []) fn(event); }
  };
}
const noDefault = () => {};
function fakeViewport() {
  const viewport = Object.create(ModelViewport.prototype);
  Object.assign(viewport, {cameraMode: "orbit", yaw: .65, pitch: .32, distance: 4, pan: [1, 2, 3],
    box: {center: [0, 0, 0], radius: 1, scale: 1}, meshes: [{index: 0}], materialTextures: new Map(),
    requests: 0, request() { this.requests++; }});
  return viewport;
}
const orbitState = view => ({yaw: view.yaw, pitch: view.pitch, distance: view.distance, pan: [...view.pan]});

test("mode switch keeps the scene and the orbit camera untouched", () => {
  const view = fakeViewport(), canvas = fakeCanvas(), camera = new ExploreCamera(view, {canvas, windowRef: null});
  const orbit = orbitState(view);
  assert.equal(camera.setMode(CAMERA_MODES.FLY), CAMERA_MODES.FLY);
  assert.equal(view.cameraMode, CAMERA_MODES.FLY);
  assert.deepEqual(view.fly.position, orbitEye(orbit));
  assert.deepEqual(orbitState(view), orbit, "entering free-fly never moves the orbit camera");
  canvas.dispatch("keydown", {key: "w", target: canvas, preventDefault: noDefault});
  for (let i = 0; i < 8; i++) camera.update(.05);
  assert.notDeepEqual(view.fly.position, orbitEye(orbit), "the free camera actually moved");
  assert.deepEqual(orbitState(view), orbit, "moving never writes the orbit camera");
  assert.equal(view.meshes.length, 1, "the loaded scene is kept");
  assert.deepEqual(view.materialTextures, new Map());
  camera.setMode(CAMERA_MODES.ORBIT);
  assert.equal(view.cameraMode, CAMERA_MODES.ORBIT);
  assert.deepEqual(orbitState(view), orbit, "returning restores the same orbit view");
  assert.ok(view.fly, "the free camera state is retained for the next switch");
});

test("walk mode switches without jumping and keeps the entered height", () => {
  const view = fakeViewport(), canvas = fakeCanvas(), camera = new ExploreCamera(view, {canvas, windowRef: null});
  camera.setMode(CAMERA_MODES.FLY);
  canvas.dispatch("keydown", {key: "w", target: canvas, preventDefault: noDefault});
  for (let i = 0; i < 5; i++) camera.update(.05);
  const position = [...view.fly.position];
  camera.setMode(CAMERA_MODES.WALK);
  assert.deepEqual(view.fly.position, position, "fly -> walk keeps the camera where it was");
  canvas.dispatch("keyup", {key: "w", target: canvas});
  canvas.dispatch("keydown", {key: "e", target: canvas, preventDefault: noDefault});
  for (let i = 0; i < 5; i++) camera.update(.05);
  assert.equal(view.fly.position[1], position[1], "walk locks the eye height");
});

test("reset returns the free camera to the orbit view", () => {
  const view = fakeViewport(), canvas = fakeCanvas(), camera = new ExploreCamera(view, {canvas, windowRef: null});
  camera.setMode(CAMERA_MODES.FLY);
  view.fly.position = [9, 9, 9];
  camera.reset();
  assert.equal(view.yaw, .65);
  assert.equal(view.pitch, .32);
  assert.deepEqual(view.fly.position, orbitEye(orbitState(view)));
  assert.deepEqual(view.fly.velocity, [0, 0, 0]);
});

test("focus frames the current selection in free-fly", () => {
  const view = fakeViewport(), canvas = fakeCanvas(), camera = new ExploreCamera(view, {canvas, windowRef: null});
  // The shader normalizes geometry around box.center, so the selection's
  // centre in camera space is the origin, not box.center itself.
  view.box = {center: [3, 0, 0], radius: 1, scale: 1};
  camera.setMode(CAMERA_MODES.FLY);
  assert.equal(camera.focus(), true);
  const forward = flyForward(view.fly.yaw, view.fly.pitch);
  const toCenter = view.fly.position.map(value => -value);
  const distance = Math.hypot(...toCenter);
  assert.ok(close(distance, view.fitDistance(), 1e-9), "looks at the centre from the fitted distance");
  assert.ok(close(toCenter[0] / distance, forward[0], 1e-9));
  assert.ok(close(toCenter[1] / distance, forward[1], 1e-9));
  assert.ok(close(toCenter[2] / distance, forward[2], 1e-9));
});

test("speed, sensitivity, wheel and noclip", () => {
  const view = fakeViewport(), canvas = fakeCanvas(), camera = new ExploreCamera(view, {canvas, windowRef: null});
  const orbitDistance = view.distance;
  camera.wheel({deltaY: -100, preventDefault: noDefault});
  assert.equal(camera.speed, EXPLORE_DEFAULTS.speed, "the wheel does nothing while orbiting");
  assert.equal(view.distance, orbitDistance);
  camera.setMode(CAMERA_MODES.FLY);
  camera.wheel({deltaY: -100, preventDefault: noDefault});
  assert.ok(camera.speed > EXPLORE_DEFAULTS.speed, "the wheel adjusts speed while exploring");
  assert.equal(view.distance, orbitDistance, "the wheel no longer zooms the orbit camera");
  assert.equal(camera.setSpeed(1e6), EXPLORE_DEFAULTS.maxSpeed);
  assert.equal(camera.setSpeed(-1), EXPLORE_DEFAULTS.minSpeed);
  assert.equal(camera.setSensitivity(9), EXPLORE_DEFAULTS.maxSensitivity);
  assert.ok(close(view.flySensitivity, EXPLORE_DEFAULTS.lookSensitivity * EXPLORE_DEFAULTS.maxSensitivity));
  assert.equal(camera.effectiveCollision(), false, "noclip defaults on");
  camera.setCollision(true);
  assert.equal(camera.effectiveCollision(), false);
  camera.setNoclip(false);
  assert.equal(camera.effectiveCollision(), true);
  camera.setBoxes([{min: [-1, -1, -1], max: [1, 1, 1]}, null]);
  assert.equal(camera.boxes.length, 1);
  assert.match(camera.guideText(), /collision on \(1 loaded box\)/);
  camera.setNoclip(true);
  assert.match(camera.guideText(), /noclip/);
});

test("keyboard focus guard: inspector controls never move the camera", () => {
  const view = fakeViewport(), canvas = fakeCanvas(), camera = new ExploreCamera(view, {canvas, windowRef: null});
  camera.setMode(CAMERA_MODES.FLY);
  const position = [...view.fly.position];
  canvas.dispatch("keydown", {key: "w", target: {tagName: "INPUT"}, preventDefault: noDefault});
  canvas.dispatch("keydown", {key: "w", target: {tagName: "SELECT"}, preventDefault: noDefault});
  canvas.dispatch("keydown", {key: "w", target: {tagName: "BUTTON"}, preventDefault: noDefault});
  for (let i = 0; i < 5; i++) camera.update(.05);
  assert.deepEqual(view.fly.position, position, "keys typed into controls are ignored");
  assert.equal(camera.keys.size, 0);
  canvas.dispatch("keydown", {key: "w", target: canvas, preventDefault: noDefault});
  for (let i = 0; i < 5; i++) camera.update(.05);
  assert.notDeepEqual(view.fly.position, position, "the canvas itself still moves");
  // Orbit mode ignores movement keys entirely.
  camera.setMode(CAMERA_MODES.ORBIT);
  canvas.dispatch("keydown", {key: "w", target: canvas, preventDefault: noDefault});
  assert.equal(camera.keys.size, 0);
});

test("setFlyCamera copies its state and null returns to orbit", () => {
  const view = fakeViewport();
  const state = {position: [1, 2, 3], yaw: .1, pitch: .2, velocity: [.3, 0, 0]};
  view.setFlyCamera(state);
  state.position[0] = 99;
  assert.deepEqual(view.fly.position, [1, 2, 3], "the viewport owns its copy");
  assert.equal(view.cameraMode, "orbit");
  view.setCameraMode("walk");
  assert.equal(view.cameraMode, "walk");
  view.setFlyCamera(null);
  assert.equal(view.fly, null);
  assert.equal(view.cameraMode, "orbit");
  assert.equal(view.setCameraMode("bogus"), "orbit");
});
