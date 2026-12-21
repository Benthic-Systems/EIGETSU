// SPDX-License-Identifier: GPL-3.0-only
// Bounded, read-only inspectors for the one-off FSR asset families that have
// no preview: .2a7f3f74 (MNS container), .g1n (font-family container),
// .1a6300fd (SE1G metadata), .sclshape and .6dbd6ea6 (word tables).
//
// These families are barely characterized. Only the rules counted over the
// whole corpus in verification/unviewed-families-survey-2026-12-21.md are
// asserted; every other field is exposed as a raw number with an explicit
// evidence label, and no semantic meaning is claimed. Single-file families
// describe observations of that file, not corpus-wide rules.

const VERIFIED = "Verified";
const SUPPORTED = "Strongly supported";
const HYPOTHESIS = "Hypothesis";
const UNKNOWN = "Unknown";
const VERIFIED_UNKNOWN = "Verified value \u00b7 meaning Unknown";

const MAX_HEX_PREVIEW = 256;
const MAX_TABLE_ROWS = 512;
const MAX_SCAN_BYTES = 1024 * 1024;

function viewOf(input) {
  if (input instanceof ArrayBuffer) return new DataView(input);
  if (ArrayBuffer.isView(input)) return new DataView(input.buffer, input.byteOffset, input.byteLength);
  throw new Error("Expected a binary buffer.");
}
function span(v, at, size, end = v.byteLength) {
  if (!Number.isSafeInteger(at) || !Number.isSafeInteger(size) || at < 0 ||
      size < 0 || at + size > end || end > v.byteLength) {
    throw new Error("Truncated or invalid binary range.");
  }
}
function tag(v, at) {
  span(v, at, 4);
  return String.fromCharCode(...new Uint8Array(v.buffer, v.byteOffset + at, 4));
}
function u16(v, at, end) { span(v, at, 2, end); return v.getUint16(at, true); }
function u32(v, at, end) { span(v, at, 4, end); return v.getUint32(at, true); }
function limited(n, limit, label) {
  if (n > limit) throw new Error(label + " exceeds the viewer limit.");
  return n;
}
const hex8 = n => n.toString(16).padStart(2, "0");
const hex32 = n => "0x" + n.toString(16).padStart(8, "0");
const hexOffset = (n, digits = 4) => "0x" + n.toString(16).padStart(digits, "0");
const percent = fraction => (fraction * 100).toFixed(2) + "%";
function floatText(n) {
  if (!Number.isFinite(n)) return "non-finite";
  if (n === 0) return "0";
  const magnitude = Math.abs(n);
  return magnitude < 1e-4 || magnitude >= 1e6 ? n.toExponential(3) : String(Number(n.toFixed(4)));
}

// Whole-buffer or bounded-range byte statistics; counts are exact.
function byteStats(v, start = 0, end = v.byteLength) {
  const totalBytes = end - start;
  const bytes = Math.min(totalBytes, MAX_SCAN_BYTES);
  let zeroBytes = 0;
  for (let at = start; at < start + bytes; at++) if (!v.getUint8(at)) zeroBytes++;
  return {bytes, totalBytes, zeroBytes, zeroFraction: bytes ? zeroBytes / bytes : 0};
}

// A bounded, offset-labelled hex preview of the start of the file.
function hexPreview(v, limit = MAX_HEX_PREVIEW) {
  const length = Math.min(v.byteLength, limit);
  const lines = [];
  for (let at = 0; at < length; at += 16) {
    const stop = Math.min(at + 16, length);
    const bytes = [];
    let text = "";
    for (let i = at; i < stop; i++) {
      const byte = v.getUint8(i);
      bytes.push(hex8(byte));
      text += byte >= 0x20 && byte < 0x7f ? String.fromCharCode(byte) : ".";
    }
    lines.push(hexOffset(at) + "  " + bytes.join(" ").padEnd(47) + "  " + text);
  }
  if (v.byteLength > length) lines.push("\u2026 " + (v.byteLength - length) + " more bytes of " + v.byteLength);
  return lines.join("\n");
}

function listing(v, format, {summary, fields, table, unknown = [], warnings = []}) {
  return {kind: "oneoff", format, summary, fields, table, unknown, warnings,
    hex: {text: hexPreview(v), limit: MAX_HEX_PREVIEW, truncated: v.byteLength > MAX_HEX_PREVIEW},
    size: v.byteLength, view: v};
}
function field(label, value, evidence) {
  return {label, value, evidence};
}

