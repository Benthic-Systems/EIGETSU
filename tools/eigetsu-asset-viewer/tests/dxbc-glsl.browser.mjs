// SPDX-License-Identifier: GPL-3.0-only
// Headless-WebGL check for the DXBC -> GLSL ES 3.00 P0 translation: the
// translated synthetic P0 pair is rendered offscreen in WebGL2 and the raw
// readPixels bytes are compared with the S0 native D3D11 reference
// expectations (64x64 RGBA8, opaque magenta clear, a 1,152-pixel triangle of
// exact (0,0,0,0), inclusive [0,w] clipping and the LESS_EQUAL far plane).
// Synthetic DXBC only; no game bytes are embedded.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp, readFile, realpath, rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {createHash} from "node:crypto";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {readBrowserAsset} from "../tools/browser-assets.mjs";
import {browserAssets as assets} from "../tools/modules.mjs";
import {dxbcP0Pair, dxbcP1Pair} from "./dxbc-fixtures.mjs";
import {multiply} from "../src/skeleton.js";
import {parseG1S} from "../src/g1s.js";

const SIZE = 64;
const MAGENTA = [255, 0, 255, 255];
const TRANSPARENT = [0, 0, 0, 0];

// S0 native reference cases (same triangle, z/w and depth settings).
const CASES = [
  {name: "A_minimal", z: 0.5, w: 1, covered: 1152},
  {name: "C4_near_exact_w2", z: 0, w: 2, covered: 1152},
  {name: "C5_far_exact_w2", z: 2, w: 2, covered: 1152},
  {name: "C1_below_w1", z: -0.5, w: 1, covered: 0},
  {name: "C2_above_w1", z: 1.5, w: 1, covered: 0},
  {name: "D1_lequal_far_exact", z: 1, w: 1, depthClear: 1, covered: 1152},
  {name: "D2_lequal_occluded", z: 0.5, w: 1, depthClear: 0.25, covered: 0},
  {name: "D3_lequal_passes", z: 0.5, w: 1, depthClear: 0.75, covered: 1152}
];

const page = [
  "<!doctype html><meta charset=\"utf-8\"><title>DXBC GLSL</title>",
  "<script type=\"module\">",
  "window.viewerError = null;",
  "window.viewerReady = import(\"./dxbc-glsl.js\").then(module => {",
  "  window.dxbcGlsl = module;",
  "  return true;",
  "}, error => {",
  "  window.viewerError = String(error);",
  "  return false;",
  "});",
  "</script>"
].join("\n");

// Same clip-space triangle as S0, with xy scaled by w so every case keeps
// the same NDC footprint (the S0 C3/C4/C5 vertices did the same).
const triangle = (z, w) => [
  -0.75 * w, -0.75 * w, z, w,
   0.75 * w, -0.75 * w, z, w,
   0,        0.75 * w, z, w
];

// Runs in the page: translate, compile, render every case, read back pixels.
function renderScript({vs, ps}) {
  const cases = CASES.map(item => ({
    name: item.name, vertices: triangle(item.z, item.w),
    depthClear: item.depthClear ?? 1, depth: item.depthClear !== undefined
  }));
  return `(() => {
  const decode = text => Uint8Array.from(atob(text), character => character.charCodeAt(0));
  const translated = window.dxbcGlsl.translateShaderPair({
    vs: decode(${JSON.stringify(vs.toString("base64"))}),
    ps: decode(${JSON.stringify(ps.toString("base64"))})
  });
  const canvas = document.createElement("canvas");
  canvas.width = ${SIZE}; canvas.height = ${SIZE};
  const gl = canvas.getContext("webgl2", {alpha: true, antialias: false, depth: true, preserveDrawingBuffer: true});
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
  const location = gl.getAttribLocation(program, "a_position0");
  if (location !== 0 || translated.attributes[0].location !== 0) throw new Error("Attribute location mismatch: " + location);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.enableVertexAttribArray(location);
  gl.vertexAttribPointer(location, 4, gl.FLOAT, false, 0, 0);
  gl.viewport(0, 0, ${SIZE}, ${SIZE});
  gl.disable(gl.BLEND);
  gl.disable(gl.CULL_FACE);
  gl.getError();
  const results = {};
  for (const item of ${JSON.stringify(cases)}) {
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(item.vertices), gl.STATIC_DRAW);
    gl.clearColor(1, 0, 1, 1);
    gl.clearDepth(item.depthClear);
    if (item.depth) { gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); } else gl.disable(gl.DEPTH_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const pixels = new Uint8Array(${SIZE} * ${SIZE} * 4);
    gl.readPixels(0, 0, ${SIZE}, ${SIZE}, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    let binary = "";
    for (let i = 0; i < pixels.length; i += 0x8000) binary += String.fromCharCode.apply(null, pixels.subarray(i, i + 0x8000));
    results[item.name] = {pixels: btoa(binary), error: gl.getError()};
  }
  return {supported: true, attributeLocation: location, cases: results};
})()`;
}

