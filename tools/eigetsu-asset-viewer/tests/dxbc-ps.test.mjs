// SPDX-License-Identifier: GPL-3.0-only
// Unit tests for the minimal pixel-shader path in dxbc-glsl.js: PS inputs and
// varyings matched by semantic name+index, arithmetic and register operations,
// combined texture-sampler bindings with implicit-LOD sampling, and alpha
// discard. Synthetic DXBC only; no game bytes are embedded.
import test from "node:test";
import assert from "node:assert/strict";
import {translateShaderPair, linkStageIo} from "../src/dxbc-glsl.js";
import {
  dxbcShader, dxbcInstruction, dxbcRegister, dxbcDclResource, dxbcDclSampler, dxbcSample, dxbcSampleLod,
  dxbcInputPs, dxbcInputPsSiv, dxbcDiscard, dxbcP0Pair, dxbcP2Pair, dxbcP3Pair, dxbcP5Pair,
  dxbcScalarImmediate, dxbcImmediate, dxbcOpcode, dxbcRegisterType, dxbcBufferLd
} from "./dxbc-fixtures.mjs";

const inputElement = register => ({name: "POSITION", register, mask: 0x0f, usedMask: 0x0f});
const positionElement = {name: "SV_Position", index: 0, systemValue: 1, componentType: 3, register: 0, mask: 0x0f, usedMask: 0};

// A VS/PS pair whose TEXCOORD0 interface is written by the vertex stage with
// `vsMask` and declared by the pixel stage with `psMask`.
function maskedPair({vsMask = 0x0f, psMask = 0x0f, psUsedMask = psMask, psSwizzle = 0xe4} = {}) {
  const r = dxbcRegister, R = dxbcRegisterType, op = dxbcOpcode, ins = dxbcInstruction;
  const vs = dxbcShader({stage: "vs",
    inputs: [{name: "POSITION", register: 0, mask: 0x0f, usedMask: 0x0f}],
    outputs: [{name: "SV_Position", systemValue: 1, register: 0, mask: 0x0f, usedMask: 0},
      {name: "TEXCOORD", register: 1, mask: vsMask, usedMask: vsMask}],
    code: [ins(op.dclGlobalFlags), ins(op.dclInput, r(R.input, 0)),
      ins(op.dclOutputSiv, r(R.output, 0), 1), ins(op.dclOutput, r(R.output, 1, vsMask)),
      ins(op.mov, r(R.output, 0), r(R.input, 0, 0xe4, {swizzle: true})),
      ins(op.mov, r(R.output, 1), r(R.input, 0, 0xe4, {swizzle: true})),
      ins(op.ret)]});
  const read = dxbcRegister(R.input, 1, psSwizzle, {swizzle: true});
  const ps = dxbcShader({stage: "ps",
    inputs: [{name: "TEXCOORD", register: 1, mask: psMask, usedMask: psUsedMask}],
    outputs: [{name: "SV_Target", register: 0, mask: 0x0f, usedMask: 0}],
    code: [ins(op.dclGlobalFlags), dxbcInputPs({register: 1, mask: psMask}),
      ins(op.dclOutput, r(R.output, 0)), ins(op.dclTemps, 1),
      ins(op.mov, r(R.temp, 0), read),
      ins(op.mov, r(R.output, 0), r(R.temp, 0, 0xe4, {swizzle: true})),
      ins(op.ret)]});
  return {vs, ps};
}

test("mask reconciliation truncates the interface and fills missing xyz with 0 and w with 1", () => {
  // xyz vs xyzw: the VS output is declared vec3 and the PS prologue supplies w=1.
  const wider = translateShaderPair(maskedPair({vsMask: 0x7, psMask: 0xf}));
  assert.match(wider.vertexShader, /^out vec3 v_texcoord0;$/m);
  assert.match(wider.vertexShader, /v_texcoord0 = \(uintBitsToFloat\(floatBitsToUint\(a_position0\)\)\)\.xyz;/);
  assert.match(wider.fragmentShader, /^in vec3 v_texcoord0;$/m);
  assert.match(wider.fragmentShader, /vec4 v_texcoord0_fixed = vec4\(v_texcoord0\.x, v_texcoord0\.y, v_texcoord0\.z, 1\.0\);/);
  assert.match(wider.fragmentShader, /r0 = floatBitsToUint\(v_texcoord0_fixed\);/);
  assert.deepEqual(wider.linkage.varyings[0].defaults, {w: 1});
  assert.equal(wider.linkage.varyings[0].reconciled, true);
  // w is read, so it carries the undefined-input classification.
  assert.equal(wider.linkage.varyings[0].readMissingMask, "w");
  // w only vs xyzw: the VS output is a scalar and the PS prologue supplies xyz=0.
  const wOnly = translateShaderPair(maskedPair({vsMask: 0x8, psMask: 0xf}));
  assert.match(wOnly.vertexShader, /^out float v_texcoord0;$/m);
  assert.match(wOnly.vertexShader, /v_texcoord0 = \(uintBitsToFloat\(floatBitsToUint\(a_position0\)\)\)\.w;/);
  assert.match(wOnly.fragmentShader, /^in float v_texcoord0;$/m);
  assert.match(wOnly.fragmentShader, /vec4 v_texcoord0_fixed = vec4\(0\.0, 0\.0, 0\.0, v_texcoord0\);/);
  assert.deepEqual(wOnly.linkage.varyings[0].defaults, {x: 0, y: 0, z: 0});
  // xy only vs xyzw: x and y come from the interface, z defaults to 0 and w to 1.
  const partial = translateShaderPair(maskedPair({vsMask: 0x3, psMask: 0xf}));
  assert.match(partial.fragmentShader, /vec4 v_texcoord0_fixed = vec4\(v_texcoord0\.x, v_texcoord0\.y, 0\.0, 1\.0\);/);
  // z and w are declared but never read: the fill is dead and the mismatch
  // carries no fidelity concern.
  const unread = translateShaderPair(maskedPair({vsMask: 0x3, psMask: 0xf, psUsedMask: 0x3, psSwizzle: 0x44}));
  assert.equal(unread.linkage.varyings[0].readMissingMask, "");
  assert.equal(unread.linkage.varyings[0].missingMask, "zw");
});

