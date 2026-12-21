// SPDX-License-Identifier: GPL-3.0-only
// Minimal, typed DXBC (SM5) -> GLSL ES 3.00 translator for the P0 shader
// subset, plus stage linkage and the D3D -> WebGL clip-space conversion.
//
// Scope is exactly the P0 pair (Verified against the real blobs; see
// verification/shader-execution-groundwork-2026-12-20.md and the S0 native
// reference shader-s0-native-harness-2026-12-21.md):
//   VS: dcl_globalFlags, dcl_input vN, dcl_output_siv oN, position,
//       mov oN.xyzw, vM.<swizzle> | l(...), ret
//   PS: dcl_globalFlags, dcl_output oN, mov oN.xyzw, l(...), ret
// Everything outside it throws with the opcode or operand at fault; the
// translator never guesses an approximation. No game bytes are embedded here.
//
// Instruction and operand encodings used below are the forms observed in the
// P0 pair's SHEX chunks (Verified from the bytes, cross-checked against the
// Microsoft disassembler in the groundwork report):
//   instruction token: opcode bits 0-10, DWORD length bits 24-30
//   register operand:  2 DWORDs {token, register index}
//   immediate operand: 1 token + one DWORD per destination component
//   operand token:     register type bits 12-15 (values match the D3D SB
//                      enum where exercised: 0 temp, 1 input, 2 output,
//                      4 immediate32, 8 constant buffer); component
//                      selection bits 4-11 (write mask on declarations and
//                      destinations, swizzle on sources; 0xE4 is .xyzw);
//                      low nibble 2 for mask mode, 6 for swizzle mode.
// Forms beyond these (relative addressing, modifiers, another selection
// mode) throw instead of being reinterpreted.
//
// Coordinate conversion (Verified by the S0 native reference): D3D clip
// depth is z in [0, w] while GL clips z in [-w, w], so the position output is
// converted exactly once as z_GL = 2 * z_D3D - w. Y is NOT flipped: D3D's
// y-down framebuffer is a viewport convention, not a different clip-space
// range, so a comparison harness normalises row order instead.

import {parseDxbcBlob} from "./dxbc.js";

