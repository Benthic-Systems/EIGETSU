// SPDX-License-Identifier: GPL-3.0-only
// Bounded, read-only parser for .kidsrender and .kidstask KIDS object
// databases.
//
// Verified layout (15 files: 14 .kidsrender + 1 .kidstask; see
// verification/unviewed-families-survey-2026-12-21.md):
//   char8  magic        "_RGK0000" (.kidsrender) / "_TGK0000" (.kidstask)
//   u32    firstRecord  32 - header size in every surveyed file
//   u32    version      10 in every surveyed file
//   u32    recordCount  equals the number of INGK records in all 15 files
//   u32    databaseId   Unknown meaning (e.g. 0x71d601ff)
//   u32    reserved     0 in every surveyed file
//   u32    size         equals the file size in all 15 files
// Records start at firstRecord and run to EOF:
//   char8  tag          "INGK0000"
//   u32    size         record size including the tag and its fields
//   u32    objectId
//   payload (size - 16 bytes)
// The next record starts at align4(start + size); the walk tiles every
// surveyed file exactly to EOF. The record payload grammar resembles the
// kidsobjdb {typeInfo, count, 12-byte descriptors} shape, but that is only a
// Hypothesis - the framing is all that is Verified. The public "render graph"
// name is not visible in the bytes, so the semantics are Unknown.

const HEADER = 32;
const RECORD_TAG = "INGK0000";
const RECORD_HEAD = 16;
const VERSION = 10;
const MAX_KIDSDB_RECORDS = 65536;
// Keep the per-record payload preview bounded; lengths stay exact.
const MAX_PAYLOAD_PREVIEW = 32;

const FAMILIES = new Map([["_RGK0000", "kidsrender"], ["_TGK0000", "kidstask"]]);

// Evidence labels for the inspector.
export const KIDSDB_EVIDENCE = {
  container: "Verified",
  records: "Verified",
  payloadGrammar: "Hypothesis",
  semantics: "Unknown"
};

function viewOf(input) {
  if (input instanceof ArrayBuffer) return new DataView(input);
  if (ArrayBuffer.isView(input)) return new DataView(input.buffer, input.byteOffset, input.byteLength);
  throw new Error("Expected a binary buffer.");
}
function span(v, at, size, end = v.byteLength) {
  if (!Number.isSafeInteger(at) || !Number.isSafeInteger(size) || at < 0 ||
      size < 0 || at + size > end || end > v.byteLength) {
    throw new Error("Truncated or invalid KIDS binary range.");
  }
}
function tag(v, at, length) {
  span(v, at, length);
  return String.fromCharCode(...new Uint8Array(v.buffer, v.byteOffset + at, length));
}
function u32(v, at) { span(v, at, 4); return v.getUint32(at, true); }
function limited(n, limit, label) {
  if (n > limit) throw new Error(label + " exceeds the viewer limit.");
  return n;
}
function hexBytes(v, at, length) {
  return Array.from(new Uint8Array(v.buffer, v.byteOffset + at, length),
    b => b.toString(16).padStart(2, "0")).join(" ");
}
const hex32 = n => "0x" + n.toString(16).padStart(8, "0");

// Parse a .kidsrender or .kidstask payload. The header's size field and the
// INGK framing are Verified, so violations are rejections; the header count
// and version are reported as warnings instead so a corpus file still lists.
export function parseKidsdb(input) {
  const v = viewOf(input);
  span(v, 0, HEADER);
  const magic = tag(v, 0, 8);
  const family = FAMILIES.get(magic);
  if (!family) throw new Error("Expected a KIDS object database (_RGK0000 or _TGK0000).");
  const firstRecord = u32(v, 8), version = u32(v, 12), declaredCount = u32(v, 16);
  const databaseId = u32(v, 20), reserved = u32(v, 24), declaredSize = u32(v, 28);
  if (declaredSize !== v.byteLength)
    throw new Error("KIDS database declares " + declaredSize + " bytes but the file has " + v.byteLength + ".");
  if (firstRecord < HEADER || firstRecord > v.byteLength)
    throw new Error("Invalid KIDS record offset " + firstRecord + ".");
  const warnings = [];
  if (firstRecord !== HEADER)
    warnings.push("First record offset is " + firstRecord + ", not the surveyed header size " + HEADER + ".");
  if (version !== VERSION)
    warnings.push("Version " + version + " is not the surveyed version " + VERSION + ".");
  if (reserved !== 0)
    warnings.push("Reserved header word is " + reserved + ", not 0.");
  const records = [];
  let at = firstRecord, payloadBytes = 0;
  while (at < v.byteLength) {
    limited(records.length + 1, MAX_KIDSDB_RECORDS, "KIDS record count");
    span(v, at, RECORD_HEAD);
    const recordTag = tag(v, at, 8);
    if (recordTag !== RECORD_TAG)
      throw new Error("Unknown KIDS record tag " + JSON.stringify(recordTag) + " at offset " + at + ".");
    const size = u32(v, at + 8);
    if (size < RECORD_HEAD) throw new Error("Invalid KIDS record size " + size + " at offset " + at + ".");
    span(v, at, size);
    const objectId = u32(v, at + 12);
    const payloadOffset = at + RECORD_HEAD, payloadLength = size - RECORD_HEAD;
    const shown = Math.min(payloadLength, MAX_PAYLOAD_PREVIEW);
    records.push({index: records.length, offset: at, size, objectId, objectIdHex: hex32(objectId),
      payloadOffset, payloadLength, hex: hexBytes(v, payloadOffset, shown),
      truncated: payloadLength > shown});
    payloadBytes += payloadLength;
    at += size + (4 - size % 4) % 4;
  }
  if (at !== v.byteLength)
    throw new Error("KIDS record padding extends past the end of the file.");
  if (declaredCount !== records.length)
    warnings.push("Header count is " + declaredCount + " but " + records.length + " INGK record(s) were read.");
  return {kind: "kids-records", format: "KIDS", magic, family, version, declaredSize,
    declaredCount, databaseId, databaseIdHex: hex32(databaseId), reserved, firstRecord,
    recordCount: records.length, payloadBytes, distinctObjectIds: new Set(records.map(r => r.objectId)).size,
    records, warnings, evidence: KIDSDB_EVIDENCE, view: v};
}

// A sliced view retains its entire backing buffer. Count that allocation once.
export function estimateKidsdbBytes(data) {
  return (data.view?.buffer?.byteLength ?? 0) + 512 + (data.records?.length ?? 0) * (128 + MAX_PAYLOAD_PREVIEW * 3);
}
