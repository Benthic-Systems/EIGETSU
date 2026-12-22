// SPDX-License-Identifier: GPL-3.0-only
// Shader translation service: DXBC -> SPIR-V (vkd3d-shader) -> GLSL ES 300
// (SPIRV-Cross). Both WASM modules live in ONE worker and the pool is a single
// worker, so translation never overlaps with itself. The worker starts lazily
// on the first request, receives DXBC buffers through postMessage transfer
// lists, and is recycled when its heap crosses the soft budget; the host-side
// translation cache survives recycling.
//
// Memory policy (validated by verification/wasm-service-soak-2026-12-22.md):
//   initial 32 MiB / soft recycle 128 MiB / maximum 256 MiB per module.
// Emscripten linear memory grows but never shrinks, so a worker is recycled
// only when it is safe to do so (idle for the soft budget, always for the hard
// budget). Explicit malloc/free per request is tracked by bounded heap
// accountants; every allocation is released on success and failure paths.
//
// OOM is TRANSIENT and is NEVER negative-cached. vkd3d reports an internal
// allocation failure as rc -3 (VKD3D_ERROR_INVALID_ARGUMENT) rather than an OOM
// code, so an rc -3 observed at memory exhaustion is retryable. A caller that
// retries after the memory is released gets a fresh translation attempt, not a
// cached failure. Deterministic translation errors are negative-cached.
//
// The two WASM modules are configuration (glue URL plus optional wasm URL or
// bytes). No WASM binary is vendored in the repository.

export const MIB = 1024 * 1024;

// Proposed and measured budgets: 32 MiB initial heap, 128 MiB soft recycling
// threshold, 256 MiB hard cap, per module.
export const DEFAULT_BUDGETS = Object.freeze({
  initialHeapBytes: 32 * MIB,
  softHeapBytes: 128 * MIB,
  maxHeapBytes: 256 * MIB
});

export const ERROR_CLASS = Object.freeze({
  // The same input will fail the same way: safe to negative-cache.
  DETERMINISTIC: "DETERMINISTIC",
  // Resource pressure, worker loss or timeout: retry after recovery.
  TRANSIENT: "TRANSIENT",
  // A WASM trap or broken instance: the worker must be recreated.
  FAULT: "FAULT"
});

export const SERVICE_MESSAGE = Object.freeze({
  INIT: "init",
  TRANSLATE: "translate",
  QUIT: "quit",
  READY: "ready",
  RESULT: "result",
  FAULT: "fault"
});

function messageOf(error) {
  return String(error?.message || error || "Unknown error").slice(0, 400);
}

function heapLength(module) {
  const heap = module?.HEAPU8;
  return heap ? heap.length : 0;
}

function heapSnapshot(vkd3d, spirvCross) {
  return {vkd3d: heapLength(vkd3d), spirvCross: heapLength(spirvCross)};
}

function isUrlLike(value) {
  return typeof value === "string" || (typeof URL !== "undefined" && value instanceof URL);
}

// Module loading ------------------------------------------------------------
//
// A module source is a URL string/URL (the Emscripten glue JS, or the .wasm
// binary) or raw bytes (ArrayBuffer / typed array). A module configuration is
// either a glue URL or {glue, wasm} so the wasm binary can be a URL or bytes.
// Nothing is fetched or instantiated until a worker actually starts.

export function normalizeModuleSource(source, name = "module") {
  if (isUrlLike(source)) return {kind: "url", value: String(source)};
  if (source instanceof ArrayBuffer) return {kind: "bytes", value: new Uint8Array(source)};
  if (ArrayBuffer.isView(source)) {
    return {kind: "bytes", value: new Uint8Array(source.buffer, source.byteOffset, source.byteLength)};
  }
  throw new TypeError(
    'WASM module source for "' + name + '" must be a URL string, URL, ArrayBuffer or typed array');
}

export function normalizeModuleConfig(config, name = "module") {
  if (config == null) throw new TypeError('Missing WASM module configuration for "' + name + '"');
  if (isUrlLike(config)) return {name, glue: normalizeModuleSource(config, name + ".glue"), wasm: null};
  if (config instanceof ArrayBuffer || ArrayBuffer.isView(config)) {
    return {name, glue: null, wasm: normalizeModuleSource(config, name + ".wasm")};
  }
  if (typeof config !== "object") {
    throw new TypeError('WASM module configuration for "' + name + '" must be a URL or {glue, wasm}');
  }
  const glue = config.glue == null ? null : normalizeModuleSource(config.glue, name + ".glue");
  const wasm = config.wasm == null ? null : normalizeModuleSource(config.wasm, name + ".wasm");
  if (!glue && !wasm) throw new TypeError('WASM module configuration for "' + name + '" is empty');
  return {name, glue, wasm};
}

