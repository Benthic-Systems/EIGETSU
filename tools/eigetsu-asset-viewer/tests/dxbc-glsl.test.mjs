// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {translateShaderPair, linkStageIo} from "../src/dxbc-glsl.js";
import {parseG1S} from "../src/g1s.js";
import {varyingsUseFlat} from "../src/provoking.js";
import {parseDxbcBlob} from "../src/dxbc.js";
import {
  dxbcP0Pair, dxbcP1Pair, dxbcP2FlatPair, dxbcShader, dxbcInstruction, dxbcRegister, dxbcImmediate,
  dxbcOpcode, dxbcRegisterType
} from "./dxbc-fixtures.mjs";

const P0_VS_ID = "435b002af3353fd5e5bc3812f5243889968571ac";
const P0_PS_ID = "2f2afb805b8702b5b2618a7de1675c4f61c82a8b";
// Read in place only; the test skips when the extraction is not mounted.
const P0_G1S = process.env.EIGETSU_P0_G1S ??
  "E:\\FateSR-Private-Extraction-f2daff3\\payloads\\b6e28c40\\0x38f972af\\00008d0d0f70_590740eb.g1s";
// P1 pair (S2 probe, Verified): VS f5e2ead8... and its partner PS 731539b9...
// in 00008623af70_1466cda8.g1s (VS table 16, PS table 13).
const P1_VS_ID = "f5e2ead8cba253b41cc94bebcf35ae3da0036580";
const P1_PS_ID = "731539b9a8e8fda1757debbf56d6903d604cd5ae";
const P1_G1S = process.env.EIGETSU_P1_G1S ??
  "E:\\FateSR-Private-Extraction-f2daff3\\payloads\\b6e28c40\\0x38f972af\\00008623af70_1466cda8.g1s";
// The real mask-mismatch pair from oracle5 (VS baaa42b0 / PS 23e5f916) lives
// in these two shader sets. Read in place only; skipped when not mounted.
const MASK_VS_ID = "baaa42b0767924fc42563ac274c6f8376b4c2954";
const MASK_PS_ID = "23e5f916a798212d7c08f12eccf1b5f2a7caeabf";
const MASK_VS_G1S = process.env.EIGETSU_MASK_VS_G1S ??
  "E:\\FateSR-Private-Extraction-f2daff3\\payloads\\b6e28c40\\0x38f972af\\000064890a80_ddbbc8eb.g1s";
const MASK_PS_G1S = process.env.EIGETSU_MASK_PS_G1S ??
  "E:\\FateSR-Private-Extraction-f2daff3\\payloads\\b6e28c40\\0x38f972af\\00008bfd33c0_9c9e9c69.g1s";

const positionElement = (extra = {}) =>
  ({name: "SV_Position", index: 0, systemValue: 1, componentType: 3, register: 0, mask: "xyzw", usedMask: "", ...extra});

test("integer vertex inputs retain signedness and raw register metadata", () => {
  const {ps} = dxbcP0Pair();
  const inputs = [
    {name: "UINT", register: 0, componentType: 1, mask: 15, usedMask: 15},
    {name: "SINT", register: 1, componentType: 2, mask: 15, usedMask: 15}
  ];
  const source = register => dxbcRegister(dxbcRegisterType.input, register, 0xe4, {swizzle: true});
  const vs = dxbcShader({stage:"vs", inputs, outputs:[positionElement({mask:15,usedMask:0})], code:[
    dxbcInstruction(dxbcOpcode.dclGlobalFlags),
    ...inputs.map(input => dxbcInstruction(dxbcOpcode.dclInput, dxbcRegister(dxbcRegisterType.input, input.register))),
    dxbcInstruction(dxbcOpcode.dclOutputSiv, dxbcRegister(dxbcRegisterType.output, 0), 1),
    dxbcInstruction(dxbcOpcode.dclTemps, 1),
    dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.temp, 0), source(0)),
    dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0), source(1)),
    dxbcInstruction(dxbcOpcode.ret)
  ]});
  const result = translateShaderPair({vs, ps});
  assert.match(result.vertexShader, /in uvec4 a_uint0;/);
  assert.match(result.vertexShader, /in ivec4 a_sint0;/);
  assert.match(result.vertexShader, /r0 = uvec4\(a_uint0\);/);
  assert.match(result.vertexShader, /uintBitsToFloat\(uvec4\(a_sint0\)\)/);
  assert.deepEqual(result.attributes.map(a => a.componentType), [1, 2]);
});

