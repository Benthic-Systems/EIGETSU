// SPDX-License-Identifier: GPL-3.0-only
// Bounded, read-only parser for .grp group descriptor tables.
//
// Verified layout (5,940 files of the FateSR extraction; see
// verification/grp-swg-g1em-survey-2026-12-20.md): there is no header and no
// magic - the file is a bare array of 32-byte little-endian records, each
// eight u32 words {hash, p, n, q, 0, m, q2, 0}. The meanings of hash, p, n, q
// and m are Unknown. Two invariants were observed but are not guaranteed:
// q2 == q (13,679 of 13,681 records) and m <= n (all records). A violation is
// reported as a warning instead of a rejection so a corpus file still lists.
// Nothing in the record is derivable from the file size except its count.

const RECORD = 32;
const MAX_GRP_RECORDS = 65536;
// Keep warning text bounded; the counts below stay exact.
const MAX_WARNINGS = 16;

function viewOf(input) {
  if (input instanceof ArrayBuffer) return new DataView(input);
  if (ArrayBuffer.isView(input)) return new DataView(input.buffer, input.byteOffset, input.byteLength);
  throw new Error("Expected a binary buffer.");
}
function span(v, at, size, end = v.byteLength) {
  if (!Number.isSafeInteger(at) || !Number.isSafeInteger(size) || at < 0 ||
      size < 0 || at + size > end || end > v.byteLength) {
    throw new Error("Truncated or invalid GRP binary range.");
  }
}
function u32(v, at, end) { span(v, at, 4, end); return v.getUint32(at, true); }
function limited(n, limit, label) {
  if (n > limit) throw new Error(label + " exceeds the viewer limit.");
  return n;
}
const hex32 = n => "0x" + n.toString(16).padStart(8, "0");

// Parse a .grp payload. The record fields are exposed verbatim; the two
// reserved words are kept as data even though both are zero in the corpus.
export function parseGRP(input) {
  const v = viewOf(input);
  if (v.byteLength % RECORD) throw new Error("GRP size must be a multiple of 32 bytes.");
  if (!v.byteLength) throw new Error("GRP file is empty.");
  const recordCount = limited(v.byteLength / RECORD, MAX_GRP_RECORDS, "GRP record count");
  const records = [], warnings = [];
  let q2Mismatches = 0, mExceedsN = 0;
  for (let i = 0; i < recordCount; i++) {
    const at = i * RECORD;
    const hash = u32(v, at), p = u32(v, at + 4), n = u32(v, at + 8), q = u32(v, at + 12);
    const reserved1 = u32(v, at + 16), m = u32(v, at + 20), q2 = u32(v, at + 24);
    const reserved2 = u32(v, at + 28);
    if (q2 !== q) {
      q2Mismatches++;
      if (warnings.length < MAX_WARNINGS)
        warnings.push("Record " + i + ": q2 " + q2 + " does not equal q " + q + ".");
    }
    if (m > n) {
      mExceedsN++;
      if (warnings.length < MAX_WARNINGS)
        warnings.push("Record " + i + ": m " + m + " exceeds n " + n + ".");
    }
    records.push({index: i, hash, hashHex: hex32(hash), p, n, q, reserved1, m, q2, reserved2});
  }
  return {kind: "grp", format: "GRP", recordCount, records,
    warnings, warningCount: q2Mismatches + mExceedsN, q2Mismatches, mExceedsN, view: v};
}

// A sliced view retains its entire backing buffer. Count that allocation once.
export function estimateGRPBytes(data) {
  return (data.view?.buffer?.byteLength ?? 0) + 512 + (data.records?.length ?? 0) * 160;
}
