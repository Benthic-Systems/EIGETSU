// SPDX-License-Identifier: GPL-3.0-only
// Synthetic DXBC (SM5) assembly for the dxbc-glsl translator tests. The
// encodings are the forms Verified from the P0 pair bytes: register operands
// are {token, index} DWORD pairs, immediate operands are a token plus one
// DWORD per selected component, and the operand token carries the register
// type in bits 12-15. No game data is embedded.
const OPCODE = {mov: 54, ret: 62, dclInput: 95, dclOutput: 101, dclOutputSiv: 103, dclGlobalFlags: 106};
const REGISTER = {temp: 0, input: 1, output: 2, immediate32: 4, constantBuffer: 8};
export const dxbcOpcode = OPCODE;
export const dxbcRegisterType = REGISTER;

// One register operand: token + register index. The P0 pair's register-file
// operands carry 0x00100000 and constant buffers 0x00200000 in the upper bits.
export function dxbcRegister(type, index, selection = 0xf, {swizzle = false} = {}) {
  const space = type === REGISTER.constantBuffer ? 0x00200000 : type === REGISTER.immediate32 ? 0 : 0x00100000;
  const token = (space | (type << 12) | (selection << 4) | (swizzle ? 6 : 2)) >>> 0;
  return [token, index >>> 0];
}

// One immediate32 operand: token + one DWORD per value.
export function dxbcImmediate(...values) {
  return [0x00004002, ...values.map(value => value >>> 0)];
}

// One instruction: opcode token (length in DWORDs) followed by its operands.
export function dxbcInstruction(opcode, ...operands) {
  const body = operands.flat();
  return [(((body.length + 1) << 24) | opcode) >>> 0, ...body];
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

// Minimal valid RDEF: no cbuffers, no resources, just the creator string.
function dxbcRdef() {
  const creator = "Microsoft (R) HLSL Shader Compiler 6.3.9600.16384";
  const data = Buffer.alloc(28 + creator.length + 1);
  data.writeUInt32LE(28, 24);
  data.write(creator, 28, "latin1");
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
export function dxbcShader({stage = "vs", code = [], inputs = [], outputs = []}) {
  return dxbcContainer([
    ["RDEF", dxbcRdef()],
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