test("P0 pair translates to GLSL ES 3.00 with one D3D->GL depth conversion", () => {
  const {vs, ps} = dxbcP0Pair();
  const result = translateShaderPair({vs, ps});
  assert.equal(result.vertexShader, [
    "#version 300 es",
    "precision highp float;",
    "precision highp int;",
    "",
    "layout(location = 0) in vec4 a_position0;",
    "",
    "void main() {",
    "  vec4 position = uintBitsToFloat(floatBitsToUint(a_position0));",
    "  gl_Position = vec4(position.x, position.y, 2.0 * position.z - position.w, position.w);",
    "}",
    ""
  ].join("\n"));
  assert.equal(result.fragmentShader, [
    "#version 300 es",
    "precision highp float;",
    "precision highp int;",
    "",
    "layout(location = 0) out vec4 o_target0;",
    "",
    "void main() {",
    "  o_target0 = vec4(0.0, 0.0, 0.0, 0.0);",
    "}",
    ""
  ].join("\n"));
  // The conversion appears exactly once and Y is untouched.
  assert.equal((result.vertexShader.match(/2\.0 \* /g) ?? []).length, 1);
  assert.equal((result.vertexShader.match(/position\.y/g) ?? []).length, 1);
  assert.doesNotMatch(result.vertexShader, /-\s*position\.y|position\.y\s*\*-/);
  assert.deepEqual(result.linkage.varyings, []);
  assert.deepEqual(result.linkage.systemValues.map(entry => entry.semantic), ["SV_Position"]);
  assert.deepEqual(result.attributes, [{name: "a_position0", location: 0, semantic: "POSITION", index: 0, register: 0, mask: "xyzw", componentType: 3}]);
  assert.deepEqual(result.targets, [{name: "o_target0", location: 0, register: 0}]);
});

test("source swizzles are applied before the position conversion", () => {
  const {vs, ps} = dxbcP0Pair({vsSwizzle: 0x1b}); // .wzyx
  const result = translateShaderPair({vs, ps});
  assert.match(result.vertexShader, /vec4 position = uintBitsToFloat\(floatBitsToUint\(a_position0\.wzyx\)\);/);
  assert.match(result.vertexShader, /gl_Position = vec4\(position\.x, position\.y, 2\.0 \* position\.z - position\.w, position\.w\);/);
});

test("immediate colours keep their exact 32-bit patterns", () => {
  const {vs, ps} = dxbcP0Pair({psColor: [0x3f800000, 0x3f000000, 0xbf800000, 0]});
  assert.match(translateShaderPair({vs, ps}).fragmentShader, /o_target0 = vec4\(1\.0, 0\.5, -1\.0, 0\.0\);/);
  const negativeZero = dxbcP0Pair({psColor: [0x80000000, 0x7fc00000, 0x00000001, 0xffffffff]});
  const source = translateShaderPair(negativeZero).fragmentShader;
  assert.match(source, /vec4\(-0\.0, uintBitsToFloat\(0x7fc00000u\), uintBitsToFloat\(0x00000001u\), uintBitsToFloat\(0xffffffffu\)\)/);
});

test("unsupported opcodes throw instead of being approximated", () => {
  const {ps} = dxbcP0Pair();
  const vs = dxbcShader({stage: "vs", code: [dxbcInstruction(2)]});
  assert.throws(() => translateShaderPair({vs, ps}), /unsupported DXBC opcode 2 at DWORD 2/);
});

test("constant-buffer operands throw", () => {
  const {ps} = dxbcP0Pair();
  const vs = dxbcShader({stage: "vs", code: [
    dxbcInstruction(dxbcOpcode.dclGlobalFlags),
    dxbcInstruction(dxbcOpcode.dclInput, dxbcRegister(dxbcRegisterType.input, 0)),
    dxbcInstruction(dxbcOpcode.dclOutputSiv, dxbcRegister(dxbcRegisterType.output, 0), 1),
    dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0),
      dxbcRegister(dxbcRegisterType.constantBuffer, 0, 0xe4, {swizzle: true, indexDwords: 2})),
    dxbcInstruction(dxbcOpcode.ret)
  ]});
  assert.throws(() => translateShaderPair({vs, ps}), /constant-buffer source operand/);
});

test("invalid temp programs and partial output declarations throw", () => {
  const {ps} = dxbcP0Pair();
  const temp = dxbcShader({stage: "vs", code: [
    dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.temp, 0),
      dxbcRegister(dxbcRegisterType.input, 0, 0xe4, {swizzle: true})),
    dxbcInstruction(dxbcOpcode.ret)
  ]});
  assert.throws(() => translateShaderPair({vs: temp, ps}), /vertex subset declares exactly one output/);
  const partial = dxbcShader({stage: "vs", code: [
    dxbcInstruction(dxbcOpcode.dclOutputSiv, dxbcRegister(dxbcRegisterType.output, 0, 0x3), 1),
    dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0),
      dxbcRegister(dxbcRegisterType.input, 0, 0xe4, {swizzle: true})),
    dxbcInstruction(dxbcOpcode.ret)
  ]});
  assert.throws(() => translateShaderPair({vs: partial, ps}), /full xyzw mask/);
});