// Signed pixel distance to the triangle edges, in GL pixel space (y up). The
// triangle is CCW there, so positive means inside.
function edgeDistances(x, y) {
  const p = [x + 0.5, y + 0.5];
  const vertices = [[8, 8], [56, 8], [32, 56]];
  const distances = [];
  for (let i = 0; i < 3; i++) {
    const a = vertices[i], b = vertices[(i + 1) % 3];
    const ex = b[0] - a[0], ey = b[1] - a[1];
    distances.push((ex * (p[1] - a[1]) - ey * (p[0] - a[0])) / Math.hypot(ex, ey));
  }
  return distances;
}

function classify(pixels) {
  const covered = new Set(), unexpected = [];
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const at = (y * SIZE + x) * 4;
    const rgba = [pixels[at], pixels[at + 1], pixels[at + 2], pixels[at + 3]];
    if (rgba.every((value, i) => value === TRANSPARENT[i])) { covered.add(y * SIZE + x); continue; }
    if (!rgba.every((value, i) => value === MAGENTA[i])) unexpected.push({x, y, rgba});
  }
  return {covered, unexpected};
}

test("translated P0 pair renders the S0 reference in WebGL2", {timeout: 120000}, async t => {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "eigetsu-dxbc-browser-"));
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
    if (path.dirname(actual) !== await realpath(os.tmpdir()) || !path.basename(actual).startsWith("eigetsu-dxbc-browser-")) {
      throw new Error("Refusing to remove an unexpected browser profile path.");
    }
    await rm(actual, {recursive: true, force: true, maxRetries: 6, retryDelay: 200});
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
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
    try { return await evaluate("!!window.dxbcGlsl"); } catch { return false; }
  }, "dxbc-glsl browser module", 15000).catch(() => false);
  if (!ready) {
    const reason = await evaluate("window.viewerError || 'window.dxbcGlsl was never defined'");
    throw new Error("The browser module did not load: " + reason);
  }

  const {vs, ps} = dxbcP0Pair();
  const rendered = await evaluate(renderScript({vs, ps}));
  if (!rendered.supported) {
    t.diagnostic("WebGL2 unavailable in this headless browser; the WebGL comparison was skipped.");
    return;
  }
  assert.equal(rendered.attributeLocation, 0);
  for (const item of CASES) {
    const entry = rendered.cases[item.name];
    assert.ok(entry, "missing case " + item.name);
    assert.equal(entry.error, 0, "WebGL error in " + item.name);
    const pixels = Buffer.from(entry.pixels, "base64");
    assert.equal(pixels.length, SIZE * SIZE * 4);
    const {covered, unexpected} = classify(pixels);
    if (unexpected.length) {
      assert.fail(unexpected.length + " pixels are neither the exact PS colour nor the clear colour (" + item.name + "): " +
        unexpected.slice(0, 8).map(pixel => "(" + pixel.x + "," + pixel.y + ") " + pixel.rgba.join(",")).join(" "));
    }
    assert.equal(covered.size, item.covered, "covered pixel count for " + item.name);
    if (!item.covered) continue; // nothing rasterised: the stable-pixel map is all outside
    // Stable pixels: further than half a pixel from every triangle edge must
    // agree with the analytic coverage; the edge band itself is reported.
    let stableInside = 0, stableOutside = 0, edgeBand = 0, mismatched = [];
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const distances = edgeDistances(x, y);
      const margin = Math.min(...distances.map(Math.abs));
      const inside = Math.min(...distances) > 0;
      const isCovered = covered.has(y * SIZE + x);
      if (margin <= 0.5) { edgeBand++; continue; }
      if (inside) { stableInside++; if (!isCovered) mismatched.push({x, y, expected: "covered"}); }
      else { stableOutside++; if (isCovered) mismatched.push({x, y, expected: "clear"}); }
    }
    if (mismatched.length) {
      assert.fail(mismatched.length + " stable pixels disagree with the analytic triangle (" + item.name + "): " +
        mismatched.slice(0, 8).map(m => "(" + m.x + "," + m.y + ") expected " + m.expected).join(" "));
    }
    if (item.name === "A_minimal") {
      assert.ok(stableInside > 900, "expected a large stable interior, got " + stableInside);
      assert.ok(stableOutside > 2500, "expected a large stable exterior, got " + stableOutside);
      t.diagnostic("A_minimal: covered " + covered.size + " (S0: 1152), stable interior " + stableInside +
        ", stable exterior " + stableOutside + ", edge band " + edgeBand + " pixels");
      const predicted = new Set();
      for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) if (Math.min(...edgeDistances(x, y)) > 0) predicted.add(y * SIZE + x);
      const extra = [...covered].filter(key => !predicted.has(key));
      const missing = [...predicted].filter(key => !covered.has(key));
      assert.equal(extra.length + missing.length, 0,
        "analytic coverage differs from the rasteriser: extra " + extra.length + ", missing " + missing.length);
    }
  }
});
// --- P1: translated mW2P matrix against the native reference ----------------