// .2a7f3f74 - MNS container.
//
// Verified over all 12 corpus files: the 16-byte header {char4 "MNS", u8 0x80,
// u32 1, u32 size - 16, u32 0} and the "data" chunk {char4 "data",
// u32 size - 32} at 0x10. The header word, the reserved word and the payload
// structure are Unknown.
const MNS_HEADER = 32;
const MNS_MAGIC = [0x4d, 0x4e, 0x53, 0x80];

export function parseMNS(input) {
  const v = viewOf(input);
  span(v, 0, MNS_HEADER);
  for (let i = 0; i < MNS_MAGIC.length; i++) {
    if (v.getUint8(i) !== MNS_MAGIC[i]) throw new Error("Expected an MNS container.");
  }
  const headerWord = u32(v, 4), declaredSize = u32(v, 8), reserved = u32(v, 12);
  const chunkTag = tag(v, 16), chunkSize = u32(v, 20);
  if (chunkTag !== "data") throw new Error('Expected an MNS "data" chunk.');
  if (declaredSize > v.byteLength - 16) throw new Error("MNS header size exceeds the file size.");
  if (chunkSize > v.byteLength - MNS_HEADER) throw new Error("MNS data chunk size exceeds the file size.");
  const warnings = [];
  if (declaredSize !== v.byteLength - 16)
    warnings.push("Header size " + declaredSize + " does not equal the remaining " + (v.byteLength - 16) + " bytes.");
  if (chunkSize !== v.byteLength - MNS_HEADER)
    warnings.push("Data chunk size " + chunkSize + " does not equal the remaining " + (v.byteLength - MNS_HEADER) + " bytes.");
  const payloadEnd = MNS_HEADER + chunkSize;
  const wordCount = Math.floor(chunkSize / 2);
  if (chunkSize % 2) warnings.push("Payload length is odd; the last byte is not part of a u16 word.");
  const distinct = new Set();
  let zeroWords = 0;
  const scannedWords = Math.min(wordCount, MAX_SCAN_BYTES / 2);
  for (let i = 0; i < scannedWords; i++) {
    const word = u16(v, MNS_HEADER + i * 2);
    if (!word) zeroWords++;
    distinct.add(word);
  }
  const stats = byteStats(v, MNS_HEADER, payloadEnd);
  const chunkEnd = chunkSize ? payloadEnd - 1 : MNS_HEADER;
  return listing(v, "MNS", {
    summary: "MNS container \u00b7 header + data chunk \u00b7 " + chunkSize +
      " payload bytes \u00b7 payload semantics Unknown",
    fields: [
      field("Magic @0x00", "MNS 0x80", VERIFIED),
      field("Header word @0x04", String(headerWord), VERIFIED_UNKNOWN),
      field("Header size @0x08", declaredSize + (declaredSize === v.byteLength - 16 ? " (file size - 16)" : ""), VERIFIED),
      field("Reserved @0x0C", String(reserved), VERIFIED_UNKNOWN),
      field("Chunk tag @0x10", '"data"', VERIFIED),
      field("Chunk size @0x14", chunkSize + (chunkSize === v.byteLength - MNS_HEADER ? " (payload length)" : ""), VERIFIED),
      field("Payload", chunkSize + " bytes \u00b7 " + wordCount + " u16 words \u00b7 " +
        distinct.size + " distinct values \u00b7 " + zeroWords + " zero words" +
        (scannedWords < wordCount ? " (first " + scannedWords + " words scanned)" : ""), VERIFIED),
      field("Payload zero bytes", stats.zeroBytes + " of " + stats.bytes + " (" + percent(stats.zeroFraction) + ")" +
        (stats.bytes < stats.totalBytes ? " (scanned prefix; " + stats.totalBytes + " total bytes)" : ""), VERIFIED),
      field("Payload structure", "Unknown; the u16 stream has no verified grammar", UNKNOWN)
    ],
    table: {
      caption: "Chunks", columns: ["Offset", "Tag", "Size", "Extent"],
      rows: [
        ["0x0000", "MNS 0x80 header", "16", "0x0000-0x000F"],
        ["0x0010", '"data"', String(chunkSize), chunkSize ? "0x0020-" + hexOffset(chunkEnd) : "empty"]
      ],
      empty: "No chunks."
    },
    unknown: ["Header word meaning", "Reserved word meaning", "Payload u16 stream structure"],
    warnings
  });
}

