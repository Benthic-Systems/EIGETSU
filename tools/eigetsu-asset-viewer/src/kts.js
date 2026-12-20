// SPDX-License-Identifier: GPL-3.0-only
// Bounded, read-only parser for the little-endian PC GSTK/KTS texture-slot
// table.
//
// Verified layout (4,176 files of the FateSR extraction; see
// verification/kts-slot-survey-2026-12-20.md): a 16-byte header
// "GSTK" + u32 0 + u16 N + u16 1 + u32 1, then N 12-byte records
// [u32 index][u16 a][u16 b][u32 c]. size == 16 + N*12 in every file and N is
// 4..12 in the corpus. index is the slot position 0..N-1 except for eight
// records in four files whose index has bit 16 set (0x10006..0x10008); that
// flag is reported as Unknown and never interpreted. a and b are small enums
// (18/11 distinct values) and c is 0x00040004 in every record.
//
// Only a=1 (BC1 colour), a=3 (BC5 two-channel) and a=5 (BC4 single-channel)
// have Strongly supported category readings from the G1T format correlation;
// every other value stays Unknown rather than being named by guesswork.

const MAGIC = "GSTK";
const HEADER = 16;
const RECORD = 12;
// The record count is a u16, but the surveyed corpus tops out at 12 slots and
// the viewer never needs a large table.
const MAX_SLOTS = 4096;
const INDEX_FLAG = 0x10000;

function viewOf(input) {
  if (input instanceof ArrayBuffer) return new DataView(input);
  if (ArrayBuffer.isView(input)) return new DataView(input.buffer, input.byteOffset, input.byteLength);
  throw new Error("Expected a binary buffer.");
}
function span(v, at, size, end = v.byteLength) {
  if (!Number.isSafeInteger(at) || !Number.isSafeInteger(size) || at < 0 ||
      size < 0 || at + size > end || end > v.byteLength) {
    throw new Error("Truncated or invalid KTS binary range.");
  }
}
function tag(v, at) {
  span(v, at, 4);
  return String.fromCharCode(...new Uint8Array(v.buffer, v.byteOffset + at, 4));
}
function u32(v, at, end) { span(v, at, 4, end); return v.getUint32(at, true); }
function u16(v, at, end) { span(v, at, 2, end); return v.getUint16(at, true); }

// Category names are assigned only where the survey's evidence is Strongly
// supported. The label is a reading, not a verified field name.
export const CATEGORY_LABELS = new Map([
  [1, {label: "albedo", confidence: "strongly supported"}],
  [3, {label: "normal/height", confidence: "strongly supported"}],
  [5, {label: "BC4-like", confidence: "strongly supported"}]
]);
export function categoryLabel(a) {
  return CATEGORY_LABELS.get(a) ?? {label: "category " + a, confidence: "unknown"};
}

// Layout signature: the first four records are the fixed prologue
// (1:1, 2:59, 3:8, 5:0) in every surveyed file, and only 29 distinct extra
// lists exist across the whole corpus, so the extra category list identifies
// the layout.
export function layoutSignature(records) {
  const prologue = [[1, 1], [2, 59], [3, 8], [5, 0]];
  if (records.length < prologue.length ||
      !prologue.every(([a, b], i) => records[i]?.a === a && records[i]?.b === b)) {
    return "unrecognized prologue (" + records.length + " slots)";
  }
  if (records.length === 4) return "base 4";
  const extras = records.length - 4, shown = Math.min(extras, 24);
  return "base 4 + " + records.slice(4, 4 + shown).map(record => record.a).join(" + ") +
    (extras > shown ? " … (" + (extras - shown) + " more)" : "");
}

export function parseKTS(input) {
  const v = viewOf(input);
  span(v, 0, HEADER);
  if (tag(v, 0) !== MAGIC) throw new Error("Expected a little-endian PC GSTK/KTS file.");
  const reserved0 = u32(v, 4);
  const count = u16(v, 8);
  const countHigh = u16(v, 10);
  const trailer = u32(v, 12);
  if (count > MAX_SLOTS) throw new Error("KTS slot count exceeds the viewer limit.");
  const expected = HEADER + count * RECORD;
  if (v.byteLength !== expected) {
    throw new Error("KTS size does not match the slot count (expected " + expected +
      " bytes for " + count + " slots, found " + v.byteLength + ").");
  }
  const records = [];
  let flaggedCount = 0;
  for (let i = 0; i < count; i++) {
    const at = HEADER + i * RECORD;
    const index = u32(v, at);
    const flagged = (index & INDEX_FLAG) !== 0;
    if (flagged) flaggedCount++;
    records.push({index, a: u16(v, at + 4), b: u16(v, at + 6), c: u32(v, at + 8), flagged});
  }
  return {kind: "texture-slots", magic: MAGIC, reserved0, count, countHigh, trailer,
    records, flaggedCount, view: v};
}

// The source buffer is retained by view. Count it once, then conservatively
// estimate the decoded record objects retained alongside it.
export function estimateKTSBytes(data) {
  let bytes = (data.view?.buffer.byteLength ?? 0) + 256;
  for (const record of data.records ?? []) bytes += 96;
  return bytes;
}
