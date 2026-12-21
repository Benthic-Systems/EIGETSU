// SPDX-License-Identifier: GPL-3.0-only
// Unit tests for the bitfield and buffer-texture lowerings in dxbc-glsl.js.
//
// The GLSL polyfills cannot run under Node, so this file works in two layers:
//   - it transcribes the polyfill expressions shipped in the shader prelude
//     (one function per GLSL function, same shift/mask arithmetic) and checks
//     them against the independent reference model in bitfield-reference.mjs
//     over every edge-case value x offset x width;
//   - it asserts the emitted GLSL text itself: the prelude lines that carry
//     the clamping and sign-extension logic, the call sites with their
//     operand conversions, the buffer uniform table and the texel math.
// The browser test (dxbc-lowering.browser.mjs) executes the actual GLSL in
// WebGL 2 against the same reference. No game bytes are embedded.
import test from "node:test";
import assert from "node:assert/strict";
import {translateShaderPair} from "../src/dxbc-glsl.js";
import {
  dxbcShader, dxbcInstruction, dxbcRegister, dxbcScalarImmediate, dxbcImmediate,
  dxbcDclResource, dxbcBufferLd, dxbcResourceTypeModifier, dxbcDataTypeModifier,
  dxbcOpcode, dxbcRegisterType
} from "./dxbc-fixtures.mjs";
import {
  BITFIELD_VALUES, BITFIELD_OFFSETS, BITFIELD_WIDTHS,
  referenceBfeU, referenceBfeI, referenceBfi, referenceBrev, referencePopc,
  referenceMsbU, referenceLsbU, referenceMsbI
} from "./bitfield-reference.mjs";

// --- transcription of the shipped GLSL polyfills ---------------------------
const clampRange = (offset, bits) => {
  const off = offset & 31;
  const w = Math.min(bits & 31, 32 - off);
  return {off, w};
};
function modelBfeU(v, offset, bits) {
  const {off, w} = clampRange(offset, bits);
  if (w === 0) return 0;
  const mask = w === 32 ? 0xffffffff : ((1 << w) - 1) >>> 0;
  return ((v >>> off) & mask) >>> 0;
}
function modelBfeI(v, offset, bits) {
  let u = modelBfeU(v, offset, bits);
  const {w} = clampRange(offset, bits);
  if (w > 0 && w < 32 && ((u >>> (w - 1)) & 1) !== 0) u = (u | (0xffffffff << w)) >>> 0;
  return u | 0;
}
function modelBfi(base, insert, offset, bits) {
  const {off, w} = clampRange(offset, bits);
  if (w === 0) return base >>> 0;
  const mask = (((w === 32 ? 0xffffffff : ((1 << w) - 1) >>> 0) << off) >>> 0);
  return (((base & ~mask) | ((insert << off) & mask)) >>> 0);
}
function modelBrev(v) {
  v = (((v >>> 1) & 0x55555555) | ((v & 0x55555555) << 1)) >>> 0;
  v = (((v >>> 2) & 0x33333333) | ((v & 0x33333333) << 2)) >>> 0;
  v = (((v >>> 4) & 0x0f0f0f0f) | ((v & 0x0f0f0f0f) << 4)) >>> 0;
  v = (((v >>> 8) & 0x00ff00ff) | ((v & 0x00ff00ff) << 8)) >>> 0;
  return ((v >>> 16) | (v << 16)) >>> 0;
}
function modelPopc(v) {
  v = (v - ((v >>> 1) & 0x55555555)) >>> 0;
  v = ((v & 0x33333333) + ((v >>> 2) & 0x33333333)) >>> 0;
  v = ((v + (v >>> 4)) & 0x0f0f0f0f) >>> 0;
  return ((Math.imul(v, 0x01010101) >>> 24)) | 0;
}
function modelMsbU(v) {
  if (v === 0) return -1;
  let r = 0;
  if (v >= 0x10000) { v >>>= 16; r += 16; }
  if (v >= 0x100) { v >>>= 8; r += 8; }
  if (v >= 0x10) { v >>>= 4; r += 4; }
  if (v >= 0x4) { v >>>= 2; r += 2; }
  if (v >= 0x2) { r += 1; }
  return r;
}
function modelLsbU(v) { return v === 0 ? -1 : modelMsbU((v & (0 - v)) >>> 0); }
function modelMsbI(v) { return v < 0 ? modelMsbU((~v) >>> 0) : modelMsbU(v >>> 0); }