// .g1n - G1N font-family container.
//
// Verified for the single corpus file: magic "_N1G0000", u32@8 == file size,
// header words 100 / 10 / size - 128 / 1 / 1 / 100, and a 16-entry table at
// 0x24 of the form FF FF FF XX with XX stepping 0x00..0xFF. 99.93% of the file
// is zero. Count meanings and the palette reading are not proven.
const G1N_RAMP = 0x24;
const G1N_RAMP_ENTRIES = 16;
const G1N_RAMP_END = G1N_RAMP + G1N_RAMP_ENTRIES * 4;

export function parseG1N(input) {
  const v = viewOf(input);
  span(v, 0, G1N_RAMP_END);
  if (tag(v, 0) !== "_N1G") throw new Error("Expected a G1N font container.");
  const version = tag(v, 4);
  const declaredSize = u32(v, 8);
  const warnings = [];
  if (declaredSize !== v.byteLength)
    warnings.push("Header size " + declaredSize + " does not equal the file size " + v.byteLength + ".");
  const words = Array.from({length: 6}, (_, i) => u32(v, 12 + i * 4));
  const ramp = [];
  let rampMatches = true;
  for (let i = 0; i < G1N_RAMP_ENTRIES; i++) {
    const at = G1N_RAMP + i * 4;
    const rgba = [v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3)];
    if (rgba[0] !== 0xff || rgba[1] !== 0xff || rgba[2] !== 0xff || rgba[3] !== i * 0x11) rampMatches = false;
    ramp.push([String(i), rgba.map(hex8).join(" "), String(rgba[3])]);
  }
  if (!rampMatches) warnings.push("The table at 0x24 is not the observed FF FF FF XX ramp.");
  const stats = byteStats(v);
  let nonZeroAfterHeader = 0, firstAfterHeader = null, lastAfterHeader = null;
  const afterEnd = Math.min(v.byteLength, G1N_RAMP_END + MAX_SCAN_BYTES);
  for (let at = G1N_RAMP_END; at < afterEnd; at++) {
    if (!v.getUint8(at)) continue;
    nonZeroAfterHeader++;
    if (firstAfterHeader === null) firstAfterHeader = at;
    lastAfterHeader = at;
  }
  return listing(v, "G1N", {
    summary: "G1N font-family container \u00b7 " + percent(stats.zeroFraction) +
      " zero bytes \u00b7 payload content Unknown",
    fields: [
      field("Magic @0x00", '_N1G + version "' + version + '"', VERIFIED),
      field("Family", "G1N font family (font-editor-like counts and an alpha ramp)", SUPPORTED),
      field("Declared size @0x08", declaredSize + (declaredSize === v.byteLength ? " (file size)" : ""), VERIFIED),
      ...words.map((word, i) => field("Word @" + hexOffset(12 + i * 4),
        String(word) + (12 + i * 4 === 0x14 && word === v.byteLength - 128 ? " (file size - 128)" : ""),
        VERIFIED_UNKNOWN)),
      field("Table @0x24", "16 entries FF FF FF XX, XX 0x00 to 0xFF" + (rampMatches ? "" : " (pattern not matched)"),
        VERIFIED + " bytes \u00b7 palette reading " + HYPOTHESIS),
      field("Zero bytes", stats.zeroBytes + " of " + stats.bytes + " (" + percent(stats.zeroFraction) + ")" +
        (stats.bytes < stats.totalBytes ? " (scanned prefix; " + stats.totalBytes + " total bytes)" : ""), VERIFIED),
      field("Non-zero after 0x64", nonZeroAfterHeader + (afterEnd < v.byteLength ? " (first " + (afterEnd - G1N_RAMP_END) + " bytes scanned)" : "") +
        (firstAfterHeader === null ? "" : " bytes, " + hexOffset(firstAfterHeader) + " to " + hexOffset(lastAfterHeader)),
        VERIFIED + " \u00b7 meaning Unknown"),
      field("Payload content", "The surveyed file had no identified glyph data; this payload is not decoded", UNKNOWN)
    ],
    table: {
      caption: "16-entry table at 0x24 (palette reading: " + HYPOTHESIS + ")",
      columns: ["#", "Bytes", "Byte 3"],
      rows: ramp, empty: "No ramp entries."
    },
    unknown: ["Header word meanings", "Payload content", "Meaning of the non-zero bytes near EOF"],
    warnings
  });
}