test("pixel shaders read only declared inputs", () => {
  const {vs} = dxbcP0Pair();
  const ps = dxbcShader({stage: "ps", code: [
    dxbcInstruction(dxbcOpcode.dclGlobalFlags),
    dxbcInstruction(dxbcOpcode.dclOutput, dxbcRegister(dxbcRegisterType.output, 0)),
    dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0),
      dxbcRegister(dxbcRegisterType.input, 0, 0xe4, {swizzle: true})),
    dxbcInstruction(dxbcOpcode.ret)
  ], inputs: [positionElement()], outputs: [{name: "SV_Target", register: 0}]});
  assert.throws(() => translateShaderPair({vs, ps}), /source v0 is read without a dcl_input declaration/);
});

test("a non-DXBC buffer and a stage mismatch throw", () => {
  const {vs, ps} = dxbcP0Pair();
  assert.throws(() => translateShaderPair({vs: Buffer.alloc(64), ps}), /DXBC/);
  assert.throws(() => translateShaderPair({vs: ps, ps}), /expected a vertex shader but the DXBC program is ps/);
});

test("stage linkage matches by semantic name+index, not register", () => {
  const vsOut = {name: "TEXCOORD", index: 0, componentType: 3, register: 3, mask: "xyzw", usedMask: ""};
  const psIn = {name: "texcoord", index: 0, componentType: 3, register: 1, mask: "xyzw", usedMask: "xy"};
  const linked = linkStageIo([vsOut, positionElement()], [positionElement(), psIn]);
  assert.deepEqual(linked.varyings, [{
    name: "v_texcoord0", semantic: "TEXCOORD", index: 0,
    vsRegister: 3, psRegister: 1, vsMask: "xyzw", psMask: "xyzw", usedMask: "xy",
    reconciled: false, missingMask: "", defaults: {}, readMissingMask: ""
  }]);
  assert.equal(linked.systemValues[0].vertex, "gl_Position");
  assert.deepEqual(linked.unmatchedVsOutputs, []);
  // Extra vertex outputs are allowed and reported.
  assert.deepEqual(linkStageIo([vsOut, positionElement()], [positionElement()]).unmatchedVsOutputs, [vsOut]);
});

test("stage linkage rejects unmatchable or incompatible signatures", () => {
  const texcoord = (extra = {}) => ({name: "TEXCOORD", index: 0, componentType: 3, register: 0, mask: "xyzw", usedMask: "", ...extra});
  // A user input the vertex stage never writes is fully defaulted, not an error.
  const defaulted = linkStageIo([positionElement()], [texcoord()]);
  assert.deepEqual(defaulted.defaultedInputs.map(entry => [entry.name, entry.defaults]),
    [["v_texcoord0", {x: 0, y: 0, z: 0, w: 1}]]);
  assert.deepEqual(defaulted.varyings, []);
  assert.throws(() => linkStageIo([texcoord({componentType: 3})], [texcoord({componentType: 1})]), /component type differs/);
  assert.throws(() => linkStageIo([texcoord({mask: ""})], [texcoord()]), /declares an empty component mask/);
  assert.throws(() => linkStageIo([positionElement()], [positionElement({usedMask: "xyzw"})]),
    /pixel shader reads SV_Position/);
  assert.throws(() => linkStageIo([positionElement()], [positionElement({name: "SV_ClipDistance"})]),
    /unsupported pixel shader system value/);
  assert.throws(() => linkStageIo([texcoord(), texcoord()], [texcoord()]), /duplicate vertex shader output/);
});

