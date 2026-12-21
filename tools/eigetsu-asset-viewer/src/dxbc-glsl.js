// SPDX-License-Identifier: GPL-3.0-only
// Minimal, typed DXBC (SM5) -> GLSL ES 3.00 translator for the P0 and P1
// shader subsets, plus stage linkage and the D3D -> WebGL clip-space
// conversion.
//
// Scope is exactly the P0 and P1 pairs (Verified against the real blobs; see
// verification/shader-execution-groundwork-2026-12-20.md,
// shader-s0-native-harness-2026-12-21.md and
// shader-s2-matrix-probe-2026-12-21.md):
//   P0 VS: dcl_globalFlags, dcl_input vN, dcl_output_siv oN, position,
//          mov oN.xyzw, vM.<swizzle> | l(...), ret
//   P0 PS: dcl_globalFlags, dcl_output oN, mov oN.xyzw, l(...), ret
//   P1 VS: the P0 declarations plus dcl_constantbuffer b0 and dcl_temps N,
//          then a straight-line chain over temp and constant-buffer
//          registers ending in the SV_Position output:
//            mul dst, a, b | mad dst, a, b, c | add dst, a, b
//          where dst is a temp or the position output and a/b/c are input,
//          temp, constant-buffer or immediate32 sources (all .xyzw).
//   P1 PS: the P0 PS shape (the real P1 partner writes a constant colour).
// Everything outside it throws with the opcode or operand at fault; the
// translator never guesses an approximation. No game bytes are embedded here.
//
// Instruction and operand encodings used below are the forms observed in the
// real P0/P1 SHEX chunks (Verified from the bytes, cross-checked against the
// Microsoft disassembler in the groundwork and S2 reports):
//   instruction token: opcode bits 0-10, DWORD length bits 24-30
//   register operand:  2 DWORDs {token, register index}; constant-buffer
//                      sources add a leading index DWORD (3 DWORDs, the
//                      first always 0 in the P1 shader)
//   immediate operand: 1 token + one DWORD per destination component
//   operand token:     register type bits 12-15 (values match the D3D SB
//                      enum where exercised: 0 temp, 1 input, 2 output,
//                      4 immediate32, 8 constant buffer); component
//                      selection bits 4-11 (write mask on declarations and
//                      destinations, swizzle on sources; 0xE4 is .xyzw);
//                      low nibble 2 for mask mode, 6 for swizzle mode.
// Forms beyond these (relative addressing, modifiers, another selection
// mode, partial destination masks) throw instead of being reinterpreted.
//
// Constant buffers (RDEF; Verified from the P1 shader's bytes, layout
// matching the 2026-12-20 survey notes):
//   header 28 bytes {cbufferCount, cbufferOffset, resourceCount,
//     resourceOffset, version, flags, creatorOffset}
//   cbuffer record 24 bytes {nameOffset, variableCount, variableOffset,
//     size, flags, type}
//   variable record 40 bytes {nameOffset, startOffset, size, flags,
//     typeOffset, defaultOffset, startTexture, textureSize, startSampler,
//     samplerSize}
//   type descriptor 20 bytes {u16 class, u16 type, u16 rows, u16 columns,
//     u16 elements, u16 members, u32 memberOffset, u32 nameOffset}
// Only float scalars, vectors and 4x4 matrices are declared; arrays,
// structs and other base types throw. Each variable becomes one GLSL uniform
// (not a std140 block): D3D packs variables tightly into 16-byte registers
// and std140 would re-pad them, so individual uniforms keep the reflected
// offset/size exact and let the caller upload each variable unchanged.
//
// The mW2P matrix convention (Verified natively by the S2 probe: assignment
// fixture c0=(2,1,0,3), c1=(0,3,1,5), c2=(1,0,4,7), c3=(0,0,0,1) and
// v0=(1,2,3,1) measured clip (5,7,14,35) with z_ndc 0.4):
//   RDEF reflects mW2P as MATRIX_ROWS, so cbuffer registers c0..c3 are the
//   ROWS of the HLSL matrix M, and the shader consumes them weighted by the
//   position components: out = x*c0 + y*c1 + z*c2 + w*c3 = p * M (the HLSL
//   row-vector product). The dot-product form M * p = (7,14,20,1) is
//   refuted. This translator emits the weighted terms literally and declares
//   the GLSL mat4 so that its COLUMNS are the four cbuffer registers:
//   mW2P[j] is cb0[j]. A GLSL mat4 stores columns, so M_gl = M^T and
//     M_gl * p (GLSL column-vector product) = M^T * p = p * M (weighted)
//     p * M_gl (GLSL row-vector product)    = M * p        (dot form)
//   i.e. the weighted form is "p * M" in HLSL/row-vector notation but
//   "M_gl * p" in GLSL; the emitted register-wise sum is literally both. The
//   register data uploads as uniformMatrix4fv(location, false,
//   [c0, c1, c2, c3]) - the natural, transpose-free upload - and a viewer
//   matrix P (column-vector convention) binds directly, because the
//   registers then hold P's columns.
//
// Coordinate conversion (Verified by the S0 native reference): D3D clip
// depth is z in [0, w] while GL clips z in [-w, w], so the position output is
// converted exactly once as z_GL = 2 * z_D3D - w. Y is NOT flipped: D3D's
// y-down framebuffer is a viewport convention, not a different clip-space
// range, so a comparison harness normalises row order instead.

import {parseDxbcBlob} from "./dxbc.js";

// SM5 opcode numbers. Verified from the real P0/P1 blobs where used:
// add 0, mad 50, mov 54, mul 56, ret 62, dcl_constantbuffer 89, dcl_input 95,
// dcl_output 101, dcl_output_siv 103, dcl_temps 104, dcl_globalFlags 106.
// add is opcode 0: the S2 shader B ends with
// "add o0.xyzw, r0.xyzw, cb0[3].xyzw" encoded as opcode 0 (Verified).
const OPCODE = Object.freeze({
  ADD: 0,
  MAD: 50,
  MOV: 54,
  MUL: 56,
  RET: 62,
  DCL_CONSTANT_BUFFER: 89,
  DCL_INPUT: 95,
  DCL_OUTPUT: 101,
  DCL_OUTPUT_SIV: 103,
  DCL_TEMPS: 104,
  DCL_GLOBAL_FLAGS: 106
});

