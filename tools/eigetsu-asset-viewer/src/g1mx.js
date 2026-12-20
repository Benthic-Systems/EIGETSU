// SPDX-License-Identifier: GPL-3.0-only
// Bounded, read-only parser for .g1mx model packs.
//
// Verified layout (57 files; see verification/breakables-survey-2026-12-20.md):
//   char4  magic       "M1GK"
//   u32    version     0x03030303 in every file
//   u32    headerSize  16
//   u32    textLength
//   char[textLength]   original Gust editor path (NUL-terminated unless the
//                      length is already a multiple of 16)
//   padding to align16(16 + textLength), then:
//   "XM1G2000" + u32 blockSize (= file end - XM1G start) + u32 dataStart (0x10)
//   "FXMG1000" at +0x10: u32 0x18, u32 summed vertex bytes, u32 Unknown, u32 0
//   "MXMG0000" at FXMG + 0x18: u32 size to EOF, u32 modelCount,
//     u32[modelCount] model offsets relative to the MXMG tag
// The embedded models are complete G1M containers, back to back, with no
// file-size field of their own beyond the G1M end word: each model's extent is
// the next offset (or EOF). Nothing here is invented when the bytes are silent;
// the FXMG word at 0x10 stays Unknown and is only exposed as a number.

const MAGIC = "M1GK";
const VERSION = 0x03030303;
const HEADER = 16;
const XM1G_HEADER = 0x10;
const FXMG_HEADER = 0x18;
const MXMG_HEADER = 0x10;
const MAX_MODELS = 4096;

function viewOf(input) {
  if (input instanceof ArrayBuffer) return new DataView(input);
  if (ArrayBuffer.isView(input)) return new DataView(input.buffer, input.byteOffset, input.byteLength);
  throw new Error("Expected a binary buffer.");
}
function span(v, at, size, end = v.byteLength) {
  if (!Number.isSafeInteger(at) || !Number.isSafeInteger(size) || at < 0 ||
      size < 0 || at + size > end || end > v.byteLength) {
    throw new Error("Truncated or invalid G1MX binary range.");
  }
}
function tag(v, at, end) {
  span(v, at, 4, end);
  return String.fromCharCode(...new Uint8Array(v.buffer, v.byteOffset + at, 4));
}
function u32(v, at, end) { span(v, at, 4, end); return v.getUint32(at, true); }
function limited(n, limit, label) {
  if (n > limit) throw new Error(label + " exceeds the viewer limit.");
  return n;
}

// The outer GK1 header carries the original editor path. Its length field is
// a text length, not a type id, and the path may be right-truncated.
function readHeader(v) {
  span(v, 0, HEADER);
  if (tag(v, 0) !== MAGIC) throw new Error("Expected a G1MX model pack.");
  const version = u32(v, 4);
  if (version !== VERSION) throw new Error("Unsupported G1MX version 0x" + version.toString(16) + ".");
  const headerSize = u32(v, 8);
  if (headerSize !== HEADER) throw new Error("Unsupported G1MX header size " + headerSize + ".");
  const textLength = u32(v, 0x0c);
  span(v, HEADER, textLength);
  let path = "", terminated = false;
  for (let i = 0; i < textLength; i++) {
    const code = v.getUint8(HEADER + i);
    if (!code) { terminated = true; break; }
    if (code < 0x20 || code > 0x7e) throw new Error("Invalid G1MX editor path.");
    path += String.fromCharCode(code);
  }
  const dataOffset = (HEADER + textLength + 15) & ~15;
  // Checked before reading the padding byte: a file ending at the path has no
  // container data, and the read below must stay in bounds.
  if (dataOffset >= v.byteLength) throw new Error("G1MX editor path leaves no container data.");
  // The terminating NUL is written in the alignment padding, after the text
  // length; an already aligned path has no padding and no NUL.
  if (!terminated && dataOffset > HEADER + textLength) terminated = v.getUint8(HEADER + textLength) === 0;
  return {version, headerSize, path, terminated, dataOffset};
}

