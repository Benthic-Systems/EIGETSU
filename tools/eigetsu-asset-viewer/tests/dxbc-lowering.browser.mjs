// SPDX-License-Identifier: GPL-3.0-only
// Headless-WebGL check for the bitfield and buffer-texture lowerings: four
// synthetic DXBC vertex shaders are translated by the real dxbc-glsl.js,
// compiled in WebGL 2 and executed with transform feedback, and every captured
// 32-bit result is compared with the reference model in bitfield-reference.mjs.
// The buffer is an RGBA32UI texture of deterministic words uploaded by the
// page, addressed through the lowering's texelFetch coordinate math.
//
// Observability: gl_Position is the only output the vertex subset can write,
// and points outside the clip volume are not captured by transform feedback,
// so each shader puts its two result words in x and y and makes the point
// always survive clipping: w is +inf, z is 0 (so the D3D -> GL depth
// conversion yields -inf). x/y are captured bit-exactly; z/w are checked as
// the constants they are. Cases whose result would be a non-finite float are
// skipped (a NaN never passes clipping) - they stay covered by the unit test's
// bit-equivalence corpus.
// Synthetic DXBC only; no game bytes are embedded.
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
  dxbcShader, dxbcInstruction, dxbcRegister, dxbcDclResource, dxbcBufferLd, dxbcP0Pair,
  dxbcOpcode, dxbcRegisterType
} from "./dxbc-fixtures.mjs";
import {referenceBfi, referenceBfeU, referenceBfeI, referenceBrev} from "./bitfield-reference.mjs";

const page = [
  "<!doctype html><meta charset=\"utf-8\"><title>DXBC lowering</title>",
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

const scratchF32 = new Float32Array(1);
const scratchU32 = new Uint32Array(scratchF32.buffer);
const floatOf = bits => { scratchU32[0] = bits >>> 0; return scratchF32[0]; };
const bitsOf = value => { scratchF32[0] = value; return scratchU32[0]; };

// Deterministic buffer words: 8 RGBA32UI texels = 32 words.
const BUFFER_WORDS = Array.from({length: 32}, (_, i) => Math.imul(0x9e3779b9, i + 1) >>> 0);
// Exercise raw payloads without passing them through floating-point attributes.
BUFFER_WORDS.splice(0, 8, 0x7fc12345, 0x7f812345, 0xffc54321, 0x00000001,
  0x80000001, 0x007fffff, 0x7f800000, 0xff800000);
const bufferWord = word => word < BUFFER_WORDS.length ? BUFFER_WORDS[word] : 0;
const isDenormal = bits => (bits & 0x7f800000) === 0 && (bits & 0x007fffff) !== 0;

const positionElement = {name: "SV_Position", index: 0, systemValue: 1, componentType: 3, register: 0, mask: 0x0f, usedMask: 0};
const inputElement = register => ({name: ["POSITION", "TEXCOORD", "COLOR", "BLENDINDICES"][register], register, mask: 0x0f, usedMask: 0x0f});
const input = (register, swizzle = 0xe4) => dxbcRegister(dxbcRegisterType.input, register, swizzle, {swizzle: true});
const temp = (register, swizzle = 0xe4) => dxbcRegister(dxbcRegisterType.temp, register, swizzle, {swizzle: true});

const dxbcScalar = value => [0x00004001, value >>> 0];

// A vertex shader: buffer declaration, the given code, then the clip-safe
// tail (z = 0, w = +inf) and the position write.
function vertexShader(code, inputs) {
  return dxbcShader({
    stage: "vs",
    inputs: inputs.map(inputElement),
    outputs: [positionElement],
    code: [
      dxbcInstruction(dxbcOpcode.dclGlobalFlags),
      dxbcDclResource({register: 0, components: 0x4444}),
      ...inputs.map(register => dxbcInstruction(dxbcOpcode.dclInput, dxbcRegister(dxbcRegisterType.input, register))),
      dxbcInstruction(dxbcOpcode.dclOutputSiv, dxbcRegister(dxbcRegisterType.output, 0), 1),
      dxbcInstruction(dxbcOpcode.dclTemps, 2),
      ...code,
      dxbcInstruction(dxbcOpcode.bfi, dxbcRegister(dxbcRegisterType.temp, 0, 4), dxbcScalar(0), dxbcScalar(0), dxbcScalar(0), dxbcScalar(0)),
      dxbcInstruction(dxbcOpcode.bfi, dxbcRegister(dxbcRegisterType.temp, 0, 8), dxbcScalar(0), dxbcScalar(0), dxbcScalar(0), dxbcScalar(0x7f800000)),
      dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0), temp(0, 0xe4)),
      dxbcInstruction(dxbcOpcode.ret)
    ]
  });
}