// Operand register types (bits 12-15 of the operand token).
const REGISTER = Object.freeze({
  TEMP: 0, INPUT: 1, OUTPUT: 2, IMMEDIATE32: 4, SAMPLER: 6, CONSTANT_BUFFER: 8
});
const REGISTER_LABELS = new Map([
  [0, "temp"], [1, "input"], [2, "output"], [4, "immediate32"],
  [6, "sampler"], [8, "constant buffer"]
]);

// Component-selection modes in the operand token's low nibble.
const SELECTION = Object.freeze({MASK: 2, SWIZZLE: 6});
const FULL_MASK = 0xf;
// D3D_NAME value carried by ISGN/OSGN for SV_Position.
const SYSTEM_VALUE_POSITION = 1;

// Bounds for hostile or corrupt blobs; the real P1 shader is far below them.
const MAX_RDEF_CBUFFERS = 256;
const MAX_RDEF_VARIABLES = 65536;
const MAX_NAME_LENGTH = 256;
const MAX_CBUFFER_REGISTERS = 4096;
const MAX_TEMP_REGISTERS = 4096;

// D3D_SVC and D3D_SVT values from the RDEF type descriptor. The class is kept
// explicit (MATRIX_ROWS vs MATRIX_COLUMNS) because it decides how the stored
// registers relate to the mathematical matrix.
const VARIABLE_CLASSES = new Map([
  [0, "SCALAR"], [1, "VECTOR"], [2, "MATRIX_ROWS"], [3, "MATRIX_COLUMNS"],
  [4, "OBJECT"], [5, "STRUCT"], [6, "INTERFACE_CLASS"], [7, "INTERFACE_POINTER"]
]);
const VARIABLE_TYPES = new Map([
  [0, "void"], [1, "bool"], [2, "int"], [3, "float"], [4, "string"], [19, "uint"]
]);

// GLSL ES 3.00 keywords and reserved words that a sanitised D3D name must not
// collide with. Prefixed with "_" when hit.
const GLSL_KEYWORDS = new Set([
  "attribute", "const", "uniform", "varying", "layout", "centroid", "flat",
  "smooth", "noperspective", "break", "continue", "do", "for", "while",
  "switch", "case", "default", "if", "else", "in", "out", "inout", "float",
  "int", "void", "bool", "true", "false", "invariant", "discard", "return",
  "mat2", "mat3", "mat4", "mat2x2", "mat2x3", "mat2x4", "mat3x2", "mat3x3",
  "mat3x4", "mat4x2", "mat4x3", "mat4x4", "vec2", "vec3", "vec4", "ivec2",
  "ivec3", "ivec4", "bvec2", "bvec3", "bvec4", "uint", "uvec2", "uvec3",
  "uvec4", "lowp", "mediump", "highp", "precision", "sampler2D",
  "samplerCube", "sampler3D", "sampler2DArray", "struct", "main",
  "asm", "class", "union", "enum", "typedef", "template", "this", "resource",
  "goto", "inline", "noinline", "public", "static", "extern", "external", "interface",
  "long", "short", "double", "half", "fixed", "unsigned", "superp", "input", "output",
  "hvec2", "hvec3", "hvec4", "dvec2", "dvec3", "dvec4", "filter", "sizeof", "cast",
  "namespace", "using", "common", "partition", "active", "subroutine", "patch",
  "sample", "buffer", "shared", "coherent", "volatile", "restrict", "readonly", "writeonly",
  "sampler1D", "sampler1DShadow", "sampler2DShadow", "samplerCubeShadow", "sampler2DArrayShadow",
  "isampler2D", "isampler3D", "isamplerCube", "isampler2DArray", "usampler2D", "usampler3D",
  "usamplerCube", "usampler2DArray", "atomic_uint", "image2D", "iimage2D", "uimage2D"
]);

function fail(message) {
  throw new Error("DXBC-GLSL: " + message);
}
function hex8(value) {
  return "0x" + (value >>> 0).toString(16).padStart(8, "0");
}
function registerLabel(type) {
  return REGISTER_LABELS.get(type) ?? "type " + type;
}
function viewOf(input) {
  if (input instanceof ArrayBuffer) return new DataView(input);
  if (ArrayBuffer.isView(input)) return new DataView(input.buffer, input.byteOffset, input.byteLength);
  fail("expected DXBC bytes (ArrayBuffer or typed array).");
}
function readDwords(view, start, count) {
  const words = new Array(count);
  for (let i = 0; i < count; i++) words[i] = view.getUint32(start + i * 4, true);
  return words;
}
function popcount(value) {
  let count = 0;
  for (let bits = value >>> 0; bits; bits >>>= 1) count += bits & 1;
  return count;
}
function maskBits(text) {
  let bits = 0;
  for (const character of text ?? "") {
    const index = "xyzw".indexOf(character);
    if (index >= 0) bits |= 1 << index;
  }
  return bits;
}
function swizzleText(selection) {
  let text = "";
  for (let i = 0; i < 4; i++) text += "xyzw"[(selection >>> (i * 2)) & 3];
  return text;
}
function swizzleSuffix(selection) {
  return selection === 0xe4 ? "" : "." + swizzleText(selection);
}
// NUL-terminated printable ASCII at an absolute offset, bounded by `end`.
// A missing or non-printable byte ends the string; the read never leaves
// [at, end), so a corrupt offset yields "" instead of an out-of-bounds read.
function readAsciiName(view, at, end) {
  if (!Number.isSafeInteger(at) || at < 0 || at >= end) return "";
  const stop = Math.min(end, at + MAX_NAME_LENGTH);
  let text = "";
  for (let i = at; i < stop; i++) {
    const byte = view.getUint8(i);
    if (byte === 0) break;
    if (byte < 0x20 || byte > 0x7e) return text;
    text += String.fromCharCode(byte);
  }
  return text;
}

