// SPDX-License-Identifier: GPL-3.0-only
// Bounded, read-only inspector for .efpl effect-related parameter payloads.
//
// The extension covers five unrelated data shapes, not one format. Every rule
// below comes from verification/efpl-grammar-2026-12-22.md, which read 345
// files (1,113,035,968 B) in place:
//
// - 271 files are pure 0xFF filler, every one exactly 16,384 B and byte
//   identical (Verified: filler/padding blocks, no content).
// - 60 files start with two u32 words 32,32 and follow an exact size law,
//   size = 16 + 4*count@8 + 4156, in 60/60 files (Verified). The count reading
//   is Strongly supported; the last 4156 B are a fixed 1039-word tail whose
//   structure is Unknown.
// - 7 files start with the tag "_DVS" and an ASCII version "1000" (1 file) or
//   "2000" (6) (Verified). A 12-byte header plus 20-byte records fits 6 of 7
//   exactly (the v1000 file has 4 extra trailing bytes, Unknown). The first
//   three floats are unit vectors and the v2000 distance is non-increasing
//   (Strongly supported); the packed word is Unknown.
// - 5 files start with 16 zero bytes and are 131,072 B each (Verified
//   observation only; the rest of their structure is Unknown).
// - 2 files are 131,072 B each with ascending u16 pairs (Hypothesis at most).
//
// A whole-corpus scan found no embedded G1T/G1M/G1E/G1EM/G1ES/DXBC/G1S/KIDS
// magic and no verified reference to any extracted resource (Verified negative
// for exact tags and for eight id spaces; compressed or untagged payloads
// would not be detected). No parameter names, pass lists, type tags or
// resource links were decoded, so none are claimed.

// Bounded work: the hex preview and the filler scan are capped, and every read
// is span-checked against the payload. The stream profile is a single pass
// over the words the header declares.
const PREVIEW_BYTES = 128;
const FILLER_SCAN_LIMIT = 1024 * 1024;
const MAX_HEADER_WORDS = 8;
const STREAM_OFFSET = 16;
const TAIL_BYTES = 4156;
const TAIL_WORDS = TAIL_BYTES / 4;
const DVS_HEADER_BYTES = 12;
const DVS_RECORD_BYTES = 20;
const UNIT_TOLERANCE = 1e-3;
const INDEX_14BIT_MAX = 0x3fff;

export const EFPL_LIMITS = Object.freeze({previewBytes: PREVIEW_BYTES,
  fillerScanLimit: FILLER_SCAN_LIMIT});

// The four evidence labels used across the ERD reports.
export const EVIDENCE = Object.freeze({
  VERIFIED: "Verified",
  STRONG: "Strongly supported",
  HYPOTHESIS: "Hypothesis",
  UNKNOWN: "Unknown"
});

// Shown by the panel for every EFPL file. The format has no verified grammar
// beyond the rows the inspector shows, and no embedded asset was found.
export const EFPL_UNKNOWN_NOTE = "What is not decoded: the 0x20 stream grammar, the header float @12, the 4156-byte tail, the _DVS packed word, and any EFPL-to-resource reference (none was found against eight id spaces). No parameter names, pass lists, type tags or resource links are claimed: the 2026-12-22 survey decoded none.";

// Corpus-level finding shown with a _DVS v2000 table.
export const EFPL_DVS_NOTE = "The six v2000 row sets are nested subsets of one global row list (15/15 pairs, Verified 2026-12-22): the largest file contains all the others and rows sort by distance descending. This is a corpus-level finding, not re-checked from one file.";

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
const hex16 = n => "0x" + n.toString(16).padStart(4, "0");
const percent = value => value === null ? "n/a" : (value * 100).toFixed(1) + "%";
function floatText(value) {
  if (!Number.isFinite(value)) return String(value);
  if (value === 0) return "0";
  const magnitude = Math.abs(value);
  return magnitude < 1e-3 || magnitude >= 1e6
    ? value.toExponential(3)
    : String(Number(value.toFixed(6)));
}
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

