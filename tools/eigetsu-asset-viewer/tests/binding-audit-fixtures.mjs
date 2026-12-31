// SPDX-License-Identifier: GPL-3.0-only
// Synthetic SM5.0 blobs with a complete RDEF for the binding-audit tests: every
// resource-binding field, cbuffer record and type descriptor is settable, and
// any chunk can be omitted, duplicated or replaced. No game data is embedded.
import {
  dxbcInstruction, dxbcRegister, dxbcDescriptor, dxbcDclSampler, dxbcInputPs,
  dxbcOpcode as op, dxbcRegisterType as R, dxbcShader, dxbcP3Pair
} from "./dxbc-fixtures.mjs";

export const INPUT = {cbuffer: 0, tbuffer: 1, texture: 2, sampler: 3, uavTyped: 4, structured: 5, uavStructured: 6, raw: 7, uavRaw: 8};
export const REFLECTED = {buffer: 1, texture1d: 2, texture1darray: 3, texture2d: 4, texture2darray: 5, texture2dms: 6,
  texture2dmsarray: 7, texture3d: 8, texturecube: 9, texturecubearray: 10};
export const SHEX = {buffer: 1, texture1d: 2, texture2d: 3, texture2dms: 4, texture3d: 5, texturecube: 6,
  texture1darray: 7, texture2darray: 8, texture2dmsarray: 9, texturecubearray: 10, raw: 11, structured: 12};
export const RETURN = {unorm: 1, snorm: 2, sint: 3, uint: 4, float: 5, mixed: 6};
const TARGETS = {ps: 0xffff0500, vs: 0xfffe0500, cs: 0x43530500};
const VERSIONS = {ps: 0x00000050, vs: 0x00010050, gs: 0x00020050, cs: 0x00050050};

export const texture = (register, extra = {}) => ({name: "tex" + register, type: INPUT.texture, returnType: RETURN.float,
  dimension: REFLECTED.texture2d, sampleCount: 0xffffffff, bindPoint: register, flags: 0xc, ...extra});
export const sampler = (register, extra = {}) => ({name: "smp" + register, type: INPUT.sampler, bindPoint: register, ...extra});
export const cbufferBinding = (register, name = "Globals", extra = {}) => ({name, type: INPUT.cbuffer, bindPoint: register, ...extra});
export const vec4Variable = (index, extra = {}) => ({name: "v" + index, offset: index * 16, size: 16, classCode: 1, baseType: 3, rows: 1, columns: 4, ...extra});

export function richRdef({stage = "ps", target = TARGETS[stage], bindings = [], cbuffers = [], rd11 = true} = {}) {
  const header = rd11 ? 60 : 28;
  const cbufferAt = header, bindingAt = cbufferAt + cbuffers.length * 24;
  const variables = cbuffers.flatMap(cbuffer => cbuffer.variables ?? []);
  const variableAt = bindingAt + bindings.length * 32, typeAt = variableAt + variables.length * 40;
  const namesAt = typeAt + variables.length * 36;
  let names = Buffer.alloc(0);
  const name = text => {
    const at = namesAt + names.length;
    names = Buffer.concat([names, Buffer.from(text + "\0", "latin1")]);
    return at;
  };
  const data = Buffer.alloc(namesAt);
  const put = (at, ...values) => values.forEach((value, i) => data.writeUInt32LE(value >>> 0, at + i * 4));
  put(0, cbuffers.length, cbufferAt, bindings.length, bindingAt, target, 0x100, name("synthetic"));
  if (rd11) put(28, 0x31314452, 60, 24, 32, 40, 36, 12, 0);
  bindings.forEach((b, i) => put(bindingAt + i * 32, name(b.name), b.type, b.returnType ?? 0, b.dimension ?? 0,
    b.sampleCount ?? 0, b.bindPoint, b.bindCount ?? 1, b.flags ?? 0));
  let next = 0;
  cbuffers.forEach((c, i) => {
    const own = c.variables ?? [];
    put(cbufferAt + i * 24, name(c.name), own.length, variableAt + next * 40, c.size, c.flags ?? 0, c.type ?? 0);
    for (const v of own) {
      const record = variableAt + next * 40, type = typeAt + next * 36;
      put(record, name(v.name), v.offset, v.size, v.flags ?? 0, type);
      [v.classCode, v.baseType, v.rows, v.columns, v.elements ?? 0, v.members ?? 0].forEach((value, k) => data.writeUInt16LE(value, type + k * 2));
      next++;
    }
  });
  return Buffer.concat([data, names, Buffer.alloc((4 - names.length % 4) % 4)]);
}