// Each scenario computes two result words into r0.x / r0.y.
const OFFSETS = [0, 1, 8, 16, 31, 32, 33, -1];
const WIDTHS = [0, 1, 8, 16, 31, 32, 33, -1];
const BASES = [0, 0xffffffff, 0x80000000, 0xaaaaaaaa, 0x55555555, 0xdeadbeef];
const CASES = [
  ...Array.from({length: 24}, (_, i) => ({
    base: BASES[i % BASES.length],
    offset: OFFSETS[i % OFFSETS.length],
    width: WIDTHS[(i * 3) % WIDTHS.length],
    offset2: OFFSETS[(i * 5) % OFFSETS.length],
    width2: WIDTHS[(i * 7) % WIDTHS.length],
    offset3: OFFSETS[(i * 11) % OFFSETS.length],
    width3: WIDTHS[(i * 13) % WIDTHS.length],
    element: i % 9
  })),
  // Boundary cases: width 32 has low five bits zero.
  ...Array.from({length: 9}, (_, element) => ({base: 0, offset: 0, width: 32, offset2: 0, width2: 32, offset3: 0, width3: 32, element}))
];

const fourLoads = [
  dxbcBufferLd({dst: dxbcRegister(dxbcRegisterType.temp, 1, 1), address: input(3)}),
  dxbcBufferLd({dst: dxbcRegister(dxbcRegisterType.temp, 1, 2), address: input(3)}),
  dxbcBufferLd({dst: dxbcRegister(dxbcRegisterType.temp, 1, 4), address: input(3)}),
  dxbcBufferLd({dst: dxbcRegister(dxbcRegisterType.temp, 1, 8), address: input(3)})
];

const SCENARIOS = [
  {
    name: "raw NaN and subnormal buffer words through chained integer operations",
    inputs: [3],
    code: [
      dxbcBufferLd({dst: dxbcRegister(dxbcRegisterType.temp, 1, 0xf), address: input(3)}),
      dxbcInstruction(dxbcOpcode.bfrev, dxbcRegister(dxbcRegisterType.temp, 1, 0xf), temp(1)),
      dxbcInstruction(dxbcOpcode.bfrev, dxbcRegister(dxbcRegisterType.temp, 1, 0xf), temp(1)),
      // Encode each half-word in the mantissa of a normal finite float so
      // transform feedback can observe every bit without NaN canonicalization.
      dxbcInstruction(dxbcOpcode.bfi, dxbcRegister(dxbcRegisterType.temp, 0, 1), dxbcScalar(16), dxbcScalar(0), temp(1, 0), dxbcScalar(0x3f800000)),
      dxbcInstruction(dxbcOpcode.ubfe, dxbcRegister(dxbcRegisterType.temp, 0, 2), dxbcScalar(16), dxbcScalar(16), temp(1, 0)),
      dxbcInstruction(dxbcOpcode.bfi, dxbcRegister(dxbcRegisterType.temp, 0, 2), dxbcScalar(16), dxbcScalar(0), temp(0, 0x55), dxbcScalar(0x3f800000))
    ],
    attributes: item => [[item.element, 0, 0, 0]],
    expected: item => {
      const word = bufferWord(item.element * 4);
      return [(0x3f800000 | (word & 0xffff)) >>> 0, (0x3f800000 | (word >>> 16)) >>> 0];
    }
  },
  {
    name: "bfi + ubfe over buffer words",
    inputs: [0, 1, 3],
    code: [
      ...fourLoads,
      dxbcInstruction(dxbcOpcode.bfi, dxbcRegister(dxbcRegisterType.temp, 0, 1), input(1, 0x55), input(1, 0), temp(1, 0), input(0)),
      dxbcInstruction(dxbcOpcode.ubfe, dxbcRegister(dxbcRegisterType.temp, 0, 2), input(1, 0xff), input(1, 0xaa), temp(1, 0x55))
    ],
    attributes: item => [[item.base, 0, 0, 0], [item.offset, item.width, item.offset2, item.width2], [item.element, 0, 0, 0]],
    expected: item => [
      referenceBfi(item.base, bufferWord(item.element * 4), item.offset, item.width),
      referenceBfeU(bufferWord(item.element * 4 + 1), item.offset2, item.width2)
    ]
  },
  {
    name: "ibfe + bfrev over buffer words",
    inputs: [2, 3],
    code: [
      ...fourLoads,
      dxbcInstruction(dxbcOpcode.ibfe, dxbcRegister(dxbcRegisterType.temp, 0, 1), input(2, 0x55), input(2, 0), temp(1, 0xaa)),
      dxbcInstruction(dxbcOpcode.bfrev, dxbcRegister(dxbcRegisterType.temp, 0, 2), temp(1, 0xff))
    ],
    attributes: item => [[item.offset3, item.width3, 0, 0], [item.element, 0, 0, 0]],
    expected: item => [
      referenceBfeI(bufferWord(item.element * 4 + 2), item.offset3, item.width3),
      referenceBrev(bufferWord(item.element * 4 + 3))
    ]
  },
  {
    name: "bfi + bfrev over a full buffer load",
    inputs: [3],
    code: [
      dxbcBufferLd({dst: dxbcRegister(dxbcRegisterType.temp, 1, 0xf), address: input(3)}),
      dxbcInstruction(dxbcOpcode.bfi, dxbcRegister(dxbcRegisterType.temp, 0, 1), input(3, 0x55), input(3, 0), temp(1, 0x55), temp(1, 0)),
      dxbcInstruction(dxbcOpcode.bfrev, dxbcRegister(dxbcRegisterType.temp, 0, 2), temp(1, 0xaa))
    ],
    attributes: item => [[item.element, 8, 16, 32]],
    expected: item => [
      referenceBfi(bufferWord(item.element * 4), bufferWord(item.element * 4 + 1), item.element, 8),
      referenceBrev(bufferWord(item.element * 4 + 2))
    ]
  }
];

