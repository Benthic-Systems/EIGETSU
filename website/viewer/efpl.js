// SPDX-License-Identifier: GPL-3.0-only
// Bounded, read-only classifier for .efpl effect-related parameter payloads.
//
// The format is heterogeneous and its structure is Unknown. Every rule below
// comes from verification/unviewed-families-survey-2026-12-21.md, which read
// 345 files (1,113,035,968 B) in place:
//
// - 271 files are pure 0xFF filler, every one exactly 16,384 B and byte
//   identical (Verified: filler/padding blocks, no content).
// - 60 files start with two u32 words 32,32 (Verified header shape). 64.0% of
//   the u32 words after offset 16 are finite floats below 1e6 (Verified
//   counts), which Strongly supports float parameter/curve tables; the table
//   grammar itself is not proven.
// - 7 files start with the tag "_DVS" and an ASCII version "1000" (1 file) or
//   "2000" (6) (Verified). A fresh in-place recount on 2026-12-21 found 6 of
//   the 7 satisfy size == 12 + count@8 * 20 exactly (the survey reported 4 of
//   7); one file carries 4 extra trailing bytes (Unknown). That Strongly
//   supports a 12-byte header plus 20-byte records without proving them.
// - 5 files start with 16 zero bytes and are 131,072 B each (Verified
//   observation only; the rest of their structure is Unknown).
// - 2 files are 131,072 B each with ascending u16 pairs (Hypothesis at most).
//
// A whole-corpus scan found no embedded G1T/G1M/G1E/G1EM/G1ES/DXBC/G1S/KIDS
// magic (Verified negative for exact tags; compressed or untagged payloads
// would not be detected). Nothing here is named beyond what the survey
// verified: this module classifies and lists, it does not decode semantics.

// Bounded work: the hex preview, the float metric prefix and the filler scan
// are all capped, and every read is span-checked against the payload.
const PREVIEW_BYTES = 128;
const FLOAT_PREFIX_BYTES = 4096;
const FILLER_SCAN_LIMIT = 1024 * 1024;
const MAX_HEADER_WORDS = 8;

export const EFPL_LIMITS = Object.freeze({previewBytes: PREVIEW_BYTES,
  floatPrefixBytes: FLOAT_PREFIX_BYTES, fillerScanLimit: FILLER_SCAN_LIMIT});

// The four evidence labels used across the ERD reports.
export const EVIDENCE = Object.freeze({
  VERIFIED: "Verified",
  STRONG: "Strongly supported",
  HYPOTHESIS: "Hypothesis",
  UNKNOWN: "Unknown"
});

// Shown by the panel for every EFPL file. The format has no verified grammar
// and no embedded asset was found, so the listing never claims more.
export const EFPL_UNKNOWN_NOTE = "Structure Unknown - listing only. The format is heterogeneous and no field is named beyond what the 2026-12-21 survey verified. A whole-corpus scan found no embedded G1T/G1M/G1E/G1EM/G1ES/DXBC/G1S/KIDS magic (Verified negative for exact tags; compressed or untagged payloads would not be detected).";

function viewOf(input) {
  if (input instanceof ArrayBuffer) return new DataView(input);
  if (ArrayBuffer.isView(input)) return new DataView(input.buffer, input.byteOffset, input.byteLength);
  throw new Error("Expected a binary buffer.");
}
function span(v, at, size, end = v.byteLength) {
  if (!Number.isSafeInteger(at) || !Number.isSafeInteger(size) || at < 0 ||
      size < 0 || at + size > end || end > v.byteLength) {
    throw new Error("Truncated or invalid EFPL binary range.");
  }
}
function tag(v, at) {
  span(v, at, 4);
  return String.fromCharCode(...new Uint8Array(v.buffer, v.byteOffset + at, 4));
}
function u32(v, at, end) { span(v, at, 4, end); return v.getUint32(at, true); }
const hex32 = n => "0x" + n.toString(16).padStart(8, "0");
function hexBytes(v, at, length) {
  span(v, at, length);
  let text = "";
  for (let i = 0; i < length; i++) text += (i ? " " : "") + v.getUint8(at + i).toString(16).padStart(2, "0");
  return text;
}