test("stage linkage reconciles wider pixel masks, both ways, and leaves covered masks untouched", () => {
  const texcoord = (extra = {}) => ({name: "TEXCOORD", index: 0, componentType: 3, register: 0, mask: "xyzw", usedMask: "", ...extra});
  // xyz vs xyzw: w is not written; the interface keeps xyz and w defaults to 1.
  const wider = linkStageIo([texcoord({mask: "xyz"})], [texcoord({usedMask: "xyzw"})]).varyings[0];
  assert.equal(wider.reconciled, true);
  assert.equal(wider.missingMask, "w");
  assert.deepEqual(wider.defaults, {w: 1});
  assert.equal(wider.readMissingMask, "w");
  // A declared but unread component is dead: classified separately.
  const unread = linkStageIo([texcoord({mask: "xyz"})], [texcoord({usedMask: "xy"})]).varyings[0];
  assert.equal(unread.missingMask, "w");
  assert.equal(unread.readMissingMask, "");
  // xyzw vs xyz: the pixel input is narrower than the vertex output - covered,
  // so nothing is reconciled and no component is altered.
  const narrower = linkStageIo([texcoord()], [texcoord({mask: "xyz", usedMask: "xyz"})]).varyings[0];
  assert.equal(narrower.reconciled, false);
  assert.equal(narrower.missingMask, "");
  assert.deepEqual(narrower.defaults, {});
  // Equal masks are never touched.
  const equal = linkStageIo([texcoord()], [texcoord({usedMask: "xyzw"})]).varyings[0];
  assert.equal(equal.reconciled, false);
  assert.equal(equal.missingMask, "");
  // w-only vs xyzw: x, y and z are not written and default to 0.
  const wOnly = linkStageIo([texcoord({mask: "w"})], [texcoord({usedMask: "xyzw"})]).varyings[0];
  assert.equal(wOnly.reconciled, true);
  assert.equal(wOnly.missingMask, "xyz");
  assert.deepEqual(wOnly.defaults, {x: 0, y: 0, z: 0});
  // A gap in the vertex mask keeps each component's own default.
  const gap = linkStageIo([texcoord({mask: "xz"})], [texcoord({usedMask: "xyzw"})]).varyings[0];
  assert.equal(gap.missingMask, "yw");
  assert.deepEqual(gap.defaults, {y: 0, w: 1});
});

test("the real oracle5 mask-mismatch pair reconciles across its interface (skipped when absent)", async t => {
  let vsBytes, psBytes;
  try {
    vsBytes = await readFile(MASK_VS_G1S);
    psBytes = await readFile(MASK_PS_G1S);
  } catch (error) {
    if (["ENOENT", "ENOTDIR", "EACCES", "EPERM"].includes(error.code)) {
      t.skip("mask extraction not mounted: " + MASK_VS_G1S);
      return;
    }
    throw error;
  }
  const find = (bytes, id) => {
    const set = parseG1S(bytes);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const blob = set.blobs.find(entry => createHash("sha1")
      .update(bytes.subarray(entry.offset, entry.offset + entry.size)).digest("hex") === id);
    assert.ok(blob, "shader " + id + " not found");
    return parseDxbcBlob(view, blob.offset, blob.offset + blob.size, 0);
  };
  const vs = find(vsBytes, MASK_VS_ID);
  const ps = find(psBytes, MASK_PS_ID);
  // SV_Position is a system value and is dropped here: this real vertex shader
  // declares none at all, which is a separate viewer gap from the mask bug.
  const user = elements => elements.filter(element => !element.name.toUpperCase().startsWith("SV_"));
  const linkage = linkStageIo(user(vs.outputs.elements), user(ps.inputs.elements));
  const byName = new Map(linkage.varyings.map(varying => [varying.name, varying]));
  // TEXCOORD3/TEXCOORD4 are written as xyz but read as xyzw (w defaults to 1);
  // TEXCOORD5 is written only as w but read as xyzw (xyz default to 0).
  for (const [name, missing] of [["v_texcoord3", "w"], ["v_texcoord4", "w"], ["v_texcoord5", "xyz"]]) {
    assert.equal(byName.get(name).reconciled, true, name);
    assert.equal(byName.get(name).missingMask, missing, name);
  }
  // Fully covered inputs stay untouched, and TEXCOORD6-8 are never written.
  for (const name of ["v_texcoord0", "v_texcoord1", "v_texcoord2"]) assert.equal(byName.get(name).reconciled, false, name);
  // Every mismatched component is read by the pixel stage, so each one carries
  // the undefined-input classification, not the dead-component one.
  assert.equal(byName.get("v_texcoord3").readMissingMask, "w");
  assert.equal(byName.get("v_texcoord5").readMissingMask, "xyz");
  assert.deepEqual(linkage.defaultedInputs.map(entry => entry.name), ["v_texcoord6", "v_texcoord7", "v_texcoord8"]);
});

