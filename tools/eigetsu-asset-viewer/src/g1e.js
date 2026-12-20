// SPDX-License-Identifier: GPL-3.0-only
// Bounded, read-only decoder for little-endian PC G1E effect containers.
//
// Verified layout (3,250 payloads, version 5200): a 192-byte prologue holds the
// magic, version, total size at 0x08, header constants, a row-major 4x4 affine
// matrix at 0x18 (identity in 3,173 of the 3,250 files, non-identity in 77) and a small
// count N at 0x68. At 0x110 a self-relative pointer directory starts with its
// own byte size (16/32/48/64); entry i at 0x114+4i points to the start of block
// i+1 (entry + value == next block start, verified on every non-zero entry in
// the corpus). Block A begins at 0x110 + dirSize and the size-prefixed blocks
// tile to EOF for N <= 1. Blocks hold 16-byte-aligned records
// {u32 size, u32 0, u32 1, u32 typeId, ...payload}; size includes the 16-byte
// header and records are zero-padded to 16 bytes. Observed type IDs are
// 0, 1, 2, 11, 12, 13, 15, 30, 31 and 32; type 13 carries {count, id,
// components, f32...} in its payload (verified on 32/36-byte records).
// What the headers, blocks, type IDs and parameters mean is Unknown.
//
// N >= 2 containers keep further group data after the first group's block
// chain (the next prologue starts with u32 1 in all 1,512 such files); that
// layout is undecoded, so only the first group is listed and the result is
// marked incomplete. Eleven files with a different header are rejected as an
// unknown variant: ten have directory size 0 with 0x10 = 2 and 0x14 = 28, and
// one has directory size 0x3f800000 (1.0-bits) with 0x10 = 8 and 0x14 = 52.

const MAGIC = "XF1G";
const VERSION = "5200";
const MATRIX = 0x18;
const COUNT = 0x68;
const DIRECTORY = 0x110;
// Shortest verified payload: the 108-byte empty-effect template ends at 0x6C.
const HEADER_END = 0x6C;
const DIR_SIZES = new Set([16, 32, 48, 64]);
const IDENTITY = Array.from({length: 16}, (_, i) => i % 5 === 0 ? 1 : 0);
const MAX_GROUPS = 4096;
const MAX_BLOCKS = 64;
const MAX_RECORDS = 4096;
// Bound failed signature probes as well as successful record decoding.
const MAX_SCAN_STEPS = 1048576;
const MAX_TYPES_PER_BLOCK = 32;
const MAX_PREVIEWS_PER_TYPE = 2;
const MAX_PREVIEW_WORDS = 8;
// Largest canonical record in the corpus is 152 bytes (a type-13 record).
const MAX_RECORD_BYTES = 0x1000;
const MAX_TYPE_ID = 0xFFFF;
// First word of the undecoded continuation after a multi-group first chain.
const GROUP_MARKER = 1;

function viewOf(input) {
  if (input instanceof ArrayBuffer) return new DataView(input);
  if (ArrayBuffer.isView(input)) return new DataView(input.buffer, input.byteOffset, input.byteLength);
  throw new Error("Expected a binary buffer.");
}
function span(v, at, size, end = v.byteLength) {
  if (!Number.isSafeInteger(at) || !Number.isSafeInteger(size) || at < 0 ||
      size < 0 || at + size > end || end > v.byteLength) {
    throw new Error("Truncated or invalid G1E binary range.");
  }
}
function tag(v, at) {
  span(v, at, 4);
  return String.fromCharCode(...new Uint8Array(v.buffer, v.byteOffset + at, 4));
}
function u32(v, at, end) { span(v, at, 4, end); return v.getUint32(at, true); }
function f32(v, at, end) { span(v, at, 4, end); return v.getFloat32(at, true); }
const align16 = n => (n + 15) & ~15;

// Copy a bounded preview of one canonical record's payload. Type 13's first
// three payload words are read as {count, id, components}; this is verified
// for the common 32/36-byte records and unconfirmed for larger ones.
function readRecord(v, offset, size, typeId) {
  const words = [], floats = [];
  const record = {offset, size, words, floats};
  let start = 16;
  if (typeId === 13 && size >= 28) {
    record.count = u32(v, offset + 16);
    record.id = u32(v, offset + 20);
    record.components = u32(v, offset + 24);
    start = 28;
  }
  const payload = Math.min((size - start) >>> 2, MAX_PREVIEW_WORDS);
  for (let i = 0; i < payload; i++) {
    words.push(u32(v, offset + start + i * 4));
    floats.push(f32(v, offset + start + i * 4));
  }
  return record;
}

