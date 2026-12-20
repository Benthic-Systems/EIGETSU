// SPDX-License-Identifier: GPL-3.0-only
// Bounded, read-only parser for .g1cox compound collision lists.
//
// Verified layout (58 files; see verification/breakables-survey-2026-12-20.md):
// the shared GK1 outer header ("C1GK", version 0x03030303, header size 16,
// editor path length + path), then an XC1G container at the aligned data
// offset:
//   char8  tag        "XC1G0000"
//   u32    blockSize  file end - XC1G start
//   u32    dataStart  0x18 + 4 * entryCount
//   u32    entryCount
//   u32    flags      Unknown meaning (0 in the surveyed corpus but one file)
//   u32[entryCount]   entry offsets relative to the XC1G tag
// Each entry is a 48-byte record - {u32 flags, u32 span, u32 reserved x2,
// f32 position x3, u32 reserved, f32 quaternion x4} - immediately followed by
// a standard OC1G collision blob. The blob is decoded by the existing G1CO
// parser; the record's position and unit quaternion place it in the object.
// The quaternion's rotation semantics are Strongly supported, not proven.

import {parseG1CO,estimateG1COBytes} from "./g1co.js";

const MAGIC = "C1GK";
const VERSION = 0x03030303;
const HEADER = 16;
const XC1G_HEADER = 0x18;
const ENTRY = 48;
const MAX_ENTRIES = 4096;
const QUATERNION_TOLERANCE = 1e-3;

function viewOf(input) {
  if (input instanceof ArrayBuffer) return new DataView(input);
  if (ArrayBuffer.isView(input)) return new DataView(input.buffer, input.byteOffset, input.byteLength);
  throw new Error("Expected a binary buffer.");
}
function span(v, at, size, end = v.byteLength) {
  if (!Number.isSafeInteger(at) || !Number.isSafeInteger(size) || at < 0 ||
      size < 0 || at + size > end || end > v.byteLength) {
    throw new Error("Truncated or invalid G1COX binary range.");
  }
}
function tag(v, at, end) {
  span(v, at, 4, end);
  return String.fromCharCode(...new Uint8Array(v.buffer, v.byteOffset + at, 4));
}
function u32(v, at, end) { span(v, at, 4, end); return v.getUint32(at, true); }
function f32(v, at, end) { span(v, at, 4, end); return v.getFloat32(at, true); }
function limited(n, limit, label) {
  if (n > limit) throw new Error(label + " exceeds the viewer limit.");
  return n;
}

function readHeader(v) {
  span(v, 0, HEADER);
  if (tag(v, 0) !== MAGIC) throw new Error("Expected a G1COX compound collision file.");
  const version = u32(v, 4);
  if (version !== VERSION) throw new Error("Unsupported G1COX version 0x" + version.toString(16) + ".");
  const headerSize = u32(v, 8);
  if (headerSize !== HEADER) throw new Error("Unsupported G1COX header size " + headerSize + ".");
  const textLength = u32(v, 0x0c);
  span(v, HEADER, textLength);
  let path = "", terminated = false;
  for (let i = 0; i < textLength; i++) {
    const code = v.getUint8(HEADER + i);
    if (!code) { terminated = true; break; }
    if (code < 0x20 || code > 0x7e) throw new Error("Invalid G1COX editor path.");
    path += String.fromCharCode(code);
  }
  const dataOffset = (HEADER + textLength + 15) & ~15;
  // Checked before reading the padding byte: a file ending at the path has no
  // container data, and the read below must stay in bounds.
  if (dataOffset >= v.byteLength) throw new Error("G1COX editor path leaves no container data.");
  // The terminating NUL is written in the alignment padding, after the text
  // length; an already aligned path has no padding and no NUL.
  if (!terminated && dataOffset > HEADER + textLength) terminated = v.getUint8(HEADER + textLength) === 0;
  return {version, headerSize, path, terminated, dataOffset};
}

// Row-major rotation matrix of a unit quaternion stored as (x, y, z, w).
function rotationOf([x, y, z, w]) {
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
    [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
    [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]
  ];
}
const apply = (m, p) => [
  m[0][0] * p[0] + m[0][1] * p[1] + m[0][2] * p[2],
  m[1][0] * p[0] + m[1][1] * p[1] + m[1][2] * p[2],
  m[2][0] * p[0] + m[2][1] * p[1] + m[2][2] * p[2]
];

// Place an entry's decoded G1CO shapes in object space: rotate by the entry
// quaternion, then translate by the entry position. Hull vertex order, box
// extents and capsule scalars are unchanged by a rigid transform.
export function entryCollisionShapes(entry) {
  const blob = entry?.blob;
  if (!blob?.shapes?.length) return [];
  const m = rotationOf(entry.quaternion), t = entry.position;
  const point = p => { const r = apply(m, p); return [r[0] + t[0], r[1] + t[1], r[2] + t[2]]; };
  const shapes = [];
  for (const shape of blob.shapes) {
    if (shape.type === "hull") {
      const positions = new Float32Array(shape.positions.length);
      for (let i = 0; i < positions.length; i += 3)
        positions.set(point([shape.positions[i], shape.positions[i + 1], shape.positions[i + 2]]), i);
      shapes.push({...shape, positions});
    } else if (shape.type === "box") {
      shapes.push({...shape, center: point(shape.center), rotation: shape.rotation.map(row => apply(m, row))});
    } else if (shape.type === "capsule") {
      shapes.push({...shape, position: point(shape.position), axis: apply(m, shape.axis)});
    }
  }
  return shapes;
}

