// SPDX-License-Identifier: GPL-3.0-only
// Headless-WebGL check of the provoking-vertex correction: a translated DXBC
// pair carries one flat float varying per vertex (11, 22, 33, 44). WebGL
// flattens to the LAST vertex; the correction rotates each triangle so the
// vertex D3D11 would have used as LEADING is last. The test draws the
// uncorrected order (expects the last vertex) and the corrected order (expects
// the leading vertex) for a triangle list and for a strip, and reads the
// centre pixel back. Synthetic DXBC only; no game bytes are embedded.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp, readFile, realpath, rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {readBrowserAsset} from "../tools/browser-assets.mjs";
import {browserAssets as assets} from "../tools/modules.mjs";
import {dxbcP2FlatPair} from "./dxbc-fixtures.mjs";

const SIZE = 64;
const page = [
  "<!doctype html><meta charset=\"utf-8\"><title>Provoking vertex</title>",
  "<script type=\"module\">",
  "window.viewerError = null;",
  "window.viewerReady = Promise.all([import(\"./provoking.js\"), import(\"./dxbc-glsl.js\"), import(\"./renderer.js\")]).then(([provoking, dxbcGlsl, renderer]) => {",
  "  window.provoking = provoking; window.dxbcGlsl = dxbcGlsl; window.ModelViewport = renderer.ModelViewport;",
  "  return true;",
  "}, error => {",
  "  window.viewerError = String(error);",
  "  return false;",
  "});",
  "</script>"
].join("\n");

// Every vertex carries a distinct flat value in the red channel and the four
// clip-space positions cover the whole viewport as a quad, so the centre pixel
// is always inside whichever triangle was drawn last.
function scene(payload) {
  const decode = text => Uint8Array.from(atob(text), character => character.charCodeAt(0));
  const translated = window.dxbcGlsl.translateShaderPair({vs: decode(payload.vs), ps: decode(payload.ps)});
  const canvas = document.createElement("canvas");
  canvas.width = payload.size; canvas.height = payload.size;
  const gl = canvas.getContext("webgl2", {alpha: false, antialias: false, depth: false, preserveDrawingBuffer: true});
  if (!gl) return {supported: false};
  const compile = (type, source) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error("GLSL compile failed: " + gl.getShaderInfoLog(shader) + " source: " + source);
    }
    return shader;
  };
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, translated.vertexShader));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, translated.fragmentShader));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error("GLSL link failed: " + gl.getProgramInfoLog(program));
  gl.useProgram(program);
  // Byte-exact flat values: the UNORM8 target reads k/255 back as k.
  const attributeData = {
    a_position0: [-1, -1, 0, 1, 1, -1, 0, 1, -1, 1, 0, 1, 1, 1, 0, 1],
    a_color0: [11, 0, 0, 1, 22, 0, 0, 1, 33, 0, 0, 1, 44, 0, 0, 1].map((value, i) => i % 4 === 0 ? value / 255 : value)
  };
  translated.attributes.forEach(attribute => {
    const location = gl.getAttribLocation(program, attribute.name);
    if (location !== attribute.location) throw new Error("Attribute location mismatch for " + attribute.name);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, 4, gl.FLOAT, false, 0, 0);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(attributeData[attribute.name]), gl.STATIC_DRAW);
  });
  gl.viewport(0, 0, payload.size, payload.size);
  gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.disable(gl.DEPTH_TEST);
  // The two strip triangles partition the quad, so each case reads a pixel
  // that is inside the triangle it is about: (16,16) for [0,1,2] and (48,48)
  // for [2,1,3]. Both are pixel centres well away from every edge.
  const read = (indices, x, y) => {
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(indices), gl.STATIC_DRAW);
    gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_INT, 0);
    const pixel = new Uint8Array(4);
    gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    gl.deleteBuffer(buffer);
    return [...pixel];
  };
  return {
    supported: true,
    error: gl.getError(),
    varyings: translated.varyings.map(varying => ({name: varying.name, interpolation: varying.interpolation})),
    draws: {
      list: read([0, 1, 2], 16, 16),
      listCorrected: read(window.provoking.provokingTriangles([0, 1, 2], "triangles"), 16, 16),
      strip: read([0, 1, 2, 2, 1, 3], 48, 48),
      stripCorrected: read(window.provoking.provokingTriangles([0, 1, 2, 3], "triangle-strip"), 48, 48)
    }
  };
}