test("matching or narrower masks are never altered", () => {
  for (const options of [{vsMask: 0xf, psMask: 0xf}, {vsMask: 0xf, psMask: 0x3, psSwizzle: 0x44}]) {
    const result = translateShaderPair(maskedPair(options));
    assert.equal(result.linkage.varyings[0].reconciled, false);
    assert.doesNotMatch(result.vertexShader, /_fixed|out vec[123] v_texcoord0|out float v_texcoord0/);
    assert.doesNotMatch(result.fragmentShader, /_fixed|in vec[123] v_texcoord0|in float v_texcoord0/);
    assert.match(result.vertexShader, /^out vec4 v_texcoord0;$/m);
    assert.match(result.fragmentShader, /^in vec4 v_texcoord0;$/m);
  }
});

test("P2 interpolated vertex colours: varyings link by semantic", () => {
  const {vs, ps} = dxbcP2Pair();
  const result = translateShaderPair({vs, ps});
  // The VS writes COLOR at o1, the PS reads it at v1; the pair is identified by
  // the COLOR0 semantic (linkStageIo's register-mismatch case is unit-tested
  // separately in dxbc-glsl.test.mjs).
  assert.deepEqual(result.linkage.varyings.map(varying => [
    varying.name, varying.semantic, varying.vsRegister, varying.psRegister
  ]), [["v_color0", "COLOR", 1, 1]]);
  assert.match(result.vertexShader, /^out vec4 v_color0;$/m);
  assert.match(result.fragmentShader, /^in vec4 v_color0;$/m);
  assert.match(result.vertexShader, /v_color0 = uintBitsToFloat\(floatBitsToUint\(a_color0\)\);/);
  assert.match(result.fragmentShader, /r0 = floatBitsToUint\(v_color0\);/);
  assert.match(result.fragmentShader, /o_target0 = uintBitsToFloat\(r0\);/);
  assert.equal(result.varyings.length, 1);
});

test("P3 textured material: texture and sampler stay separate in the IR", () => {
  const {vs, ps} = dxbcP3Pair();
  const result = translateShaderPair({vs, ps});
  assert.deepEqual(result.combinedSamplers, [{stage: "ps", texture: 0, sampler: 0, uniform: "u_tex_t0_s0", type: "sampler2D"}]);
  assert.match(result.fragmentShader, /^uniform highp sampler2D u_tex_t0_s0;$/m);
  // The coordinate reads the first two swizzled components.
  assert.match(result.fragmentShader, /r0 = floatBitsToUint\(texture\(u_tex_t0_s0, vec2\(v_texcoord0\.x, v_texcoord0\.y\)\)\);/);
  assert.match(result.fragmentShader, /in vec4 v_texcoord0;/);
});

test("P5 alpha-tested material: discard is a real discard statement", () => {
  const {vs, ps} = dxbcP5Pair();
  const source = translateShaderPair({vs, ps}).fragmentShader;
  assert.match(source, /if \(r0\.x != 0u\) discard;/);
  // Never approximated as a zero-alpha write.
  assert.doesNotMatch(source, /o_target0 = vec4\([^)]*0\.0\)/);
});