test("the real P0 pair from the extraction translates (skipped when absent)", async t => {
  let bytes;
  try {
    bytes = await readFile(P0_G1S);
  } catch (error) {
    if (["ENOENT", "ENOTDIR", "EACCES", "EPERM"].includes(error.code)) {
      t.skip("P0 extraction not mounted: " + P0_G1S);
      return;
    }
    throw error;
  }
  const set = parseG1S(bytes);
  const slice = blob => bytes.subarray(blob.offset, blob.offset + blob.size);
  const vs = slice(set.blobs[set.graph.shaderTables.vs.programIndices[2]]);
  const ps = slice(set.blobs[set.graph.shaderTables.ps.programIndices[0]]);
  assert.equal(createHash("sha1").update(vs).digest("hex"), P0_VS_ID);
  assert.equal(createHash("sha1").update(ps).digest("hex"), P0_PS_ID);
  const result = translateShaderPair({vs, ps});
  assert.match(result.vertexShader, /vec4 position = uintBitsToFloat\(floatBitsToUint\(a_position0\)\);/);
  assert.match(result.vertexShader, /gl_Position = vec4\(position\.x, position\.y, 2\.0 \* position\.z - position\.w, position\.w\);/);
  assert.match(result.fragmentShader, /o_target0 = vec4\(0\.0, 0\.0, 0\.0, 0\.0\);/);
  assert.deepEqual(result.linkage.varyings, []);
  assert.equal(result.linkage.systemValues[0].semantic, "SV_Position");
  assert.equal(result.attributes[0].semantic, "POSITION");
});

test("unsupported instruction modifiers are rejected", () => {
  for (const flag of [0x2000, 0x80000000]) {
    const pair = dxbcP0Pair();
    const shex = pair.vs.indexOf("SHEX") + 8;
    const count = pair.vs.readUInt32LE(shex + 4);
    for (let at = 2; at < count;) {
      const offset = shex + at * 4;
      const token = pair.vs.readUInt32LE(offset);
      if ((token & 0x7ff) === dxbcOpcode.mov) {
        pair.vs.writeUInt32LE((token | flag) >>> 0, offset);
        break;
      }
      at += (token >>> 24) & 0x7f;
    }
    assert.throws(() => translateShaderPair(pair), /instruction.*flags|extended instruction/i);
  }
});

test("pixel output signatures must describe a float target", () => {
  const {vs} = dxbcP0Pair();
  for (const output of [
    {name:"OTHER", register:0},
    {name:"SV_Target", register:0, componentType:1},
    {name:"SV_Target", register:0, mask:3}
  ]) {
    const ps = dxbcShader({stage:"ps", code:[
      dxbcInstruction(dxbcOpcode.dclOutput, dxbcRegister(dxbcRegisterType.output,0)),
      dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output,0), dxbcImmediate(0,0,0,0)),
      dxbcInstruction(dxbcOpcode.ret)
    ], inputs:[positionElement()], outputs:[output]});
    assert.throws(() => translateShaderPair({vs,ps}), /pixel output signature/);
  }
});


test("vertex input signatures produce valid unique GLSL attributes", () => {
  const {ps} = dxbcP0Pair();
  const code = [
    dxbcInstruction(dxbcOpcode.dclInput, dxbcRegister(dxbcRegisterType.input,0)),
    dxbcInstruction(dxbcOpcode.dclOutputSiv, dxbcRegister(dxbcRegisterType.output,0), 1),
    dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output,0),
      dxbcRegister(dxbcRegisterType.input,0,0xe4,{swizzle:true})),
    dxbcInstruction(dxbcOpcode.ret)
  ];
  for (const inputs of [
    [{name:"BAD-NAME",register:0}],
    [{name:"POSITION",register:0},{name:"position",register:1}],
    [{name:"POSITION",register:0,componentType:0}]
  ]) {
    const vs = dxbcShader({stage:"vs",code,inputs,
      outputs:[{name:"SV_Position",systemValue:1,register:0}]});
    assert.throws(()=>translateShaderPair({vs,ps}),/vertex input signature/);
  }
});
// --- P1: constant buffers, mul/mad/add and the mW2P matrix -----------------

