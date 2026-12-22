// SPDX-License-Identifier: GPL-3.0-only
// Host wiring for the optional WASM shader translation service. The WASM
// modules are configuration (wasm-config.js), never vendored: without them the
// viewer stays a metadata inspector and reports translation as unavailable.
import {WasmTranslationService} from "./wasm-service.js";
import {wasmModules} from "./wasm-config.js";

// The worker entry hosts both modules; it is served next to this module.
export const WASM_WORKER_URL = new URL("./wasm-worker.js", import.meta.url);

export const WASM_UNAVAILABLE =
  "Shader translation is unavailable in this build: the optional vkd3d-shader and SPIRV-Cross WASM modules are not configured (wasm-config.js).";

export function wasmUnavailableReason(modules = wasmModules) {
  return modules ? "" : WASM_UNAVAILABLE;
}

// One host per viewer. The service starts its worker lazily on the first
// request; every new asset selection advances the generation so queued DXBC
// buffers are released and stale results are discarded.
export function createWasmTranslationHost({
  modules = wasmModules,
  workerUrl = WASM_WORKER_URL,
  serviceOptions = {},
  Service = WasmTranslationService
} = {}) {
  const available = modules != null;
  let service = null, generation = 0;
  return {
    available,
    reason: wasmUnavailableReason(modules),
    get generation() { return generation; },
    service() {
      if (!available) return null;
      if (!service) service = new Service({workerUrl, modules, ...serviceOptions});
      return service;
    },
    cancel() {
      generation++;
      service?.cancelGeneration(generation);
      return generation;
    },
    async shutdown() {
      const current = service;
      service = null;
      await current?.shutdown();
    }
  };
}
