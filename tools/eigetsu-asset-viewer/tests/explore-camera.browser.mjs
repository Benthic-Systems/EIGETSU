// SPDX-License-Identifier: GPL-3.0-only
// Browser regression: the free exploration camera controls.
//
// Runs in a real browser (headless Chromium by default, Brave when
// CHROMIUM_PATH points at it). The probe drives the same DOM events the viewer
// listens to - keyboard, pointer drag, wheel - against a ModelViewport with
// synthetic stage meshes, and checks that the scene and the orbit camera are
// preserved while exploring.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp, readFile, realpath, rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {readBrowserAsset} from "../tools/browser-assets.mjs";
import {browserAssets as assets} from "../tools/modules.mjs";

test("free exploration camera: move, look, collide, reset and keep the scene", {timeout: 180000}, async t => {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "eigetsu-explore-"));
  const server = createServer(async (req, res) => {
    const pathname = new URL(req.url, "http://127.0.0.1").pathname;
    if (req.method !== "GET") { res.writeHead(405).end(); return; }
    try {
      if (pathname === "/probe.html") {
        res.writeHead(200, {"Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store"})
          .end("<!doctype html><meta charset=utf-8><title>explore camera</title><body></body>");
        return;
      }
      const name = pathname.slice(1) || "probe.html";
      if (!assets.has(name)) { res.writeHead(404).end(); return; }
      const bytes = await readBrowserAsset(name, import.meta.url);
      res.writeHead(200, {"Content-Type": assets.get(name), "Cache-Control": "no-store"}).end(bytes);
    } catch { res.writeHead(500).end(); }
  });
  let launched = null, cdp = null;
  t.after(async () => {
    if (cdp) { try { await cdp.call("Browser.close"); } catch {} cdp.close(); }
    if (launched?.browser && launched.browser.exitCode === null && launched.browser.signalCode === null) launched.browser.kill();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    const actual = await realpath(profile), parent = await realpath(os.tmpdir());
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("eigetsu-explore-"))
      throw new Error("Refusing to remove an unexpected browser profile path.");
    await rm(actual, {recursive: true, force: true, maxRetries: 6, retryDelay: 200});
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  launched = await launchChromium(executable, profile);
  cdp = await connectCDP(launched.endpoint);
  const {targetId} = await cdp.call("Target.createTarget", {url: "about:blank"});
  const {sessionId} = await cdp.call("Target.attachToTarget", {targetId, flatten: true});
  const send = (method, params) => cdp.call(method, params, sessionId);
  const evaluate = async expression => {
    const response = await send("Runtime.evaluate", {expression, returnByValue: true, awaitPromise: true});
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text);
    return response.result.value;
  };
  await send("Page.enable");
  await send("Runtime.enable");
  const navigation = await send("Page.navigate", {url: "http://127.0.0.1:" + server.address().port + "/probe.html"});
  if (navigation.errorText) throw new Error(navigation.errorText);
  await waitFor(() => evaluate('document.readyState === "complete"'), "probe page");

  const expression = `(async () => {
    const {ModelViewport} = await import("./renderer.js");
    const {ExploreCamera,orbitEye,flyForward,insideAnyBox} = await import("./explore-camera.js");
    const out = {};
    const canvas = document.createElement("canvas");
    canvas.width = 640; canvas.height = 480;
    canvas.style.width = "640px"; canvas.style.height = "480px";
    canvas.tabIndex = 0;
    document.body.append(canvas);
    // Synthetic stage: six quads spread along X, each its own material.
    const quad = x => ({positions: new Float32Array([x, 0, 0, x + 1, 0, 0, x, 1, 0]),
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), uvs: new Float32Array([0, 0, 1, 0, 0, 1]),
      indices: new Uint32Array([0, 1, 2]), material: 0, hasUV: true, paletteIndex: 0, leading: null});
    const texture = {width: 2, height: 2, rgba: new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255])};
    const meshes = [];
    for (let i = 0; i < 6; i++) meshes.push({...quad(i), index: i, material: i});
    const view = new ModelViewport(canvas);
    view.grid = false;
    view.setModel(meshes);
    view.setMaterialTextures(new Map([[0, texture]]));
    canvas.setPointerCapture = () => {};
    canvas.releasePointerCapture = () => {};
    const camera = new ExploreCamera(view, {canvas});
    canvas.focus();
    const key = (type, value, extra = {}) => canvas.dispatchEvent(new KeyboardEvent(type, {key: value, bubbles: true, cancelable: true, ...extra}));
    const frames = count => new Promise(resolve => {
      let left = count;
      const tick = () => (--left <= 0 ? resolve() : requestAnimationFrame(tick));
      requestAnimationFrame(tick);
    });
    const readback = () => {
      const w = canvas.width, h = canvas.height, px = new Uint8Array(w * h * 4);
      view.gl.readPixels(0, 0, w, h, view.gl.RGBA, view.gl.UNSIGNED_BYTE, px);
      let nonZero = 0;
      for (let i = 3; i < px.length; i += 4) if (px[i]) nonZero++;
      return nonZero;
    };
    const orbitState = () => ({yaw: view.yaw, pitch: view.pitch, distance: view.distance, pan: [...view.pan]});
    const sceneState = () => ({meshes: view.meshes, meshCount: view.meshes.length,
      textures: view.materialTextures, box: view.box});
    view.draw();
    out.rendered = readback();
    const orbitBefore = orbitState(), sceneBefore = sceneState();

    // 1. Keyboard movement through the real animation loop.
    camera.setMode("fly");
    const flyStart = [...view.fly.position];
    key("keydown", "w");
    await frames(20);
    key("keyup", "w");
    out.loopMoved = Math.hypot(...view.fly.position.map((v, i) => v - flyStart[i]));
    // 2. Deterministic vertical and horizontal steps.
    view.setFlyCamera({position: [0, 0, 0], yaw: 0, pitch: 0, velocity: [0, 0, 0]});
    key("keydown", "e");
    for (let i = 0; i < 10; i++) camera.update(.05);
    key("keyup", "e");
    out.vertical = view.fly.position[1];
    key("keydown", "w");
    for (let i = 0; i < 10; i++) camera.update(.05);
    key("keyup", "w");
    out.forward = view.fly.position[2];
    // 3. Pointer look moves the free camera only.
    const flyYaw = view.fly.yaw;
    canvas.dispatchEvent(new PointerEvent("pointerdown", {pointerId: 1, pointerType: "mouse", clientX: 100, clientY: 100, button: 0, bubbles: true}));
    canvas.dispatchEvent(new PointerEvent("pointermove", {pointerId: 1, pointerType: "mouse", clientX: 140, clientY: 120, bubbles: true}));
    canvas.dispatchEvent(new PointerEvent("pointerup", {pointerId: 1, pointerType: "mouse", clientX: 140, clientY: 120, button: 0, bubbles: true}));
    out.lookChanged = view.fly.yaw !== flyYaw;
    out.orbitKeptWhileFlying = JSON.stringify(orbitState()) === JSON.stringify(orbitBefore);
    // 4. Wheel adjusts speed in free-fly and still zooms in orbit.
    const speedBefore = camera.speed, distanceBefore = view.distance;
    canvas.dispatchEvent(new WheelEvent("wheel", {deltaY: -100, bubbles: true, cancelable: true}));
    out.wheelSpeed = camera.speed > speedBefore;
    out.wheelKeptOrbit = view.distance === distanceBefore;
    // 5. Mode switch keeps the scene and the orbit view.
    camera.setMode("orbit");
    camera.setMode("fly");
    const sceneAfter = sceneState();
    out.sceneKept = sceneAfter.meshes === sceneBefore.meshes && sceneAfter.meshCount === sceneBefore.meshCount &&
      sceneAfter.textures === sceneBefore.textures && sceneAfter.box === sceneBefore.box;
    out.orbitKept = JSON.stringify(orbitState()) === JSON.stringify(orbitBefore);
    // 6. Walk mode locks the entered height.
    view.setFlyCamera({position: [0, 1, 0], yaw: 0, pitch: 0, velocity: [0, 0, 0]});
    camera.setMode("walk");
    key("keydown", "e");
    for (let i = 0; i < 10; i++) camera.update(.05);
    key("keyup", "e");
    out.walkHeight = view.fly.position[1];
    // 7. Collision blocks against loaded boxes, noclip passes through.
    view.setFlyCamera({position: [0, 0, 0], yaw: 0, pitch: 0, velocity: [0, 0, 0]});
    // Identity view box: the loaded proxy and the camera share one space here.
    view.box = {center: [0, 0, 0], scale: 1, radius: 1};
    camera.setBoxes([{min: [-.5, -.5, -1], max: [.5, .5, -.2]}]);
    camera.setCollision(true);
    camera.setNoclip(false);
    camera.setMode("fly");
    key("keydown", "w");
    for (let i = 0; i < 60; i++) camera.update(.05);
    key("keyup", "w");
    out.blockedZ = view.fly.position[2];
    camera.setNoclip(true);
    key("keydown", "w");
    for (let i = 0; i < 60; i++) camera.update(.05);
    key("keyup", "w");
    out.noclipZ = view.fly.position[2];
    // 8. Reset returns to the orbit view, focus frames the selection. The
    // shader normalizes geometry around box.center, so the camera-space centre
    // of the selection is the origin, not box.center itself.
    camera.reset();
    out.resetMatches = JSON.stringify(view.fly.position) === JSON.stringify(orbitEye(orbitState()));
    view.box = {center: [3, 0, 0], radius: 1, scale: 1};
    camera.focus();
    const toCenter = view.fly.position.map(value => -value);
    const distance = Math.hypot(...toCenter), forward = flyForward(view.fly.yaw, view.fly.pitch);
    out.focusDistance = distance;
    out.focusForward = [toCenter[0] / distance, toCenter[1] / distance, toCenter[2] / distance]
      .every((value, i) => Math.abs(value - forward[i]) < 1e-9);
    // 9. One noclip state drives the checkbox and the N shortcut, and turning
    // noclip off inside a volume pushes the camera out instead of trapping it.
    const {applyStageCameraControls} = await import("./explore-camera.js");
    view.box = {center: [0, 0, 0], scale: 1, radius: 1};
    const controls = {mode: document.createElement("select"), speed: document.createElement("input"),
      look: document.createElement("input"), collision: document.createElement("input"),
      noclip: document.createElement("input"), guide: document.createElement("p")};
    camera.setCollision(true);
    camera.setNoclip(true);
    applyStageCameraControls(camera, controls);
    out.noclipChecked = controls.noclip.checked === true && camera.noclip === true;
    key("keydown", "n");
    applyStageCameraControls(camera, controls);
    out.noclipAfterKey = camera.noclip === false && controls.noclip.checked === false;
    camera.setNoclip(true);
    view.setFlyCamera({position: [0, 0, 0], yaw: 0, pitch: 0, velocity: [0, 0, 0]});
    camera.setBoxes([{min: [-.5, -.5, -.5], max: [.5, .5, .5]}]);
    camera.setNoclip(false);
    out.noclipInside = {noclip: camera.noclip, effective: camera.effectiveCollision(),
      position: view.fly.position, inside: insideAnyBox(camera.boxes, view.fly.position),
      resolve: camera.lastResolve, mode: camera.mode};
    out.noclipInsideResolved = !insideAnyBox(camera.boxes, view.fly.position) && camera.lastResolve.pushed > 0;
    out.noclipCollisionActive = camera.effectiveCollision();
    // 10. Existing selection and bounding-box overlay controls still work.
    view.selectSubmesh(2);
    out.selected = view.selected;
    const selectedBox = view.box;
    view.selectSubmesh(-1);
    out.selectionRestored = view.selected === -1 && view.box !== selectedBox;
    view.setStageInstanceOverlay([{type: "box", center: [10, 0, 0], extents: [1, 1, 1], rotation: [[1, 0, 0], [0, 1, 0], [0, 0, 1]]}]);
    view.setStageInstanceVisible(false);
    out.boundingBox = view.stageInstance.count === 24 && view.stageInstanceVisible === false;
    view.setStageInstanceVisible(true);
    // 11. The view still renders after all the mode changes.
    view.box = {center: [3, 0, 0], scale: 1, radius: 1};
    camera.setMode("orbit");
    camera.reset();
    view.draw();
    out.renderedAfter = readback();
    camera.destroy();
    return out;
  })()`;
  const result = await evaluate(expression);
  assert.ok(result.rendered > 0, "the synthetic stage renders");
  assert.ok(result.loopMoved > 0, "holding W through the animation loop moves the camera");
  assert.ok(result.vertical > 0, "E moves the camera up");
  assert.ok(result.forward < 0, "W moves the camera forward");
  assert.equal(result.lookChanged, true, "a pointer drag looks around");
  assert.equal(result.orbitKeptWhileFlying, true, "looking never writes the orbit camera");
  assert.equal(result.wheelSpeed, true, "the wheel adjusts the speed in free-fly");
  assert.equal(result.wheelKeptOrbit, true, "the wheel does not zoom while exploring");
  assert.equal(result.sceneKept, true, "switching modes keeps the loaded scene");
  assert.equal(result.orbitKept, true, "switching modes keeps the orbit view");
  assert.equal(result.walkHeight, 1, "walk mode keeps the entered eye height");
  assert.ok(result.blockedZ > -.2, "collision stops the camera before the box: " + result.blockedZ);
  assert.ok(result.noclipZ < -1, "noclip passes through the box: " + result.noclipZ);
  assert.equal(result.resetMatches, true, "reset returns to the orbit view");
  assert.ok(result.focusDistance > 0, "focus frames the box");
  assert.equal(result.focusForward, true, "focus looks at the selection centre");
  assert.equal(result.noclipChecked, true, "the noclip checkbox starts from the camera state");
  assert.equal(result.noclipAfterKey, true, "the N shortcut and the checkbox stay in sync");
  assert.equal(result.noclipInsideResolved, true, "disabling noclip inside a volume pushes the camera out: " + JSON.stringify(result.noclipInside));
  assert.equal(result.noclipCollisionActive, true, "collision is effective after noclip is turned off");
  assert.equal(result.selected, 2, "submesh selection still works");
  assert.equal(result.selectionRestored, true, "clearing the selection restores the full model box");
  assert.equal(result.boundingBox, true, "the stage instance bounding-box overlay still toggles");
  assert.ok(result.renderedAfter > 0, "the view still renders after the camera changes");
});