// Runs in the page: translate, compile, upload the buffer texture, draw every
// case as one point and return the transform-feedback words.
function runScene(payload) {
  const decode = text => Uint8Array.from(atob(text), character => character.charCodeAt(0));
  const translated = window.dxbcGlsl.translateShaderPair({vs: decode(payload.vs), ps: decode(payload.ps)});
  const canvas = document.createElement("canvas");
  canvas.width = 4; canvas.height = 4;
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
  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32UI, payload.width, payload.height, 0, gl.RGBA_INTEGER, gl.UNSIGNED_INT, new Uint32Array(payload.words));
  const uniform = name => {
    const location = gl.getUniformLocation(program, name);
    if (location === null) throw new Error("Uniform is not active: " + name);
    return location;
  };
  gl.uniform1i(uniform("u_buf_t0"), 0);
  gl.uniform1i(uniform("u_buf_t0_wlog2"), payload.wlog2);
  gl.uniform1i(uniform("u_buf_t0_words"), payload.wordsCount);
  translated.attributes.forEach((attribute, index) => {
    const location = gl.getAttribLocation(program, attribute.name);
    if (location !== index) throw new Error("Attribute location mismatch for " + attribute.name + ": " + location);
    const values = new Float32Array(payload.attributeValues[index].length * 4);
    const scratch = new Float32Array(1);
    const scratchBits = new Uint32Array(scratch.buffer);
    payload.attributeValues[index].forEach((words, vertex) => {
      words.forEach((word, component) => {
        scratchBits[0] = word >>> 0;
        values[vertex * 4 + component] = scratch[0];
      });
    });
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, 4, gl.FLOAT, false, 0, 0);
    gl.bufferData(gl.ARRAY_BUFFER, values, gl.STATIC_DRAW);
  });
  const feedback = gl.createBuffer();
  gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, feedback);
  gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, payload.count * 16, gl.STATIC_DRAW);
  gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, feedback);
  gl.enable(gl.RASTERIZER_DISCARD);
  gl.beginTransformFeedback(gl.POINTS);
  gl.drawArrays(gl.POINTS, 0, payload.count);
  gl.endTransformFeedback();
  gl.disable(gl.RASTERIZER_DISCARD);
  const clip = new Uint32Array(payload.count * 4);
  gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, feedback);
  gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, clip);
  return {supported: true, clip: Array.from(clip), error: gl.getError()};
}

const base64 = bytes => Buffer.from(bytes).toString("base64");

test("translated bitfield and buffer-texture lowerings execute in WebGL2", {timeout: 120000}, async t => {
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

  const ps = dxbcP0Pair().ps;
  for (const scenario of SCENARIOS) {
    // Only finite, non-denormal results survive reliably: NaN never passes
    // clipping and the GPU flushes denormals to zero.
    const cases = CASES.filter(item => scenario.expected(item).every(value => {
      const bits = bitsOf(floatOf(value));
      return Number.isFinite(floatOf(value)) && !isDenormal(bits);
    }));
    assert.ok(cases.length >= 12, scenario.name + " should keep at least 12 executable cases, got " + cases.length);
    const rendered = await evaluate("(" + runScene.toString() + ")(" + JSON.stringify({
      vs: base64(vertexShader(scenario.code, scenario.inputs)), ps: base64(ps),
      width: 4, height: 2, wlog2: 2, wordsCount: BUFFER_WORDS.length, words: BUFFER_WORDS,
      count: cases.length,
      // One array per declared attribute, each holding one vec4 per vertex.
      attributeValues: scenario.inputs.map((_, attribute) => cases.map(item => scenario.attributes(item)[attribute]))
    }) + ")");
    if (!rendered.supported) {
      t.diagnostic("WebGL2 unavailable in this headless browser; the lowering execution was skipped.");
      return;
    }
    assert.equal(rendered.error, 0, "WebGL error in " + scenario.name);
    assert.equal(rendered.clip.length, cases.length * 4);
    cases.forEach((item, index) => {
      const expected = scenario.expected(item);
      const actual = rendered.clip.slice(index * 4, index * 4 + 4);
      assert.equal(actual[0], bitsOf(floatOf(expected[0])), scenario.name + " case " + index + " x");
      assert.equal(actual[1], bitsOf(floatOf(expected[1])), scenario.name + " case " + index + " y");
      // z/w are the clip-safe constants: z is 0 - inf after the depth
      // conversion, w is inf.
      assert.equal(actual[2], 0xff800000, scenario.name + " case " + index + " depth");
      assert.equal(actual[3], 0x7f800000, scenario.name + " case " + index + " w");
    });
    t.diagnostic(scenario.name + ": " + cases.length + " cases executed, all captured words match the reference");
  }
});
