// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import path from "node:path";
import {
  WasmTranslationService, createHeapAccountant, createModuleLoader, classifyTranslationFailure,
  normalizeModuleSource, translateDxbc, ERROR_CLASS, MIB, SERVICE_MESSAGE, TransientOomError
} from "../src/wasm-service.js";

const MODULES = {
  vkd3d: "https://example.invalid/vkd3d-shader.js",
  spirvCross: "https://example.invalid/spirv-cross.js"
};
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const dxbc = (tag = 0, length = 4) => {
  const bytes = new Uint8Array(length);
  bytes[0] = tag;
  return bytes.buffer;
};

// Minimal Worker-like double: postMessage delivers to the behavior on a
// microtask (or the caller's scheduler), emit() delivers a worker message,
// terminate() is recorded. The livelock regressions pass a macrotask
// scheduler: a recursive microtask respawn starves timers, so only a
// macrotask delivery lets the test's own timeout fail the run cleanly instead
// of hanging it.
function fakeWorker(behavior = {}, {defer = queueMicrotask} = {}) {
  const worker = {
    posted: [], transfers: [], terminated: false, onmessage: null, onerror: null,
    postMessage(message, transfer = []) {
      worker.posted.push(message);
      worker.transfers.push(transfer);
      defer(() => {
        try {
          if (message.type === SERVICE_MESSAGE.INIT) behavior.init?.(worker, message);
          else if (message.type === SERVICE_MESSAGE.TRANSLATE) behavior.translate?.(worker, message);
        } catch (error) {
          worker.onerror?.(error);
        }
      });
    },
    emit(data) { defer(() => worker.onmessage?.({data})); },
    terminate() { worker.terminated = true; behavior.terminate?.(worker); }
  };
  return worker;
}

const READY_HEAP = {vkd3d: 1000, spirvCross: 1000};

function successFactory({initHeap = READY_HEAP, resultHeap = READY_HEAP} = {}) {
  const workers = [];
  const factory = () => {
    const worker = fakeWorker({
      init: (w, message) => w.emit({type: SERVICE_MESSAGE.READY, id: message.id, heap: initHeap}),
      translate: (w, message) => w.emit({
        type: SERVICE_MESSAGE.RESULT, id: message.id, ok: true, stage: "ok",
        spv: new Uint8Array([message.id & 0xff]).buffer,
        glsl: new Uint8Array([1]).buffer,
        heap: resultHeap
      })
    });
    workers.push(worker);
    return worker;
  };
  return {factory, workers};
}

function fakeWasmModule({heapBytes = MIB, entry, onCall}) {
  const heap = new Uint8Array(heapBytes);
  const u32 = new Uint32Array(heap.buffer);
  let next = 64;
  const allocations = new Map();
  return {
    allocations,
    get HEAPU8() { return heap; },
    get HEAPU32() { return u32; },
    _malloc(bytes) {
      const pointer = next;
      next += bytes + 8;
      if (next > heap.length) return 0;
      allocations.set(pointer, bytes);
      return pointer;
    },
    _free(pointer) {
      if (!allocations.delete(pointer)) throw new Error("double free of " + pointer);
    },
    [entry](inPointer, inLength, outPointer, outCapacity, sizePointer) {
      return onCall({heap, u32, inPointer, inLength, outPointer, outCapacity, sizePointer});
    }
  };
}