// 0xFF filler is only claimed when every byte was scanned. For a file above
// the scan cap the prefix result is reported but the family is not claimed.
function scanFiller(v) {
  const limit = Math.min(v.byteLength, FILLER_SCAN_LIMIT);
  const bytes = new Uint8Array(v.buffer, v.byteOffset, limit);
  let scannedBytes = 0, allFF = limit > 0;
  for (let i = 0; i < bytes.length; i++) {
    scannedBytes++;
    if (bytes[i] !== 0xff) { allFF = false; break; }
  }
  const wholeFile = scannedBytes === v.byteLength;
  return {allFF, scannedBytes, wholeFile,
    // A non-0xFF byte proves the file is not filler; an all-0xFF prefix
    // beyond the cap proves nothing about the rest.
    evidence: !allFF || wholeFile ? EVIDENCE.VERIFIED : EVIDENCE.UNKNOWN};
}

// Header family: the raw leading words and the first-16-byte grouping key the
// survey used. These are observations only; no word is given a meaning.
function readHeader(v) {
  const words = [];
  const count = Math.min(MAX_HEADER_WORDS, Math.floor(v.byteLength / 4));
  for (let i = 0; i < count; i++) {
    const value = u32(v, i * 4);
    words.push({index: i, value, hex: hex32(value)});
  }
  return {words, leadingWord: count ? words[0].value : null,
    leadingWordHex: count ? words[0].hex : null,
    first16Hex: hexBytes(v, 0, Math.min(16, v.byteLength)),
    evidence: EVIDENCE.VERIFIED};
}

// Float fraction over a bounded prefix after offset 16. A word counts when it
// reads as a finite float32 with |value| < 1e6 - the survey's predicate. The
// count is Verified; what the floats mean is only Strongly supported for the
// 0x20-led family and Unknown elsewhere.
function floatStats(v) {
  const prefixBytes = Math.min(Math.max(0, v.byteLength - 16), FLOAT_PREFIX_BYTES) & ~3;
  const words = prefixBytes / 4;
  let floatWords = 0;
  for (let i = 0; i < words; i++) {
    const value = v.getFloat32(16 + i * 4, true);
    if (Number.isFinite(value) && Math.abs(value) < 1e6) floatWords++;
  }
  return {prefixBytes, words, floatWords,
    fraction: words ? floatWords / words : null,
    predicate: "finite float32 with |value| < 1e6",
    evidence: EVIDENCE.VERIFIED};
}

function dvsInfo(v) {
  const version = v.byteLength >= 8 ? tag(v, 4) : "";
  const supported = version === "1000" || version === "2000";
  let count = null, declaredSize = null, difference = null;
  if (v.byteLength >= 12) {
    count = u32(v, 8);
    declaredSize = 12 + count * 20;
    difference = v.byteLength - declaredSize;
  }
  const sizeMatches = declaredSize !== null && difference === 0;
  return {version, supported, count, declaredSize, difference,
    sizeMatches,
    versionEvidence: supported ? EVIDENCE.VERIFIED : EVIDENCE.UNKNOWN,
    recordShapeEvidence: sizeMatches ? EVIDENCE.STRONG : EVIDENCE.UNKNOWN};
}

function classify(v, filler) {
  const size = v.byteLength;
  if (!size) return {key: "empty", label: "Empty", evidence: EVIDENCE.UNKNOWN,
    note: "No bytes to classify."};
  if (filler.allFF && filler.wholeFile) return {key: "filler", label: "0xFF filler",
    evidence: EVIDENCE.VERIFIED,
    note: "Every byte is 0xFF. The survey's 271 filler files were 16,384 B each; padding use is supported by those examples."};
  if (size >= 4 && tag(v, 0) === "_DVS") return {key: "dvs", label: "_DVS header",
    evidence: EVIDENCE.VERIFIED,
    note: "The _DVS tag is Verified; versions 1000 and 2000 were surveyed. The record structure is only Strongly supported where the size rule holds, and trailing data is Unknown."};
  if (size >= 8 && u32(v, 0) === 32 && u32(v, 4) === 32) return {key: "20-led", label: "0x20-led",
    evidence: EVIDENCE.VERIFIED,
    note: "First two u32 are 32,32 (60/60 in the survey). Parameter/curve tables are Strongly supported for the surveyed float-dominated examples; this header alone does not establish that interpretation. Table grammar is Unknown."};
  if (size >= 16) {
    let zero = true;
    for (let i = 0; i < 16; i++) if (v.getUint8(i) !== 0) { zero = false; break; }
    if (zero) return {key: "zero-led", label: "Zero-led", evidence: EVIDENCE.VERIFIED,
      note: "The 16 leading zero bytes are a Verified observation only; the later structure is Unknown."};
  }
  return {key: "other", label: "Other leading bytes", evidence: EVIDENCE.UNKNOWN,
    note: filler.allFF
      ? "The scanned prefix is all 0xFF but the file exceeds the filler scan cap, so pure filler is not claimed."
      : "No verified family rule matches. The survey's other group (2 files, 131,072 B, ascending u16 pairs) is a Hypothesis at most."};
}