// 0x20-led header: count @8, header float @12, exact size law and the fixed
// tail. The law is a validation check, not a reject - a malformed file still
// opens with a warning and only the readable words are profiled.
function header20(v) {
  if (v.byteLength < 16) return null;
  const count = v.getUint32(8, true);
  const expectedSize = STREAM_OFFSET + count * 4 + TAIL_BYTES;
  const streamWords = count;
  const readableWords = Math.max(0, Math.min(count, Math.floor((v.byteLength - STREAM_OFFSET) / 4)));
  const tailOffset = STREAM_OFFSET + count * 4;
  const tailBytes = v.byteLength > tailOffset ? Math.min(TAIL_BYTES, v.byteLength - tailOffset) : 0;
  return {count, expectedSize, actualSize: v.byteLength,
    sizeLawHolds: v.byteLength === expectedSize,
    difference: v.byteLength - expectedSize,
    headerFloat: v.getFloat32(12, true), headerFloatHex: hex32(v.getUint32(12, true)),
    streamOffset: STREAM_OFFSET, streamWords, readableWords,
    truncatedStream: readableWords < streamWords,
    tailOffset, tailBytes, tailWords: Math.floor(tailBytes / 4),
    tailComplete: tailBytes === TAIL_BYTES};
}

// One pass over the declared stream words. Counts are Verified observations;
// every interpretation stays Unknown except the shape of the index words.
function streamProfile(v, words) {
  let floatWords = 0, indexWords = 0, infCount = 0, bit30Words = 0, bit31Words = 0;
  let tagged = 0, plain = 0, within14Bit = 0, min = null, max = null;
  const values = new Set();
  for (let i = 0; i < words; i++) {
    const at = STREAM_OFFSET + i * 4;
    const word = v.getUint32(at, true);
    const value = v.getFloat32(at, true);
    if (Number.isFinite(value) && Math.abs(value) < 1e6) floatWords++;
    if (word === 0x7f800000) infCount++;
    if (word & 0x40000000) bit30Words++;
    if (word & 0x80000000) bit31Words++;
    let index = null;
    if ((word >>> 16) === 0x8000) { index = word & 0x7fffffff; tagged++; }
    else if (word > 0 && word < 0x10000) { index = word; plain++; }
    if (index !== null) {
      indexWords++;
      values.add(index);
      if (index <= INDEX_14BIT_MAX) within14Bit++;
      if (min === null || index < min) min = index;
      if (max === null || index > max) max = index;
    }
  }
  return {words, floatWords, floatShare: words ? floatWords / words : null,
    indexWords, indexShare: words ? indexWords / words : null,
    infCount, bit30Words, bit31Words,
    bit30Share: words ? bit30Words / words : null,
    bit31Share: words ? bit31Words / words : null,
    index: indexWords ? {words: indexWords, tagged, plain, distinct: values.size,
      within14Bit, min, max, width: max - min,
      straddles14Bit: max > INDEX_14BIT_MAX} : null,
    predicate: "finite float32 with |value| < 1e6"};
}