test("P1 pair translates to register-weighted GLSL with an mW2P mat4 uniform", () => {
  const {vs, ps} = dxbcP1Pair();
  const result = translateShaderPair({vs, ps});
  assert.equal(result.vertexShader, [
    "#version 300 es",
    "precision highp float;",
    "precision highp int;",
    "",
    "layout(location = 0) in vec4 a_position0;",
    "",
    "uniform mat4 mW2P;",
    "",
    "void main() {",
    "  uvec4 r0;",
    "  r0 = floatBitsToUint(a_position0.yyyy * mW2P[1]);",
    "  r0 = floatBitsToUint(a_position0.xxxx * mW2P[0] + uintBitsToFloat(r0));",
    "  r0 = floatBitsToUint(a_position0.zzzz * mW2P[2] + uintBitsToFloat(r0));",
    "  vec4 position = uintBitsToFloat(floatBitsToUint(a_position0.wwww * mW2P[3] + uintBitsToFloat(r0)));",
    "  gl_Position = vec4(position.x, position.y, 2.0 * position.z - position.w, position.w);",
    "}",
    ""
  ].join("\n"));
  assert.equal(result.fragmentShader, [
    "#version 300 es",
    "precision highp float;",
    "precision highp int;",
    "",
    "layout(location = 0) out vec4 o_target0;",
    "",
    "void main() {",
    "  o_target0 = vec4(0.0, 0.0, 0.0, 1.0);",
    "}",
    ""
  ].join("\n"));
  assert.equal(result.uniforms.length, 1);
  const [uniform] = result.uniforms;
  assert.equal(uniform.name, "mW2P");
  assert.equal(uniform.glslName, "mW2P");
  assert.equal(uniform.glslType, "mat4");
  assert.equal(uniform.class, "MATRIX_ROWS");
  assert.equal(uniform.classCode, 2);
  assert.equal(uniform.baseTypeName, "float");
  assert.equal(uniform.rows, 4);
  assert.equal(uniform.columns, 4);
  assert.equal(uniform.offset, 0);
  assert.equal(uniform.size, 64);
  assert.equal(uniform.cbuffer, "$Globals");
  assert.deepEqual(result.constantBuffers.map(buffer => [buffer.name, buffer.bindPoint, buffer.size, buffer.registers]),
    [["$Globals", 0, 64, 4]]);
});

test("RDEF matrix reflection keeps MATRIX_ROWS and MATRIX_COLUMNS explicit", () => {
  assert.equal(translateShaderPair(dxbcP1Pair()).uniforms[0].class, "MATRIX_ROWS");
  const columns = translateShaderPair(dxbcP1Pair({matrix: {classCode: 3}})).uniforms[0];
  assert.equal(columns.class, "MATRIX_COLUMNS");
  assert.equal(columns.classCode, 3);
  // Both classes declare the same GLSL type: the mat4 columns are the cbuffer
  // registers either way; only their relation to the source matrix differs
  // (rows: M_gl = M^T, columns: M_gl = M).
  assert.equal(columns.glslType, "mat4");
});

test("reflected uniform names cannot shadow generated GLSL names", () => {
  for (const [name, expected] of [
    ["r0", "u_r0"], ["position", "u_position"], ["a_position0", "u_a_position0"],
    ["uintBitsToFloat", "u_uintBitsToFloat"], ["input", "u_input"],
    ["gl_matrix", "u_gl_matrix"], ["a__b", "a_b"]
  ]) {
    const result = translateShaderPair(dxbcP1Pair({matrix: {name}}));
    assert.equal(result.uniforms[0].glslName, expected);
    assert.ok(result.vertexShader.includes("uniform mat4 " + expected + ";"));
    assert.ok(result.vertexShader.includes(expected + "[1]"));
  }
});

test("the measured mW2P convention is the weighted register form, not the dot form", () => {
  // The S2 assignment fixture, verified natively: clip (5,7,14,35), z_ndc 0.4.
  const registers = [[2, 1, 0, 3], [0, 3, 1, 5], [1, 0, 4, 7], [0, 0, 0, 1]];
  const p = [1, 2, 3, 1];
  const matVec = (m, v) => [0, 1, 2, 3].map(i => [0, 1, 2, 3].reduce((sum, j) => sum + m[i][j] * v[j], 0));
  const vecMat = (v, m) => [0, 1, 2, 3].map(j => [0, 1, 2, 3].reduce((sum, i) => sum + v[i] * m[i][j], 0));
  const weighted = vecMat(p, registers); // x*c0 + y*c1 + z*c2 + w*c3 = p * M in HLSL
  assert.deepEqual(weighted, [5, 7, 14, 35]);
  assert.equal(weighted[2] / weighted[3], 0.4);
  const dotForm = matVec(registers, p); // M * p
  assert.deepEqual(dotForm, [7, 14, 20, 1]);
  // A GLSL mat4 with COLUMNS = the four cbuffer registers stores M^T, so its
  // column-vector product is the measured weighted form and its row-vector
  // product is the refuted dot form.
  const columns = [0, 1, 2, 3].map(i => [0, 1, 2, 3].map(j => registers[j][i]));
  assert.deepEqual(matVec(columns, p), weighted);
  assert.deepEqual(vecMat(p, columns), dotForm);
});

