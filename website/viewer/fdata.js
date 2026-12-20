// SPDX-License-Identifier: GPL-3.0-only
// Adapted for EIGETSU browser use on 2026-12-19.
// Read-only PC FData reader for EIGETSU.
//
// Archive layout and chunk framing were independently implemented from the
// GPL-3.0 fdata_dump project at f2daff3af9ba2cf9f341d272eb50388295dee52c
// (https://github.com/DeathChaos25/fdata_dump), via the local verified
// fatesr-reader implementation. Retain this attribution and the GPL license
// when distributing this derived reader. No game data is included.

const HEADER = 48;
const CHUNK = 16384;
const WINDOW = 256 * 1024;
const MAX_ARCHIVE_ENTRIES = 1_000_000;
const MAX_RESULTS = 100_000;
const MAX_DECODED = 256 * 1024 * 1024;
const MAX_PACKED = MAX_DECODED + 16 * 1024 * 1024;
const MAX_CHUNK = 1024 * 1024;
// Object-database and bind-table payloads are also indexed: automatic
// texture linking resolves the model's chain through them. They stay out of
// the visible asset list; see app.js.
const TYPES = new Map([
  [0x563bdef1, "g1m"],
  [0xafbec60c, "g1t"],
  [0xad57ebba, "g1t"],
  [0x20a6a0bb, "kidsobjdb"],
  [0x8e39aa37, "ktid"]
]);

function validSize(n) { return Number.isSafeInteger(n) && n >= 0; }
function range(start, length, end) {
  if (!validSize(start) || !validSize(length) || !validSize(end) ||
      start > end || length > end - start) {
    throw new Error("Invalid FData byte range.");
  }
}
function fileSize(file) {
  if (!file || !validSize(file.size) || typeof file.slice !== "function") {
    throw new Error("Expected a local file.");
  }
  return file.size;
}
function u64(view, offset) {
  const n = view.getBigUint64(offset, true);
  if (n > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("FData size exceeds safe integer range.");
  return Number(n);
}
async function readSlice(file, start, length, end = fileSize(file)) {
  range(start, length, end);
  const bytes = await file.slice(start, start + length).arrayBuffer();
  if (bytes.byteLength !== length) throw new Error("FData file changed or is truncated.");
  return new Uint8Array(bytes);
}

// Reuse a bounded window for sequential headers. Large payloads are skipped
// using their entry span rather than read into memory.
function windowReader(file, end) {
  let base = -1, bytes = null;
  return async (start, length) => {
    range(start, length, end);
    if (!bytes || start < base || start - base > bytes.length - length) {
      base = start;
      bytes = await readSlice(file, start, Math.min(Math.max(WINDOW, length), end - start), end);
    }
    return bytes.subarray(start - base, start - base + length);
  };
}
function dataView(bytes) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

// Index only the model and texture types currently supported by the viewer.
// Numeric IDs are identifiers, not verified character names.
export async function indexFData(file, options = {}) {
  const end = fileSize(file);
  if (end < 16 + HEADER) throw new Error("FData archive is too short.");
  const read = windowReader(file, end);
  const entries = [];
  let offset = 16, count = 0;
  while (offset < end) {
    if (++count > MAX_ARCHIVE_ENTRIES) throw new Error("FData entry count exceeds the viewer limit.");
    range(offset, HEADER, end);
    const h = dataView(await read(offset, HEADER));
    if (h.getUint32(0, true) !== 0x4b524449 || h.getUint32(4, true) !== 0x30303030) {
      throw new Error("Invalid or unsupported FData header at 0x" + offset.toString(16) + ".");
    }
    const span = u64(h, 8), packed = u64(h, 16), raw = u64(h, 24);
    const kind = h.getUint32(32, true), id = h.getUint32(36, true);
    const type = h.getUint32(40, true), flags = h.getUint32(44, true);
    if (span < HEADER || packed > span - HEADER) throw new Error("Invalid FData entry bounds.");
    range(offset, span, end);
    const ext = TYPES.get(type);
    if (ext) {
      if (entries.length >= MAX_RESULTS) throw new Error("FData model/texture count exceeds the viewer limit.");
      entries.push({offset, payload: offset + span - packed, packed, raw, kind, id, type, flags, ext});
    }
    if (typeof options.onProgress === "function" && count % 2048 === 0) {
      options.onProgress({offset, size:end, count, matches:entries.length});
    }
    const next = Math.ceil((offset + span) / 16) * 16;
    if (!Number.isSafeInteger(next) || next <= offset) throw new Error("Invalid FData alignment.");
    offset = next;
  }
  return entries;
}

async function inflateChunk(bytes, expected) {
  if (typeof DecompressionStream !== "function") {
    throw new Error("This browser does not support local FData decompression.");
  }
  let reader;
  try {
    reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate")).getReader();
    const result = new Uint8Array(expected);
    let written = 0;
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      if (part.value.length > expected - written) {
        await reader.cancel();
        throw new Error("FData chunk expands beyond its declared size.");
      }
      result.set(part.value, written);
      written += part.value.length;
    }
    if (written !== expected) throw new Error("FData chunk has an unexpected decoded size.");
    return result;
  } catch (error) {
    if (reader) { try { await reader.cancel(); } catch {} }
    throw new Error("Invalid FData compressed chunk: " + (error?.message || String(error)));
  } finally {
    if (reader) { try { reader.releaseLock(); } catch {} }
  }
}

// Decode just the selected entry. Compressed chunks are bounded individually
// and output is preallocated only after checking the declared size.
export async function readFDataEntry(file, entry) {
  const end = fileSize(file);
  if (!entry || !validSize(entry.offset) || !validSize(entry.payload) ||
      !validSize(entry.packed) || !validSize(entry.raw) ||
      !Number.isInteger(entry.flags) || entry.flags < 0 || entry.flags > 0xffffffff) {
    throw new Error("Invalid FData entry descriptor.");
  }
  range(entry.offset, HEADER, end);
  if (entry.payload < entry.offset + HEADER) throw new Error("Invalid FData payload offset.");
  range(entry.payload, entry.packed, end);
  if (entry.raw > MAX_DECODED || entry.packed > MAX_PACKED) {
    throw new Error("FData entry exceeds the viewer size limit.");
  }
  const mode = (entry.flags >>> 20) & 15;
  if (![0, 1, 4].includes(mode)) throw new Error("Unsupported FData compression mode " + mode + ".");
  if (mode === 0 && entry.packed === entry.raw) {
    return (await readSlice(file, entry.payload, entry.raw, end)).buffer;
  }
  const stop = entry.payload + entry.packed, read = windowReader(file, stop);
  const output = new Uint8Array(entry.raw);
  let at = entry.payload, written = 0;
  while (written < output.length) {
    const prefix = mode === 1 ? 4 : 10;
    const h = dataView(await read(at, prefix));
    const packed = mode === 1 ? h.getUint32(0, true) : h.getUint16(0, true);
    at += prefix;
    if (!packed || packed > MAX_CHUNK) throw new Error("Invalid FData compressed chunk length.");
    range(at, packed, stop);
    const expected = Math.min(CHUNK, output.length - written);
    const chunk = await inflateChunk(await read(at, packed), expected);
    output.set(chunk, written);
    written += chunk.length;
    at += packed;
  }
  return output.buffer;
}