// The service's module loader: configuration or a factory returning it. The
// factory may be async so callers can discover URLs at runtime.
export function createModuleLoader(configOrFactory) {
  return async () => {
    const config = typeof configOrFactory === "function" ? await configOrFactory() : configOrFactory;
    if (!config || typeof config !== "object") {
      throw new TypeError("WASM modules are not configured (expected {vkd3d, spirvCross})");
    }
    return {
      vkd3d: normalizeModuleConfig(config.vkd3d, "vkd3d"),
      spirvCross: normalizeModuleConfig(config.spirvCross, "spirv-cross")
    };
  };
}

// Worker-side default instantiation for Emscripten MODULARIZE factories. The
// glue URL is imported; the wasm binary is located by URL or supplied as bytes.
// A custom loadModule can replace this (for example to share a compiled module).
export async function loadEmscriptenModule(moduleConfig, name = moduleConfig?.name ?? "module") {
  if (!moduleConfig?.glue) {
    throw new Error('WASM module "' + name + '" has no glue module URL; provide a custom loadModule');
  }
  const namespace = await import(moduleConfig.glue.value);
  const factory = namespace.default ?? namespace.createModule;
  if (typeof factory !== "function") {
    throw new Error('WASM glue module for "' + name + '" does not export a module factory');
  }
  const options = {};
  if (moduleConfig.wasm?.kind === "url") options.locateFile = () => moduleConfig.wasm.value;
  else if (moduleConfig.wasm?.kind === "bytes") options.wasmBinary = moduleConfig.wasm.value;
  return factory(options);
}

// Heap accounting -----------------------------------------------------------

export class TransientOomError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = "TransientOomError";
    this.code = "TRANSIENT_OOM";
    Object.assign(this, details);
  }
}

// Tracks explicit allocations (pointer -> bytes) so the service can prove that
// every request releases what it took and never exceeds its explicit budget.
export function createHeapAccountant({maxBytes = Number.POSITIVE_INFINITY} = {}) {
  if (!(maxBytes > 0)) throw new RangeError("maxBytes must be positive");
  const live = new Map();
  let outstandingBytes = 0;
  let peakBytes = 0;
  return {
    maxBytes,
    get outstandingBytes() { return outstandingBytes; },
    get peakBytes() { return peakBytes; },
    get count() { return live.size; },
    track(pointer, bytes) {
      if (!Number.isSafeInteger(pointer) || pointer <= 0) {
        throw new TypeError("invalid allocation pointer: " + pointer);
      }
      if (!Number.isSafeInteger(bytes) || bytes < 0) {
        throw new TypeError("invalid allocation size: " + bytes);
      }
      if (live.has(pointer)) throw new Error("allocation " + pointer + " is already tracked");
      if (outstandingBytes + bytes > maxBytes) {
        throw new TransientOomError(
          "heap accounting limit exceeded: " + (outstandingBytes + bytes) + " > " + maxBytes,
          {limit: maxBytes, requested: bytes, outstanding: outstandingBytes});
      }
      live.set(pointer, bytes);
      outstandingBytes += bytes;
      if (outstandingBytes > peakBytes) peakBytes = outstandingBytes;
      return pointer;
    },
    release(pointer) {
      const bytes = live.get(pointer);
      if (bytes === undefined) throw new Error("release of untracked allocation: " + pointer);
      live.delete(pointer);
      outstandingBytes -= bytes;
      return bytes;
    }
  };
}

// Failure classification ----------------------------------------------------

// vkd3d: 0 ok, 1 output too small, -2 VKD3D_ERROR_OUT_OF_MEMORY, -3
// VKD3D_ERROR_INVALID_ARGUMENT (also what an internal realloc failure returns),
// -4 invalid shader. SPIRV-Cross: 4 is a failed spvc_context_create (typically
// OOM); other non-zero codes are compile errors.
export function classifyTranslationFailure(stage, rc, {
  allocFailed = false,
  heapBytes = 0,
  maxHeapBytes = DEFAULT_BUDGETS.maxHeapBytes,
  oomPressureRatio = 0.9
} = {}) {
  if (stage === "vkd3d") {
    if (rc === -2) return ERROR_CLASS.TRANSIENT;
    if (rc === -3 && (allocFailed || heapBytes >= maxHeapBytes * oomPressureRatio)) {
      return ERROR_CLASS.TRANSIENT;
    }
    return ERROR_CLASS.DETERMINISTIC;
  }
  if (stage === "spirv-cross") {
    if (rc === 4) return ERROR_CLASS.TRANSIENT;
    return ERROR_CLASS.DETERMINISTIC;
  }
  return ERROR_CLASS.TRANSIENT;
}

