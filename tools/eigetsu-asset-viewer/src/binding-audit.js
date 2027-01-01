// SPDX-License-Identifier: GPL-3.0-only
// CPU-only diagnostic that cross-checks the three places one SM5.0 DXBC blob
// describes its bindings: RDEF reflection, SHEX declarations and SHEX
// instruction operands. Nothing in the viewer imports it; it does not
// translate, bind, draw or relax a renderer check, and translateShaderPair
// neither consults it nor changes because of it.
//
// The decoder still treats its full layout as ASSUMED
// (layoutAuthority UNVERIFIED). The original compiler-produced fixtures in
// tests/compiler-fixtures corroborate a bounded subset; other offsets, token
// forms, and compiler variants remain unverified. Each verdict therefore has two fields:
//   conditionalStatus  the result if the assumed layout is right
//   status             the authoritative result: UNKNOWN, or UNSUPPORTED where
//                      this module declines to interpret the input
// A verdict is about static metadata only. A conditional AGREE means the
// compared fields say the same thing, never that a shader renders correctly.
//   AGREE         reflection and declaration both exist and every compared
//                 field matches after enum normalisation
//   CONTRADICT    two readable fields cannot both be true
//   SINGLE_SOURCE only one of the two metadata sources describes the register
//   UNSUPPORTED   readable, but outside what this module can interpret
//   UNKNOWN       malformed, duplicated or undecidable from this blob; findings
//                 with undecidable:true may be ordinary compiler behaviour
// Aggregation takes the least favourable finding, in the order of SEVERITY.
//
// Authority of the enum tables:
//   Windows SDK 10.0.26100.0 (d3dcommon.h, d3d11shader.h) confirms the values
//   of the reflection dimensions, input types, return types, input flags,
//   cbuffer types, variable classes/types and program stages. It does not
//   document where RDEF stores them.
//   SHEX opcodes, SHEX dimension codes, operand encodings and the RDEF target
//   word are not in those headers and stay unverified.
// The two dimension enums are different namespaces (reflection TEXTURE2D is 4,
// SHEX texture2d is 3), so codes are only compared after mapping to a name.
import {parseDxbcBlob} from "./dxbc.js";

export const BINDING_STATUS = Object.freeze({
  AGREE: "AGREE", CONTRADICT: "CONTRADICT", SINGLE_SOURCE: "SINGLE_SOURCE",
  UNSUPPORTED: "UNSUPPORTED", UNKNOWN: "UNKNOWN"
});
const {AGREE, CONTRADICT, SINGLE_SOURCE, UNSUPPORTED, UNKNOWN} = BINDING_STATUS;
const SEVERITY = [AGREE, SINGLE_SOURCE, UNKNOWN, UNSUPPORTED, CONTRADICT];
export const LAYOUT_AUTHORITY = "UNVERIFIED";
export const AUTHORITY_PREREQUISITE =
  "Independent compiler-produced SM5.0 fixtures must cover the full interpreted RDEF layout and SHEX token fields before authoritative verdicts are enabled; the bounded fixture subset does not establish full coverage.";
// No conclusion read through an unverified layout is authoritative.
const authoritative = status => status === UNSUPPORTED ? UNSUPPORTED : UNKNOWN;
const verdict = status => ({status: authoritative(status), conditionalStatus: status});
const worst = statuses => statuses.reduce((a, b) => SEVERITY.indexOf(b) > SEVERITY.indexOf(a) ? b : a, AGREE);

const STAGES = ["ps", "vs", "gs", "hs", "ds", "cs"];
// The only stages with fixtures; the others are declined, not guessed.
const AUDITED_STAGES = ["ps", "vs"];
// Program type in the high word of the RDEF target.
const RDEF_STAGES = new Map([[0xffff, "ps"], [0xfffe, "vs"], [0x4753, "gs"], [0x4853, "hs"], [0x4453, "ds"], [0x4353, "cs"]]);

// D3D_SRV_DIMENSION (RDEF).
const REFLECTION_DIMENSIONS = new Map([
  [1, "buffer"], [2, "texture1d"], [3, "texture1darray"], [4, "texture2d"], [5, "texture2darray"],
  [6, "texture2dms"], [7, "texture2dmsarray"], [8, "texture3d"], [9, "texturecube"], [10, "texturecubearray"],
  [11, "raw_buffer"]
]);
// D3D10_SB_RESOURCE_DIMENSION (SHEX declarations and instruction modifiers).
const SHEX_DIMENSIONS = new Map([
  [1, "buffer"], [2, "texture1d"], [3, "texture2d"], [4, "texture2dms"], [5, "texture3d"], [6, "texturecube"],
  [7, "texture1darray"], [8, "texture2darray"], [9, "texture2dmsarray"], [10, "texturecubearray"],
  [11, "raw_buffer"], [12, "structured_buffer"]
]);
// D3D_RESOURCE_RETURN_TYPE; the SHEX nibbles share codes 1-8 and add 9 unused.
const RETURN_TYPES = new Map([
  [1, "unorm"], [2, "snorm"], [3, "sint"], [4, "uint"], [5, "float"], [6, "mixed"], [7, "double"], [8, "continued"]
]);
const COMPARABLE_RETURNS = new Set(["unorm", "snorm", "sint", "uint", "float"]);

// D3D_SHADER_INPUT_TYPE -> register space and the declaration kind it needs.
// A null kind is listed but never compared: tbuffers and every UAV form.
const INPUT_TYPES = new Map([
  [0, {name: "cbuffer", space: "b", kind: "cbuffer"}],
  [1, {name: "tbuffer", space: "t", kind: null}],
  [2, {name: "texture", space: "t", kind: "typed"}],
  [3, {name: "sampler", space: "s", kind: "sampler"}],
  [4, {name: "uav_rwtyped", space: "u", kind: null}],
  [5, {name: "structured", space: "t", kind: "structured"}],
  [6, {name: "uav_rwstructured", space: "u", kind: null}],
  [7, {name: "byteaddress", space: "t", kind: "raw"}],
  [8, {name: "uav_rwbyteaddress", space: "u", kind: null}],
  [9, {name: "uav_append_structured", space: "u", kind: null}],
  [10, {name: "uav_consume_structured", space: "u", kind: null}],
  [11, {name: "uav_rwstructured_with_counter", space: "u", kind: null}]
]);
const FLAG_COMPARISON = 2, FLAG_UNUSED = 0x10, KNOWN_FLAGS = 0x1f;
const CBUFFER_TYPES = new Map([[0, "cbuffer"], [1, "tbuffer"], [2, "interface_pointers"], [3, "resource_bind_info"]]);
const VARIABLE_CLASSES = ["scalar", "vector", "matrix_rows", "matrix_columns", "object", "struct", "interface_class", "interface_pointer"];
const VARIABLE_TYPES = new Map([[0, "void"], [1, "bool"], [2, "int"], [3, "float"], [19, "uint"], [39, "double"]]);