// Scan one block for the canonical record signature. Non-matching words are
// skipped 16 bytes at a time; a matching record advances by its padded size.
function scanBlock(v, block, budget) {
  const end = block.offset + block.size;
  const types = new Map();
  let recordCount = 0, offset = block.offset;
  while (offset + 16 <= end) {
    if (budget.steps >= MAX_SCAN_STEPS) { budget.truncated = true; break; }
    budget.steps++;
    const size = u32(v, offset);
    const zero = u32(v, offset + 4);
    const one = u32(v, offset + 8);
    const typeId = u32(v, offset + 12);
    const padded = align16(size);
    if (zero !== 0 || one !== 1 || size < 16 || size % 4 !== 0 ||
        size > MAX_RECORD_BYTES || typeId > MAX_TYPE_ID || padded > end - offset) {
      offset += 16;
      continue;
    }
    if (budget.records >= MAX_RECORDS) { budget.truncated = true; break; }
    budget.records++;
    recordCount++;
    let entry = types.get(typeId);
    if (!entry) {
      if (types.size >= MAX_TYPES_PER_BLOCK) throw new Error("G1E record type table exceeds the viewer limit.");
      entry = {typeId, count: 0, previews: []};
      types.set(typeId, entry);
    }
    entry.count++;
    if (entry.previews.length < MAX_PREVIEWS_PER_TYPE) entry.previews.push(readRecord(v, offset, size, typeId));
    offset += padded;
  }
  return {offset: block.offset, size: block.size, word1: block.word1, recordCount,
    truncated: budget.truncated,
    types: [...types.values()].sort((a, b) => a.typeId - b.typeId)};
}

// Parse one G1E payload into a bounded listing of its header, block chain and
// canonical records. No payload bytes are modified or written.
export function parseG1E(input) {
  const v = viewOf(input);
  span(v, 0, HEADER_END);
  if (tag(v, 0) !== MAGIC) throw new Error("Expected a little-endian PC G1E effect file.");
  const version = tag(v, 4);
  if (version !== VERSION) throw new Error("Unsupported G1E version " + version + ".");
  const size = u32(v, 0x08);
  if (size !== v.byteLength) throw new Error("G1E size field does not match the file length.");
  // Observed 0x0C words are 9, 0x20009 and 0x30009; the low 16 bits stay 9.
  const flags = u32(v, 0x0C);
  if ((flags & 0xFFFF) !== 9) throw new Error("Unexpected G1E header constant at 0x0C.");
  if (u32(v, 0x10) !== 1 || u32(v, 0x14) !== 24) throw new Error("Unsupported G1E header variant.");
  const matrix = [];
  for (let i = 0; i < 16; i++) {
    const value = f32(v, MATRIX + i * 4);
    if (!Number.isFinite(value)) throw new Error("Invalid G1E transform.");
    matrix.push(value);
  }
  const count = u32(v, COUNT);
  if (count > MAX_GROUPS) throw new Error("G1E group count exceeds the viewer limit.");
  const result = {kind: "effect", format: "G1E", version, size, flags, count,
    matrix, matrixIdentity: matrix.every((value, i) => value === IDENTITY[i]),
    dirSize: 0, blocks: [], recordCount: 0, truncated: false, complete: true, trailingBytes: 0};
  if (v.byteLength === HEADER_END) {
    if (count !== 0) throw new Error("Truncated G1E: no pointer directory.");
    return result;
  }
  const dirSize = u32(v, DIRECTORY);
  if (!DIR_SIZES.has(dirSize)) throw new Error("Unsupported G1E header variant (directory size " + dirSize + ").");
  result.dirSize = dirSize;
  const raw = [];
  let cursor = DIRECTORY + dirSize;
  while (cursor < v.byteLength) {
    if (cursor + 8 > v.byteLength) throw new Error("Truncated G1E: incomplete block header.");
    const blockSize = u32(v, cursor);
    if (blockSize === 0 || blockSize % 16 !== 0 || blockSize > v.byteLength - cursor) break;
    if (raw.length >= MAX_BLOCKS) throw new Error("G1E block chain exceeds the viewer limit.");
    raw.push({offset: cursor, size: blockSize, word1: u32(v, cursor + 4)});
    cursor += blockSize;
  }
  if (cursor < v.byteLength) {
    // Multi-group containers continue after the first group's chain. The
    // continuation starts with u32 1 in every corpus file with N >= 2, and its
    // layout is Unknown, so the first group is listed and the rest is reported.
    if (count < 2 || cursor + 4 > v.byteLength || u32(v, cursor) !== GROUP_MARKER) {
      throw new Error("G1E block chain does not reach the end of the file.");
    }
    result.complete = false;
    result.trailingBytes = v.byteLength - cursor;
  }
  // Directory entry i at 0x114+4i is self-relative to the start of block i+1.
  const entries = dirSize / 4 - 1;
  for (let i = 0; i < entries; i++) {
    const at = 0x114 + i * 4;
    const value = u32(v, at);
    if (value === 0) continue;
    if (i + 1 >= raw.length || at + value !== raw[i + 1].offset) {
      throw new Error("G1E directory pointer " + i + " does not match the block chain.");
    }
  }
  const budget = {records: 0, steps: 0, truncated: false};
  for (const block of raw) {
    if (budget.truncated) {
      // The record cap stops the scan; later blocks keep their sizes but are
      // not counted (null) so the listing never invents a zero.
      result.blocks.push({offset: block.offset, size: block.size, word1: block.word1,
        recordCount: null, truncated: true, types: []});
      continue;
    }
    const scanned = scanBlock(v, block, budget);
    result.recordCount += scanned.recordCount;
    result.blocks.push(scanned);
  }
  result.truncated = budget.truncated;
  return result;
}

export function estimateG1EBytes(data) {
  let bytes = (data.size ?? 0) + 1024;
  for (const block of data.blocks ?? []) {
    bytes += 256;
    for (const type of block.types ?? []) {
      bytes += 256;
      for (const preview of type.previews ?? []) {
        bytes += 384 + ((preview.words?.length ?? 0) + (preview.floats?.length ?? 0)) * 80;
      }
    }
  }
  return bytes;
}