// End-to-end wiring: ModelViewport derives the correction flag from the
// program it actually draws. The preview program has no flat varying; a
// caller-supplied flat program activates the rotation at upload time.
function viewportScene(size) {
  const VS = `#version 300 es
in vec3 aPosition; in vec3 aNormal; in vec2 aUV;
flat out vec4 vFlat;
// aNormal feeds the green channel so every attribute stays active.
void main(){ vFlat=vec4(aUV.x,aNormal.x,0.0,1.0); gl_Position=vec4(aPosition,1.0); }`;
  const PS = `#version 300 es
precision highp float;
flat in vec4 vFlat; out vec4 oColor;
void main(){ oColor=vFlat; }`;
  const canvas = () => {
    const element = document.createElement("canvas");
    element.style.width = size + "px"; element.style.height = size + "px";
    document.body.appendChild(element);
    return element;
  };
  const preview = new window.ModelViewport(canvas());
  const view = new window.ModelViewport(canvas(), {vs: VS, fs: PS});
  // A translated DXBC pair uses its own input signature (a_position0,
  // a_color0, ...). Until the viewer maps that layout, the viewport must
  // reject it with a clear error instead of a later GL_INVALID_VALUE.
  const translatedVS = `#version 300 es
in vec4 a_position0; in vec4 a_color0;
out vec4 v_color0;
void main(){ v_color0=a_color0; gl_Position=a_position0; }`;
  const translatedPS = `#version 300 es
precision highp float;
in vec4 v_color0; out vec4 oColor;
void main(){ oColor=v_color0; }`;
  let interfaceError = null;
  try { new window.ModelViewport(canvas(), {vs: translatedVS, fs: translatedPS}); }
  catch (error) { interfaceError = String(error.message); }
  // An integer attribute type passes name validation but would fail with
  // GL_INVALID_OPERATION (1282) at draw time, so it must be rejected up front.
  const integerVS = `#version 300 es
in ivec3 aPosition; in vec3 aNormal; in vec2 aUV;
out vec4 vColor;
void main(){ vColor=vec4(vec3(aPosition)+aNormal,aUV.x); gl_Position=vec4(0.0); }`;
  const integerPS = `#version 300 es
precision highp float;
in vec4 vColor; out vec4 oColor;
void main(){ oColor=vColor; }`;
  let typeError = null;
  // Count program creation/deletion across the rejected construction: a
  // rejected pair must not leave its linked program on the GPU.
  const proto = WebGL2RenderingContext.prototype;
  const originalCreate = proto.createProgram, originalDelete = proto.deleteProgram;
  const programCounts = {made: 0, deleted: 0};
  proto.createProgram = function (...args) { programCounts.made++; return originalCreate.apply(this, args); };
  proto.deleteProgram = function (...args) { programCounts.deleted++; return originalDelete.apply(this, args); };
  try { new window.ModelViewport(canvas(), {vs: integerVS, fs: integerPS}); }
  catch (error) { typeError = String(error.message); }
  finally { proto.createProgram = originalCreate; proto.deleteProgram = originalDelete; }
  const flat = view.flatVaryings;
  view.grid = false;
  // A quad as the expanded strip list the G1M parser produces; the red
  // channel carries the per-vertex flat value.
  const mesh = () => ({positions: new Float32Array([-1,-1,0, 1,-1,0, -1,1,0, 1,1,0]),
    normals: new Float32Array([0,0,1, 0,0,1, 0,0,1, 0,0,1]),
    uvs: new Float32Array([11/255,0, 22/255,0, 33/255,0, 44/255,0]),
    indices: Uint32Array.of(0,1,2,2,1,3), leading: Uint8Array.of(0,1)});
  const read = (x, y) => {
    view.draw();
    const pixel = new Uint8Array(4);
    view.gl.readPixels(x, y, 1, 1, view.gl.RGBA, view.gl.UNSIGNED_BYTE, pixel);
    return [...pixel];
  };
  view.setModel([mesh()]);
  const corrected = {lowLeft: read(16,16), upRight: read(48,48)};
  view.flatVaryings = false;
  view.setModel([mesh()]);
  const uncorrected = {lowLeft: read(16,16), upRight: read(48,48)};
  // A rejected skinned upload must not leave GPU objects behind or the
  // half-built VAO bound. The flat program declares no aJoints/aWeights.
  const gl = view.gl, counts = {made: 0, deleted: 0};
  const wrap = (name, isMake) => {
    const original = gl[name].bind(gl);
    gl[name] = function (...args) { if (isMake) counts.made++; else counts.deleted++; return original(...args); };
  };
  wrap("createVertexArray", true); wrap("createBuffer", true);
  wrap("deleteVertexArray", false); wrap("deleteBuffer", false);
  let uploadError = null;
  try {
    view.upload({positions: new Float32Array(9), normals: new Float32Array(9), indices: Uint32Array.of(0,1,2),
      skin: {joints: new Uint8Array(3), weights: new Float32Array(3)}});
  } catch (error) { uploadError = String(error.message); }
  const unbound = gl.getParameter(gl.VERTEX_ARRAY_BINDING) === null;
  return {previewFlat: preview.flatVaryings, flat, corrected, uncorrected,
    interfaceError, typeError, programCounts, uploadError, counts, unbound};
}