// SM5.0 register-space sizes. A larger index is malformed, not merely odd.
const SPACE_LIMITS = {b: 14, t: 128, s: 16, u: 64};
const MAX_BLOB_BYTES = 16 * 1024 * 1024;
const MAX_CBUFFERS = 256, MAX_BINDINGS = 4096, MAX_VARIABLES = 65536, MAX_NAME_LENGTH = 256;
const MAX_CBUFFER_REGISTERS = 4096;
const MAX_OPERAND_DEPTH = 4;
const RD11_MAGIC = 0x31314452;

class Malformed extends Error {}
const malformed = message => { throw new Malformed(message); };
const hex = value => "0x" + (value >>> 0).toString(16);
const align16 = value => Math.ceil(value / 16) * 16;

function finding(check, status, reason, evidence = [], undecidable = false) {
  return {check, ...verdict(status), reason, ...(undecidable ? {undecidable: true} : {}), evidence};
}
// Provenance: chunk, byte offset inside the blob, field, raw code and its name.
function evidence(source, at, field, raw, value = raw) {
  return {source, at, field, raw, value};
}

// --- RDEF --------------------------------------------------------------------

// Decodes every RDEF field the viewer's listing parser drops. Unlike that
// parser it rejects instead of returning a partial or empty name.
function decodeRdef(view, blob, chunk) {
  const start = blob.offset + chunk.offset + 8, size = chunk.size;
  const inside = (at, length, label) => {
    if (at < 0 || at + length > size) malformed(label + " is out of bounds.");
  };
  const u32 = (at, label) => { inside(at, 4, label); return view.getUint32(start + at, true); };
  const u16 = (at, label) => { inside(at, 2, label); return view.getUint16(start + at, true); };
  const blobAt = at => chunk.offset + 8 + at;
  const name = (at, label) => {
    let text = "";
    for (let i = 0; i <= MAX_NAME_LENGTH; i++) {
      inside(at + i, 1, label + " name");
      const byte = view.getUint8(start + at + i);
      if (byte === 0) return text || malformed(label + " name is empty.");
      if (byte < 0x20 || byte > 0x7e) malformed(label + " name is not printable ASCII.");
      text += String.fromCharCode(byte);
    }
    return malformed(label + " name exceeds " + MAX_NAME_LENGTH + " characters.");
  };
  const ranges = [];
  const table = (at, count, stride, label) => {
    if (count === 0) return;
    if (at % 4 || at < headerSize) malformed(label + " has an invalid offset.");
    inside(at, count * stride, label);
    ranges.push([at, at + count * stride, label]);
  };

  inside(0, 28, "RDEF header");
  const cbufferCount = u32(0), cbufferAt = u32(4), bindingCount = u32(8), bindingAt = u32(12);
  const target = u32(16), compilerFlags = u32(20);
  if (cbufferCount > MAX_CBUFFERS) malformed("RDEF constant buffer count exceeds the limit.");
  if (bindingCount > MAX_BINDINGS) malformed("RDEF binding count exceeds the limit.");
  // SM5.0 compilers append an RD11 record-size block; minimal blobs may not.
  let headerSize = 28, typeSize = 16;
  if (size >= 32 && u32(28) === RD11_MAGIC) {
    headerSize = 60;
    inside(0, headerSize, "RDEF RD11 header");
    const strides = [32, 36, 40, 44].map(at => u32(at));
    typeSize = u32(48);
    if (strides.join() !== "60,24,32,40") malformed("RDEF RD11 record sizes " + strides.join() + " are not 60,24,32,40.");
    // The descriptor size is not verified, so it is only required to cover the
    // fields read here and to fit wherever a descriptor is placed.
    if (typeSize < 16 || typeSize % 4) malformed("RDEF RD11 type descriptor size " + typeSize + " is invalid.");
  }
  table(cbufferAt, cbufferCount, 24, "RDEF constant buffer table");
  table(bindingAt, bindingCount, 32, "RDEF binding table");

  const bindings = [];
  for (let i = 0; i < bindingCount; i++) {
    const at = bindingAt + i * 32, label = "RDEF binding " + i;
    const type = u32(at + 4), returnType = u32(at + 8), dimension = u32(at + 12), flags = u32(at + 28);
    const known = INPUT_TYPES.get(type);
    const binding = {
      name: name(u32(at), label), type, typeName: known?.name ?? "type " + type, space: known?.space ?? null,
      returnType, returnTypeName: RETURN_TYPES.get(returnType) ?? null,
      dimension, dimensionName: REFLECTION_DIMENSIONS.get(dimension) ?? null,
      sampleCount: u32(at + 16), bindPoint: u32(at + 20), bindCount: u32(at + 24),
      flags, comparison: (flags & FLAG_COMPARISON) !== 0, unused: (flags & FLAG_UNUSED) !== 0, textureComponents: 1 + ((flags >>> 2) & 3),
      at: blobAt(at)
    };
    if (known && binding.bindPoint + binding.bindCount > SPACE_LIMITS[known.space]) {
      malformed(label + " range " + known.space + binding.bindPoint + "+" + binding.bindCount + " exceeds the SM5.0 register space.");
    }
    bindings.push(binding);
  }

  const cbuffers = [];
  let totalVariables = 0;
  for (let i = 0; i < cbufferCount; i++) {
    const at = cbufferAt + i * 24, label = "RDEF constant buffer " + i;
    const variableCount = u32(at + 4), variableAt = u32(at + 8), bytes = u32(at + 12), type = u32(at + 20);
    totalVariables += variableCount;
    if (totalVariables > MAX_VARIABLES) malformed("RDEF variable count exceeds the limit.");
    table(variableAt, variableCount, 40, label + " variable table");
    const variables = [];
    for (let j = 0; j < variableCount; j++) {
      const record = variableAt + j * 40, variableLabel = label + " variable " + j;
      const typeAt = u32(record + 16);
      if (typeAt % 4 || typeAt < headerSize) malformed(variableLabel + " type descriptor has an invalid offset.");
      inside(typeAt, typeSize, variableLabel + " type descriptor");
      const classCode = u16(typeAt), baseType = u16(typeAt + 2);
      const variable = {
        name: name(u32(record), variableLabel), offset: u32(record + 4), size: u32(record + 8), flags: u32(record + 12),
        classCode, className: VARIABLE_CLASSES[classCode] ?? null,
        baseType, baseTypeName: VARIABLE_TYPES.get(baseType) ?? null,
        rows: u16(typeAt + 4), columns: u16(typeAt + 6), elements: u16(typeAt + 8), members: u16(typeAt + 10),
        at: blobAt(record), typeAt: blobAt(typeAt)
      };
      if (variable.offset + variable.size > bytes) malformed(variableLabel + " exceeds its constant buffer.");
      variables.push(variable);
    }
    cbuffers.push({
      name: name(u32(at), label), size: bytes, flags: u32(at + 16),
      type, typeName: CBUFFER_TYPES.get(type) ?? null, variables, at: blobAt(at)
    });
  }
  ranges.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < ranges.length; i++) {
    if (ranges[i][0] < ranges[i - 1][1]) malformed(ranges[i][2] + " overlaps the " + ranges[i - 1][2] + ".");
  }
  return {target, targetAt: blobAt(16), compilerFlags, bindings, cbuffers};
}