// A register operand: {token, index}. The token must be exactly the plain form
// the subset uses - an expected register type, mask or swizzle selection, and
// no relative-addressing or modifier bits in the upper half.
// indexDwords is 1 for ordinary registers and for dcl_constantbuffer's bind
// point, 2 for constant-buffer sources: SM5 encodes those as (leading index,
// register) and every P1 read is (0, register) - Verified against the
// Microsoft disassembler output (cb0[0..3]).
function readRegister(words, at, {types, mode, role, indexDwords = 1}) {
  if (at + indexDwords >= words.length) fail("truncated register operand in " + role + ".");
  const expected = Array.isArray(types) ? types : [types];
  const token = words[at];
  const index = words[at + indexDwords];
  if (indexDwords === 2 && words[at + 1] !== 0) {
    fail("unsupported relative constant-buffer operand in " + role + ": the first index DWORD is " + hex8(words[at + 1]) + ", expected 0.");
  }
  const actualType = (token >>> 12) & 0xf;
  if (!expected.includes(actualType)) {
    fail("unsupported " + registerLabel(actualType) + " operand in " + role +
      ": the subset expects " + expected.map(registerLabel).join(" or ") + ".");
  }
  const actualMode = token & 0xf;
  if (actualMode !== mode) {
    fail("unsupported operand encoding (selection mode " + hex8(actualMode) + ") in " + role + ".");
  }
  const expectedHigh = actualType === REGISTER.CONSTANT_BUFFER ? 0x0020 : actualType === REGISTER.IMMEDIATE32 ? 0x0000 : 0x0010;
  if ((token >>> 16) !== expectedHigh) {
    fail("unsupported operand token " + hex8(token) + " in " + role + ": unexpected upper bits (relative addressing or modifiers).");
  }
  const selection = (token >>> 4) & 0xff;
  if (mode === SELECTION.MASK && (selection & 0xf0)) {
    fail("unsupported operand token " + hex8(token) + " in " + role + ": write mask exceeds xyzw.");
  }
  return {type: actualType, index, selection, size: 1 + indexDwords};
}

// An immediate32 operand: the plain mask token followed by one DWORD per
// destination component.
function readImmediate(words, at, components) {
  if (at >= words.length) fail("truncated immediate operand.");
  if (words[at] !== 0x00004002) {
    fail("unsupported immediate operand token " + hex8(words[at]) +
      ": the subset accepts only the plain mask form.");
  }
  if (at + 1 + components > words.length) fail("truncated immediate operand.");
  return {values: words.slice(at + 1, at + 1 + components), size: 1 + components};
}

// Any readable source: input, temp, constant buffer or immediate32.
function readSource(words, at, components, role) {
  if (at >= words.length) fail("truncated source operand in " + role + ".");
  const token = words[at];
  const type = (token >>> 12) & 0xf;
  if (type === REGISTER.IMMEDIATE32) {
    const immediate = readImmediate(words, at, components);
    return {kind: "immediate", values: immediate.values, size: immediate.size};
  }
  const kind = type === REGISTER.TEMP ? "temp" : type === REGISTER.INPUT ? "input" : type === REGISTER.CONSTANT_BUFFER ? "constant" : null;
  if (!kind) fail("unsupported " + registerLabel(type) + " source operand in " + role + ".");
  const operand = readRegister(words, at, {types: type, mode: SELECTION.SWIZZLE, role, indexDwords: type === REGISTER.CONSTANT_BUFFER ? 2 : 1});
  return {kind, register: operand.index, swizzle: operand.selection, size: operand.size};
}

// A writable destination: temp or output register with a full xyzw mask.
function readDestination(words, at, name) {
  const token = words[at];
  const type = (token >>> 12) & 0xf;
  if (type !== REGISTER.TEMP && type !== REGISTER.OUTPUT) {
    fail("unsupported " + registerLabel(type) + " operand in " + name + " destination: the subset expects temp or output.");
  }
  const operand = readRegister(words, at, {types: type, mode: SELECTION.MASK, role: name + " destination"});
  if (operand.selection !== FULL_MASK) {
    fail("unsupported partial write mask " + hex8(operand.selection) + " in " + name +
      " destination at DWORD " + at + ": the subset writes full xyzw registers.");
  }
  return {type, register: operand.index, mask: operand.selection};
}