// Parse a .efpl payload into a bounded structural listing. No exception is
// raised for a short or empty payload: every family decision is made from the
// bytes that exist, and absent fields stay null.
export function parseEFPL(input) {
  const v = viewOf(input);
  const filler = scanFiller(v);
  const header = readHeader(v);
  const family = classify(v, filler);
  const floats = floatStats(v);
  const dvs = family.key === "dvs" ? dvsInfo(v) : null;
  const ids = family.key === "20-led" && v.byteLength >= 16
    ? [8, 12].map(offset => { const value = u32(v, offset); return {offset, value, hex: hex32(value)}; })
    : null;
  const previewLength = Math.min(v.byteLength, PREVIEW_BYTES);
  const preview = {offset: 0, length: previewLength, hex: hexBytes(v, 0, previewLength),
    truncated: v.byteLength > previewLength, evidence: EVIDENCE.VERIFIED};
  return {kind: "efpl", format: "EFPL", size: v.byteLength, family, header, filler,
    floats, dvs, ids, preview, view: v};
}

// Panel rows. Each row carries its own evidence label so the table never shows
// a value without saying how well it is known.
export function efplRows(data) {
  const rows = [];
  const add = (label, value, evidence, note = "") => rows.push({label, value, evidence, note});
  add("Family", data.family.label, data.family.evidence, data.family.note);
  add("Size", data.size + " B", EVIDENCE.VERIFIED, "Measured payload length.");
  add("First 16 bytes", data.header.first16Hex || "(empty)", EVIDENCE.VERIFIED,
    "Header-family grouping key (the survey grouped by first-16-byte values); no field names are assigned.");
  add("Leading u32", data.header.leadingWordHex ?? "n/a", EVIDENCE.VERIFIED,
    "Little-endian first word; meaning Unknown.");
  const floats = data.floats;
  add("Float fraction", floats.fraction === null ? "n/a"
      : (floats.fraction * 100).toFixed(1) + "% (" + floats.floatWords + "/" + floats.words + " words)",
    EVIDENCE.VERIFIED,
    "Over the first " + floats.prefixBytes + " bytes after offset 16; a word counts when it is a " +
    floats.predicate + "." + (data.family.key === "20-led" ? " The surveyed float-dominated examples support a parameter/curve-table interpretation." : ""));
  add("0xFF filler", data.filler.allFF ? (data.filler.wholeFile ? "whole file" : "scanned prefix only") : "no",
    data.filler.evidence, "Scanned " + data.filler.scannedBytes + " of " + data.size + " bytes.");
  if (data.dvs) {
    const dvs = data.dvs;
    add("_DVS version", dvs.version || "n/a", dvs.versionEvidence,
      "ASCII version after the tag; only 1000 and 2000 were surveyed.");
    add("_DVS record size", dvs.declaredSize === null ? "n/a"
        : "12 + " + dvs.count + " x 20 = " + dvs.declaredSize + " B",
      dvs.recordShapeEvidence,
      dvs.declaredSize === null ? "Too short to read the count word."
        : dvs.sizeMatches ? "The file is exactly this size (6 of 7 files in the 2026-12-21 in-place recount; the survey reported 4)."
        : "The file is " + Math.abs(dvs.difference) + " B " + (dvs.difference > 0 ? "longer" : "shorter") +
          " than this; trailing data is Unknown.");
  }
  if (data.ids) for (const id of data.ids)
    add("u32 at " + id.offset, id.hex, EVIDENCE.VERIFIED,
      "Id-shaped header word (survey: @8 and @12 are 32-bit ids); meaning Unknown.");
  add("Hex preview", data.preview.length + " B" + (data.preview.truncated ? " of " + data.size : ""),
    EVIDENCE.VERIFIED, "Bounded preview shown under the table.");
  return rows;
}

// A sliced view retains its entire backing buffer. Count that allocation once,
// then the small listing objects and bounded strings built beside it.
export function estimateEFPLBytes(data) {
  return (data.view?.buffer?.byteLength ?? 0) + 256 +
    (data.preview?.hex?.length ?? 0) + (data.header?.words?.length ?? 0) * 24 +
    (data.dvs ? 64 : 0);
}