export function shex(stage, code, {version = VERSIONS[stage]} = {}) {
  const words = [version, 0, ...code.flat()];
  words[1] = words.length;
  const data = Buffer.alloc(words.length * 4);
  words.forEach((word, i) => data.writeUInt32LE(word >>> 0, i * 4));
  return data;
}

export function container(chunks) {
  const at = 32 + chunks.length * 4;
  const body = [], offsets = [];
  let offset = at;
  for (const [type, data] of chunks) {
    const head = Buffer.alloc(8);
    head.write(type, 0, "latin1");
    head.writeUInt32LE(data.length, 4);
    offsets.push(offset);
    body.push(head, data);
    offset += 8 + data.length;
  }
  const header = Buffer.alloc(at);
  header.write("DXBC", 0, "latin1");
  [[20, 1], [24, offset], [28, chunks.length], ...offsets.map((value, i) => [32 + i * 4, value])]
    .forEach(([where, value]) => header.writeUInt32LE(value, where));
  return Buffer.concat([header, ...body]);
}

// Chunks of an existing fixture, so a complete translator pair can be reused
// with another RDEF.
export function chunksOf(blob) {
  return Array.from({length: blob.readUInt32LE(28)}, (_, i) => {
    const at = blob.readUInt32LE(32 + i * 4);
    return [blob.toString("latin1", at, at + 4), blob.subarray(at + 8, at + 8 + blob.readUInt32LE(at + 4))];
  });
}
export const replaceRdef = (blob, rdef) => container(chunksOf(blob).map(([type, data]) => [type, type === "RDEF" ? rdef : data]));

// --- SHEX pieces ---------------------------------------------------------------
export const ret = dxbcInstruction(op.ret);
export const components = type => type * 0x1111;
export const dclTexture = (register, {dimension = SHEX.texture2d, type = RETURN.float, samples = 0} = {}) =>
  dxbcInstruction(op.dclResource | (dimension << 11) | (samples << 16), dxbcDescriptor(R.resource, register), components(type));
export const dclStructured = (register, stride = 16) => dxbcInstruction(162, dxbcDescriptor(R.resource, register), stride);
export const dclRaw = register => dxbcInstruction(161, dxbcDescriptor(R.resource, register));
export const dclSampler = (register, comparison = false) => dxbcDclSampler({register, comparison});
export const dclCbuffer = (register, count) =>
  dxbcInstruction(op.dclConstantBuffer, dxbcRegister(R.constantBuffer, register, 0xe4, {swizzle: true}), count);
const temp = (register = 0) => dxbcRegister(R.temp, register);
const source = (type, register) => dxbcRegister(type, register, 0xe4, {swizzle: true});
export const readCbuffer = (register, element) => dxbcInstruction(op.mov, temp(),
  dxbcRegister(R.constantBuffer, element, 0xe4, {swizzle: true, indexDwords: 2, leading: register}));
// cbN[r0.x + element]
export const readCbufferRelative = (register, element) => dxbcInstruction(op.mov, temp(),
  0x06208e46, register, element, 0x0010000a, 0);
const modifiers = (dimension, type, stride = 0) => [(0x80000000 | (stride << 11) | (dimension << 6) | 2) >>> 0, (components(type) << 6) | 3];
// Any sample-family opcode with resource-dimension and return-type modifiers.
export const sampleOp = (opcode, t, s, {dimension = SHEX.texture2d, type = RETURN.float, tail = []} = {}) =>
  dxbcInstruction((0x80000000 | opcode) >>> 0, modifiers(dimension, type), temp(), source(R.temp, 1), source(R.resource, t), dxbcDescriptor(R.sampler, s), tail);
