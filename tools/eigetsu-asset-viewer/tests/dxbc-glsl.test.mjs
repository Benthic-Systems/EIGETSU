// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {translateShaderPair, linkStageIo} from "../src/dxbc-glsl.js";
import {parseG1S} from "../src/g1s.js";
import {
  dxbcP0Pair, dxbcShader, dxbcInstruction, dxbcRegister, dxbcImmediate,
  dxbcOpcode, dxbcRegisterType
} from "./dxbc-fixtures.mjs";

const P0_VS_ID = "435b002af3353fd5e5bc3812f5243889968571ac";
const P0_PS_ID = "2f2afb805b8702b5b2618a7de1675c4f61c82a8b";
// Read in place only; the test skips when the extraction is not mounted.
const P0_G1S = process.env.EIGETSU_P0_G1S ??
  "E:\\FateSR-Private-Extraction-f2daff3\\payloads\\b6e28c40\\0x38f972af\\00008d0d0f70_590740eb.g1s";

const positionElement = (extra = {}) =>
  ({name: "SV_Position", index: 0, systemValue: 1, componentType: 3, register: 0, mask: "xyzw", usedMask: "", ...extra});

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
    "  vec4 position = a_position0;",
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
  assert.deepEqual(result.attributes, [{name: "a_position0", location: 0, semantic: "POSITION", index: 0, register: 0, mask: "xyzw"}]);
  assert.deepEqual(result.targets, [{name: "o_target0", location: 0, register: 0}]);
});

test("source swizzles are applied before the position conversion", () => {
  const {vs, ps} = dxbcP0Pair({vsSwizzle: 0x1b}); // .wzyx
  const result = translateShaderPair({vs, ps});
  assert.match(result.vertexShader, /vec4 position = a_position0\.wzyx;/);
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
      dxbcRegister(dxbcRegisterType.constantBuffer, 0, 0xe4, {swizzle: true})),
    dxbcInstruction(dxbcOpcode.ret)
  ]});
  assert.throws(() => translateShaderPair({vs, ps}), /constant-buffer source operand/);
});

test("temp registers and partial masks throw", () => {
  const {ps} = dxbcP0Pair();
  const temp = dxbcShader({stage: "vs", code: [
    dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.temp, 0),
      dxbcRegister(dxbcRegisterType.input, 0, 0xe4, {swizzle: true})),
    dxbcInstruction(dxbcOpcode.ret)
  ]});
  assert.throws(() => translateShaderPair({vs: temp, ps}), /temp operand in mov destination/);
  const partial = dxbcShader({stage: "vs", code: [
    dxbcInstruction(dxbcOpcode.dclOutputSiv, dxbcRegister(dxbcRegisterType.output, 0, 0x3), 1),
    dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0),
      dxbcRegister(dxbcRegisterType.input, 0, 0xe4, {swizzle: true})),
    dxbcInstruction(dxbcOpcode.ret)
  ]});
  assert.throws(() => translateShaderPair({vs: partial, ps}), /full xyzw mask/);
});

test("pixel shaders must write a constant colour", () => {
  const {vs} = dxbcP0Pair();
  const ps = dxbcShader({stage: "ps", code: [
    dxbcInstruction(dxbcOpcode.dclGlobalFlags),
    dxbcInstruction(dxbcOpcode.dclOutput, dxbcRegister(dxbcRegisterType.output, 0)),
    dxbcInstruction(dxbcOpcode.mov, dxbcRegister(dxbcRegisterType.output, 0),
      dxbcRegister(dxbcRegisterType.input, 0, 0xe4, {swizzle: true})),
    dxbcInstruction(dxbcOpcode.ret)
  ], inputs: [positionElement()], outputs: [{name: "SV_Target", register: 0}]});
  assert.throws(() => translateShaderPair({vs, ps}), /must write a constant colour/);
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
    vsRegister: 3, psRegister: 1, vsMask: "xyzw", psMask: "xyzw", usedMask: "xy"
  }]);
  assert.equal(linked.systemValues[0].vertex, "gl_Position");
  assert.deepEqual(linked.unmatchedVsOutputs, []);
  // Extra vertex outputs are allowed and reported.
  assert.deepEqual(linkStageIo([vsOut, positionElement()], [positionElement()]).unmatchedVsOutputs, [vsOut]);
});

test("stage linkage rejects unmatchable or incompatible signatures", () => {
  const texcoord = (extra = {}) => ({name: "TEXCOORD", index: 0, componentType: 3, register: 0, mask: "xyzw", usedMask: "", ...extra});
  assert.throws(() => linkStageIo([positionElement()], [texcoord()]),
    /pixel shader input TEXCOORD0 has no matching vertex shader output/);
  assert.throws(() => linkStageIo([texcoord({mask: "xy"})], [texcoord()]), /is not covered by vertex shader output mask/);
  assert.throws(() => linkStageIo([texcoord({componentType: 3})], [texcoord({componentType: 1})]), /component type differs/);
  assert.throws(() => linkStageIo([positionElement()], [positionElement({usedMask: "xyzw"})]),
    /pixel shader reads SV_Position/);
  assert.throws(() => linkStageIo([positionElement()], [positionElement({name: "SV_ClipDistance"})]),
    /unsupported pixel shader system value/);
  assert.throws(() => linkStageIo([texcoord(), texcoord()], [texcoord()]), /duplicate vertex shader output/);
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
  assert.match(result.vertexShader, /vec4 position = a_position0;/);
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
    [{name:"POSITION",register:0,componentType:1}]
  ]) {
    const vs = dxbcShader({stage:"vs",code,inputs,
      outputs:[{name:"SV_Position",systemValue:1,register:0}]});
    assert.throws(()=>translateShaderPair({vs,ps}),/vertex input signature/);
  }
});
