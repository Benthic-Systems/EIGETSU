// SPDX-License-Identifier: GPL-3.0-only
// Host wiring for the optional WASM shader translation service: the modules
// are configuration, so the default build reports translation as unavailable
// and never starts a worker. Synthetic module URLs only; nothing is fetched.
import test from "node:test";
import assert from "node:assert/strict";
import {
  WASM_UNAVAILABLE, WASM_WORKER_URL, createWasmTranslationHost, wasmUnavailableReason
} from "../src/wasm-host.js";

const MODULES = {vkd3d: "https://example.invalid/vkd3d-shader.js", spirvCross: "https://example.invalid/spirv-cross.js"};

test("the worker URL points at the served worker entry", () => {
  assert.match(WASM_WORKER_URL.pathname, /\/wasm-worker\.js$/);
});

test("without module configuration the host is unavailable and creates no service", () => {
  let created = 0;
  class Service { constructor() { created++; } }
  const host = createWasmTranslationHost({modules: null, Service});
  assert.equal(host.available, false);
  assert.equal(host.reason, WASM_UNAVAILABLE);
  assert.equal(wasmUnavailableReason(null), WASM_UNAVAILABLE);
  assert.equal(host.service(), null);
  assert.equal(created, 0, "no service (and so no worker) without modules");
  assert.equal(host.cancel(), 1, "cancel advances the generation even before a service exists");
  assert.equal(host.generation, 1);
});

test("a configured host creates one service with the worker URL and modules", async () => {
  const created = [];
  class Service {
    constructor(options) { created.push(options); this.cancelled = []; this.closed = false; }
    cancelGeneration(generation) { this.cancelled.push(generation); }
    async shutdown() { this.closed = true; }
  }
  const workerUrl = new URL("https://example.invalid/viewer/wasm-worker.js");
  const host = createWasmTranslationHost({modules: MODULES, workerUrl, Service, serviceOptions: {requestTimeoutMs: 0}});
  assert.equal(host.available, true);
  assert.equal(host.reason, "");
  assert.equal(wasmUnavailableReason(MODULES), "");
  const service = host.service();
  assert.equal(host.service(), service, "one service per host");
  assert.equal(created.length, 1);
  assert.equal(created[0].workerUrl, workerUrl);
  assert.equal(created[0].modules, MODULES);
  assert.equal(created[0].requestTimeoutMs, 0);
  assert.equal(host.cancel(), 1);
  assert.equal(host.cancel(), 2);
  assert.deepEqual(service.cancelled, [1, 2], "generation cancellation reaches the service");
  await host.shutdown();
  assert.equal(service.closed, true);
});