// --- SHEX --------------------------------------------------------------------

const TEXTURES = [...SHEX_DIMENSIONS.values()].filter(name => name.startsWith("texture"));
const SINGLE_SAMPLED = TEXTURES.filter(name => !name.includes("ms"));
const MULTISAMPLED = TEXTURES.filter(name => name.includes("ms"));
const GATHERABLE = ["texture2d", "texture2darray", "texturecube", "texturecubearray"];
const BUFFERS = ["buffer", "raw_buffer", "structured_buffer"];
const op = (name, dimensions = null, sampler = null) => ({name, dimensions, sampler});
// Instructions whose opcode constrains the resource or the sampler mode.
// Every other executable opcode only contributes "this register is used".
const OPERATIONS = new Map([
  [45, op("ld", ["buffer", ...SINGLE_SAMPLED.filter(name => !name.includes("cube"))])],
  [46, op("ld_ms", MULTISAMPLED)],
  [61, op("resinfo", TEXTURES)],
  [69, op("sample", SINGLE_SAMPLED, "default")],
  [70, op("sample_c", SINGLE_SAMPLED.filter(name => name !== "texture3d"), "comparison")],
  [71, op("sample_c_lz", SINGLE_SAMPLED.filter(name => name !== "texture3d"), "comparison")],
  [72, op("sample_l", SINGLE_SAMPLED, "default")],
  [73, op("sample_d", SINGLE_SAMPLED, "default")],
  [74, op("sample_b", SINGLE_SAMPLED, "default")],
  [108, op("lod", SINGLE_SAMPLED, "default")],
  [109, op("gather4", GATHERABLE, "default")],
  [110, op("sample_pos", MULTISAMPLED)],
  [111, op("sample_info", MULTISAMPLED)],
  [121, op("bufinfo", BUFFERS)],
  [126, op("gather4_c", GATHERABLE, "comparison")],
  [127, op("gather4_po", ["texture2d", "texture2darray"], "default")],
  [128, op("gather4_po_c", ["texture2d", "texture2darray"], "comparison")],
  [165, op("ld_raw", ["raw_buffer"])],
  [167, op("ld_structured", ["structured_buffer"])]
]);
const inRange = (value, low, high) => value >= low && value <= high;
// Declarations that name no b/t/s/u register.
const isOtherDeclaration = opcode => inRange(opcode, 91, 106) || inRange(opcode, 113, 116) || opcode === 143 ||
  inRange(opcode, 147, 155) || opcode === 159 || opcode === 160 || opcode === 206;
// Reserved slots, interface dispatch and everything after SM5.0.
const isUnsupportedOpcode = opcode => [107, 112, 120, 144, 145, 146].includes(opcode) || opcode > 206;
const OPERAND_SPACES = new Map([[6, "s"], [7, "t"], [8, "b"], [30, "u"]]);

// Parses one operand of any SM5 register file, including relative indices.
function readOperand(words, at, end, refs, depth = 0) {
  if (depth > MAX_OPERAND_DEPTH) malformed("SHEX operand nesting is too deep at DWORD " + at + ".");
  const next = () => at < end ? words[at++] : malformed("SHEX operand is truncated at DWORD " + at + ".");
  const start = at, token = next();
  const type = (token >>> 12) & 0xff, components = token & 3, dimension = (token >>> 20) & 3;
  if (components === 3) malformed("SHEX operand at DWORD " + start + " uses a reserved component count.");
  for (let extended = token; extended >>> 31;) extended = next();
  if (type === 4 || type === 5) {
    const count = (components === 2 ? 4 : components) * (type === 5 && components === 1 ? 2 : 1);
    for (let i = 0; i < count; i++) next();
    return at;
  }
  const indices = [];
  for (let i = 0; i < dimension; i++) {
    const representation = (token >>> (22 + i * 3)) & 7;
    if (representation > 4) malformed("SHEX operand at DWORD " + start + " has an invalid index representation.");
    let base = 0;
    if (representation === 0 || representation === 3) base = next();
    else if (representation === 1 || representation === 4) {
      base = next();
      if (next() !== 0) malformed("SHEX operand index at DWORD " + start + " exceeds 32 bits.");
    }
    const relative = representation >= 2;
    if (relative) at = readOperand(words, at, end, refs, depth + 1);
    indices.push({base, relative});
  }
  const space = OPERAND_SPACES.get(type);
  if (space) {
    if (indices.length !== (space === "b" ? 2 : 1)) malformed("SHEX " + space + "# operand at DWORD " + start + " has an invalid index count.");
    if (indices[0].base >= SPACE_LIMITS[space]) malformed("SHEX operand " + space + indices[0].base + " exceeds the SM5.0 register space.");
    refs.push({space, register: indices[0].base, dynamic: indices[0].relative, element: indices[1] ?? null});
  }
  return at;
}

function returnComponents(token) {
  return [0, 4, 8, 12].map(shift => (token >>> shift) & 0xf);
}
// One name when every declared component has the same type, else null.
function uniformReturn(token) {
  const codes = returnComponents(token), used = codes.filter(code => code !== 0 && code !== 9);
  const contiguous = codes.slice(0, used.length).every(code => code !== 0 && code !== 9);
  return used.length && contiguous && new Set(used).size === 1 ? RETURN_TYPES.get(used[0]) ?? null : null;
}

const DECLARATIONS = new Map([
  [88, {space: "t", kind: "typed", length: 4, flags: 0x7ff800}],
  [89, {space: "b", kind: "cbuffer", length: 4, flags: 0x800}],
  [90, {space: "s", kind: "sampler", length: 3, flags: 0x7800}],
  [156, {space: "u", kind: "typed", length: 4, flags: 0x3f800}],
  [157, {space: "u", kind: "raw", length: 3, flags: 0x30000}],
  [158, {space: "u", kind: "structured", length: 4, flags: 0x830000}],
  [161, {space: "t", kind: "raw", length: 3, flags: 0}],
  [162, {space: "t", kind: "structured", length: 4, flags: 0}]
]);

// Two independent flags: a rasterizer-ordered view is not an ordinary UAV.
function readUavFlags(token) {
  return {globallyCoherent: (token & 0x10000) !== 0, rasterizerOrdered: (token & 0x20000) !== 0};
}

