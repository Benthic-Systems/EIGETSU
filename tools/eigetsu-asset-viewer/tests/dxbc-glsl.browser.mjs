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
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {browserAssets as assets} from "../tools/modules.mjs";
import {dxbcP0Pair} from "./dxbc-fixtures.mjs";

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
      const bytes = await readFile(new URL("../src/" + name, import.meta.url));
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