// --- fixtures --------------------------------------------------------------
const positionElement = {name: "SV_Position", index: 0, systemValue: 1, componentType: 3, register: 0, mask: 0x0f, usedMask: 0};

// A vertex shader with a general instruction stream: the declarations the
// subset needs, then the given code, then ret.
function vertexShader(code, {
  inputs = [{name: "POSITION", register: 0, mask: 0x0f, usedMask: 0x0f}],
  outputs = [positionElement],
  temps = 2,
  cbuffers = [],
  declarations = []
} = {}) {
  return dxbcShader({
    stage: "vs", inputs, outputs, cbuffers,
    code: [
      dxbcInstruction(dxbcOpcode.dclGlobalFlags),
      ...declarations,
      ...inputs.map(element => dxbcInstruction(dxbcOpcode.dclInput, dxbcRegister(dxbcRegisterType.input, element.register))),
      dxbcInstruction(dxbcOpcode.dclOutputSiv, dxbcRegister(dxbcRegisterType.output, 0), 1),
      dxbcInstruction(dxbcOpcode.dclTemps, temps),
      ...code,
      dxbcInstruction(dxbcOpcode.ret)
    ]
  });
}
function translate(vs) {
  return translateShaderPair({vs, ps: dxbcFixturePixel()});
}
let pixelCache = null;
function dxbcFixturePixel() {
  if (pixelCache) return pixelCache;
  const ps = dxbcShader({stage: "ps", code: [
    dxbcInstruction(dxbcOpcode.dclGlobalFlags),
    dxbcInstruction(dxbcOpcode.dclOutput, dxbcRegister(dxbcRegisterType.output, 0)),
    dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0), dxbcImmediate(0, 0, 0, 0)),
    dxbcInstruction(dxbcOpcode.ret)
  ], inputs: [positionElement], outputs: [{name: "SV_Target", register: 0, mask: 0x0f, usedMask: 0}]});
  return (pixelCache = ps);
}
// Destination (mask mode, full xyzw) and source (swizzle mode) register forms.
const full = register => dxbcRegister(register, 0);
const input = (register, swizzle = 0xe4) => dxbcRegister(dxbcRegisterType.input, register, swizzle, {swizzle: true});

// --- bit-equivalence -------------------------------------------------------
test("the bitfield polyfill model is bit-equivalent to the D3D reference", t => {
  let cases = 0;
  const mismatches = [];
  for (const value of BITFIELD_VALUES) for (const offset of BITFIELD_OFFSETS) for (const bits of BITFIELD_WIDTHS) {
    cases++;
    if (modelBfeU(value, offset, bits) !== referenceBfeU(value, offset, bits)) mismatches.push("ubfe(" + value + ", " + offset + ", " + bits + ")");
    if (modelBfeI(value, offset, bits) !== referenceBfeI(value, offset, bits)) mismatches.push("ibfe(" + value + ", " + offset + ", " + bits + ")");
    if (modelBfi(value, ~value, offset, bits) !== referenceBfi(value, ~value, offset, bits)) mismatches.push("bfi(" + value + ", " + (~value) + ", " + offset + ", " + bits + ")");
  }
  for (const value of BITFIELD_VALUES) {
    cases += 5;
    if (modelBrev(value) !== referenceBrev(value)) mismatches.push("bfrev(" + value + ")");
    if (modelPopc(value) !== referencePopc(value)) mismatches.push("countbits(" + value + ")");
    if (modelMsbU(value) !== referenceMsbU(value)) mismatches.push("firstbit_hi(" + value + ")");
    if (modelLsbU(value) !== referenceLsbU(value)) mismatches.push("firstbit_lo(" + value + ")");
    if (modelMsbI(value | 0) !== referenceMsbI(value | 0)) mismatches.push("firstbit_shi(" + value + ")");
  }
  assert.deepEqual(mismatches, []);
  assert.ok(cases > 2000, "expected a large case corpus, got " + cases);
  const ternary = BITFIELD_VALUES.length * BITFIELD_OFFSETS.length * BITFIELD_WIDTHS.length;
  t.diagnostic("bit-equivalence: " + ternary + " value x offset x width cases for each of ubfe/ibfe/bfi and " +
    BITFIELD_VALUES.length + " values for each unary op (" + cases + " checks total), 0 mismatches");
});