function readDeclaration(words, at, length, blobAt) {
  const token = words[at], opcode = token & 0x7ff, shape = DECLARATIONS.get(opcode);
  const label = "SHEX declaration at DWORD " + at;
  if (token >>> 31 || length !== shape.length) malformed(label + " has an invalid length or modifier.");
  if (token & 0xfff800 & ~shape.flags) malformed(label + " sets reserved bits " + hex(token & 0xfff800 & ~shape.flags) + ".");
  const operandWords = shape.space === "b" ? 3 : 2;
  const refs = [];
  let reference;
  // dcl_constantbuffer cbN[size] uses the 2D index for the register count.
  if (readOperand(words, at + 1, at + length, refs) !== at + 1 + operandWords || refs.length !== 1 ||
      (reference = refs[0]).space !== shape.space || reference.dynamic || reference.element?.relative) {
    malformed(label + " does not name exactly one " + shape.space + "# register.");
  }
  const declaration = {space: shape.space, kind: shape.kind, register: reference.register, token, at: blobAt(at), dword: at};
  if (shape.kind === "cbuffer") {
    declaration.registerCount = reference.element.base;
    declaration.dynamicAccess = (token & 0x800) !== 0;
  } else if (shape.kind === "sampler") {
    const mode = (token >>> 11) & 0xf;
    Object.assign(declaration, {mode, modeName: ["default", "comparison", "mono"][mode] ?? null});
  } else if (shape.kind === "typed") {
    const dimension = (token >>> 11) & 0x1f, returnType = words[at + 3];
    const dimensionName = SHEX_DIMENSIONS.get(dimension);
    if (!dimensionName || dimension > 10) malformed(label + " has invalid resource dimension " + dimension + ".");
    if (returnType >>> 16 || returnComponents(returnType).some(code => code > 9)) malformed(label + " has an invalid return type token.");
    Object.assign(declaration, {dimension, dimensionName, returnType, returnTypeName: uniformReturn(returnType)});
    if (opcode === 88) declaration.sampleCount = (token >>> 16) & 0x7f;
    else Object.assign(declaration, readUavFlags(token));
  } else {
    declaration.dimensionName = shape.kind === "raw" ? "raw_buffer" : "structured_buffer";
    if (shape.space === "u") Object.assign(declaration, readUavFlags(token));
    if (opcode === 158) declaration.hasCounter = (token & 0x800000) !== 0;
    if (shape.kind === "structured") {
      declaration.stride = words[at + 3];
      if (declaration.stride === 0 || declaration.stride % 4) malformed(label + " has an invalid structure stride.");
    }
  }
  return declaration;
}

function readInstructionModifiers(words, at, end) {
  const modifiers = {dimension: null, stride: null, returnType: null, unsupported: null};
  let cursor = at + 1;
  for (let previous = words[at]; previous >>> 31;) {
    if (cursor >= end) malformed("SHEX instruction modifier is truncated at DWORD " + at + ".");
    previous = words[cursor++];
    const type = previous & 0x3f;
    if (type === 2) {
      if (modifiers.dimension !== null) malformed("Duplicate resource-dimension modifier at DWORD " + at + ".");
      modifiers.dimension = (previous >>> 6) & 0x1f;
      modifiers.stride = (previous >>> 11) & 0xfff;
    } else if (type === 3) {
      if (modifiers.returnType !== null) malformed("Duplicate return-type modifier at DWORD " + at + ".");
      modifiers.returnType = (previous >>> 6) & 0xffff;
    } else if (type !== 1) modifiers.unsupported = type;
  }
  return {modifiers, cursor};
}

function decodeShex(view, blob, chunk) {
  if (chunk.size < 8 || chunk.size % 4) malformed("SHEX chunk has an invalid size.");
  const start = blob.offset + chunk.offset + 8;
  const words = new Uint32Array(chunk.size / 4);
  for (let i = 0; i < words.length; i++) words[i] = view.getUint32(start + i * 4, true);
  if (words[1] !== words.length) malformed("SHEX declares " + words[1] + " DWORDs but contains " + words.length + ".");
  const blobAt = dword => chunk.offset + 8 + dword * 4;
  const declarations = [], usages = new Map(), pairings = new Map(), unsupported = [];
  const count = (map, key, create) => {
    const entry = map.get(key);
    if (entry) entry.count++; else map.set(key, {...create(), count: 1});
  };
  let last = null;
  for (let at = 2, length; at < words.length; at += length) {
    const token = words[at], opcode = token & 0x7ff;
    length = (token >>> 24) & 0x7f;
    if (opcode === 53) length = at + 1 < words.length ? words[at + 1] : 0;
    if (length < (opcode === 53 ? 2 : 1) || at + length > words.length) malformed("SHEX instruction at DWORD " + at + " has an invalid length.");
    last = opcode;
    if (opcode === 53 || isOtherDeclaration(opcode)) continue;
    if (DECLARATIONS.has(opcode)) { declarations.push(readDeclaration(words, at, length, blobAt)); continue; }
    if (isUnsupportedOpcode(opcode)) { unsupported.push({opcode, at: blobAt(at), dword: at}); continue; }
    const end = at + length, refs = [];
    let {modifiers, cursor} = readInstructionModifiers(words, at, end);
    if (modifiers.unsupported !== null) { unsupported.push({opcode, at: blobAt(at), dword: at}); continue; }
    while (cursor < end) cursor = readOperand(words, cursor, end, refs);
    const operation = OPERATIONS.get(opcode) ?? op("opcode " + opcode);
    const resources = refs.filter(ref => ref.space === "t" || ref.space === "u");
    const samplers = refs.filter(ref => ref.space === "s");
    // The opcode and its modifiers describe one resource; with several there
    // is no way to say which.
    if (resources.length > 1 || samplers.length > 1 || (operation.sampler && !(resources.length && samplers.length))) {
      malformed("SHEX " + operation.name + " at DWORD " + at + " has an invalid resource/sampler operand set.");
    }
    for (const ref of refs) {
      const isResource = resources.includes(ref);
      const {dimension, stride, returnType} = isResource ? modifiers : {dimension: null, stride: null, returnType: null};
      const key = [ref.space, ref.register, ref.dynamic, opcode, dimension, stride, returnType, ref.element?.base, ref.element?.relative].join();
      count(usages, key, () => ({
        space: ref.space, register: ref.register, dynamic: ref.dynamic, opcode, operation, element: ref.element,
        dimension, stride, returnType, at: blobAt(at), dword: at
      }));
    }
    if (resources.length && samplers.length) {
      const [resource] = resources, [sampler] = samplers;
      count(pairings, [resource.register, resource.dynamic, sampler.register, sampler.dynamic, operation.name].join(), () => ({
        resource: resource.space + resource.register, sampler: sampler.space + sampler.register,
        dynamic: resource.dynamic || sampler.dynamic, operation: operation.name, at: blobAt(at), dword: at
      }));
    }
  }
  if (last !== 62) malformed("SHEX program does not end with ret.");
  return {declarations, usages: [...usages.values()], pairings: [...pairings.values()], unsupported};
}

// --- comparison --------------------------------------------------------------