// Translation core (runs inside the worker) ----------------------------------
//
// The two modules have independent linear memories, so the SPIR-V output is
// copied into a JS-owned ArrayBuffer and then into the SPIRV-Cross heap. Heap
// views are re-read after every call because growth replaces them.

function copyFromHeap(module, pointer, length) {
  const copy = new Uint8Array(length);
  if (length) copy.set(module.HEAPU8.subarray(pointer, pointer + length));
  return copy.buffer;
}

function readWasmString(module, pointer, length) {
  const limit = Math.min(length, 4096);
  if (!pointer || !limit) return "";
  return new TextDecoder().decode(module.HEAPU8.subarray(pointer, pointer + limit));
}

function allocTracked(module, accountant, bytes) {
  const pointer = module._malloc(bytes);
  if (!pointer) throw new TransientOomError("WASM allocation failed: " + bytes + " bytes", {bytes});
  try {
    accountant.track(pointer, bytes);
  } catch (error) {
    module._free(pointer);
    throw error;
  }
  return pointer;
}

function runStage({
  module, stage, entry, input, maxOutputBytes, maxHeapBytes, oomPressureRatio, accountant, growth
}) {
  let inPointer = 0;
  let outPointer = 0;
  let sizePointer = 0;
  let allocFailed = false;
  const allocate = bytes => {
    try {
      return allocTracked(module, accountant, bytes);
    } catch (error) {
      if (error instanceof TransientOomError) allocFailed = true;
      throw error;
    }
  };
  try {
    inPointer = allocate(input.length);
    module.HEAPU8.set(input, inPointer);
    sizePointer = allocate(4);
    let capacity = Math.max(65536, input.length * growth);
    for (let attempt = 0; ; attempt++) {
      outPointer = allocate(capacity);
      module.HEAPU32[sizePointer >> 2] = 0;
      const rc = module[entry](inPointer, input.length, outPointer, capacity, sizePointer) | 0;
      const size = module.HEAPU32[sizePointer >> 2] >>> 0;
      if (rc === 0) {
        return {ok: true, rc, output: copyFromHeap(module, outPointer, size), retries: attempt};
      }
      const message = readWasmString(module, outPointer, Math.min(size, capacity));
      accountant.release(outPointer);
      module._free(outPointer);
      outPointer = 0;
      if (rc === 1) {
        capacity *= 2;
        if (capacity > maxOutputBytes) {
          return {ok: false, rc, errorClass: ERROR_CLASS.DETERMINISTIC,
            msg: "output exceeds " + maxOutputBytes + " bytes"};
        }
        continue;
      }
      const heapBytes = heapLength(module);
      return {
        ok: false, rc, msg: message,
        errorClass: classifyTranslationFailure(stage, rc, {
          allocFailed, heapBytes, maxHeapBytes, oomPressureRatio
        })
      };
    }
  } finally {
    if (outPointer) { accountant.release(outPointer); module._free(outPointer); }
    if (sizePointer) { accountant.release(sizePointer); module._free(sizePointer); }
    if (inPointer) { accountant.release(inPointer); module._free(inPointer); }
  }
}