function dvsInfo(v) {
  const version = v.byteLength >= 8 ? tag(v, 4) : "";
  const supported = version === "1000" || version === "2000";
  let count = null, declaredSize = null, difference = null;
  if (v.byteLength >= 12) {
    count = u32(v, 8);
    declaredSize = DVS_HEADER_BYTES + count * DVS_RECORD_BYTES;
    difference = v.byteLength - declaredSize;
  }
  const sizeMatches = declaredSize !== null && difference === 0;
  const info = {version, supported, count, declaredSize, difference,
    sizeMatches, layout: null, readableRecords: 0, directionWord: null,
    distanceWord: null, packedWord: null, unitRows: 0, unitShare: null,
    distanceNonIncreasing: null, firstDistanceViolation: null,
    distanceViolations: 0, packedExample: null, packedLow16Distinct: 0,
    note: version === "2000" ? EFPL_DVS_NOTE
      : version === "1000" ? "v1000 has a different field order and is not part of the verified v2000 nesting."
      : "No record layout was verified for this version.",
    versionEvidence: supported ? EVIDENCE.VERIFIED : EVIDENCE.UNKNOWN,
    recordShapeEvidence: sizeMatches ? EVIDENCE.STRONG : EVIDENCE.UNKNOWN};
  if (count === null || !supported) return info;
  info.layout = version === "1000" ? "packed, x, y, z, distance" : "x, y, z, distance, packed";
  info.directionWord = version === "1000" ? 1 : 0;
  info.distanceWord = version === "1000" ? 4 : 3;
  info.packedWord = version === "1000" ? 0 : 4;
  info.readableRecords = Math.max(0, Math.min(count, Math.floor((v.byteLength - DVS_HEADER_BYTES) / DVS_RECORD_BYTES)));
  let previous = null;
  const low16 = new Set();
  for (let i = 0; i < info.readableRecords; i++) {
    const at = DVS_HEADER_BYTES + i * DVS_RECORD_BYTES;
    const x = v.getFloat32(at + info.directionWord * 4, true);
    const y = v.getFloat32(at + (info.directionWord + 1) * 4, true);
    const z = v.getFloat32(at + (info.directionWord + 2) * 4, true);
    if (Math.abs(Math.hypot(x, y, z) - 1) <= UNIT_TOLERANCE) info.unitRows++;
    const distance = v.getFloat32(at + info.distanceWord * 4, true);
    if (previous !== null && !(distance <= previous)) {
      info.distanceViolations++;
      if (info.firstDistanceViolation === null) info.firstDistanceViolation = i;
    }
    previous = distance;
    const packed = v.getUint32(at + info.packedWord * 4, true);
    if (i === 0) info.packedExample = packed;
    low16.add(packed & 0xffff);
  }
  info.packedLow16Distinct = low16.size;
  info.unitShare = info.readableRecords ? info.unitRows / info.readableRecords : null;
  info.distanceNonIncreasing = info.readableRecords > 0 && info.distanceViolations === 0;
  return info;
}

// One _DVS record read on demand, so the panel can page a 2.4M-row table
// without materialising it.
export function dvsRecord(data, index) {
  const dvs = data?.dvs;
  if (!dvs?.layout || !Number.isInteger(index) || index < 0 || index >= dvs.readableRecords) return null;
  const at = DVS_HEADER_BYTES + index * DVS_RECORD_BYTES;
  const word = offset => data.view.getUint32(at + offset * 4, true);
  const float = offset => data.view.getFloat32(at + offset * 4, true);
  const direction = [float(dvs.directionWord), float(dvs.directionWord + 1), float(dvs.directionWord + 2)];
  const packed = word(dvs.packedWord);
  return {index, direction, length: Math.hypot(...direction),
    distance: float(dvs.distanceWord), packed,
    high16: packed >>> 16, low16: packed & 0xffff};
}

