// SPDX-License-Identifier: GPL-3.0-only
// Synthetic DXBC (SM5) assembly for the dxbc-glsl translator tests. The
// encodings are the forms Verified from the P0 pair bytes: register operands
// are {token, index} DWORD pairs, immediate operands are a token plus one
// DWORD per selected component, and the operand token carries the register
// type in bits 12-15. No game data is embedded.
const OPCODE = {
  add: 0, discard: 13, ld: 45, mad: 50, mov: 54, mul: 56, ret: 62, sample: 69,
  dclResource: 88, dclConstantBuffer: 89, dclSampler: 90, dclInput: 95, dclInputPs: 98,
  dclInputPsSiv: 100, dclOutput: 101, dclOutputSiv: 103, dclTemps: 104, dclGlobalFlags: 106,
  countbits: 134, firstbitHi: 135, firstbitLo: 136, firstbitShi: 137,
  ubfe: 138, ibfe: 139, bfi: 140, bfrev: 141
};
const REGISTER = {temp: 0, input: 1, output: 2, immediate32: 4, sampler: 6, resource: 7, constantBuffer: 8};
export const dxbcOpcode = OPCODE;
export const dxbcRegisterType = REGISTER;

// One register operand: token + index DWORD(s). The register-file operands
// carry 0x00100000 and constant buffers 0x00200000 in the upper bits.
// Constant-buffer SOURCES have two index DWORDs (leading index, register) -
// the form Verified from the real P1 shader; dcl_constantbuffer keeps one.
export function dxbcRegister(type, index, selection = 0xf, {swizzle = false, indexDwords = 1, leading = 0} = {}) {
  const space = type === REGISTER.constantBuffer ? 0x00200000 : type === REGISTER.immediate32 ? 0 : 0x00100000;
  const token = (space | (type << 12) | (selection << 4) | (swizzle ? 6 : 2)) >>> 0;
  if (indexDwords === 2) return [token, leading >>> 0, index >>> 0];
  return [token, index >>> 0];
}

// One immediate32 operand: token + one DWORD per value. The vec4 form
// (0x00004002) carries four values; dxbcScalarImmediate the scalar form.
export function dxbcImmediate(...values) {
  return [0x00004002, ...values.map(value => value >>> 0)];
}
export function dxbcScalarImmediate(value) {
  return [0x00004001, value >>> 0];
}

// One instruction: opcode token (length in DWORDs) followed by its operands.
// An opcode with bit 31 set introduces extended modifiers, whose tokens are
// passed as ordinary operands before the register operands.
export function dxbcInstruction(opcode, ...operands) {
  const body = operands.flat();
  return [(((body.length + 1) << 24) | opcode) >>> 0, ...body];
}