// Translates one DXBC blob end to end with explicit allocation and release.
// Returns {ok, spv, glsl, heap, live} or a structured failure carrying the
// stage, rc, message and errorClass. Never throws for translation failures.
export function translateDxbc({
  vkd3d,
  spirvCross,
  dxbc,
  maxHeapBytes = DEFAULT_BUDGETS.maxHeapBytes,
  maxOutputBytes = 128 * MIB,
  maxExplicitBytes = 2 * maxOutputBytes + 16,
  oomPressureRatio = 0.9
}) {
  if (!vkd3d || !spirvCross) throw new TypeError("translateDxbc requires both WASM modules");
  const input = dxbc instanceof Uint8Array ? dxbc : new Uint8Array(dxbc);
  const vkd3dAccountant = createHeapAccountant({maxBytes: maxExplicitBytes});
  const crossAccountant = createHeapAccountant({maxBytes: maxExplicitBytes});
  const live = () => ({
    vkd3d: vkd3dAccountant.outstandingBytes,
    spirvCross: crossAccountant.outstandingBytes
  });
  const heap = () => heapSnapshot(vkd3d, spirvCross);
  let stage = "vkd3d";
  try {
    const first = runStage({
      module: vkd3d, stage, entry: "_erd_vkd3d_dxbc_to_spirv", input,
      maxOutputBytes, maxHeapBytes, oomPressureRatio, accountant: vkd3dAccountant, growth: 8
    });
    if (!first.ok) return {...first, stage, heap: heap(), live: live()};
    stage = "spirv-cross";
    const second = runStage({
      module: spirvCross, stage, entry: "_erd_spirv_to_glsl_es300",
      input: new Uint8Array(first.output),
      maxOutputBytes, maxHeapBytes, oomPressureRatio, accountant: crossAccountant, growth: 16
    });
    if (!second.ok) return {...second, stage, spv: first.output, heap: heap(), live: live()};
    return {ok: true, spv: first.output, glsl: second.output, heap: heap(), live: live()};
  } catch (error) {
    const transient = error instanceof TransientOomError;
    return {
      ok: false, stage, rc: null, msg: messageOf(error),
      errorClass: transient ? ERROR_CLASS.TRANSIENT : ERROR_CLASS.FAULT,
      heap: heap(), live: live()
    };
  }
}

// Worker runtime ------------------------------------------------------------
//
// The worker entry calls startWorkerRuntime() once. It loads both modules on
// the init message and processes translations in arrival order; the host
// serializes them anyway (pool size 1).

export function startWorkerRuntime({
  scope = globalThis,
  loadModule = loadEmscriptenModule,
  maxHeapBytes = DEFAULT_BUDGETS.maxHeapBytes,
  maxOutputBytes = 128 * MIB
} = {}) {
  let modules = null;
  let moduleConfig = null;
  let chain = Promise.resolve();

  const heap = () => heapSnapshot(modules?.vkd3d, modules?.spirvCross);
  const post = (message, transfer = []) => scope.postMessage(message, transfer);

  async function ensureModules() {
    if (modules) return modules;
    if (!moduleConfig) throw new Error("worker received a translation before init");
    const [vkd3d, spirvCross] = await Promise.all([
      loadModule(moduleConfig.vkd3d, "vkd3d"),
      loadModule(moduleConfig.spirvCross, "spirv-cross")
    ]);
    modules = {vkd3d, spirvCross};
    return modules;
  }

  function onMessage(event) {
    const message = event?.data ?? event;
    if (message?.type === SERVICE_MESSAGE.INIT) {
      moduleConfig = message.modules;
      chain = chain.then(async () => {
        await ensureModules();
        post({type: SERVICE_MESSAGE.READY, id: message.id, heap: heap()});
      }).catch(error => {
        post({type: SERVICE_MESSAGE.FAULT, id: message.id, message: messageOf(error)});
      });
      return;
    }
    if (message?.type === SERVICE_MESSAGE.TRANSLATE) {
      chain = chain.then(async () => {
        await ensureModules();
        const result = translateDxbc({
          vkd3d: modules.vkd3d, spirvCross: modules.spirvCross,
          dxbc: new Uint8Array(message.dxbc),
          maxHeapBytes, maxOutputBytes
        });
        const transfer = [];
        if (result.spv) transfer.push(result.spv);
        if (result.glsl) transfer.push(result.glsl);
        post({type: SERVICE_MESSAGE.RESULT, id: message.id, ...result, heap: heap()}, transfer);
      }).catch(error => {
        post({type: SERVICE_MESSAGE.FAULT, id: message.id, message: messageOf(error)});
      });
      return;
    }
    if (message?.type === SERVICE_MESSAGE.QUIT) {
      scope.close?.();
    }
  }

  scope.onmessage = onMessage;
  return {onMessage};
}

// Host service --------------------------------------------------------------

function defaultCreateWorker({workerUrl, workerOptions} = {}) {
  if (!workerUrl) throw new Error("createWorker: workerUrl is required (or pass createWorker)");
  if (typeof Worker === "undefined") {
    throw new Error("createWorker: Worker is not available in this environment; pass createWorker");
  }
  return new Worker(workerUrl, {type: "module", ...workerOptions});
}

function toOwnedArrayBuffer(value) {
  if (value instanceof ArrayBuffer) return value;
  if (ArrayBuffer.isView(value)) {
    return value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
  }
  return null;
}