const rdefEvidence = (binding, field, value) => evidence("RDEF", binding.at, field, binding[field], value);
const declEvidence = (declaration, field, value) => ({...evidence("SHEX_DECLARATION", declaration.at, field, declaration[field], value), dword: declaration.dword});
const useEvidence = (usage, field, raw, value) => ({...evidence("SHEX_INSTRUCTION", usage.at, field, raw, value), dword: usage.dword});

function compareNames(check, left, right, both, ok = "Both sources name " + left + ".") {
  return left === right ? finding(check, AGREE, ok, both)
    : finding(check, CONTRADICT, "One source says " + left + ", the other says " + right + ".", both);
}

function compareTyped(binding, declaration) {
  const checks = [];
  const dimensions = [rdefEvidence(binding, "dimension", binding.dimensionName), declEvidence(declaration, "dimension", declaration.dimensionName)];
  checks.push(binding.dimensionName ? compareNames("dimension", binding.dimensionName, declaration.dimensionName, dimensions)
    : finding("dimension", UNKNOWN, "Reflection dimension code " + binding.dimension + " names no dimension.", dimensions));
  const returns = [rdefEvidence(binding, "returnType", binding.returnTypeName), declEvidence(declaration, "returnType", declaration.returnTypeName)];
  if (binding.returnType === 0) checks.push(finding("return-type", UNKNOWN, "Reflection carries no return type.", returns));
  else if (!COMPARABLE_RETURNS.has(binding.returnTypeName) || !COMPARABLE_RETURNS.has(declaration.returnTypeName)) {
    checks.push(finding("return-type", UNSUPPORTED, "Mixed, double or non-uniform component types are not compared.", returns));
  } else checks.push(compareNames("return-type", binding.returnTypeName, declaration.returnTypeName, returns));
  // Only multisampled resources give the field a sample-count meaning on both
  // sides, and 0 means the shader left it unspecified.
  if (declaration.sampleCount !== undefined && binding.dimensionName === declaration.dimensionName && MULTISAMPLED.includes(declaration.dimensionName)) {
    const samples = [rdefEvidence(binding, "sampleCount"), declEvidence(declaration, "sampleCount")];
    checks.push(binding.sampleCount === declaration.sampleCount ? finding("sample-count", AGREE, "Sample counts match.", samples)
      : binding.sampleCount === 0 || declaration.sampleCount === 0
        ? finding("sample-count", UNKNOWN, "One source leaves the sample count unspecified.", samples, true)
        : finding("sample-count", CONTRADICT, "Sample counts differ.", samples));
  }
  return checks;
}

// Packed byte size implied by a type descriptor, or null when not modelled.
function packedSize({className, baseTypeName, rows, columns, elements, members}) {
  if (members || !["bool", "int", "float", "uint"].includes(baseTypeName)) return null;
  if (!inRange(rows, 1, 4) || !inRange(columns, 1, 4)) return null;
  let size = null;
  if (className === "scalar" && rows === 1 && columns === 1) size = 4;
  if (className === "vector" && rows === 1) size = columns * 4;
  if (className === "matrix_rows") size = (rows - 1) * 16 + columns * 4;
  if (className === "matrix_columns") size = (columns - 1) * 16 + rows * 4;
  return size === null ? null : (Math.max(1, elements) - 1) * align16(size) + size;
}

function compareCbuffer(binding, declaration, reflection) {
  const records = reflection.cbuffers.filter(entry => entry.name === binding.name);
  const link = [rdefEvidence(binding, "name")];
  if (records.length !== 1) {
    return [finding("cbuffer-record", UNKNOWN, records.length + " RDEF constant-buffer records are named " + binding.name + "; exactly one is needed.",
      [...link, ...records.slice(0, 4).map(record => evidence("RDEF", record.at, "name", record.name))])];
  }
  const [record] = records, checks = [];
  const types = [evidence("RDEF", binding.at, "type", binding.type, binding.typeName), evidence("RDEF", record.at, "cbufferType", record.type, record.typeName)];
  checks.push(record.typeName ? compareNames("cbuffer-type", "cbuffer", record.typeName, types)
    : finding("cbuffer-type", UNSUPPORTED, "Unrecognised constant-buffer record type " + record.type + ".", types));

  const reflected = align16(record.size) / 16, declared = declaration.registerCount;
  const sizes = [evidence("RDEF", record.at, "size", record.size, reflected + " registers"), declEvidence(declaration, "registerCount", declared + " registers")];
  if (reflected === 0 || declared === 0 || reflected > MAX_CBUFFER_REGISTERS || declared > MAX_CBUFFER_REGISTERS) {
    checks.push(finding("cbuffer-size", UNSUPPORTED, "A constant-buffer size is zero or above " + MAX_CBUFFER_REGISTERS + " registers.", sizes));
  } else if (declared === reflected) checks.push(finding("cbuffer-size", AGREE, "Both sources give the same register count.", sizes));
  else if (declared < reflected) {
    checks.push(finding("cbuffer-size", UNKNOWN,
      "The declaration is smaller than the reflected buffer. A compiler may trim unread trailing registers; this blob cannot prove that it did.", sizes, true));
  } else checks.push(finding("cbuffer-size", CONTRADICT, "The declaration covers registers beyond the reflected buffer.", sizes));

  const wrong = [], unmodelled = [];
  for (const variable of record.variables) {
    const size = packedSize(variable);
    if (size === null) unmodelled.push(variable); else if (size !== variable.size) wrong.push([variable, size]);
  }
  const describe = (variable, size) => evidence("RDEF", variable.typeAt, "variableType",
    [variable.classCode, variable.baseType, variable.rows, variable.columns, variable.elements, variable.members],
    variable.name + ": " + variable.size + " bytes recorded" + (size === undefined ? "" : ", type implies " + size));
  if (wrong.length) checks.push(finding("variable-types", CONTRADICT, wrong.length + " variable(s) have a size their type descriptor cannot have.", wrong.slice(0, 8).map(entry => describe(...entry))));
  if (unmodelled.length) checks.push(finding("variable-types", UNSUPPORTED, unmodelled.length + " variable(s) have a type whose packing is not modelled.", unmodelled.slice(0, 8).map(entry => describe(entry))));
  if (!wrong.length && !unmodelled.length && record.variables.length) checks.push(finding("variable-types", AGREE, "Every variable size matches its type descriptor.", [evidence("RDEF", record.at, "variables", record.variables.length)]));
  const sorted = [...record.variables].sort((a, b) => a.offset - b.offset);
  const names = new Set(record.variables.map(variable => variable.name));
  if (names.size !== sorted.length || sorted.some((variable, i) => i && variable.offset < sorted[i - 1].offset + sorted[i - 1].size)) {
    checks.push(finding("variable-layout", UNKNOWN, "Variables are duplicated or overlap.", [evidence("RDEF", record.at, "variables", record.variables.length)]));
  }
  return checks;
}

