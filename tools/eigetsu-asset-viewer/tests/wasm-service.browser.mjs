// SPDX-License-Identifier: GPL-3.0-only
// Browser check for the WASM shader translation service plumbing:
//   - request -> result through a worker double and through the real worker
//     entry with stub glue modules (fixed output, no shader semantics),
//   - cancellation of queued work and of an in-flight stale result,
//   - the unavailable state when the modules are not configured.
// No real WASM translation is claimed: without the optional vkd3d-shader and
// SPIRV-Cross builds it is skipped, never faked.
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

// Stub Emscripten glue modules: the heap/allocation surface and the two ERD
// entry points the runtime calls, with fixed output. This checks the message
// plumbing around a real module Worker, never shader semantics.
const VKD3D_STUB = `
export default async function createModule() {
  const heap = new Uint8Array(1 << 20);
  const u32 = () => new Uint32Array(heap.buffer);
  let next = 64;
  return {
    get HEAPU8() { return heap; },
    get HEAPU32() { return u32(); },
    _malloc(bytes) { const pointer = next; next = (next + bytes + 7) & ~7; return next > heap.length ? 0 : pointer; },
    _free() {},
    _erd_vkd3d_dxbc_to_spirv(inPointer, inLength, outPointer, outCapacity, sizePointer) {
      const spv = new Uint8Array([3, 2, 35, 7, 0, 0, 0, 0]);
      heap.set(spv, outPointer);
      u32()[sizePointer >> 2] = spv.length;
      return 0;
    }
  };
}
`;
const CROSS_STUB = `
export default async function createModule() {
  const heap = new Uint8Array(1 << 20);
  const u32 = () => new Uint32Array(heap.buffer);
  let next = 64;
  return {
    get HEAPU8() { return heap; },
    get HEAPU32() { return u32(); },
    _malloc(bytes) { const pointer = next; next = (next + bytes + 7) & ~7; return next > heap.length ? 0 : pointer; },
    _free() {},
    _erd_spirv_to_glsl_es300(inPointer, inLength, outPointer, outCapacity, sizePointer) {
      const glsl = new TextEncoder().encode("#version 300 es");
      heap.set(glsl, outPointer);
      u32()[sizePointer >> 2] = glsl.length;
      return 0;
    }
  };
}
`;