export class WasmTranslationService {
  constructor(options = {}) {
    this.createWorker = options.createWorker ??
      (() => defaultCreateWorker({workerUrl: options.workerUrl, workerOptions: options.workerOptions}));
    this.moduleLoader = createModuleLoader(options.moduleLoader ?? options.modules);
    this.softHeapBytes = options.softHeapBytes ?? DEFAULT_BUDGETS.softHeapBytes;
    this.maxHeapBytes = options.maxHeapBytes ?? DEFAULT_BUDGETS.maxHeapBytes;
    this.maxQueueDepth = options.maxQueueDepth ?? 64;
    this.maxQueueBytes = options.maxQueueBytes ?? 64 * MIB;
    this.maxRequestBytes = options.maxRequestBytes ?? 16 * MIB;
    this.cacheBudgetBytes = options.cacheBytes ?? 64 * MIB;
    this.maxNegativeEntries = options.maxNegativeEntries ?? 256;
    this.requestTimeoutMs = options.requestTimeoutMs ?? 30000;
    this.oomPressureRatio = options.oomPressureRatio ?? 0.9;

    this.generation = 0;
    this.seq = 0;
    this.closed = false;
    this.worker = null;
    this.workerReady = false;
    this.busy = false;
    this.pending = null;
    this.queue = [];
    this.queuedBytes = 0;
    this.inflightBytes = 0;
    this.lastHeap = {vkd3d: 0, spirvCross: 0};
    this.peakHeapBytes = 0;
    this.peakLiveBytes = 0;
    this.lastRecycleReason = null;
    this.cache = new Map();
    this.cacheBytes = 0;
    this.negative = new Map();
    this._stats = {
      requests: 0, ok: 0, translated: 0, applied: 0, cacheHits: 0, negativeHits: 0,
      deterministicFailures: 0, transientFailures: 0, oomTransients: 0,
      cancelledBeforeDispatch: 0, staleDiscarded: 0, queueFull: 0,
      recycles: 0, workerStarts: 0, restarts: 0, faults: 0, timeouts: 0,
      maxQueueDepth: 0
    };
  }

  get stats() {
    return {
      ...this._stats,
      generation: this.generation,
      queueDepth: this.queue.length,
      queuedBytes: this.queuedBytes,
      inflightBytes: this.inflightBytes,
      cacheEntries: this.cache.size,
      cacheBytes: this.cacheBytes,
      negativeEntries: this.negative.size,
      lastHeap: {...this.lastHeap},
      peakHeapBytes: this.peakHeapBytes,
      peakLiveBytes: this.peakLiveBytes,
      lastRecycleReason: this.lastRecycleReason
    };
  }

  // Asset-selection generation. Requests from older generations are dropped
  // from the queue (releasing their buffers) and stale in-flight results are
  // discarded. Returns the new generation.
  cancelGeneration(generation = this.generation + 1) {
    if (!Number.isSafeInteger(generation) || generation < 0) throw new TypeError("generation must be a non-negative integer");
    this.generation = Math.max(this.generation, generation);
    for (let index = this.queue.length - 1; index >= 0; index--) {
      const entry = this.queue[index];
      if (entry.generation >= this.generation) continue;
      this.queue.splice(index, 1);
      this.queuedBytes -= entry.byteLength;
      entry.dxbc = null;
      this._stats.cancelledBeforeDispatch++;
      entry.resolve({status: "cancelled", key: entry.key, generation: entry.generation});
    }
    return this.generation;
  }