function compareReflection(binding, declaration, reflection) {
  const kind = INPUT_TYPES.get(binding.type).kind;
  const classes = [rdefEvidence(binding, "type", binding.typeName), declEvidence(declaration, "kind")];
  const checks = [];
  if (binding.flags & ~KNOWN_FLAGS) {
    checks.push(finding("flags", UNKNOWN, "Reflection sets flag bits outside D3D_SHADER_INPUT_FLAGS.", [rdefEvidence(binding, "flags", hex(binding.flags))]));
  }
  if (kind === null) return [...checks, finding("class", UNSUPPORTED, "The declaration form of a " + binding.typeName + " is not verified.", classes)];
  checks.push(compareNames("class", kind, declaration.kind, classes, "Both sources describe a " + kind + " binding."));
  if (kind !== declaration.kind) return checks;
  if (kind === "cbuffer") return [...checks, ...compareCbuffer(binding, declaration, reflection)];
  if (kind === "typed") return [...checks, ...compareTyped(binding, declaration)];
  if (kind === "sampler") {
    const modes = [rdefEvidence(binding, "flags", binding.comparison ? "comparison" : "default"), declEvidence(declaration, "mode", declaration.modeName)];
    checks.push(["default", "comparison"].includes(declaration.modeName)
      ? compareNames("sampler-mode", binding.comparison ? "comparison" : "default", declaration.modeName, modes)
      : finding("sampler-mode", UNSUPPORTED, "Sampler mode " + declaration.mode + " has no reflection equivalent here.", modes));
  } else if (!["buffer", "raw_buffer"].includes(binding.dimensionName)) {
    checks.push(finding("dimension", UNKNOWN, "A " + kind + " buffer is reflected with dimension code " + binding.dimension + ".", [rdefEvidence(binding, "dimension", binding.dimensionName)]));
  }
  return checks;
}

function compareUsage(usage, declaration) {
  const {operation} = usage, checks = [];
  if (usage.space === "b") {
    const both = [useEvidence(usage, "element", usage.element.base), declEvidence(declaration, "registerCount")];
    if (usage.element.relative) checks.push(finding("usage-extent", UNKNOWN, "A relative constant-buffer index has no static upper bound.", both, true));
    else checks.push(usage.element.base < declaration.registerCount ? finding("usage-extent", AGREE, "The read is inside the declaration.", both)
      : finding("usage-extent", CONTRADICT, "The read is outside the declared registers.", both));
    return checks;
  }
  if (usage.space === "s") {
    if (!operation.sampler) return checks;
    const both = [useEvidence(usage, "opcode", usage.opcode, operation.name), declEvidence(declaration, "mode", declaration.modeName)];
    if (operation.sampler === declaration.modeName) checks.push(finding("usage-sampler-mode", AGREE, operation.name + " matches the declared mode.", both));
    else if (operation.sampler === "comparison" && declaration.modeName === "default") {
      checks.push(finding("usage-sampler-mode", CONTRADICT, operation.name + " needs a comparison sampler.", both));
    } else checks.push(finding("usage-sampler-mode", UNKNOWN, "Whether " + operation.name + " may use a " + (declaration.modeName ?? "reserved-mode") + " sampler is not proven here.", both, true));
    return checks;
  }
  const declaredDimension = declEvidence(declaration, "dimension", declaration.dimensionName);
  if (operation.dimensions && !operation.dimensions.includes(declaration.dimensionName)) {
    checks.push(finding("usage-operation", CONTRADICT, operation.name + " cannot read a " + declaration.dimensionName + ".",
      [useEvidence(usage, "opcode", usage.opcode, operation.name), declaredDimension]));
  }
  if (usage.dimension !== null) {
    const name = SHEX_DIMENSIONS.get(usage.dimension) ?? null;
    const both = [useEvidence(usage, "dimension", usage.dimension, name), declaredDimension];
    checks.push(name ? compareNames("usage-dimension", name, declaration.dimensionName, both)
      : finding("usage-dimension", UNKNOWN, "The instruction dimension code names no dimension.", both));
    if (name === "structured_buffer" && declaration.kind === "structured") {
      checks.push(compareNames("usage-stride", usage.stride, declaration.stride, [useEvidence(usage, "stride", usage.stride), declEvidence(declaration, "stride")]));
    }
  }
  if (usage.returnType !== null && declaration.kind === "typed") {
    const name = uniformReturn(usage.returnType);
    const both = [useEvidence(usage, "returnType", usage.returnType, name), declEvidence(declaration, "returnType", declaration.returnTypeName)];
    checks.push(COMPARABLE_RETURNS.has(name) && COMPARABLE_RETURNS.has(declaration.returnTypeName)
      ? compareNames("usage-return-type", name, declaration.returnTypeName, both)
      : finding("usage-return-type", UNSUPPORTED, "Mixed, double or non-uniform component types are not compared.", both));
  }
  return checks;
}

const signatureOf = (entry, ignored) => JSON.stringify(entry, (key, value) => ignored.includes(key) ? undefined : value);