test("starts lazily, keeps one worker and sends both modules in one init message", async () => {
  const {factory, workers} = successFactory();
  const modules = {
    vkd3d: MODULES.vkd3d,
    spirvCross: {glue: MODULES.spirvCross, wasm: new Uint8Array([0, 97, 115, 109])}
  };
  const service = new WasmTranslationService({createWorker: factory, modules, requestTimeoutMs: 0});
  assert.equal(workers.length, 0, "no worker before the first request");
  const results = await Promise.all([service.request(dxbc(1)), service.request(dxbc(2)), service.request(dxbc(3))]);
  assert.deepEqual(results.map(result => result.status), ["ok", "ok", "ok"]);
  assert.equal(workers.length, 1, "pool size is one");
  const init = workers[0].posted.filter(message => message.type === SERVICE_MESSAGE.INIT);
  assert.equal(init.length, 1);
  assert.deepEqual(Object.keys(init[0].modules).sort(), ["spirvCross", "vkd3d"]);
  assert.equal(init[0].modules.vkd3d.glue.value, MODULES.vkd3d);
  assert.equal(init[0].modules.spirvCross.wasm.kind, "bytes");
  assert.equal(init[0].modules.spirvCross.wasm.value.length, 4);
  assert.deepEqual(init[0].limits, {softHeapBytes: 128 * MIB, maxHeapBytes: 256 * MIB});
  await service.shutdown();
});

test("DXBC buffers are transferred to the worker", async () => {
  const {factory, workers} = successFactory();
  const service = new WasmTranslationService({createWorker: factory, modules: MODULES, requestTimeoutMs: 0});
  const buffer = dxbc(9);
  await service.request(buffer);
  const index = workers[0].posted.findIndex(message => message.type === SERVICE_MESSAGE.TRANSLATE);
  assert.equal(workers[0].transfers[index].length, 1);
  assert.equal(workers[0].transfers[index][0], buffer);
  await service.shutdown();
});

test("queues by asset generation: newest generation first, FIFO within one", async () => {
  const order = [];
  let releases = [];
  const factory = () => fakeWorker({
    init: (w, message) => w.emit({type: SERVICE_MESSAGE.READY, id: message.id, heap: READY_HEAP}),
    translate: (w, message) => {
      order.push(new Uint8Array(message.dxbc)[0]);
      releases.push(() => w.emit({
        type: SERVICE_MESSAGE.RESULT, id: message.id, ok: true, stage: "ok",
        spv: new ArrayBuffer(1), glsl: new ArrayBuffer(1), heap: READY_HEAP
      }));
    }
  });
  const service = new WasmTranslationService({createWorker: factory, modules: MODULES, requestTimeoutMs: 0});
  const promises = [service.request(dxbc(1), {generation: 1})];
  await tick();
  assert.deepEqual(order, [1], "only one translation runs at a time");
  promises.push(
    service.request(dxbc(2), {generation: 1}),
    service.request(dxbc(3), {generation: 3}),
    service.request(dxbc(4), {generation: 2}),
    service.request(dxbc(5), {generation: 3})
  );
  for (let index = 0; index < 4; index++) {
    releases.shift()();
    await tick();
  }
  assert.deepEqual(order, [1, 3, 5, 4, 2]);
  releases.shift()();
  const results = await Promise.all(promises);
  assert.ok(results.every(result => result.status === "ok"));
  await service.shutdown();
});

test("cancellation drops queued requests, releases their bytes and never dispatches them", async () => {
  const dispatched = [];
  let releaseFirst = null;
  const factory = () => fakeWorker({
    init: (w, message) => w.emit({type: SERVICE_MESSAGE.READY, id: message.id, heap: READY_HEAP}),
    translate: (w, message) => {
      dispatched.push(new Uint8Array(message.dxbc)[0]);
      releaseFirst = () => w.emit({
        type: SERVICE_MESSAGE.RESULT, id: message.id, ok: true, stage: "ok",
        spv: new ArrayBuffer(1), glsl: new ArrayBuffer(1), heap: READY_HEAP
      });
    }
  });
  const service = new WasmTranslationService({createWorker: factory, modules: MODULES, requestTimeoutMs: 0});
  const first = service.request(dxbc(1), {generation: 0});
  const second = service.request(dxbc(2), {generation: 0});
  const third = service.request(dxbc(3), {generation: 0});
  await tick();
  assert.equal(service.stats.queuedBytes, 8, "two queued four-byte buffers are accounted");
  service.cancelGeneration(1);
  assert.equal(service.stats.queuedBytes, 0, "cancelled requests release their bytes");
  assert.deepEqual(await second, {status: "cancelled", key: null, generation: 0});
  assert.deepEqual(await third, {status: "cancelled", key: null, generation: 0});
  releaseFirst();
  const firstResult = await first;
  assert.equal(firstResult.status, "cancelled");
  assert.equal(firstResult.stale, true);
  assert.deepEqual(dispatched, [1], "cancelled requests never reach the worker");
  await service.shutdown();
});

