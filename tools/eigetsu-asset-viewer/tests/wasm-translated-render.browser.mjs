// SPDX-License-Identifier: GPL-3.0-only
// End-to-end check of the WASM shader translation package on a real G1S VS/PS
// pair and a real G1M model. The four levels are asserted separately:
//   1 translation   - vkd3d DXBC -> SPIR-V and SPIRV-Cross SPIR-V -> GLSL ES 300,
//                     both through the viewer's WASM service (real worker) and
//                     directly for the reflection metadata
//   2 linking       - the translated VS/PS link as one WebGL 2 program
//   3 rendering     - the G1M mesh is drawn and pixels come back
//   4 accuracy      - NOT claimed for the model render: no reference image of
//                     this model with its original shaders exists. (The same
//                     pair has a D3D11 execution-oracle reference for a
//                     synthetic fixture filed in
//                     verification/shader-execution-oracle-2026-12-22.md;
//                     reproducing that fixture is a separate check.)
// The optional WASM package and the game extraction are configuration, never
// repository content: the test skips honestly when either is absent and never
// substitutes a stub for the real translation.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {access, mkdtemp, readFile, realpath, rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {readBrowserAsset} from "../tools/browser-assets.mjs";
import {browserAssets as assets} from "../tools/modules.mjs";
import {parseG1S} from "../src/g1s.js";