  // Submits one DXBC buffer. The buffer's ownership passes to the service: it
  // is transferred to the worker on dispatch and released on cancellation.
  // Resolves to {status: "ok" | "error" | "cancelled" | "cache-hit" |
  // "negative-hit", ...}; it never rejects for translation failures.
  request(dxbc, {generation = this.generation, key = null} = {}) {
    if (this.closed) {
      return Promise.resolve({status: "error", errorClass: ERROR_CLASS.TRANSIENT, stage: "service", msg: "service is shut down"});
    }
    if (!Number.isSafeInteger(generation) || generation < 0) {
      return Promise.resolve({status: "error", errorClass: ERROR_CLASS.DETERMINISTIC, stage: "request", msg: "generation must be a non-negative integer"});
    }
    if (key !== null && typeof key !== "string") {
      return Promise.resolve({status: "error", errorClass: ERROR_CLASS.DETERMINISTIC, stage: "request", msg: "key must be a string"});
    }
    const buffer = toOwnedArrayBuffer(dxbc);
    if (!buffer) {
      return Promise.resolve({status: "error", errorClass: ERROR_CLASS.DETERMINISTIC, stage: "request", msg: "DXBC must be an ArrayBuffer or typed array"});
    }
    if (buffer.byteLength === 0) {
      return Promise.resolve({status: "error", errorClass: ERROR_CLASS.DETERMINISTIC, stage: "request", msg: "DXBC buffer is empty"});
    }
    if (buffer.byteLength > this.maxRequestBytes) {
      return Promise.resolve({status: "error", errorClass: ERROR_CLASS.DETERMINISTIC, stage: "request", msg: "DXBC buffer exceeds " + this.maxRequestBytes + " bytes"});
    }
    this._stats.requests++;
    if (generation < this.generation) {
      this._stats.cancelledBeforeDispatch++;
      return Promise.resolve({status: "cancelled", key, generation});
    }
    if (key !== null) {
      const cached = this._cacheGet(key);
      if (cached) {
        this._stats.cacheHits++;
        return Promise.resolve({status: "cache-hit", key, spv: cached.spv, glsl: cached.glsl});
      }
      const negative = this.negative.get(key);
      if (negative) {
        this._stats.negativeHits++;
        return Promise.resolve({status: "negative-hit", key, ...negative});
      }
    }
    if (this.queue.length >= this.maxQueueDepth || this.queuedBytes + buffer.byteLength > this.maxQueueBytes) {
      this._stats.queueFull++;
      return Promise.resolve({status: "error", errorClass: ERROR_CLASS.TRANSIENT, stage: "queue", msg: "translation queue is full"});
    }
    let resolve;
    const promise = new Promise(settle => { resolve = settle; });
    const entry = {
      id: ++this.seq, generation, key, dxbc: buffer, byteLength: buffer.byteLength,
      timer: null, resolve
    };
    this._enqueue(entry);
    this.queuedBytes += entry.byteLength;
    this._stats.maxQueueDepth = Math.max(this._stats.maxQueueDepth, this.queue.length);
    this._pump();
    return promise;
  }

  async shutdown() {
    if (this.closed) return;
    this.closed = true;
    this._failQueue({status: "error", errorClass: ERROR_CLASS.TRANSIENT, stage: "service", msg: "service shut down"});
    if (this.pending) {
      const entry = this.pending;
      this.pending = null;
      this.busy = false;
      if (entry.timer) clearTimeout(entry.timer);
      this.inflightBytes -= entry.byteLength;
      entry.resolve({status: "error", errorClass: ERROR_CLASS.TRANSIENT, stage: "service", msg: "service shut down"});
    }
    const worker = this.worker;
    this.worker = null;
    this.workerReady = false;
    if (worker) {
      try { worker.terminate(); } catch {}
    }
  }

  _enqueue(entry) {
    const index = this.queue.findIndex(other => other.generation < entry.generation);
    if (index === -1) this.queue.push(entry);
    else this.queue.splice(index, 0, entry);
  }

  _failQueue(result) {
    for (const entry of this.queue) {
      this.queuedBytes -= entry.byteLength;
      entry.dxbc = null;
      entry.resolve({...result, key: entry.key, generation: entry.generation});
    }
    this.queue = [];
  }

  _pump() {
    if (this.closed || this.busy || this.pending) return;
    if (!this.queue.length) {
      this._maybeRecycle();
      return;
    }
    if (!this.worker) {
      this._startWorker();
      return;
    }
    if (!this.workerReady) return;
    const entry = this.queue.shift();
    this.queuedBytes -= entry.byteLength;
    this.inflightBytes += entry.byteLength;
    this.busy = true;
    this.pending = entry;
    if (this.requestTimeoutMs > 0) {
      entry.timer = setTimeout(() => this._onTimeout(entry), this.requestTimeoutMs);
      entry.timer?.unref?.();
    }
    const dxbc = entry.dxbc;
    entry.dxbc = null;
    try {
      this.worker.postMessage({type: SERVICE_MESSAGE.TRANSLATE, id: entry.id, dxbc}, [dxbc]);
    } catch (error) {
      this._onWorkerGone("postMessage failed: " + messageOf(error));
    }
  }