test("add and immediate constants translate", () => {
  const {ps} = dxbcP1Pair();
  const cbuffer = {name: "$Globals", size: 16, variables: [{name: "mColor", classCode: 1, rows: 1, columns: 4, size: 16}]};
  const constant = register => dxbcRegister(dxbcRegisterType.constantBuffer, register, 0xe4, {swizzle: true, indexDwords: 2});
  const vs = dxbcShader({stage: "vs", cbuffers: [cbuffer],
    inputs: [{name: "POSITION", register: 0, mask: 0x0f, usedMask: 0x0f}],
    outputs: [{name: "SV_Position", systemValue: 1, register: 0, mask: 0x0f, usedMask: 0}],
    code: [
      dxbcInstruction(dxbcOpcode.dclGlobalFlags),
      dxbcInstruction(dxbcOpcode.dclConstantBuffer, dxbcRegister(dxbcRegisterType.constantBuffer, 0, 0xe4, {swizzle: true}), 1),
      dxbcInstruction(dxbcOpcode.dclInput, dxbcRegister(dxbcRegisterType.input, 0)),
      dxbcInstruction(dxbcOpcode.dclOutputSiv, dxbcRegister(dxbcRegisterType.output, 0), 1),
      dxbcInstruction(dxbcOpcode.dclTemps, 1),
      dxbcInstruction(dxbcOpcode.add, dxbcRegister(dxbcRegisterType.temp, 0), dxbcRegister(dxbcRegisterType.input, 0, 0xe4, {swizzle: true}), constant(0)),
      dxbcInstruction(dxbcOpcode.mad, dxbcRegister(dxbcRegisterType.output, 0), dxbcRegister(dxbcRegisterType.temp, 0, 0xe4, {swizzle: true}),
        dxbcImmediate(0x3f800000, 0x40000000, 0x40400000, 0x40800000), dxbcRegister(dxbcRegisterType.input, 0, 0xe4, {swizzle: true})),
      dxbcInstruction(dxbcOpcode.ret)
    ]});
  const result = translateShaderPair({vs, ps});
  assert.match(result.vertexShader, /uniform vec4 mColor;/);
  assert.match(result.vertexShader, /r0 = floatBitsToUint\(a_position0 \+ mColor\);/);
  assert.match(result.vertexShader, /uintBitsToFloat\(r0\) \* vec4\(1\.0, 2\.0, 3\.0, 4\.0\) \+ a_position0/);
  assert.equal(result.uniforms[0].glslType, "vec4");
});

test("P1 unsupported forms throw instead of being approximated", () => {
  const ps = dxbcP1Pair().ps;
  const constant = (register, options = {}) =>
    dxbcRegister(dxbcRegisterType.constantBuffer, register, 0xe4, {swizzle: true, indexDwords: 2, ...options});
  const vertex = (code, {cbuffers, extra = [], bindPoint = 0} = {}) => dxbcShader({
    stage: "vs",
    inputs: [{name: "POSITION", register: 0, mask: 0x0f, usedMask: 0x0f}],
    outputs: [{name: "SV_Position", systemValue: 1, register: 0, mask: 0x0f, usedMask: 0}],
    cbuffers: cbuffers ?? [{name: "$Globals", size: 64, variables: [{name: "mW2P", offset: 0, size: 64}]}],
    code: [
      dxbcInstruction(dxbcOpcode.dclGlobalFlags),
      dxbcInstruction(dxbcOpcode.dclConstantBuffer, dxbcRegister(dxbcRegisterType.constantBuffer, bindPoint, 0xe4, {swizzle: true}), 4),
      ...extra,
      dxbcInstruction(dxbcOpcode.dclInput, dxbcRegister(dxbcRegisterType.input, 0)),
      dxbcInstruction(dxbcOpcode.dclOutputSiv, dxbcRegister(dxbcRegisterType.output, 0), 1),
      dxbcInstruction(dxbcOpcode.dclTemps, 1),
      ...code,
      dxbcInstruction(dxbcOpcode.ret)
    ]
  });
  const weighted = (matrix) => dxbcInstruction(dxbcOpcode.mad, dxbcRegister(dxbcRegisterType.output, 0),
    dxbcRegister(dxbcRegisterType.input, 0, 0xe4, {swizzle: true}), matrix, dxbcRegister(dxbcRegisterType.input, 0, 0xe4, {swizzle: true}));
  // Partial destination write mask.
  assert.throws(() => translateShaderPair({vs: vertex([
    dxbcInstruction(dxbcOpcode.mul, dxbcRegister(dxbcRegisterType.temp, 0, 0x3),
      dxbcRegister(dxbcRegisterType.input, 0, 0xe4, {swizzle: true}), constant(0))
  ]), ps}), /partial write mask/);
  // Register outside dcl_constantbuffer's declared size.
  assert.throws(() => translateShaderPair({vs: vertex([weighted(constant(4))]), ps}), /outside the 4 registers/);
  // Relative constant-buffer addressing.
  assert.throws(() => translateShaderPair({vs: vertex([weighted(constant(0, {leading: 5}))]), ps}), /relative constant-buffer/);
  // Temp read before it is written.
  assert.throws(() => translateShaderPair({vs: vertex([
    dxbcInstruction(dxbcOpcode.mad, dxbcRegister(dxbcRegisterType.output, 0),
      dxbcRegister(dxbcRegisterType.temp, 0, 0xe4, {swizzle: true}), constant(0),
      dxbcRegister(dxbcRegisterType.input, 0, 0xe4, {swizzle: true}))
  ]), ps}), /read before it is written/);
  // A second constant-buffer declaration.
  assert.throws(() => translateShaderPair({vs: vertex([weighted(constant(0))], {extra: [
    dxbcInstruction(dxbcOpcode.dclConstantBuffer, dxbcRegister(dxbcRegisterType.constantBuffer, 0, 0xe4, {swizzle: true}), 4)
  ]}), ps}), /exactly one constant buffer/);
  // A nonzero bind point.
  assert.throws(() => translateShaderPair({vs: vertex([weighted(constant(0))], {bindPoint: 1}), ps}), /b1 is unsupported/);
  // dcl_constantbuffer without a matching RDEF binding.
  assert.throws(() => translateShaderPair({vs: vertex([weighted(constant(0))], {cbuffers: []}), ps}), /no matching RDEF constant-buffer binding/);
  // Unsupported reflected types.
  assert.throws(() => translateShaderPair(dxbcP1Pair({matrix: {baseType: 2}})), /only float variables/);
  assert.throws(() => translateShaderPair(dxbcP1Pair({matrix: {rows: 4, columns: 3}})), /not a 4x4 matrix/);
  assert.throws(() => translateShaderPair(dxbcP1Pair({matrix: {offset: 16}})), /exceeds its constant buffer/);
  // dcl_constantbuffer size disagreeing with RDEF.
  assert.throws(() => translateShaderPair({vs: vertex([weighted(constant(0))], {cbuffers: [{name: "$Globals", size: 48, variables: [{name: "mW2P", offset: 0, size: 48}]}]}), ps}),
    /declares 4 registers but RDEF/);
});

