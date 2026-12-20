// SPDX-License-Identifier: GPL-3.0-only
// Bounded, read-only parser for Microsoft DXBC shader containers and the
// program metadata the G1S shader sets embed.
//
// Container layout (verified over 361,859 blobs in the FateSR extraction; see
// verification/shex-shader-survey-2026-12-20.md): "DXBC" magic, 16-byte
// digest, u32 1, u32 total size, u32 chunk count, chunk offset table, then
// 8-byte chunk headers {4-char type, u32 data size} and their data.
//
// Program metadata layouts (same source):
//   RDEF header 28 bytes {cbufferCount, cbufferOffset, resourceCount,
//     resourceOffset, version, flags, creatorOffset}; cbuffer records 24
//     bytes {nameOffset, variableCount, variableOffset, size, flags, type};
//     resource bindings 32 bytes {nameOffset, type, returnType, dimension,
//     unknown, bindPoint, bindCount, flags}. Variable records and type
//     descriptors are validated by the survey but are not decoded here.
//   ISGN/OSGN: {u32 elementCount, u32 headerWord (always 8, meaning Unknown),
//     24-byte elements {nameOffset, semanticIndex, systemValueType,
//     componentType, register, mask u8, usedMask u8, pad u16}, name table}.
//   SHEX: {u32 versionToken, u32 declaredDwords, instruction tokens}; an
//     instruction token has the opcode in bits 0-10 and its DWORD length in
//     bits 24-30; dcl_immediateConstantBuffer (opcode 53) carries its length
//     in the following operand token.
// Fields the survey did not decode keep raw values and are labelled Unknown.
// A malformed RDEF/ISGN/OSGN/SHEX metadata chunk does not abort the listing:
// the message is collected in blob.programErrors and the other metadata still
// parses. Structural container errors (bad magic, size, chunk table) throw.

const MAX_DXBC_CHUNKS = 64;
const MAX_RDEF_CBUFFERS = 256;
const MAX_RDEF_RESOURCES = 4096;
const MAX_SIGNATURE_ELEMENTS = 256;
const MAX_INSTRUCTIONS = 4000000;
const MAX_NAME_LENGTH = 256;
// Stage codes from the high word of the SHEX version token (0x50 = SM 5.0).
const STAGES = ["ps", "vs", "gs", "hs", "ds", "cs"];
// D3D_SIT resource classes observed in RDEF bindings.
const RESOURCE_TYPES = {0: "cbuffer", 1: "tbuffer", 2: "texture", 3: "sampler", 4: "uav"};
const COMPONENT_TYPES = {0: "unknown", 1: "uint", 2: "sint", 3: "float"};

function viewOf(input) {
  if (input instanceof ArrayBuffer) return new DataView(input);
  if (ArrayBuffer.isView(input)) return new DataView(input.buffer, input.byteOffset, input.byteLength);
  throw new Error("Expected a binary buffer.");
}
function span(v, at, size, end = v.byteLength) {
  if (!Number.isSafeInteger(at) || !Number.isSafeInteger(size) || at < 0 ||
      size < 0 || at + size > end || end > v.byteLength) {
    throw new Error("Truncated or invalid DXBC binary range.");
  }
}
function u32(v, at, end) { span(v, at, 4, end); return v.getUint32(at, true); }
function u16(v, at, end) { span(v, at, 2, end); return v.getUint16(at, true); }
function tag(v, at, end) {
  span(v, at, 4, end);
  return String.fromCharCode(...new Uint8Array(v.buffer, v.byteOffset + at, 4));
}
function limited(n, limit, label) {
  if (n > limit) throw new Error(label + " exceeds the viewer limit.");
  return n;
}
const hex = n => "0x" + n.toString(16);

// NUL-terminated printable ASCII at an absolute or chunk-relative offset.
// A missing or non-printable byte ends the string; the read never leaves
// [at, end), so a corrupt offset yields "" instead of an out-of-bounds read.
function readAsciiName(v, at, end) {
  if (!Number.isSafeInteger(at) || at < 0 || at >= end) return "";
  const stop = Math.min(end, at + MAX_NAME_LENGTH);
  let text = "";
  for (let i = at; i < stop; i++) {
    const b = v.getUint8(i);
    if (b === 0) break;
    if (b < 0x20 || b > 0x7e) return text;
    text += String.fromCharCode(b);
  }
  return text;
}
function maskText(mask) {
  let text = "";
  for (let i = 0; i < 4; i++) if (mask & (1 << i)) text += "xyzw"[i];
  return text;
}
export function resourceTypeLabel(type) {
  return RESOURCE_TYPES[type] ?? "type " + type;
}
export function componentTypeLabel(type) {
  return COMPONENT_TYPES[type] ?? "type " + type;
}

