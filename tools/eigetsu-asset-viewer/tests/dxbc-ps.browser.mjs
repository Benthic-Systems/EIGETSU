// SPDX-License-Identifier: GPL-3.0-only
// Headless-WebGL execution of the minimal pixel-shader path: the P2 (vertex
// colours), P3 (single textured material) and P5 (alpha discard) synthetic
// DXBC pairs are translated by the real dxbc-glsl.js, rendered offscreen and
// compared with a CPU reference over the stable interior of the triangle.
// Synthetic DXBC and a synthetic texture only; no game bytes are embedded.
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
import {
  dxbcP2Pair, dxbcP3Pair, dxbcP5Pair,
  dxbcShader, dxbcInstruction, dxbcRegister, dxbcInputPs, dxbcOpcode, dxbcRegisterType
} from "./dxbc-fixtures.mjs";

const SIZE = 64;
const MAGENTA = [255, 0, 255, 255];

// The masked interface of a real corpus pair (VS baaa42b0 / PS 23e5f916 from
// oracle5: TEXCOORD3 and TEXCOORD4 written as xyz but read as xyzw, TEXCOORD5
// written only as w but read as xyzw). The instruction bodies are minimal
// synthetic DXBC: the real pair's stream needs opcodes outside the subset.
// The pixel shader sums the reconciled inputs, so the render proves the
// injected defaults: w = 1 for TEXCOORD3 and x/y/z = 0 for TEXCOORD5.
function maskedPair() {
  const r = dxbcRegister, R = dxbcRegisterType, op = dxbcOpcode, ins = dxbcInstruction;
  const vs = dxbcShader({stage: "vs",
    inputs: [{name: "POSITION", register: 0, mask: 0x0f, usedMask: 0x0f},
      {name: "TEXCOORD", register: 1, mask: 0x0f, usedMask: 0x0f}],
    outputs: [{name: "SV_Position", systemValue: 1, register: 0, mask: 0x0f, usedMask: 0},
      {name: "TEXCOORD", index: 3, register: 1, mask: 0x7, usedMask: 0x7},
      {name: "TEXCOORD", index: 5, register: 2, mask: 0x8, usedMask: 0x8}],
    code: [ins(op.dclGlobalFlags), ins(op.dclInput, r(R.input, 0)), ins(op.dclInput, r(R.input, 1)),
      ins(op.dclOutputSiv, r(R.output, 0), 1), ins(op.dclOutput, r(R.output, 1, 0x7)),
      ins(op.dclOutput, r(R.output, 2, 0x8)),
      ins(op.mov, r(R.output, 0), r(R.input, 0, 0xe4, {swizzle: true})),
      ins(op.mov, r(R.output, 1), r(R.input, 1, 0xe4, {swizzle: true})),
      ins(op.mov, r(R.output, 2), r(R.input, 1, 0xe4, {swizzle: true})),
      ins(op.ret)]});
  const ps = dxbcShader({stage: "ps",
    inputs: [{name: "TEXCOORD", index: 3, register: 1, mask: 0x0f, usedMask: 0x0f},
      {name: "TEXCOORD", index: 5, register: 2, mask: 0x0f, usedMask: 0x0f}],
    outputs: [{name: "SV_Target", register: 0, mask: 0x0f, usedMask: 0}],
    code: [ins(op.dclGlobalFlags), dxbcInputPs({register: 1, mask: 0xf}), dxbcInputPs({register: 2, mask: 0xf}),
      ins(op.dclOutput, r(R.output, 0)), ins(op.dclTemps, 1),
      ins(op.add, r(R.temp, 0), r(R.input, 1, 0xe4, {swizzle: true}), r(R.input, 2, 0xe4, {swizzle: true})),
      ins(op.mov, r(R.output, 0), r(R.temp, 0, 0xe4, {swizzle: true})),
      ins(op.ret)]});
  return {vs, ps};
}
// The attribute holds exact UNORM byte values, so TEXCOORD3 fixed is
// (64/255, 128/255, 191/255, 1) and TEXCOORD5 fixed is (0, 0, 0, 0); the sum is
// (64/255, 128/255, 191/255, 1) regardless of the UNORM rounding mode.
const MASKED_ATTRIBUTE = [64 / 255, 128 / 255, 191 / 255, 0];
const MASKED = [64, 128, 191, 255];