test("discard_z and discard_nz lower to the matching predicate", () => {
  const {vs, ps} = dxbcP3Pair();
  const withDiscard = condition => dxbcShader({
    stage: "ps",
    inputs: [{name: "TEXCOORD", register: 1, mask: 0x0f, usedMask: 0x03}],
    outputs: [{name: "SV_Target", register: 0, mask: 0x0f, usedMask: 0}],
    code: [
      dxbcInstruction(dxbcOpcode.dclGlobalFlags),
      dxbcInputPs({register: 1, mask: 3}),
      dxbcInstruction(dxbcOpcode.dclResource | (3 << 11), [0x00107000, 0], 0x5555),
      dxbcDclSampler({register: 0}),
      dxbcInstruction(dxbcOpcode.dclOutput, dxbcRegister(dxbcRegisterType.output, 0)),
      dxbcInstruction(dxbcOpcode.dclTemps, 1),
      dxbcSample({dst: dxbcRegister(dxbcRegisterType.temp, 0, 0xf), coordinate: dxbcRegister(dxbcRegisterType.input, 1, 0x44, {swizzle: true})}),
      dxbcDiscard({source: dxbcRegister(dxbcRegisterType.temp, 0, 0xff, {swizzle: true}), condition}),
      dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0), dxbcRegister(dxbcRegisterType.temp, 0, 0xe4, {swizzle: true})),
      dxbcInstruction(dxbcOpcode.ret)
    ]
  });
  assert.match(translateShaderPair({vs, ps: withDiscard("nz")}).fragmentShader, /if \(r0\.w != 0u\) discard;/);
  assert.match(translateShaderPair({vs, ps: withDiscard("z")}).fragmentShader, /if \(r0\.w == 0u\) discard;/);
});

test("P4 multiple textures and samplers keep every pair distinct", () => {
  const {vs} = dxbcP3Pair();
  const ps = dxbcShader({
    stage: "ps",
    inputs: [{name: "TEXCOORD", register: 1, mask: 0x0f, usedMask: 0x03}],
    outputs: [{name: "SV_Target", register: 0, mask: 0x0f, usedMask: 0}],
    code: [
      dxbcInstruction(dxbcOpcode.dclGlobalFlags),
      dxbcInputPs({register: 1, mask: 3}),
      dxbcInstruction(dxbcOpcode.dclResource | (3 << 11), [0x00107000, 0], 0x5555),
      dxbcInstruction(dxbcOpcode.dclResource | (3 << 11), [0x00107000, 1], 0x4444),
      dxbcDclSampler({register: 0}),
      dxbcDclSampler({register: 1}),
      dxbcInstruction(dxbcOpcode.dclOutput, dxbcRegister(dxbcRegisterType.output, 0)),
      dxbcInstruction(dxbcOpcode.dclTemps, 2),
      dxbcSample({dst: dxbcRegister(dxbcRegisterType.temp, 0, 0xf), coordinate: dxbcRegister(dxbcRegisterType.input, 1, 0x44, {swizzle: true}), resource: 0, sampler: 0}),
      dxbcSample({dst: dxbcRegister(dxbcRegisterType.temp, 1, 0xf), coordinate: dxbcRegister(dxbcRegisterType.input, 1, 0x44, {swizzle: true}), resource: 1, sampler: 1}),
      dxbcInstruction(dxbcOpcode.add, dxbcRegister(dxbcRegisterType.temp, 0), dxbcRegister(dxbcRegisterType.temp, 0, 0xe4, {swizzle: true}), dxbcRegister(dxbcRegisterType.temp, 1, 0xe4, {swizzle: true})),
      dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0), dxbcRegister(dxbcRegisterType.temp, 0, 0xe4, {swizzle: true})),
      dxbcInstruction(dxbcOpcode.ret)
    ]
  });
  const result = translateShaderPair({vs, ps});
  assert.deepEqual(result.combinedSamplers, [
    {stage: "ps", texture: 0, sampler: 0, uniform: "u_tex_t0_s0", type: "sampler2D"},
    {stage: "ps", texture: 1, sampler: 1, uniform: "u_tex_t1_s1", type: "usampler2D"}
  ]);
  assert.match(result.fragmentShader, /uniform highp sampler2D u_tex_t0_s0;/);
  assert.match(result.fragmentShader, /uniform highp usampler2D u_tex_t1_s1;/);
});