// Parse a .g1mx payload. The returned model views share the source buffer;
// each one can be handed to the existing G1M parser directly.
export function parseG1MX(input) {
  const v = viewOf(input);
  const head = readHeader(v);
  const xm = head.dataOffset;
  span(v, xm, XM1G_HEADER);
  if (tag(v, xm) !== "XM1G") throw new Error("Expected an XM1G model container.");
  if (tag(v, xm + 4) !== "2000") throw new Error("Unsupported XM1G version " + tag(v, xm + 4) + ".");
  const blockSize = u32(v, xm + 8);
  if (blockSize !== v.byteLength - xm) throw new Error("XM1G block size does not match the file length.");
  const dataStart = u32(v, xm + 0x0c);
  if (dataStart !== XM1G_HEADER) throw new Error("Unsupported XM1G data start " + dataStart + ".");

  const fx = xm + XM1G_HEADER;
  span(v, fx, FXMG_HEADER);
  if (tag(v, fx) !== "FXMG") throw new Error("Expected an FXMG section.");
  if (tag(v, fx + 4) !== "1000") throw new Error("Unsupported FXMG version " + tag(v, fx + 4) + ".");
  const fxmgSize = u32(v, fx + 8);
  if (fxmgSize !== FXMG_HEADER) throw new Error("Unsupported FXMG header size " + fxmgSize + ".");
  const vertexBytes = u32(v, fx + 0x0c);
  const unknown10 = u32(v, fx + 0x10);
  const reserved14 = u32(v, fx + 0x14);

  const mx = fx + FXMG_HEADER;
  span(v, mx, MXMG_HEADER);
  if (tag(v, mx) !== "MXMG") throw new Error("Expected an MXMG offset table.");
  if (tag(v, mx + 4) !== "0000") throw new Error("Unsupported MXMG version " + tag(v, mx + 4) + ".");
  const mxmgSize = u32(v, mx + 8);
  if (mxmgSize !== v.byteLength - mx) throw new Error("MXMG size does not match the file length.");
  const count = limited(u32(v, mx + 0x0c), MAX_MODELS, "G1MX model count");
  if (!count) throw new Error("G1MX contains no models.");
  const tableEnd = MXMG_HEADER + count * 4;
  if (tableEnd > mxmgSize) throw new Error("G1MX model offset table does not fit the MXMG section.");
  const offsets = [];
  for (let i = 0; i < count; i++) {
    const offset = u32(v, mx + MXMG_HEADER + i * 4);
    if (i === 0 && offset !== tableEnd) {
      throw new Error("G1MX first model offset " + offset + " does not follow the offset table (" + tableEnd + ").");
    }
    if (i && offset <= offsets[i - 1]) throw new Error("G1MX model offsets are not ascending.");
    if (offset >= mxmgSize) throw new Error("G1MX model offset " + offset + " is outside the MXMG section.");
    offsets.push(offset);
  }
  const models = [];
  for (let i = 0; i < count; i++) {
    const start = mx + offsets[i];
    const end = i + 1 < count ? mx + offsets[i + 1] : v.byteLength;
    const size = end - start;
    span(v, start, 12, end);
    if (tag(v, start, end) !== "_M1G") throw new Error("G1MX model " + i + " does not start with a G1M container.");
    const declared = u32(v, start + 8, end);
    if (declared !== size) {
      throw new Error("G1MX model " + i + " declares " + declared + " bytes but its offset span is " + size + ".");
    }
    models.push({index: i, offset: start, size, version: tag(v, start + 4, end),
      view: new DataView(v.buffer, v.byteOffset + start, size)});
  }
  const warnings = [];
  if (reserved14 !== 0) warnings.push("FXMG word at 0x14 is " + reserved14 + ", not 0.");
  return {kind: "model-pack", format: "G1MX", version: head.version, headerSize: head.headerSize,
    path: head.path, pathTerminated: head.terminated, dataOffset: head.dataOffset,
    modelCount: count, models, fxmg: {vertexBytes, unknown10, reserved14},
    warnings, view: v};
}

// The source buffer is retained by view and shared by the model views, so it
// is counted once; each model row adds fixed bookkeeping.
export function estimateG1MXBytes(data) {
  return (data.view?.byteLength ?? 0) + 512 + (data.models?.length ?? 0) * 96;
}
