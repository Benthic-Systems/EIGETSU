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
// The vertex subset additionally lowers the SM5 bitfield family (bfi, ubfe,
// ibfe, bfrev, countbits, firstbit_hi/lo/shi) and typed buffer resource reads
// (dcl_resource of a buffer plus ld) to plain ES 3.00: the bitfield builtins
// are ES 3.10-only and WebGL 2 has no texture buffers. The pixel subset keeps
// the P0 shape. See the lowering notes above planVertex.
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
//   immediate operand: 1 token + 1 DWORD (scalar, broadcast) or 4 DWORDs
//                      (vec4), per the token's dimension field
//   operand token:     register type bits 12-15 (values match the D3D SB
//                      enum where exercised: 0 temp, 1 input, 2 output,
//                      4 immediate32, 7 resource, 8 constant buffer);
//                      component selection bits 4-11 (write mask on
//                      declarations and destinations, swizzle on sources;
//                      0xE4 is .xyzw); low nibble 2 for mask mode, 6 for
//                      swizzle mode. ld additionally carries extended
//                      resource-type and data-type modifier tokens.
// Forms beyond these (relative addressing, other modifiers, another
// selection mode) throw instead of being reinterpreted; partial destination
// masks are accepted only where the lowering notes above planVertex say so.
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
  DISCARD: 13,
  LD: 45,
  MAD: 50,
  MOV: 54,
  MUL: 56,
  RET: 62,
  SAMPLE: 69,
  SAMPLE_LOD: 72,
  DCL_RESOURCE: 88,
  DCL_CONSTANT_BUFFER: 89,
  DCL_SAMPLER: 90,
  DCL_INPUT: 95,
  DCL_INPUT_PS: 98,
  DCL_INPUT_PS_SIV: 100,
  DCL_OUTPUT: 101,
  DCL_OUTPUT_SIV: 103,
  DCL_TEMPS: 104,
  DCL_GLOBAL_FLAGS: 106,
  COUNTBITS: 134,
  FIRSTBIT_HI: 135,
  FIRSTBIT_LO: 136,
  FIRSTBIT_SHI: 137,
  UBFE: 138,
  IBFE: 139,
  BFI: 140,
  BFREV: 141
});

// Operand register types (bits 12-15 of the operand token).
const REGISTER = Object.freeze({
  TEMP: 0, INPUT: 1, OUTPUT: 2, IMMEDIATE32: 4, SAMPLER: 6, RESOURCE: 7,
  CONSTANT_BUFFER: 8
});
const REGISTER_LABELS = new Map([
  [0, "temp"], [1, "input"], [2, "output"], [4, "immediate32"],
  [6, "sampler"], [7, "resource"], [8, "constant buffer"]
]);

// Buffer resource component types the subset interprets. sint (3), uint (4)
// and float (5) all map to the raw 32-bit word; unorm/snorm would need a
// numeric conversion the subset does not implement.
const BUFFER_COMPONENT_TYPES = new Set([3, 4, 5]);

const BITFIELD_NAMES = new Map([
  [OPCODE.COUNTBITS, "countbits"], [OPCODE.FIRSTBIT_HI, "firstbit_hi"],
  [OPCODE.FIRSTBIT_LO, "firstbit_lo"], [OPCODE.FIRSTBIT_SHI, "firstbit_shi"],
  [OPCODE.UBFE, "ubfe"], [OPCODE.IBFE, "ibfe"], [OPCODE.BFI, "bfi"],
  [OPCODE.BFREV, "bfrev"]
]);

// Instruction kinds that form the executable stream (everything else is a
// declaration).
const EXECUTABLE_KINDS = new Set(["mov", "mul", "mad", "add", "ld", "sample", "sample_l", "discard", ...BITFIELD_NAMES.values()]);
const MAX_RESOURCE_DECLARATIONS = 128;
const MAX_SAMPLER_DECLARATIONS = 64;

// Component-selection modes in the operand token's low nibble.
const SELECTION = Object.freeze({MASK: 2, SWIZZLE: 6});
const FULL_MASK = 0xf;

// PS input interpolation modes (dcl_input_ps opcode token bits 11-14).
const INTERPOLATION = Object.freeze({
  UNDEFINED: 0, CONSTANT: 1, LINEAR: 2, LINEAR_CENTROID: 3, LINEAR_NOPERSPECTIVE: 4,
  LINEAR_NOPERSPECTIVE_CENTROID: 5, LINEAR_SAMPLE: 6, LINEAR_NOPERSPECTIVE_SAMPLE: 7
});
const INTERPOLATION_LABELS = new Map([
  [1, "constant"], [2, "linear"], [3, "linear centroid"], [4, "linear noperspective"],
  [5, "linear noperspective centroid"], [6, "linear sample"], [7, "linear noperspective sample"]
]);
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

// An immediate32 operand: {token, value DWORDs}. The token's low two bits
// are the operand dimension - 1 = scalar (one DWORD broadcast to every
// component), 2 = vec4 (one DWORD per component) - Verified from the real
// blobs (0x00004001 and 0x00004002) and vkd3d's SM4 parser.
function readImmediate(words, at) {
  if (at >= words.length) fail("truncated immediate operand.");
  const token = words[at];
  if ((token & ~0x3) !== 0x00004000) {
    fail("unsupported immediate operand token " + hex8(token) +
      ": the subset accepts only plain scalar or vec4 immediates.");
  }
  const dimension = token & 0x3;
  if (dimension !== 1 && dimension !== 2) {
    fail("unsupported immediate operand token " + hex8(token) + ": only scalar and vec4 immediates exist.");
  }
  const count = dimension === 1 ? 1 : 4;
  if (at + 1 + count > words.length) fail("truncated immediate operand.");
  return {values: words.slice(at + 1, at + 1 + count), scalar: dimension === 1, size: 1 + count};
}

