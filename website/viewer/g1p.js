// SPDX-License-Identifier: GPL-3.0-only
// Bounded, read-only parser for .g1p physics parameter files.
//
// Verified layout (57 files; see verification/breakables-survey-2026-12-20.md):
// the shared GK1 outer header ("P1GK", version 0x03030303, header size 16,
// editor path length + path), then a "_P1G0000" container at the aligned data
// offset: u32 blockSize (= file end - container start), u32 dataStart (0x20),
// then four sections in a fixed order, each char8 tag + u32 size + body,
// chained exactly to EOF:
//   SP1G2000  48 bytes: 12 global words (mixed f32/u32, shown both ways)
//   EP1G2000  u32 count, count x 200-byte per-part records
//   JP1G2000  u32 count, count x 40-byte records
//   GP1G0000  u32 count, count x 16-byte index records
// Record fields are mostly Unknown. Only fields with local evidence are
// decoded by name (EP position at +0x40 is Strongly supported, the +0x30 and
// +0xC0 indices are sequential, +0xAC correlates with the hull/primitive kind
// and +0xBC with "no G1M model"); everything else stays raw words. The
// gravity-like global value is reported as the float it is, not renamed.

const MAGIC = "P1GK";
const VERSION = 0x03030303;
const HEADER = 16;
const CONTAINER_HEADER = 0x20;
const SECTION_HEADER = 12;
const SP_WORDS = 12;
const SP_BYTES = SP_WORDS * 4;
const EP_RECORD = 200;
const JP_RECORD = 40;
const GP_RECORD = 16;
const MAX_RECORDS = 65536;

function viewOf(input) {
  if (input instanceof ArrayBuffer) return new DataView(input);
  if (ArrayBuffer.isView(input)) return new DataView(input.buffer, input.byteOffset, input.byteLength);
  throw new Error("Expected a binary buffer.");
}
function span(v, at, size, end = v.byteLength) {
  if (!Number.isSafeInteger(at) || !Number.isSafeInteger(size) || at < 0 ||
      size < 0 || at + size > end || end > v.byteLength) {
    throw new Error("Truncated or invalid G1P binary range.");
  }
}
function tag(v, at, length, end) {
  span(v, at, length, end);
  return String.fromCharCode(...new Uint8Array(v.buffer, v.byteOffset + at, length));
}
function u32(v, at, end) { span(v, at, 4, end); return v.getUint32(at, true); }
function f32(v, at, end) { span(v, at, 4, end); return v.getFloat32(at, true); }
function limited(n, limit, label) {
  if (n > limit) throw new Error(label + " exceeds the viewer limit.");
  return n;
}
const hex32 = n => "0x" + n.toString(16).padStart(8, "0");

function readHeader(v) {
  span(v, 0, HEADER);
  if (tag(v, 0, 4) !== MAGIC) throw new Error("Expected a G1P physics parameter file.");
  const version = u32(v, 4);
  if (version !== VERSION) throw new Error("Unsupported G1P version 0x" + version.toString(16) + ".");
  const headerSize = u32(v, 8);
  if (headerSize !== HEADER) throw new Error("Unsupported G1P header size " + headerSize + ".");
  const textLength = u32(v, 0x0c);
  span(v, HEADER, textLength);
  let path = "", terminated = false;
  for (let i = 0; i < textLength; i++) {
    const code = v.getUint8(HEADER + i);
    if (!code) { terminated = true; break; }
    if (code < 0x20 || code > 0x7e) throw new Error("Invalid G1P editor path.");
    path += String.fromCharCode(code);
  }
  const dataOffset = (HEADER + textLength + 15) & ~15;
  // Checked before reading the padding byte: a file ending at the path has no
  // container data, and the read below must stay in bounds.
  if (dataOffset >= v.byteLength) throw new Error("G1P editor path leaves no container data.");
  // The terminating NUL is written in the alignment padding, after the text
  // length; an already aligned path has no padding and no NUL.
  if (!terminated && dataOffset > HEADER + textLength) terminated = v.getUint8(HEADER + textLength) === 0;
  return {version, headerSize, path, terminated, dataOffset};
}