export const sample = (t, s, options) => sampleOp(op.sample, t, s, options);
export const sampleC = (t, s, options) => sampleOp(70, t, s, {...options, tail: [0x00004001, 0]});
// The same instruction without modifiers, reading t[r0.x + base].
export const sampleRelative = (base, s) => dxbcInstruction(op.sample, temp(), source(R.temp, 1),
  0x00d07e46, base, 0x0010000a, 0, dxbcDescriptor(R.sampler, s));
export const loadStructured = (t, stride = 16) => dxbcInstruction(0x80000000 + 167, modifiers(SHEX.structured, RETURN.mixed, stride),
  temp(), [0x00004001, 0], [0x00004001, 0], source(R.resource, t));

export function program({stage = "ps", code = [], rdef = {}, extra = [], ...options} = {}) {
  return container([
    ...(rdef === null ? [] : [["RDEF", Buffer.isBuffer(rdef) ? rdef : richRdef({stage, ...rdef})]]),
    ["SHEX", shex(stage, [...code, ret], options)], ...extra
  ]);
}

// --- the eight reviewer cases ----------------------------------------------------
// Each is a full VS/PS pair around the P3 textured shader: the reflection or
// the sample modifier changes, nothing the translator reads for output does.
export function p3With({bindings, sampleType = RETURN.float} = {}) {
  const base = dxbcP3Pair();
  const ps = dxbcShader({
    stage: "ps",
    inputs: [{name: "TEXCOORD", register: 1, mask: 0x0f, usedMask: 0x03}],
    outputs: [{name: "SV_Target", register: 0, mask: 0x0f, usedMask: 0}],
    code: [
      dxbcInstruction(op.dclGlobalFlags), dxbcInputPs({register: 1, mask: 3}), dclTexture(0), dclSampler(0),
      dxbcInstruction(op.dclOutput, dxbcRegister(R.output, 0)), dxbcInstruction(op.dclTemps, 1),
      dxbcInstruction(0x80000000 + op.sample, modifiers(SHEX.texture2d, sampleType), temp(), dxbcRegister(R.input, 1, 0x44, {swizzle: true}),
        source(R.resource, 0), dxbcDescriptor(R.sampler, 0)),
      dxbcInstruction(op.mov, dxbcRegister(R.output, 0), source(R.temp, 0)), ret
    ]
  });
  return {vs: base.vs, ps: replaceRdef(ps, richRdef({stage: "ps", bindings}))};
}
const good = [texture(0), sampler(0)];
export const REVIEW_CASES = [
  {name: "reflection texture3D, declaration texture2D", key: "ps:t0", check: "dimension", bindings: [texture(0, {dimension: REFLECTED.texture3d}), sampler(0)]},
  {name: "reflection uint, declaration float", key: "ps:t0", check: "return-type", bindings: [texture(0, {returnType: RETURN.uint}), sampler(0)]},
  {name: "texture reflected at t7, declared at t0", key: "ps:t0", check: "presence", bindings: [texture(7), sampler(0)]},
  {name: "sampler reflected at s5, declared at s0", key: "ps:s0", check: "presence", bindings: [texture(0), sampler(5)]},
  {name: "comparison reflection, ordinary declaration", key: "ps:s0", check: "sampler-mode", bindings: [texture(0), sampler(0, {flags: 2})]},
  {name: "structured buffer reflected, texture declared", key: "ps:t0", check: "class",
    bindings: [texture(0, {type: INPUT.structured, returnType: RETURN.mixed, dimension: REFLECTED.buffer}), sampler(0)]},
  {name: "empty reflection", key: "ps:t0", check: "presence", bindings: []},
  {name: "sample modifier uint, declaration float", key: "ps:t0", check: "usage-return-type", bindings: good, sampleType: RETURN.uint}
];
export const AGREEING_BINDINGS = good;