function auditRegister({space, register, stage, bindings, declarations, usages, dynamicUsages, reflection, reflectionState, bindingsComplete, usageComplete}) {
  const label = space + register, checks = [];
  const result = compared => {
    return {
      key: stage + ":" + label, stage, space, register, ...verdict(worst(checks.map(check => check.conditionalStatus))), compared,
      sources: {reflection: bindings.length, declaration: declarations.length, instruction: usages.reduce((sum, usage) => sum + usage.count, 0)},
      reflection: bindings, declarations,
      usage: usages.map(({operation, ...usage}) => ({...usage, operation: operation.name})), checks
    };
  };
  if (space === "u") {
    checks.push(finding("uav", UNSUPPORTED, "UAV bindings are not audited; " + label + " was not compared."));
    return result(false);
  }
  const names = bindings.slice(0, 4).map(binding => rdefEvidence(binding, "name"));
  const declared = declarations.slice(0, 4).map(declaration => declEvidence(declaration, "token", hex(declaration.token)));
  let binding = null, declaration = null;
  if (bindings.length > 1) {
    const same = new Set(bindings.map(entry => signatureOf(entry, ["at"]))).size === 1;
    checks.push(finding("reflection-unique", same ? UNKNOWN : CONTRADICT, bindings.length + (same ? " identical" : " conflicting") + " reflection records cover " + label + ".", names));
  } else binding = bindings[0] ?? null;
  if (declarations.length > 1) {
    const same = new Set(declarations.map(entry => signatureOf(entry, ["at", "dword"]))).size === 1;
    checks.push(finding("declaration-unique", same ? UNKNOWN : CONTRADICT, declarations.length + (same ? " identical" : " conflicting") + " declarations of " + label + ".", declared));
  } else declaration = declarations[0] ?? null;

  if (declarations.length && !bindings.length) {
    if (reflectionState === "absent") checks.push(finding("presence", SINGLE_SOURCE, "The blob has no RDEF chunk; only SHEX describes " + label + ".", declared));
    else if (reflectionState !== "trusted") checks.push(finding("presence", UNKNOWN, "Reflection is unusable, so " + label + " cannot be compared.", declared));
    else if (!bindingsComplete) checks.push(finding("presence", UNKNOWN, "Reflection has records of an unsupported form that might cover " + label + ".", declared));
    else checks.push(finding("presence", UNKNOWN, label + " is declared, but RDEF lists no binding there. Whether a compiler may omit it is not proven.", declared, true));
  } else if (bindings.length && !declarations.length) {
    checks.push(finding("presence", SINGLE_SOURCE, "Only reflection lists " + label + ". An unused or stripped resource looks the same.", names, true));
  } else if (binding && declaration) {
    checks.push(finding("presence", AGREE, "Reflection and declaration both list " + label + ".", [...names, ...declared]));
    checks.push(...compareReflection(binding, declaration, reflection));
  }
  if (binding) {
    const aliases = reflection.bindings.filter(entry => entry !== binding && entry.space === space && entry.name === binding.name);
    if (aliases.length) {
      checks.push(finding("name-unique", UNKNOWN, binding.name + " is also bound at " + aliases.slice(0, 4).map(entry => space + entry.bindPoint).join(", ") + "; the name does not identify one register.",
        [...names, ...aliases.slice(0, 4).map(entry => rdefEvidence(entry, "bindPoint", space + entry.bindPoint))]));
    }
  }
  if (usages.length && !declarations.length) {
    checks.push(finding("usage-declared", CONTRADICT, "Instructions use " + label + " without a declaration.",
      usages.slice(0, 4).map(usage => useEvidence(usage, "opcode", usage.opcode, usage.operation.name))));
  }
  if (binding?.unused && usages.length) {
    checks.push(finding("unused-flag", UNKNOWN, label + " is used, but reflection sets D3D_SIF_UNUSED.", [rdefEvidence(binding, "flags", hex(binding.flags))], true));
  }
  if (declaration) for (const usage of usages) checks.push(...compareUsage(usage, declaration));
  if (dynamicUsages.length) {
    checks.push(finding("usage-dynamic", UNKNOWN, "A relative " + space + "# index may or may not select " + label + ".",
      dynamicUsages.slice(0, 4).map(usage => useEvidence(usage, "register", usage.register, space + "[" + usage.register + " + relative]")), true));
  }
  if (!usageComplete) checks.push(finding("usage-complete", UNSUPPORTED, "Some instructions were not decoded and may use " + label + "."));
  return result(Boolean(binding && declaration && INPUT_TYPES.get(binding.type).kind));
}

// --- entry points --------------------------------------------------------------

function viewOf(input) {
  if (input instanceof ArrayBuffer) return new DataView(input);
  if (ArrayBuffer.isView(input)) return new DataView(input.buffer, input.byteOffset, input.byteLength);
  throw new TypeError("Expected DXBC bytes (ArrayBuffer or typed array).");
}
// The container checks both entry points share; throws on anything malformed.
function openBlob(view) {
  if (view.byteLength > MAX_BLOB_BYTES) malformed("Blob exceeds the audit size limit.");
  const parsed = parseDxbcBlob(view, 0, view.byteLength, 0);
  if (parsed.size !== view.byteLength) malformed("Blob has " + (view.byteLength - parsed.size) + " trailing bytes.");
  const seen = new Set();
  for (const {type} of parsed.chunks) {
    if (seen.has(type)) malformed("Duplicate " + type + " chunk.");
    seen.add(type);
  }
  if (seen.has("SHEX") && seen.has("SHDR")) malformed("Both SHEX and SHDR chunks are present.");
  return parsed;
}
function checkStage(stage) {
  if (stage !== null && !STAGES.includes(stage)) throw new TypeError("Unknown shader stage " + String(stage) + ".");
}

/**
 * Audits one DXBC blob. Bad bytes never throw: they give status UNKNOWN with
 * the reason in `errors`. `status` is never AGREE or CONTRADICT while the
 * layout is unverified; read `conditionalStatus` for the assumed-layout
 * result. `stage` is the stage the caller expects, if any.
 */