// Parse a .g1p payload into a listing. Records keep their raw u32 words
// alongside the few named fields; no field is named without local evidence.
export function parseG1P(input) {
  const v = viewOf(input);
  const head = readHeader(v);
  const at = head.dataOffset;
  span(v, at, CONTAINER_HEADER);
  if (tag(v, at, 4) !== "_P1G") throw new Error("Expected a _P1G physics container.");
  if (tag(v, at + 4, 4) !== "0000") throw new Error("Unsupported _P1G version " + tag(v, at + 4, 4) + ".");
  const blockSize = u32(v, at + 8);
  if (blockSize !== v.byteLength - at) throw new Error("_P1G block size does not match the file length.");
  const dataStart = u32(v, at + 12);
  if (dataStart !== CONTAINER_HEADER) throw new Error("Unsupported _P1G data start " + dataStart + ".");
  const warnings = [];
  let p = at + CONTAINER_HEADER;
  const section = expected => {
    span(v, p, SECTION_HEADER);
    const found = tag(v, p, 8);
    if (found !== expected) throw new Error("Expected " + expected + " section, found " + JSON.stringify(found) + ".");
    const size = u32(v, p + 8);
    if (size < SECTION_HEADER) throw new Error("Invalid " + expected.slice(0, 4) + " section size " + size + ".");
    span(v, p, size);
    const body = p + SECTION_HEADER;
    const bodySize = size - SECTION_HEADER;
    p += size;
    return {body, bodySize};
  };

  const sp = section("SP1G2000");
  if (sp.bodySize !== SP_BYTES) throw new Error("SP1G section is " + sp.bodySize + " bytes, not 48.");
  const spWords = Array.from({length: SP_WORDS}, (_, i) => {
    const raw = u32(v, sp.body + i * 4);
    return {index: i, hex: hex32(raw), f32: f32(v, sp.body + i * 4), u32: raw};
  });

  const ep = section("EP1G2000");
  const epCount = limited(u32(v, ep.body), MAX_RECORDS, "EP1G record count");
  if (ep.bodySize !== 4 + epCount * EP_RECORD) {
    throw new Error("EP1G size " + ep.bodySize + " does not match " + epCount + " records of 200 bytes.");
  }
  let badEpSize = 0;
  const epRecords = [];
  for (let i = 0; i < epCount; i++) {
    const r = ep.body + 4 + i * EP_RECORD;
    const words = new Uint32Array(EP_RECORD / 4);
    for (let k = 0; k < words.length; k++) words[k] = u32(v, r + k * 4);
    if (words[1] !== EP_RECORD) badEpSize++;
    epRecords.push({index: i, words,
      position: [f32(v, r + 0x40), f32(v, r + 0x44), f32(v, r + 0x48)],
      sourceIndex: words[0x30 / 4], kind: f32(v, r + 0xac),
      noModel: words[0xbc / 4], secondIndex: words[0xc0 / 4]});
  }
  if (badEpSize) warnings.push(badEpSize + " EP1G records do not carry the verified 200-byte stride word.");

  const jp = section("JP1G2000");
  const jpCount = limited(u32(v, jp.body), MAX_RECORDS, "JP1G record count");
  if (jp.bodySize !== 4 + jpCount * JP_RECORD) {
    throw new Error("JP1G size " + jp.bodySize + " does not match " + jpCount + " records of 40 bytes.");
  }
  let badJpSize = 0;
  const jpRecords = [];
  for (let i = 0; i < jpCount; i++) {
    const r = jp.body + 4 + i * JP_RECORD;
    const words = new Uint32Array(JP_RECORD / 4);
    for (let k = 0; k < words.length; k++) words[k] = u32(v, r + k * 4);
    if (words[1] !== JP_RECORD) badJpSize++;
    jpRecords.push({index: i, words, a: words[2], b: words[3],
      vector: [f32(v, r + 24), f32(v, r + 28), f32(v, r + 32)]});
  }
  if (badJpSize) warnings.push(badJpSize + " JP1G records do not carry the verified 40-byte stride word.");

  const gp = section("GP1G0000");
  const gpCount = limited(u32(v, gp.body), MAX_RECORDS, "GP1G record count");
  if (gp.bodySize !== 4 + gpCount * GP_RECORD) {
    throw new Error("GP1G size " + gp.bodySize + " does not match " + gpCount + " records of 16 bytes.");
  }
  let badGp = 0;
  const gpRecords = [];
  for (let i = 0; i < gpCount; i++) {
    const r = gp.body + 4 + i * GP_RECORD;
    const zero = u32(v, r), stride = u32(v, r + 4), value = u32(v, r + 8);
    if (zero !== 0 || stride !== GP_RECORD || value !== i) badGp++;
    gpRecords.push({index: i, value});
  }
  if (badGp) warnings.push(badGp + " GP1G records do not match the verified [0, 16, index, 0] shape.");
  if (epCount !== gpCount) warnings.push("EP1G count " + epCount + " does not equal GP1G count " + gpCount + ".");
  if (p !== v.byteLength) throw new Error("G1P sections leave " + (v.byteLength - p) + " trailing bytes.");

  return {kind: "physics", format: "G1P", version: head.version, headerSize: head.headerSize,
    path: head.path, pathTerminated: head.terminated, dataOffset: head.dataOffset,
    sp: {words: spWords}, ep: {count: epCount, records: epRecords},
    jp: {count: jpCount, records: jpRecords}, gp: {count: gpCount, records: gpRecords},
    counts: {ep: epCount, jp: jpCount, gp: gpCount}, warnings, view: v};
}

// The source buffer is retained by view; records keep fixed-size word arrays.
export function estimateG1PBytes(data) {
  return (data.view?.byteLength ?? 0) + 512 +
    (data.ep?.records.length ?? 0) * EP_RECORD +
    (data.jp?.records.length ?? 0) * JP_RECORD +
    (data.gp?.records.length ?? 0) * GP_RECORD;
}
