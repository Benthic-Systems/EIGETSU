// SPDX-License-Identifier: GPL-3.0-only
// Bounded, read-only parser for G1EM effect metadata (ME1G version 1000).
//
// Verified layout (18 files; see verification/grp-swg-g1em-survey-2026-12-20.md):
//   char4  magic      "ME1G"
//   char4  version    "1000"
//   u32    entryCount 17 in every surveyed file
//   entryCount x {u16 key, u16 value}, starting at 0x0C
//   payload from 0x50 to EOF
// There is NO file-size field anywhere in this format, so nothing is
// validated against a declared size and none is invented here; the payload
// extent is simply 0x50 .. EOF. Entry 0 is (1, recordCount) in the standard
// files - the count is exposed as data, not as a validated length. Entries 12
// and 14 form u32 values (value << 16 | key) that are file-relative offsets in
// 17 of 18 files; they are exposed as offsets only and their targets are
// Unknown. The G1E parser cannot be reused: G1EM has a different magic,
// version, prologue, entry table and no pointer directory.

const MAGIC = "ME1G";
const VERSION = "1000";
const ENTRIES = 0x0c;
const PAYLOAD = 0x50;
const MAX_G1EM_ENTRIES = 64;
const OFFSET_ENTRIES = [12, 14];

function viewOf(input) {
  if (input instanceof ArrayBuffer) return new DataView(input);
  if (ArrayBuffer.isView(input)) return new DataView(input.buffer, input.byteOffset, input.byteLength);
  throw new Error("Expected a binary buffer.");
}
function span(v, at, size, end = v.byteLength) {
  if (!Number.isSafeInteger(at) || !Number.isSafeInteger(size) || at < 0 ||
      size < 0 || at + size > end || end > v.byteLength) {
    throw new Error("Truncated or invalid G1EM binary range.");
  }
}
function tag(v, at) {
  span(v, at, 4);
  return String.fromCharCode(...new Uint8Array(v.buffer, v.byteOffset + at, 4));
}
function u16(v, at) { span(v, at, 2); return v.getUint16(at, true); }
function u32(v, at) { span(v, at, 4); return v.getUint32(at, true); }
function limited(n, limit, label) {
  if (n > limit) throw new Error(label + " exceeds the viewer limit.");
  return n;
}
const hex32 = n => "0x" + n.toString(16).padStart(8, "0");

// Parse a .g1em payload into its entry table and payload extent. Entry keys
// and values are exposed as raw numbers; only entry 0 (count) and entries
// 12/14 (offset-shaped) carry any evidence, and that evidence is labelled.
export function parseG1EM(input) {
  const v = viewOf(input);
  span(v, 0, PAYLOAD);
  if (tag(v, 0) !== MAGIC) throw new Error("Expected a G1EM effect metadata file.");
  const version = tag(v, 4);
  if (version !== VERSION) throw new Error("Unsupported G1EM version " + version + ".");
  const entryCount = limited(u32(v, 8), MAX_G1EM_ENTRIES, "G1EM entry count");
  if (!entryCount) throw new Error("G1EM header has no entries.");
  const tableEnd = ENTRIES + entryCount * 4;
  if (tableEnd > PAYLOAD) throw new Error("G1EM entry table overlaps the payload.");
  const entries = [];
  for (let i = 0; i < entryCount; i++) {
    const at = ENTRIES + i * 4;
    const key = u16(v, at), value = u16(v, at + 2);
    entries.push({index: i, key, value, word: ((value << 16) | key) >>> 0});
  }
  const warnings = [];
  const first = entries[0];
  const recordCount = first.key === 1 ? first.value : null;
  if (recordCount === null)
    warnings.push("Entry 0 is (" + first.key + ", " + first.value + "), not (1, count).");
  const offsets = [];
  for (const index of OFFSET_ENTRIES) {
    const entry = entries[index];
    if (!entry) continue;
    const inRange = entry.word < v.byteLength;
    offsets.push({index, word: entry.word, hex: hex32(entry.word), inRange});
    if (!inRange)
      warnings.push("Entry " + index + " offset " + hex32(entry.word) + " is outside the file.");
  }
  return {kind: "effect-meta", format: "G1EM", magic: MAGIC, version, entryCount, entries,
    recordCount, offsets, warnings,
    payloadOffset: PAYLOAD, payloadLength: v.byteLength - PAYLOAD,
    headerPadding: PAYLOAD - tableEnd, view: v};
}

// A sliced view retains its entire backing buffer. Count that allocation once.
export function estimateG1EMBytes(data) {
  return (data.view?.buffer?.byteLength ?? 0) + 512 + (data.entries?.length ?? 0) * 128;
}
