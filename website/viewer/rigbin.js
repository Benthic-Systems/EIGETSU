// SPDX-License-Identifier: GPL-3.0-only
// Bounded, read-only parser for .rigbin rig metadata tables.
//
// Verified layout (98 files; see verification/unviewed-families-survey-2026-12-21.md):
//   char4  magic    "BGIR"
//   u32    version  2 in every surveyed file
//   u32    size     equals the file size (98/98)
//   u32    id       Unknown meaning
//   (size - 16) / 16 records of 16 bytes
// Every surveyed size is a multiple of 16, so the payload is 0-46 records and
// there is no record count field: the count is derived from the size field.
// Reading each record as four little-endian f32 values is Strongly supported:
// all 7,868 surveyed words were finite and in plausible scene-unit ranges.
// What the columns mean (transforms? constraints? lengths?) is a Hypothesis,
// and the format's semantics are Unknown.

const MAGIC = "BGIR";
const HEADER = 16;
const RECORD = 16;
const VERSION = 2;
const MAX_RIGBIN_RECORDS = 4096;

// Evidence labels for the inspector. They travel with the parse result so the
// UI never has to invent a confidence level.
export const RIGBIN_EVIDENCE = {
  container: "Verified",
  records: "Strongly supported",
  semantics: "Hypothesis",
  columns: "Unknown"
};

function viewOf(input) {
  if (input instanceof ArrayBuffer) return new DataView(input);
  if (ArrayBuffer.isView(input)) return new DataView(input.buffer, input.byteOffset, input.byteLength);
  throw new Error("Expected a binary buffer.");
}
function span(v, at, size, end = v.byteLength) {
  if (!Number.isSafeInteger(at) || !Number.isSafeInteger(size) || at < 0 ||
      size < 0 || at + size > end || end > v.byteLength) {
    throw new Error("Truncated or invalid RIGBIN binary range.");
  }
}
function u32(v, at) { span(v, at, 4); return v.getUint32(at, true); }
function limited(n, limit, label) {
  if (n > limit) throw new Error(label + " exceeds the viewer limit.");
  return n;
}
const hex32 = n => "0x" + n.toString(16).padStart(8, "0");

// Parse a .rigbin payload. The header's size field is the only length rule in
// the format, so a mismatch is a rejection; the version is data, not a rule,
// and an unsurveyed one only warns.
export function parseRigbin(input) {
  const v = viewOf(input);
  span(v, 0, HEADER);
  let magic = "";
  for (let i = 0; i < 4; i++) magic += String.fromCharCode(v.getUint8(i));
  if (magic !== MAGIC) throw new Error("Expected a RIGBIN rig metadata file.");
  const version = u32(v, 4), declaredSize = u32(v, 8), id = u32(v, 12);
  if (declaredSize !== v.byteLength)
    throw new Error("RIGBIN declares " + declaredSize + " bytes but the file has " + v.byteLength + ".");
  if ((v.byteLength - HEADER) % RECORD)
    throw new Error("RIGBIN record section must be a multiple of 16 bytes.");
  const recordCount = limited((v.byteLength - HEADER) / RECORD, MAX_RIGBIN_RECORDS, "RIGBIN record count");
  const warnings = [];
  if (version !== VERSION)
    warnings.push("Version " + version + " is not the surveyed version 2; the record layout is unverified.");
  const records = [];
  let nonFinite = 0;
  for (let i = 0; i < recordCount; i++) {
    const at = HEADER + i * RECORD;
    const values = Array.from({length: 4}, (_, j) => v.getFloat32(at + j * 4, true));
    const words = Array.from({length: 4}, (_, j) => v.getUint32(at + j * 4, true));
    for (const value of values) if (!Number.isFinite(value)) nonFinite++;
    records.push({index: i, values, words});
  }
  if (nonFinite) warnings.push(nonFinite + " non-finite float value(s) found.");
  return {kind: "rig-table", format: "RIGBIN", magic: MAGIC, version, declaredSize,
    id, idHex: hex32(id), recordCount, records, warnings, nonFinite,
    evidence: RIGBIN_EVIDENCE, view: v};
}

// A sliced view retains its entire backing buffer. Count that allocation once.
export function estimateRigbinBytes(data) {
  return (data.view?.buffer?.byteLength ?? 0) + 512 + (data.records?.length ?? 0) * 128;
}
