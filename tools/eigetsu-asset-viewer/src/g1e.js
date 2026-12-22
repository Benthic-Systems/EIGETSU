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
// tile to the end of the first group. Blocks hold 16-byte-aligned records
// {u32 size, u32 0, u32 1, u32 typeId, ...payload}; size includes the 16-byte
// header and records are zero-padded to 16 bytes. Observed type IDs are
// 0, 1, 2, 11, 12, 13, 15, 30, 31 and 32; type 13 carries {count, id,
// components, f32...} in its payload (verified on 32/36-byte records).
// What the headers, blocks, type IDs and parameters mean is Unknown.
//
// Groups (Verified on the corpus): N at 0x68 is the number of groups. Group 1
// is the block chain after the directory. Every further group starts where the
// previous one ends, with a 0x54-byte header {u32 1, identity 4x4 matrix,
// u32 0, u32 0, f32 -1, u32 1} followed by exactly one block that ends where
// the next group starts. Walking that way lists every group and the walked
// count equals N in all 3,250 files (5,131 groups; N is 0-5, at most 5).
//
// Header variants (11 files, all in one directory of the extraction): 0x10 is
// 1 + k instead of 1, k u32 values sit at 0x18, the matrix moves to 0x14
// (= 0x18 + 4k) and every later prologue field and the directory move by 4k
// bytes (k = 1 for ten files, k = 7 for one). The k values at 0x18 are offsets
// of the undecoded remainder after the groups; that remainder starts with a
// matrix-aligned header whose second half matches a regular group header
// (Strongly supported: it is a tail section, not a group, because the walked
// group count already equals N). The tail's full layout is Unknown, so it is
// reported as trailing bytes instead of being rejected.
const MAGIC = "XF1G";
const VERSION = "5200";
const MATRIX = 0x18;
const COUNT = 0x68;
const DIRECTORY = 0x110;
// Shortest verified payload: the 108-byte empty-effect template ends at 0x6C.
const HEADER_END = 0x6C;
const DIR_SIZES = new Set([16, 32, 48, 64]);
const IDENTITY = Array.from({length: 16}, (_, i) => i % 5 === 0 ? 1 : 0);
// Continuation group header: marker, matrix, two zeros, -1, 1.
const GROUP_HEADER = 0x54;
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
  return {offset: block.offset, size: block.size, word1: block.word1, group: block.group,
    recordCount, truncated: budget.truncated,
    types: [...types.values()].sort((a, b) => a.typeId - b.typeId)};
}

// A continuation group header: u32 1, identity 4x4 matrix, u32 0, u32 0,
// f32 -1 and u32 1 (verified on every continuation group in the corpus).
function isGroupHeader(v, at) {
  if (at + GROUP_HEADER + 16 > v.byteLength || u32(v, at) !== 1) return false;
  for (let i = 0; i < 16; i++) if (f32(v, at + 4 + i * 4) !== IDENTITY[i]) return false;
  return u32(v, at + 0x48) === 0 && u32(v, at + 0x4C) === 0xBF800000 && u32(v, at + 0x50) === 1;
}

// Parse one G1E payload into a bounded listing of its header, every group's
// blocks and canonical records. No payload bytes are modified or written.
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
  // 0x10 is 1 in ordinary files. A variant stores 1 + k there, k u32 tail
  // offsets at 0x18, and the matrix offset (0x14) is 0x18 + 4k.
  const headerWords = u32(v, 0x10);
  const extra = headerWords >= 1 ? (headerWords - 1) * 4 : -1;
  if (extra < 0 || u32(v, 0x14) !== MATRIX + extra) throw new Error("Unsupported G1E header variant.");
  span(v, 0, HEADER_END + extra);
  const tailOffsets = [];
  for (let i = 0; i < headerWords - 1; i++) tailOffsets.push(u32(v, MATRIX + i * 4));
  const matrix = [];
  for (let i = 0; i < 16; i++) {
    const value = f32(v, MATRIX + extra + i * 4);
    if (!Number.isFinite(value)) throw new Error("Invalid G1E transform.");
    matrix.push(value);
  }
  const count = u32(v, COUNT + extra);
  if (count > MAX_GROUPS) throw new Error("G1E group count exceeds the viewer limit.");
  const result = {kind: "effect", format: "G1E", version, size, flags, count,
    matrix, matrixIdentity: matrix.every((value, i) => value === IDENTITY[i]),
    headerWords, headerExtra: extra, tailOffsets,
    dirSize: 0, groups: 0, blocks: [], recordCount: 0, truncated: false,
    complete: true, trailingBytes: 0, tail: false};
  if (v.byteLength === HEADER_END + extra) {
    if (count !== 0) throw new Error("Truncated G1E: no pointer directory.");
    return result;
  }
  const dirAt = DIRECTORY + extra;
  const dirSize = u32(v, dirAt);
  if (!DIR_SIZES.has(dirSize)) throw new Error("Unsupported G1E header variant (directory size " + dirSize + ").");
  result.dirSize = dirSize;
  const raw = [];
  let cursor = dirAt + dirSize;
  while (cursor < v.byteLength) {
    if (cursor + 8 > v.byteLength) throw new Error("Truncated G1E: incomplete block header.");
    const blockSize = u32(v, cursor);
    if (blockSize === 0 || blockSize % 16 !== 0 || blockSize > v.byteLength - cursor) break;
    if (raw.length >= MAX_BLOCKS) throw new Error("G1E block chain exceeds the viewer limit.");
    raw.push({offset: cursor, size: blockSize, word1: u32(v, cursor + 4), group: 1});
    cursor += blockSize;
  }
  result.groups = 1;
  // Continuation groups. The corpus has one block per group; a group is only
  // accepted when its whole 0x54-byte header matches.
  while (cursor < v.byteLength && result.groups < count) {
    if (!isGroupHeader(v, cursor)) break;
    const groupSize = u32(v, cursor + GROUP_HEADER);
    if (groupSize === 0 || groupSize % 16 !== 0 || groupSize > v.byteLength - cursor - GROUP_HEADER) break;
    if (raw.length >= MAX_BLOCKS) throw new Error("G1E block chain exceeds the viewer limit.");
    raw.push({offset: cursor + GROUP_HEADER, size: groupSize,
      word1: u32(v, cursor + GROUP_HEADER + 4), group: result.groups + 1});
    cursor += GROUP_HEADER + groupSize;
    result.groups++;
  }
  // Complete means every declared group was listed - whether or not bytes
  // remain: a walk that stops at EOF having listed fewer groups is incomplete.
  result.complete = result.groups === count;
  if (cursor < v.byteLength) {
    // Leftover bytes. Ordinary files must tile exactly; a header variant may
    // end with its undecoded tail, which the prologue table points at.
    result.trailingBytes = v.byteLength - cursor;
    result.tail = tailOffsets.includes(cursor);
    if (extra === 0) throw new Error("G1E block chain does not reach the end of the file.");
  }
  // Directory entry i at 0x114+4i is self-relative to the start of block i+1.
  const entries = dirSize / 4 - 1;
  for (let i = 0; i < entries; i++) {
    const at = dirAt + 4 + i * 4;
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
        group: block.group, recordCount: null, truncated: true, types: []});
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
