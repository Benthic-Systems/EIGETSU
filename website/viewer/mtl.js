// SPDX-License-Identifier: GPL-3.0-only
// Bounded, read-only parser for the little-endian PC .mtl material binding
// list. The format has no magic and no size field:
//   u32 A  material record count
//   u32 B  total stage index count
//   u32 C  first trailing pair count
//   u32 D  second trailing pair count
//   A x { u32 hash; u32 n; u32 stage_index[n]; }   with sum(n) == B
//   (C + D) x { u32 first; u32 second; }
// The file must end exactly after the declared records. Only the counts and
// the record grammar are verified; the meaning of the hash, the stage indices
// and the trailing pairs is not. The hash is a 32-bit tag, exposed as hex.
const MAX_MTL_MATERIALS = 65536;
const MAX_MTL_STAGES = 1_000_000;
const MAX_MTL_TRAILING = 65536;
// The viewer lists at most this many trailing pairs; the rest are counted.
export const MTL_TRAILING_LIST_LIMIT = 256;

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
function u32(v, p, end) { span(v, p, 4, end); return v.getUint32(p, true); }
function limited(n, limit, label) {
  if (n > limit) throw new Error(label + " exceeds the viewer limit.");
  return n;
}
const hex32 = n => "0x" + n.toString(16).padStart(8, "0");

export function parseMTL(input) {
  const v = viewOf(input);
  if (v.byteLength < 16) throw new Error("MTL file is shorter than its 16-byte header.");
  const materialCount = limited(u32(v, 0), MAX_MTL_MATERIALS, "MTL material count");
  const stageCount = limited(u32(v, 4), MAX_MTL_STAGES, "MTL stage count");
  const trailingFirstCount = limited(u32(v, 8), MAX_MTL_TRAILING, "MTL trailing pair count");
  const trailingSecondCount = limited(u32(v, 12), MAX_MTL_TRAILING, "MTL trailing pair count");
  const trailingCount = limited(trailingFirstCount + trailingSecondCount, MAX_MTL_TRAILING, "MTL trailing pair count");
  // The header determines the exact file size. Reject inconsistent sizes
  // before allocating material or stage arrays.
  const expectedSize = 16 + materialCount * 8 + stageCount * 4 + trailingCount * 8;
  if (v.byteLength < expectedSize) throw new Error("Truncated or invalid binary range.");
  if (v.byteLength > expectedSize) throw new Error("MTL file has " + (v.byteLength - expectedSize) + " undeclared trailing byte(s).");
  let at = 16, totalStages = 0;
  const materials = [];
  for (let i = 0; i < materialCount; i++) {
    span(v, at, 8);
    const hash = u32(v, at), count = u32(v, at + 4);
    at += 8;
    totalStages = limited(totalStages + count, MAX_MTL_STAGES, "MTL stage index count");
    if (totalStages > stageCount) throw new Error("MTL header declares " + stageCount + " stage indices but the material records hold at least " + totalStages + ".");
    span(v, at, count * 4);
    const stages = Array.from({ length: count }, (_, j) => u32(v, at + j * 4));
    at += count * 4;
    materials.push({ hash, hashHex: hex32(hash), stages });
  }
  if (totalStages !== stageCount) {
    throw new Error("MTL header declares " + stageCount + " stage indices but the material records hold " + totalStages + ".");
  }
  span(v, at, trailingCount * 8);
  const trailingOffset = at;
  const trailingPairs = [];
  for (let i = 0; i < trailingCount; i++, at += 8) {
    if (i < MTL_TRAILING_LIST_LIMIT) {
      trailingPairs.push({ group: i < trailingFirstCount ? "C" : "D", first: u32(v, at), second: u32(v, at + 4) });
    }
  }
  if (at !== v.byteLength) throw new Error("MTL file has " + (v.byteLength - at) + " undeclared trailing byte(s).");
  return { kind: "mtl", materialCount, stageCount, trailingFirstCount, trailingSecondCount,
    trailingCount, trailingOffset, materials, trailingPairs, trailingTruncated: trailingCount > trailingPairs.length, view: v };
}

// Read a single trailing pair on demand without allocating the entire table.
export function readMTLPair(data, index) {
  if (!Number.isSafeInteger(index) || index < 0 || index >= data.trailingCount) {
    throw new Error("MTL trailing pair index is out of range.");
  }
  const at = data.trailingOffset + index * 8;
  return { group: index < data.trailingFirstCount ? "C" : "D",
    first: u32(data.view, at), second: u32(data.view, at + 4) };
}

// The view retains its full backing buffer, including for sliced inputs.
export function estimateMTLBytes(data) {
  return (data.view?.buffer.byteLength ?? 0) + 1024 +
    (data.materials?.length ?? 0) * 384 + (data.stageCount ?? 0) * 16 +
    (data.trailingPairs?.length ?? 0) * 256;
}