// Parse a .g1cox payload. Every offset and span is checked against the block;
// an entry whose inner blob cannot be decoded (for example the older OC1G
// version variant) keeps its record and carries the message in "error".
export function parseG1COX(input) {
  const v = viewOf(input);
  const head = readHeader(v);
  const xc = head.dataOffset;
  span(v, xc, XC1G_HEADER);
  if (tag(v, xc) !== "XC1G") throw new Error("Expected an XC1G compound collision list.");
  if (tag(v, xc + 4) !== "0000") throw new Error("Unsupported XC1G version " + tag(v, xc + 4) + ".");
  const blockSize = u32(v, xc + 8);
  if (blockSize !== v.byteLength - xc) throw new Error("XC1G block size does not match the file length.");
  const dataStart = u32(v, xc + 0x0c);
  const count = limited(u32(v, xc + 0x10), MAX_ENTRIES, "G1COX entry count");
  const flags = u32(v, xc + 0x14);
  if (dataStart !== XC1G_HEADER + count * 4) {
    throw new Error("Unsupported XC1G data start " + dataStart + " for " + count + " entries.");
  }
  const offsets = [];
  for (let i = 0; i < count; i++) {
    const offset = u32(v, xc + XC1G_HEADER + i * 4);
    if (i === 0 && offset !== dataStart) {
      throw new Error("G1COX first entry offset " + offset + " does not follow the offset table (" + dataStart + ").");
    }
    if (i && offset <= offsets[i - 1]) throw new Error("G1COX entry offsets are not ascending.");
    if (offset > blockSize - ENTRY) throw new Error("G1COX entry offset " + offset + " is outside the XC1G block.");
    offsets.push(offset);
  }
  const warnings = [];
  if (flags !== 0) warnings.push("XC1G flags word is " + flags + "; its meaning is Unknown.");
  const entries = [];
  let hulls = 0, primitives = 0, failed = 0;
  for (let i = 0; i < count; i++) {
    const start = xc + offsets[i];
    const end = i + 1 < count ? xc + offsets[i + 1] : v.byteLength;
    span(v, start, ENTRY, end);
    const flagsWord = u32(v, start, end), spanWord = u32(v, start + 4, end);
    if (spanWord !== end - start) {
      throw new Error("G1COX entry " + i + " span " + spanWord + " does not match its offset extent " + (end - start) + ".");
    }
    const reserved = [u32(v, start + 8, end), u32(v, start + 12, end), u32(v, start + 28, end)];
    if (reserved.some(Boolean)) warnings.push("G1COX entry " + i + " has non-zero reserved words.");
    const position = [f32(v, start + 16, end), f32(v, start + 20, end), f32(v, start + 24, end)];
    if (!position.every(Number.isFinite)) throw new Error("G1COX entry " + i + " has a non-finite position.");
    const stored = [f32(v, start + 32, end), f32(v, start + 36, end), f32(v, start + 40, end), f32(v, start + 44, end)];
    const length = Math.hypot(...stored);
    if (!stored.every(Number.isFinite) || !(length > 0)) throw new Error("G1COX entry " + i + " has an invalid quaternion.");
    if (Math.abs(length - 1) > QUATERNION_TOLERANCE)
      warnings.push("G1COX entry " + i + " quaternion length is " + length + "; it is normalized for display.");
    const quaternion = stored.map(x => x / length);
    let blob = null, error = "";
    try {
      blob = parseG1CO(new DataView(v.buffer, v.byteOffset + start + ENTRY, spanWord - ENTRY));
    } catch (e) { error = e.message; failed++; }
    if (blob?.variant === "HLP_3") hulls++;
    else if (blob?.variant === "Primitive") primitives++;
    entries.push({index: i, offset: start, flags: flagsWord, span: spanWord, position, quaternion,
      identity: quaternion.every((x, k) => Math.abs(x - (k === 3 ? 1 : 0)) <= QUATERNION_TOLERANCE),
      blob, error, variant: blob?.variant ?? null, subtype: blob?.subtype ?? null,
      shapeCount: blob?.shapes.length ?? 0});
  }
  if (failed) warnings.push(failed + " of " + count + " entries could not be decoded by the G1CO parser.");
  return {kind: "g1cox", format: "G1COX", version: head.version, headerSize: head.headerSize,
    path: head.path, pathTerminated: head.terminated, dataOffset: head.dataOffset, flags,
    entryCount: count, entries, counts: {hulls, primitives, failed}, warnings, view: v};
}

// The source buffer is retained by view; the inner blobs keep their decoded
// geometry, which the G1CO estimate accounts for.
export function estimateG1COXBytes(data) {
  let bytes = (data.view?.byteLength ?? 0) + 512;
  for (const entry of data.entries ?? []) bytes += 128 + (entry.blob ? estimateG1COBytes(entry.blob) : 0);
  return bytes;
}