// --- bitfield lowering text ------------------------------------------------
test("bfi lowers to the bfi4 polyfill with per-component offset and width", () => {
  const vs = vertexShader([
    dxbcInstruction(dxbcOpcode.bfi, full(dxbcRegisterType.temp), dxbcImmediate(1, 2, 3, 4), dxbcScalarImmediate(8), input(1), input(0)),
    dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0), dxbcRegister(dxbcRegisterType.temp, 0, 0xe4, {swizzle: true}))
  ], {inputs: [
    {name: "POSITION", register: 0, mask: 0x0f, usedMask: 0x0f},
    {name: "TEXCOORD", register: 1, mask: 0x0f, usedMask: 0x0f}
  ]});
  const source = translate(vs).vertexShader;
  assert.match(source, /r0 = bfi4\(floatBitsToUint\(a_position0\), floatBitsToUint\(a_texcoord0\), ivec4\(8, 8, 8, 8\), ivec4\(1, 2, 3, 4\)\);/);
  assert.match(source, /^uint bfi\(uint base, uint ins, int offset, int bits\)$/m);
  assert.match(source, /if \(w == 0\) return base;/);
  assert.match(source, /uint mask = \(\(1u << uint\(w\)\) - 1u\) << uint\(off\);/);
});

test("partial destination masks lower per component with the matching swizzle entry", () => {
  const vs = vertexShader([
    dxbcInstruction(dxbcOpcode.ubfe, dxbcRegister(dxbcRegisterType.temp, 0, 0x4),
      dxbcScalarImmediate(8), dxbcScalarImmediate(32), input(0, 0x1b)),
    dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0), dxbcRegister(dxbcRegisterType.temp, 0, 0xaa, {swizzle: true}))
  ]);
  const source = translate(vs).vertexShader;
  // The destination is .z, so the source component is swizzle[2] - the .wzyx
  // source's y entry - not the first swizzle entry (.w).
  assert.match(source, /uint value_2 = bfe_u\(floatBitsToUint\(a_position0\.y\), 32, 8\);/);
  assert.match(source, /r0\.z = value_2;/);
});