// Resource declaration and ld encodings Verified from real FSR blobs and
// vkd3d's SM4 parser: a declared t# is the plain token 0x00107000 + index;
// ld carries resource-type (0x80000000 | type << 6 | 2) and data-type
// (components << 6 | 3) modifiers, then dst, address and t#.swizzle.
export function dxbcResourceDeclaration(index) {
  return [0x00107000, index >>> 0];
}
export function dxbcResourceTypeModifier(type) {
  return (0x80000000 | (type << 6) | 2) >>> 0;
}
export function dxbcDataTypeModifier(components) {
  return ((components << 6) | 3) >>> 0;
}
export function dxbcDclResource({register = 0, components = 0x4444, type = 1} = {}) {
  return dxbcInstruction(OPCODE.dclResource | (type << 11), dxbcResourceDeclaration(register), components);
}
// A plain descriptor operand (register type, no swizzle/mask): the form the
// real blobs use for declarations and for sampler operands.
export function dxbcDescriptor(type, index) {
  return [(0x00100000 | (type << 12)) >>> 0, index >>> 0];
}
export function dxbcDclSampler({register = 0, comparison = false} = {}) {
  return dxbcInstruction(OPCODE.dclSampler | (comparison ? 0x800 : 0), dxbcDescriptor(REGISTER.sampler, register));
}
export function dxbcSample({
  dst = dxbcRegister(REGISTER.temp, 0),
  coordinate = dxbcRegister(REGISTER.temp, 1, 0, {swizzle: true}),
  resource = 0, sampler = 0, resourceSwizzle = 0xe4, dataType = 0x5555
} = {}) {
  return dxbcInstruction(0x80000045,
    dxbcResourceTypeModifier(3), dxbcDataTypeModifier(dataType),
    dst, coordinate, dxbcRegister(REGISTER.resource, resource, resourceSwizzle, {swizzle: true}),
    dxbcDescriptor(REGISTER.sampler, sampler));
}
export function dxbcSampleLod({
  dst = dxbcRegister(REGISTER.temp, 0),
  coordinate = dxbcRegister(REGISTER.temp, 1, 0, {swizzle: true}),
  resource = 0, sampler = 0, resourceSwizzle = 0xe4, dataType = 0x5555, lod = dxbcScalarImmediate(0)
} = {}) {
  return dxbcInstruction(0x80000048,
    dxbcResourceTypeModifier(3), dxbcDataTypeModifier(dataType),
    dst, coordinate, dxbcRegister(REGISTER.resource, resource, resourceSwizzle, {swizzle: true}),
    dxbcDescriptor(REGISTER.sampler, sampler), lod);
}
export function dxbcInputPs({register = 0, mask = 0xf, interpolation = 2} = {}) {
  return dxbcInstruction(OPCODE.dclInputPs | (interpolation << 11), dxbcRegister(REGISTER.input, register, mask));
}
export function dxbcInputPsSiv({register = 0, mask = 0xf, interpolation = 2, systemValue = 1} = {}) {
  return dxbcInstruction(OPCODE.dclInputPsSiv | (interpolation << 11), dxbcRegister(REGISTER.input, register, mask), systemValue);
}
export function dxbcDiscard({source = dxbcRegister(REGISTER.temp, 0, 0, {swizzle: true}), condition = "nz"} = {}) {
  return dxbcInstruction(OPCODE.discard | (condition === "nz" ? 0x40000 : 0), source);
}
export function dxbcBufferLd({
  dst = dxbcRegister(REGISTER.temp, 0),
  address = dxbcRegister(REGISTER.temp, 1, 0, {swizzle: true}),
  resource = 0,
  resourceSwizzle = 0xe4,
  dataType = 0x4444
} = {}) {
  return dxbcInstruction(0x8000002d,
    dxbcResourceTypeModifier(1), dxbcDataTypeModifier(dataType),
    dst, address, dxbcRegister(REGISTER.resource, resource, resourceSwizzle, {swizzle: true}));
}

function dxbcWords(words) {
  const data = Buffer.alloc(words.length * 4);
  words.forEach((word, i) => data.writeUInt32LE(word >>> 0, i * 4));
  return data;
}

// ISGN/OSGN: count, header word, 24-byte elements, name table.
function dxbcSignature(elements) {
  const names = elements.map(element => element.name);
  const offsets = [];
  let nameBytes = 0;
  for (const name of names) {
    offsets.push(8 + elements.length * 24 + nameBytes);
    nameBytes += name.length + 1;
  }
  const data = Buffer.alloc(8 + elements.length * 24 + nameBytes);
  data.writeUInt32LE(elements.length, 0);
  data.writeUInt32LE(8, 4);
  elements.forEach((element, i) => {
    const at = 8 + i * 24;
    data.writeUInt32LE(offsets[i], at);
    data.writeUInt32LE(element.index ?? 0, at + 4);
    data.writeUInt32LE(element.systemValue ?? 0, at + 8);
    data.writeUInt32LE(element.componentType ?? 3, at + 12);
    data.writeUInt32LE(element.register ?? i, at + 16);
    data[at + 20] = element.mask ?? 0x0f;
    data[at + 21] = element.usedMask ?? (element.mask ?? 0x0f);
  });
  names.forEach((name, i) => data.write(name, offsets[i], "latin1"));
  return data;
}