function parseRdef(v, start, end) {
  if (end - start < 28) throw new Error("RDEF chunk is shorter than its header.");
  const cbufferCount = u32(v, start, end), cbufferOffset = u32(v, start + 4, end);
  const resourceCount = u32(v, start + 8, end), resourceOffset = u32(v, start + 12, end);
  limited(cbufferCount, MAX_RDEF_CBUFFERS, "RDEF constant buffer count");
  limited(resourceCount, MAX_RDEF_RESOURCES, "RDEF resource count");
  span(v, start + cbufferOffset, cbufferCount * 24, end);
  span(v, start + resourceOffset, resourceCount * 32, end);
  const cbuffers = [];
  for (let i = 0; i < cbufferCount; i++) {
    const at = start + cbufferOffset + i * 24;
    cbuffers.push({
      name: readAsciiName(v, start + u32(v, at, end), end),
      size: u32(v, at + 12, end),
      variableCount: u32(v, at + 4, end)
    });
  }
  const resources = [];
  for (let i = 0; i < resourceCount; i++) {
    const at = start + resourceOffset + i * 32;
    const type = u32(v, at + 4, end);
    resources.push({
      name: readAsciiName(v, start + u32(v, at, end), end),
      type,
      typeLabel: resourceTypeLabel(type),
      bindPoint: u32(v, at + 20, end),
      bindCount: u32(v, at + 24, end)
    });
  }
  return {cbuffers, resources};
}

function parseSignature(v, start, end) {
  if (end - start < 8) throw new Error("Signature chunk is shorter than its header.");
  const count = u32(v, start, end);
  limited(count, MAX_SIGNATURE_ELEMENTS, "Signature element count");
  span(v, start + 8, count * 24, end);
  const headerWord = u32(v, start + 4, end);
  const elements = [];
  for (let i = 0; i < count; i++) {
    const at = start + 8 + i * 24;
    elements.push({
      name: readAsciiName(v, start + u32(v, at, end), end),
      index: u32(v, at + 4, end),
      systemValue: u32(v, at + 8, end),
      componentType: u32(v, at + 12, end),
      componentTypeLabel: componentTypeLabel(u32(v, at + 12, end)),
      register: u32(v, at + 16, end),
      mask: maskText(v.getUint8(at + 20)),
      usedMask: maskText(v.getUint8(at + 21))
    });
  }
  return {headerWord, elements};
}

function countInstructions(v, start, end) {
  const length = end - start;
  if (length < 8) throw new Error("SHEX chunk is shorter than its header.");
  if (length % 4) throw new Error("SHEX chunk is not DWORD aligned.");
  const dwords = length / 4;
  const versionToken = u32(v, start, end);
  const declaredDwords = u32(v, start + 4, end);
  let at = 2, count = 0;
  while (at < dwords) {
    const token = u32(v, start + at * 4, end);
    const opcode = token & 0x7ff;
    let instructionLength = (token >>> 24) & 0x7f;
    // dcl_immediateConstantBuffer carries its DWORD length in the operand token.
    if (opcode === 53 && instructionLength === 0) {
      if (at + 1 >= dwords) throw new Error("SHEX immediate constant buffer token is truncated.");
      instructionLength = u32(v, start + (at + 1) * 4, end);
    }
    if (instructionLength === 0 || at + instructionLength > dwords) {
      throw new Error("SHEX instruction token is invalid at DWORD " + at + ".");
    }
    count++;
    limited(count, MAX_INSTRUCTIONS, "SHEX instruction count");
    at += instructionLength;
  }
  return {instructionCount: count, declaredDwords, dwordCount: dwords};
}