// S2 native reference (Verified on an RTX 5070 and WARP, bit-identical):
// with mW2P rows c0=(2,1,0,3), c1=(0,3,1,5), c2=(1,0,4,7), c3=(0,0,0,1) and
// v0=(1,2,3,1), the VS clip output is (5,7,14,35) and z_ndc = 14/35 = 0.4.
const NATIVE_MATRIX = [2, 1, 0, 3, 0, 3, 1, 5, 1, 0, 4, 7, 0, 0, 0, 1];
const NATIVE_VERTEX = [1, 2, 3, 1];
const NATIVE_CLIP = [5, 7, 14, 35];
const P1_VS_ID = "f5e2ead8cba253b41cc94bebcf35ae3da0036580";
const P1_PS_ID = "731539b9a8e8fda1757debbf56d6903d604cd5ae";
const P1_G1S = process.env.EIGETSU_P1_G1S ??
  "E:\\FateSR-Private-Extraction-f2daff3\\payloads\\b6e28c40\\0x38f972af\\00008623af70_1466cda8.g1s";

// Runs in the page: translate, compile, capture gl_Position through transform
// feedback and optionally rasterise one triangle. payload.columns is the mat4
// uniform data (column-major: the four cbuffer registers), payload.vertices
// are vec4 attributes, payload.triangle is an optional 3-vertex draw.
function p1Scene(payload) {
  const SIZE = 64;
  const decode = text => Uint8Array.from(atob(text), character => character.charCodeAt(0));
  const translated = window.dxbcGlsl.translateShaderPair({vs: decode(payload.vs), ps: decode(payload.ps)});
  const canvas = document.createElement("canvas");
  canvas.width = SIZE; canvas.height = SIZE;
  const gl = canvas.getContext("webgl2", {alpha: true, antialias: false, depth: false, preserveDrawingBuffer: true});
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
  gl.transformFeedbackVaryings(program, ["gl_Position"], gl.INTERLEAVED_ATTRIBS);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error("GLSL link failed: " + gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const location = gl.getAttribLocation(program, "a_position0");
  if (location !== 0 || translated.attributes[0].location !== 0) throw new Error("Attribute location mismatch: " + location);
  const uniform = translated.uniforms[0];
  const uniformLocation = gl.getUniformLocation(program, uniform.glslName);
  if (uniformLocation === null) throw new Error("Uniform is not active: " + uniform.glslName);
  gl.uniformMatrix4fv(uniformLocation, false, new Float32Array(payload.columns));
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.enableVertexAttribArray(location);
  gl.vertexAttribPointer(location, 4, gl.FLOAT, false, 0, 0);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(payload.vertices), gl.STATIC_DRAW);
  const feedback = gl.createBuffer();
  gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, feedback);
  gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, payload.vertices.length * 4, gl.STATIC_DRAW);
  gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, feedback);
  gl.enable(gl.RASTERIZER_DISCARD);
  gl.beginTransformFeedback(gl.POINTS);
  gl.drawArrays(gl.POINTS, 0, payload.vertices.length / 4);
  gl.endTransformFeedback();
  gl.disable(gl.RASTERIZER_DISCARD);
  const clip = new Float32Array(payload.vertices.length);
  gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, feedback);
  gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, clip);
  const result = {supported: true, attributeLocation: location, uniform: uniform.glslName, clip: Array.from(clip), error: gl.getError()};
  if (payload.triangle) {
    gl.viewport(0, 0, SIZE, SIZE);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.clearColor(1, 0, 1, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(payload.triangle), gl.STATIC_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const pixels = new Uint8Array(SIZE * SIZE * 4);
    gl.readPixels(0, 0, SIZE, SIZE, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    let binary = "";
    for (let i = 0; i < pixels.length; i += 0x8000) binary += String.fromCharCode.apply(null, pixels.subarray(i, i + 0x8000));
    result.pixels = btoa(binary);
  }
  return result;
}

const base64 = bytes => Buffer.from(bytes).toString("base64");
// Column-major mat4 times a column vector.
const transform = (columns, p) =>
  [0, 1, 2, 3].map(i => [0, 1, 2, 3].reduce((sum, j) => sum + columns[j * 4 + i] * p[j], 0));
// The translator's D3D -> GL depth conversion, so the comparison can undo it.
const toGlClip = clip => [clip[0], clip[1], 2 * clip[2] - clip[3], clip[3]];
function assertClose(actual, expected, tolerance, label) {
  assert.ok(Math.abs(actual - expected) <= tolerance, label + ": " + actual + " != " + expected);
}

// Viewport-space vertices (GL y up) of the fixture triangle from its clips.
function pixelTriangle(clips) {
  const points = clips.map(clip => {
    const ndc = [clip[0] / clip[3], clip[1] / clip[3]];
    return [(ndc[0] + 1) / 2 * SIZE, (ndc[1] + 1) / 2 * SIZE];
  });
  const area = (points[1][0] - points[0][0]) * (points[2][1] - points[0][1]) -
    (points[2][0] - points[0][0]) * (points[1][1] - points[0][1]);
  return area < 0 ? [points[0], points[2], points[1]] : points;
}
function triangleEdgeDistances(triangle, x, y) {
  const p = [x + 0.5, y + 0.5];
  return triangle.map((a, i) => {
    const b = triangle[(i + 1) % 3];
    const ex = b[0] - a[0], ey = b[1] - a[1];
    return (ex * (p[1] - a[1]) - ey * (p[0] - a[0])) / Math.hypot(ex, ey);
  });
}

test("translated P1 pair reproduces the native mW2P reference in WebGL2", {timeout: 120000}, async t => {
  const fixtureColumns = [...NATIVE_MATRIX];
  const triangleVertices = [
    1, 2, 3, 1,       // v0: the natively measured vertex
    -1, 0, 0.5, 2,
    1, -1, 0.5, 1.5
  ];
  // The viewer's own matrix composition (skeleton.multiply is column-major):
  // a model transform through a perspective camera, bound with no transpose.
  const perspective = (aspect, fov = Math.PI / 4, far = 100) => {
    const f = 1 / Math.tan(fov / 2), n = 0.02;
    return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + n) / (n - far), -1, 0, 0, 2 * far * n / (n - far), 0]);
  };
  const lookAt = (eye, target, up = [0, 1, 0]) => {
    const sub = (a, b) => a.map((value, i) => value - b[i]);
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const norm = a => { const length = Math.hypot(...a) || 1; return a.map(value => value / length); };
    const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);
    const z = norm(sub(eye, target));
    const x = norm(cross(up, z));
    const y = cross(z, x);
    return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
  };
  const model = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0.25, 0.5, -1.5, 1]);
  const viewer = multiply(multiply(perspective(1), lookAt([0, 1, 3], [0, 0, 0])), model);
  const viewerVertices = [0.25, -0.25, 0.5, 1, 0.5, 0.25, -0.25, 1];

  // The real P1 pair, read in place; absent extraction skips this scenario.
  let realPair = null;
  try {
    const bytes = await readFile(P1_G1S);
    const set = parseG1S(bytes);
    const slice = blob => bytes.subarray(blob.offset, blob.offset + blob.size);
    let vsIndex = -1;
    set.graph.shaderTables.vs.programIndices.forEach((blobIndex, index) => {
      if (vsIndex < 0 && createHash("sha1").update(slice(set.blobs[blobIndex])).digest("hex") === P1_VS_ID) vsIndex = index;
    });
    if (vsIndex >= 0) {
      const entry = set.graph.indexEntries.find(item => item.vs === vsIndex);
      const vs = slice(set.blobs[set.graph.shaderTables.vs.programIndices[vsIndex]]);
      const ps = slice(set.blobs[set.graph.shaderTables.ps.programIndices[entry.ps]]);
      if (createHash("sha1").update(ps).digest("hex") === P1_PS_ID) realPair = {vs, ps};
    }
  } catch (error) {
    if (!["ENOENT", "ENOTDIR", "EACCES", "EPERM"].includes(error.code)) throw error;
  }
  if (!realPair) t.diagnostic("P1 extraction not mounted or pair not found; the real-pair scenario is skipped: " + P1_G1S);

  const synthetic = dxbcP1Pair();
  const scenarios = [
    {name: "synthetic fixture triangle", pair: synthetic, columns: fixtureColumns, vertices: triangleVertices, triangle: triangleVertices},
    {name: "viewer model/camera matrix", pair: synthetic, columns: [...viewer], vertices: viewerVertices, triangle: null},
    ...(realPair ? [{name: "real P1 pair", pair: realPair, columns: fixtureColumns, vertices: triangleVertices, triangle: triangleVertices}] : [])
  ];

  // Boilerplate shared with the P0 test: serve src/ and drive one page.
  const profile = await mkdtemp(path.join(os.tmpdir(), "eigetsu-dxbc-browser-"));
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
    if (path.dirname(actual) !== await realpath(os.tmpdir()) || !path.basename(actual).startsWith("eigetsu-dxbc-browser-")) {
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
    try { return await evaluate("!!window.dxbcGlsl"); } catch { return false; }
  }, "dxbc-glsl browser module", 15000).catch(() => false);
  if (!ready) {
    const reason = await evaluate("window.viewerError || 'window.dxbcGlsl was never defined'");
    throw new Error("The browser module did not load: " + reason);
  }

  for (const scenario of scenarios) {
    const rendered = await evaluate("(" + p1Scene.toString() + ")(" + JSON.stringify({
      vs: base64(scenario.pair.vs), ps: base64(scenario.pair.ps),
      columns: scenario.columns, vertices: scenario.vertices, triangle: scenario.triangle
    }) + ")");
    if (!rendered.supported) {
      t.diagnostic("WebGL2 unavailable in this headless browser; the P1 comparison was skipped.");
      return;
    }
    assert.equal(rendered.attributeLocation, 0);
    assert.equal(rendered.uniform, "mW2P");
    assert.equal(rendered.error, 0, "WebGL error in " + scenario.name);
    // Exact clip results against the weighted convention p*M = sum(component * register).
    const clipVertices = [];
    for (let at = 0; at < rendered.clip.length; at += 4) clipVertices.push(rendered.clip.slice(at, at + 4));
    clipVertices.forEach((clip, index) => {
      const vertex = scenario.vertices.slice(index * 4, index * 4 + 4);
      const expected = toGlClip(transform(scenario.columns, vertex));
      for (let component = 0; component < 4; component++) {
        assertClose(clip[component], expected[component], 1e-5,
          scenario.name + " clip[" + index + "][" + component + "]");
      }
    });
    if (scenario.columns === fixtureColumns) {
      // The natively measured vertex, exactly as read back by D3D11.
      const clip = rendered.clip.slice(0, 4);
      for (let component = 0; component < 4; component++) {
        assertClose(clip[component], toGlClip(NATIVE_CLIP)[component], 1e-5, "native clip[" + component + "]");
      }
      assertClose((clip[2] / clip[3] + 1) / 2, 0.4, 1e-6, "native z_ndc");
      assertClose(clip[3], 35, 1e-5, "native w");
      t.diagnostic(scenario.name + " v0 clip " + clip.map(value => value.toFixed(6)).join(", ") +
        " -> z_ndc " + ((clip[2] / clip[3] + 1) / 2).toFixed(6) + " (native " + NATIVE_CLIP.join(", ") + ", z_ndc 0.4)");
    }
    if (!scenario.triangle) continue;
    const pixels = Buffer.from(rendered.pixels, "base64");
    assert.equal(pixels.length, SIZE * SIZE * 4);
    const covered = new Set(), unexpected = [];
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const at = (y * SIZE + x) * 4;
      const rgba = [pixels[at], pixels[at + 1], pixels[at + 2], pixels[at + 3]];
      if (rgba.every((value, i) => value === [0, 0, 0, 255][i])) { covered.add(y * SIZE + x); continue; }
      if (!rgba.every((value, i) => value === MAGENTA[i])) unexpected.push({x, y, rgba});
    }
    if (unexpected.length) {
      assert.fail(unexpected.length + " pixels are neither the exact PS colour nor the clear colour (" + scenario.name + "): " +
        unexpected.slice(0, 8).map(pixel => "(" + pixel.x + "," + pixel.y + ") " + pixel.rgba.join(",")).join(" "));
    }
    const triangle = pixelTriangle(clipVertices);
    let stableInside = 0, stableOutside = 0, edgeBand = 0, mismatched = [];
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const distances = triangleEdgeDistances(triangle, x, y);
      const margin = Math.min(...distances.map(Math.abs));
      const inside = Math.min(...distances) > 0;
      const isCovered = covered.has(y * SIZE + x);
      if (margin <= 0.5) { edgeBand++; continue; }
      if (inside) { stableInside++; if (!isCovered) mismatched.push({x, y, expected: "covered"}); }
      else { stableOutside++; if (isCovered) mismatched.push({x, y, expected: "clear"}); }
    }
    if (mismatched.length) {
      assert.fail(mismatched.length + " stable pixels disagree with the measured mW2P projection (" + scenario.name + "): " +
        mismatched.slice(0, 8).map(item => "(" + item.x + "," + item.y + ") expected " + item.expected).join(" "));
    }
    assert.ok(stableInside > 200, "expected a large stable interior, got " + stableInside);
    assert.ok(stableOutside > 2000, "expected a large stable exterior, got " + stableOutside);
    t.diagnostic(scenario.name + ": covered " + covered.size + ", stable interior " + stableInside +
      ", stable exterior " + stableOutside + ", edge band " + edgeBand + " pixels");
  }
});