function decodeInstruction(words, at, stage) {
  const token = words[at];
  const opcode = token & 0x7ff;
  const length = (token >>> 24) & 0x7f;
  if (token >>> 31) fail("extended instruction at DWORD " + at + " is unsupported.");
  const flags = token & 0x00fff800;
  const allowedFlags = opcode === OPCODE.DCL_GLOBAL_FLAGS ? 0x800 : 0;
  if (flags & ~allowedFlags) fail("unsupported instruction flags " + hex8(flags) + " at DWORD " + at + ".");
  const expectLength = (expected, name) => {
    if (length !== expected) fail(name + " at DWORD " + at + " has length " + length + ", expected " + expected + ".");
  };
  switch (opcode) {
    case OPCODE.DCL_GLOBAL_FLAGS:
      // Compilation flags only (optimisation, validation, precision hints);
      // they do not change the meaning of the instructions in the subset.
      expectLength(1, "dcl_globalFlags");
      return {kind: "globalFlags", offset: at, length};
    case OPCODE.DCL_CONSTANT_BUFFER: {
      expectLength(4, "dcl_constantbuffer");
      const operand = readRegister(words, at + 1, {types: REGISTER.CONSTANT_BUFFER, mode: SELECTION.SWIZZLE, role: "dcl_constantbuffer"});
      const registerCount = words[at + 3];
      if (registerCount === 0) fail("dcl_constantbuffer at DWORD " + at + " declares zero registers.");
      if (registerCount > MAX_CBUFFER_REGISTERS) fail("dcl_constantbuffer at DWORD " + at + " exceeds the register limit.");
      return {kind: "constantBuffer", offset: at, length, bindPoint: operand.index, registerCount};
    }
    case OPCODE.DCL_INPUT: {
      if (stage !== "vs") fail("dcl_input at DWORD " + at + " is not supported: the pixel subset declares no input registers.");
      expectLength(3, "dcl_input");
      const operand = readRegister(words, at + 1, {types: REGISTER.INPUT, mode: SELECTION.MASK, role: "dcl_input"});
      return {kind: "input", offset: at, length, register: operand.index, mask: operand.selection};
    }
    case OPCODE.DCL_OUTPUT: {
      if (stage !== "ps") fail("dcl_output at DWORD " + at + " is not supported: the vertex subset only writes SV_Position.");
      expectLength(3, "dcl_output");
      const operand = readRegister(words, at + 1, {types: REGISTER.OUTPUT, mode: SELECTION.MASK, role: "dcl_output"});
      return {kind: "output", offset: at, length, register: operand.index, mask: operand.selection, systemValue: 0};
    }
    case OPCODE.DCL_OUTPUT_SIV: {
      if (stage !== "vs") fail("dcl_output_siv at DWORD " + at + " is not supported: the pixel subset only writes SV_Target.");
      expectLength(4, "dcl_output_siv");
      const operand = readRegister(words, at + 1, {types: REGISTER.OUTPUT, mode: SELECTION.MASK, role: "dcl_output_siv"});
      const systemValue = words[at + 3];
      if (systemValue !== SYSTEM_VALUE_POSITION) {
        fail("unsupported system value " + systemValue + " in dcl_output_siv at DWORD " + at +
          ": the subset supports only SV_Position (" + SYSTEM_VALUE_POSITION + ").");
      }
      return {kind: "output", offset: at, length, register: operand.index, mask: operand.selection, systemValue};
    }
    case OPCODE.DCL_TEMPS: {
      expectLength(2, "dcl_temps");
      const count = words[at + 1];
      if (count === 0 || count > MAX_TEMP_REGISTERS) fail("dcl_temps at DWORD " + at + " declares " + count + " registers.");
      return {kind: "temps", offset: at, length, count};
    }
    case OPCODE.MOV: {
      const dst = readRegister(words, at + 1, {types: REGISTER.OUTPUT, mode: SELECTION.MASK, role: "mov destination"});
      const components = popcount(dst.selection);
      if (components === 0) fail("mov at DWORD " + at + " writes no components.");
      const cursor = at + 3;
      const source = readSource(words, cursor, components, "mov at DWORD " + at);
      if (cursor + source.size - at !== length) {
        fail("mov at DWORD " + at + " has length " + length + " but its operands span " + (cursor + source.size - at) + ".");
      }
      return {kind: "mov", offset: at, length, dst: {type: dst.type, register: dst.index, mask: dst.selection}, sources: [source]};
    }
    case OPCODE.MUL:
    case OPCODE.MAD:
    case OPCODE.ADD: {
      const name = opcode === OPCODE.MUL ? "mul" : opcode === OPCODE.MAD ? "mad" : "add";
      const dst = readDestination(words, at + 1, name);
      const components = popcount(dst.mask);
      const count = opcode === OPCODE.MAD ? 3 : 2;
      const sources = [];
      let cursor = at + 3;
      for (let i = 0; i < count; i++) {
        const source = readSource(words, cursor, components, name + " at DWORD " + at);
        sources.push(source);
        cursor += source.size;
      }
      if (cursor - at !== length) {
        fail(name + " at DWORD " + at + " has length " + length + " but its operands span " + (cursor - at) + ".");
      }
      return {kind: name, offset: at, length, dst, sources};
    }
    case OPCODE.RET:
      expectLength(1, "ret");
      return {kind: "ret", offset: at, length};
    default:
      fail("unsupported DXBC opcode " + opcode + " at DWORD " + at +
        ": the subset supports only mov, mul, mad, add, ret, dcl_globalFlags, dcl_constantbuffer, dcl_input, dcl_output, dcl_output_siv and dcl_temps.");
  }
}

function assembleProgram(words, stage) {
  if (words.length < 2) fail("SHEX chunk is shorter than its header.");
  const version = words[0];
  const declared = words[1];
  const stageCode = (version >>> 16) & 0xffff;
  const stageName = ["ps", "vs", "gs", "hs", "ds", "cs"][stageCode];
  if (stageName !== stage) {
    fail("SHEX stage " + (stageName ?? stageCode) + " does not match the expected " + stage + " shader.");
  }
  const major = (version >>> 4) & 0xf, minor = version & 0xf;
  if (major !== 5 || minor !== 0) fail("unsupported shader model " + major + "." + minor + ": the subset is SM 5.0.");
  if (declared !== words.length) {
    fail("SHEX declares " + declared + " DWORDs but the chunk contains " + words.length + ".");
  }
  const inputs = new Map(), outputs = new Map(), instructions = [], cbufferDeclarations = [];
  let tempCount = null;
  let returned = false;
  let at = 2;
  while (at < words.length) {
    const length = (words[at] >>> 24) & 0x7f;
    if (length === 0) fail("instruction at DWORD " + at + " has zero length.");
    if (at + length > words.length) fail("instruction at DWORD " + at + " runs past the SHEX chunk.");
    const instruction = decodeInstruction(words, at, stage);
    if (returned) fail("instruction at DWORD " + at + " follows ret.");
    if (instruction.kind === "input") {
      if (inputs.has(instruction.register)) fail("duplicate dcl_input v" + instruction.register + ".");
      inputs.set(instruction.register, instruction.mask);
    } else if (instruction.kind === "output") {
      if (outputs.has(instruction.register)) fail("duplicate output declaration o" + instruction.register + ".");
      outputs.set(instruction.register, {mask: instruction.mask, systemValue: instruction.systemValue});
    } else if (instruction.kind === "constantBuffer") {
      cbufferDeclarations.push(instruction);
    } else if (instruction.kind === "temps") {
      if (tempCount !== null) fail("duplicate dcl_temps at DWORD " + at + ".");
      tempCount = instruction.count;
    } else if (instruction.kind === "ret") {
      returned = true;
    } else if (instruction.kind === "mov" || instruction.kind === "mul" ||
               instruction.kind === "mad" || instruction.kind === "add") {
      instructions.push(instruction);
    }
    at += length;
  }
  if (!returned) fail("shader has no ret instruction.");
  // A constant-buffer read without any declaration is invalid DXBC; report it
  // at the operand instead of failing later on the signature.
  if (cbufferDeclarations.length === 0) {
    const read = instructions.find(instruction => instruction.sources.some(source => source.kind === "constant"));
    if (read) fail("constant-buffer source operand in " + read.kind + " at DWORD " + read.offset + ": the shader declares no constant buffer.");
  }
  return {version, stage, inputs, outputs, instructions, cbufferDeclarations, tempCount};
}