// Synthetic RDEF with the real 28-byte header, 32-byte resource bindings,
// 24-byte cbuffer records, 40-byte variable records and 20-byte type
// descriptors (Verified layout, see dxbc-glsl.js). cbuffers: [{name, size,
// variables: [{name, offset?, size?, classCode?, baseType?, rows?, columns?,
// elements?, members?}]}]; every cbuffer binds at b0 in these fixtures.
function dxbcRdef({cbuffers = []} = {}) {
  const creator = "Microsoft (R) HLSL Shader Compiler 6.3.9600.16384";
  const RES = 32, CB = 24, VAR = 40, TYPE = 20;
  const resOffset = 28;
  const cbOffset = resOffset + cbuffers.length * RES;
  const varBase = cbOffset + cbuffers.length * CB;
  const totalVars = cbuffers.reduce((n, cbuffer) => n + cbuffer.variables.length, 0);
  const typeBase = varBase + totalVars * VAR;
  const nameBase = typeBase + totalVars * TYPE;
  const strings = [];
  let nameLength = 0;
  const nameOffset = text => {
    const at = nameBase + nameLength;
    strings.push([text, at]);
    nameLength += Buffer.byteLength(text) + 1;
    return at;
  };
  const resourceNames = cbuffers.map(cbuffer => nameOffset(cbuffer.name));
  const cbufferNames = cbuffers.map(cbuffer => nameOffset(cbuffer.name));
  const variableNames = cbuffers.map(cbuffer => cbuffer.variables.map(variable => nameOffset(variable.name)));
  const creatorOffset = nameOffset(creator);
  const data = Buffer.alloc(nameBase + nameLength);
  data.writeUInt32LE(cbuffers.length, 0);
  data.writeUInt32LE(cbOffset, 4);
  data.writeUInt32LE(cbuffers.length, 8);
  data.writeUInt32LE(resOffset, 12);
  data.writeUInt32LE(0xfffe0500, 16);
  data.writeUInt32LE(0x100, 20);
  data.writeUInt32LE(creatorOffset, 24);
  cbuffers.forEach((cbuffer, i) => {
    const at = resOffset + i * RES;
    data.writeUInt32LE(resourceNames[i], at);
    data.writeUInt32LE(0, at + 4); // D3D_SIT_CBUFFER
    data.writeUInt32LE(0, at + 20); // bind point b0
    data.writeUInt32LE(1, at + 24); // bind count
  });
  let variableIndex = 0;
  cbuffers.forEach((cbuffer, i) => {
    const at = cbOffset + i * CB;
    data.writeUInt32LE(cbufferNames[i], at);
    data.writeUInt32LE(cbuffer.variables.length, at + 4);
    data.writeUInt32LE(varBase + variableIndex * VAR, at + 8);
    data.writeUInt32LE(cbuffer.size ?? 0, at + 12);
    cbuffer.variables.forEach((variable, j) => {
      const vb = varBase + (variableIndex + j) * VAR, tb = typeBase + (variableIndex + j) * TYPE;
      data.writeUInt32LE(variableNames[i][j], vb);
      data.writeUInt32LE(variable.offset ?? j * 16, vb + 4);
      data.writeUInt32LE(variable.size ?? 16, vb + 8);
      data.writeUInt32LE(0, vb + 12);
      data.writeUInt32LE(tb, vb + 16);
      data.writeUInt16LE(variable.classCode ?? 2, tb);
      data.writeUInt16LE(variable.baseType ?? 3, tb + 2);
      data.writeUInt16LE(variable.rows ?? 4, tb + 4);
      data.writeUInt16LE(variable.columns ?? 4, tb + 6);
      data.writeUInt16LE(variable.elements ?? 0, tb + 8);
      data.writeUInt16LE(variable.members ?? 0, tb + 10);
    });
    variableIndex += cbuffer.variables.length;
  });
  for (const [text, at] of strings) data.write(text, at, "latin1");
  return data;
}

function dxbcShex(stage, code) {
  const version = stage === "vs" ? 0x00010050 : stage === "ps" ? 0x00000050 : null;
  if (version === null) throw new Error("Unsupported fixture stage: " + stage);
  const words = [version, 0, ...code.flat()];
  words[1] = words.length;
  return dxbcWords(words);
}

function dxbcContainer(chunks) {
  const padded = chunks.map(([type, data]) =>
    [type, data.length % 4 ? Buffer.concat([data, Buffer.alloc(4 - (data.length % 4))]) : data]);
  const header = 32 + padded.length * 4;
  const total = header + padded.reduce((sum, [, data]) => sum + 8 + data.length, 0);
  const out = Buffer.alloc(total);
  out.write("DXBC", 0, "latin1");
  out.writeUInt32LE(1, 20);
  out.writeUInt32LE(total, 24);
  out.writeUInt32LE(padded.length, 28);
  let offset = header;
  padded.forEach(([type, data], i) => {
    out.writeUInt32LE(offset, 32 + i * 4);
    out.write(type, offset, "latin1");
    out.writeUInt32LE(data.length, offset + 4);
    data.copy(out, offset + 8);
    offset += 8 + data.length;
  });
  return out;
}

