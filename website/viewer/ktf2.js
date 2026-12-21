// SPDX-License-Identifier: GPL-3.0-only
// Bounded, read-only parser for .5b2970fc KTF2 containers.
//
// Verified layout (38 files; see verification/unviewed-families-survey-2026-12-21.md):
//   char8  magic       "2FTK0000" (the file bytes; "KTF2" reversed)
//   u32    version     10 in every surveyed file
//   u32    size        equals the file size (38/38)
//   u32    word16      Unknown; 0 in the sampled files
//   u32    word20      Unknown; 0 in the sampled files
//   u32    word24      Unknown; 0 in the sampled files
//   u32    blockOffset offset of the embedded _MHK0100 block; blockOffset +
//                      block size equals the file size (38/38)
// The block:
//   char8  tag         "_MHK0100"
//   u32    version     10 in every surveyed file
//   u32    size        bytes from the tag to EOF in every surveyed file
//   u16    pairA       data (16,16 in the 3,284 B template; 128/200 in others)
//   u16    pairB       data (equal to pairA in the sampled files)
//   f32    value       data (500.0 template, 250.0 large files)
//   ...    table       mostly zero words; the template has 33 words equal to 2
// The KTF2 identity is Strongly supported by the magic reverse-match; the
// meaning of the container and of the block is Unknown.

const MAGIC = "2FTK0000";
const HEADER = 32;
const BLOCK_TAG = "_MHK0100";
const BLOCK_HEAD = 24;
const VERSION = 10;

// Evidence labels for the inspector.
export const KTF2_EVIDENCE = {
  identity: "Strongly supported",
  container: "Verified",
  block: "Unknown",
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
    throw new Error("Truncated or invalid KTF2 binary range.");
  }
}
function tag(v, at, length) {
  span(v, at, length);
  return String.fromCharCode(...new Uint8Array(v.buffer, v.byteOffset + at, length));
}
function u32(v, at) { span(v, at, 4); return v.getUint32(at, true); }

// Parse a .5b2970fc payload into its 32-byte header and _MHK0100 summary. The
// two verified size rules are enforced; unknown header words and the block's
// table stay labelled data.
export function parseKTF2(input) {
  const v = viewOf(input);
  span(v, 0, HEADER);
  if (tag(v, 0, 8) !== MAGIC) throw new Error("Expected a KTF2 container (2FTK0000).");
  const version = u32(v, 8), declaredSize = u32(v, 12);
  if (declaredSize !== v.byteLength)
    throw new Error("KTF2 declares " + declaredSize + " bytes but the file has " + v.byteLength + ".");
  const words = [u32(v, 16), u32(v, 20), u32(v, 24)];
  const blockOffset = u32(v, 28);
  if (blockOffset < HEADER || blockOffset > v.byteLength - BLOCK_HEAD)
    throw new Error("KTF2 _MHK0100 block offset " + blockOffset + " is outside the file.");
  if (tag(v, blockOffset, 8) !== BLOCK_TAG)
    throw new Error("Expected a _MHK0100 block at offset " + blockOffset + ".");
  const blockVersion = u32(v, blockOffset + 8), blockSize = u32(v, blockOffset + 12);
  if (blockSize < BLOCK_HEAD)
    throw new Error("KTF2 _MHK0100 block is smaller than its " + BLOCK_HEAD + "-byte header.");
  if (blockOffset + blockSize > v.byteLength)
    throw new Error("KTF2 _MHK0100 block extends past the end of the file.");
  const trailingBytes = v.byteLength - blockOffset - blockSize;
  if (trailingBytes)
    throw new Error("KTF2 _MHK0100 block ends before the end of the file.");
  const pairA = v.getUint16(blockOffset + 16, true), pairB = v.getUint16(blockOffset + 18, true);
  const floatValue = v.getFloat32(blockOffset + 20, true);
  const warnings = [];
  if (version !== VERSION) warnings.push("Header version " + version + " is not the surveyed version " + VERSION + ".");
  if (blockVersion !== VERSION) warnings.push("Block version " + blockVersion + " is not the surveyed version " + VERSION + ".");
  if (blockOffset % 4) warnings.push("Block offset " + blockOffset + " is not 4-byte aligned.");
  const end = blockOffset + blockSize;
  let zeroWords = 0, twoWords = 0, nonZeroWords = 0;
  for (let at = blockOffset + BLOCK_HEAD; at + 4 <= end; at += 4) {
    const word = v.getUint32(at, true);
    if (!word) zeroWords++;
    else { nonZeroWords++; if (word === 2) twoWords++; }
  }
  const tableTail = (end - blockOffset - BLOCK_HEAD) % 4;
  let prefixSentinels = 0, prefixNonZero = 0;
  for (let at = 0; at + 4 <= blockOffset; at += 4) {
    const word = v.getUint32(at, true);
    if (word === 0xffffffff) prefixSentinels++;
    if (word) prefixNonZero++;
  }
  return {kind: "ktf2", format: "KTF2", magic: MAGIC, version, declaredSize,
    headerWords: {at16: words[0], at20: words[1], at24: words[2]},
    block: {offset: blockOffset, version: blockVersion, size: blockSize,
      pairA, pairB, value: floatValue,
      zeroWords, twoWords, nonZeroWords, tailBytes: tableTail},
    prefix: {sentinels: prefixSentinels, nonZeroWords: prefixNonZero},
    trailingBytes, warnings, evidence: KTF2_EVIDENCE, view: v};
}

// A sliced view retains its entire backing buffer. Count that allocation once.
export function estimateKTF2Bytes(data) {
  return (data.view?.buffer?.byteLength ?? 0) + 512;
}
