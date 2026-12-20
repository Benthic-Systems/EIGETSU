// SPDX-License-Identifier: GPL-3.0-only
// Bounded, read-only parser for PC .texinfo texture-name tables.
//
// Verified layout (3,666 files): a u32 record count followed by that many
// 104-byte records. size == 4 + count*104 in every verified file, and names
// are NUL-terminated ASCII, unique within each file.
//
// Record (104 bytes, little endian):
//   0   char name[64]  NUL-terminated ASCII; bytes after the terminator are padding
//   64  u32 index     0..count-1 in 3,497 of 3,666 verified files
//   68  f32 uv[8]     four UV corner pairs, stored in this order:
//                     (u0,v0), (u1,v0), (u0,v1), (u1,v1)
//                     so u0=uv[0], v0=uv[1], u1=uv[2], v1=uv[5].
//                     All 7,448 verified records satisfy u0<=u1 and v0<=v1.
//   100 u32 flag      1 in 7,438 verified records, 0 in 10
//
// The index target, the flag meaning and the origin of the UV rect are not
// verified. The table is exposed as-is, read-only.

const HEADER_BYTES = 4;
const RECORD_BYTES = 104;
const NAME_BYTES = 64;
const UV_OFFSET = 68;
const FLAG_OFFSET = 100;
// A cap keeps a hostile count from allocating an unbounded record list. The
// largest verified file holds under 1,000 records.
export const MAX_TEXINFO_RECORDS = 65536;

function viewOf(input) {
  if (input instanceof ArrayBuffer) return new DataView(input);
  if (ArrayBuffer.isView(input)) return new DataView(input.buffer, input.byteOffset, input.byteLength);
  throw new Error("Expected a binary buffer.");
}
function u32(v, at) {
  if (at < 0 || at + 4 > v.byteLength) throw new Error("Truncated TEXINFO record.");
  return v.getUint32(at, true);
}
// Names are ASCII identifiers. Keep printable ASCII and escape anything else
// so a hostile file cannot inject markup or control characters into a listing.
export function texinfoName(v, at) {
  let length = 0;
  while (length < NAME_BYTES && v.getUint8(at + length) !== 0) length++;
  let text = "";
  for (let i = 0; i < length; i++) {
    const byte = v.getUint8(at + i);
    text += byte === 0x5c ? "\\\\" : byte >= 0x20 && byte <= 0x7e ? String.fromCharCode(byte) : "\\x" + byte.toString(16).padStart(2, "0");
  }
  return {name: text, terminated: length < NAME_BYTES};
}

export function parseTexinfo(input) {
  const v = viewOf(input);
  if (v.byteLength < HEADER_BYTES) throw new Error("TEXINFO file is shorter than its 4-byte header.");
  const declared = u32(v, 0);
  const available = v.byteLength - HEADER_BYTES;
  // Reject cleanly when the count and the file size disagree. declared*104 is
  // exact in a double (at most ~4.5e11), so the comparison is overflow-safe.
  if (available % RECORD_BYTES !== 0 || declared !== available / RECORD_BYTES) {
    throw new Error("TEXINFO size does not match its record count.");
  }
  const count = Math.min(declared, MAX_TEXINFO_RECORDS);
  const truncated = count < declared;
  const records = [];
  for (let i = 0; i < count; i++) {
    const at = HEADER_BYTES + i * RECORD_BYTES;
    if (at + RECORD_BYTES > v.byteLength) throw new Error("Truncated TEXINFO record.");
    const {name, terminated} = texinfoName(v, at);
    const index = u32(v, at + 64);
    const uv = {
      u0: v.getFloat32(at + UV_OFFSET, true),
      v0: v.getFloat32(at + UV_OFFSET + 4, true),
      u1: v.getFloat32(at + UV_OFFSET + 8, true),
      v1: v.getFloat32(at + UV_OFFSET + 20, true)
    };
    const flag = u32(v, at + FLAG_OFFSET);
    records.push({name, nameTerminated: terminated, index, uv, flag});
  }
  return {kind: "texinfo", declared, count, records, truncated, view: v};
}

// The view retains its entire backing buffer, even for a sliced input.
// Include the decoded record, UV object and bounded name in the session cost.
export function estimateTexinfoBytes(data) {
  let bytes = (data.view?.buffer.byteLength ?? 0) + 512;
  for (const record of data.records ?? []) bytes += 384 + record.name.length * 2;
  return bytes;
}