function classify(v, filler) {
  const size = v.byteLength;
  if (!size) return {key: "empty", label: "Empty", evidence: EVIDENCE.UNKNOWN,
    note: "No bytes to classify."};
  if (filler.allFF && filler.wholeFile) return {key: "filler", label: "0xFF filler",
    evidence: EVIDENCE.VERIFIED,
    note: "Every byte is 0xFF. The survey's 271 filler files were 16,384 B each and byte-identical; padding use is supported by those examples."};
  if (size >= 4 && tag(v, 0) === "_DVS") return {key: "dvs", label: "_DVS header",
    evidence: EVIDENCE.VERIFIED,
    note: "The _DVS tag is Verified; versions 1000 and 2000 were surveyed. The record structure is only Strongly supported where the size rule holds, and trailing data is Unknown."};
  if (size >= 8 && u32(v, 0) === 32 && u32(v, 4) === 32) return {key: "20-led", label: "0x20-led",
    evidence: EVIDENCE.VERIFIED,
    note: "First two u32 are 32,32 (60/60 in the survey). Count @8 and the exact size law are shown below; the stream grammar is Unknown."};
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

// Classify a .efpl payload by shape without reading its body.
export function classifyEFPL(input) {
  const v = viewOf(input);
  return classify(v, scanFiller(v));
}

// Parse a .efpl payload into a bounded, evidence-labelled inspection. No
// exception is raised for a short or malformed payload: every family decision
// is made from the bytes that exist, and absent fields stay null.
export function parseEFPL(input) {
  const v = viewOf(input);
  const filler = scanFiller(v);
  const header = readHeader(v);
  const family = classify(v, filler);
  const h20 = family.key === "20-led" ? header20(v) : null;
  const stream = h20 ? streamProfile(v, h20.readableWords) : null;
  const dvs = family.key === "dvs" ? dvsInfo(v) : null;
  const previewLength = Math.min(v.byteLength, PREVIEW_BYTES);
  const preview = {offset: 0, length: previewLength, hex: hexBytes(v, 0, previewLength),
    truncated: v.byteLength > previewLength, evidence: EVIDENCE.VERIFIED};
  return {kind: "efpl", format: "EFPL", size: v.byteLength, family, header, filler,
    header20: h20, stream, dvs, preview, view: v};
}

// Panel rows. Each row carries its own evidence label so the table never shows
// a value without saying how well it is known.
export function efplRows(data) {
  const rows = [];
  const add = (label, value, evidence, note = "") => rows.push({label, value, evidence, note});
  add("Family", data.family.label, data.family.evidence, data.family.note);
  add("Size", data.size + " B", EVIDENCE.VERIFIED, "Measured payload length.");
  add("First 16 bytes", data.header.first16Hex || "(empty)", EVIDENCE.VERIFIED,
    "Header-family grouping key; no field names are assigned to it.");
  add("Leading u32", data.header.leadingWordHex ?? "n/a", EVIDENCE.VERIFIED,
    "Little-endian first word; meaning Unknown.");
  const h = data.header20;
  if (h) {
    add("Count @8", String(h.count), EVIDENCE.STRONG,
      "The only field that scales with the file; the exact size law held in 60/60 surveyed files. Reading it as an element count is not proven.");
    add("Size law", "16 + 4*count + 4156 = " + h.expectedSize + " B - " +
      (h.sizeLawHolds ? "holds" : "violated (file is " + h.actualSize + " B)"),
      h.sizeLawHolds ? EVIDENCE.VERIFIED : EVIDENCE.UNKNOWN,
      h.sizeLawHolds
        ? "The fixed 4156-byte tail is the last 1039 u32 words (Verified in 60/60). This is a validation check, not a hard reject."
        : "The law was exact in all 60 surveyed files, so this file is malformed or a new variant; it still opens read-only with a warning.");
    add("Header float @12", floatText(h.headerFloat) + " (" + h.headerFloatHex + ")",
      EVIDENCE.UNKNOWN,
      "Always a small float in the survey ([-7.6e-5, 6.3e-5], exponent field 105-113); it is not a 32-bit id and its meaning is Unknown.");
    add("Stream", h.truncatedStream
        ? h.readableWords + " of " + h.streamWords + " words readable"
        : h.streamWords + " u32 words",
      EVIDENCE.VERIFIED,
      h.truncatedStream
        ? "The declared stream is truncated by the file end; only the readable prefix was profiled."
        : "Words between offset 16 and the fixed tail.");
    const s = data.stream;
    if (s) {
      add("Float share", percent(s.floatShare) + " (" + s.floatWords + "/" + s.words + ")",
        EVIDENCE.VERIFIED,
        "Share of stream words that are " + s.predicate + ". The float-dominated mix is Verified; what the floats mean is Unknown.");
      add("Index-word share", percent(s.indexShare) + " (" + s.indexWords + "/" + s.words + ")",
        EVIDENCE.VERIFIED,
        "Words of the form 0x8000xxxx or 0x0000xxxx (0 < word < 0x10000). The word forms and values are Verified; their meaning is Unknown.");
      add("+inf sentinels", String(s.infCount), EVIDENCE.VERIFIED,
        "Exact 0x7f800000 words - the most frequent exact value. Their role is Unknown.");
      add("bit 30 / bit 31", percent(s.bit30Share) + " / " + percent(s.bit31Share),
        EVIDENCE.VERIFIED,
        "Words with bit 30 (or bit 31) set; the two never coincide in the surveyed sample. Flag meanings Unknown.");
      if (s.index) add("Index window",
        s.index.min + "-" + s.index.max + " (" + s.index.distinct + " distinct, width " + s.index.width + ")",
        EVIDENCE.VERIFIED,
        "Union of tagged (" + s.index.tagged + ") and plain (" + s.index.plain + ") index words; " +
        s.index.within14Bit + " of " + s.index.words + " are within 14 bits. " +
        (s.index.straddles14Bit
          ? "The window crosses the 14-bit ceiling 2^14-1: the surveyed tail words are 14-bit-scale with narrow overlapping windows, but the stream as a whole is not confined to 14 bits."
          : "The window stays within the 14-bit range 2^14-1.") + " Meaning Unknown.");
    }
    add("Fixed tail", h.tailComplete
        ? TAIL_WORDS + " u32 words (" + TAIL_BYTES + " B)"
        : h.tailWords + " of " + TAIL_WORDS + " words",
      EVIDENCE.UNKNOWN,
      "Length Verified in the survey (4156 B in 60/60); internal structure Unknown and not guessed. Its last words are +inf-heavy (Verified observation).");
  }
  const d = data.dvs;
  if (d) {
    add("_DVS version", d.version || "n/a", d.versionEvidence,
      "ASCII version after the tag; only 1000 and 2000 were surveyed.");
    add("_DVS record count", d.count === null ? "n/a" : String(d.count), EVIDENCE.VERIFIED,
      "u32 at offset 8; Verified against the exact size rule where it holds.");
    add("_DVS size rule", d.declaredSize === null ? "n/a"
        : "12 + " + d.count + " x 20 = " + d.declaredSize + " B",
      d.recordShapeEvidence,
      d.declaredSize === null ? "Too short to read the count word."
        : d.sizeMatches ? "The file is exactly this size (6 of 7 files in the 2026-12-22 recount; the v1000 file has 4 trailing bytes, Unknown)."
        : "The file is " + Math.abs(d.difference) + " B " + (d.difference > 0 ? "longer" : "shorter") +
          " than this; trailing data is Unknown.");
    if (d.layout) {
      add("Record layout", d.layout, EVIDENCE.STRONG,
        "Field order from the unit-length test: the first three floats are the direction and the fourth is the distance; the order swaps between versions. No field names beyond these were decoded.");
      add("Unit vectors", percent(d.unitShare) + " (" + d.unitRows + "/" + d.readableRecords + ")",
        EVIDENCE.STRONG,
        "Share of records whose first three floats have length 1 within 1e-3. Strongly supported as a unit direction; no ground truth exists.");
      add("Distance order", d.distanceNonIncreasing ? "non-increasing"
          : "not non-increasing (" + d.distanceViolations + " increases, first at record " + d.firstDistanceViolation + ")",
        d.distanceNonIncreasing ? EVIDENCE.STRONG : EVIDENCE.VERIFIED,
        d.distanceNonIncreasing
          ? "Distances sort from far to near in the surveyed v2000 files. The row order is Verified; what the distance means is a Hypothesis."
          : "Measured increases in the distance column. The distance reading is still the best-supported one (unit-vector evidence), but this file's row order is not fully sorted; what the distance means is a Hypothesis.");
      add("Packed word", d.packedExample === null ? "n/a"
          : hex32(d.packedExample) + " (low16 " + hex16(d.packedExample & 0xffff) +
            ", " + d.packedLow16Distinct + " distinct low16 values)",
        EVIDENCE.UNKNOWN,
        "The low16 word repeats across files for the same row index while high16 differs per file; it is not a direction index (rows sharing a low16 have different vectors). Meaning Unknown.");
    }
  }
  add("Hex preview", data.preview.length + " B" + (data.preview.truncated ? " of " + data.size : ""),
    EVIDENCE.VERIFIED, "Bounded preview; the full payload is not rendered.");
  return rows;
}

// A sliced view retains its entire backing buffer. Count that allocation once,
// then the small listing objects and bounded strings built beside it.
export function estimateEFPLBytes(data) {
  return (data.view?.buffer?.byteLength ?? 0) + 256 +
    (data.preview?.hex?.length ?? 0) + (data.header?.words?.length ?? 0) * 24 +
    (data.header20 ? 256 : 0) + (data.dvs ? 128 : 0);
}