  _startWorker() {
    if (this.closed || this.worker) return;
    let worker;
    try {
      worker = this.createWorker();
    } catch (error) {
      this._failQueue({status: "error", errorClass: ERROR_CLASS.TRANSIENT, stage: "worker", msg: messageOf(error)});
      return;
    }
    this.worker = worker;
    this.workerReady = false;
    this._attachWorker(worker);
    this.moduleLoader().then(modules => {
      if (this.worker !== worker) return;
      worker.postMessage({type: SERVICE_MESSAGE.INIT, id: ++this.seq, modules,
        limits: {softHeapBytes: this.softHeapBytes, maxHeapBytes: this.maxHeapBytes}});
    }).catch(error => {
      if (this.worker !== worker) return;
      this._recycleWorker("module-loader-error");
      this._failQueue({status: "error", errorClass: ERROR_CLASS.TRANSIENT, stage: "module-loader", msg: messageOf(error)});
    });
  }

  _attachWorker(worker) {
    const onMessage = message => { if (this.worker === worker) this._onWorkerMessage(message); };
    const onError = error => { if (this.worker === worker) this._onWorkerGone(messageOf(error?.message ?? error)); };
    if (typeof worker.addEventListener === "function") {
      worker.addEventListener("message", event => onMessage(event.data));
      worker.addEventListener("error", event => onError(event.error ?? event));
      return;
    }
    if (typeof worker.on === "function") {
      worker.on("message", onMessage);
      worker.on("error", onError);
      worker.on("exit", code => { if (code !== 0) onError(new Error("worker exited with code " + code)); });
      return;
    }
    worker.onmessage = event => onMessage(event?.data ?? event);
    worker.onerror = event => onError(event?.error ?? event);
  }

  _onWorkerMessage(message) {
    if (!message || typeof message !== "object") return;
    if (message.type === SERVICE_MESSAGE.READY) {
      this.workerReady = true;
      this._stats.workerStarts++;
      this._updateHeap(message.heap);
      this._pump();
      return;
    }
    if (message.type === SERVICE_MESSAGE.RESULT) {
      this._onResult(message);
      return;
    }
    if (message.type === SERVICE_MESSAGE.FAULT) {
      this._onFault(message);
    }
  }

  _updateHeap(heap) {
    if (!heap || !Number.isFinite(heap.vkd3d) || !Number.isFinite(heap.spirvCross)) return;
    this.lastHeap = {vkd3d: heap.vkd3d, spirvCross: heap.spirvCross};
    this.peakHeapBytes = Math.max(this.peakHeapBytes, heap.vkd3d, heap.spirvCross);
  }

  // Explicit allocations reported by the worker. They must return to zero after
  // every request; the peak is kept for diagnostics and the soak budgets.
  _updateLive(live) {
    if (!live || !Number.isFinite(live.vkd3d) || !Number.isFinite(live.spirvCross)) return;
    this.peakLiveBytes = Math.max(this.peakLiveBytes, live.vkd3d + live.spirvCross);
  }

  _onResult(message) {
    const entry = this.pending;
    if (!entry || entry.id !== message.id) return;
    this.pending = null;
    this.busy = false;
    if (entry.timer) { clearTimeout(entry.timer); entry.timer = null; }
    this.inflightBytes = Math.max(0, this.inflightBytes - entry.byteLength);
    this._updateHeap(message.heap);
    this._updateLive(message.live);
    this._stats.translated++;

    if (!message.ok) {
      const errorClass = message.errorClass ?? ERROR_CLASS.DETERMINISTIC;
      if (errorClass === ERROR_CLASS.TRANSIENT) {
        this._stats.transientFailures++;
        if (message.stage === "vkd3d" || message.stage === "spirv-cross") this._stats.oomTransients++;
      } else if (errorClass === ERROR_CLASS.DETERMINISTIC) {
        this._stats.deterministicFailures++;
        if (entry.key !== null) {
          this._negativeStore(entry.key, {stage: message.stage, rc: message.rc, errorClass, msg: message.msg});
        }
      }
      entry.resolve({
        status: "error", stage: message.stage, rc: message.rc, errorClass,
        msg: message.msg, retryable: errorClass === ERROR_CLASS.TRANSIENT, generation: entry.generation
      });
      this._maybeRecycle();
      this._pump();
      return;
    }

    this._stats.ok++;
    if (entry.generation < this.generation) {
      this._stats.staleDiscarded++;
      entry.resolve({status: "cancelled", key: entry.key, generation: entry.generation, stale: true});
    } else {
      if (entry.key !== null) {
        this._cacheStore(entry.key, {
          spv: message.spv, glsl: message.glsl,
          bytes: (message.spv?.byteLength ?? 0) + (message.glsl?.byteLength ?? 0)
        });
      }
      this._stats.applied++;
      entry.resolve({status: "ok", key: entry.key, spv: message.spv, glsl: message.glsl, generation: entry.generation});
    }
    this._maybeRecycle();
    this._pump();
  }