// SM5 opcode numbers, Verified from the P0 pair (VS and PS agree):
// mov 54, ret 62, dcl_input 95, dcl_output 101, dcl_output_siv 103,
// dcl_globalFlags 106.
const OPCODE = Object.freeze({
  MOV: 54,
  RET: 62,
  DCL_INPUT: 95,
  DCL_OUTPUT: 101,
  DCL_OUTPUT_SIV: 103,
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

// A register operand: {token, index}. The token must be exactly the plain form
// the P0 pair uses - expected register type, mask or swizzle selection, and no
// relative-addressing or modifier bits in the upper half.
function readRegister(words, at, {type, mode, role}) {
  if (at + 1 >= words.length) fail("truncated register operand in " + role + ".");
  const token = words[at];
  const index = words[at + 1];
  const actualType = (token >>> 12) & 0xf;
  if (actualType !== type) {
    fail("unsupported " + registerLabel(actualType) + " operand in " + role +
      ": the P0 subset expects " + registerLabel(type) + ".");
  }
  const actualMode = token & 0xf;
  if (actualMode !== mode) {
    fail("unsupported operand encoding (selection mode " + hex8(actualMode) + ") in " + role + ".");
  }
  const expectedHigh = type === REGISTER.CONSTANT_BUFFER ? 0x0020 : type === REGISTER.IMMEDIATE32 ? 0x0000 : 0x0010;
  if ((token >>> 16) !== expectedHigh) {
    fail("unsupported operand token " + hex8(token) + " in " + role + ": unexpected upper bits (relative addressing or modifiers).");
  }
  const selection = (token >>> 4) & 0xff;
  if (mode === SELECTION.MASK && (selection & 0xf0)) {
    fail("unsupported operand token " + hex8(token) + " in " + role + ": write mask exceeds xyzw.");
  }
  return {type, index, selection, size: 2};
}

// An immediate32 operand: the plain mask token followed by one DWORD per
// destination component.
function readImmediate(words, at, components) {
  if (at >= words.length) fail("truncated immediate operand.");
  if (words[at] !== 0x00004002) {
    fail("unsupported immediate operand token " + hex8(words[at]) +
      ": the P0 subset accepts only the plain mask form.");
  }
  if (at + 1 + components > words.length) fail("truncated immediate operand.");
  return {values: words.slice(at + 1, at + 1 + components), size: 1 + components};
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
    case OPCODE.DCL_INPUT: {
      if (stage !== "vs") fail("dcl_input at DWORD " + at + " is not supported: the P0 pixel shader declares no input registers.");
      expectLength(3, "dcl_input");
      const operand = readRegister(words, at + 1, {type: REGISTER.INPUT, mode: SELECTION.MASK, role: "dcl_input"});
      return {kind: "input", offset: at, length, register: operand.index, mask: operand.selection};
    }
    case OPCODE.DCL_OUTPUT: {
      if (stage !== "ps") fail("dcl_output at DWORD " + at + " is not supported: the P0 vertex shader only writes SV_Position.");
      expectLength(3, "dcl_output");
      const operand = readRegister(words, at + 1, {type: REGISTER.OUTPUT, mode: SELECTION.MASK, role: "dcl_output"});
      return {kind: "output", offset: at, length, register: operand.index, mask: operand.selection, systemValue: 0};
    }
    case OPCODE.DCL_OUTPUT_SIV: {
      if (stage !== "vs") fail("dcl_output_siv at DWORD " + at + " is not supported: the P0 pixel shader only writes SV_Target.");
      expectLength(4, "dcl_output_siv");
      const operand = readRegister(words, at + 1, {type: REGISTER.OUTPUT, mode: SELECTION.MASK, role: "dcl_output_siv"});
      const systemValue = words[at + 3];
      if (systemValue !== SYSTEM_VALUE_POSITION) {
        fail("unsupported system value " + systemValue + " in dcl_output_siv at DWORD " + at +
          ": the P0 subset supports only SV_Position (" + SYSTEM_VALUE_POSITION + ").");
      }
      return {kind: "output", offset: at, length, register: operand.index, mask: operand.selection, systemValue};
    }
    case OPCODE.MOV: {
      const dst = readRegister(words, at + 1, {type: REGISTER.OUTPUT, mode: SELECTION.MASK, role: "mov destination"});
      const components = popcount(dst.selection);
      if (components === 0) fail("mov at DWORD " + at + " writes no components.");
      const cursor = at + 3;
      if (cursor >= words.length) fail("truncated mov at DWORD " + at + ".");
      const sourceType = (words[cursor] >>> 12) & 0xf;
      let source;
      if (sourceType === REGISTER.IMMEDIATE32) {
        source = {kind: "immediate", ...readImmediate(words, cursor, components)};
      } else if (sourceType === REGISTER.INPUT) {
        const operand = readRegister(words, cursor, {type: REGISTER.INPUT, mode: SELECTION.SWIZZLE, role: "mov source"});
        source = {kind: "input", register: operand.index, swizzle: operand.selection, size: operand.size};
      } else if (sourceType === REGISTER.CONSTANT_BUFFER) {
        fail("unsupported constant-buffer source operand in mov at DWORD " + at + ": the P0 subset has no constant buffers.");
      } else {
        fail("unsupported " + registerLabel(sourceType) + " source operand in mov at DWORD " + at + ".");
      }
      if (cursor + source.size - at !== length) {
        fail("mov at DWORD " + at + " has length " + length + " but its operands span " + (cursor + source.size - at) + ".");
      }
      return {kind: "mov", offset: at, length, dst: {register: dst.index, mask: dst.selection}, source};
    }
    case OPCODE.RET:
      expectLength(1, "ret");
      return {kind: "ret", offset: at, length};
    default:
      fail("unsupported DXBC opcode " + opcode + " at DWORD " + at +
        ": the P0 subset supports only mov, ret, dcl_globalFlags, dcl_input, dcl_output and dcl_output_siv.");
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
  if (major !== 5 || minor !== 0) fail("unsupported shader model " + major + "." + minor + ": the P0 subset is SM 5.0.");
  if (declared !== words.length) {
    fail("SHEX declares " + declared + " DWORDs but the chunk contains " + words.length + ".");
  }
  const inputs = new Map(), outputs = new Map(), moves = [];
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
    } else if (instruction.kind === "mov") {
      moves.push(instruction);
    } else if (instruction.kind === "ret") {
      returned = true;
    }
    at += length;
  }
  if (!returned) fail("shader has no ret instruction.");
  return {version, stage, inputs, outputs, moves};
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
  return {...program, signature: {inputs: blob.inputs.elements, outputs: blob.outputs.elements}};
}

function signatureElement(signature, register, label) {
  const element = signature.find(entry => entry.register === register);
  if (!element) fail("the " + label + " signature has no element for register " + register + ".");
  return element;
}