test("P8 explicit LOD lowers to textureLod, and implicit sampling is PS-only", () => {
  const {vs} = dxbcP3Pair();
  const ps = dxbcShader({
    stage: "ps",
    inputs: [{name: "TEXCOORD", register: 1, mask: 0x0f, usedMask: 0x03}],
    outputs: [{name: "SV_Target", register: 0, mask: 0x0f, usedMask: 0}],
    code: [
      dxbcInstruction(dxbcOpcode.dclGlobalFlags),
      dxbcInputPs({register: 1, mask: 3}),
      dxbcInstruction(dxbcOpcode.dclResource | (3 << 11), [0x00107000, 0], 0x5555),
      dxbcDclSampler({register: 0}),
      dxbcInstruction(dxbcOpcode.dclOutput, dxbcRegister(dxbcRegisterType.output, 0)),
      dxbcInstruction(dxbcOpcode.dclTemps, 1),
      dxbcSampleLod({dst: dxbcRegister(dxbcRegisterType.temp, 0, 0xf), coordinate: dxbcRegister(dxbcRegisterType.input, 1, 0x44, {swizzle: true}), lod: dxbcScalarImmediate(0x40000000)}),
      dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0), dxbcRegister(dxbcRegisterType.temp, 0, 0xe4, {swizzle: true})),
      dxbcInstruction(dxbcOpcode.ret)
    ]
  });
  assert.match(translateShaderPair({vs, ps}).fragmentShader, /r0 = floatBitsToUint\(textureLod\(u_tex_t0_s0, vec2\(v_texcoord0\.x, v_texcoord0\.y\), 2\.0\)\);/);

  const samplingVertex = code => dxbcShader({stage: "vs", inputs: [inputElement(0)], outputs: [positionElement], code: [
    dxbcInstruction(dxbcOpcode.dclGlobalFlags),
    dxbcInstruction(dxbcOpcode.dclResource | (3 << 11), [0x00107000, 0], 0x5555),
    dxbcDclSampler({register: 0}),
    dxbcInstruction(dxbcOpcode.dclInput, dxbcRegister(dxbcRegisterType.input, 0)),
    dxbcInstruction(dxbcOpcode.dclOutputSiv, dxbcRegister(dxbcRegisterType.output, 0), 1),
    dxbcInstruction(dxbcOpcode.dclTemps, 1),
    ...code,
    dxbcInstruction(dxbcOpcode.ret)
  ]});
  assert.throws(() => translateShaderPair({vs: samplingVertex([
    dxbcSample({dst: dxbcRegister(dxbcRegisterType.temp, 0, 0xf), coordinate: dxbcRegister(dxbcRegisterType.input, 0, 0xe4, {swizzle: true})}),
    dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0), dxbcRegister(dxbcRegisterType.temp, 0, 0xe4, {swizzle: true}))
  ]), ps: dxbcP0Pair().ps}), /implicit-LOD sampling in sample at DWORD \d+ is only valid in a pixel shader/);
  assert.match(translateShaderPair({vs: samplingVertex([
    dxbcSampleLod({dst: dxbcRegister(dxbcRegisterType.temp, 0, 0xf), coordinate: dxbcRegister(dxbcRegisterType.input, 0, 0xe4, {swizzle: true})}),
    dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0), dxbcRegister(dxbcRegisterType.temp, 0, 0xe4, {swizzle: true}))
  ]), ps: dxbcP0Pair().ps}).vertexShader, /textureLod\(u_vs_tex_t0_s0/);
});

test("multiple render targets are rejected with the extra declaration's offset", () => {
  const {vs} = dxbcP3Pair();
  const ps = dxbcShader({
    stage: "ps",
    outputs: [{name: "SV_Target", register: 0, mask: 0x0f, usedMask: 0},
      {name: "SV_Target", index: 1, register: 1, mask: 0x0f, usedMask: 0}],
    code: [
      dxbcInstruction(dxbcOpcode.dclGlobalFlags),
      dxbcInstruction(dxbcOpcode.dclOutput, dxbcRegister(dxbcRegisterType.output, 0)),
      dxbcInstruction(dxbcOpcode.dclOutput, dxbcRegister(dxbcRegisterType.output, 1)),
      dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0), dxbcImmediate(0, 0, 0, 0)),
      dxbcInstruction(dxbcOpcode.ret)
    ]
  });
  assert.throws(() => translateShaderPair({vs, ps}),
    /the pixel subset declares exactly one output \(SV_Target\); found 2 \(extra declaration at DWORD 6\)/);
  // No output at all is the same descriptive error, not a TypeError.
  const empty = dxbcShader({stage: "ps", code: [
    dxbcInstruction(dxbcOpcode.dclGlobalFlags),
    dxbcInstruction(dxbcOpcode.ret)
  ]});
  assert.throws(() => translateShaderPair({vs, ps: empty}),
    /the pixel subset declares exactly one output \(SV_Target\); found 0\./);
});

test("constant interpolation becomes flat on both stages", () => {
  const {vs, ps} = dxbcP3Pair();
  const flatPs = dxbcShader({
    stage: "ps",
    inputs: [{name: "TEXCOORD", register: 0, mask: 0x0f, usedMask: 0x03}],
    outputs: [{name: "SV_Target", register: 0, mask: 0x0f, usedMask: 0}],
    code: [
      dxbcInstruction(dxbcOpcode.dclGlobalFlags),
      dxbcInputPs({register: 0, mask: 3, interpolation: 1}),
      dxbcInstruction(dxbcOpcode.dclResource | (3 << 11), [0x00107000, 0], 0x5555),
      dxbcDclSampler({register: 0}),
      dxbcInstruction(dxbcOpcode.dclOutput, dxbcRegister(dxbcRegisterType.output, 0)),
      dxbcInstruction(dxbcOpcode.dclTemps, 1),
      dxbcSample({dst: dxbcRegister(dxbcRegisterType.temp, 0, 0xf), coordinate: dxbcRegister(dxbcRegisterType.input, 0, 0x44, {swizzle: true})}),
      dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0), dxbcRegister(dxbcRegisterType.temp, 0, 0xe4, {swizzle: true})),
      dxbcInstruction(dxbcOpcode.ret)
    ]
  });
  const result = translateShaderPair({vs, ps: flatPs});
  assert.match(result.vertexShader, /^flat out vec4 v_texcoord0;$/m);
  assert.match(result.fragmentShader, /^flat in vec4 v_texcoord0;$/m);
});

