// SPDX-License-Identifier: GPL-3.0-only
// Optional WASM shader translation modules - configuration, never content.
//
// The viewer translates DXBC shader programs with two WebAssembly modules:
// vkd3d-shader (DXBC -> SPIR-V) and SPIRV-Cross (SPIR-V -> GLSL ES 300). They
// are a separate optional package: no WASM binary or Emscripten glue is
// vendored in this repository or distributed with EIGETSU. A deployment that
// has the builds serves their glue JS next to the viewer and names them here,
// for example:
//
//   export const wasmModules = {
//     vkd3d: {glue: "./wasm/vkd3d-shader.js", wasm: "./wasm/vkd3d-shader.wasm"},
//     spirvCross: {glue: "./wasm/spirv-cross.js", wasm: "./wasm/spirv-cross.wasm"}
//   };
//
// Each entry is a glue URL or {glue, wasm}: wasm is optional (the glue locates
// its own binary) and may be a URL or raw bytes. Under the viewer's
// connect-src 'none' policy, raw wasm bytes avoid fetching the binary at
// runtime. Leave null to run the viewer without shader translation: the shader
// inspector then reports it as unavailable instead of failing.
export const wasmModules = globalThis.EIGETSU_WASM_MODULES ?? null;