// .1a6300fd - SE1G metadata.
//
// Verified for the single corpus file: magic "SE1G0000" and u32@8 == 17,
// followed by 17 four-byte entries ending at 0x50. The G1EM precedent (ME1G,
// u32 count, count x 4-byte entries, payload from 0x50) strongly supports the
// same header family, but it is a Hypothesis for SE1G: entry meanings,
// including any key/value split, are not proven.
const SE1G_TABLE = 0x0c;
const MAX_SE1G_ENTRIES = 4096;

export function parseSE1G(input) {
  const v = viewOf(input);
  span(v, 0, SE1G_TABLE);
  if (tag(v, 0) !== "SE1G") throw new Error("Expected an SE1G container.");
  const version = tag(v, 4);
  const entryCount = limited(u32(v, 8), MAX_SE1G_ENTRIES, "SE1G entry count");
  const tableEnd = SE1G_TABLE + entryCount * 4;
  if (tableEnd > v.byteLength) throw new Error("SE1G entry table exceeds the file size.");
  const entries = [];
  for (let i = 0; i < entryCount; i++) {
    const word = u32(v, SE1G_TABLE + i * 4);
    entries.push({index: i, word, key: word & 0xffff, value: word >>> 16});
  }
  const stats = byteStats(v, tableEnd);
  return listing(v, "SE1G", {
    summary: "SE1G metadata container \u00b7 " + entryCount + " four-byte entries \u00b7 " +
      "G1EM-family header shape (" + HYPOTHESIS + ") \u00b7 semantics Unknown",
    fields: [
      field("Magic @0x00", 'SE1G + version "' + version + '"', VERIFIED),
      field("Entry count @0x08", String(entryCount), VERIFIED + " value"),
      field("Entry table", "0x000C-" + hexOffset(tableEnd) + " (" + entryCount + " x 4 bytes)", VERIFIED),
      field("Payload", hexOffset(tableEnd) + "-EOF (" + (v.byteLength - tableEnd) + " bytes)", VERIFIED),
      field("Header family", "Same shape as G1EM (magic, version, u32 count, count x 4-byte entries)" +
        (tableEnd === 0x50 ? "; the table ends at the G1EM payload offset 0x50" : ""), HYPOTHESIS),
      field("Entry key/value split", "Low u16 = key, high u16 = value, following the G1EM convention", HYPOTHESIS),
      field("Entry meanings", "Unknown", UNKNOWN),
      field("Payload structure", "Unknown", UNKNOWN),
      field("Payload zero bytes", stats.zeroBytes + " of " + stats.bytes + " (" + percent(stats.zeroFraction) + ")" +
        (stats.bytes < stats.totalBytes ? " (scanned prefix; " + stats.totalBytes + " total bytes)" : ""), VERIFIED)
    ],
    table: {
      caption: "Entry table (u32 words)", columns: ["#", "Word", "Key (low u16)", "Value (high u16)"],
      rows: entries.map(entry => [String(entry.index), hex32(entry.word), String(entry.key), String(entry.value)]),
      empty: "This entry table is empty."
    },
    unknown: ["Entry meanings", "Payload structure"]
  });
}

