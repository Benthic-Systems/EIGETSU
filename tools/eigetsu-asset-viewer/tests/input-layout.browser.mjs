// SPDX-License-Identifier: GPL-3.0-only
// Headless-WebGL check of the translated-pair input layout: a synthetic
// DXBC pair declares its own vertex input signature (a_position0, a_normal0,
// a_texcoord0, a_blendweight0, a_blendindices0) and ModelViewport binds a
// parsed G1M mesh's streams to those attributes through src/input-layout.js.
// Each variant forwards one mesh stream to the pixel shader, so the readback
// checks both the pixel value and the exact buffer bound at each location.
// Synthetic DXBC and G1M only; no game bytes are embedded.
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
import {g1m} from "./fixtures.mjs";
import {parseG1M} from "../src/formats.js";
import {
  dxbcOpcode as OPCODE, dxbcRegisterType as REGISTER,
  dxbcInputPs, dxbcInstruction, dxbcRegister, dxbcShader
} from "./dxbc-fixtures.mjs";

const SIZE = 64;
// Centre-right pixel: inside the G1M fixture quad (NDC 0..1) and away from
// every triangle edge.
const PX = 40, PY = 36;

const page = [
  "<!doctype html><meta charset=\"utf-8\"><title>Input layout</title>",
  "<script type=\"module\">",
  "window.viewerError = null;",
  "window.viewerReady = Promise.all([import(\"./renderer.js\"), import(\"./dxbc-glsl.js\"), import(\"./formats.js\")]).then(([renderer, dxbcGlsl, formats]) => {",
  "  window.renderer = renderer; window.dxbcGlsl = dxbcGlsl; window.formats = formats;",
  "  return true;",
  "}, error => {",
  "  window.viewerError = String(error);",
  "  return false;",
  "});",
  "</script>"
].join("\n");

// One DXBC pair: v0 POSITION drives SV_Position, v1 carries the named
// semantic to the pixel shader, which forwards it. All inputs are float, so
// the translator's signature validation accepts them.
function singleInputPair(semantic, index = 0) {
  const inputs = [
    {name: "POSITION", register: 0, mask: 0x0f, usedMask: 0x0f},
    {name: semantic, index, register: 1, mask: 0x0f, usedMask: 0x0f}
  ];
  const vs = dxbcShader({
    stage: "vs",
    inputs,
    outputs: [
      {name: "SV_Position", systemValue: 1, register: 0, mask: 0x0f, usedMask: 0},
      {name: semantic, index, register: 1, mask: 0x0f, usedMask: 0x0f}
    ],
    code: [
      dxbcInstruction(OPCODE.dclGlobalFlags),
      dxbcInstruction(OPCODE.dclInput, dxbcRegister(REGISTER.input, 0)),
      dxbcInstruction(OPCODE.dclInput, dxbcRegister(REGISTER.input, 1)),
      dxbcInstruction(OPCODE.dclOutputSiv, dxbcRegister(REGISTER.output, 0), 1),
      dxbcInstruction(OPCODE.dclOutput, dxbcRegister(REGISTER.output, 1)),
      dxbcInstruction(OPCODE.mov, dxbcRegister(REGISTER.output, 0), dxbcRegister(REGISTER.input, 0, 0xe4, {swizzle: true})),
      dxbcInstruction(OPCODE.mov, dxbcRegister(REGISTER.output, 1), dxbcRegister(REGISTER.input, 1, 0xe4, {swizzle: true})),
      dxbcInstruction(OPCODE.ret)
    ]
  });
  const ps = dxbcShader({
    stage: "ps",
    inputs: [{name: semantic, index, register: 1, mask: 0x0f, usedMask: 0x0f}],
    outputs: [{name: "SV_Target", register: 0, mask: 0x0f, usedMask: 0}],
    code: [
      dxbcInstruction(OPCODE.dclGlobalFlags),
      dxbcInputPs({register: 1}),
      dxbcInstruction(OPCODE.dclOutput, dxbcRegister(REGISTER.output, 0)),
      dxbcInstruction(OPCODE.dclTemps, 1),
      dxbcInstruction(OPCODE.mov, dxbcRegister(REGISTER.temp, 0), dxbcRegister(REGISTER.input, 1, 0xe4, {swizzle: true})),
      dxbcInstruction(OPCODE.mov, dxbcRegister(REGISTER.output, 0), dxbcRegister(REGISTER.temp, 0, 0xe4, {swizzle: true})),
      dxbcInstruction(OPCODE.ret)
    ]
  });
  return {vs, ps};
}

