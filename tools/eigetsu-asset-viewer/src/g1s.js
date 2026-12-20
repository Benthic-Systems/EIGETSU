// SPDX-License-Identifier: GPL-3.0-only
// Bounded, read-only parser for the little-endian PC G1S shader-set container.
//
// Verified layout (300 header scans and a 44-file deep sample of the FateSR
// extraction; see verification/g1s-format-survey-2026-12-20.md): magic _S2G at
// 0, ASCII version at 4 ("3000"/"4000"/"5000"), u32 file size at 8, constant
// 0x00100001 at 0x0C, a zero-padded 32-byte permutation name at 0x10, a
// metadata/table region from 0x30, u32 first-DXBC offset at 0xB0 and u32 total
// DXBC bytes at 0xB4 (first + total = file size). The payload is a contiguous
// sequence of standard Microsoft DXBC blobs ending exactly at EOF. Every
// embedded shader in the sample is Shader Model 5.0 vertex or pixel bytecode.

const MAGIC = "_S2G";
const HEADER = 0xb8;
const METADATA_START = 0x30;
const NAME_LENGTH = 32;
// The surveyed corpus tops out at 118 blobs in one file; keep slack for the
// unverified 179-entry count field of the 20 MB outlier.
const MAX_BLOBS = 4096;
const MAX_DXBC_CHUNKS = 64;
const MIN_METADATA_STRING = 4;
const MAX_METADATA_STRING = 128;
const MAX_METADATA_STRINGS = 256;
// Stage codes from the high word of the SHEX version token (0x50 = SM 5.0).
const STAGES = ["ps", "vs", "gs", "hs", "ds", "cs"];

function viewOf(input) {
  if (input instanceof ArrayBuffer) return new DataView(input);
  if (ArrayBuffer.isView(input)) return new DataView(input.buffer, input.byteOffset, input.byteLength);
  throw new Error("Expected a binary buffer.");
}
function span(v, at, size, end = v.byteLength) {
  if (!Number.isSafeInteger(at) || !Number.isSafeInteger(size) || at < 0 ||
      size < 0 || at + size > end || end > v.byteLength) {
    throw new Error("Truncated or invalid G1S binary range.");
  }
}
function u32(v, at, end) { span(v, at, 4, end); return v.getUint32(at, true); }
function tag(v, at, end) {
  span(v, at, 4, end);
  return String.fromCharCode(...new Uint8Array(v.buffer, v.byteOffset + at, 4));
}
function limited(n, limit, label) {
  if (n > limit) throw new Error(label + " exceeds the viewer limit.");
  return n;
}
const hex = n => "0x" + n.toString(16);

function readVersion(v) {
  let version = "";
  for (let i = 0; i < 4; i++) {
    const b = v.getUint8(4 + i);
    if (b < 0x30 || b > 0x39) throw new Error("Invalid G1S version.");
    version += String.fromCharCode(b);
  }
  return version;
}

function readName(v) {
  let name = "";
  for (let i = 0; i < NAME_LENGTH; i++) {
    const b = v.getUint8(0x10 + i);
    if (b === 0) return name;
    if (b < 0x20 || b > 0x7e) throw new Error("Invalid G1S permutation name.");
    name += String.fromCharCode(b);
  }
  return name;
}

// Printable ASCII runs in the metadata region, deduplicated in first-seen
// order and capped so a malformed file cannot grow the listing without bound.
// Only MAX_METADATA_STRING characters of a run are ever appended; a multi-MiB
// run is scanned but never accumulated, so heap stays flat.
function metadataStrings(v, start, end) {
  const strings = [], seen = new Set();
  let truncated = false, at = start;
  while (at < end) {
    const runStart = at;
    while (at < end) {
      const b = v.getUint8(at);
      if (b < 0x20 || b > 0x7e) break;
      at++;
    }
    const runLength = at - runStart;
    if (runLength >= MIN_METADATA_STRING) {
      if (runLength > MAX_METADATA_STRING) truncated = true;
      const length = Math.min(runLength, MAX_METADATA_STRING);
      let text = "";
      for (let i = 0; i < length; i++) text += String.fromCharCode(v.getUint8(runStart + i));
      if (!seen.has(text)) {
        if (strings.length < MAX_METADATA_STRINGS) { seen.add(text); strings.push(text); }
        else truncated = true;
      }
    }
    at++;
  }
  return {strings, truncated};
}

function parseBlob(v, at, end, index) {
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
  const ranges = chunks.map(c => [c.offset, c.offset + 8 + c.size]).sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < ranges.length; i++) {
    if (ranges[i][0] < ranges[i - 1][1]) throw new Error("Overlapping DXBC chunks in blob " + index + ".");
  }
  let stage = null, shaderModel = null, stageLabel = null, shexToken = null;
  if (chunks.filter(chunk => chunk.type === "SHEX").length > 1) {
    throw new Error("Duplicate DXBC SHEX chunks in blob " + index + ".");
  }
  const shex = chunks.find(chunk => chunk.type === "SHEX");
  if (shex && shex.size >= 4) {
    shexToken = u32(v, at + shex.offset + 8, stop);
    const code = (shexToken >>> 16) & 0xffff;
    stage = STAGES[code] ?? null;
    const major = (shexToken >> 4) & 0xf, minor = shexToken & 0xf;
    shaderModel = major + "." + minor;
    stageLabel = (stage ?? "stage" + hex(code)) + "_" + major + "_" + minor;
  }
  return {index, offset: at, size, chunks, stage, shaderModel, stageLabel, shexToken};
}

export function parseG1S(input) {
  const v = viewOf(input);
  span(v, 0, HEADER);
  if (tag(v, 0) !== MAGIC) throw new Error("Expected a little-endian PC G1S file.");
  const version = readVersion(v);
  const fileSize = u32(v, 8);
  if (fileSize !== v.byteLength) throw new Error("G1S file size field does not match the data.");
  const flags = u32(v, 0x0c);
  const name = readName(v);
  const dxbcOffset = u32(v, 0xb0);
  const dxbcSize = u32(v, 0xb4);
  if (dxbcOffset < HEADER || dxbcOffset > fileSize ||
      dxbcSize > fileSize - dxbcOffset || dxbcOffset + dxbcSize !== fileSize) {
    throw new Error("Inconsistent G1S DXBC region.");
  }
  const metadataSize = dxbcOffset - METADATA_START;
  const {strings, truncated} = metadataStrings(v, METADATA_START, dxbcOffset);
  const blobs = [];
  for (let at = dxbcOffset; at < fileSize;) {
    const index = blobs.length;
    limited(index + 1, MAX_BLOBS, "DXBC blob count");
    const blob = parseBlob(v, at, fileSize, index);
    blobs.push(blob);
    at += blob.size;
  }
  return {kind: "shader-set", version, name, fileSize, flags,
    metadataOffset: METADATA_START, metadataSize,
    dxbcOffset, dxbcSize, blobs,
    metadataStrings: strings, metadataStringsTruncated: truncated, view: v};
}

// The source buffer is retained by view. Count it once, then conservatively
// estimate the decoded JS objects and strings retained alongside it.
export function estimateG1SBytes(data) {
  let bytes = (data.view?.byteLength ?? data.fileSize ?? 0) + 512;
  bytes += (data.name?.length ?? 0) * 2;
  for (const text of data.metadataStrings ?? []) bytes += 64 + text.length * 2;
  for (const blob of data.blobs ?? []) {
    bytes += 512;
    for (const chunk of blob.chunks ?? []) bytes += 256 + (chunk.type?.length ?? 0) * 2;
  }
  return bytes;
}