test("every bitfield opcode lowers to its polyfill", () => {
  const cases = [
    [dxbcOpcode.ubfe, 3, /bfe_u4\(/, /bfe_u\(/],
    [dxbcOpcode.ibfe, 3, /bfe_i4\(/, /bfe_i\(/],
    [dxbcOpcode.bfi, 4, /bfi4\(/, /bfi\(/],
    [dxbcOpcode.bfrev, 1, /brev4\(/, /brev\(/],
    [dxbcOpcode.countbits, 1, /popc4\(/, /popc\(/],
    [dxbcOpcode.firstbitHi, 1, /msb_u4\(/, /msb_u\(/],
    [dxbcOpcode.firstbitLo, 1, /lsb_u4\(/, /lsb_u\(/],
    [dxbcOpcode.firstbitShi, 1, /msb_i4\(/, /msb_i\(/]
  ];
  for (const [opcode, count, vector, scalar] of cases) {
    const sources = Array.from({length: count}, (_, i) => input(i % 2));
    const code = [
      dxbcInstruction(opcode, full(dxbcRegisterType.temp), ...sources),
      dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0), dxbcRegister(dxbcRegisterType.temp, 0, 0xe4, {swizzle: true}))
    ];
    const twoInputs = [
      {name: "POSITION", register: 0, mask: 0x0f, usedMask: 0x0f},
      {name: "TEXCOORD", register: 1, mask: 0x0f, usedMask: 0x0f}
    ];
    const vectorSource = translate(vertexShader(code, {inputs: twoInputs})).vertexShader;
    assert.match(vectorSource, vector, "opcode " + opcode + " vector form");
    const partialSource = translate(vertexShader([
      dxbcInstruction(opcode, dxbcRegister(dxbcRegisterType.temp, 0, 2), ...sources),
      dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0), dxbcRegister(dxbcRegisterType.temp, 0, 0x55, {swizzle: true}))
    ], {inputs: twoInputs})).vertexShader;
    assert.match(partialSource, scalar, "opcode " + opcode + " scalar form");
  }
});

test("bitfield edge cases lower with clamping arithmetic, not shifts by 32", () => {
  // offset 0 / offset 32 / bits 0 / bits 32 are all in the polyfill's clamps:
  // no emitted shift can reach 32 because w == 32 is special-cased and
  // off == 32 forces w == 0.
  const source = translate(vertexShader([
    dxbcInstruction(dxbcOpcode.ubfe, full(dxbcRegisterType.temp), input(0), dxbcScalarImmediate(0), dxbcScalarImmediate(32)),
    dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0), dxbcRegister(dxbcRegisterType.temp, 0, 0xe4, {swizzle: true}))
  ])).vertexShader;
  assert.match(source, /int off = offset & 31;/);
  assert.match(source, /int w = min\(bits & 31, 32 - off\);/);
  assert.match(source, /if \(w == 0\) return 0u;/);
  assert.match(source, /uint mask = \(1u << uint\(w\)\) - 1u;/);
});

// --- buffer-texture lowering ----------------------------------------------
function bufferShader({load, resource = 0, components = 0x4444, readSwizzle = 0xe4} = {}) {
  return vertexShader([
    load ?? dxbcBufferLd({dst: dxbcRegister(dxbcRegisterType.temp, 0, 0xf), address: input(0), resource, resourceSwizzle: 0xe4, dataType: components}),
    dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0), dxbcRegister(dxbcRegisterType.temp, 0, readSwizzle, {swizzle: true}))
  ], {declarations: [dxbcDclResource({register: resource, components})]});
}

test("buffer loads lower to texelFetch of packed RGBA32UI words", () => {
  const result = translate(bufferShader());
  const source = result.vertexShader;
  assert.match(source, /uniform highp usampler2D u_buf_t0;/);
  assert.match(source, /uniform highp int u_buf_t0_wlog2;/);
  assert.match(source, /uniform highp int u_buf_t0_words;/);
  assert.match(source, /uint buf_word\(highp usampler2D buf, highp int wlog2, highp int words, uint word\)/);
  assert.match(source, /if \(word >= uint\(words\)\) return 0u;/);
  assert.match(source, /highp uvec4 texel = texelFetch\(buf, ivec2\(int\(\(word >> 2u\) & rowMask\), int\(word >> \(w \+ 2u\)\)\), 0\);/);
  assert.match(source, /return texel\[int\(word & 3u\)\];/);
  // Four words of the element, one fetch each.
  for (const [component, word] of [[0, 0], [1, 1], [2, 2], [3, 3]]) {
    assert.match(source, new RegExp("uint value_" + component + " = buf_word\\(u_buf_t0, u_buf_t0_wlog2, u_buf_t0_words, [^;]*\\* 4u" + (word ? " \\+ " + word + "u" : "") + "[^;]*\\);"));
    assert.match(source, new RegExp("r0\\." + "xyzw"[component] + " = value_" + component + ";"));
  }
  assert.deepEqual(result.buffers, [{
    register: 0, semantic: "t0", uniform: "u_buf_t0",
    wlog2Uniform: "u_buf_t0_wlog2", wordsUniform: "u_buf_t0_words",
    elementWords: 4, componentTypes: [4, 4, 4, 4], offset: 3
  }]);
});

test("the resource swizzle selects the fetched component per destination component", () => {
  const source = translate(bufferShader({
    load: dxbcBufferLd({dst: dxbcRegister(dxbcRegisterType.temp, 0, 0xf), address: input(0), resourceSwizzle: 0x1b})
  })).vertexShader;
  // .wzyx -> destination x reads component w (word 3), destination w reads x (word 0).
  for (const [component, word] of [[0, 3], [1, 2], [2, 1], [3, 0]]) {
    assert.match(source, new RegExp("uint value_" + component + " = buf_word\\([^;]*" + (word ? "\\+ " + word + "u" : "\\* 4u") + "[^;]*\\);"));
    assert.match(source, new RegExp("r0\\." + "xyzw"[component] + " = value_" + component + ";"));
  }
});

test("a one-component buffer uses the element index as the word index", () => {
  const source = translate(bufferShader({
    components: 0x0005,
    load: dxbcBufferLd({dst: dxbcRegister(dxbcRegisterType.temp, 0, 1), address: input(0), resourceSwizzle: 0x0, dataType: 0x0005}),
    readSwizzle: 0x0
  })).vertexShader;
  assert.match(source, /uint value_0 = buf_word\(u_buf_t0, u_buf_t0_wlog2, u_buf_t0_words, [^;]*floatBitsToUint\(a_position0\.x\)[^;]*\);/);
  assert.match(source, /r0\.x = value_0;/);
});

test("a buffer declaration and load can target the position output", () => {
  const source = translate(vertexShader([
    dxbcBufferLd({dst: dxbcRegister(dxbcRegisterType.output, 0), address: input(0)})
  ], {declarations: [dxbcDclResource({register: 0})]})).vertexShader;
  assert.match(source, /vec4 position = uintBitsToFloat\(uvec4\(buf_word\([^;]*\+ 1u/);
});

test("buffer loads accept partial destination masks", () => {
  const source = translate(vertexShader([
    dxbcBufferLd({dst: dxbcRegister(dxbcRegisterType.temp, 0, 1), address: input(0)}),
    dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0), dxbcRegister(dxbcRegisterType.temp, 0, 0x00, {swizzle: true}))
  ], {declarations: [dxbcDclResource({register: 0})]})).vertexShader;
  assert.match(source, /uint value_0 = buf_word\(/);
  assert.match(source, /r0\.x = value_0;/);
  assert.doesNotMatch(source, /r0\.y = value_/);
});

test("scalar buffer loads ignore unused resource swizzle components", () => {
  const source = translate(bufferShader({
    components: 0x0005,
    load: dxbcBufferLd({dst: dxbcRegister(dxbcRegisterType.temp, 0, 1), address: input(0),
      resourceSwizzle: 0xe4, dataType: 0x0005}),
    readSwizzle: 0
  })).vertexShader;
  assert.match(source, /uint value_0 = buf_word\(/);
  assert.match(source, /r0\.x = value_0;/);
  assert.doesNotMatch(source, /r0\.y = value_/);
});

test("multiple buffer registers get independent uniforms", () => {
  const result = translate(vertexShader([
    dxbcBufferLd({dst: dxbcRegister(dxbcRegisterType.temp, 0, 1), address: input(0), resource: 0}),
    dxbcBufferLd({dst: dxbcRegister(dxbcRegisterType.temp, 0, 2), address: input(0), resource: 3, resourceSwizzle: 0}),
    dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0), dxbcRegister(dxbcRegisterType.temp, 0, 0x55, {swizzle: true}))
  ], {declarations: [dxbcDclResource({register: 0}), dxbcDclResource({register: 3})]})).vertexShader;
  assert.match(result, /uniform highp usampler2D u_buf_t0;/);
  assert.match(result, /uniform highp usampler2D u_buf_t3;/);
  assert.match(result, /buf_word\(u_buf_t3, u_buf_t3_wlog2, u_buf_t3_words/);
});

// --- typed-subset errors ---------------------------------------------------
test("unsupported buffer and bitfield forms throw with the DWORD offset", () => {
  const ps = dxbcFixturePixel();
  // ld without a declaration.
  assert.throws(() => translate(vertexShader([
    dxbcBufferLd({dst: full(dxbcRegisterType.temp), address: input(0)})
  ], {declarations: []})), /ld at DWORD 12 reads t0 without a dcl_resource declaration/);
  // A 3D texture resource is outside the subset.
  assert.throws(() => translate(vertexShader([
    dxbcBufferLd({dst: full(dxbcRegisterType.temp), address: input(0)})
  ], {declarations: [dxbcInstruction(dxbcOpcode.dclResource | (4 << 11), [0x00107000, 0], 0x4444)]})),
    /unsupported resource type 4 in dcl_resource at DWORD 3: the subset declares only buffer and 2D texture resources/);
  // ld of a 2D texture: the declaration is accepted, the load is not.
  assert.throws(() => translate(vertexShader([
    dxbcBufferLd({dst: full(dxbcRegisterType.temp), address: input(0)})
  ], {declarations: [dxbcInstruction(dxbcOpcode.dclResource | (3 << 11), [0x00107000, 0], 0x4444)]})),
    /ld at DWORD 16 reads t0, which dcl_resource at DWORD 3 declares as resource type 3: the subset loads only buffer resources/);
  // unorm components need a numeric conversion the subset does not implement.
  assert.throws(() => translate(vertexShader([
    dxbcBufferLd({dst: full(dxbcRegisterType.temp), address: input(0)})
  ], {declarations: [dxbcDclResource({register: 0, components: 0x1111})]})),
    /unsupported dcl_resource component types 0x00001111 at DWORD 3/);
  // A swizzle entry beyond the declared component count.
  assert.throws(() => translate(vertexShader([
    dxbcBufferLd({dst: full(dxbcRegisterType.temp), address: input(0), resourceSwizzle: 0x4, dataType: 0x0005}),
    dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0), dxbcRegister(dxbcRegisterType.temp, 0, 0xe4, {swizzle: true}))
  ], {declarations: [dxbcDclResource({register: 0, components: 0x0005})]})),
    /ld at DWORD \d+ reads component 1 of t0, which dcl_resource declares with 1 component/);
  // Data-type modifier disagreeing with the declaration.
  assert.throws(() => translate(vertexShader([
    dxbcBufferLd({dst: full(dxbcRegisterType.temp), address: input(0), dataType: 0x5555}),
    dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0), dxbcRegister(dxbcRegisterType.temp, 0, 0xe4, {swizzle: true}))
  ], {declarations: [dxbcDclResource({register: 0, components: 0x4444})]})),
    /ld at DWORD \d+ declares data type 0x00005555 but dcl_resource t0 at DWORD 3 declares 0x00004444/);
  // A texture ld (resource-type modifier 3): only buffers are supported.
  assert.throws(() => translate(vertexShader([
    dxbcInstruction(0x8000002d, dxbcResourceTypeModifier(3), dxbcDataTypeModifier(0x5555),
      full(dxbcRegisterType.temp), input(0), dxbcRegister(dxbcRegisterType.resource, 0, 0xe4, {swizzle: true})),
    dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0), dxbcRegister(dxbcRegisterType.temp, 0, 0xe4, {swizzle: true}))
  ], {declarations: [dxbcDclResource({register: 0})]})),
    /unsupported resource type 3 in ld at DWORD \d+: the subset reads only buffer resources/);
  // An unsupported instruction modifier.
  assert.throws(() => translate(vertexShader([
    dxbcInstruction(0x8000002d, 0x80000001, dxbcDataTypeModifier(0x4444),
      full(dxbcRegisterType.temp), input(0), dxbcRegister(dxbcRegisterType.resource, 0, 0xe4, {swizzle: true})),
    dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0), dxbcRegister(dxbcRegisterType.temp, 0, 0xe4, {swizzle: true}))
  ], {declarations: [dxbcDclResource({register: 0})]})),
    /unsupported instruction modifier 0x80000001 in ld at DWORD \d+/);
  // ld_raw is outside the subset.
  assert.throws(() => translate(vertexShader([
    dxbcInstruction(0xa5, full(dxbcRegisterType.temp), input(0), dxbcRegister(dxbcRegisterType.resource, 0, 0xe4, {swizzle: true}))
  ])), /unsupported DXBC opcode 165 at DWORD 12/);
  // A bitfield op reading an undeclared input register.
  assert.throws(() => translate(vertexShader([
    dxbcInstruction(dxbcOpcode.bfrev, full(dxbcRegisterType.temp), input(1)),
    dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0), dxbcRegister(dxbcRegisterType.temp, 0, 0xe4, {swizzle: true}))
  ])), /source v1 is read without a dcl_input declaration/);
  // A bitfield op reading a temp component that was never written.
  assert.throws(() => translate(vertexShader([
    dxbcInstruction(dxbcOpcode.bfrev, dxbcRegister(dxbcRegisterType.temp, 0, 1), input(0)),
    dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0), dxbcRegister(dxbcRegisterType.temp, 0, 0x55, {swizzle: true}))
  ])), /temp r0 is read before it is written/);
  // A malformed immediate token: the dimension field must be scalar or vec4.
  assert.throws(() => translate(vertexShader([
    dxbcInstruction(dxbcOpcode.bfrev, full(dxbcRegisterType.temp), [0x00004000])
  ])), /unsupported immediate operand token 0x00004000: only scalar and vec4 immediates exist/);
  // A bfrev whose source operand is missing entirely.
  assert.throws(() => translateShaderPair({vs: dxbcShader({stage: "vs", code: [
    dxbcInstruction(dxbcOpcode.bfrev, full(dxbcRegisterType.temp))
  ]}), ps: dxbcFixturePixel()}), /truncated source operand in bfrev at DWORD 2/);
  // The pixel subset still rejects a non-constant colour.
  assert.throws(() => translateShaderPair({vs: vertexShader([
    dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0), input(0))
  ]), ps: dxbcShader({stage: "ps", code: [
    dxbcInstruction(dxbcOpcode.dclOutput, dxbcRegister(dxbcRegisterType.output, 0)),
    dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0), dxbcRegister(dxbcRegisterType.input, 0, 0xe4, {swizzle: true})),
    dxbcInstruction(dxbcOpcode.ret)
  ], inputs: [positionElement], outputs: [{name: "SV_Target", register: 0}]})}), /source v0 is read without a dcl_input declaration/);
});

test("pixel constant colour must write an output register", () => {
  const vs = vertexShader([dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0), input(0))]);
  const ps = dxbcShader({stage: "ps", code: [
    dxbcInstruction(dxbcOpcode.dclOutput, dxbcRegister(dxbcRegisterType.output, 0)),
    dxbcInstruction(dxbcOpcode.dclTemps, 1),
    dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.temp, 0), dxbcImmediate(0, 0, 0, 0)),
    dxbcInstruction(dxbcOpcode.ret)
  ], inputs: [positionElement], outputs: [{name: "SV_Target", register: 0}]});
  assert.throws(() => translateShaderPair({vs, ps}), /the pixel shader never writes its SV_Target output/);
});