const page = [
  "<!doctype html><meta charset=\"utf-8\"><title>DXBC PS</title>",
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

// The same 4x4 texture everywhere: the red channel is the alpha-test mask
// (0 keeps, 255 discards - D3D's discard predicate), green/blue encode the
// texel position and alpha carries the mask complement so P3 compares all
// four channels. The discard case therefore has exact expected coverage.
const TEXELS = [];
for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
  const mask = (x + y) % 2 ? 0 : 255;
  TEXELS.push(mask, x * 60 + 20, y * 60 + 20, 255 - mask);
}
const texelAt = (x, y) => TEXELS.slice((y * 4 + x) * 4, (y * 4 + x) * 4 + 4);

// Clip-space triangle (w = 1) covering the lower half of the viewport.
const POSITIONS = [-0.5, -0.5, 0, 1, 0.5, -0.5, 0, 1, 0, 0.5, 0, 1];

function scene(payload) {
  const decode = text => Uint8Array.from(atob(text), character => character.charCodeAt(0));
  const translated = window.dxbcGlsl.translateShaderPair({vs: decode(payload.vs), ps: decode(payload.ps)});
  const canvas = document.createElement("canvas");
  canvas.width = payload.size; canvas.height = payload.size;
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
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error("GLSL link failed: " + gl.getProgramInfoLog(program));
  gl.useProgram(program);
  translated.attributes.forEach((attribute, index) => {
    const location = gl.getAttribLocation(program, attribute.name);
    if (location !== index) throw new Error("Attribute location mismatch for " + attribute.name + ": " + location);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, 4, gl.FLOAT, false, 0, 0);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(payload.attributes[index]), gl.STATIC_DRAW);
  });
  if (payload.texture) {
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 4, 4, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(payload.texture));
    translated.combinedSamplers.forEach((combined, unit) => {
      gl.uniform1i(gl.getUniformLocation(program, combined.uniform), unit);
    });
  }
  gl.viewport(0, 0, payload.size, payload.size);
  gl.disable(gl.BLEND);
  gl.disable(gl.CULL_FACE);
  gl.clearColor(1, 0, 1, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  const pixels = new Uint8Array(payload.size * payload.size * 4);
  gl.readPixels(0, 0, payload.size, payload.size, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  let binary = "";
  for (let i = 0; i < pixels.length; i += 0x8000) binary += String.fromCharCode.apply(null, pixels.subarray(i, i + 0x8000));
  return {supported: true, pixels: btoa(binary), error: gl.getError()};
}

const base64 = bytes => Buffer.from(bytes).toString("base64");

// --- CPU reference ---------------------------------------------------------
const pixelOf = ndc => (ndc + 1) / 2 * SIZE;
const triangle = [[POSITIONS[0], POSITIONS[1]], [POSITIONS[4], POSITIONS[5]], [POSITIONS[8], POSITIONS[9]]]
  .map(([x, y]) => [pixelOf(x), pixelOf(y)]);

function barycentric(x, y) {
  const [a, b, c] = triangle;
  const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
  const w0 = ((b[0] - x) * (c[1] - y) - (c[0] - x) * (b[1] - y)) / area;
  const w1 = ((c[0] - x) * (a[1] - y) - (a[0] - x) * (c[1] - y)) / area;
  const w2 = 1 - w0 - w1;
  return [w0, w1, w2];
}
function edgeMargin(x, y) {
  return Math.min(...triangle.map((a, i) => {
    const b = triangle[(i + 1) % 3];
    return Math.abs(((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / Math.hypot(b[0] - a[0], b[1] - a[1]));
  }));
}
const toByte = value => Math.max(0, Math.min(255, Math.round(value * 255)));

// Expected RGBA8 per pixel: null means the magenta clear colour.
function reference(mode) {
  const expected = new Map();
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const px = x + 0.5, py = y + 0.5;
    if (edgeMargin(px, py) <= 0.5) continue; // edge band: not compared
    const bary = barycentric(px, py);
    if (bary.some(value => value < 0)) continue; // outside: clear
    if (mode === "colour") {
      const vertexColours = [[1, 0, 0, 1], [0, 1, 0, 0.5], [0, 0, 1, 0.25]];
      const colour = [0, 1, 2, 3].map(c => bary.reduce((sum, weight, i) => sum + weight * vertexColours[i][c], 0));
      expected.set(y * SIZE + x, colour.map(toByte));
    } else if (mode === "masked") {
      expected.set(y * SIZE + x, MASKED);
    } else {
      const uvs = [[0.1, 0.1], [0.9, 0.2], [0.3, 0.9]];
      const uv = [0, 1].map(c => bary.reduce((sum, weight, i) => sum + weight * uvs[i][c], 0));
      const tx = Math.max(0, Math.min(3, Math.floor(uv[0] * 4)));
      const ty = Math.max(0, Math.min(3, Math.floor(uv[1] * 4)));
      const texel = texelAt(tx, ty);
      if (mode === "discard" && texel[0] !== 0) continue; // discarded: clear
      expected.set(y * SIZE + x, texel);
    }
  }
  return expected;
}

test("translated pixel shaders render interpolated, textured and discarded output in WebGL2", {timeout: 120000}, async t => {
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

  const scenes = [
    {name: "P2 interpolated vertex colours", mode: "colour", pair: dxbcP2Pair(),
      attributes: [POSITIONS, [1, 0, 0, 1, 0, 1, 0, 0.5, 0, 0, 1, 0.25]]},
    {name: "P3 single textured material", mode: "texture", pair: dxbcP3Pair(), texture: TEXELS,
      attributes: [POSITIONS, [0.1, 0.1, 0, 0, 0.9, 0.2, 0, 0, 0.3, 0.9, 0, 0]]},
    {name: "P5 alpha discard", mode: "discard", pair: dxbcP5Pair(), texture: TEXELS,
      attributes: [POSITIONS, [0.1, 0.1, 0, 0, 0.9, 0.2, 0, 0, 0.3, 0.9, 0, 0]]},
    {name: "masked VS/PS interface (corpus masks)", mode: "masked", pair: maskedPair(),
      attributes: [POSITIONS, [...MASKED_ATTRIBUTE, ...MASKED_ATTRIBUTE, ...MASKED_ATTRIBUTE]]}
  ];
  for (const entry of scenes) {
    const rendered = await evaluate("(" + scene.toString() + ")(" + JSON.stringify({
      vs: base64(entry.pair.vs), ps: base64(entry.pair.ps), size: SIZE,
      attributes: entry.attributes, texture: entry.texture ?? null
    }) + ")");
    if (!rendered.supported) {
      t.diagnostic("WebGL2 unavailable in this headless browser; the PS rendering was skipped.");
      return;
    }
    assert.equal(rendered.error, 0, "WebGL error in " + entry.name);
    const pixels = Buffer.from(rendered.pixels, "base64");
    assert.equal(pixels.length, SIZE * SIZE * 4);
    const expected = reference(entry.mode);
    assert.ok(expected.size > 150, "expected a large stable interior for " + entry.name + ", got " + expected.size);
    let compared = 0;
    const mismatches = [];
    for (const [index, rgba] of expected) {
      const at = index * 4;
      const actual = [pixels[at], pixels[at + 1], pixels[at + 2], pixels[at + 3]];
      compared++;
      // Interpolated colours may round one UNORM step differently; texel and
      // coverage comparisons are exact.
      const tolerance = entry.mode === "colour" ? 1 : 0;
      if (rgba.some((value, c) => Math.abs(value - actual[c]) > tolerance)) {
        mismatches.push("(" + (index % SIZE) + "," + Math.floor(index / SIZE) + ") expected " + rgba.join(",") + " got " + actual.join(","));
      }
    }
    // Every stable pixel the reference does not expect must be the magenta
    // clear colour: outside the triangle, and - for the discard case - inside
    // it where the fragment was discarded, i.e. discard really removed the
    // fragment instead of writing a zero-alpha colour.
    let clearChecked = 0;
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const index = y * SIZE + x;
      if (expected.has(index) || edgeMargin(x + 0.5, y + 0.5) <= 0.5) continue;
      const at = index * 4;
      const actual = [pixels[at], pixels[at + 1], pixels[at + 2], pixels[at + 3]];
      clearChecked++;
      if (actual.some((value, c) => value !== MAGENTA[c])) {
        mismatches.push("(" + x + "," + y + ") expected the clear colour, got " + actual.join(","));
      }
    }
    if (mismatches.length) assert.fail(mismatches.length + " pixel mismatches in " + entry.name + ": " + mismatches.slice(0, 8).join(" "));
    t.diagnostic(entry.name + ": " + compared + " stable pixels compared, " + clearChecked +
      " clear pixels checked, 0 mismatches" + (entry.mode === "colour" ? " (UNORM tolerance 1)" : " (exact)"));
  }
});