// .sclshape - count-led word table.
//
// Verified for both (byte-identical) corpus files: an 8-byte header {u32 4,
// u32 6}, then a sparse body whose non-zero words include float-shaped values
// and 0xFFFFFFFF sentinels, and trailing words 1, 2, 0, 2, 3. The survey also
// observed four 64-byte-spaced regions; this inspector does not assume that
// stride. Nothing about the meaning of any word is established.
export function parseSclShape(input) {
  const v = viewOf(input);
  span(v, 0, 8);
  const header = [u32(v, 0), u32(v, 4)];
  const warnings = [];
  if (v.byteLength % 4) warnings.push((v.byteLength % 4) + " trailing byte(s) after the last whole word.");
  const rows = [];
  let nonZeroWords = 0, sentinels = 0, floatShaped = 0, truncated = false;
  const scanEnd = Math.min(v.byteLength, 8 + MAX_SCAN_BYTES);
  for (let at = 8; at + 4 <= scanEnd; at += 4) {
    const raw = u32(v, at);
    if (!raw) continue;
    nonZeroWords++;
    if (raw === 0xffffffff) sentinels++;
    const f32 = v.getFloat32(at, true), finite = Number.isFinite(f32);
    if (finite) floatShaped++;
    if (rows.length < MAX_TABLE_ROWS) {
      rows.push([hexOffset(at), hex32(raw), floatText(f32),
        raw === 0xffffffff ? "0xFFFFFFFF \u00b7 meaning Unknown" :
        finite ? "float-shaped \u00b7 meaning Unknown" : "raw word \u00b7 meaning Unknown"]);
    } else truncated = true;
  }
  if (scanEnd < v.byteLength) warnings.push("Statistics cover only the first " + MAX_SCAN_BYTES + " body bytes.");
  if (truncated) warnings.push("The word table is limited to the first " + MAX_TABLE_ROWS + " non-zero words.");
  return listing(v, "SCLSHAPE", {
    summary: "sclshape word table \u00b7 " + nonZeroWords + " non-zero words" +
      (scanEnd < v.byteLength ? " in scanned prefix" : "") + " \u00b7 semantics Unknown",
    fields: [
      field("Header word @0x00", String(header[0]), VERIFIED_UNKNOWN),
      field("Header word @0x04", String(header[1]), VERIFIED_UNKNOWN),
      field("Non-zero words after 0x08", String(nonZeroWords) + (scanEnd < v.byteLength ? " (scanned prefix)" : ""), VERIFIED),
      field("0xFFFFFFFF words", String(sentinels), VERIFIED + " \u00b7 sentinel reading Unknown"),
      field("Float-shaped words", floatShaped + " of " + nonZeroWords, HYPOTHESIS + " \u00b7 meaning Unknown"),
      field("Word meanings", "Unknown", UNKNOWN)
    ],
    table: {
      caption: "Non-zero u32 words after the 8-byte header", columns: ["Offset", "Word", "f32", "Note"],
      rows, empty: "No non-zero words after the header."
    },
    unknown: ["Header word meanings", "Word meanings", "Record layout (the survey observed a 64-byte stride; it is not assumed here)"],
    warnings
  });
}

// .6dbd6ea6 - u16 pair table.
//
// Verified for the single corpus file: twenty u32 words of u16 pairs (1, k)
// for k = 1..20, with no text or delimiter features. Whether this is one
// record shape or a coincidence is not established; the meanings are Unknown.
export function parsePairWords(input) {
  const v = viewOf(input);
  if (!v.byteLength) throw new Error("Pair table is empty.");
  if (v.byteLength % 4) throw new Error("Pair table size must be a multiple of 4 bytes.");
  const wordCount = v.byteLength / 4;
  const rows = [];
  let ascendingPairs = true, truncated = false;
  const scannedWords = Math.min(wordCount, MAX_SCAN_BYTES / 4);
  for (let i = 0; i < scannedWords; i++) {
    const word = u32(v, i * 4), low = word & 0xffff, high = word >>> 16;
    if (low !== 1 || high !== i + 1) ascendingPairs = false;
    if (rows.length < MAX_TABLE_ROWS) rows.push([String(i), hex32(word), String(low), String(high)]);
    else truncated = true;
  }
  const warnings = truncated ? ["The pair table is limited to the first " + MAX_TABLE_ROWS + " words."] : [];
  if (scannedWords < wordCount) warnings.push("Pattern check covers only the first " + scannedWords + " words.");
  return listing(v, "U16 PAIRS", {
    summary: "u16 pair table \u00b7 " + wordCount + " words \u00b7 semantics Unknown",
    fields: [
      field("Words", String(wordCount), VERIFIED),
      field("Observed shape", ascendingPairs ? (scannedWords < wordCount ? "Scanned prefix is (1, k) ascending from 1" : "Every word is (1, k) with k ascending from 1") : "No uniform (1, k) pattern",
        VERIFIED + " for this file \u00b7 meaning Unknown"),
      field("Text or CSV reading", "Surveyed sample had no text or delimiter features", UNKNOWN),
      field("Word meanings", "Unknown", UNKNOWN)
    ],
    table: {
      caption: "u32 words as u16 pairs", columns: ["#", "Word", "Low u16", "High u16"],
      rows, empty: "This pair table is empty."
    },
    unknown: ["Word meanings", "Record shape beyond this sample"],
    warnings
  });
}

// A sliced view retains its entire backing buffer. Count that allocation once.
export function estimateOneoffBytes(data) {
  return (data.view?.buffer?.byteLength ?? 0) + 512 + (data.table?.rows?.length ?? 0) * 64;
}