export function auditShaderBindings(input, {stage: expected = null} = {}) {
  checkStage(expected);
  const view = viewOf(input);
  const report = {
    ...verdict(UNKNOWN), layoutAuthority: LAYOUT_AUTHORITY, authorityPrerequisite: AUTHORITY_PREREQUISITE, basis: "static metadata comparison; not runtime parity", stage: null, shaderModel: null,
    errors: [], program: [], reflection: null, registers: [], pairings: []
  };
  const attempt = (label, run) => {
    try { return run(); } catch (error) {
      report.errors.push(label + ": " + error.message);
      report.program.push(finding(label.toLowerCase() + "-readable", UNKNOWN, error.message));
      return null;
    }
  };
  const finish = () => {
    return Object.assign(report, verdict(worst([...report.program, ...report.registers].map(entry => entry.conditionalStatus))));
  };

  const blob = attempt("DXBC", () => openBlob(view));
  if (!blob) return finish();
  const chunk = type => blob.chunks.find(entry => entry.type === type);
  for (const error of blob.programErrors) {
    if (/^(ISGN|OSGN):/.test(error)) attempt(error.slice(0, 4), () => malformed(error.slice(6)));
  }
  const shexChunk = chunk("SHEX");
  if (!shexChunk) {
    report.program.push(finding("shex-readable", UNSUPPORTED, "The blob has no SM5 SHEX chunk."));
    return finish();
  }
  report.stage = blob.stage;
  report.shaderModel = blob.shaderModel;
  const version = evidence("SHEX", shexChunk.offset + 8, "version", blob.shexToken, blob.stageLabel);
  if (!AUDITED_STAGES.includes(blob.stage) || (blob.shexToken & 0xffff) !== 0x50) {
    report.program.push(finding("shader-model", UNSUPPORTED, "Only SM5.0 vertex and pixel programs are audited.", [version]));
    return finish();
  }
  if (expected !== null) report.program.push(compareNames("expected-stage", expected, blob.stage, [evidence("CALLER", null, "stage", expected), version]));
  const shex = attempt("SHEX", () => decodeShex(view, blob, shexChunk));

  const rdefChunk = chunk("RDEF");
  let reflectionState = "absent", reflection = null;
  if (rdefChunk) {
    reflectionState = "unusable";
    reflection = attempt("RDEF", () => decodeRdef(view, blob, rdefChunk));
    report.reflection = reflection;
    if (reflection) {
      const stage = RDEF_STAGES.get(reflection.target >>> 16) ?? null, model = reflection.target & 0xffff;
      const both = [evidence("RDEF", reflection.targetAt, "target", reflection.target, (stage ?? "unknown stage") + " " + (model >>> 8) + "." + (model & 0xff)), version];
      if (stage === null) report.program.push(finding("stage", UNKNOWN, "The RDEF target names no known stage.", both));
      else if (stage !== blob.stage || model !== 0x500) report.program.push(finding("stage", CONTRADICT, "RDEF and SHEX describe different targets; reflection is not attributed to this program.", both));
      else {
        report.program.push(finding("stage", AGREE, "RDEF and SHEX describe the same target.", both));
        reflectionState = "trusted";
      }
    }
  } else report.program.push(finding("rdef-present", SINGLE_SOURCE, "The blob has no RDEF chunk."));
  if (!shex) return finish();

  // Reflection counts as evidence only when it is readable and names this stage.
  const trusted = reflectionState === "trusted" ? reflection : null;
  let bindingsComplete = true;
  const slots = new Map();
  const slot = (space, register) => {
    const key = space + register;
    if (!slots.has(key)) slots.set(key, {space, register, bindings: [], declarations: [], usages: []});
    return slots.get(key);
  };
  for (const binding of trusted?.bindings ?? []) {
    if (!binding.space || binding.bindCount === 0 || (binding.space === "b" && binding.bindCount > 1)) {
      bindingsComplete = false;
      report.program.push(finding("binding-form", UNSUPPORTED, binding.name + " has an unsupported type or register range.",
        [rdefEvidence(binding, "type", binding.typeName), rdefEvidence(binding, "bindCount")]));
      continue;
    }
    for (let i = 0; i < binding.bindCount; i++) slot(binding.space, binding.bindPoint + i).bindings.push(binding);
  }
  for (const record of trusted?.cbuffers ?? []) {
    if (!trusted.bindings.some(binding => binding.name === record.name)) {
      report.program.push(finding("cbuffer-bound", SINGLE_SOURCE, "Constant-buffer record " + record.name + " has no binding record.", [evidence("RDEF", record.at, "name", record.name)]));
    }
  }
  for (const declaration of shex.declarations) slot(declaration.space, declaration.register).declarations.push(declaration);
  const dynamic = shex.usages.filter(usage => usage.dynamic);
  for (const usage of shex.usages) if (!usage.dynamic) slot(usage.space, usage.register).usages.push(usage);
  for (const usage of dynamic) {
    report.program.push(finding("dynamic-index", usage.space === "u" ? UNSUPPORTED : UNKNOWN, "A relative " + usage.space + "# index cannot be resolved statically.",
      [useEvidence(usage, "register", usage.register, usage.operation.name)], true));
  }
  if (shex.unsupported.length) {
    report.program.push(finding("instructions", UNSUPPORTED, shex.unsupported.length + " instruction(s) are outside the decoder.",
      shex.unsupported.slice(0, 8).map(entry => ({...evidence("SHEX_INSTRUCTION", entry.at, "opcode", entry.opcode), dword: entry.dword}))));
  }
  const order = "btsu";
  report.registers = [...slots.values()]
    .sort((a, b) => order.indexOf(a.space) - order.indexOf(b.space) || a.register - b.register)
    .map(entry => auditRegister({
      ...entry, stage: blob.stage, reflection: trusted, reflectionState, bindingsComplete,
      dynamicUsages: dynamic.filter(usage => usage.space === entry.space && usage.register <= entry.register),
      usageComplete: shex.unsupported.length === 0
    }));
  if (!report.registers.some(entry => entry.compared)) {
    report.program.push(finding("registers-compared", UNKNOWN, "No register had both a reflection record and a declaration to compare."));
  }
  // Only instructions pair a resource with a sampler; RDEF has no such record,
  // so a pairing is never "agreed" and never inferred from names.
  report.pairings = shex.pairings.map(pairing => ({
    ...pairing, stage: blob.stage, ...verdict(pairing.dynamic ? UNKNOWN : SINGLE_SOURCE)
  }));
  return finish();
}

/**
 * Lists what the decoder reads from one SM5.0 vertex, pixel or compute blob,
 * without comparing anything. It exists so that layouts the audit declines
 * (compute programs, every UAV form) can be checked against an independent
 * compiler. It never returns AGREE or CONTRADICT: `status` is UNSUPPORTED where
 * the audit declines the stage and UNKNOWN otherwise. Any error, including
 * RDEF and SHEX naming different targets, leaves every list empty.
 */
export function describeShaderBindings(input) {
  const view = viewOf(input);
  const report = {
    status: UNSUPPORTED, layoutAuthority: LAYOUT_AUTHORITY, basis: "decoded fields only; nothing was compared",
    stage: null, shaderModel: null, errors: [], bindings: [], cbuffers: [], declarations: [], usages: [], pairings: [], unsupported: []
  };
  try {
    const blob = openBlob(view);
    const chunk = type => blob.chunks.find(entry => entry.type === type);
    if (!chunk("SHEX") || !chunk("RDEF")) malformed("Both an RDEF and a SHEX chunk are needed.");
    if (![...AUDITED_STAGES, "cs"].includes(blob.stage) || (blob.shexToken & 0xffff) !== 0x50) malformed("Only SM5.0 vertex, pixel and compute programs are described.");
    const reflection = decodeRdef(view, blob, chunk("RDEF")), shex = decodeShex(view, blob, chunk("SHEX"));
    if (RDEF_STAGES.get(reflection.target >>> 16) !== blob.stage || (reflection.target & 0xffff) !== 0x500) malformed("RDEF and SHEX describe different targets.");
    return Object.assign(report, {
      status: AUDITED_STAGES.includes(blob.stage) ? UNKNOWN : UNSUPPORTED, stage: blob.stage, shaderModel: blob.shaderModel,
      bindings: reflection.bindings, cbuffers: reflection.cbuffers, declarations: shex.declarations,
      usages: shex.usages.map(({operation, ...usage}) => ({...usage, operation: operation.name})),
      pairings: shex.pairings, unsupported: shex.unsupported
    });
  } catch (error) {
    report.errors.push(error.message);
    return report;
  }
}

/**
 * Audits several stages. Register spaces are per stage, so vs:t0 and ps:t0 are
 * never compared; a stage listed twice is ambiguous and is reported as such.
 */
export function auditShaderStages(entries) {
  if (!Array.isArray(entries) || !entries.length) throw new TypeError("Expected a non-empty list of {stage, bytes}.");
  const stages = entries.map(({stage = null, bytes}) => auditShaderBindings(bytes, {stage}));
  const program = [];
  for (const stage of STAGES) {
    const count = stages.filter((report, i) => (entries[i].stage ?? report.stage) === stage).length;
    if (count > 1) program.push(finding("stage-unique", UNKNOWN, count + " programs claim stage " + stage + "."));
  }
  return {...verdict(worst([...stages, ...program].map(entry => entry.conditionalStatus))), layoutAuthority: LAYOUT_AUTHORITY,
    authorityPrerequisite: AUTHORITY_PREREQUISITE, basis: "static metadata comparison; not runtime parity", program, stages};
}