// One synthetic DXBC program. inputs/outputs describe ISGN/OSGN elements
// ({name, index, systemValue, componentType, register, mask, usedMask}).
export function dxbcShader({stage = "vs", code = [], inputs = [], outputs = [], cbuffers = []}) {
  return dxbcContainer([
    ["RDEF", dxbcRdef({cbuffers})],
    ["ISGN", dxbcSignature(inputs)],
    ["OSGN", dxbcSignature(outputs)],
    ["SHEX", dxbcShex(stage, code)]
  ]);
}

// The P0 shape: a POSITION pass-through VS and a constant-colour PS. vsSwizzle
// is the source swizzle (0xE4 is .xyzw); psColor values are float32 bit
// patterns.
export function dxbcP0Pair({vsSwizzle = 0xe4, psColor = [0, 0, 0, 0]} = {}) {
  const vs = [
    dxbcInstruction(OPCODE.dclGlobalFlags),
    dxbcInstruction(OPCODE.dclInput, dxbcRegister(REGISTER.input, 0)),
    dxbcInstruction(OPCODE.dclOutputSiv, dxbcRegister(REGISTER.output, 0), 1),
    dxbcInstruction(OPCODE.mov, dxbcRegister(REGISTER.output, 0),
      dxbcRegister(REGISTER.input, 0, vsSwizzle, {swizzle: true})),
    dxbcInstruction(OPCODE.ret)
  ];
  const ps = [
    dxbcInstruction(OPCODE.dclGlobalFlags),
    dxbcInstruction(OPCODE.dclOutput, dxbcRegister(REGISTER.output, 0)),
    dxbcInstruction(OPCODE.mov, dxbcRegister(REGISTER.output, 0), dxbcImmediate(...psColor)),
    dxbcInstruction(OPCODE.ret)
  ];
  return {
    vs: dxbcShader({stage: "vs", code: vs,
      inputs: [{name: "POSITION", register: 0, mask: 0x0f, usedMask: 0x0f}],
      outputs: [{name: "SV_Position", systemValue: 1, register: 0, mask: 0x0f, usedMask: 0}]}),
    ps: dxbcShader({stage: "ps", code: ps,
      inputs: [{name: "SV_Position", systemValue: 1, register: 0, mask: 0x0f, usedMask: 0}],
      outputs: [{name: "SV_Target", register: 0, mask: 0x0f, usedMask: 0}]})
  };
}

// The P1 shape: a VS with one $Globals matrix (mW2P) consumed as the weighted
// register chain out = x*c0 + y*c1 + z*c2 + w*c3, and the constant-colour PS
// the real P1 partner uses. No game bytes are embedded.
export function dxbcP1Pair({matrix = {}} = {}) {
  const cbuffer = {name: "$Globals", size: 64, variables: [{name: "mW2P", offset: 0, size: 64, ...matrix}]};
  const constant = register => dxbcRegister(REGISTER.constantBuffer, register, 0xe4, {swizzle: true, indexDwords: 2});
  const vs = [
    dxbcInstruction(OPCODE.dclGlobalFlags),
    dxbcInstruction(OPCODE.dclConstantBuffer, dxbcRegister(REGISTER.constantBuffer, 0, 0xe4, {swizzle: true}), 4),
    dxbcInstruction(OPCODE.dclInput, dxbcRegister(REGISTER.input, 0)),
    dxbcInstruction(OPCODE.dclOutputSiv, dxbcRegister(REGISTER.output, 0), 1),
    dxbcInstruction(OPCODE.dclTemps, 1),
    dxbcInstruction(OPCODE.mul, dxbcRegister(REGISTER.temp, 0), dxbcRegister(REGISTER.input, 0, 0x55, {swizzle: true}), constant(1)),
    dxbcInstruction(OPCODE.mad, dxbcRegister(REGISTER.temp, 0), dxbcRegister(REGISTER.input, 0, 0x00, {swizzle: true}), constant(0), dxbcRegister(REGISTER.temp, 0, 0xe4, {swizzle: true})),
    dxbcInstruction(OPCODE.mad, dxbcRegister(REGISTER.temp, 0), dxbcRegister(REGISTER.input, 0, 0xaa, {swizzle: true}), constant(2), dxbcRegister(REGISTER.temp, 0, 0xe4, {swizzle: true})),
    dxbcInstruction(OPCODE.mad, dxbcRegister(REGISTER.output, 0), dxbcRegister(REGISTER.input, 0, 0xff, {swizzle: true}), constant(3), dxbcRegister(REGISTER.temp, 0, 0xe4, {swizzle: true})),
    dxbcInstruction(OPCODE.ret)
  ];
  const ps = [
    dxbcInstruction(OPCODE.dclGlobalFlags),
    dxbcInstruction(OPCODE.dclOutput, dxbcRegister(REGISTER.output, 0)),
    dxbcInstruction(OPCODE.mov, dxbcRegister(REGISTER.output, 0), dxbcImmediate(0, 0, 0, 0x3f800000)),
    dxbcInstruction(OPCODE.ret)
  ];
  return {
    vs: dxbcShader({stage: "vs", code: vs, cbuffers: [cbuffer],
      inputs: [{name: "POSITION", register: 0, mask: 0x0f, usedMask: 0x0f}],
      outputs: [{name: "SV_Position", systemValue: 1, register: 0, mask: 0x0f, usedMask: 0}]}),
    ps: dxbcShader({stage: "ps", code: ps,
      inputs: [{name: "SV_Position", systemValue: 1, register: 0, mask: 0x0f, usedMask: 0}],
      outputs: [{name: "SV_Target", register: 0, mask: 0x0f, usedMask: 0}]})
  };
}