test("rc -3 at memory exhaustion is TRANSIENT, never negative-cached, and a retry re-attempts", async () => {
  let translateCalls = 0;
  const workers = [];
  const factory = () => {
    const worker = fakeWorker({
      init: (w, message) => w.emit({type: SERVICE_MESSAGE.READY, id: message.id, heap: READY_HEAP}),
      translate: (w, message) => {
        translateCalls++;
        if (translateCalls === 1) {
          // Exactly what the soak observed: vkd3d's internal realloc failure
          // surfaces as rc -3 with the heap at the cap.
          w.emit({
            type: SERVICE_MESSAGE.RESULT, id: message.id, ok: false, stage: "vkd3d", rc: -3,
            errorClass: ERROR_CLASS.TRANSIENT, msg: "vkd3d_realloc Out of memory",
            heap: {vkd3d: 256 * MIB, spirvCross: 1000}
          });
        } else {
          w.emit({
            type: SERVICE_MESSAGE.RESULT, id: message.id, ok: true, stage: "ok",
            spv: new ArrayBuffer(4), glsl: new ArrayBuffer(2), heap: READY_HEAP
          });
        }
      }
    });
    workers.push(worker);
    return worker;
  };
  const service = new WasmTranslationService({createWorker: factory, modules: MODULES, requestTimeoutMs: 0});
  const first = await service.request(dxbc(7), {key: "shader-7"});
  assert.equal(first.status, "error");
  assert.equal(first.errorClass, ERROR_CLASS.TRANSIENT);
  assert.equal(first.retryable, true);
  assert.equal(service.stats.negativeEntries, 0, "OOM is never negative-cached");
  assert.equal(service.stats.oomTransients, 1);
  assert.equal(workers[0].terminated, true, "the worker at the hard limit is recycled");
  const second = await service.request(dxbc(7), {key: "shader-7"});
  assert.equal(second.status, "ok", "the retry re-attempts instead of returning a cached failure");
  assert.equal(translateCalls, 2);
  assert.equal(service.stats.negativeHits, 0);
  assert.equal(workers.length, 2);
  await service.shutdown();
});

test("a deterministic rc -3 at low heap is negative-cached", async () => {
  let translateCalls = 0;
  const factory = () => fakeWorker({
    init: (w, message) => w.emit({type: SERVICE_MESSAGE.READY, id: message.id, heap: READY_HEAP}),
    translate: (w, message) => {
      translateCalls++;
      w.emit({
        type: SERVICE_MESSAGE.RESULT, id: message.id, ok: false, stage: "vkd3d", rc: -3,
        errorClass: ERROR_CLASS.DETERMINISTIC, msg: "invalid shader",
        heap: {vkd3d: 1000, spirvCross: 1000}
      });
    }
  });
  const service = new WasmTranslationService({createWorker: factory, modules: MODULES, requestTimeoutMs: 0});
  const first = await service.request(dxbc(1), {key: "bad"});
  assert.equal(first.errorClass, ERROR_CLASS.DETERMINISTIC);
  const second = await service.request(dxbc(1), {key: "bad"});
  assert.equal(second.status, "negative-hit");
  assert.equal(translateCalls, 1);
  await service.shutdown();
});