// RDEF constant-buffer reflection: name, byte offset, size and type class of
// every variable, with MATRIX_ROWS/MATRIX_COLUMNS kept explicit.
function parseRdef(view, start, end) {
  if (end - start < 28) fail("RDEF chunk is shorter than its header.");
  const field = at => {
    if (at < start || at + 4 > end) fail("RDEF field at offset " + (at - start) + " is out of bounds.");
    return view.getUint32(at, true);
  };
  const half = at => {
    if (at < start || at + 2 > end) fail("RDEF field at offset " + (at - start) + " is out of bounds.");
    return view.getUint16(at, true);
  };
  const cbufferCount = field(start);
  if (cbufferCount > MAX_RDEF_CBUFFERS) fail("RDEF declares " + cbufferCount + " constant buffers; the limit is " + MAX_RDEF_CBUFFERS + ".");
  const cbufferOffset = field(start + 4);
  const table = start + cbufferOffset;
  if (cbufferOffset % 4 || table < start || table + cbufferCount * 24 > end) {
    fail("RDEF constant-buffer table is out of bounds.");
  }
  const cbuffers = [];
  let totalVariables = 0;
  for (let i = 0; i < cbufferCount; i++) {
    const record = table + i * 24;
    const name = readAsciiName(view, start + field(record), end);
    const variableCount = field(record + 4);
    const variableOffset = field(record + 8);
    const size = field(record + 12);
    totalVariables += variableCount;
    if (totalVariables > MAX_RDEF_VARIABLES) fail("RDEF declares more than " + MAX_RDEF_VARIABLES + " variables.");
    if (variableCount && (variableOffset % 4 || start + variableOffset < start || start + variableOffset + variableCount * 40 > end)) {
      fail("RDEF variable table for " + name + " is out of bounds.");
    }
    const variables = [];
    for (let j = 0; j < variableCount; j++) {
      const variableRecord = start + variableOffset + j * 40;
      const nameOffset = field(variableRecord);
      const offset = field(variableRecord + 4);
      const bytes = field(variableRecord + 8);
      const flags = field(variableRecord + 12);
      const typeOffset = field(variableRecord + 16);
      const type = start + typeOffset;
      if (typeOffset % 4 || type < start || type + 20 > end) {
        fail("RDEF type descriptor for " + readAsciiName(view, start + nameOffset, end) + " is out of bounds.");
      }
      const variable = {
        name: readAsciiName(view, start + nameOffset, end),
        offset,
        size: bytes,
        flags,
        classCode: half(type),
        baseType: half(type + 2),
        rows: half(type + 4),
        columns: half(type + 6),
        elements: half(type + 8),
        members: half(type + 10)
      };
      variable.class = VARIABLE_CLASSES.get(variable.classCode) ?? "class " + variable.classCode;
      variable.baseTypeName = VARIABLE_TYPES.get(variable.baseType) ?? "type " + variable.baseType;
      if (offset + bytes > size) fail("RDEF variable " + variable.name + " exceeds its constant buffer (" + size + " bytes).");
      variables.push(variable);
    }
    cbuffers.push({name, size, variableCount, variables});
  }
  return {cbuffers};
}

function decodeShader(input, stage) {
  const view = viewOf(input);
  const blob = parseDxbcBlob(view, 0, view.byteLength, 0);
  if (blob.stage !== stage) {
    fail("expected a " + (stage === "vs" ? "vertex" : "pixel") + " shader but the DXBC program is " + (blob.stage ?? "an unknown stage") + ".");
  }
  const shex = blob.chunks.find(chunk => chunk.type === "SHEX");
  if (!shex) fail("the " + stage + " DXBC program has no SHEX chunk.");
  if (shex.size % 4) fail("the SHEX chunk is not DWORD aligned.");
  if (!blob.inputs || !blob.outputs) fail("the " + stage + " DXBC program is missing its ISGN or OSGN signature chunk.");
  const words = readDwords(view, shex.offset + 8, shex.size / 4);
  const program = assembleProgram(words, stage);
  const rdef = blob.chunks.find(chunk => chunk.type === "RDEF");
  const reflection = rdef ? parseRdef(view, blob.offset + rdef.offset + 8, blob.offset + rdef.offset + 8 + rdef.size) : null;
  return {
    ...program, reflection, resources: blob.resources,
    signature: {inputs: blob.inputs.elements, outputs: blob.outputs.elements}
  };
}

function signatureElement(signature, register, label) {
  const element = signature.find(entry => entry.register === register);
  if (!element) fail("the " + label + " signature has no element for register " + register + ".");
  return element;
}

function attributeName(element) {
  return "a_" + element.name.toLowerCase() + element.index;
}
function validateVertexInputs(program) {
  const names = new Set(), registers = new Set();
  for (const element of program.signature.inputs) {
    const name = attributeName(element);
    if (!/^[a-z_][a-z0-9_]*$/.test(name) || name.includes("__") ||
        names.has(name) || registers.has(element.register) || element.componentType !== 3) {
      fail("unsupported or duplicate vertex input signature element " + element.name + element.index + ".");
    }
    names.add(name);
    registers.add(element.register);
  }
  for (const [register, mask] of program.inputs) {
    const element = signatureElement(program.signature.inputs, register, "vertex input");
    if (maskBits(element.mask) !== mask) fail("dcl_input v" + register + " mask does not match its ISGN element.");
  }
}