  _onFault(message) {
    const entry = this.pending;
    const ready = this.workerReady;
    if (entry && entry.id === message.id) {
      this.pending = null;
      this.busy = false;
      if (entry.timer) clearTimeout(entry.timer);
      this.inflightBytes = Math.max(0, this.inflightBytes - entry.byteLength);
      this._stats.faults++;
      entry.resolve({status: "error", errorClass: ERROR_CLASS.FAULT, stage: "worker",
        msg: message.message ?? "worker fault", retryable: true, generation: entry.generation});
    }
    this._recycleWorker("worker-fault");
    // A fault before the worker ever became ready is an init or module
    // failure: a restart would repeat it, so settle the queue instead of
    // respawning forever.
    if (!ready) {
      this._failQueue({status: "error", errorClass: ERROR_CLASS.FAULT, stage: "module-loader",
        msg: message.message ?? "worker failed to initialize", retryable: false});
    }
    this._pump();
  }

  _onWorkerGone(reason) {
    if (this.closed) return;
    const ready = this.workerReady;
    const entry = this.pending;
    if (entry) {
      this.pending = null;
      this.busy = false;
      if (entry.timer) clearTimeout(entry.timer);
      this.inflightBytes = Math.max(0, this.inflightBytes - entry.byteLength);
      this._stats.transientFailures++;
      entry.resolve({status: "error", errorClass: ERROR_CLASS.TRANSIENT, stage: "worker",
        msg: reason, retryable: true, generation: entry.generation});
    }
    this._recycleWorker("worker-gone", {restart: true});
    // A worker that dies before READY (for example a missing worker script)
    // cannot recover by respawning: settle the queue with the reason instead.
    if (!ready) {
      this._failQueue({status: "error", errorClass: ERROR_CLASS.FAULT, stage: "worker",
        msg: "worker failed to start: " + reason, retryable: false});
    }
    this._pump();
  }

  _onTimeout(entry) {
    if (this.pending !== entry) return;
    this.pending = null;
    this.busy = false;
    entry.timer = null;
    this.inflightBytes = Math.max(0, this.inflightBytes - entry.byteLength);
    this._stats.timeouts++;
    this._stats.transientFailures++;
    entry.resolve({status: "error", errorClass: ERROR_CLASS.TRANSIENT, stage: "watchdog",
      msg: "translation exceeded " + this.requestTimeoutMs + " ms", retryable: true, generation: entry.generation});
    this._recycleWorker("watchdog");
    this._pump();
  }

  _maybeRecycle() {
    if (!this.worker || !this.workerReady || this.busy || this.pending) return;
    const peak = Math.max(this.lastHeap.vkd3d, this.lastHeap.spirvCross);
    if (peak >= this.maxHeapBytes) {
      this._recycleWorker("hard-heap-limit");
      return;
    }
    if (peak >= this.softHeapBytes && this.queue.length === 0) {
      this._recycleWorker("soft-heap-limit");
    }
  }

  _recycleWorker(reason, {restart = false} = {}) {
    const worker = this.worker;
    this.worker = null;
    this.workerReady = false;
    this._stats.recycles++;
    if (restart) this._stats.restarts++;
    this.lastRecycleReason = reason;
    if (worker) {
      try { worker.terminate(); } catch {}
    }
  }

  _cacheGet(key) {
    const entry = this.cache.get(key);
    if (!entry) return null;
    this.cache.delete(key);
    this.cache.set(key, entry);
    return entry;
  }

  _cacheStore(key, entry) {
    const previous = this.cache.get(key);
    if (previous) {
      this.cacheBytes -= previous.bytes;
      this.cache.delete(key);
    }
    this.cache.set(key, entry);
    this.cacheBytes += entry.bytes;
    while (this.cacheBytes > this.cacheBudgetBytes) {
      const oldest = this.cache.keys().next().value;
      const evicted = this.cache.get(oldest);
      this.cacheBytes -= evicted.bytes;
      this.cache.delete(oldest);
    }
  }

  _negativeStore(key, info) {
    if (this.negative.has(key)) return;
    this.negative.set(key, info);
    while (this.negative.size > this.maxNegativeEntries) {
      this.negative.delete(this.negative.keys().next().value);
    }
  }
}