test("failure classification treats OOM signals as TRANSIENT only", () => {
  assert.equal(classifyTranslationFailure("vkd3d", -2), ERROR_CLASS.TRANSIENT);
  assert.equal(classifyTranslationFailure("vkd3d", -3, {heapBytes: 250 * MIB, maxHeapBytes: 256 * MIB}), ERROR_CLASS.TRANSIENT);
  assert.equal(classifyTranslationFailure("vkd3d", -3, {heapBytes: 16 * MIB, maxHeapBytes: 256 * MIB}), ERROR_CLASS.DETERMINISTIC);
  assert.equal(classifyTranslationFailure("vkd3d", -3, {allocFailed: true}), ERROR_CLASS.TRANSIENT);
  assert.equal(classifyTranslationFailure("vkd3d", -4), ERROR_CLASS.DETERMINISTIC);
  assert.equal(classifyTranslationFailure("spirv-cross", 4), ERROR_CLASS.TRANSIENT);
  assert.equal(classifyTranslationFailure("spirv-cross", 2), ERROR_CLASS.DETERMINISTIC);
});

test("translateDxbc runs both stages, copies outputs out and releases every allocation", () => {
  const vkd3d = fakeWasmModule({
    entry: "_erd_vkd3d_dxbc_to_spirv",
    onCall: ({heap, u32, outPointer, sizePointer}) => {
      const spv = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
      heap.set(spv, outPointer);
      u32[sizePointer >> 2] = spv.length;
      return 0;
    }
  });
  const spirvCross = fakeWasmModule({
    entry: "_erd_spirv_to_glsl_es300",
    onCall: ({heap, u32, outPointer, sizePointer}) => {
      const glsl = new TextEncoder().encode("#version 300 es\n");
      heap.set(glsl, outPointer);
      u32[sizePointer >> 2] = glsl.length;
      return 0;
    }
  });
  const result = translateDxbc({vkd3d, spirvCross, dxbc: new Uint8Array([0x44, 0x58, 0x42, 0x43])});
  assert.equal(result.ok, true);
  assert.deepEqual([...new Uint8Array(result.spv)], [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(new TextDecoder().decode(result.glsl), "#version 300 es\n");
  assert.deepEqual(result.live, {vkd3d: 0, spirvCross: 0});
  assert.equal(vkd3d.allocations.size, 0);
  assert.equal(spirvCross.allocations.size, 0);
});

test("translateDxbc retries a too-small output buffer without leaking it", () => {
  let calls = 0;
  const capacities = [];
  const vkd3d = fakeWasmModule({
    entry: "_erd_vkd3d_dxbc_to_spirv",
    onCall: ({heap, u32, outPointer, outCapacity, sizePointer}) => {
      calls++;
      capacities.push(outCapacity);
      if (calls === 1) {
        u32[sizePointer >> 2] = 0;
        return 1;
      }
      heap.set(new Uint8Array([9]), outPointer);
      u32[sizePointer >> 2] = 1;
      return 0;
    }
  });
  const spirvCross = fakeWasmModule({
    entry: "_erd_spirv_to_glsl_es300",
    onCall: ({heap, u32, outPointer, sizePointer}) => {
      heap.set(new Uint8Array([7]), outPointer);
      u32[sizePointer >> 2] = 1;
      return 0;
    }
  });
  const result = translateDxbc({vkd3d, spirvCross, dxbc: new Uint8Array([1, 2, 3, 4])});
  assert.equal(result.ok, true);
  assert.deepEqual(capacities, [65536, 131072]);
  assert.deepEqual(result.live, {vkd3d: 0, spirvCross: 0});
  assert.equal(vkd3d.allocations.size, 0);
});

test("translateDxbc classifies rc -3 by heap pressure and still releases memory", () => {
  const heapBytes = 128 * 1024;
  const failingVkd3d = () => fakeWasmModule({
    heapBytes,
    entry: "_erd_vkd3d_dxbc_to_spirv",
    onCall: ({u32, sizePointer}) => {
      u32[sizePointer >> 2] = 0;
      return -3;
    }
  });
  const spirvCross = fakeWasmModule({entry: "_erd_spirv_to_glsl_es300"});
  const common = {spirvCross, dxbc: new Uint8Array([1, 2, 3, 4]), maxOutputBytes: 64 * 1024};
  const exhausted = failingVkd3d();
  const transient = translateDxbc({...common, vkd3d: exhausted, maxHeapBytes: heapBytes});
  assert.equal(transient.ok, false);
  assert.equal(transient.errorClass, ERROR_CLASS.TRANSIENT);
  assert.deepEqual(transient.live, {vkd3d: 0, spirvCross: 0});
  assert.equal(exhausted.allocations.size, 0);
  const roomy = failingVkd3d();
  const deterministic = translateDxbc({...common, vkd3d: roomy, maxHeapBytes: 256 * MIB});
  assert.equal(deterministic.ok, false);
  assert.equal(deterministic.errorClass, ERROR_CLASS.DETERMINISTIC);
  assert.deepEqual(deterministic.live, {vkd3d: 0, spirvCross: 0});
  assert.equal(roomy.allocations.size, 0);
});

test("heap accounting is bounded and balanced", () => {
  const accountant = createHeapAccountant({maxBytes: 10});
  accountant.track(1, 4);
  accountant.track(2, 6);
  assert.equal(accountant.outstandingBytes, 10);
  assert.equal(accountant.peakBytes, 10);
  assert.throws(() => accountant.track(3, 1), TransientOomError);
  assert.equal(accountant.release(1), 4);
  assert.equal(accountant.outstandingBytes, 6);
  accountant.track(3, 4);
  assert.throws(() => accountant.release(1), /untracked allocation/);
  assert.equal(accountant.release(2), 6);
  assert.equal(accountant.release(3), 4);
  assert.equal(accountant.outstandingBytes, 0);
});

test("module sources normalize URLs and bytes as configuration", async () => {
  const bytes = new Uint8Array([0, 97, 115, 109]);
  assert.deepEqual(normalizeModuleSource("a.js"), {kind: "url", value: "a.js"});
  assert.deepEqual(normalizeModuleSource(new URL("https://x/a.js")), {kind: "url", value: "https://x/a.js"});
  assert.equal(normalizeModuleSource(bytes).kind, "bytes");
  assert.equal(normalizeModuleSource(bytes.buffer).kind, "bytes");
  assert.throws(() => normalizeModuleSource(42), TypeError);
  const modules = await createModuleLoader({
    vkd3d: "https://x/vkd3d.js",
    spirvCross: {glue: "https://x/spirv.js", wasm: bytes}
  })();
  assert.equal(modules.vkd3d.glue.value, "https://x/vkd3d.js");
  assert.equal(modules.vkd3d.wasm, null);
  assert.equal(modules.spirvCross.wasm.kind, "bytes");
  assert.equal(modules.spirvCross.wasm.value.length, 4);
  await assert.rejects(() => createModuleLoader({vkd3d: "https://x/vkd3d.js"})(), /Missing WASM module configuration/);
});

test("soft-threshold recycling preserves completed results and respawns on demand", async () => {
  const {factory, workers} = successFactory({
    initHeap: {vkd3d: 100, spirvCross: 100},
    resultHeap: {vkd3d: 200, spirvCross: 100}
  });
  const service = new WasmTranslationService({
    createWorker: factory, modules: MODULES, softHeapBytes: 100, maxHeapBytes: 1000, requestTimeoutMs: 0
  });
  const first = await service.request(dxbc(1), {key: "a"});
  assert.equal(first.status, "ok");
  assert.equal(workers.length, 1);
  assert.equal(workers[0].terminated, true, "soft threshold recycles an idle worker");
  const second = await service.request(dxbc(1), {key: "a"});
  assert.equal(second.status, "cache-hit", "the translation cache survives recycling");
  assert.equal(workers.length, 1, "a cache hit does not restart the worker");
  const third = await service.request(dxbc(2), {key: "b"});
  assert.equal(third.status, "ok");
  assert.equal(workers.length, 2, "the next miss restarts the worker lazily");
  assert.equal(first.status, "ok");
  await service.shutdown();
});

test("hard heap limit recycles the worker and queued work continues on a fresh one", async () => {
  let translateCalls = 0;
  const workers = [];
  const factory = () => {
    const worker = fakeWorker({
      init: (w, message) => w.emit({type: SERVICE_MESSAGE.READY, id: message.id, heap: READY_HEAP}),
      translate: (w, message) => {
        translateCalls++;
        w.emit({
          type: SERVICE_MESSAGE.RESULT, id: message.id, ok: true, stage: "ok",
          spv: new ArrayBuffer(1), glsl: new ArrayBuffer(1),
          heap: translateCalls === 1 ? {vkd3d: 900, spirvCross: 1000} : {vkd3d: 100, spirvCross: 100}
        });
      }
    });
    workers.push(worker);
    return worker;
  };
  const service = new WasmTranslationService({
    createWorker: factory, modules: MODULES, softHeapBytes: 500, maxHeapBytes: 1000, requestTimeoutMs: 0
  });
  const results = await Promise.all([service.request(dxbc(1)), service.request(dxbc(2))]);
  assert.deepEqual(results.map(result => result.status), ["ok", "ok"]);
  assert.equal(workers.length, 2);
  assert.equal(workers[0].terminated, true);
  await service.shutdown();
});

test("the queue is bounded by depth and by bytes", async () => {
  const holdFactory = () => fakeWorker({
    init: (w, message) => w.emit({type: SERVICE_MESSAGE.READY, id: message.id, heap: READY_HEAP}),
    translate: () => {}
  });
  const byDepth = new WasmTranslationService({
    createWorker: holdFactory, modules: MODULES, maxQueueDepth: 2, maxQueueBytes: MIB, requestTimeoutMs: 0
  });
  const first = byDepth.request(dxbc(1));
  const second = byDepth.request(dxbc(2));
  const rejected = await byDepth.request(dxbc(3));
  assert.equal(rejected.status, "error");
  assert.equal(rejected.stage, "queue");
  assert.equal(byDepth.stats.queueFull, 1);
  await tick();
  await byDepth.shutdown();
  await Promise.all([first, second]);

  const byBytes = new WasmTranslationService({
    createWorker: holdFactory, modules: MODULES, maxQueueDepth: 10, maxQueueBytes: 4, requestTimeoutMs: 0
  });
  const dispatched = byBytes.request(dxbc(1));
  const tooLarge = await byBytes.request(dxbc(2));
  assert.equal(tooLarge.status, "error");
  assert.equal(tooLarge.stage, "queue");
  await byBytes.shutdown();
  await dispatched;
});

test("invalid requests fail without starting a worker", async () => {
  const {factory, workers} = successFactory();
  const service = new WasmTranslationService({createWorker: factory, modules: MODULES, requestTimeoutMs: 0});
  assert.equal((await service.request(new ArrayBuffer(0))).status, "error");
  assert.equal((await service.request("nope")).status, "error");
  assert.equal((await service.request(dxbc(1), {key: 7})).status, "error");
  assert.equal(workers.length, 0);
  await service.shutdown();
});

test("a module-loader failure settles queued work instead of hanging", async () => {
  const service = new WasmTranslationService({
    createWorker: () => fakeWorker(),
    moduleLoader: () => { throw new Error("bad module config"); },
    requestTimeoutMs: 0
  });
  const result = await service.request(dxbc(1));
  assert.equal(result.status, "error");
  assert.equal(result.stage, "module-loader");
  assert.match(result.msg, /bad module config/);
  await service.shutdown();
});

test("an init fault settles queued work instead of respawning forever", {timeout: 5000}, async () => {
  let workers = 0, faults = 0;
  const defer = task => setTimeout(task, 0);
  const factory = () => {
    workers++;
    return fakeWorker({
      // Bounded: a regressed service would respawn forever, so stop
      // answering after a few faults and let the test timeout fail the run
      // cleanly instead of keeping the process alive.
      init: (w, message) => { if (faults++ < 4) w.emit({type: SERVICE_MESSAGE.FAULT, id: message.id, message: "glue import failed"}); }
    }, {defer});
  };
  const service = new WasmTranslationService({createWorker: factory, modules: MODULES, requestTimeoutMs: 0});
  const result = await service.request(dxbc(1));
  assert.equal(result.status, "error");
  assert.equal(result.stage, "module-loader");
  assert.match(result.msg, /glue import failed/);
  assert.equal(workers, 1, "a failed init is not retried in a loop");
  await service.shutdown();
});

test("a worker that dies before READY settles queued work", {timeout: 5000}, async () => {
  let workers = 0;
  const defer = task => setTimeout(task, 0);
  const factory = () => {
    workers++;
    const worker = fakeWorker({}, {defer});
    // Bounded like the init-fault case: only the first few deaths are
    // delivered, so a regressed respawn loop goes quiet and the timeout wins.
    if (workers <= 4) defer(() => worker.onerror?.(new Error("worker script failed")));
    return worker;
  };
  const service = new WasmTranslationService({createWorker: factory, modules: MODULES, requestTimeoutMs: 0});
  const result = await service.request(dxbc(1));
  assert.equal(result.status, "error");
  assert.equal(result.stage, "worker");
  assert.match(result.msg, /worker script failed/);
  assert.equal(workers, 1, "a worker that never started is not respawned");
  await service.shutdown();
});

test("a worker fault is reported as FAULT and the next request gets a fresh worker", async () => {
  let translateCalls = 0;
  const workers = [];
  const factory = () => {
    const worker = fakeWorker({
      init: (w, message) => w.emit({type: SERVICE_MESSAGE.READY, id: message.id, heap: READY_HEAP}),
      translate: (w, message) => {
        translateCalls++;
        if (translateCalls === 1) w.emit({type: SERVICE_MESSAGE.FAULT, id: message.id, message: "wasm trap"});
        else w.emit({
          type: SERVICE_MESSAGE.RESULT, id: message.id, ok: true, stage: "ok",
          spv: new ArrayBuffer(1), glsl: new ArrayBuffer(1), heap: READY_HEAP
        });
      }
    });
    workers.push(worker);
    return worker;
  };
  const service = new WasmTranslationService({createWorker: factory, modules: MODULES, requestTimeoutMs: 0});
  const first = await service.request(dxbc(1));
  assert.equal(first.errorClass, ERROR_CLASS.FAULT);
  assert.equal(workers[0].terminated, true);
  const second = await service.request(dxbc(2));
  assert.equal(second.status, "ok");
  assert.equal(workers.length, 2);
  await service.shutdown();
});

// Read-only check of the scratch builds named by the assignment. Both modules
// are required for a real translation test, so this skips honestly when either
// is absent. Nothing is vendored or copied into the repository.
const SCRATCH_WASM = "C:\\Users\\alyss\\AppData\\Local\\Temp\\opencode\\wasm-corpus-gates";

test("the scratch WASM builds are valid modules (skipped when absent)", async t => {
  const vkd3dPath = path.join(SCRATCH_WASM, "out", "vkd3d-shader.wasm");
  const crossPath = path.join(SCRATCH_WASM, "out", "spirv-cross.wasm");
  let vkd3d, spirvCross;
  try {
    [vkd3d, spirvCross] = await Promise.all([readFile(vkd3dPath), readFile(crossPath)]);
  } catch (error) {
    if (["ENOENT", "ENOTDIR", "EACCES", "EPERM"].includes(error.code)) {
      t.skip("scratch WASM build not available at " + SCRATCH_WASM + " (" + (error.path ?? error.code) + ")");
      return;
    }
    throw error;
  }
  assert.ok(WebAssembly.validate(vkd3d));
  assert.ok(WebAssembly.validate(spirvCross));
  const modules = await createModuleLoader({
    vkd3d: {glue: path.join(SCRATCH_WASM, "out", "vkd3d-shader.js"), wasm: vkd3d},
    spirvCross: {glue: path.join(SCRATCH_WASM, "out", "spirv-cross.js"), wasm: spirvCross}
  })();
  assert.equal(modules.vkd3d.wasm.kind, "bytes");
  assert.equal(modules.vkd3d.wasm.value.length, vkd3d.length);
  assert.equal(modules.spirvCross.wasm.kind, "bytes");
});