// Any readable source: input, temp, constant buffer or immediate32.
function readSource(words, at, role) {
  if (at >= words.length) fail("truncated source operand in " + role + ".");
  const token = words[at];
  const type = (token >>> 12) & 0xf;
  if (type === REGISTER.IMMEDIATE32) {
    const immediate = readImmediate(words, at);
    return {kind: "immediate", values: immediate.values, scalar: immediate.scalar, size: immediate.size};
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

// A destination that accepts D3D's partial write masks: temp registers with any
// non-empty mask (buffer loads and bitfield ops use them pervasively in real
// shaders) or an output register with the full xyzw mask.
function readMaskedDestination(words, at, name) {
  const token = words[at];
  const type = (token >>> 12) & 0xf;
  if (type !== REGISTER.TEMP && type !== REGISTER.OUTPUT) {
    fail("unsupported " + registerLabel(type) + " operand in " + name + " destination: the subset expects temp or output.");
  }
  const operand = readRegister(words, at, {types: type, mode: SELECTION.MASK, role: name + " destination"});
  if (operand.selection === 0) fail(name + " destination at DWORD " + at + " writes no components.");
  if (type === REGISTER.OUTPUT && operand.selection !== FULL_MASK) {
    fail("unsupported partial write mask " + hex8(operand.selection) + " in " + name +
      " destination at DWORD " + at + ": output registers are written as full xyzw.");
  }
  return {type, register: operand.index, mask: operand.selection};
}

// Resource and sampler operands. A declaration (or a sampler operand) is the
// plain descriptor token Verified in real blobs - 0x00107000 for t#,
// 0x00106000 for s#: register type, no swizzle/mask. A resource *use* in ld
// carries a swizzle selecting the fetched component for each destination
// component.
function readDescriptorDeclaration(words, at, type, role) {
  if (at >= words.length) fail("truncated descriptor operand in " + role + ".");
  const token = words[at];
  if (((token >>> 12) & 0xf) !== type || (token & 0xfff) !== 0 || (token >>> 16) !== 0x0010) {
    fail("unsupported operand token " + hex8(token) + " in " + role + ": expected a plain " +
      registerLabel(type) + " declaration.");
  }
  if (at + 1 >= words.length) fail("truncated descriptor operand in " + role + ".");
  return {register: words[at + 1], token, size: 2};
}

function readResourceOperand(words, at, role) {
  const operand = readRegister(words, at, {types: REGISTER.RESOURCE, mode: SELECTION.SWIZZLE, role});
  return {register: operand.index, swizzle: operand.selection, size: operand.size};
}

// Extended instruction modifiers (bit 31 of the opcode token): one token per
// modifier, continuing while the previous token has bit 31 set. Only the ld
// family carries them in the subset, and only the resource-type and data-type
// modifiers exist there (Verified from real blobs and vkd3d's SM4 parser).
const MODIFIER = Object.freeze({RESOURCE_TYPE: 2, DATA_TYPE: 3});

function readModifiers(words, at, length, role) {
  const modifiers = [];
  let cursor = at + 1;
  let previous = words[at];
  while (previous & 0x80000000) {
    if (cursor >= at + length) fail("truncated instruction modifier in " + role + ".");
    const token = words[cursor++];
    modifiers.push(token);
    previous = token;
  }
  return {modifiers, cursor};
}

function parseResourceModifiers(modifiers, role) {
  let resourceType = null, dataType = null;
  for (const token of modifiers) {
    const type = token & 0x3f;
    if (type === MODIFIER.RESOURCE_TYPE) {
      if (resourceType !== null) fail("duplicate resource-type modifier in " + role + ".");
      resourceType = (token & 0xfc0) >>> 6;
    } else if (type === MODIFIER.DATA_TYPE) {
      if (dataType !== null) fail("duplicate data-type modifier in " + role + ".");
      dataType = (token & 0x3fffc0) >>> 6;
    } else {
      fail("unsupported instruction modifier " + hex8(token) + " in " + role + ".");
    }
  }
  return {resourceType, dataType};
}

function decodeInstruction(words, at, stage) {
  const token = words[at];
  const opcode = token & 0x7ff;
  const length = (token >>> 24) & 0x7f;
  const allowedFlags = opcode === OPCODE.DCL_GLOBAL_FLAGS || opcode === OPCODE.DCL_SAMPLER ? 0x800
    : opcode === OPCODE.DCL_RESOURCE || opcode === OPCODE.DCL_INPUT_PS || opcode === OPCODE.DCL_INPUT_PS_SIV ? 0x7800
    : opcode === OPCODE.DISCARD ? 0x40000 : 0;
  const flags = token & 0x00fff800;
  if (flags & ~allowedFlags) fail("unsupported instruction flags " + hex8(flags) + " at DWORD " + at + ".");
  // Bit 31 introduces extended instruction modifiers; only the ld and sample
  // families accept them.
  if ((token >>> 31) && opcode !== OPCODE.LD && opcode !== OPCODE.SAMPLE && opcode !== OPCODE.SAMPLE_LOD) {
    fail("extended instruction at DWORD " + at + " is unsupported.");
  }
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
      const dst = readMaskedDestination(words, at + 1, "mov");
      const cursor = at + 3;
      const source = readSource(words, cursor, "mov at DWORD " + at);
      if (cursor + source.size - at !== length) {
        fail("mov at DWORD " + at + " has length " + length + " but its operands span " + (cursor + source.size - at) + ".");
      }
      return {kind: "mov", offset: at, length, dst, sources: [source]};
    }
    case OPCODE.MUL:
    case OPCODE.MAD:
    case OPCODE.ADD: {
      const name = opcode === OPCODE.MUL ? "mul" : opcode === OPCODE.MAD ? "mad" : "add";
      const dst = readDestination(words, at + 1, name);
      const count = opcode === OPCODE.MAD ? 3 : 2;
      const sources = [];
      let cursor = at + 3;
      for (let i = 0; i < count; i++) {
        const source = readSource(words, cursor, name + " at DWORD " + at);
        sources.push(source);
        cursor += source.size;
      }
      if (cursor - at !== length) {
        fail(name + " at DWORD " + at + " has length " + length + " but its operands span " + (cursor - at) + ".");
      }
      return {kind: name, offset: at, length, dst, sources};
    }
    case OPCODE.DCL_RESOURCE: {
      const resourceType = (token & 0x7800) >>> 11;
      if (resourceType !== 1 && resourceType !== 3) {
        fail("unsupported resource type " + resourceType + " in dcl_resource at DWORD " + at +
          ": the subset declares only buffer and 2D texture resources.");
      }
      expectLength(4, "dcl_resource");
      const operand = readDescriptorDeclaration(words, at + 1, REGISTER.RESOURCE, "dcl_resource");
      const components = words[at + 3];
      const componentTypes = [0, 1, 2, 3].map(i => (components >>> (i * 4)) & 0xf);
      const used = componentTypes.filter(type => type !== 0 && type !== 9);
      if (componentTypes.slice(0, used.length).some(type => type === 0 || type === 9)) {
        fail("non-contiguous dcl_resource components at DWORD " + at + ".");
      }
      if (used.length === 0) fail("dcl_resource at DWORD " + at + " declares no component types.");
      if (new Set(used).size !== 1 || !BUFFER_COMPONENT_TYPES.has(used[0])) {
        fail("unsupported dcl_resource component types " + hex8(components) + " at DWORD " + at +
          ": the subset supports float (5), sint (3) or uint (4) components.");
      }
      return {kind: "resource", offset: at, length, dimension: resourceType, register: operand.register,
        componentTypes, elementWords: resourceType === 1 ? used.length : null};
    }
    case OPCODE.LD: {
      const role = "ld at DWORD " + at;
      const {modifiers, cursor: operands} = readModifiers(words, at, length, role);
      const {resourceType, dataType} = parseResourceModifiers(modifiers, role);
      if (resourceType !== null && resourceType !== 1) {
        fail("unsupported resource type " + resourceType + " in " + role + ": the subset reads only buffer resources.");
      }
      if (dataType !== null) {
        for (let i = 0; i < 4; i++) {
          const type = (dataType >>> (i * 4)) & 0xf;
          if (type !== 0 && !BUFFER_COMPONENT_TYPES.has(type)) {
            fail("unsupported ld data type " + hex8(dataType) + " in " + role +
              ": the subset supports float, sint and uint components.");
          }
        }
      }
      const dst = readMaskedDestination(words, operands, "ld");
      let cursor = operands + 2;
      const address = readSource(words, cursor, role);
      cursor += address.size;
      const resource = readResourceOperand(words, cursor, role);
      cursor += resource.size;
      if (cursor - at !== length) {
        fail("ld at DWORD " + at + " has length " + length + " but its operands span " + (cursor - at) + ".");
      }
      return {kind: "ld", offset: at, length, dst, address, resource, dataType};
    }
    case OPCODE.DCL_INPUT_PS:
    case OPCODE.DCL_INPUT_PS_SIV: {
      if (stage !== "ps") fail("dcl_input_ps at DWORD " + at + " is only valid in a pixel shader.");
      const siv = opcode === OPCODE.DCL_INPUT_PS_SIV;
      expectLength(siv ? 4 : 3, siv ? "dcl_input_ps_siv" : "dcl_input_ps");
      const operand = readRegister(words, at + 1, {types: REGISTER.INPUT, mode: SELECTION.MASK, role: "dcl_input_ps"});
      const interpolation = (token & 0x7800) >>> 11;
      let systemValue = 0;
      if (siv) {
        systemValue = words[at + 3];
        if (systemValue !== SYSTEM_VALUE_POSITION) {
          fail("unsupported system value " + systemValue + " in dcl_input_ps_siv at DWORD " + at +
            ": the subset supports only SV_Position (" + SYSTEM_VALUE_POSITION + ").");
        }
      }
      return {kind: "input", offset: at, length, register: operand.index, mask: operand.selection,
        interpolation, systemValue};
    }
    case OPCODE.DCL_SAMPLER: {
      expectLength(3, "dcl_sampler");
      const operand = readDescriptorDeclaration(words, at + 1, REGISTER.SAMPLER, "dcl_sampler");
      const comparison = (token & 0x800) !== 0;
      return {kind: "sampler", offset: at, length, register: operand.register, comparison};
    }
    case OPCODE.SAMPLE: {
      const role = "sample at DWORD " + at;
      const {modifiers, cursor: operands} = readModifiers(words, at, length, role);
      const {resourceType, dataType} = parseResourceModifiers(modifiers, role);
      if (resourceType !== null && resourceType !== 3) {
        fail("unsupported resource type " + resourceType + " in " + role + ": the subset samples only 2D textures.");
      }
      if (dataType !== null) {
        for (let i = 0; i < 4; i++) {
          const type = (dataType >>> (i * 4)) & 0xf;
          if (type !== 0 && !BUFFER_COMPONENT_TYPES.has(type)) {
            fail("unsupported sample data type " + hex8(dataType) + " in " + role +
              ": the subset supports float, sint and uint components.");
          }
        }
      }
      const dst = readMaskedDestination(words, operands, "sample");
      let cursor = operands + 2;
      const coordinate = readSource(words, cursor, role);
      cursor += coordinate.size;
      const resource = readResourceOperand(words, cursor, role);
      cursor += resource.size;
      const sampler = readDescriptorDeclaration(words, cursor, REGISTER.SAMPLER, role);
      cursor += sampler.size;
      if (cursor - at !== length) {
        fail("sample at DWORD " + at + " has length " + length + " but its operands span " + (cursor - at) + ".");
      }
      return {kind: "sample", offset: at, length, dst, coordinate, resource, sampler, dataType};
    }
    case OPCODE.SAMPLE_LOD: {
      const role = "sample_l at DWORD " + at;
      const {modifiers, cursor: operands} = readModifiers(words, at, length, role);
      const {resourceType, dataType} = parseResourceModifiers(modifiers, role);
      if (resourceType !== null && resourceType !== 3) {
        fail("unsupported resource type " + resourceType + " in " + role + ": the subset samples only 2D textures.");
      }
      if (dataType !== null) {
        for (let i = 0; i < 4; i++) {
          const type = (dataType >>> (i * 4)) & 0xf;
          if (type !== 0 && !BUFFER_COMPONENT_TYPES.has(type)) {
            fail("unsupported sample_l data type " + hex8(dataType) + " in " + role +
              ": the subset supports float, sint and uint components.");
          }
        }
      }
      const dst = readMaskedDestination(words, operands, "sample_l");
      let cursor = operands + 2;
      const coordinate = readSource(words, cursor, role);
      cursor += coordinate.size;
      const resource = readResourceOperand(words, cursor, role);
      cursor += resource.size;
      const sampler = readDescriptorDeclaration(words, cursor, REGISTER.SAMPLER, role);
      cursor += sampler.size;
      const lod = readSource(words, cursor, role);
      cursor += lod.size;
      if (cursor - at !== length) {
        fail("sample_l at DWORD " + at + " has length " + length + " but its operands span " + (cursor - at) + ".");
      }
      return {kind: "sample_l", offset: at, length, dst, coordinate, resource, sampler, lod, dataType};
    }
    case OPCODE.DISCARD: {
      if (stage !== "ps") fail("discard at DWORD " + at + " is only valid in a pixel shader.");
      const source = readSource(words, at + 1, "discard at DWORD " + at);
      if (1 + source.size !== length) {
        fail("discard at DWORD " + at + " has length " + length + " but its operands span " + (1 + source.size) + ".");
      }
      // Bit 18 selects the condition: set = discard_nz, clear = discard_z.
      return {kind: "discard", offset: at, length, source, condition: (token & 0x40000) ? "nz" : "z"};
    }
    case OPCODE.UBFE:
    case OPCODE.IBFE:
    case OPCODE.BFI:
    case OPCODE.BFREV:
    case OPCODE.COUNTBITS:
    case OPCODE.FIRSTBIT_HI:
    case OPCODE.FIRSTBIT_LO:
    case OPCODE.FIRSTBIT_SHI: {
      const name = BITFIELD_NAMES.get(opcode);
      const dst = readMaskedDestination(words, at + 1, name);
      const count = name === "bfi" ? 4 : name === "ubfe" || name === "ibfe" ? 3 : 1;
      const sources = [];
      let cursor = at + 3;
      for (let i = 0; i < count; i++) {
        const source = readSource(words, cursor, name + " at DWORD " + at);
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
        ": the subset supports only mov, mul, mad, add, ld, bfi, ubfe, ibfe, bfrev, countbits, firstbit_hi, firstbit_lo, firstbit_shi, ret, dcl_globalFlags, dcl_resource, dcl_constantbuffer, dcl_input, dcl_output, dcl_output_siv and dcl_temps.");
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
  const resourceDeclarations = new Map(), samplerDeclarations = new Map(), inputDeclarations = new Map();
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
      inputDeclarations.set(instruction.register, instruction);
    } else if (instruction.kind === "output") {
      if (outputs.has(instruction.register)) fail("duplicate output declaration o" + instruction.register + ".");
      outputs.set(instruction.register, {mask: instruction.mask, systemValue: instruction.systemValue, offset: instruction.offset});
    } else if (instruction.kind === "constantBuffer") {
      cbufferDeclarations.push(instruction);
    } else if (instruction.kind === "resource") {
      if (resourceDeclarations.has(instruction.register)) fail("duplicate dcl_resource t" + instruction.register + ".");
      if (resourceDeclarations.size >= MAX_RESOURCE_DECLARATIONS) fail("dcl_resource count exceeds the limit.");
      resourceDeclarations.set(instruction.register, instruction);
    } else if (instruction.kind === "sampler") {
      if (samplerDeclarations.has(instruction.register)) fail("duplicate dcl_sampler s" + instruction.register + ".");
      if (samplerDeclarations.size >= MAX_SAMPLER_DECLARATIONS) fail("dcl_sampler count exceeds the limit.");
      samplerDeclarations.set(instruction.register, instruction);
    } else if (instruction.kind === "temps") {
      if (tempCount !== null) fail("duplicate dcl_temps at DWORD " + at + ".");
      tempCount = instruction.count;
    } else if (instruction.kind === "ret") {
      returned = true;
    } else if (EXECUTABLE_KINDS.has(instruction.kind)) {
      instructions.push(instruction);
    }
    at += length;
  }
  if (!returned) fail("shader has no ret instruction.");
  // A constant-buffer read without any declaration is invalid DXBC; report it
  // at the operand instead of failing later on the signature.
  if (cbufferDeclarations.length === 0) {
    const read = instructions.find(instruction => instruction.sources?.some(source => source.kind === "constant"));
    if (read) fail("constant-buffer source operand in " + read.kind + " at DWORD " + read.offset + ": the shader declares no constant buffer.");
  }
  return {version, stage, inputs, outputs, instructions, cbufferDeclarations, resourceDeclarations,
    samplerDeclarations, inputDeclarations, tempCount};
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
        names.has(name) || registers.has(element.register) || ![1, 2, 3].includes(element.componentType)) {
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

function planConstantBuffers(program, reserved = [], sharedNames = null) {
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
  const used = sharedNames ?? new Set([...RESERVED_GLSL_NAMES, ...reserved, ...program.signature.inputs.map(attributeName)]);
  const uniforms = cbuffer.variables.map(variable => ({
    ...variable,
    cbuffer: cbuffer.name,
    glslType: glslTypeOf(variable),
    glslName: glslIdentifier((program.stage === "ps" ? "ps_" : "") + variable.name, used)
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

// --- Bitfield and buffer-texture lowerings ---------------------------------
//
// GLSL ES 3.00 has the bitwise operators but none of the ES 3.10 bitfield
// builtins (bitfieldInsert/Extract/Reverse/Count, findLSB/findMSB), and WebGL 2
// has no texture buffers. Both are lowered to plain ES 3.00:
//   - the bitfield family to the shift/mask polyfills below (the exact
//     functions from verification/shader-lowering-design-2026-12-21.md,
//     verified bit-equivalent to the D3D semantics on a 306-value corpus);
//   - buffer texel reads to texelFetch from an RGBA32UI 2D texture holding the
//     buffer's 32-bit words. The buffer length is a uniform, so reads past the
//     end return 0 exactly as D3D SRV reads do instead of relying on the
//     undefined out-of-range texelFetch result.
// The caller binds one RGBA32UI texture per declared buffer (row-major words,
// four words per texel) and sets the row-width and word-count uniforms.
// A typed buffer LD address is the element index, the D3D meaning (Verified:
// vkd3d passes the coordinate through unchanged to OpImageRead on a Buffer
// image, and the element size is the SRV format's); one element is
// elementWords 32-bit words, elementWords being the number of declared
// components. The resource operand swizzle picks the fetched component for
// each destination component.
// Every polyfill relies on `precision highp int;` (32-bit two's complement),
// which the emitted shaders always declare.

const BITFIELD_PRELUDE = [
  "uint bfe_u(uint v, int offset, int bits)",
  "{",
  "    int off = offset & 31;",
  "    int w = min(bits & 31, 32 - off);",
  "    if (w == 0) return 0u;",
  "    uint mask = (1u << uint(w)) - 1u;",
  "    return (v >> uint(off)) & mask;",
  "}",
  "int bfe_i(int v, int offset, int bits)",
  "{",
  "    uint u = bfe_u(uint(v), offset, bits);",
  "    int off = offset & 31;",
  "    int w = min(bits & 31, 32 - off);",
  "    if (w > 0 && w < 32 && ((u >> uint(w - 1)) & 1u) != 0u) u |= 0xFFFFFFFFu << uint(w);",
  "    return int(u);",
  "}",
  "uint bfi(uint base, uint ins, int offset, int bits)",
  "{",
  "    int off = offset & 31;",
  "    int w = min(bits & 31, 32 - off);",
  "    if (w == 0) return base;",
  "    uint mask = ((1u << uint(w)) - 1u) << uint(off);",
  "    return (base & ~mask) | ((ins << uint(off)) & mask);",
  "}",
  "uint brev(uint v)",
  "{",
  "    v = ((v >> 1u) & 0x55555555u) | ((v & 0x55555555u) << 1u);",
  "    v = ((v >> 2u) & 0x33333333u) | ((v & 0x33333333u) << 2u);",
  "    v = ((v >> 4u) & 0x0F0F0F0Fu) | ((v & 0x0F0F0F0Fu) << 4u);",
  "    v = ((v >> 8u) & 0x00FF00FFu) | ((v & 0x00FF00FFu) << 8u);",
  "    return (v >> 16u) | (v << 16u);",
  "}",
  "int msb_u(uint v)",
  "{",
  "    if (v == 0u) return -1;",
  "    int r = 0;",
  "    if (v >= 0x10000u) { v >>= 16u; r += 16; }",
  "    if (v >= 0x100u)   { v >>= 8u;  r += 8;  }",
  "    if (v >= 0x10u)    { v >>= 4u;  r += 4;  }",
  "    if (v >= 0x4u)     { v >>= 2u;  r += 2;  }",
  "    if (v >= 0x2u)    { r += 1; }",
  "    return r;",
  "}",
  "int lsb_u(uint v) { return v == 0u ? -1 : msb_u(v & (0u - v)); }",
  "int popc(uint v)",
  "{",
  "    v = v - ((v >> 1u) & 0x55555555u);",
  "    v = (v & 0x33333333u) + ((v >> 2u) & 0x33333333u);",
  "    v = (v + (v >> 4u)) & 0x0F0F0F0Fu;",
  "    return int((v * 0x01010101u) >> 24u);",
  "}",
  "int msb_i(int v) { return v < 0 ? msb_u(~uint(v)) : msb_u(uint(v)); }",
  "uvec4 bfe_u4(uvec4 v, ivec4 offset, ivec4 bits) { return uvec4(bfe_u(v.x, offset.x, bits.x), bfe_u(v.y, offset.y, bits.y), bfe_u(v.z, offset.z, bits.z), bfe_u(v.w, offset.w, bits.w)); }",
  "ivec4 bfe_i4(ivec4 v, ivec4 offset, ivec4 bits) { return ivec4(bfe_i(v.x, offset.x, bits.x), bfe_i(v.y, offset.y, bits.y), bfe_i(v.z, offset.z, bits.z), bfe_i(v.w, offset.w, bits.w)); }",
  "uvec4 bfi4(uvec4 base, uvec4 ins, ivec4 offset, ivec4 bits) { return uvec4(bfi(base.x, ins.x, offset.x, bits.x), bfi(base.y, ins.y, offset.y, bits.y), bfi(base.z, ins.z, offset.z, bits.z), bfi(base.w, ins.w, offset.w, bits.w)); }",
  "uvec4 brev4(uvec4 v) { return uvec4(brev(v.x), brev(v.y), brev(v.z), brev(v.w)); }",
  "ivec4 popc4(uvec4 v) { return ivec4(popc(v.x), popc(v.y), popc(v.z), popc(v.w)); }",
  "ivec4 msb_u4(uvec4 v) { return ivec4(msb_u(v.x), msb_u(v.y), msb_u(v.z), msb_u(v.w)); }",
  "ivec4 lsb_u4(uvec4 v) { return ivec4(lsb_u(v.x), lsb_u(v.y), lsb_u(v.z), lsb_u(v.w)); }",
  "ivec4 msb_i4(ivec4 v) { return ivec4(msb_i(v.x), msb_i(v.y), msb_i(v.z), msb_i(v.w)); }"
];

const BUFFER_PRELUDE = [
  "// One 32-bit word of a buffer stored as packed RGBA32UI texels (4 words per",
  "// texel, row width 1 << wlog2 texels). Out-of-range reads return 0 as in D3D.",
  "uint buf_word(highp usampler2D buf, highp int wlog2, highp int words, uint word)",
  "{",
  "    if (word >= uint(words)) return 0u;",
  "    uint w = uint(wlog2);",
  "    uint rowMask = (1u << w) - 1u;",
  "    highp uvec4 texel = texelFetch(buf, ivec2(int((word >> 2u) & rowMask), int(word >> (w + 2u))), 0);",
  "    return texel[int(word & 3u)];",
  "}"
];

// Names the emitted GLSL reserves for itself: builtins used by the generated
// expressions, the lowering helpers, and the local names. A reflected uniform
// that collides is renamed by glslIdentifier.
const RESERVED_GLSL_NAMES = [
  "value_0", "value_1", "value_2", "value_3",
  "position", "uintBitsToFloat", "intBitsToFloat", "floatBitsToUint", "floatBitsToInt", "texelFetch", "texture", "textureLod", "min",
  "bfe_u", "bfe_i", "bfi", "brev", "msb_u", "lsb_u", "popc", "msb_i",
  "bfe_u4", "bfe_i4", "bfi4", "brev4", "popc4", "msb_u4", "lsb_u4", "msb_i4", "buf_word"
];

function maskText(mask) {
  let text = "";
  for (let i = 0; i < 4; i++) if (mask & (1 << i)) text += "xyzw"[i];
  return text;
}

// The component indices of a mask in ascending order: 0b0101 -> [0, 2].
function componentList(mask) {
  const components = [];
  for (let component = 0; component < 4; component++) if (mask & (1 << component)) components.push(component);
  return components;
}

// A GLSL vector type of `count` components with the varying's component type.
// One component is a scalar (float/uint/int); GLSL has no vec1.
function glslVectorType(componentType, count) {
  if (count === 1) return componentType === 1 ? "uint" : componentType === 2 ? "int" : "float";
  return (componentType === 1 ? "uvec" : componentType === 2 ? "ivec" : "vec") + count;
}

// The viewer's compatibility fill for a component the vertex stage never
// writes: 0 for x/y/z and 1 for w. D3D11 does not define these components -
// the Direct3D 11.3 Functional Specification section 4.4.3.2 says missing
// stage-to-stage data "is undefined" (Verified, specification) - so this is a
// deterministic viewer policy (Verified deterministic), not a reproduction of
// D3D11 or original-console behaviour (Unknown). The documented 0/1 defaults
// are for memory-to-stage fetches (sections 4.4.3.1 and 19.1.3.3), not for
// shader-to-shader interfaces.
function defaultComponentLiteral(componentType, component) {
  const one = component === 3;
  if (componentType === 1) return one ? "1u" : "0u";
  if (componentType === 2) return one ? "1" : "0";
  return one ? "1.0" : "0.0";
}

// The source components a read actually touches: for each destination
// component in dstMask, the swizzled source component it selects.
function referencedComponents(swizzle, dstMask) {
  let mask = 0;
  for (let component = 0; component < 4; component++) {
    if (dstMask & (1 << component)) mask |= 1 << ((swizzle >>> (component * 2)) & 3);
  }
  return mask;
}

// The GLSL binding of an input register: a vertex attribute in the vertex
// stage, a varying in the pixel stage (both resolved by the stage planner).
function inputBinding(program, source, role) {
  const binding = program.inputNames?.get(source.register);
  if (!binding) fail("input v" + source.register + " has no GLSL binding in " + role + ".");
  return binding;
}

// The unswizzled vec4 expression of a source operand.
function sourceBaseExpression(source, program, constantPlan, role) {
  if (source.kind === "input") {
    if (!program.inputs.has(source.register)) fail("source v" + source.register + " is read without a dcl_input declaration in " + role + ".");
    const binding = inputBinding(program, source, role);
    if (binding.systemValue) {
      fail("unsupported: " + role + " reads SV_Position. gl_FragCoord is y-up from the bottom-left while D3D SV_Position is y-down window space; the subset keeps it as an unused declaration only.");
    }
    return binding.componentType === 3 ? binding.name : "uintBitsToFloat(uvec4(" + binding.name + "))";
  }
  if (source.kind === "temp") return "uintBitsToFloat(r" + source.register + ")";
  if (source.kind === "constant") return constantRegisterExpression(constantPlan, source.register, 0xe4, role);
  fail("unsupported source operand in " + role + ".");
}

function immediateComponent(source, component) {
  return source.scalar ? source.values[0] : source.values[component];
}

function sourceFloatExpression(source, program, constantPlan, role) {
  if (source.kind === "immediate") {
    return "vec4(" + [0, 1, 2, 3].map(component => floatLiteral(immediateComponent(source, component))).join(", ") + ")";
  }
  return sourceBaseExpression(source, program, constantPlan, role) + swizzleSuffix(source.swizzle);
}

function sourceComponentExpression(source, component, program, constantPlan, role) {
  if (source.kind === "immediate") return floatLiteral(immediateComponent(source, component));
  return sourceBaseExpression(source, program, constantPlan, role) + "." + swizzleText(source.swizzle)[component];
}

function sourceIntExpression(source, signed, program, constantPlan, role) {
  if (source.kind === "input") {
    const binding = inputBinding(program, source, role);
    if (binding.componentType !== 3) {
      const raw = "uvec4(" + binding.name + swizzleSuffix(source.swizzle) + ")";
      return signed ? "ivec4(" + raw + ")" : raw;
    }
  }
  if (source.kind === "temp") {
    const raw = "r" + source.register + swizzleSuffix(source.swizzle);
    return signed ? "ivec4(" + raw + ")" : raw;
  }
  if (source.kind === "immediate") {
    const values = [0, 1, 2, 3].map(component => immediateComponent(source, component));
    return signed
      ? "ivec4(" + values.map(value => (value | 0) === -2147483648 ? "int(0x80000000u)" : String(value | 0)).join(", ") + ")"
      : "uvec4(" + values.map(value => (value >>> 0) + "u").join(", ") + ")";
  }
  return (signed ? "floatBitsToInt(" : "floatBitsToUint(") + sourceFloatExpression(source, program, constantPlan, role) + ")";
}

function sourceIntComponent(source, component, signed, program, constantPlan, role) {
  if (source.kind === "input") {
    const binding = inputBinding(program, source, role);
    if (binding.componentType !== 3) {
      const raw = "uint(" + binding.name + "." + swizzleText(source.swizzle)[component] + ")";
      return signed ? "int(" + raw + ")" : raw;
    }
  }
  if (source.kind === "temp") {
    const raw = "r" + source.register + "." + swizzleText(source.swizzle)[component];
    return signed ? "int(" + raw + ")" : raw;
  }
  if (source.kind === "immediate") {
    const value = immediateComponent(source, component);
    return signed ? ((value | 0) === -2147483648 ? "int(0x80000000u)" : String(value | 0)) : (value >>> 0) + "u";
  }
  return (signed ? "floatBitsToInt(" : "floatBitsToUint(") + sourceComponentExpression(source, component, program, constantPlan, role) + ")";
}

function bitfieldVectorExpression(instruction, program, constantPlan, role) {
  const sources = instruction.sources;
  const u = index => sourceIntExpression(sources[index], false, program, constantPlan, role);
  const s = index => sourceIntExpression(sources[index], true, program, constantPlan, role);
  switch (instruction.kind) {
    case "bfi": return "bfi4(" + u(3) + ", " + u(2) + ", " + s(1) + ", " + s(0) + ")";
    case "ubfe": return "bfe_u4(" + u(2) + ", " + s(1) + ", " + s(0) + ")";
    case "ibfe": return "uvec4(bfe_i4(" + s(2) + ", " + s(1) + ", " + s(0) + "))";
    case "bfrev": return "brev4(" + u(0) + ")";
    case "countbits": return "uvec4(popc4(" + u(0) + "))";
    case "firstbit_hi": return "uvec4(msb_u4(" + u(0) + "))";
    case "firstbit_lo": return "uvec4(lsb_u4(" + u(0) + "))";
    case "firstbit_shi": return "uvec4(msb_i4(" + s(0) + "))";
  }
  fail("unsupported bitfield instruction " + instruction.kind + ".");
}

function bitfieldComponentExpression(instruction, component, program, constantPlan, role) {
  const sources = instruction.sources;
  const u = index => sourceIntComponent(sources[index], component, false, program, constantPlan, role);
  const s = index => sourceIntComponent(sources[index], component, true, program, constantPlan, role);
  switch (instruction.kind) {
    case "bfi": return "bfi(" + u(3) + ", " + u(2) + ", " + s(1) + ", " + s(0) + ")";
    case "ubfe": return "bfe_u(" + u(2) + ", " + s(1) + ", " + s(0) + ")";
    case "ibfe": return "uint(bfe_i(" + s(2) + ", " + s(1) + ", " + s(0) + "))";
    case "bfrev": return "brev(" + u(0) + ")";
    case "countbits": return "uint(popc(" + u(0) + "))";
    case "firstbit_hi": return "uint(msb_u(" + u(0) + "))";
    case "firstbit_lo": return "uint(lsb_u(" + u(0) + "))";
    case "firstbit_shi": return "uint(msb_i(" + s(0) + "))";
  }
  fail("unsupported bitfield instruction " + instruction.kind + ".");
}

// One uniform set per declared buffer resource: the word texture, its row
// width (log2 texels) and its valid word count.
function planBuffers(program) {
  return [...program.resourceDeclarations.values()].filter(declaration => declaration.dimension === 1).map(declaration => ({
    register: declaration.register,
    semantic: "t" + declaration.register,
    uniform: (program.stage === "ps" ? "u_ps_buf_t" : "u_buf_t") + declaration.register,
    wlog2Uniform: (program.stage === "ps" ? "u_ps_buf_t" : "u_buf_t") + declaration.register + "_wlog2",
    wordsUniform: (program.stage === "ps" ? "u_ps_buf_t" : "u_buf_t") + declaration.register + "_words",
    elementWords: declaration.elementWords,
    componentTypes: declaration.componentTypes,
    offset: declaration.offset
  }));
}

// One entry per declared 2D texture resource (dcl_resource, dimension
// TEXTURE2D). The sampler identity is kept separate: a texture is only ever
// sampled through the combined binding planCombinedSamplers builds.
function planTextures(program) {
  return [...program.resourceDeclarations.values()]
    .filter(declaration => declaration.dimension === 3)
    .map(declaration => ({
      register: declaration.register,
      semantic: "t" + declaration.register,
      componentTypes: declaration.componentTypes,
      componentType: declaration.componentTypes[0] === 4 ? "uint" : declaration.componentTypes[0] === 3 ? "sint" : "float",
      offset: declaration.offset
    }));
}

// Combined texture-sampler bindings: GLSL ES 3.00 has one opaque sampler that
// carries both the texture and the sampler state, so each distinct (texture,
// sampler) pair the shader samples becomes one uniform. The pair is the IR
// identity - the texture and sampler registers stay separate on the
// instruction - and the table is what a later resource-consolidation pass
// would rewrite.
function planCombinedSamplers(program, texturePlan) {
  const combined = new Map();
  for (const instruction of program.instructions) {
    if (instruction.kind !== "sample" && instruction.kind !== "sample_l") continue;
    const texture = texturePlan.find(entry => entry.register === instruction.resource.register);
    // Undeclared resources are reported by the statement planner with the
    // instruction's DWORD offset; the binding table only holds valid pairs.
    if (!texture || !program.samplerDeclarations.has(instruction.sampler.register)) continue;
    const key = instruction.resource.register + ":" + instruction.sampler.register;
    if (!combined.has(key)) {
      combined.set(key, {
        stage: program.stage,
        texture: instruction.resource.register,
        sampler: instruction.sampler.register,
        uniform: (program.stage === "vs" ? "u_vs_tex_t" : "u_tex_t") + instruction.resource.register + "_s" + instruction.sampler.register,
        type: texture.componentType === "uint" ? "usampler2D" : texture.componentType === "sint" ? "isampler2D" : "sampler2D"
      });
    }
  }
  return [...combined.values()];
}

// --- stage body planning ---------------------------------------------------

// Plans the instruction stream shared by both stages. env carries the
// stage-specific bindings:
//   stage: "vs" | "ps"
//   inputNames: Map register -> {name, componentType} or {name: null,
//     systemValue: true} for a declared-but-unreadable system value
//   outputs: Map register -> {kind: "position" | "output", name}
// Returns the GLSL statements, the lowering flags and the resource plans.
function planBody(program, env) {
  const bufferPlan = planBuffers(program);
  const texturePlan = planTextures(program);
  const combinedPlan = planCombinedSamplers(program, texturePlan);
  const constantPlan = planConstantBuffers(program, [
    ...bufferPlan.flatMap(buffer => [buffer.uniform, buffer.wlog2Uniform, buffer.wordsUniform]),
    ...combinedPlan.map(combined => combined.uniform)
  ], env.sharedNames);
  const written = new Map();
  const statements = [];
  let positionWrites = 0;
  const writtenOutputs = new Set();
  let usesBitfield = false, usesBufferWords = false, usesSampling = false, usesDiscard = false;
  const markWritten = (target, mask) => written.set(target, (written.get(target) ?? 0) | mask);

  const requireWritten = (source, dstMask, role) => {
    if (source.kind === "input") {
      const mask = program.inputs.get(source.register);
      if (mask === undefined) fail("source v" + source.register + " is read without a dcl_input declaration in " + role + ".");
      const binding = env.inputNames.get(source.register);
      if (!binding) fail("input v" + source.register + " has no GLSL binding in " + role + ".");
      if (binding.systemValue) {
        fail("unsupported: " + role + " reads SV_Position. gl_FragCoord is y-up from the bottom-left while D3D SV_Position is y-down window space; the subset keeps it as an unused declaration only.");
      }
      const need = referencedComponents(source.swizzle, dstMask);
      if (need & ~mask) {
        fail("source v" + source.register + " in " + role + " reads components outside its declared mask " + hex8(mask) + ".");
      }
    } else if (source.kind === "temp") {
      if (program.tempCount !== null && source.register >= program.tempCount) {
        fail("temp r" + source.register + " exceeds dcl_temps " + program.tempCount + " in " + role + ".");
      }
      const need = referencedComponents(source.swizzle, dstMask);
      if (need & ~(written.get(source.register) ?? 0)) fail("temp r" + source.register + " is read before it is written in " + role + ".");
    }
  };

  const planDestination = (dst, role) => {
    if (dst.type === REGISTER.TEMP) {
      if (program.tempCount === null) fail("temp r" + dst.register + " is written without dcl_temps in " + role + ".");
      if (dst.register >= program.tempCount) fail("temp r" + dst.register + " exceeds dcl_temps " + program.tempCount + " in " + role + ".");
      return;
    }
    const output = env.outputs.get(dst.register);
    if (!output) fail("output o" + dst.register + " is written in " + role + " but the shader declares no dcl_output for it.");
    if (output.kind === "position") {
      if (dst.mask !== FULL_MASK) {
        fail("unsupported partial write mask " + hex8(dst.mask) + " in " + role + ": SV_Position is written as full xyzw.");
      }
      if (++positionWrites > 1) fail("the SV_Position output is written more than once (second write in " + role + ").");
    } else {
      if (writtenOutputs.has(dst.register)) fail("output o" + dst.register + " is written more than once (second write in " + role + ").");
      writtenOutputs.add(dst.register);
    }
  };

  const assign = (dst, expression) => {
    if (dst.type === REGISTER.OUTPUT) {
      const output = env.outputs.get(dst.register);
      if (output.kind === "position") {
        statements.push("vec4 position = uintBitsToFloat(" + expression + ");");
        return;
      }
      const value = output.componentType === 1 ? expression
        : output.componentType === 2 ? "ivec4(" + expression + ")"
        : "uintBitsToFloat(" + expression + ")";
      // A reconciled varying is declared with only the components the vertex
      // stage writes, so the write is truncated to that interface type.
      statements.push(output.name + " = " + (output.writeSwizzle ? "(" + value + ")" + output.writeSwizzle : value) + ";");
      return;
    }
    if (dst.mask === FULL_MASK) {
      statements.push("r" + dst.register + " = " + expression + ";");
    } else {
      const mask = maskText(dst.mask);
      statements.push("r" + dst.register + "." + mask + " = (" + expression + ")." + mask + ";");
    }
    markWritten(dst.register, dst.mask);
  };

  for (const instruction of program.instructions) {
    const role = instruction.kind + " at DWORD " + instruction.offset;
    if (instruction.kind === "mov" || instruction.kind === "mul" ||
        instruction.kind === "mad" || instruction.kind === "add") {
      for (const source of instruction.sources) requireWritten(source, instruction.dst.mask === undefined ? FULL_MASK : instruction.dst.mask, role);
      const sources = instruction.sources.map(source => instruction.kind === "mov"
        ? sourceIntExpression(source, false, program, constantPlan, role)
        : sourceFloatExpression(source, program, constantPlan, role));
      planDestination(instruction.dst, role);
      const expression = instructionExpression(instruction.kind, sources);
      assign(instruction.dst, instruction.kind === "mov" ? expression : "floatBitsToUint(" + expression + ")");
    } else if (instruction.kind === "ld") {
      const declaration = program.resourceDeclarations.get(instruction.resource.register);
      if (!declaration) {
        fail("ld at DWORD " + instruction.offset + " reads t" + instruction.resource.register +
          " without a dcl_resource declaration.");
      }
      if (declaration.dimension !== 1) {
        fail("ld at DWORD " + instruction.offset + " reads t" + declaration.register +
          ", which dcl_resource at DWORD " + declaration.offset + " declares as resource type " +
          declaration.dimension + ": the subset loads only buffer resources.");
      }
      const buffer = bufferPlan.find(entry => entry.register === instruction.resource.register);
      if (instruction.dataType !== null) {
        for (let i = 0; i < 4; i++) {
          const type = (instruction.dataType >>> (i * 4)) & 0xf;
          if (type !== 0 && type !== declaration.componentTypes[i]) {
            fail("ld at DWORD " + instruction.offset + " declares data type " + hex8(instruction.dataType) +
              " but dcl_resource t" + declaration.register + " at DWORD " + declaration.offset + " declares " +
              hex8(declaration.componentTypes.reduce((bits, value, index) => bits | (value << (index * 4)), 0)) + ".");
          }
        }
      }
      requireWritten(instruction.address, 0x1, role);
      planDestination(instruction.dst, role);
      const address = sourceIntComponent(instruction.address, 0, false, program, constantPlan, role);
      const fetchWord = word => "buf_word(" + buffer.uniform + ", " + buffer.wlog2Uniform +
        ", " + buffer.wordsUniform + ", " + word + ")";
      const words = [0, 1, 2, 3].map(component => {
        if (instruction.dst.type !== REGISTER.OUTPUT && !(instruction.dst.mask & (1 << component))) return null;
        const texelComponent = (instruction.resource.swizzle >>> (component * 2)) & 3;
        if (texelComponent >= declaration.elementWords) {
          fail("ld at DWORD " + instruction.offset + " reads component " + texelComponent + " of t" +
            declaration.register + ", which dcl_resource declares with " + declaration.elementWords + " component(s).");
        }
        const stride = declaration.elementWords + "u";
        return "((" + address + ") < uint(" + buffer.wordsUniform + ") / " + stride + " ? (" + address + ") * " + stride +
          (texelComponent ? " + " + texelComponent + "u" : "") + " : uint(" + buffer.wordsUniform + "))";
      });
      usesBufferWords = true;
      if (instruction.dst.type === REGISTER.OUTPUT) {
        assign(instruction.dst, "uvec4(" + words.map(fetchWord).join(", ") + ")");
      } else {
        statements.push("{");
        for (let component = 0; component < 4; component++) {
          if (instruction.dst.mask & (1 << component))
            statements.push("uint value_" + component + " = " + fetchWord(words[component]) + ";");
        }
        for (let component = 0; component < 4; component++) {
          if (!(instruction.dst.mask & (1 << component))) continue;
          statements.push("r" + instruction.dst.register + "." + "xyzw"[component] + " = value_" + component + ";");
          markWritten(instruction.dst.register, 1 << component);
        }
        statements.push("}");
      }
    } else if (instruction.kind === "sample" || instruction.kind === "sample_l") {
      if (instruction.kind === "sample" && env.stage !== "ps") {
        fail("implicit-LOD sampling in " + role + " is only valid in a pixel shader; the vertex stage has no derivatives, use sample_l.");
      }
      const texture = texturePlan.find(entry => entry.register === instruction.resource.register);
      if (!texture) fail(instruction.kind + " at DWORD " + instruction.offset + " reads t" + instruction.resource.register + " without a dcl_resource texture2d declaration.");
      const sampler = program.samplerDeclarations.get(instruction.sampler.register);
      if (!sampler) fail(instruction.kind + " at DWORD " + instruction.offset + " reads s" + instruction.sampler.register + " without a dcl_sampler declaration.");
      if (sampler.comparison) fail(instruction.kind + " at DWORD " + instruction.offset + " uses the comparison sampler s" + instruction.sampler.register + ": comparison sampling (sample_c) is outside the subset.");
      const combined = combinedPlan.find(entry => entry.texture === instruction.resource.register && entry.sampler === instruction.sampler.register);
      requireWritten(instruction.coordinate, 0x3, role);
      planDestination(instruction.dst, role);
      const coordinate = "vec2(" + sourceComponentExpression(instruction.coordinate, 0, program, constantPlan, role) +
        ", " + sourceComponentExpression(instruction.coordinate, 1, program, constantPlan, role) + ")";
      let expression;
      if (instruction.kind === "sample") {
        expression = "texture(" + combined.uniform + ", " + coordinate + ")";
      } else {
        requireWritten(instruction.lod, 0x1, role);
        const lod = sourceComponentExpression(instruction.lod, 0, program, constantPlan, role);
        expression = "textureLod(" + combined.uniform + ", " + coordinate + ", " + lod + ")";
      }
      if (texture.componentType === "float") expression = "floatBitsToUint(" + expression + ")";
      else if (texture.componentType === "sint") expression = "uvec4(" + expression + ")";
      if (instruction.resource.swizzle !== 0xe4) expression += "." + swizzleText(instruction.resource.swizzle);
      usesSampling = true;
      assign(instruction.dst, expression);
    } else if (instruction.kind === "discard") {
      // The predicate is the first component of the swizzled source tested as
      // a 32-bit word (Verified natively: discard_nz/.wwww discarded on w,
      // discard_z/.xxxx on x). It is a real discard (coverage), never an
      // alpha-0 write. Whether D3D compares the value as an integer or as a
      // float is Unknown for -0.0 and NaN: the emitted test is on the bit
      // pattern, which differs from a float compare for -0.0 (discard_z) and
      // for NaN (discard_nz).
      requireWritten(instruction.source, 0x1, role);
      const condition = sourceIntComponent(instruction.source, 0, false, program, constantPlan, role);
      usesDiscard = true;
      statements.push("if (" + condition + (instruction.condition === "nz" ? " != 0u" : " == 0u") + ") discard;");
    } else {
      for (const source of instruction.sources) requireWritten(source, instruction.dst.mask, role);
      planDestination(instruction.dst, role);
      usesBitfield = true;
      if (instruction.dst.mask === FULL_MASK) {
        assign(instruction.dst, bitfieldVectorExpression(instruction, program, constantPlan, role));
      } else {
        statements.push("{");
        for (let component = 0; component < 4; component++) {
          if (instruction.dst.mask & (1 << component))
            statements.push("uint value_" + component + " = " + bitfieldComponentExpression(instruction, component, program, constantPlan, role) + ";");
        }
        for (let component = 0; component < 4; component++) {
          if (!(instruction.dst.mask & (1 << component))) continue;
          statements.push("r" + instruction.dst.register + "." + "xyzw"[component] + " = value_" + component + ";");
          markWritten(instruction.dst.register, 1 << component);
        }
        statements.push("}");
      }

    }
  }
  return {statements, positionWrites, outputWrites: writtenOutputs.size, usesBitfield, usesBufferWords, usesSampling, usesDiscard,
    constantPlan, bufferPlan, texturePlan, combinedPlan};
}

// Validates the vertex subset and returns everything codegen needs: the
// uniform tables, the temp count and the GLSL statements in DWORD order.
// Destination masks: arithmetic and mov keep the full-register discipline;
// ld, sample and the bitfield family accept D3D's partial masks on temp
// registers (real shader code uses them pervasively) and full masks on the
// output registers.
function validateVertexPosition(program) {
  const declared = [...program.outputs.entries()];
  const position = declared.find(([, output]) => output.systemValue === SYSTEM_VALUE_POSITION);
  if (!position) fail("the vertex subset declares exactly one output (SV_Position); found " + declared.length + ".");
  const [register, output] = position;
  if (output.mask !== FULL_MASK) fail("SV_Position must be declared with the full xyzw mask.");
  const element = signatureElement(program.signature.outputs, register, "vertex output");
  if (element.name.toUpperCase() !== "SV_POSITION" || element.index !== 0 ||
      element.componentType !== 3 || maskBits(element.mask) !== FULL_MASK) {
    fail("the vertex output signature must describe a float4 SV_Position.");
  }
  if (element.systemValue !== SYSTEM_VALUE_POSITION) {
    fail("dcl_output_siv o" + register + " is SV_Position but the OSGN element " + element.name + element.index + " is not.");
  }
  return {register, output};
}

function planVertex(program, linkage, sharedNames) {
  const {register} = validateVertexPosition(program);
  if (program.instructions.length === 0) fail("the vertex shader has no executable instructions.");
  const inputNames = new Map(program.signature.inputs.map(input => [input.register, {
    name: attributeName(input), componentType: input.componentType
  }]));
  const varyingByRegister = new Map(linkage.varyings.map(varying => [varying.vsRegister, varying]));
  const outputs = new Map();
  for (const [target, declaration] of program.outputs) {
    if (declaration.systemValue === SYSTEM_VALUE_POSITION) {
      outputs.set(target, {kind: "position", name: "position"});
      continue;
    }
    const outputElement = signatureElement(program.signature.outputs, target, "vertex output");
    if (outputElement.name.toUpperCase().startsWith("SV_")) {
      fail("unsupported vertex shader system value " + outputElement.name + outputElement.index + ": only SV_Position is supported.");
    }
    const varying = varyingByRegister.get(target);
    // A reconciled varying is declared with the vertex output's own component
    // mask on both stages (the pixel input is truncated to it), so the vertex
    // write is truncated to the same interface type.
    const interfaceMask = varying?.reconciled ? maskBits(varying.vsMask) : FULL_MASK;
    outputs.set(target, {
      kind: "output",
      register: target,
      name: varying ? varying.name : "v_" + outputElement.name.toLowerCase() + outputElement.index,
      componentType: outputElement.componentType,
      interpolation: varying ? varying.interpolation : outputElement.componentType === 3 ? "smooth" : "flat",
      interfaceMask,
      writeSwizzle: interfaceMask === FULL_MASK ? "" : "." + componentList(interfaceMask).map(component => "xyzw"[component]).join("")
    });
  }
  program.inputNames = inputNames;
  const body = planBody(program, {stage: "vs", inputNames, outputs, sharedNames});
  if (body.positionWrites !== 1) fail("the vertex shader never writes its SV_Position output.");
  return {
    positionRegister: register,
    uniforms: body.constantPlan.uniforms,
    cbuffers: body.constantPlan.cbuffers,
    buffers: body.bufferPlan,
    combinedSamplers: body.combinedPlan,
    varyingsOut: [...outputs.values()].filter(entry => entry.kind === "output"),
    usesBitfield: body.usesBitfield,
    usesBufferWords: body.usesBufferWords,
    usesSampling: body.usesSampling,
    tempCount: program.tempCount ?? 0,
    statements: body.statements
  };
}

// Validates the pixel shape. The P0 shape (one mov of an immediate to the
// target) keeps its compact emission; any other supported instruction stream
// goes through the same body planner as the vertex stage, with linked
// varyings as inputs and the single SV_Target as the only output.
function planPixel(program, linkage, sharedNames) {
  const declared = [...program.outputs.entries()];
  if (declared.length !== 1) {
    const extra = declared[1];
    fail("the pixel subset declares exactly one output (SV_Target); found " + declared.length +
      (extra ? " (extra declaration at DWORD " + extra[1].offset + ")" : "") + ".");
  }
  const [register, declaration] = declared[0];
  const element = signatureElement(program.signature.outputs, register, "pixel output");
  if (element.name.toUpperCase() !== "SV_TARGET" || element.index !== 0 ||
      element.componentType !== 3 || maskBits(element.mask) !== FULL_MASK || declaration.mask !== FULL_MASK) {
    fail("the pixel output signature must describe a float4 SV_Target0.");
  }
  if (program.instructions.length === 1 && program.instructions[0].kind === "mov" &&
      program.instructions[0].dst.type === REGISTER.OUTPUT && program.instructions[0].dst.register === register &&
      program.instructions[0].dst.mask === FULL_MASK && program.instructions[0].sources[0].kind === "immediate") {
    return {targetRegister: register, element, fast: true, values: program.instructions[0].sources[0].values};
  }
  const varyingByRegister = new Map(linkage.varyings.map(varying => [varying.psRegister, varying]));
  const inputNames = new Map();
  const varyingsIn = [];
  const prologue = [];
  for (const [source, inputDeclaration] of program.inputDeclarations) {
    const inputElement = signatureElement(program.signature.inputs, source, "pixel input");
    if (inputElement.systemValue === SYSTEM_VALUE_POSITION) {
      inputNames.set(source, {name: null, systemValue: true});
      continue;
    }
    const varying = varyingByRegister.get(source);
    if (!varying) {
      // The vertex stage never writes this input: no varying is declared and
      // the body reads a full local of the viewer's compatibility fill.
      const fixed = reserveLocalName("v_" + inputElement.name.toLowerCase() + inputElement.index + "_fixed", sharedNames);
      prologue.push(defaultedInputStatement(fixed, inputElement.componentType));
      inputNames.set(source, {name: fixed, componentType: inputElement.componentType});
      continue;
    }
    const interfaceMask = varying.reconciled ? maskBits(varying.vsMask) : FULL_MASK;
    let name = varying.name;
    if (varying.reconciled) {
      // The declaration keeps the truncated interface name; the body reads
      // the full register reconstructed by the prologue.
      name = reserveLocalName(varying.name + "_fixed", sharedNames);
      prologue.push(reconciledInputStatement(varying, name, inputElement.componentType));
    }
    inputNames.set(source, {name, componentType: inputElement.componentType, interpolation: varying.interpolation});
    varyingsIn.push({register: source, name: varying.name, componentType: inputElement.componentType,
      interpolation: varying.interpolation, interfaceMask});
  }
  const outputs = new Map([[register, {kind: "output", name: "o_target" + element.index, componentType: 3}]]);
  program.inputNames = inputNames;
  const body = planBody(program, {stage: "ps", inputNames, outputs, sharedNames});
  if (body.outputWrites !== 1) fail("the pixel shader never writes its SV_Target output.");
  return {
    targetRegister: register, element, fast: false,
    uniforms: body.constantPlan.uniforms,
    cbuffers: body.constantPlan.cbuffers,
    buffers: body.bufferPlan,
    combinedSamplers: body.combinedPlan,
    varyingsIn,
    prologue,
    usesBitfield: body.usesBitfield,
    usesBufferWords: body.usesBufferWords,
    usesSampling: body.usesSampling,
    tempCount: program.tempCount ?? 0,
    statements: body.statements
  };
}

// A generated local name reserved against the shared GLSL namespace.
function reserveLocalName(base, used) {
  let name = base;
  for (let suffix = 2; used.has(name); suffix++) name = base + "_" + suffix;
  used.add(name);
  return name;
}

// A pixel input the vertex stage never writes: the whole register gets the
// viewer's compatibility fill (0 for x/y/z, 1 for w). D3D11 leaves it
// undefined (Verified, specification 4.4.3.2); the fill is deterministic but
// does not reproduce D3D11 or original-console behaviour (Unknown).
function defaultedInputStatement(name, componentType) {
  const type = varyingType(componentType);
  const parts = [0, 1, 2, 3].map(component => defaultComponentLiteral(componentType, component));
  return type + " " + name + " = " + type + "(" + parts.join(", ") + ");";
}

// The pixel-shader prologue for a reconciled input: the interface is the
// vertex output type, so the full register is reconstructed from its written
// components and every other component gets the viewer's compatibility fill
// (0 for x/y/z, 1 for w). D3D11 leaves those components undefined (Verified,
// specification 4.4.3.2); the fill is deterministic (Verified) and not a
// reproduction of D3D11 or original-console behaviour (Unknown). Supporting
// evidence only: oracle5 found w of one covered pair insensitive within its
// tested conditions, which is not proof for other values or pairs.
function reconciledInputStatement(varying, name, componentType) {
  const written = componentList(maskBits(varying.vsMask));
  const type = varyingType(componentType);
  const parts = [0, 1, 2, 3].map(component => {
    const rank = written.indexOf(component);
    if (rank < 0) return defaultComponentLiteral(componentType, component);
    // A one-component interface is a scalar: GLSL has no scalar .x swizzle.
    return written.length === 1 ? varying.name : varying.name + "." + "xyzw"[rank];
  });
  return type + " " + name + " = " + type + "(" + parts.join(", ") + ");";
}

// Interpolation qualifiers: the PS declaration decides, the VS output must
// match. GLSL ES 3.00 has flat and smooth (and centroid); noperspective and
// sample need extensions the subset does not emit. Integer varyings must be
// flat. Attaches the qualifier to each linkage varying.
function resolveInterpolation(ps, linkage) {
  for (const varying of linkage.varyings) {
    const declaration = ps.inputDeclarations.get(varying.psRegister);
    const element = signatureElement(ps.signature.inputs, varying.psRegister, "pixel input");
    if (!declaration) fail("pixel input v" + varying.psRegister + " is linked but never declared with dcl_input_ps.");
    const mode = declaration.interpolation;
    const label = INTERPOLATION_LABELS.get(mode) ?? ("mode " + mode);
    let qualifier;
    if (mode === INTERPOLATION.CONSTANT) qualifier = "flat";
    else if (mode === INTERPOLATION.LINEAR) qualifier = "smooth";
    else fail("unsupported interpolation mode " + label + " on v" + varying.psRegister + " at DWORD " + declaration.offset +
      ": the subset supports linear and constant interpolation only.");
    if (element.componentType !== 3 && qualifier !== "flat") {
      fail("integer varying " + element.name + element.index + " at DWORD " + declaration.offset + " must use constant (flat) interpolation.");
    }
    varying.interpolation = qualifier;
  }
}
function varyingType(componentType, mask = FULL_MASK) {
  const count = componentList(mask).length;
  if (count === 0) fail("cannot emit a varying with an empty component mask.");
  return glslVectorType(componentType, count);
}
function varyingQualifier(interpolation) {
  return interpolation === "flat" ? "flat " : "";
}
function emitVarying(lines, direction, name, componentType, interpolation, mask = FULL_MASK) {
  lines.push(varyingQualifier(interpolation) + direction + " " + varyingType(componentType, mask) + " " + name + ";");
}
function emitCombinedSamplerUniforms(lines, combinedSamplers) {
  for (const combined of combinedSamplers) lines.push("uniform highp " + combined.type + " " + combined.uniform + ";");
  if (combinedSamplers.length) lines.push("");
}

function emitVertex(program, plan) {
  const lines = ["#version 300 es", "precision highp float;", "precision highp int;", ""];
  program.signature.inputs.forEach((element, location) => {
    lines.push("layout(location = " + location + ") in " + varyingType(element.componentType) + " " + attributeName(element) + ";");
  });
  for (const varying of plan.varyingsOut) {
    const element = signatureElement(program.signature.outputs, varying.register, "vertex output");
    emitVarying(lines, "out", varying.name, element.componentType, varying.interpolation, varying.interfaceMask);
  }
  lines.push("");
  if (plan.buffers.length) {
    for (const buffer of plan.buffers) {
      lines.push("uniform highp usampler2D " + buffer.uniform + ";");
      lines.push("uniform highp int " + buffer.wlog2Uniform + ";");
      lines.push("uniform highp int " + buffer.wordsUniform + ";");
    }
    lines.push("");
  }
  emitCombinedSamplerUniforms(lines, plan.combinedSamplers);
  if (plan.uniforms.length) {
    for (const uniform of plan.uniforms) lines.push("uniform " + uniform.glslType + " " + uniform.glslName + ";");
    lines.push("");
  }
  if (plan.usesBufferWords) {
    lines.push(...BUFFER_PRELUDE);
    lines.push("");
  }
  if (plan.usesBitfield) {
    lines.push(...BITFIELD_PRELUDE);
    lines.push("");
  }
  lines.push("void main() {");
  for (let i = 0; i < plan.tempCount; i++) lines.push("  uvec4 r" + i + ";");
  for (const statement of plan.statements) lines.push("  " + statement);
  lines.push("  gl_Position = vec4(position.x, position.y, 2.0 * position.z - position.w, position.w);");
  lines.push("}");
  return lines.join("\n") + "\n";
}

function emitPixel(program, plan) {
  const name = "o_target" + plan.element.index;
  const lines = ["#version 300 es", "precision highp float;", "precision highp int;", ""];
  if (!plan.fast) {
    for (const varying of plan.varyingsIn) {
      const element = signatureElement(program.signature.inputs, varying.register, "pixel input");
      emitVarying(lines, "in", varying.name, element.componentType, varying.interpolation, varying.interfaceMask);
    }
    if (plan.varyingsIn.length) lines.push("");
    if (plan.buffers.length) {
      for (const buffer of plan.buffers) {
        lines.push("uniform highp usampler2D " + buffer.uniform + ";");
        lines.push("uniform highp int " + buffer.wlog2Uniform + ";");
        lines.push("uniform highp int " + buffer.wordsUniform + ";");
      }
      lines.push("");
    }
    emitCombinedSamplerUniforms(lines, plan.combinedSamplers);
    if (plan.uniforms.length) {
      for (const uniform of plan.uniforms) lines.push("uniform " + uniform.glslType + " " + uniform.glslName + ";");
      lines.push("");
    }
    if (plan.usesBufferWords) {
      lines.push(...BUFFER_PRELUDE);
      lines.push("");
    }
    if (plan.usesBitfield) {
      lines.push(...BITFIELD_PRELUDE);
      lines.push("");
    }
  }
  lines.push("layout(location = " + plan.element.index + ") out vec4 " + name + ";");
  lines.push("");
  lines.push("void main() {");
  if (plan.fast) {
    lines.push("  " + name + " = vec4(" + plan.values.map(floatLiteral).join(", ") + ");");
  } else {
    for (let i = 0; i < plan.tempCount; i++) lines.push("  uvec4 r" + i + ";");
    for (const statement of plan.prologue) lines.push("  " + statement);
    for (const statement of plan.statements) lines.push("  " + statement);
  }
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
//  3. A pixel input with no matching vertex output is filled entirely by the
//     compatibility policy (the vertex stage never writes it); extra vertex
//     outputs are allowed (D3D permits them) and reported.
//  4. Component types must agree. A pixel input mask wider than its vertex
//     output mask is reconciled instead of rejected: the interface is
//     truncated to the vertex output type and the pixel prologue fills the
//     unwritten components with the viewer's policy (0 for x/y/z, 1 for w).
//     D3D11 leaves that data undefined (Verified, Direct3D 11.3 Functional
//     Specification 4.4.3.2), so the fill is deterministic (Verified) but not
//     a reproduction of D3D11 or original-console behaviour (Unknown). Masks
//     that already match are left untouched, other incompatibilities throw.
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
  const varyings = [], systemValues = [], defaultedInputs = [];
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
    if (!match) {
      // The vertex stage never writes this semantic: D3D11 leaves every
      // component undefined (Verified, specification 4.4.3.2), so the pixel
      // prologue declares the full register with the viewer's deterministic
      // fill (0 for x/y/z, 1 for w) instead.
      const psMask = maskBits(element.mask ?? "xyzw");
      defaultedInputs.push({
        name: "v_" + element.name.toLowerCase() + element.index,
        semantic: element.name.toUpperCase(), index: element.index, psRegister: element.register,
        psMask: element.mask, usedMask: element.usedMask,
        defaults: Object.fromEntries(componentList(psMask).map(component => ["xyzw"[component], component === 3 ? 1 : 0])),
        readMask: maskText(maskBits(element.usedMask) & psMask)
      });
      continue;
    }
    if ((element.componentType ?? 0) !== (match.componentType ?? 0)) {
      fail("shader linkage: " + element.name + element.index + " component type differs between stages.");
    }
    const psMask = maskBits(element.mask ?? "xyzw");
    const vsMask = maskBits(match.mask ?? "xyzw");
    if (maskBits(element.usedMask) & ~psMask) {
      fail("shader linkage: " + element.name + element.index + " uses components outside its declared mask.");
    }
    if (vsMask === 0) {
      fail("shader linkage: vertex shader output " + element.name + element.index + " declares an empty component mask.");
    }
    // Components the pixel shader declares but the vertex shader never
    // writes. They are not an error: the interface carries only vsMask and
    // the pixel prologue supplies the viewer's fill for the rest. D3D11 leaves
    // them undefined (Verified, specification 4.4.3.2); the fill is the
    // viewer's deterministic policy, not a reproduction of D3D11 or the
    // original console (Unknown).
    const missingMask = psMask & ~vsMask;
    const defaults = {};
    for (const component of componentList(missingMask)) defaults["xyzw"[component]] = component === 3 ? 1 : 0;
    // The mismatch components the pixel shader actually reads. Empty means the
    // fill is dead code (declared but never consumed, so eliminated, no
    // fidelity concern). Non-empty means the value is undefined in D3D11: it
    // is only documented-insensitive when observable output is proven
    // independent of it - oracle5 established that for w of one covered pair
    // within its tested conditions - and otherwise carries the undefined-input
    // caveat.
    const readMissingMask = maskBits(element.usedMask) & missingMask;
    varyings.push({
      name: "v_" + element.name.toLowerCase() + element.index,
      semantic: element.name.toUpperCase(), index: element.index,
      vsRegister: match.register, psRegister: element.register,
      vsMask: match.mask, psMask: element.mask, usedMask: element.usedMask,
      reconciled: missingMask !== 0, missingMask: maskText(missingMask), defaults,
      readMissingMask: maskText(readMissingMask)
    });
    consumed.add(key);
  }
  const unmatchedVsOutputs = [...outputs.entries()].filter(([key]) => !consumed.has(key)).map(([, element]) => element);
  return {varyings, systemValues, defaultedInputs, unmatchedVsOutputs};
}

// Translates one DXBC VS/PS pair. Returns GLSL ES 3.00 sources, the linkage
// plan, the attribute/target table, the constant-buffer uniform table and the
// buffer-resource uniform table the caller needs to build its pipeline and
// upload constants and buffer words.
export function translateShaderPair(pair) {
  if (!pair || typeof pair !== "object") fail("translateShaderPair expects {vs, ps} DXBC byte buffers.");
  const vs = decodeShader(pair.vs, "vs");
  const ps = decodeShader(pair.ps, "ps");
  validateVertexInputs(vs);
  validateVertexPosition(vs);
  const linkage = linkStageIo(vs.signature.outputs, ps.signature.inputs);
  resolveInterpolation(ps, linkage);
  // Allocate reflected uniforms in one namespace for the linked program.
  // Reserve all generated interfaces and resource names before either stage
  // allocates uniforms, including resources used only by the other stage.
  const sharedNames = new Set([...RESERVED_GLSL_NAMES, "o_target0",
    ...vs.signature.inputs.map(attributeName),
    ...vs.signature.outputs.filter(element => element.systemValue !== SYSTEM_VALUE_POSITION)
      .map(element => "v_" + element.name.toLowerCase() + element.index)]);
  for (const program of [vs, ps]) {
    for (const buffer of planBuffers(program)) {
      sharedNames.add(buffer.uniform);
      sharedNames.add(buffer.wlog2Uniform);
      sharedNames.add(buffer.wordsUniform);
    }
    for (const sampler of planCombinedSamplers(program, planTextures(program))) sharedNames.add(sampler.uniform);
  }
  const vertexPlan = planVertex(vs, linkage, sharedNames);
  const pixelPlan = planPixel(ps, linkage, sharedNames);
  return {
    vertexShader: emitVertex(vs, vertexPlan),
    fragmentShader: emitPixel(ps, pixelPlan),
    linkage,
    attributes: vs.signature.inputs.map((element, location) => ({
      name: attributeName(element), location,
      semantic: element.name.toUpperCase(), index: element.index,
      register: element.register, mask: element.mask, componentType: element.componentType
    })),
    targets: [{
      name: "o_target" + pixelPlan.element.index,
      location: pixelPlan.element.index,
      register: pixelPlan.targetRegister
    }],
    uniforms: [...vertexPlan.uniforms, ...(pixelPlan.fast ? [] : pixelPlan.uniforms.map(entry => ({...entry, stage: "ps"})))],
    constantBuffers: [...vertexPlan.cbuffers, ...(pixelPlan.fast ? [] : pixelPlan.cbuffers.map(entry => ({...entry, stage: "ps"})))],
    buffers: [...vertexPlan.buffers, ...(pixelPlan.fast ? [] : pixelPlan.buffers.map(entry => ({...entry, stage: "ps"})))],
    // One entry per combined uniform: a pair sampled by both stages is the
    // same GLSL sampler and must not be bound twice.
    combinedSamplers: [...new Map([...vertexPlan.combinedSamplers, ...(pixelPlan.fast ? [] : pixelPlan.combinedSamplers)]
      .map(entry => [entry.uniform, entry])).values()],
    varyings: linkage.varyings
  };
}