// P2 - interpolated vertex colours. The VS forwards COLOR to o1 and the PS
// reads it at v1 (register-consistent, as fxc emits); the pair is still
// identified by the COLOR0 semantic. A genuine register mismatch is covered by
// the linkage test in dxbc-glsl.test.mjs.
export function dxbcP2Pair() {
  const vs = dxbcShader({
    stage: "vs",
    inputs: [{name: "POSITION", register: 0, mask: 0x0f, usedMask: 0x0f}, {name: "COLOR", register: 1, mask: 0x0f, usedMask: 0x0f}],
    outputs: [{name: "SV_Position", systemValue: 1, register: 0, mask: 0x0f, usedMask: 0},
      {name: "COLOR", register: 1, mask: 0x0f, usedMask: 0x0f}],
    code: [
      dxbcInstruction(OPCODE.dclGlobalFlags),
      dxbcInstruction(OPCODE.dclInput, dxbcRegister(REGISTER.input, 0)),
      dxbcInstruction(OPCODE.dclInput, dxbcRegister(REGISTER.input, 1)),
      dxbcInstruction(OPCODE.dclOutputSiv, dxbcRegister(REGISTER.output, 0), 1),
      dxbcInstruction(OPCODE.dclOutput, dxbcRegister(REGISTER.output, 1)),
      dxbcInstruction(OPCODE.mov, dxbcRegister(REGISTER.output, 0), dxbcRegister(REGISTER.input, 0, 0xe4, {swizzle: true})),
      dxbcInstruction(OPCODE.mov, dxbcRegister(REGISTER.output, 1), dxbcRegister(REGISTER.input, 1, 0xe4, {swizzle: true})),
      dxbcInstruction(OPCODE.ret)
    ]
  });
  const ps = dxbcShader({
    stage: "ps",
    inputs: [{name: "COLOR", register: 1, mask: 0x0f, usedMask: 0x0f}],
    outputs: [{name: "SV_Target", register: 0, mask: 0x0f, usedMask: 0}],
    code: [
      dxbcInstruction(OPCODE.dclGlobalFlags),
      dxbcInputPs({register: 1}),
      dxbcInstruction(OPCODE.dclOutput, dxbcRegister(REGISTER.output, 0)),
      dxbcInstruction(OPCODE.dclTemps, 1),
      dxbcInstruction(OPCODE.mov, dxbcRegister(REGISTER.temp, 0), dxbcRegister(REGISTER.input, 1, 0xe4, {swizzle: true})),
      dxbcInstruction(OPCODE.mov, dxbcRegister(REGISTER.output, 0), dxbcRegister(REGISTER.temp, 0, 0xe4, {swizzle: true})),
      dxbcInstruction(OPCODE.ret)
    ]
  });
  return {vs, ps};
}