// Runs in the page: build one ModelViewport per variant over the parsed G1M,
// draw, read one pixel and the exact buffer bound at every attribute location.
function layoutScene(payload) {
  const decode = text => Uint8Array.from(atob(text), character => character.charCodeAt(0));
  const models = new Map();
  const modelFor = text => {
    if (!models.has(text)) models.set(text, window.formats.parseG1M(decode(text)));
    return models.get(text);
  };
  const model = modelFor(payload.g1m);
  const results = {};
  const newCanvas = () => {
    const canvas = document.createElement("canvas");
    canvas.style.width = payload.size + "px";
    canvas.style.height = payload.size + "px";
    document.body.appendChild(canvas);
    return canvas;
  };
  const inspect = (variant, pair) => {
    const translated = window.dxbcGlsl.translateShaderPair({vs: decode(pair.vs), ps: decode(pair.ps)});
    const view = new window.renderer.ModelViewport(newCanvas(), {
      vs: translated.vertexShader, fs: translated.fragmentShader, attributes: translated.attributes
    });
    view.grid = false;
    view.setModel(modelFor(pair.g1m ?? payload.g1m).submeshes);
    view.draw();
    const gl = view.gl, pixel = new Uint8Array(4);
    gl.readPixels(payload.px, payload.py, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    gl.bindVertexArray(view.meshes[0].vao);
    const bindings = translated.attributes.map(attribute => {
      const location = gl.getAttribLocation(view.prog, attribute.name);
      if (location < 0) return {name: attribute.name, active: false};
      const buffer = gl.getVertexAttrib(location, gl.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING);
      const size = gl.getVertexAttrib(location, gl.VERTEX_ATTRIB_ARRAY_SIZE);
      const integer = gl.getVertexAttrib(location, gl.VERTEX_ATTRIB_ARRAY_INTEGER);
      let data = null;
      if (buffer) {
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        const length = gl.getBufferParameter(gl.ARRAY_BUFFER, gl.BUFFER_SIZE);
        const bytes = new Uint8Array(length);
        gl.getBufferSubData(gl.ARRAY_BUFFER, 0, bytes);
        data = Array.from(bytes);
      }
      return {name: attribute.name, active: true, location, declared: attribute.location, size, integer: !!integer, data};
    });
    gl.bindVertexArray(null);
    results[variant] = {pixel: [...pixel], bindings, error: gl.getError()};
  };
  for (const variant of payload.variants) inspect(variant.name, variant);
  // A uint input binds the ubyte joint stream with vertexAttribIPointer.
  const integerView = new window.renderer.ModelViewport(newCanvas(), payload.integer);
  integerView.grid = false;
  integerView.setModel(model.submeshes);
  const integerGl = integerView.gl;
  const integerLocation = integerGl.getAttribLocation(integerView.prog, "a_blendindices0");
  integerGl.bindVertexArray(integerView.meshes[0].vao);
  const integerBuffer = integerGl.getVertexAttrib(integerLocation, integerGl.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING);
  const integerFlag = !!integerGl.getVertexAttrib(integerLocation, integerGl.VERTEX_ATTRIB_ARRAY_INTEGER);
  let integerData = null;
  if (integerBuffer) {
    integerGl.bindBuffer(integerGl.ARRAY_BUFFER, integerBuffer);
    const length = integerGl.getBufferParameter(integerGl.ARRAY_BUFFER, integerGl.BUFFER_SIZE);
    const bytes = new Uint8Array(length);
    integerGl.getBufferSubData(integerGl.ARRAY_BUFFER, 0, bytes);
    integerData = Array.from(bytes);
  }
  integerGl.bindVertexArray(null);
  const integer = {location: integerLocation, integer: integerFlag, data: integerData, bound: !!integerBuffer, error: integerGl.getError()};
  // An active attribute with no mesh stream must be a contract error.
  let contractError = null;
  try {
    const translated = window.dxbcGlsl.translateShaderPair({vs: decode(payload.color.vs), ps: decode(payload.color.ps)});
    const view = new window.renderer.ModelViewport(newCanvas(), {
      vs: translated.vertexShader, fs: translated.fragmentShader, attributes: translated.attributes
    });
    view.grid = false;
    view.setModel(model.submeshes);
  } catch (error) {
    contractError = String(error.message);
  }
  // A real pair, when the extraction is mounted: it declares a_position0 only.
  let real = null;
  if (payload.real) {
    const translated = window.dxbcGlsl.translateShaderPair({vs: decode(payload.real.vs), ps: decode(payload.real.ps)});
    const view = new window.renderer.ModelViewport(newCanvas(), {
      vs: translated.vertexShader, fs: translated.fragmentShader, attributes: translated.attributes
    });
    view.grid = false;
    view.setModel(model.submeshes);
    view.draw();
    const gl = view.gl, location = gl.getAttribLocation(view.prog, translated.attributes[0].name);
    gl.bindVertexArray(view.meshes[0].vao);
    const buffer = gl.getVertexAttrib(location, gl.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING);
    const size = gl.getVertexAttrib(location, gl.VERTEX_ATTRIB_ARRAY_SIZE);
    gl.bindVertexArray(null);
    real = {name: translated.attributes[0].name, location, declared: translated.attributes[0].location,
      size, bound: !!buffer, error: gl.getError()};
  }
  return {results, integer, contractError, real};
}

// Barycentric interpolation of one decoded attribute at the sample pixel, so
// the expected pixel comes from the parsed mesh rather than a hand value.
function interpolated(mesh, values, stride, px = PX, py = PY, size = SIZE) {
  const x = (px + 0.5) / size * 2 - 1, y = (py + 0.5) / size * 2 - 1;
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const [a, b, c] = [mesh.indices[i], mesh.indices[i + 1], mesh.indices[i + 2]];
    const point = k => [mesh.positions[k * 3], mesh.positions[k * 3 + 1]];
    const [p0, p1, p2] = [point(a), point(b), point(c)];
    const area = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p2[0] - p0[0]) * (p1[1] - p0[1]);
    if (!area) continue;
    const w0 = ((p1[0] - x) * (p2[1] - y) - (p2[0] - x) * (p1[1] - y)) / area;
    const w1 = ((p2[0] - x) * (p0[1] - y) - (p0[0] - x) * (p2[1] - y)) / area;
    const w2 = 1 - w0 - w1;
    if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
    return Array.from({length: stride}, (_, component) =>
      w0 * values[a * stride + component] + w1 * values[b * stride + component] + w2 * values[c * stride + component]);
  }
  return null;
}
const unorm = value => Math.max(0, Math.min(1, value)) * 255;
const bytesOf = array => Array.from(new Uint8Array(array.buffer, array.byteOffset, array.byteLength));