// Exact float literal: decimal when it round-trips to the same 32-bit
// pattern, uintBitsToFloat otherwise (NaN, infinities, denormals).
const floatScratch = new Float32Array(1);
const floatBits = new Uint32Array(floatScratch.buffer);
function floatLiteral(bits) {
  const value32 = bits >>> 0;
  floatBits[0] = value32;
  const value = floatScratch[0];
  if (!Number.isFinite(value)) return "uintBitsToFloat(" + hex8(value32) + "u)";
  if (value === 0) return value32 >>> 31 ? "-0.0" : "0.0";
  // Subnormals may flush to zero in GLSL; keep their bit pattern explicit.
  if ((value32 & 0x7f800000) === 0) return "uintBitsToFloat(" + hex8(value32) + "u)";
  let text = String(value);
  if (!/[.eE]/.test(text)) text += ".0";
  floatScratch[0] = Number(text);
  if (floatBits[0] !== value32) return "uintBitsToFloat(" + hex8(value32) + "u)";
  return text;
}

// One GLSL uniform per reflected variable. The D3D register packing is kept
// exactly: each variable carries its reflected byte offset and size, so the
// caller uploads it unchanged instead of re-packing it into std140.
function glslTypeOf(variable) {
  const label = "constant-buffer variable " + variable.name + " (" + variable.class + ", " +
    variable.baseTypeName + ", " + variable.rows + "x" + variable.columns + ")";
  if (variable.baseType !== 3) fail(label + " is unsupported: only float variables are declared.");
  if (variable.elements) fail(label + " is an array; arrays are outside the P1 subset.");
  if (variable.members) fail(label + " is a struct; structs are outside the P1 subset.");
  if (variable.class === "MATRIX_ROWS" || variable.class === "MATRIX_COLUMNS") {
    if (variable.rows === 4 && variable.columns === 4) return "mat4";
    fail(label + " is not a 4x4 matrix.");
  }
  if (variable.class === "VECTOR") {
    if (variable.rows !== 1 || variable.columns < 1 || variable.columns > 4) fail(label + " is not a 1xN float vector.");
    return ["float", "vec2", "vec3", "vec4"][variable.columns - 1];
  }
  if (variable.class === "SCALAR") return "float";
  fail(label + " is outside the P1 subset.");
}

function glslIdentifier(name, used) {
  let text = String(name || "unnamed").replace(/[^A-Za-z0-9_]/g, "_");
  text = text.replace(/_+/g, "_");
  if (!/^[A-Za-z_]/.test(text)) text = "_" + text;
  if (GLSL_KEYWORDS.has(text) || text.startsWith("gl_") || /^r\d+$/.test(text) || used.has(text)) {
    text = "u_" + text.replace(/^_+/, "");
  }
  let unique = text;
  for (let suffix = 2; used.has(unique); suffix++) unique = text + (text.endsWith("_") ? "" : "_") + suffix;
  used.add(unique);
  return unique;
}

function planConstantBuffers(program) {
  if (program.cbufferDeclarations.length === 0) return {uniforms: [], cbuffers: [], registers: null};
  if (program.cbufferDeclarations.length !== 1) {
    fail("the subset supports exactly one constant buffer declaration; found " + program.cbufferDeclarations.length + ".");
  }
  const [declaration] = program.cbufferDeclarations;
  if (declaration.bindPoint !== 0) {
    fail("constant buffer b" + declaration.bindPoint + " is unsupported: the subset binds the matrix buffer at b0.");
  }
  if (!program.reflection) fail("the shader declares a constant buffer but has no RDEF chunk.");
  const resource = program.resources.find(entry => entry.type === 0 && entry.bindPoint === 0);
  if (!resource) fail("dcl_constantbuffer b0 has no matching RDEF constant-buffer binding.");
  const cbuffer = program.reflection.cbuffers.find(entry => entry.name === resource.name);
  if (!cbuffer) fail("RDEF has no constant buffer named " + resource.name + ".");
  if (cbuffer.size !== declaration.registerCount * 16) {
    fail("dcl_constantbuffer declares " + declaration.registerCount + " registers but RDEF " +
      cbuffer.name + " is " + cbuffer.size + " bytes.");
  }
  // Uniforms share the GLSL namespace with attributes, generated locals and
  // the function used for non-finite literals.
  const used = new Set(["position", "uintBitsToFloat", ...program.signature.inputs.map(attributeName)]);
  const uniforms = cbuffer.variables.map(variable => ({
    ...variable,
    cbuffer: cbuffer.name,
    glslType: glslTypeOf(variable),
    glslName: glslIdentifier(variable.name, used)
  }));
  return {
    uniforms,
    cbuffers: [{name: cbuffer.name, bindPoint: 0, size: cbuffer.size, registers: declaration.registerCount, variables: uniforms}],
    registers: declaration.registerCount
  };
}

// One cbuffer register read as GLSL. Because the mat4 uniform's columns are
// the cbuffer registers, cb0[j] is mW2P[j] for a 4x4 matrix at offset 0.
function constantRegisterExpression(plan, register, swizzle, role) {
  if (!plan.registers) fail("constant-buffer source operand in " + role + ": the shader declares no constant buffer.");
  if (register >= plan.registers) {
    fail("constant-buffer register cb0[" + register + "] in " + role + " is outside the " +
      plan.registers + " registers declared by dcl_constantbuffer.");
  }
  const byteOffset = register * 16;
  const matches = plan.uniforms.filter(variable =>
    byteOffset >= variable.offset && byteOffset + 16 <= variable.offset + variable.size &&
    (byteOffset - variable.offset) % 16 === 0);
  if (matches.length !== 1) {
    fail("constant-buffer register cb0[" + register + "] in " + role +
      " does not map to exactly one supported variable (found " + matches.length + ").");
  }
  const [variable] = matches;
  const column = (byteOffset - variable.offset) / 16;
  let expression = variable.glslName;
  if (variable.glslType === "mat4") expression += "[" + column + "]";
  else if (column !== 0) fail("constant-buffer register cb0[" + register + "] in " + role + " is not a whole variable.");
  return expression + swizzleSuffix(swizzle);
}