// P2-flat - the P2 vertex-colour pair with CONSTANT interpolation on the PS
// COLOR input, so dxbc-glsl.js emits flat in/out for that varying. Used by the
// provoking-vertex test: WebGL flattens to the last vertex, so the corrected
// index order must end on the vertex D3D would have used as leading.
export function dxbcP2FlatPair() {
  const pair = dxbcP2Pair();
  return {vs: pair.vs, ps: dxbcShader({
    stage: "ps",
    inputs: [{name: "COLOR", register: 1, mask: 0x0f, usedMask: 0x0f}],
    outputs: [{name: "SV_Target", register: 0, mask: 0x0f, usedMask: 0}],
    code: [
      dxbcInstruction(OPCODE.dclGlobalFlags),
      dxbcInputPs({register: 1, interpolation: 1}),
      dxbcInstruction(OPCODE.dclOutput, dxbcRegister(REGISTER.output, 0)),
      dxbcInstruction(OPCODE.dclTemps, 1),
      dxbcInstruction(OPCODE.mov, dxbcRegister(REGISTER.temp, 0), dxbcRegister(REGISTER.input, 1, 0xe4, {swizzle: true})),
      dxbcInstruction(OPCODE.mov, dxbcRegister(REGISTER.output, 0), dxbcRegister(REGISTER.temp, 0, 0xe4, {swizzle: true})),
      dxbcInstruction(OPCODE.ret)
    ]
  })};
}

// P3 - single textured material: the VS forwards TEXCOORD to o1, the PS
// samples t0 through s0 and writes the texel.
export function dxbcP3Pair({discard = false, componentType = 3} = {}) {
  const vs = dxbcShader({
    stage: "vs",
    inputs: [{name: "POSITION", register: 0, mask: 0x0f, usedMask: 0x0f}, {name: "TEXCOORD", register: 1, mask: 0x0f, usedMask: 0x0f}],
    outputs: [{name: "SV_Position", systemValue: 1, register: 0, mask: 0x0f, usedMask: 0},
      {name: "TEXCOORD", register: 1, mask: 0x0f, usedMask: 0x0f, componentType}],
    code: [
      dxbcInstruction(OPCODE.dclGlobalFlags),
      dxbcInstruction(OPCODE.dclInput, dxbcRegister(REGISTER.input, 0)),
      dxbcInstruction(OPCODE.dclInput, dxbcRegister(REGISTER.input, 1)),
      dxbcInstruction(OPCODE.dclOutputSiv, dxbcRegister(REGISTER.output, 0), 1),
      dxbcInstruction(OPCODE.dclOutput, dxbcRegister(REGISTER.output, 1)),
      dxbcInstruction(OPCODE.mov, dxbcRegister(REGISTER.output, 0), dxbcRegister(REGISTER.input, 0, 0xe4, {swizzle: true})),
      dxbcInstruction(OPCODE.mov, dxbcRegister(REGISTER.output, 1), dxbcRegister(REGISTER.input, 1, 0xe4, {swizzle: true})),
      dxbcInstruction(OPCODE.ret)
    ]
  });
  const ps = dxbcShader({
    stage: "ps",
    inputs: [{name: "TEXCOORD", register: 1, mask: 0x0f, usedMask: 0x03, componentType}],
    outputs: [{name: "SV_Target", register: 0, mask: 0x0f, usedMask: 0}],
    code: [
      dxbcInstruction(OPCODE.dclGlobalFlags),
      dxbcInputPs({register: 1, mask: 3}),
      dxbcInstruction(OPCODE.dclResource | (3 << 11), dxbcDescriptor(REGISTER.resource, 0), 0x5555),
      dxbcDclSampler({register: 0}),
      dxbcInstruction(OPCODE.dclOutput, dxbcRegister(REGISTER.output, 0)),
      dxbcInstruction(OPCODE.dclTemps, 1),
      dxbcSample({dst: dxbcRegister(REGISTER.temp, 0, 0xf), coordinate: dxbcRegister(REGISTER.input, 1, 0x44, {swizzle: true})}),
      ...(discard ? [dxbcDiscard({source: dxbcRegister(REGISTER.temp, 0, 0x0, {swizzle: true})})] : []),
      dxbcInstruction(OPCODE.mov, dxbcRegister(REGISTER.output, 0), dxbcRegister(REGISTER.temp, 0, 0xe4, {swizzle: true})),
      dxbcInstruction(OPCODE.ret)
    ]
  });
  return {vs, ps};
}

// P5 - alpha-tested material: P3 plus a discard on the sampled alpha.
export function dxbcP5Pair() {
  return dxbcP3Pair({discard: true});
}