test("unsupported interpolation modes and integer varyings throw with the DWORD offset", () => {
  const {vs} = dxbcP3Pair();
  const pixel = (code, inputs = [{name: "TEXCOORD", register: 0, mask: 0x0f, usedMask: 0x03}]) =>
    dxbcShader({stage: "ps", inputs, outputs: [{name: "SV_Target", register: 0, mask: 0x0f, usedMask: 0}], code: [
      dxbcInstruction(dxbcOpcode.dclGlobalFlags),
      ...code,
      dxbcInstruction(dxbcOpcode.dclOutput, dxbcRegister(dxbcRegisterType.output, 0)),
      dxbcInstruction(dxbcOpcode.dclTemps, 1),
      dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.temp, 0), dxbcRegister(dxbcRegisterType.input, 0, 0xe4, {swizzle: true})),
      dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0), dxbcRegister(dxbcRegisterType.temp, 0, 0xe4, {swizzle: true})),
      dxbcInstruction(dxbcOpcode.ret)
    ]});
  // noperspective (4) needs an extension the subset does not emit.
  assert.throws(() => translateShaderPair({vs, ps: pixel([dxbcInputPs({register: 0, interpolation: 4})])}),
    /unsupported interpolation mode linear noperspective on v0 at DWORD 3/);
  // Integer varyings must be flat.
  assert.throws(() => translateShaderPair({vs: dxbcP3Pair({componentType: 1}).vs, ps: pixel([dxbcInputPs({register: 0})],
    [{name: "TEXCOORD", register: 0, mask: 0x0f, usedMask: 0x03, componentType: 1}])}),
    /integer varying TEXCOORD0 at DWORD 3 must use constant \(flat\) interpolation/);
  // Reading SV_Position is still refused.
  assert.throws(() => translateShaderPair({vs, ps: pixel([dxbcInputPsSiv({register: 0})],
    [{name: "SV_Position", register: 0, mask: 0x0f, usedMask: 0x0f, systemValue: 1}])}),
    /reads SV_Position/);
});

test("sampling errors stay inside the typed subset", () => {
  const {vs} = dxbcP0Pair();
  const pixel = (code, inputs = []) => dxbcShader({stage: "ps", inputs, outputs: [{name: "SV_Target", register: 0, mask: 0x0f, usedMask: 0}], code: [
    dxbcInstruction(dxbcOpcode.dclGlobalFlags),
    ...code,
    dxbcInstruction(dxbcOpcode.dclOutput, dxbcRegister(dxbcRegisterType.output, 0)),
    dxbcInstruction(dxbcOpcode.dclTemps, 1),
    dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0), dxbcRegister(dxbcRegisterType.temp, 0, 0xe4, {swizzle: true})),
    dxbcInstruction(dxbcOpcode.ret)
  ]});
  // sample without a resource declaration.
  assert.throws(() => translateShaderPair({vs, ps: pixel([
    dxbcDclSampler({register: 0}),
    dxbcSample({coordinate: dxbcRegister(dxbcRegisterType.temp, 0, 0xe4, {swizzle: true})})
  ])}), /sample at DWORD 6 reads t0 without a dcl_resource texture2d declaration/);
  // sample without a sampler declaration.
  assert.throws(() => translateShaderPair({vs, ps: pixel([
    dxbcInstruction(dxbcOpcode.dclResource | (3 << 11), [0x00107000, 0], 0x5555),
    dxbcSample({coordinate: dxbcRegister(dxbcRegisterType.temp, 0, 0xe4, {swizzle: true})})
  ])}), /sample at DWORD 7 reads s0 without a dcl_sampler declaration/);
  // A comparison sampler cannot be used by plain sample.
  assert.throws(() => translateShaderPair({vs, ps: pixel([
    dxbcInstruction(dxbcOpcode.dclResource | (3 << 11), [0x00107000, 0], 0x5555),
    dxbcDclSampler({register: 0, comparison: true}),
    dxbcSample({coordinate: dxbcRegister(dxbcRegisterType.temp, 0, 0xe4, {swizzle: true})})
  ])}), /uses the comparison sampler s0/);
  // sample reading a temp that was never written.
  assert.throws(() => translateShaderPair({vs, ps: pixel([
    dxbcInstruction(dxbcOpcode.dclResource | (3 << 11), [0x00107000, 0], 0x5555),
    dxbcDclSampler({register: 0}),
    dxbcSample({coordinate: dxbcRegister(dxbcRegisterType.temp, 0, 0xe4, {swizzle: true})})
  ])}), /temp r0 is read before it is written/);
  // discard outside the pixel stage.
  const vertex = dxbcShader({stage: "vs", code: [
    dxbcInstruction(dxbcOpcode.discard, dxbcRegister(dxbcRegisterType.temp, 0, 0, {swizzle: true}))
  ]});
  assert.throws(() => translateShaderPair({vs: vertex, ps: dxbcP0Pair().ps}), /discard at DWORD 2 is only valid in a pixel shader/);
});