test("flat varyings take the D3D leading vertex after the index rotation", {timeout: 120000}, async t => {
  const profile = await mkdtemp(path.join(os.tmpdir(), "eigetsu-provoking-browser-"));
  const server = createServer(async (request, response) => {
    const pathname = new URL(request.url, "http://127.0.0.1").pathname;
    if (request.method === "GET" && pathname === "/") {
      response.writeHead(200, {"Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store"}).end(page);
      return;
    }
    const name = pathname.slice(1);
    if (request.method !== "GET" || !assets.has(name)) { response.writeHead(404).end(); return; }
    try {
      const bytes = await readBrowserAsset(name, import.meta.url);
      response.writeHead(200, {"Content-Type": assets.get(name), "Cache-Control": "no-store"}).end(bytes);
    } catch { response.writeHead(500).end(); }
  });
  let cdp;
  t.after(async () => {
    if (cdp) {
      try { await cdp.call("Browser.close"); } catch {}
      cdp.close();
    }
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    const actual = await realpath(profile);
    if (path.dirname(actual) !== await realpath(os.tmpdir()) || !path.basename(actual).startsWith("eigetsu-provoking-browser-")) {
      throw new Error("Refusing to remove an unexpected browser profile path.");
    }
    await rm(actual, {recursive: true, force: true, maxRetries: 6, retryDelay: 200});
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const executable = await findChromium();
  const {browser, endpoint, exited} = await launchChromium(executable, profile);
  t.after(async () => {
    if (browser.exitCode === null && browser.signalCode === null) browser.kill();
    await Promise.race([exited, delay(3000, undefined, {ref: false})]);
  });
  cdp = await connectCDP(endpoint);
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
  await send("Page.getFrameTree");
  await send("Page.navigate", {url: "http://127.0.0.1:" + server.address().port + "/"});
  const ready = await waitFor(async () => {
    try { return await evaluate("!!(window.provoking && window.dxbcGlsl && window.ModelViewport)"); } catch { return false; }
  }, "provoking browser modules", 15000).catch(() => false);
  if (!ready) {
    const reason = await evaluate("window.viewerError || 'the browser modules were never defined'");
    throw new Error("The browser modules did not load: " + reason);
  }
  const pair = dxbcP2FlatPair();
  const rendered = await evaluate("(" + scene.toString() + ")(" + JSON.stringify({
    vs: Buffer.from(pair.vs).toString("base64"), ps: Buffer.from(pair.ps).toString("base64"), size: SIZE
  }) + ")");
  if (!rendered.supported) {
    t.skip("WebGL2 unavailable in this headless browser; the provoking-vertex check was skipped.");
    return;
  }
  assert.equal(rendered.error, 0, "WebGL error while drawing");
  assert.deepEqual(rendered.varyings.find(varying => varying.name === "v_color0"),
    {name: "v_color0", interpolation: "flat"}, "the translated COLOR varying is flat");
  // Red channel carries the per-vertex flat value (11, 22, 33, 44).
  assert.equal(rendered.draws.list[0], 33, "uncorrected WebGL flattens to the last vertex");
  assert.equal(rendered.draws.listCorrected[0], 11, "corrected list takes the D3D leading vertex");
  assert.equal(rendered.draws.strip[0], 44, "uncorrected strip takes the newest vertex");
  assert.equal(rendered.draws.stripCorrected[0], 22, "corrected strip takes the D3D oldest (leading) vertex");
  t.diagnostic("flat values: list last=" + rendered.draws.list[0] + " corrected=" + rendered.draws.listCorrected[0] +
    "; strip last=" + rendered.draws.strip[0] + " corrected=" + rendered.draws.stripCorrected[0]);
  // The same correction through the real ModelViewport, not just the helper.
  const viewport = await evaluate("(" + viewportScene.toString() + ")(" + SIZE + ")");
  assert.equal(viewport.previewFlat, false, "the preview program has no flat varying, so its rendering is untouched");
  assert.equal(viewport.flat, true, "a caller-supplied flat program activates the correction");
  assert.match(viewport.interfaceError ?? "", /must declare aPosition/, "a translated-interface pair is rejected with a clear error, not GL_INVALID_VALUE");
  assert.match(viewport.typeError ?? "", /aPosition must be a float attribute/, "an integer attribute type is rejected up front");
  assert.deepEqual(viewport.programCounts, {made: 1, deleted: 1}, "a rejected pair deletes its linked program");
  assert.match(viewport.uploadError ?? "", /does not declare aJoints/, "a skinned upload without skin attributes is rejected");
  assert.deepEqual(viewport.counts, {made: 0, deleted: 0}, "a rejected upload allocates no GPU objects");
  assert.equal(viewport.unbound, true, "a rejected upload leaves no VAO bound");
  assert.equal(viewport.uncorrected.lowLeft[0], 33, "uncorrected viewport flattens to the newest strip vertex");
  assert.equal(viewport.uncorrected.upRight[0], 44);
  assert.equal(viewport.corrected.lowLeft[0], 11, "corrected viewport takes the D3D leading vertex");
  assert.equal(viewport.corrected.upRight[0], 22);
  t.diagnostic("viewport flat values: corrected " + viewport.corrected.lowLeft[0] + "/" + viewport.corrected.upRight[0] +
    " uncorrected " + viewport.uncorrected.lowLeft[0] + "/" + viewport.uncorrected.upRight[0]);
});