const PAGE = "<!doctype html><meta charset=\"utf-8\"><title>WASM translated render</title>\n<script src=\"/wasm/vkd3d-shader.js\"></script>\n<script src=\"/wasm/spirv-cross.js\"></script>\n<script type=\"module\">\nimport {ModelViewport} from \"/viewer/renderer.js\";\nimport {parseG1M} from \"/viewer/formats.js\";\nimport {wasmInputAttributes} from \"/viewer/input-layout.js\";\nimport {WasmTranslationService} from \"/viewer/wasm-service.js\";\n\nconst MIB = 1024 * 1024;\nfunction alloc(module, bytes) {\n  const pointer = module._malloc(bytes);\n  if (!pointer) throw new Error(\"malloc failed: \" + bytes);\n  return pointer;\n}\n// Calls one ERD export with an input buffer and a growing output buffer.\n// Heap views are re-read after every call because growth replaces them.\nfunction callWithOutput(module, call, input, capacity0 = 65536, growth = 8) {\n  const inputBytes = input instanceof Uint8Array ? input : new Uint8Array(input);\n  const inPointer = alloc(module, Math.max(1, inputBytes.length));\n  module.HEAPU8.set(inputBytes, inPointer);\n  const sizePointer = alloc(module, 4);\n  let capacity = capacity0, outPointer = 0;\n  try {\n    for (;;) {\n      outPointer = alloc(module, capacity);\n      module.HEAPU32[sizePointer >> 2] = 0;\n      const rc = call(module, inPointer, inputBytes.length, outPointer, capacity, sizePointer) | 0;\n      const size = module.HEAPU32[sizePointer >> 2] >>> 0;\n      if (rc === 0) {\n        const copy = new Uint8Array(size);\n        copy.set(module.HEAPU8.subarray(outPointer, outPointer + size));\n        module._free(outPointer); outPointer = 0;\n        return {ok: true, bytes: copy};\n      }\n      const message = new TextDecoder().decode(module.HEAPU8.subarray(outPointer, outPointer + Math.min(size, capacity)));\n      module._free(outPointer); outPointer = 0;\n      if (rc !== 1) return {ok: false, rc, message};\n      capacity *= growth;\n      if (capacity > 64 * MIB) return {ok: false, rc, message: \"output too large\"};\n    }\n  } finally {\n    if (outPointer) module._free(outPointer);\n    module._free(sizePointer);\n    module._free(inPointer);\n  }\n}\nconst dxbcToSpirv = (vkd3d, dxbc) =>\n  callWithOutput(vkd3d, (m, a, b, c, d, e) => m._erd_vkd3d_dxbc_to_spirv(a, b, c, d, e), dxbc, 65536, 8);\nconst spirvToGlsl = (cross, spv, flags) =>\n  callWithOutput(cross, (m, a, b, c, d, e) => m._erd_spirv_to_glsl_es300(a, b, c, d, e, flags), spv, 65536, 16);\nconst spirvReflect = (cross, spv) => {\n  const result = callWithOutput(cross, (m, a, b, c, d, e) => m._erd_spirv_reflect_json(a, b, c, d, e, 0), spv, 1 << 20, 2);\n  if (!result.ok) throw new Error(\"reflection failed rc \" + result.rc + \": \" + result.message);\n  return JSON.parse(new TextDecoder().decode(result.bytes));\n};\n\nfunction perspective(fov, aspect, near, far) {\n  const f = 1 / Math.tan(fov / 2);\n  return new Float32Array([\n    f / aspect, 0, 0, 0,\n    0, f, 0, 0,\n    0, 0, (far + near) / (near - far), -1,\n    0, 0, 2 * far * near / (near - far), 0\n  ]);\n}\nfunction multiply(a, b) {\n  const out = new Float32Array(16);\n  for (let column = 0; column < 4; column++) for (let row = 0; row < 4; row++) {\n    let sum = 0;\n    for (let k = 0; k < 4; k++) sum += a[k * 4 + row] * b[column * 4 + k];\n    out[column * 4 + row] = sum;\n  }\n  return out;\n}\nconst translate = (x, y, z) => new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, x,y,z,1]);\nconst scale = s => new Float32Array([s,0,0,0, 0,s,0,0, 0,0,s,0, 0,0,0,1]);\n\n// Translates one real G1S VS/PS pair with the real WASM modules, links it,\n// binds a real G1M submesh through the reflected attribute metadata, draws and\n// reads the pixels back. Every level is reported separately.\nwindow.runScene = async payload => {\n  const decode = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));\n  const loadModule = async (factoryName, wasmUrl) => {\n    const wasm = await (await fetch(wasmUrl)).arrayBuffer();\n    return window[factoryName]({wasmBinary: wasm});\n  };\n  const vkd3d = await loadModule(\"createVkd3dModule\", \"/wasm/vkd3d-shader.wasm\");\n  const cross = await loadModule(\"createSpirvCrossModule\", \"/wasm/spirv-cross.wasm\");\n\n  // Level 1 through the viewer's own WASM service: the real modules in a real\n  // module worker. The package glue is a classic UMD script, so the server\n  // wraps it as an ES module (appending an export) for the service's dynamic\n  // import; the wrapper changes no shader semantics.\n  const service = new WasmTranslationService({\n    workerUrl: \"/viewer/wasm-worker.js\",\n    modules: {\n      vkd3d: {glue: \"/wasm/vkd3d-shader.esm.js\", wasm: \"/wasm/vkd3d-shader.wasm\"},\n      spirvCross: {glue: \"/wasm/spirv-cross.esm.js\", wasm: \"/wasm/spirv-cross.wasm\"}\n    },\n    requestTimeoutMs: 60000\n  });\n  const serviceVs = await service.request(decode(payload.vs), {generation: 0});\n  const servicePs = await service.request(decode(payload.ps), {generation: 0});\n  await service.shutdown();\n\n  // Level 1 - translation.\n  const vsSpv = dxbcToSpirv(vkd3d, decode(payload.vs));\n  if (!vsSpv.ok) return {fatal: \"VS vkd3d rc \" + vsSpv.rc + \": \" + vsSpv.message};\n  const psSpv = dxbcToSpirv(vkd3d, decode(payload.ps));\n  if (!psSpv.ok) return {fatal: \"PS vkd3d rc \" + psSpv.rc + \": \" + psSpv.message};\n  const vsGlsl = spirvToGlsl(cross, vsSpv.bytes, 1);\n  if (!vsGlsl.ok) return {fatal: \"VS SPIRV-Cross rc \" + vsGlsl.rc + \": \" + vsGlsl.message};\n  const psGlsl = spirvToGlsl(cross, psSpv.bytes, 1);\n  if (!psGlsl.ok) return {fatal: \"PS SPIRV-Cross rc \" + psGlsl.rc + \": \" + psGlsl.message};\n  const vsText = new TextDecoder().decode(vsGlsl.bytes);\n  const psText = new TextDecoder().decode(psGlsl.bytes);\n  const vsReflection = spirvReflect(cross, vsSpv.bytes);\n  const psReflection = spirvReflect(cross, psSpv.bytes);\n  const attributes = wasmInputAttributes(vsReflection.inputs, payload.vsElements);\n\n  const model = parseG1M(new Uint8Array(await (await fetch(\"/payload/model.g1m\")).arrayBuffer()));\n  const meshes = model.submeshes.filter(mesh => mesh.hasUV);\n  if (!meshes.length) return {fatal: \"no submesh with UVs\"};\n\n  // Level 2 - linking: the ModelViewport constructor compiles and links the\n  // translated pair and rejects it when either stage fails.\n  const canvas = document.createElement(\"canvas\");\n  canvas.width = 128; canvas.height = 128;\n  document.body.appendChild(canvas);\n  const view = new ModelViewport(canvas, {vs: vsText, fs: psText, attributes});\n  view.grid = false;\n  const gl = view.gl;\n  const link = {\n    linked: !!gl.getProgramParameter(view.prog, gl.LINK_STATUS),\n    log: gl.getProgramInfoLog(view.prog),\n    activeAttributes: gl.getProgramParameter(view.prog, gl.ACTIVE_ATTRIBUTES),\n    activeUniformBlocks: gl.getProgramParameter(view.prog, gl.ACTIVE_UNIFORM_BLOCKS)\n  };\n  const uploaded = meshes.map(mesh => view.upload(mesh));\n\n  // Level 3 - rendering.\n  gl.useProgram(view.prog);\n  gl.viewport(0, 0, 128, 128);\n  gl.disable(gl.CULL_FACE);\n  gl.enable(gl.DEPTH_TEST);\n  gl.clearColor(0, 0, 0, 0);\n  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);\n\n  let min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];\n  for (const mesh of meshes) for (let i = 0; i < mesh.positions.length; i += 3) {\n    for (let c = 0; c < 3; c++) {\n      min[c] = Math.min(min[c], mesh.positions[i + c]);\n      max[c] = Math.max(max[c], mesh.positions[i + c]);\n    }\n  }\n  const center = [0, 1, 2].map(c => (min[c] + max[c]) / 2);\n  const radius = Math.max(1e-6, Math.max(...[0, 1, 2].map(c => (max[c] - min[c]) / 2)));\n  const clip = multiply(perspective(Math.PI / 4, 1, 0.1, 100),\n    multiply(translate(0, 0, -3), multiply(scale(1 / radius), translate(-center[0], -center[1], -center[2]))));\n\n  const bindBlock = (name, binding, data) => {\n    const index = gl.getUniformBlockIndex(view.prog, name);\n    if (index === gl.INVALID_INDEX) throw new Error(\"uniform block not active: \" + name);\n    const buffer = gl.createBuffer();\n    gl.bindBuffer(gl.UNIFORM_BUFFER, buffer);\n    gl.bufferData(gl.UNIFORM_BUFFER, data, gl.STATIC_DRAW);\n    gl.uniformBlockBinding(view.prog, index, binding);\n    gl.bindBufferBase(gl.UNIFORM_BUFFER, binding, buffer);\n  };\n  bindBlock(vsReflection.uniformBuffers[0].name, 0, clip);\n  // The pixel shader is a toon/lighting program with 74 constant registers.\n  // These values are a neutral fixture: the transform registers stay identity\n  // and the ramp/colour terms keep the output in range. They are not claimed\n  // to be the game's material values.\n  const psFloats = new Float32Array(74 * 4);\n  psFloats.set([0.8, 0.6, 0.4, 1], 3 * 4);\n  psFloats.set([0.9, 0.5, 0.2, 1], 4 * 4);\n  psFloats.set([1.0, 0.8, 0.6, 1], 5 * 4);\n  psFloats.set([1, 0, 0, 1], 6 * 4);\n  psFloats.set([1, 0, 0, 1], 7 * 4);\n  psFloats.set([1, 0, 0, 1], 8 * 4);\n  psFloats.set([0.25, -1.0, 1.0, 1.0], 69 * 4);\n  psFloats.set([1.0, 1.0, 0.0, 0.0], 70 * 4);\n  bindBlock(psReflection.uniformBuffers[0].name, 1, psFloats);\n\n  gl.uniform1i(gl.getUniformLocation(view.prog, \"SPIRV_Cross_Combined\"), 0);\n  const texture = gl.createTexture();\n  gl.activeTexture(gl.TEXTURE0);\n  gl.bindTexture(gl.TEXTURE_2D, texture);\n  const size = 8, texels = new Uint8Array(size * size * 4);\n  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {\n    const at = (y * size + x) * 4, checker = (x + y) & 1;\n    texels.set(checker ? [200, 160, 120, 255] : [80, 80, 80, 255], at);\n  }\n  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, texels);\n  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);\n  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);\n  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);\n  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);\n\n  let drawn = 0;\n  for (const mesh of uploaded) {\n    gl.bindVertexArray(mesh.vao);\n    gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_INT, 0);\n    drawn++;\n  }\n  gl.bindVertexArray(null);\n  const pixels = new Uint8Array(128 * 128 * 4);\n  gl.readPixels(0, 0, 128, 128, gl.RGBA, gl.UNSIGNED_BYTE, pixels);\n  let covered = 0; const distinct = new Set();\n  for (let i = 0; i < pixels.length; i += 4) {\n    if (pixels[i] || pixels[i + 1] || pixels[i + 2] || pixels[i + 3]) {\n      covered++;\n      distinct.add(pixels[i] + \",\" + pixels[i + 1] + \",\" + pixels[i + 2] + \",\" + pixels[i + 3]);\n    }\n  }\n  return {\n    level1: {\n      serviceVsStatus: serviceVs.status, servicePsStatus: servicePs.status,\n      serviceVsMsg: serviceVs.msg ?? null, servicePsMsg: servicePs.msg ?? null,\n      serviceVsGlslBytes: serviceVs.glsl?.byteLength ?? 0, servicePsGlslBytes: servicePs.glsl?.byteLength ?? 0,\n      vsSpvBytes: vsSpv.bytes.length, psSpvBytes: psSpv.bytes.length,\n      vsGlslBytes: vsGlsl.bytes.length, psGlslBytes: psGlsl.bytes.length,\n      vsGlsl: vsText, psGlsl: psText,\n      vsUniformBlocks: vsReflection.uniformBuffers.map(block => block.name),\n      psUniformBlocks: psReflection.uniformBuffers.map(block => block.name)\n    },\n    level2: {...link, attributes},\n    level3: {meshes: uploaded.length, drawn, covered, distinctCount: distinct.size,\n      distinct: [...distinct].slice(0, 8), glError: gl.getError()}\n  };\n};\nwindow.sceneError = null;\nwindow.sceneReady = true;\n</script>";