const page = `<!doctype html>
<meta charset="utf-8">
<title>WASM service</title>
<script type="module">
import {WasmTranslationService} from "/wasm-service.js";
import {wasmModules} from "/wasm-config.js";
window.wasmScenarios = (async () => {
  const tick = () => new Promise(resolve => setTimeout(resolve, 0));
  const fakeWorker = (behavior = {}) => {
    const worker = {
      posted: [], transfers: [], terminated: false, onmessage: null, onerror: null,
      postMessage(message, transfer = []) {
        worker.posted.push(message); worker.transfers.push(transfer);
        queueMicrotask(() => {
          if (message.type === "init") behavior.init?.(worker, message);
          else if (message.type === "translate") behavior.translate?.(worker, message);
        });
      },
      emit(data) { queueMicrotask(() => worker.onmessage?.({data})); },
      terminate() { worker.terminated = true; }
    };
    return worker;
  };
  const MODULES = {vkd3d: "/stub/vkd3d.js", spirvCross: "/stub/spirv-cross.js"};
  const dxbc = value => new Uint8Array([0x44, 0x58, 0x42, 0x43, value]).buffer;
  const out = {config: wasmModules === null ? "unconfigured" : "configured"};

  // request -> result through a worker double
  {
    const service = new WasmTranslationService({
      createWorker: () => fakeWorker({
        init: (w, message) => w.emit({type: "ready", id: message.id, heap: {vkd3d: 1000, spirvCross: 1000}}),
        translate: (w, message) => w.emit({type: "result", id: message.id, ok: true, stage: "ok",
          spv: new Uint8Array([1, 2, 3, 4]).buffer,
          glsl: new TextEncoder().encode("#version 300 es").buffer,
          heap: {vkd3d: 1000, spirvCross: 1000}})
      }),
      modules: MODULES, requestTimeoutMs: 0
    });
    const result = await service.request(dxbc(1));
    out.double = {status: result.status, glsl: new TextDecoder().decode(result.glsl)};
    await service.shutdown();
  }

  // cancellation drops queued requests and discards the in-flight result
  {
    const workers = [], dispatched = [];
    const service = new WasmTranslationService({
      createWorker: () => {
        const worker = fakeWorker({
          init: (w, message) => w.emit({type: "ready", id: message.id, heap: {vkd3d: 1, spirvCross: 1}}),
          translate: (w, message) => dispatched.push(message.id)
        });
        workers.push(worker);
        return worker;
      },
      modules: MODULES, requestTimeoutMs: 0
    });
    const first = service.request(dxbc(1));
    await tick();
    const second = service.request(dxbc(2));
    const third = service.request(dxbc(3));
    service.cancelGeneration(1);
    const [secondResult, thirdResult] = await Promise.all([second, third]);
    workers[0].emit({type: "result", id: dispatched[0], ok: true, stage: "ok",
      spv: new ArrayBuffer(1), glsl: new ArrayBuffer(1), heap: {vkd3d: 1, spirvCross: 1}});
    const firstResult = await first;
    out.cancel = {
      dispatched: dispatched.length,
      first: {status: firstResult.status, stale: firstResult.stale === true},
      queued: [secondResult.status, thirdResult.status]
    };
    await service.shutdown();
  }

  // unavailable: no module configuration
  {
    const service = new WasmTranslationService({createWorker: () => fakeWorker(), requestTimeoutMs: 0});
    const result = await service.request(dxbc(1));
    out.unavailable = {status: result.status, stage: result.stage, msg: result.msg};
    await service.shutdown();
  }

  // the real worker entry with stub glue: init, translate and result cross a
  // real module Worker boundary
  {
    const service = new WasmTranslationService({workerUrl: "/wasm-worker.js", modules: MODULES, requestTimeoutMs: 10000});
    const result = await service.request(dxbc(2));
    out.worker = {status: result.status, glsl: result.glsl ? new TextDecoder().decode(result.glsl) : null, msg: result.msg ?? null};
    await service.shutdown();
  }
  return out;
})().catch(error => { window.wasmError = String(error?.stack || error); throw error; });
</script>
`;

test("WASM translation service: worker result, cancellation and unavailable state", {timeout: 120000}, async t => {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "eigetsu-wasm-browser-"));
  const server = createServer(async (request, response) => {
    const pathname = new URL(request.url, "http://127.0.0.1").pathname;
    if (request.method === "GET" && pathname === "/") {
      response.writeHead(200, {"Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store"}).end(page);
      return;
    }
    if (request.method === "GET" && (pathname === "/stub/vkd3d.js" || pathname === "/stub/spirv-cross.js")) {
      const body = pathname === "/stub/vkd3d.js" ? VKD3D_STUB : CROSS_STUB;
      response.writeHead(200, {"Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store"}).end(body);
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
    if (path.dirname(actual) !== await realpath(os.tmpdir()) || !path.basename(actual).startsWith("eigetsu-wasm-browser-")) {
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
    try { return await evaluate("!!window.wasmScenarios"); } catch { return false; }
  }, "wasm scenarios", 15000).catch(() => false);
  if (!ready) {
    const reason = await evaluate("window.wasmError || 'window.wasmScenarios was never defined'");
    throw new Error("The WASM scenarios did not load: " + reason);
  }
  const results = await evaluate("window.wasmScenarios");
  assert.equal(results.config, "unconfigured", "the checked-in wasm-config.js names no modules");
  assert.deepEqual(results.double, {status: "ok", glsl: "#version 300 es"});
  assert.equal(results.cancel.dispatched, 1, "cancelled requests never reach the worker");
  assert.deepEqual(results.cancel.first, {status: "cancelled", stale: true});
  assert.deepEqual(results.cancel.queued, ["cancelled", "cancelled"]);
  assert.equal(results.unavailable.status, "error");
  assert.equal(results.unavailable.stage, "module-loader");
  assert.match(results.unavailable.msg, /not configured/);
  assert.equal(results.worker.status, "ok", results.worker.msg ?? "");
  assert.equal(results.worker.glsl, "#version 300 es");
  t.diagnostic("Real vkd3d-shader/SPIRV-Cross translation skipped: the optional modules are not available in the browser harness.");
});