test("unorm texture declarations are still rejected", () => {
  const {vs} = dxbcP0Pair();
  const ps = dxbcShader({stage: "ps", inputs: [], outputs: [{name: "SV_Target", register: 0, mask: 0x0f, usedMask: 0}], code: [
    dxbcInstruction(dxbcOpcode.dclGlobalFlags),
    dxbcInstruction(dxbcOpcode.dclResource | (3 << 11), [0x00107000, 0], 0x1111),
    dxbcInstruction(dxbcOpcode.dclOutput, dxbcRegister(dxbcRegisterType.output, 0)),
    dxbcInstruction(dxbcOpcode.dclTemps, 1),
    dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0), dxbcRegister(dxbcRegisterType.temp, 0, 0xe4, {swizzle: true})),
    dxbcInstruction(dxbcOpcode.ret)
  ]});
  assert.throws(() => translateShaderPair({vs, ps}), /unsupported dcl_resource component types 0x00001111 at DWORD 3/);
});

test("multiple vertex outputs including integer varyings have independent writes and types", () => {
  const reg = dxbcRegister, R = dxbcRegisterType, op = dxbcOpcode, ins = dxbcInstruction;
  const vs = dxbcShader({stage: "vs",
    inputs: [{name: "POSITION", register: 0}, {name: "COLOR", register: 1}, {name: "TEXCOORD", register: 2, componentType: 1}],
    outputs: [{name: "SV_Position", systemValue: 1, register: 0}, {name: "COLOR", register: 1},
      {name: "TEXCOORD", register: 2, componentType: 1}],
    code: [ins(op.dclGlobalFlags), ...[0, 1, 2].map(i => ins(op.dclInput, reg(R.input, i))),
      ins(op.dclOutputSiv, reg(R.output, 0), 1), ins(op.dclOutput, reg(R.output, 1)), ins(op.dclOutput, reg(R.output, 2)),
      ...[0, 1, 2].map(i => ins(op.mov, reg(R.output, i), reg(R.input, i, 0xe4, {swizzle: true}))), ins(op.ret)]
  });
  const ps = dxbcShader({stage: "ps", inputs: [{name: "COLOR", register: 1}, {name: "TEXCOORD", register: 2, componentType: 1}],
    outputs: [{name: "SV_Target", register: 0}],
    code: [ins(op.dclGlobalFlags), dxbcInputPs({register: 1}), dxbcInputPs({register: 2, interpolation: 1}),
      ins(op.dclOutput, reg(R.output, 0)), ins(op.mov, reg(R.output, 0), reg(R.input, 1, 0xe4, {swizzle: true})), ins(op.ret)]
  });
  const result = translateShaderPair({vs, ps});
  assert.match(result.vertexShader, /flat out uvec4 v_texcoord0;/);
  assert.match(result.vertexShader, /v_texcoord0 = uvec4\(a_texcoord0\);/);
  assert.match(result.vertexShader, /v_color0 = uintBitsToFloat/);
});

