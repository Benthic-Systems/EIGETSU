// SPDX-License-Identifier: GPL-3.0-only
// Bounded, read-only parser for .133d2c3b shader bind tables (SID).
//
// Verified layout (12 of 12 corpus files; see the SID cross-reference notes
// from 2026-12-21): a 12-byte header {u32 0, u32 strideWords, u32 count}
// followed by count records of strideWords u32 words, little endian.
// strideWords is 2 or 4, and size == 12 + count * 4 * strideWords in every
// verified file. The first header word is zero in all of them.
//
// Column meanings (all Strongly supported unless marked Unknown):
//   col0  shader ID             every KTGLShaderIDHash value (94) appears here
//   col1  kidsobjdb object ID   99.84% of the values match kidsobjdb objects
//   col2  Unknown               present only when strideWords is 4
//   col3  Unknown               present only when strideWords is 4
//
// Cross-file resolution (SID -> kidsobjdb -> G1S) is out of scope: this
// module only lists the structure and labels each column with its evidence.

const HEADER_BYTES = 12;
// A cap keeps a hostile count from allocating an unbounded record list. The
// largest verified file holds 67,714 records.
export const MAX_SID_RECORDS = 131072;
export const SID_STRIDES = [2, 4];

// Column meanings with their evidence. Columns beyond the file's stride do
// not exist in that file and are not listed.
export const SID_COLUMNS = [
  {index: 0, key: "shader", label: "Shader ID", evidence: "Strongly supported",
    note: "All 94 KTGLShaderIDHash values appear in this column."},
  {index: 1, key: "object", label: "Object ID", evidence: "Strongly supported",
    note: "kidsobjdb object ID: 99.84% of the values match."},
  {index: 2, key: "word2", label: "Word 2", evidence: "Unknown",
    note: "No meaning established."},
  {index: 3, key: "word3", label: "Word 3", evidence: "Unknown",
    note: "No meaning established."}
];
export const SID_HEADER_EVIDENCE = "Verified";

function viewOf(input) {
  if (input instanceof ArrayBuffer) return new DataView(input);
  if (ArrayBuffer.isView(input)) return new DataView(input.buffer, input.byteOffset, input.byteLength);
  throw new Error("Expected a binary buffer.");
}
const hex32 = n => "0x" + n.toString(16).padStart(8, "0");

// Parse a .133d2c3b payload. Every record word is exposed verbatim; the
// header fields and the per-column evidence travel with the result.
export function parseSID(input) {
  const v = viewOf(input);
  if (v.byteLength < HEADER_BYTES) throw new Error("SID file is shorter than its 12-byte header.");
  const reserved = v.getUint32(0, true);
  const strideWords = v.getUint32(4, true);
  const count = v.getUint32(8, true);
  if (reserved !== 0) throw new Error("SID header word 0 must be zero (found " + hex32(reserved) + ").");
  if (!SID_STRIDES.includes(strideWords)) {
    throw new Error("Unsupported SID stride " + strideWords + " words; expected 2 or 4.");
  }
  // count <= 2^32-1 and strideWords <= 4, so the product is exact in a double.
  const expected = HEADER_BYTES + count * 4 * strideWords;
  if (v.byteLength !== expected) {
    throw new Error("SID size " + v.byteLength + " does not match 12 + count * 4 * strideWords = " + expected + ".");
  }
  if (count > MAX_SID_RECORDS) throw new Error("SID record count exceeds the viewer limit.");
  const recordBytes = strideWords * 4;
  const records = new Array(count);
  const seen = Array.from({length: strideWords}, () => new Set());
  for (let i = 0; i < count; i++) {
    const at = HEADER_BYTES + i * recordBytes;
    const words = new Array(strideWords);
    for (let w = 0; w < strideWords; w++) {
      const value = v.getUint32(at + w * 4, true);
      words[w] = value;
      seen[w].add(value);
    }
    records[i] = {index: i, words};
  }
  return {kind: "sid", format: "SID", strideWords, recordBytes, recordCount: count,
    records, columns: SID_COLUMNS.slice(0, strideWords),
    distinct: seen.map(set => set.size), view: v};
}

// One-line structural summary for the listing header.
export function sidSummary(data) {
  const names = ["shader IDs", "object IDs", "word 2 values", "word 3 values"];
  return data.recordCount + " record" + (data.recordCount === 1 ? "" : "s") +
    " \u00b7 " + data.strideWords + "-word stride (" + data.recordBytes + "-byte records) \u00b7 " +
    data.distinct.map((n, i) => n + " distinct " + (names[i] ?? "word " + i + " values")).join(" \u00b7 ");
}

// Evidence lines for the panel: the verified header shape first, then one
// line per column that exists in this file.
export function sidEvidenceLines(data) {
  return [
    "Header {u32 0, u32 strideWords, u32 count} - " + SID_HEADER_EVIDENCE +
      ". size == 12 + count * 4 * strideWords.",
    ...data.columns.map(column =>
      "col" + column.index + " " + column.label + " - " + column.evidence + ". " + column.note)
  ];
}

// The view retains its entire backing buffer, even for a sliced input.
// Count the decoded record object and its word array per record.
export function estimateSIDBytes(data) {
  return (data.view?.buffer?.byteLength ?? 0) + 512 +
    (data.records?.length ?? 0) * (96 + 8 * (data.strideWords ?? 0));
}
