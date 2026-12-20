// SPDX-License-Identifier: GPL-3.0-only
// Bounded, read-only parser for SWG shader parameter tables.
//
// Verified layout (299 files; see verification/grp-swg-g1em-survey-2026-12-20.md):
//   char4  magic            "SWGQ"
//   u32    headerWord       20 or 12 in the corpus; not a file size (Unknown)
//   u16    recordCount      equals (size - 20) / 72 in every file
//   u16    zero
//   char8  nameField        "def013\0\0" in every file (kept as data)
//   recordCount x 72-byte records
// A record is 18 u32 words: packed (u16 id, u16 code), 15 f32 values and
// 8 trailing bytes. Record meanings are Unknown; the trailing bytes are
// byte-invariant across endianness, so they are kept verbatim as hex.
//
// Endianness detection: the whole file is either little- or big-endian
// (243 LE / 56 BE). The magic is the same byte string in both, so the u16
// recordCount at 0x08 is read in each order and the reading that equals
// (size - 20) / 72 selects the file's endianness. If both readings match
// (only possible for a palindromic count, e.g. zero records), the u32 at
// 0x04 decides: 12/20 is the surveyed range. If that is ambiguous too,
// little-endian is the documented default.

const MAGIC = "SWGQ";
const HEADER = 20;
const RECORD = 72;
const FLOATS = 15;
const TAIL = 8;
const MAX_SWG_RECORDS = 4096;
const KNOWN_HEADER_WORDS = new Set([12, 20]);

function viewOf(input) {
  if (input instanceof ArrayBuffer) return new DataView(input);
  if (ArrayBuffer.isView(input)) return new DataView(input.buffer, input.byteOffset, input.byteLength);
  throw new Error("Expected a binary buffer.");
}
function span(v, at, size, end = v.byteLength) {
  if (!Number.isSafeInteger(at) || !Number.isSafeInteger(size) || at < 0 ||
      size < 0 || at + size > end || end > v.byteLength) {
    throw new Error("Truncated or invalid SWG binary range.");
  }
}
function tag(v, at) {
  span(v, at, 4);
  return String.fromCharCode(...new Uint8Array(v.buffer, v.byteOffset + at, 4));
}
function limited(n, limit, label) {
  if (n > limit) throw new Error(label + " exceeds the viewer limit.");
  return n;
}
function hexBytes(v, at, length) {
  return Array.from(new Uint8Array(v.buffer, v.byteOffset + at, length),
    b => b.toString(16).padStart(2, "0")).join(" ");
}

// The 8-byte name field is NUL-padded printable ASCII. It is a data field of
// the header, not a label for the file's contents.
function readName(v) {
  let name = "";
  for (let i = 0; i < 8; i++) {
    const b = v.getUint8(12 + i);
    if (!b) {
      for (let j = i + 1; j < 8; j++)
        if (v.getUint8(12 + j)) throw new Error("Invalid SWG name field padding.");
      return name;
    }
    if (b < 0x20 || b > 0x7e) throw new Error("Invalid SWG name field.");
    name += String.fromCharCode(b);
  }
  return name;
}

function detectEndianness(v) {
  const expected = (v.byteLength - HEADER) / RECORD;
  const littleCount = v.getUint16(8, true), bigCount = v.getUint16(8, false);
  const littleMatch = littleCount === expected, bigMatch = bigCount === expected;
  if (littleMatch !== bigMatch) return littleMatch;
  if (!littleMatch) {
    throw new Error("SWG record count does not match the file size (little-endian " +
      littleCount + ", big-endian " + bigCount + ", expected " + expected + ").");
  }
  // A palindromic count fits both orders; the header word breaks the tie.
  const littleWord = v.getUint32(4, true), bigWord = v.getUint32(4, false);
  const littleKnown = KNOWN_HEADER_WORDS.has(littleWord), bigKnown = KNOWN_HEADER_WORDS.has(bigWord);
  if (littleKnown !== bigKnown) return littleKnown;
  return true;
}

// Parse an .swg payload. Every multi-byte field is read with the detected
// whole-file endianness; the trailing 8 bytes are always raw.
export function parseSWG(input) {
  const v = viewOf(input);
  span(v, 0, HEADER);
  if (tag(v, 0) !== MAGIC) throw new Error("Expected a SWG shader parameter table.");
  if ((v.byteLength - HEADER) % RECORD)
    throw new Error("SWG record section must be a multiple of 72 bytes.");
  const little = detectEndianness(v);
  const u16 = at => v.getUint16(at, little), u32 = at => v.getUint32(at, little);
  const expected = (v.byteLength - HEADER) / RECORD;
  const recordCount = limited(expected, MAX_SWG_RECORDS, "SWG record count");
  const headerWord = u32(4), zero = u16(10), name = readName(v);
  const warnings = [];
  if (zero !== 0) warnings.push("Header u16 at 0x0A is " + zero + ", not 0.");
  if (!KNOWN_HEADER_WORDS.has(headerWord))
    warnings.push("Header word " + headerWord + " is neither 12 nor 20.");
  const records = [];
  for (let i = 0; i < recordCount; i++) {
    const at = HEADER + i * RECORD;
    // The packed word is two u16 fields in file order: id first, code second.
    const id = u16(at), code = u16(at + 2), word = u32(at);
    const floats = Array.from({length: FLOATS}, (_, j) => v.getFloat32(at + 4 + j * 4, little));
    records.push({index: i, id, code, word,
      floats, trailing: hexBytes(v, at + 4 + FLOATS * 4, TAIL)});
  }
  return {kind: "shader-params", format: "SWG", magic: MAGIC,
    endianness: little ? "little" : "big", headerWord, name, recordCount, records,
    warnings, view: v};
}

// A view retains its entire backing buffer, even when it covers only a slice.
export function estimateSWGBytes(data) {
  return (data.view?.buffer.byteLength ?? 0) + 512 + (data.records?.length ?? 0) * (64 + FLOATS * 8 + 24);
}