test("translated pairs bind G1M streams to their own attribute locations", {timeout: 120000}, async t => {
  const plainFile = g1m();
  // A layout carrying both the verified tangent frame (sem 6 L0) and the
  // second UV (sem 5 L1).
  const streamsFile = g1m({tangentOffset: 32, uv1Offset: 48});
  const skinnedFile = g1m({blend: true, skeleton: 4, palettes: [[0, 1, 2, 3]], jointValue: 3});
  const plain = parseG1M(plainFile);
  const streams = parseG1M(streamsFile);
  const skinned = parseG1M(skinnedFile);
  assert.ok(skinned.submeshes[0].skin, "the blend fixture decodes a skin");
  assert.ok(streams.submeshes[0].hasTangent && streams.submeshes[0].hasUV1,
    "the stream fixture decodes a tangent frame and a second UV");
  const variants = [
    {name: "normal", pair: singleInputPair("NORMAL"), file: plainFile, mesh: plain.submeshes[0], values: plain.submeshes[0].normals, stride: 3},
    {name: "texcoord", pair: singleInputPair("TEXCOORD"), file: plainFile, mesh: plain.submeshes[0], values: plain.submeshes[0].uvs, stride: 2},
    {name: "tangent", pair: singleInputPair("TANGENT"), file: streamsFile, mesh: streams.submeshes[0], values: streams.submeshes[0].tangents, stride: 4},
    {name: "texcoord1", pair: singleInputPair("TEXCOORD", 1), file: streamsFile, mesh: streams.submeshes[0], values: streams.submeshes[0].uvs1, stride: 2},
    {name: "blendweight", pair: singleInputPair("BLENDWEIGHT"), file: skinnedFile, mesh: skinned.submeshes[0], values: skinned.submeshes[0].skin.weights, stride: 4},
    {name: "blendindices", pair: singleInputPair("BLENDINDICES"), file: skinnedFile, mesh: skinned.submeshes[0], values: skinned.submeshes[0].skin.joints, stride: 4}
  ];
  const colorPair = singleInputPair("COLOR");
  // Optional real pair: the P0 VS/PS from the shader corpus, read in place.
  const REAL_G1S = process.env.EIGETSU_P1_G1S ??
    "E:\\FateSR-Private-Extraction-f2daff3\\payloads\\b6e28c40\\0x38f972af\\00008d0d0f70_590740eb.g1s";
  const P0_VS_ID = "435b002af3353fd5e5bc3812f5243889968571ac";
  const P0_PS_ID = "2f2afb805b8702b5b2618a7de1675c4f61c82a8b";
  let real = null;
  try {
    const {parseG1S} = await import("../src/g1s.js");
    const {createHash} = await import("node:crypto");
    const bytes = await readFile(REAL_G1S);
    const set = parseG1S(bytes);
    const slice = blob => bytes.subarray(blob.offset, blob.offset + blob.size);
    const hash = data => createHash("sha1").update(data).digest("hex");
    const vsIndex = set.graph.shaderTables.vs.programIndices.findIndex(index => index !== null && hash(slice(set.blobs[index])) === P0_VS_ID);
    if (vsIndex >= 0) {
      const entry = set.graph.indexEntries.find(item => item.vs === vsIndex);
      const vs = slice(set.blobs[set.graph.shaderTables.vs.programIndices[vsIndex]]);
      const ps = slice(set.blobs[set.graph.shaderTables.ps.programIndices[entry.ps]]);
      if (hash(ps) === P0_PS_ID) real = {vs: [...vs], ps: [...ps]};
    }
  } catch (error) {
    if (!["ENOENT", "ENOTDIR", "EACCES", "EPERM"].includes(error.code)) throw error;
  }
  if (!real) t.diagnostic("Shader extraction not mounted or P0 pair not found; the real-pair scenario is skipped: " + REAL_G1S);

  const base64 = bytes => Buffer.from(bytes).toString("base64");
  const integerPair = {
    vs: "#version 300 es\nin uvec4 a_blendindices0;\nvoid main(){ gl_Position=vec4(float(a_blendindices0.x)*0.0,0.0,0.0,1.0); }",
    fs: "#version 300 es\nprecision highp float;\nout vec4 o;\nvoid main(){ o=vec4(1.0); }",
    attributes: [{name: "a_blendindices0", location: 0, semantic: "BLENDINDICES", index: 0,
      register: 0, mask: "xyzw", usedMask: "xyzw", componentType: 1}]
  };
  const payload = {
    g1m: base64(skinnedFile),
    size: SIZE, px: PX, py: PY,
    variants: variants.map(variant => ({name: variant.name, g1m: base64(variant.file), vs: base64(variant.pair.vs), ps: base64(variant.pair.ps)})),
    color: {vs: base64(colorPair.vs), ps: base64(colorPair.ps)},
    integer: integerPair,
    real: real ? {vs: base64(real.vs), ps: base64(real.ps)} : null
  };

  const profile = await mkdtemp(path.join(os.tmpdir(), "eigetsu-input-layout-browser-"));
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
    if (path.dirname(actual) !== await realpath(os.tmpdir()) || !path.basename(actual).startsWith("eigetsu-input-layout-browser-")) {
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
    try { return await evaluate("!!(window.renderer && window.dxbcGlsl && window.formats)"); } catch { return false; }
  }, "input-layout browser modules", 15000).catch(() => false);
  if (!ready) {
    const reason = await evaluate("window.viewerError || 'viewer modules were never defined'");
    throw new Error("The browser modules did not load: " + reason);
  }

  const rendered = await evaluate("(" + layoutScene.toString() + ")(" + JSON.stringify(payload) + ")");
  for (const variant of variants) {
    const entry = rendered.results[variant.name];
    assert.ok(entry, "missing variant " + variant.name);
    assert.equal(entry.error, 0, "WebGL error in " + variant.name);
    const expected = interpolated(variant.mesh, variant.values, variant.stride);
    assert.ok(expected, "the sample pixel is inside a triangle for " + variant.name);
    expected.forEach((value, component) => {
      const target = Math.round(unorm(value));
      assert.ok(Math.abs(entry.pixel[component] - target) <= 2,
        variant.name + " pixel[" + component + "] " + entry.pixel[component] + " != " + target + " (raw " + value + ")");
    });
    const [positionBinding, streamBinding] = entry.bindings;
    assert.equal(positionBinding.location, positionBinding.declared, "POSITION keeps its declared location");
    assert.equal(positionBinding.size, 3, "a 3-float G1M position binds 3 components");
    assert.deepEqual(positionBinding.data, bytesOf(variant.mesh.positions), "POSITION binds the position buffer byte-exactly");
    assert.equal(streamBinding.location, streamBinding.declared, variant.name + " keeps its declared location");
    assert.ok(streamBinding.size >= 2, variant.name + " binds at least the stream's components");
    assert.deepEqual(streamBinding.data, bytesOf(variant.values), variant.name + " binds its G1M stream byte-exactly");
  }
  assert.equal(rendered.integer.error, 0, "WebGL error in the integer variant");
  assert.equal(rendered.integer.bound, true);
  assert.equal(rendered.integer.integer, true, "a uint input uses vertexAttribIPointer");
  assert.deepEqual(rendered.integer.data, bytesOf(skinned.submeshes[0].skin.joints),
    "the integer path binds the ubyte joint stream");
  assert.match(rendered.contractError ?? "", /COLOR0/,
    "an unmappable stream keeps the attribute-contract error naming the semantic");
  if (real) {
    assert.ok(rendered.real, "the real-pair scenario ran");
    assert.equal(rendered.real.location, rendered.real.declared);
    assert.equal(rendered.real.size, 3);
    assert.equal(rendered.real.bound, true, "a_position0 is bound to the position buffer");
    assert.equal(rendered.real.error, 0);
  } else {
    t.diagnostic("Real P0 pair skipped (extraction not mounted).");
  }
});