test("pixel buffer load writes the target and exports its binding", () => {
  const reg = dxbcRegister, R = dxbcRegisterType, op = dxbcOpcode, ins = dxbcInstruction;
  const ps = dxbcShader({stage: "ps", outputs: [{name: "SV_Target", register: 0}],
    code: [ins(op.dclGlobalFlags), dxbcDclResource({register: 0}), ins(op.dclOutput, reg(R.output, 0)),
      dxbcBufferLd({dst: reg(R.output, 0), address: dxbcScalarImmediate(0)}), ins(op.ret)]});
  const result = translateShaderPair({vs: dxbcP0Pair().vs, ps});
  assert.match(result.fragmentShader, /uniform highp usampler2D u_ps_buf_t0;/);
  assert.match(result.fragmentShader, /o_target0 = uintBitsToFloat\(uvec4\(buf_word\(u_ps_buf_t0/);
  assert.equal(result.buffers[0].uniform, "u_ps_buf_t0");
  assert.equal(result.buffers[0].stage, "ps");
});


test("pixel constant buffers are exported with stage-specific uniform names", () => {
  const reg = dxbcRegister, R = dxbcRegisterType, op = dxbcOpcode, ins = dxbcInstruction;
  const ps = dxbcShader({stage: "ps",
    cbuffers: [{name: "$Globals", size: 64, variables: [{name: "mW2P", offset: 0, size: 64}]}],
    outputs: [{name: "SV_Target", register: 0}],
    code: [ins(op.dclGlobalFlags), ins(op.dclConstantBuffer, reg(R.constantBuffer, 0, 0xe4, {swizzle: true}), 4),
      ins(op.dclOutput, reg(R.output, 0)), ins(op.mov, reg(R.output, 0),
        reg(R.constantBuffer, 0, 0xe4, {swizzle: true, indexDwords: 2})), ins(op.ret)]});
  const result = translateShaderPair({vs: dxbcP0Pair().vs, ps});
  assert.equal(result.constantBuffers[0].stage, "ps");
  assert.equal(result.uniforms[0].glslName, "ps_mW2P");
  assert.match(result.fragmentShader, /uniform mat4 ps_mW2P;/);
});

test("sampler bindings are independent across shader stages", () => {
  const reg = dxbcRegister, R = dxbcRegisterType, op = dxbcOpcode, ins = dxbcInstruction;
  const vs = dxbcShader({stage: "vs", inputs: [{name: "POSITION", register: 0}],
    outputs: [{name: "SV_Position", systemValue: 1, register: 0}],
    code: [ins(op.dclGlobalFlags), ins(op.dclInput, reg(R.input, 0)), ins(op.dclOutputSiv, reg(R.output, 0), 1),
      ins(op.dclResource | (3 << 11), [0x00107000, 0], 0x4444), dxbcDclSampler({register: 0}),
      dxbcSampleLod({dst: reg(R.output, 0), coordinate: reg(R.input, 0, 0xe4, {swizzle: true})}), ins(op.ret)]});
  const ps = dxbcShader({stage: "ps", outputs: [{name: "SV_Target", register: 0}],
    code: [ins(op.dclGlobalFlags), ins(op.dclResource | (3 << 11), [0x00107000, 0], 0x5555),
      dxbcDclSampler({register: 0}), ins(op.dclOutput, reg(R.output, 0)),
      dxbcSample({dst: reg(R.output, 0), coordinate: dxbcImmediate(0, 0, 0, 0)}), ins(op.ret)]});
  const result = translateShaderPair({vs, ps});
  assert.deepEqual(result.combinedSamplers.map(s => [s.stage, s.uniform, s.type]),
    [["vs", "u_vs_tex_t0_s0", "usampler2D"], ["ps", "u_tex_t0_s0", "sampler2D"]]);
});

test("bitfield writes to pixel outputs use the target and reject partial masks", () => {
  const reg = dxbcRegister, R = dxbcRegisterType, op = dxbcOpcode, ins = dxbcInstruction;
  const pixel = mask => dxbcShader({stage: "ps", outputs: [{name: "SV_Target", register: 0}],
    code: [ins(op.dclGlobalFlags), ins(op.dclOutput, reg(R.output, 0)),
      ins(op.bfrev, reg(R.output, 0, mask), dxbcImmediate(1, 2, 3, 4)), ins(op.ret)]});
  const vs = dxbcP0Pair().vs;
  assert.match(translateShaderPair({vs, ps: pixel(15)}).fragmentShader, /o_target0 = uintBitsToFloat\(brev4\(/);
  assert.throws(() => translateShaderPair({vs, ps: pixel(1)}), /unsupported partial write mask/);
});

test("linked stages reserve varying names and share uniform names", () => {
  const r = dxbcRegister, R = dxbcRegisterType, op = dxbcOpcode, ins = dxbcInstruction;
  const vs = dxbcShader({stage: "vs",
    inputs: [{name: "POSITION", register: 0}, {name: "COLOR", register: 1}],
    outputs: [{name: "SV_Position", systemValue: 1, register: 0}, {name: "COLOR", register: 1}],
    cbuffers: [{name: "$Globals", size: 32, variables: [
      {name: "v_color0", size: 16, classCode: 1, rows: 1, columns: 4},
      {name: "ps_mW2P", offset: 16, size: 16, classCode: 1, rows: 1, columns: 4}
    ]}],
    code: [ins(op.dclGlobalFlags), ins(op.dclInput, r(R.input, 0)), ins(op.dclInput, r(R.input, 1)),
      ins(op.dclOutputSiv, r(R.output, 0), 1), ins(op.dclOutput, r(R.output, 1)),
      ins(op.dclConstantBuffer, r(R.constantBuffer, 0, 0xe4, {swizzle: true}), 2),
      ins(op.mov, r(R.output, 0), r(R.input, 0, 0xe4, {swizzle: true})),
      ins(op.mov, r(R.output, 1), r(R.input, 1, 0xe4, {swizzle: true})), ins(op.ret)]});
  const ps = dxbcShader({stage: "ps",
    cbuffers: [{name: "$Globals", size: 16, variables: [
      {name: "mW2P", size: 16, classCode: 1, rows: 1, columns: 4}
    ]}], outputs: [{name: "SV_Target", register: 0}],
    code: [ins(op.dclGlobalFlags), ins(op.dclConstantBuffer, r(R.constantBuffer, 0, 0xe4, {swizzle: true}), 1),
      ins(op.dclOutput, r(R.output, 0)), ins(op.mov, r(R.output, 0),
        r(R.constantBuffer, 0, 0xe4, {swizzle: true, indexDwords: 2})), ins(op.ret)]});
  const result = translateShaderPair({vs, ps});
  const names = result.uniforms.map(u => u.glslName);
  assert.equal(new Set(names).size, names.length);
  assert.ok(!names.includes("v_color0"));
  assert.match(result.vertexShader, /out vec4 v_color0;/);
  assert.match(result.fragmentShader, new RegExp("uniform vec4 " + names[2] + ";"));
});

test("vertex uniforms cannot shadow the textureLod builtin", () => {
  const r = dxbcRegister, R = dxbcRegisterType, op = dxbcOpcode, ins = dxbcInstruction;
  const vs = dxbcShader({stage: "vs", inputs: [{name: "POSITION", register: 0}],
    outputs: [{name: "SV_Position", systemValue: 1, register: 0}],
    cbuffers: [{name: "$Globals", size: 16, variables: [
      {name: "textureLod", size: 16, classCode: 1, rows: 1, columns: 4}
    ]}],
    code: [ins(op.dclGlobalFlags), ins(op.dclInput, r(R.input, 0)),
      ins(op.dclOutputSiv, r(R.output, 0), 1),
      ins(op.dclConstantBuffer, r(R.constantBuffer, 0, 0xe4, {swizzle: true}), 1),
      ins(op.dclResource | (3 << 11), [0x00107000, 0], 0x5555), dxbcDclSampler({register: 0}),
      dxbcSampleLod({dst: r(R.output, 0), coordinate: r(R.input, 0, 0xe4, {swizzle: true})}), ins(op.ret)]});
  const result = translateShaderPair({vs, ps: dxbcP0Pair().ps});
  assert.notEqual(result.uniforms[0].glslName, "textureLod");
  assert.ok(result.vertexShader.includes("textureLod(u_vs_tex_t0_s0"));
});

test("vertex uniforms cannot shadow min in bitfield helpers", () => {
  const r = dxbcRegister, R = dxbcRegisterType, op = dxbcOpcode, ins = dxbcInstruction;
  const vs = dxbcShader({stage: "vs", inputs: [{name: "POSITION", register: 0}],
    outputs: [{name: "SV_Position", systemValue: 1, register: 0}],
    cbuffers: [{name: "$Globals", size: 16, variables: [
      {name: "min", size: 16, classCode: 1, rows: 1, columns: 4}
    ]}],
    code: [ins(op.dclGlobalFlags), ins(op.dclInput, r(R.input, 0)),
      ins(op.dclOutputSiv, r(R.output, 0), 1),
      ins(op.dclConstantBuffer, r(R.constantBuffer, 0, 0xe4, {swizzle: true}), 1),
      ins(op.bfrev, r(R.output, 0), dxbcImmediate(1, 2, 3, 4)), ins(op.ret)]});
  const result = translateShaderPair({vs, ps: dxbcP0Pair().ps});
  assert.notEqual(result.uniforms[0].glslName, "min");
  assert.doesNotMatch(result.vertexShader, /uniform vec4 min;/);
  assert.match(result.vertexShader, /min\(bits & 31, 32 - off\)/);
});

test("partial bitfield temporaries cannot shadow reflected uniforms", () => {
  const r = dxbcRegister, R = dxbcRegisterType, op = dxbcOpcode, ins = dxbcInstruction;
  const vs = dxbcShader({stage: "vs", inputs: [{name: "POSITION", register: 0}],
    outputs: [{name: "SV_Position", systemValue: 1, register: 0}],
    cbuffers: [{name: "$Globals", size: 16, variables: [{name: "value_0", size: 16, classCode: 1, rows: 1, columns: 4}]}],
    code: [ins(op.dclGlobalFlags), ins(op.dclInput, r(R.input, 0)), ins(op.dclOutputSiv, r(R.output, 0), 1),
      ins(op.dclConstantBuffer, r(R.constantBuffer, 0, 0xe4, {swizzle: true}), 1), ins(op.dclTemps, 1),
      ins(op.bfrev, r(R.temp, 0, 3), r(R.constantBuffer, 0, 0xe4, {swizzle: true, indexDwords: 2})),
      ins(op.mov, r(R.output, 0), r(R.input, 0, 0xe4, {swizzle: true})), ins(op.ret)]});
  const result = translateShaderPair({vs, ps: dxbcP0Pair().ps});
  assert.notEqual(result.uniforms[0].glslName, "value_0");
  assert.match(result.vertexShader, /uint value_1 = brev\(floatBitsToUint\(u_value_0\.y\)\)/);
});