// Program metadata for one DXBC blob: stage is already derived from the SHEX
// version token by parseDxbcBlob; this decodes RDEF, ISGN, OSGN and the SHEX
// instruction walk. Errors are collected per chunk instead of thrown.
function parseProgramMetadata(v, blob) {
  const at = blob.offset, end = blob.offset + blob.size;
  const chunk = type => blob.chunks.find(entry => entry.type === type) ?? null;
  const program = {
    instructionCount: null,
    shexDeclaredDwords: null,
    shexDwordCount: null,
    cbuffers: [],
    resources: [],
    inputs: null,
    outputs: null,
    programErrors: []
  };
  const attempt = (label, fn) => {
    try { fn(); } catch (e) { program.programErrors.push(label + ": " + e.message); }
  };
  const rdef = chunk("RDEF");
  if (rdef) attempt("RDEF", () => {
    const parsed = parseRdef(v, at + rdef.offset + 8, at + rdef.offset + 8 + rdef.size);
    program.cbuffers = parsed.cbuffers;
    program.resources = parsed.resources;
  });
  const isgn = chunk("ISGN");
  if (isgn) attempt("ISGN", () => {
    program.inputs = parseSignature(v, at + isgn.offset + 8, at + isgn.offset + 8 + isgn.size);
  });
  const osgn = chunk("OSGN");
  if (osgn) attempt("OSGN", () => {
    program.outputs = parseSignature(v, at + osgn.offset + 8, at + osgn.offset + 8 + osgn.size);
  });
  const shex = chunk("SHEX");
  if (shex) attempt("SHEX", () => {
    const walk = countInstructions(v, at + shex.offset + 8, at + shex.offset + 8 + shex.size);
    program.instructionCount = walk.instructionCount;
    program.shexDeclaredDwords = walk.declaredDwords;
    program.shexDwordCount = walk.dwordCount;
  });
  return program;
}

// One DXBC container inside a G1S program region. Structural errors throw;
// metadata errors are collected in programErrors.
export function parseDxbcBlob(v, at, end, index) {
  span(v, at, 32, end);
  if (tag(v, at, end) !== "DXBC") throw new Error("Expected a DXBC shader blob at " + hex(at) + ".");
  const size = u32(v, at + 24, end);
  if (size < 32) throw new Error("Invalid DXBC shader size at " + hex(at) + ".");
  span(v, at, size, end);
  const stop = at + size;
  const chunkCount = limited(u32(v, at + 28, stop), MAX_DXBC_CHUNKS, "DXBC chunk count");
  const table = at + 32;
  span(v, table, chunkCount * 4, stop);
  const chunks = [];
  for (let i = 0; i < chunkCount; i++) {
    const offset = u32(v, table + i * 4, stop);
    // Chunk headers must live after the offset table and inside the blob.
    if (offset < chunkCount * 4 + 32) throw new Error("Invalid DXBC chunk offset in blob " + index + ".");
    span(v, at + offset, 8, stop);
    const type = tag(v, at + offset, stop);
    const length = u32(v, at + offset + 4, stop);
    span(v, at + offset + 8, length, stop);
    chunks.push({type, offset, size: length});
  }
  // Chunk header and data ranges must not alias each other; overlapping
  // offsets mean the table is inconsistent, not merely unusual.
  const ranges = chunks.map(chunk => [chunk.offset, chunk.offset + 8 + chunk.size]).sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < ranges.length; i++) {
    if (ranges[i][0] < ranges[i - 1][1]) throw new Error("Overlapping DXBC chunks in blob " + index + ".");
  }
  if (chunks.filter(chunk => chunk.type === "SHEX").length > 1) {
    throw new Error("Duplicate DXBC SHEX chunks in blob " + index + ".");
  }
  let stage = null, shaderModel = null, stageLabel = null, shexToken = null;
  const shex = chunks.find(chunk => chunk.type === "SHEX");
  if (shex && shex.size >= 4) {
    shexToken = u32(v, at + shex.offset + 8, stop);
    const code = (shexToken >>> 16) & 0xffff;
    stage = STAGES[code] ?? null;
    const major = (shexToken >> 4) & 0xf, minor = shexToken & 0xf;
    shaderModel = major + "." + minor;
    stageLabel = (stage ?? "stage" + hex(code)) + "_" + major + "_" + minor;
  }
  const blob = {index, offset: at, size, chunks, stage, shaderModel, stageLabel, shexToken};
  return Object.assign(blob, parseProgramMetadata(v, blob));
}

// Conservative size of the decoded metadata objects retained per blob; the
// source bytes are counted by the container's own estimate.
export function estimateDxbcProgramBytes(blob) {
  let bytes = 256 + (blob.programErrors?.length ?? 0) * 64;
  for (const error of blob.programErrors ?? []) bytes += error.length * 2;
  for (const cbuffer of blob.cbuffers ?? []) bytes += 64 + (cbuffer.name?.length ?? 0) * 2;
  for (const resource of blob.resources ?? []) bytes += 80 + (resource.name?.length ?? 0) * 2;
  for (const signature of [blob.inputs, blob.outputs]) {
    if (!signature) continue;
    bytes += 64;
    for (const element of signature.elements ?? []) {
      bytes += 80 + (element.name?.length ?? 0) * 2 + (element.componentTypeLabel?.length ?? 0) * 2;
    }
  }
  return bytes;
}