function instructionExpression(kind, sources) {
  const [a, b, c] = sources;
  if (kind === "mov") return a;
  if (kind === "mul") return a + " * " + b;
  if (kind === "mad") return a + " * " + b + " + " + c;
  if (kind === "add") return a + " + " + b;
  fail("unsupported instruction " + kind + ".");
}

// Validates the vertex subset and returns everything codegen needs: the
// uniform table, the temp count and the GLSL statements in DWORD order.
function planVertex(program) {
  const declared = [...program.outputs.entries()];
  if (declared.length !== 1) fail("the vertex subset declares exactly one output (SV_Position); found " + declared.length + ".");
  const [register, output] = declared[0];
  if (output.systemValue !== SYSTEM_VALUE_POSITION) fail("the vertex output must be SV_Position.");
  if (output.mask !== FULL_MASK) fail("SV_Position must be declared with the full xyzw mask.");
  const element = signatureElement(program.signature.outputs, register, "vertex output");
  if (element.name.toUpperCase() !== "SV_POSITION" || element.index !== 0 ||
      element.componentType !== 3 || maskBits(element.mask) !== FULL_MASK) {
    fail("the vertex output signature must describe a float4 SV_Position.");
  }
  if (element.systemValue !== SYSTEM_VALUE_POSITION) {
    fail("dcl_output_siv o" + register + " is SV_Position but the OSGN element " + element.name + element.index + " is not.");
  }
  if (program.instructions.length === 0) fail("the vertex shader has no executable instructions.");
  const constantPlan = planConstantBuffers(program);
  const written = new Set();
  const statements = [];
  let outputWrites = 0;
  for (const instruction of program.instructions) {
    const role = instruction.kind + " at DWORD " + instruction.offset;
    const sources = instruction.sources.map(source => {
      if (source.kind === "input") {
        const mask = program.inputs.get(source.register);
        if (mask === undefined) fail("source v" + source.register + " is read without a dcl_input declaration in " + role + ".");
        if (mask !== FULL_MASK) fail("dcl_input v" + source.register + " must be xyzw in the subset.");
        return attributeName(signatureElement(program.signature.inputs, source.register, "vertex input")) + swizzleSuffix(source.swizzle);
      }
      if (source.kind === "temp") {
        if (!written.has(source.register)) fail("temp r" + source.register + " is read before it is written in " + role + ".");
        if (program.tempCount !== null && source.register >= program.tempCount) {
          fail("temp r" + source.register + " exceeds dcl_temps " + program.tempCount + " in " + role + ".");
        }
        return "r" + source.register + swizzleSuffix(source.swizzle);
      }
      if (source.kind === "constant") return constantRegisterExpression(constantPlan, source.register, source.swizzle, role);
      if (source.kind === "immediate") return "vec4(" + source.values.map(floatLiteral).join(", ") + ")";
      fail("unsupported source operand in " + role + ".");
    });
    let destination;
    if (instruction.dst.type === REGISTER.TEMP) {
      if (program.tempCount === null) fail("temp r" + instruction.dst.register + " is written without dcl_temps in " + role + ".");
      if (instruction.dst.register >= program.tempCount) {
        fail("temp r" + instruction.dst.register + " exceeds dcl_temps " + program.tempCount + " in " + role + ".");
      }
      written.add(instruction.dst.register);
      destination = "r" + instruction.dst.register;
    } else {
      if (instruction.dst.register !== register) {
        fail("output o" + instruction.dst.register + " is written in " + role + " but only the SV_Position output o" + register + " is supported.");
      }
      outputWrites++;
      if (outputWrites > 1) fail("the SV_Position output is written more than once (second write in " + role + ").");
      destination = "position";
    }
    const expression = instructionExpression(instruction.kind, sources);
    statements.push((instruction.dst.type === REGISTER.OUTPUT ? "vec4 " : "") + destination + " = " + expression + ";");
  }
  if (outputWrites !== 1) fail("the vertex shader never writes its SV_Position output.");
  return {
    positionRegister: register,
    uniforms: constantPlan.uniforms,
    cbuffers: constantPlan.cbuffers,
    tempCount: program.tempCount ?? 0,
    statements
  };
}

// Validates the pixel shape: one SV_Target output written from an immediate.
function planPixel(program) {
  const declared = [...program.outputs.entries()];
  if (declared.length !== 1) fail("the pixel subset declares exactly one output (SV_Target); found " + declared.length + ".");
  const [register] = declared[0];
  const element = signatureElement(program.signature.outputs, register, "pixel output");
  const declaration = program.outputs.get(register);
  if (element.name.toUpperCase() !== "SV_TARGET" || element.index !== 0 ||
      element.componentType !== 3 || maskBits(element.mask) !== FULL_MASK || declaration.mask !== FULL_MASK) {
    fail("the pixel output signature must describe a float4 SV_Target0.");
  }
  if (program.cbufferDeclarations.length) fail("the pixel subset does not use constant buffers.");
  if (program.instructions.length !== 1) fail("the pixel subset has exactly one mov (the constant colour); found " + program.instructions.length + ".");
  const [move] = program.instructions;
  if (move.kind !== "mov") fail("the pixel subset has exactly one mov (the constant colour); found " + move.kind + ".");
  if (move.dst.register !== register) fail("the pixel shader mov must write the declared target o" + register + ".");
  if (move.dst.mask !== FULL_MASK) fail("the pixel shader mov must write the full xyzw mask.");
  const [source] = move.sources;
  if (source.kind !== "immediate") {
    fail("pixel shader mov at DWORD " + move.offset + " must write a constant colour; reading " +
      (source.kind === "input" ? "an input register" : "another operand") + " is not supported in the pixel subset.");
  }
  return {targetRegister: register, element, values: source.values};
}

function emitVertex(program, plan) {
  const lines = ["#version 300 es", "precision highp float;", "precision highp int;", ""];
  program.signature.inputs.forEach((element, location) => {
    lines.push("layout(location = " + location + ") in vec4 " + attributeName(element) + ";");
  });
  lines.push("");
  if (plan.uniforms.length) {
    for (const uniform of plan.uniforms) lines.push("uniform " + uniform.glslType + " " + uniform.glslName + ";");
    lines.push("");
  }
  lines.push("void main() {");
  for (let i = 0; i < plan.tempCount; i++) lines.push("  vec4 r" + i + ";");
  for (const statement of plan.statements) lines.push("  " + statement);
  lines.push("  gl_Position = vec4(position.x, position.y, 2.0 * position.z - position.w, position.w);");
  lines.push("}");
  return lines.join("\n") + "\n";
}