test("the real P1 pair from the extraction translates (skipped when absent)", async t => {
  let bytes;
  try {
    bytes = await readFile(P1_G1S);
  } catch (error) {
    if (["ENOENT", "ENOTDIR", "EACCES", "EPERM"].includes(error.code)) {
      t.skip("P1 extraction not mounted: " + P1_G1S);
      return;
    }
    throw error;
  }
  const set = parseG1S(bytes);
  const slice = blob => bytes.subarray(blob.offset, blob.offset + blob.size);
  let vsIndex = -1;
  set.graph.shaderTables.vs.programIndices.forEach((blobIndex, index) => {
    if (vsIndex < 0 && createHash("sha1").update(slice(set.blobs[blobIndex])).digest("hex") === P1_VS_ID) vsIndex = index;
  });
  assert.ok(vsIndex >= 0, "P1 VS not found in " + P1_G1S);
  const entry = set.graph.indexEntries.find(item => item.vs === vsIndex);
  const vs = slice(set.blobs[set.graph.shaderTables.vs.programIndices[vsIndex]]);
  const ps = slice(set.blobs[set.graph.shaderTables.ps.programIndices[entry.ps]]);
  assert.equal(createHash("sha1").update(ps).digest("hex"), P1_PS_ID);
  const result = translateShaderPair({vs, ps});
  assert.equal(result.uniforms.length, 1);
  const [uniform] = result.uniforms;
  assert.equal(uniform.name, "mW2P");
  assert.equal(uniform.class, "MATRIX_ROWS");
  assert.equal(uniform.glslType, "mat4");
  assert.equal(uniform.offset, 0);
  assert.equal(uniform.size, 64);
  assert.equal(result.constantBuffers[0].name, "$Globals");
  assert.equal(result.constantBuffers[0].registers, 4);
  assert.match(result.vertexShader, /uniform mat4 mW2P;/);
  assert.match(result.vertexShader, /r0 = floatBitsToUint\(a_position0\.yyyy \* mW2P\[1\]\);/);
  assert.match(result.vertexShader, /a_position0\.wwww \* mW2P\[3\] \+ uintBitsToFloat\(r0\)/);
  assert.match(result.fragmentShader, /o_target0 = vec4\(0\.0, 0\.0, 0\.0, 1\.0\);/);
});

test("constant interpolation emits a flat varying", () => {
  const result = translateShaderPair(dxbcP2FlatPair());
  const color = result.varyings.find(varying => varying.semantic === "COLOR");
  assert.equal(color.interpolation, "flat");
  assert.match(result.vertexShader, /flat out vec4 v_color0;/);
  assert.match(result.fragmentShader, /flat in vec4 v_color0;/);
  assert.equal(varyingsUseFlat(result.varyings), true);
});