// Validates the P0 vertex shape and returns what codegen needs: the single
// SV_Position move and its source.
function planVertex(program) {
  const declared = [...program.outputs.entries()];
  if (declared.length !== 1) fail("the P0 vertex subset declares exactly one output (SV_Position); found " + declared.length + ".");
  const [register, output] = declared[0];
  if (output.systemValue !== SYSTEM_VALUE_POSITION) fail("the P0 vertex output must be SV_Position.");
  if (output.mask !== FULL_MASK) fail("SV_Position must be declared with the full xyzw mask.");
  const element = signatureElement(program.signature.outputs, register, "vertex output");
  if (element.name.toUpperCase() !== "SV_POSITION" || element.index !== 0 ||
      element.componentType !== 3 || maskBits(element.mask) !== FULL_MASK) {
    fail("the vertex output signature must describe a float4 SV_Position.");
  }
  if (element.systemValue !== SYSTEM_VALUE_POSITION) {
    fail("dcl_output_siv o" + register + " is SV_Position but the OSGN element " + element.name + element.index + " is not.");
  }
  if (program.moves.length !== 1) fail("the P0 vertex subset has exactly one mov (the SV_Position write); found " + program.moves.length + ".");
  const [move] = program.moves;
  if (move.dst.register !== register) fail("the vertex shader mov must write the SV_Position output o" + register + ".");
  if (move.dst.mask !== FULL_MASK) fail("the SV_Position mov must write the full xyzw mask.");
  if (move.source.kind === "input") {
    const mask = program.inputs.get(move.source.register);
    if (mask === undefined) fail("mov reads v" + move.source.register + " without a dcl_input declaration.");
    if (mask !== FULL_MASK) fail("dcl_input v" + move.source.register + " must be xyzw in the P0 subset.");
    const input = signatureElement(program.signature.inputs, move.source.register, "vertex input");
    if (maskBits(input.mask) !== mask) fail("dcl_input v" + move.source.register + " mask does not match its ISGN element.");
    if (input.componentType !== 3) fail("vertex input " + input.name + input.index + " is not float; the P0 subset has float inputs only.");
  }
  return {positionRegister: register, move};
}

// Validates the P0 pixel shape: one SV_Target output written from an
// immediate colour.
function planPixel(program) {
  const declared = [...program.outputs.entries()];
  if (declared.length !== 1) fail("the P0 pixel subset declares exactly one output (SV_Target); found " + declared.length + ".");
  const [register] = declared[0];
  const element = signatureElement(program.signature.outputs, register, "pixel output");
  const declaration = program.outputs.get(register);
  if (element.name.toUpperCase() !== "SV_TARGET" || element.index !== 0 ||
      element.componentType !== 3 || maskBits(element.mask) !== FULL_MASK || declaration.mask !== FULL_MASK) {
    fail("the pixel output signature must describe a float4 SV_Target0.");
  }
  if (program.moves.length !== 1) fail("the P0 pixel subset has exactly one mov (the constant colour); found " + program.moves.length + ".");
  const [move] = program.moves;
  if (move.dst.register !== register) fail("the pixel shader mov must write the declared target o" + register + ".");
  if (move.dst.mask !== FULL_MASK) fail("the pixel shader mov must write the full xyzw mask.");
  if (move.source.kind !== "immediate") {
    fail("pixel shader mov at DWORD " + move.offset + " must write a constant colour; reading " +
      (move.source.kind === "input" ? "an input register" : "another operand") + " is not supported in the P0 subset.");
  }
  return {targetRegister: register, element, values: move.source.values};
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
function swizzleSuffix(selection) {
  return selection === 0xe4 ? "" : "." + swizzleText(selection);
}

function emitVertex(program, plan) {
  const lines = ["#version 300 es", "precision highp float;", "precision highp int;", ""];
  program.signature.inputs.forEach((element, location) => {
    lines.push("layout(location = " + location + ") in vec4 " + attributeName(element) + ";");
  });
  lines.push("");
  lines.push("void main() {");
  let source;
  if (plan.move.source.kind === "input") {
    const element = signatureElement(program.signature.inputs, plan.move.source.register, "vertex input");
    source = attributeName(element) + swizzleSuffix(plan.move.source.swizzle);
  } else {
    source = "vec4(" + plan.move.source.values.map(floatLiteral).join(", ") + ")";
  }
  lines.push("  vec4 position = " + source + ";");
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

// Stage linkage rule (explicit, since the P0 pair only exercises SV_Position):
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
//     the P0 subset does not implement: an unused declaration is accepted,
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
        fail("unsupported pixel shader system value " + element.name + element.index + ": the P0 subset only links SV_Position.");
      }
      if (!outputs.has(key)) fail("shader linkage: the pixel shader declares SV_Position but the vertex shader does not output it.");
      if (maskBits(element.usedMask) !== 0) {
        fail("unsupported: the pixel shader reads SV_Position. gl_FragCoord is y-up from the bottom-left while D3D SV_Position is y-down window space; the P0 subset keeps it as an unused declaration only.");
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
// plan and the attribute/target table the caller needs to build its pipeline.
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
    }]
  };
}