function emitPixel(program, plan) {
  const name = "o_target" + plan.element.index;
  const lines = ["#version 300 es", "precision highp float;", "precision highp int;", ""];
  lines.push("layout(location = " + plan.element.index + ") out vec4 " + name + ";");
  lines.push("");
  lines.push("void main() {");
  lines.push("  " + name + " = vec4(" + plan.values.map(floatLiteral).join(", ") + ");");
  lines.push("}");
  return lines.join("\n") + "\n";
}

function elementsOf(signature, label) {
  const elements = Array.isArray(signature) ? signature : signature?.elements;
  if (!Array.isArray(elements)) fail("expected " + label + " signature elements.");
  return elements;
}
function semanticKey(element) {
  return element.name.toUpperCase() + element.index;
}

// Stage linkage rule (explicit, since the P0/P1 pairs only exercise
// SV_Position):
//  1. User elements match by semantic name (case-insensitive) + index, never by
//     register number; each stage reconstructs its own register from the match.
//  2. SV_Position is a system value: the vertex stage writes gl_Position and
//     the pixel stage would read gl_FragCoord. It is not a varying.
//  3. Every pixel input must have a matching vertex output; extra vertex
//     outputs are allowed (D3D permits them) and reported.
//  4. Component types must agree and the pixel input mask must be covered by
//     the vertex output mask. Incompatible pairs throw; nothing is repaired.
//  5. Reading SV_Position in the pixel stage needs a y-flip against the
//     viewport height (D3D is y-down window space, gl_FragCoord y-up), which
//     the subset does not implement: an unused declaration is accepted,
//     a read throws.
export function linkStageIo(vsOutputSignature, psInputSignature) {
  const vsElements = elementsOf(vsOutputSignature, "vertex output");
  const psElements = elementsOf(psInputSignature, "pixel input");
  const outputs = new Map();
  for (const element of vsElements) {
    const key = semanticKey(element);
    if (outputs.has(key)) fail("duplicate vertex shader output " + element.name + element.index + ".");
    outputs.set(key, element);
  }
  const varyings = [], systemValues = [];
  const consumed = new Set(), seen = new Set();
  for (const element of psElements) {
    const key = semanticKey(element);
    if (seen.has(key)) fail("duplicate pixel shader input " + element.name + element.index + ".");
    seen.add(key);
    if (element.name.toUpperCase().startsWith("SV_")) {
      if (key !== "SV_POSITION0") {
        fail("unsupported pixel shader system value " + element.name + element.index + ": the subset only links SV_Position.");
      }
      if (!outputs.has(key)) fail("shader linkage: the pixel shader declares SV_Position but the vertex shader does not output it.");
      if (maskBits(element.usedMask) !== 0) {
        fail("unsupported: the pixel shader reads SV_Position. gl_FragCoord is y-up from the bottom-left while D3D SV_Position is y-down window space; the subset keeps it as an unused declaration only.");
      }
      systemValues.push({semantic: "SV_Position", index: 0, vertex: "gl_Position", pixel: "gl_FragCoord", used: false});
      consumed.add(key);
      continue;
    }
    const match = outputs.get(key);
    if (!match) fail("shader linkage: pixel shader input " + element.name + element.index + " has no matching vertex shader output.");
    if ((element.componentType ?? 0) !== (match.componentType ?? 0)) {
      fail("shader linkage: " + element.name + element.index + " component type differs between stages.");
    }
    const psMask = maskBits(element.mask ?? "xyzw");
    const vsMask = maskBits(match.mask ?? "xyzw");
    if (maskBits(element.usedMask) & ~psMask) {
      fail("shader linkage: " + element.name + element.index + " uses components outside its declared mask.");
    }
    if (psMask & ~vsMask) {
      fail("shader linkage: pixel shader input " + element.name + element.index + " mask " +
        (element.mask ?? "xyzw") + " is not covered by vertex shader output mask " + (match.mask ?? "xyzw") + ".");
    }
    varyings.push({
      name: "v_" + element.name.toLowerCase() + element.index,
      semantic: element.name.toUpperCase(), index: element.index,
      vsRegister: match.register, psRegister: element.register,
      vsMask: match.mask, psMask: element.mask, usedMask: element.usedMask
    });
    consumed.add(key);
  }
  const unmatchedVsOutputs = [...outputs.entries()].filter(([key]) => !consumed.has(key)).map(([, element]) => element);
  return {varyings, systemValues, unmatchedVsOutputs};
}

// Translates one DXBC VS/PS pair. Returns GLSL ES 3.00 sources, the linkage
// plan, the attribute/target table and the constant-buffer uniform table the
// caller needs to build its pipeline and upload constants.
export function translateShaderPair(pair) {
  if (!pair || typeof pair !== "object") fail("translateShaderPair expects {vs, ps} DXBC byte buffers.");
  const vs = decodeShader(pair.vs, "vs");
  const ps = decodeShader(pair.ps, "ps");
  validateVertexInputs(vs);
  const vertexPlan = planVertex(vs);
  const pixelPlan = planPixel(ps);
  const linkage = linkStageIo(vs.signature.outputs, ps.signature.inputs);
  return {
    vertexShader: emitVertex(vs, vertexPlan),
    fragmentShader: emitPixel(ps, pixelPlan),
    linkage,
    attributes: vs.signature.inputs.map((element, location) => ({
      name: attributeName(element), location,
      semantic: element.name.toUpperCase(), index: element.index,
      register: element.register, mask: element.mask
    })),
    targets: [{
      name: "o_target" + pixelPlan.element.index,
      location: pixelPlan.element.index,
      register: pixelPlan.targetRegister
    }],
    uniforms: vertexPlan.uniforms,
    constantBuffers: vertexPlan.cbuffers
  };
}