const PACKAGE = process.env.EIGETSU_WASM_PACKAGE ??
  "C:\\Users\\alyss\\AppData\\Local\\Temp\\opencode\\wasm-package\\dist";
const G1S_PATH = process.env.EIGETSU_WASM_G1S ??
  "E:\\FateSR-Private-Extraction-f2daff3\\payloads\\b6e28c40\\0x38f972af\\00008d0d0f70_590740eb.g1s";
const G1M_PATH = process.env.EIGETSU_WASM_G1M ??
  "E:\\FateSR-Private-Extraction-f2daff3\\payloads\\b6e28c40\\0x006f94db\\0000000000d0_bee6d243.g1m";
// The pair used by the D3D11 execution oracle (VS table 1, PS table 1).
const VS_TABLE_INDEX = 1;
const PS_TABLE_INDEX = 1;

const exists = async file => access(file).then(() => true, () => false);

test("a real G1M renders through the WASM-translated G1S pair", {timeout: 180000}, async t => {
  const missing = [];
  for (const [label, file] of [["WASM package", path.join(PACKAGE, "vkd3d-shader.js")],
    ["WASM package", path.join(PACKAGE, "vkd3d-shader.wasm")],
    ["WASM package", path.join(PACKAGE, "spirv-cross.js")],
    ["WASM package", path.join(PACKAGE, "spirv-cross.wasm")],
    ["G1S extraction", G1S_PATH], ["G1M extraction", G1M_PATH]]) {
    if (!await exists(file)) missing.push(label + ": " + file);
  }
  if (missing.length) {
    t.skip("optional WASM package or game extraction not available - " + missing.join("; "));
    return;
  }
  const g1sBytes = await readFile(G1S_PATH);
  const g1s = parseG1S(new Uint8Array(g1sBytes.buffer, g1sBytes.byteOffset, g1sBytes.byteLength));
  const slice = blob => new Uint8Array(g1s.view.buffer, g1s.view.byteOffset + blob.offset, blob.size);
  const vsBlob = g1s.blobs[g1s.graph.shaderTables.vs.programIndices[VS_TABLE_INDEX]];
  const psBlob = g1s.blobs[g1s.graph.shaderTables.ps.programIndices[PS_TABLE_INDEX]];
  assert.equal(vsBlob.stage, "vs");
  assert.equal(psBlob.stage, "ps");
  const vsDxbc = slice(vsBlob), psDxbc = slice(psBlob);

  const profile = await mkdtemp(path.join(os.tmpdir(), "eigetsu-wasm-translated-render-"));
  const server = createServer(async (request, response) => {
    const pathname = new URL(request.url, "http://127.0.0.1").pathname;
    const send = (status, type, body) => response.writeHead(status, {"Content-Type": type, "Cache-Control": "no-store"}).end(body);
    try {
      if (pathname === "/") return send(200, "text/html; charset=utf-8", PAGE);
      if (pathname === "/payload/model.g1m") return send(200, "application/octet-stream", await readFile(G1M_PATH));
      if (pathname.startsWith("/wasm/")) {
        const name = pathname.slice("/wasm/".length);
        if (!["vkd3d-shader.js", "vkd3d-shader.wasm", "spirv-cross.js", "spirv-cross.wasm",
      "vkd3d-shader.esm.js", "spirv-cross.esm.js"].includes(name)) return send(404, "text/plain", "not found");
        if (name.endsWith(".esm.js")) {
          const base = name.slice(0, -".esm.js".length) + ".js";
          const glue = await readFile(path.join(PACKAGE, base), "utf8");
          const factory = base.startsWith("vkd3d") ? "createVkd3dModule" : "createSpirvCrossModule";
          return send(200, "text/javascript; charset=utf-8", glue + "\nexport default " + factory + ";\n");
        }
        return send(200, name.endsWith(".js") ? "text/javascript; charset=utf-8" : "application/wasm",
          await readFile(path.join(PACKAGE, name)));
      }
      if (pathname.startsWith("/viewer/")) {
        const name = pathname.slice("/viewer/".length);
        if (!assets.has(name)) return send(404, "text/plain", "not found");
        return send(200, assets.get(name), await readBrowserAsset(name, import.meta.url));
      }
      send(404, "text/plain", "not found");
    } catch (error) { send(500, "text/plain", String(error)); }
  });
  let cdp;
  t.after(async () => {
    if (cdp) { try { await cdp.call("Browser.close"); } catch {} cdp.close(); }
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    const actual = await realpath(profile);
    if (path.dirname(actual) !== await realpath(os.tmpdir()) || !path.basename(actual).startsWith("eigetsu-wasm-translated-render-")) {
      throw new Error("Refusing to remove an unexpected browser profile path.");
    }
    await rm(actual, {recursive: true, force: true, maxRetries: 6, retryDelay: 200});
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const {browser, endpoint, exited} = await launchChromium(await findChromium(), profile);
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
    try { return await evaluate("!!window.sceneReady"); } catch { return false; }
  }, "WASM translated render page", 20000).catch(() => false);
  if (!ready) {
    const reason = await evaluate("window.sceneError || 'window.sceneReady was never set'");
    throw new Error("The WASM render page did not load: " + reason);
  }
  const result = await evaluate("runScene(" + JSON.stringify({
    vs: Buffer.from(vsDxbc).toString("base64"),
    ps: Buffer.from(psDxbc).toString("base64"),
    vsElements: vsBlob.inputs.elements.map(element => ({
      name: element.name, index: element.index, register: element.register,
      mask: element.mask, usedMask: element.usedMask, componentType: element.componentType
    }))
  }) + ")");
  assert.equal(result.fatal, undefined, result.fatal);

  // Level 1: translation - first through the viewer's service (real modules in
  // a real worker), then directly for the reflection metadata.
  assert.equal(result.level1.serviceVsStatus, "ok", result.level1.serviceVsMsg);
  assert.equal(result.level1.servicePsStatus, "ok", result.level1.servicePsMsg);
  assert.ok(result.level1.serviceVsGlslBytes > 0 && result.level1.servicePsGlslBytes > 0);
  assert.ok(result.level1.vsSpvBytes > 0 && result.level1.psSpvBytes > 0);
  assert.ok(result.level1.vsGlslBytes > 0 && result.level1.psGlslBytes > 0);
  assert.match(result.level1.vsGlsl, /^#version 300 es/);
  assert.match(result.level1.psGlsl, /^#version 300 es/);
  t.diagnostic("Level 1 service translation: VS GLSL " + result.level1.serviceVsGlslBytes + " bytes, PS GLSL " + result.level1.servicePsGlslBytes + " bytes through the real worker.");
  t.diagnostic("Level 1 translation: VS " + result.level1.vsSpvBytes + " SPIR-V -> " +
    result.level1.vsGlslBytes + " GLSL bytes; PS " + result.level1.psSpvBytes + " SPIR-V -> " +
    result.level1.psGlslBytes + " GLSL bytes.");

  // Level 2: linking.
  assert.equal(result.level2.linked, true, result.level2.log);
  assert.ok(result.level2.activeAttributes >= 1);
  assert.deepEqual(result.level2.attributes.map(attribute => attribute.semantic), ["POSITION"]);
  assert.match(result.level2.attributes[0].name, /^a_\d+$/, "the WASM interface names inputs a_<location>");
  t.diagnostic("Level 2 linking: program linked, attributes " +
    result.level2.attributes.map(attribute => attribute.name + "=" + attribute.semantic + attribute.index).join(", ") + ".");

  // Level 3: rendering.
  assert.equal(result.level3.glError, 0);
  assert.ok(result.level3.drawn >= 1);
  assert.ok(result.level3.covered > 0, "the model drew no pixels");
  assert.ok(result.level3.distinctCount > 1, "the model drew a single flat value");
  t.diagnostic("Level 3 rendering: " + result.level3.covered + " covered pixels, " +
    result.level3.distinctCount + " distinct RGBA values from " + result.level3.drawn + " drawn submesh(es).");

  // Level 4: accuracy. No reference render of this model with these shaders
  // exists, so accuracy is Unknown and is not claimed here.
  t.diagnostic("Level 4 accuracy: Unknown for the model render - no reference image exists. " +
    "The pair VS" + VS_TABLE_INDEX + "/PS" + PS_TABLE_INDEX + " has a D3D11 oracle reference on a synthetic fixture (not this model).");
});
