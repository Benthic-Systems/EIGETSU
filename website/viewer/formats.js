// SPDX-License-Identifier: GPL-3.0-only
// Bounded, read-only parsers for the little-endian PC G1 formats.
import {bindTransforms,computeWorlds} from "./skeleton.js";
import {parseG1MColl} from "./coll.js";
import {parseG1MNuno} from "./nuno.js";
const MAX_PIXELS = 16 * 1024 * 1024;
const MAX_VERTICES = 2_000_000;
const MAX_INDICES = 6_000_000;
const MAX_KTID_RECORDS = 65536;
const MAX_OID_ENTRIES = 65536;
const MAX_PARAM_GROUPS = 4096;
const MAX_PARAM_RECORDS = 4096;
const MAX_PARAM_RECORDS_TOTAL = 65536;
const MAX_PARAM_NAME = 256;
const MAX_PARAM_VALUE = 4096;
const MAX_MATERIAL_BINDINGS = 65536;
const MAX_MESH_GROUPS = 4096;
const MAX_MESH_GROUP_ENTRIES = 1_000_000;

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
function u32(v, p, end) { span(v, p, 4, end); return v.getUint32(p, true); }
function u16(v, p, end) { span(v, p, 2, end); return v.getUint16(p, true); }
function limited(n, limit, label) {
  if (n > limit) throw new Error(label + " exceeds the viewer limit.");
  return n;
}
const hex = n => "0x" + n.toString(16).padStart(2, "0");
const FORMATS = new Map([
  [0x00, ["RGBA8", 4]], [0x01, ["BGRA8", 4]], [0x02, ["R32F", 4]],
  [0x03, ["RGBA16F", 8]], [0x04, ["RGBA32F", 16]], [0x73, ["RG8", 2]],
  [0x06, ["BC1", 8]], [0x59, ["BC1", 8]],
  [0x07, ["BC2", 16]], [0x08, ["BC3", 16]], [0x5b, ["BC3", 16]],
  [0x5c, ["BC4", 8]], [0x5d, ["BC5", 16]], [0x5e, ["BC6H", 16]], [0x5f, ["BC7", 16]]
]);
// Uncompressed formats store one texel per entry; every other known format is
// a 4x4 block format whose block size is the second FORMATS field.
const TEXEL_BYTES = new Map([[0x00, 4], [0x01, 4], [0x02, 4], [0x03, 8], [0x04, 16], [0x73, 2]]);

export function parseG1T(input) {
  const v = viewOf(input);
  span(v, 0, 28);
  if (tag(v, 0) !== "GT1G") throw new Error("Expected a little-endian PC G1T file.");
  const version = tag(v, 4);
  // 0500 and 4600 were verified against the FSR extraction on 2026-12-20
  // (33 files: 31 x 0500, 2 x 4600). Every file has end == file size, table ==
  // 28 + count * 4, a 28-byte header with the same offset table and 8-byte entry
  // headers, and every entry with a known format stores exactly its w*h mip chain
  // (or whole non-planar slices). 4600 entries use the same optional extra header
  // as 0600 files (12 or 20 bytes, [size, 0, 0x01000000, width, height]); only the
  // version tag differs. Anything else is still rejected.
  if (!["0500", "0600", "1600", "2600", "4600"].includes(version)) throw new Error("Unsupported G1T version " + version + ".");
  const end = u32(v, 8), table = u32(v, 12), count = limited(u32(v, 16), 4096, "Texture count");
  const platform = u32(v, 20);
  if (end > v.byteLength || end < 28 || table < 28 + count * 4) throw new Error("Invalid G1T header.");
  span(v, table, count * 4, end);
  const starts = Array.from({length: count}, (_, i) => table + u32(v, table + i * 4, end));
  for (let i = 0; i < count; i++) {
    if (starts[i] < table + count * 4 || starts[i] >= end || (i && starts[i] <= starts[i-1])) {
      throw new Error("Invalid G1T texture offsets.");
    }
  }
  const textures = starts.map((start, i) => {
    const stop = starts[i+1] ?? end;
    span(v, start, 8, stop);
    const mipSystem = v.getUint8(start), format = v.getUint8(start+1), dimensions = v.getUint8(start+2);
    let width = 2 ** (dimensions & 15), height = 2 ** (dimensions >> 4), data = start + 8;
    if (v.getUint8(start+7)) {
      const extra = u32(v, data, stop);
      if (extra < 12 || extra > 64) throw new Error("Invalid G1T extra header.");
      span(v, data, extra, stop);
      if (extra >= 16) width = u32(v, data+12, stop);
      if (extra >= 20) height = u32(v, data+16, stop);
      data += extra;
    }
    if (!width || !height || width > 16384 || height > 16384 || width * height > MAX_PIXELS) {
      throw new Error("G1T dimensions exceed the viewer limit.");
    }
    const desc = FORMATS.get(format), system = mipSystem & 15, mips = mipSystem >> 4;
    // One stored level of one slice: texel formats scale with the area, block
    // formats with the 4x4 block grid (always at least one block).
    const levelBytes = level => {
      if (!desc) return 0;
      const w = Math.max(1, width >> level), h = Math.max(1, height >> level);
      const texel = TEXEL_BYTES.get(format);
      return texel ? w * h * texel : Math.ceil(w/4) * Math.ceil(h/4) * desc[1];
    };
    const length = levelBytes(0);
    let sliceBytes = 0;
    for (let level = 0; level < Math.max(1, mips); level++) sliceBytes += levelBytes(level);
    // Non-planar entries contain the same number of slices at each mip level.
    // The slice count is derived from the stored byte count, not the extra-header word:
    // that word is zero for the common 32x32 payloads that still hold 16 slices.
    const stored = stop - data;
    const wholeSlices = sliceBytes > 0 && stored >= sliceBytes && stored % sliceBytes === 0;
    const slices = system === 0 ? 1 : wholeSlices ? stored / sliceBytes : 0;
    const reason =
      !desc ? "Unsupported format " + hex(format) + "." :
      ![0, 1, 10, 16].includes(platform) ? "Unsupported platform " + platform + "." :
      system > 3 ? "Unsupported texture system " + system + "." :
      system !== 0 && stored < sliceBytes ? "Texture data is truncated." :
      system !== 0 && !wholeSlices ? "Non-planar texture data does not match whole slices." :
      data + length > stop ? "Texture data is truncated." : "";
    return {index:i, width, height, format, formatName:desc?.[0] ?? hex(format),
      mips, system, slices, data, length, sliceBytes, dataEnd:stop, supported:!reason, reason};
  });
  return {kind:"texture", version, platform, textures, view:v};
}

// Direct block writers. One palette per block is kept in scalars and every
// texel is written straight into the RGBA output, with no per-block or
// per-texel arrays. The arithmetic is exactly the former array decoders'.
const expand5 = x => (x << 3) | (x >> 2);
const expand6 = x => (x << 2) | (x >> 4);
// BC4/BC5-style 3-bit alpha palette; identical to the former alphaPalette.
function alphaValue(a, b, i) {
  if (i === 0) return a;
  if (i === 1) return b;
  return a > b ? Math.floor(((8 - i) * a + (i - 1) * b) / 7)
    : i <= 5 ? Math.floor(((6 - i) * a + (i - 1) * b) / 5) : i === 6 ? 0 : 255;
}
function writeColorBlock(v, at, rgba, w, h, x0, y0, forceFour) {
  const a = v.getUint16(at, true), b = v.getUint16(at + 2, true), bits = v.getUint32(at + 4, true);
  const r0 = expand5((a >> 11) & 31), g0 = expand6((a >> 5) & 63), b0 = expand5(a & 31);
  const r1 = expand5((b >> 11) & 31), g1 = expand6((b >> 5) & 63), b1 = expand5(b & 31);
  const four = a > b || forceFour;
  const r2 = four ? Math.floor((2 * r0 + r1) / 3) : Math.floor((r0 + r1) / 2);
  const g2 = four ? Math.floor((2 * g0 + g1) / 3) : Math.floor((g0 + g1) / 2);
  const b2 = four ? Math.floor((2 * b0 + b1) / 3) : Math.floor((b0 + b1) / 2);
  const r3 = four ? Math.floor((r0 + 2 * r1) / 3) : 0;
  const g3 = four ? Math.floor((g0 + 2 * g1) / 3) : 0;
  const b3 = four ? Math.floor((b0 + 2 * b1) / 3) : 0;
  const transparent = !forceFour && a <= b;
  for (let j = 0; j < 16; j++) {
    const px = x0 + (j & 3), py = y0 + (j >> 2);
    if (px >= w || py >= h) continue;
    const q = (py * w + px) * 4, i = (bits >>> (2 * j)) & 3;
    rgba[q] = i === 0 ? r0 : i === 1 ? r1 : i === 2 ? r2 : r3;
    rgba[q + 1] = i === 0 ? g0 : i === 1 ? g1 : i === 2 ? g2 : g3;
    rgba[q + 2] = i === 0 ? b0 : i === 1 ? b1 : i === 2 ? b2 : b3;
    rgba[q + 3] = transparent && i === 3 ? 0 : 255;
  }
}
// mode "alpha" writes only alpha (BC2/BC3), "red" replicates grey (BC4) and
// "rg" writes two channels with B=0 (BC5).
function writeAlphaBlock(v, at, rgba, w, h, x0, y0, mode) {
  const a = v.getUint8(at), b = v.getUint8(at + 1);
  const a2 = mode === "rg" ? v.getUint8(at + 8) : 0, b2 = mode === "rg" ? v.getUint8(at + 9) : 0;
  for (let k = 0; k < 16; k++) {
    const px = x0 + (k & 3), py = y0 + (k >> 2);
    if (px >= w || py >= h) continue;
    const bit = k * 3, pos = at + 2 + (bit >> 3), shift = bit & 7;
    const bits = v.getUint8(pos) | (pos + 1 < at + 8 ? v.getUint8(pos + 1) << 8 : 0);
    const q = (py * w + px) * 4, value = alphaValue(a, b, (bits >> shift) & 7);
    if (mode === "alpha") { rgba[q + 3] = value; continue; }
    rgba[q] = value;
    if (mode === "rg") {
      const bit2 = k * 3, pos2 = at + 10 + (bit2 >> 3), shift2 = bit2 & 7;
      const bits2 = v.getUint8(pos2) | (pos2 + 1 < at + 16 ? v.getUint8(pos2 + 1) << 8 : 0);
      rgba[q + 1] = alphaValue(a2, b2, (bits2 >> shift2) & 7);
      rgba[q + 2] = 0;
    } else rgba[q + 1] = rgba[q + 2] = value;
    rgba[q + 3] = 255;
  }
}
function writeBinaryAlpha(v, at, rgba, w, h, x0, y0) {
  for (let k = 0; k < 16; k++) {
    const px = x0 + (k & 3), py = y0 + (k >> 2);
    if (px >= w || py >= h) continue;
    rgba[(py * w + px) * 4 + 3] = ((v.getUint8(at + (k >> 1)) >> ((k & 1) * 4)) & 15) * 17;
  }
}

// BC6H is the HDR half-float block format (16 B per 4x4 block, 14 modes).
// The mode layouts and tables are ported from bcdec v0.985 (iOrange, MIT
// license; see third-party-notices.txt). Only the unsigned variant is
// decoded: the sRGB-style record flag is set on 26 of the 31 corpus entries
// and does not reliably identify signed data, so the raw values are kept and
// clamped to [0,1] for the 8-bit preview like RGBA16F.
const BC6H_BITS = [
  [10, 7, 11, 11, 11, 9, 8, 8, 8, 6, 10, 11, 12, 16], // endpoint width
  [5, 6, 5, 4, 4, 5, 6, 5, 5, 6, 10, 9, 8, 4],        // delta R
  [5, 6, 4, 5, 4, 5, 5, 6, 5, 6, 10, 9, 8, 4],        // delta G
  [5, 6, 4, 4, 5, 5, 5, 5, 6, 6, 10, 9, 8, 4]         // delta B
];
// Two-region partition shapes; 128 marks the fix-up texel of each region.
const BC6H_PARTITION = [
  [ [128, 0,   1, 1], [0, 0, 1, 1], [  0, 0, 1, 1], [0, 0, 1, 129] ],   /*  0 */
  [ [128, 0,   0, 1], [0, 0, 0, 1], [  0, 0, 0, 1], [0, 0, 0, 129] ],   /*  1 */
  [ [128, 1,   1, 1], [0, 1, 1, 1], [  0, 1, 1, 1], [0, 1, 1, 129] ],   /*  2 */
  [ [128, 0,   0, 1], [0, 0, 1, 1], [  0, 0, 1, 1], [0, 1, 1, 129] ],   /*  3 */
  [ [128, 0,   0, 0], [0, 0, 0, 1], [  0, 0, 0, 1], [0, 0, 1, 129] ],   /*  4 */
  [ [128, 0,   1, 1], [0, 1, 1, 1], [  0, 1, 1, 1], [1, 1, 1, 129] ],   /*  5 */
  [ [128, 0,   0, 1], [0, 0, 1, 1], [  0, 1, 1, 1], [1, 1, 1, 129] ],   /*  6 */
  [ [128, 0,   0, 0], [0, 0, 0, 1], [  0, 0, 1, 1], [0, 1, 1, 129] ],   /*  7 */
  [ [128, 0,   0, 0], [0, 0, 0, 0], [  0, 0, 0, 1], [0, 0, 1, 129] ],   /*  8 */
  [ [128, 0,   1, 1], [0, 1, 1, 1], [  1, 1, 1, 1], [1, 1, 1, 129] ],   /*  9 */
  [ [128, 0,   0, 0], [0, 0, 0, 1], [  0, 1, 1, 1], [1, 1, 1, 129] ],   /* 10 */
  [ [128, 0,   0, 0], [0, 0, 0, 0], [  0, 0, 0, 1], [0, 1, 1, 129] ],   /* 11 */
  [ [128, 0,   0, 1], [0, 1, 1, 1], [  1, 1, 1, 1], [1, 1, 1, 129] ],   /* 12 */
  [ [128, 0,   0, 0], [0, 0, 0, 0], [  1, 1, 1, 1], [1, 1, 1, 129] ],   /* 13 */
  [ [128, 0,   0, 0], [1, 1, 1, 1], [  1, 1, 1, 1], [1, 1, 1, 129] ],   /* 14 */
  [ [128, 0,   0, 0], [0, 0, 0, 0], [  0, 0, 0, 0], [1, 1, 1, 129] ],   /* 15 */
  [ [128, 0,   0, 0], [1, 0, 0, 0], [  1, 1, 1, 0], [1, 1, 1, 129] ],   /* 16 */
  [ [128, 1, 129, 1], [0, 0, 0, 1], [  0, 0, 0, 0], [0, 0, 0,   0] ],   /* 17 */
  [ [128, 0,   0, 0], [0, 0, 0, 0], [129, 0, 0, 0], [1, 1, 1,   0] ],   /* 18 */
  [ [128, 1, 129, 1], [0, 0, 1, 1], [  0, 0, 0, 1], [0, 0, 0,   0] ],   /* 19 */
  [ [128, 0, 129, 1], [0, 0, 0, 1], [  0, 0, 0, 0], [0, 0, 0,   0] ],   /* 20 */
  [ [128, 0,   0, 0], [1, 0, 0, 0], [129, 1, 0, 0], [1, 1, 1,   0] ],   /* 21 */
  [ [128, 0,   0, 0], [0, 0, 0, 0], [129, 0, 0, 0], [1, 1, 0,   0] ],   /* 22 */
  [ [128, 1,   1, 1], [0, 0, 1, 1], [  0, 0, 1, 1], [0, 0, 0, 129] ],   /* 23 */
  [ [128, 0, 129, 1], [0, 0, 0, 1], [  0, 0, 0, 1], [0, 0, 0,   0] ],   /* 24 */
  [ [128, 0,   0, 0], [1, 0, 0, 0], [129, 0, 0, 0], [1, 1, 0,   0] ],   /* 25 */
  [ [128, 1, 129, 0], [0, 1, 1, 0], [  0, 1, 1, 0], [0, 1, 1,   0] ],   /* 26 */
  [ [128, 0, 129, 1], [0, 1, 1, 0], [  0, 1, 1, 0], [1, 1, 0,   0] ],   /* 27 */
  [ [128, 0,   0, 1], [0, 1, 1, 1], [129, 1, 1, 0], [1, 0, 0,   0] ],   /* 28 */
  [ [128, 0,   0, 0], [1, 1, 1, 1], [129, 1, 1, 1], [0, 0, 0,   0] ],   /* 29 */
  [ [128, 1, 129, 1], [0, 0, 0, 1], [  1, 0, 0, 0], [1, 1, 1,   0] ],   /* 30 */
  [ [128, 0, 129, 1], [1, 0, 0, 1], [  1, 0, 0, 1], [1, 1, 0,   0] ]    /* 31 */
];
const BC6H_WEIGHT3 = [0, 9, 18, 27, 37, 46, 55, 64];
const BC6H_WEIGHT4 = [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64];
function bc6hUnquantize(value, bits) {
  if (bits >= 15 || !value) return value;
  if (value === (1 << bits) - 1) return 0xffff;
  return ((value << 16) + 0x8000) >> bits;
}
const bc6hFinish = value => (value * 31) >> 6;
const bc6hInterpolate = (a, b, weights, index) => (a * (64 - weights[index]) + b * weights[index] + 32) >> 6;
// Decodes one 128-bit block into 16 half-float RGB triples (row major), or
// null for the reserved mode prefixes, which hardware decodes as black.
function bc6hBlock(v, at) {
  const words = [v.getUint32(at, true), v.getUint32(at + 4, true), v.getUint32(at + 8, true), v.getUint32(at + 12, true)];
  let bitPos = 0;
  const rb = n => {
    const word = bitPos >> 5, shift = bitPos & 31;
    const value = ((words[word] >>> shift) | (shift && word < 3 ? words[word + 1] << (32 - shift) : 0)) & ((1 << n) - 1);
    bitPos += n;
    return value;
  };
  const rbr = n => { let x = rb(n), y = 0; for (let i = 0; i < n; i++) { y = (y << 1) | (x & 1); x >>= 1; } return y; };
  let mode = rb(2);
  if (mode > 1) mode |= rb(3) << 2;
  let partition = 0;
  const r = [0, 0, 0, 0], g = [0, 0, 0, 0], b = [0, 0, 0, 0];
  switch (mode) {
          /* mode 1 */
          case 0b00: {
              /* Partitition indices: 46 bits
                 Partition: 5 bits
                 Color Endpoints: 75 bits (10.555, 10.555, 10.555) */
              g[2] |= rb(1) << 4;       /* gy[4]   */
              b[2] |= rb(1) << 4;       /* by[4]   */
              b[3] |= rb(1) << 4;       /* bz[4]   */
              r[0] |= rb(10);       /* rw[9:0] */
              g[0] |= rb(10);       /* gw[9:0] */
              b[0] |= rb(10);       /* bw[9:0] */
              r[1] |= rb(5);        /* rx[4:0] */
              g[3] |= rb(1) << 4;       /* gz[4]   */
              g[2] |= rb(4);        /* gy[3:0] */
              g[1] |= rb(5);        /* gx[4:0] */
              b[3] |= rb(1);            /* bz[0]   */
              g[3] |= rb(4);        /* gz[3:0] */
              b[1] |= rb(5);        /* bx[4:0] */
              b[3] |= rb(1) << 1;       /* bz[1]   */
              b[2] |= rb(4);        /* by[3:0] */
              r[2] |= rb(5);        /* ry[4:0] */
              b[3] |= rb(1) << 2;       /* bz[2]   */
              r[3] |= rb(5);        /* rz[4:0] */
              b[3] |= rb(1) << 3;       /* bz[3]   */
              partition = rb(5);    /* d[4:0]  */
              mode = 0;
          } break;

          /* mode 2 */
          case 0b01: {
              /* Partitition indices: 46 bits
                 Partition: 5 bits
                 Color Endpoints: 75 bits (7666, 7666, 7666) */
              g[2] |= rb(1) << 5;       /* gy[5]   */
              g[3] |= rb(1) << 4;       /* gz[4]   */
              g[3] |= rb(1) << 5;       /* gz[5]   */
              r[0] |= rb(7);        /* rw[6:0] */
              b[3] |= rb(1);            /* bz[0]   */
              b[3] |= rb(1) << 1;       /* bz[1]   */
              b[2] |= rb(1) << 4;       /* by[4]   */
              g[0] |= rb(7);        /* gw[6:0] */
              b[2] |= rb(1) << 5;       /* by[5]   */
              b[3] |= rb(1) << 2;       /* bz[2]   */
              g[2] |= rb(1) << 4;       /* gy[4]   */
              b[0] |= rb(7);        /* bw[6:0] */
              b[3] |= rb(1) << 3;       /* bz[3]   */
              b[3] |= rb(1) << 5;       /* bz[5]   */
              b[3] |= rb(1) << 4;       /* bz[4]   */
              r[1] |= rb(6);        /* rx[5:0] */
              g[2] |= rb(4);        /* gy[3:0] */
              g[1] |= rb(6);        /* gx[5:0] */
              g[3] |= rb(4);        /* gz[3:0] */
              b[1] |= rb(6);        /* bx[5:0] */
              b[2] |= rb(4);        /* by[3:0] */
              r[2] |= rb(6);        /* ry[5:0] */
              r[3] |= rb(6);        /* rz[5:0] */
              partition = rb(5);    /* d[4:0]  */
              mode = 1;
          } break;

          /* mode 3 */
          case 0b00010: {
              /* Partitition indices: 46 bits
                 Partition: 5 bits
                 Color Endpoints: 72 bits (11.555, 11.444, 11.444) */
              r[0] |= rb(10);       /* rw[9:0] */
              g[0] |= rb(10);       /* gw[9:0] */
              b[0] |= rb(10);       /* bw[9:0] */
              r[1] |= rb(5);        /* rx[4:0] */
              r[0] |= rb(1) << 10;      /* rw[10]  */
              g[2] |= rb(4);        /* gy[3:0] */
              g[1] |= rb(4);        /* gx[3:0] */
              g[0] |= rb(1) << 10;      /* gw[10]  */
              b[3] |= rb(1);            /* bz[0]   */
              g[3] |= rb(4);        /* gz[3:0] */
              b[1] |= rb(4);        /* bx[3:0] */
              b[0] |= rb(1) << 10;      /* bw[10]  */
              b[3] |= rb(1) << 1;       /* bz[1]   */
              b[2] |= rb(4);        /* by[3:0] */
              r[2] |= rb(5);        /* ry[4:0] */
              b[3] |= rb(1) << 2;       /* bz[2]   */
              r[3] |= rb(5);        /* rz[4:0] */
              b[3] |= rb(1) << 3;       /* bz[3]   */
              partition = rb(5);    /* d[4:0]  */
              mode = 2;
          } break;

          /* mode 4 */
          case 0b00110: {
              /* Partitition indices: 46 bits
                 Partition: 5 bits
                 Color Endpoints: 72 bits (11.444, 11.555, 11.444) */
              r[0] |= rb(10);       /* rw[9:0] */
              g[0] |= rb(10);       /* gw[9:0] */
              b[0] |= rb(10);       /* bw[9:0] */
              r[1] |= rb(4);        /* rx[3:0] */
              r[0] |= rb(1) << 10;      /* rw[10]  */
              g[3] |= rb(1) << 4;       /* gz[4]   */
              g[2] |= rb(4);        /* gy[3:0] */
              g[1] |= rb(5);        /* gx[4:0] */
              g[0] |= rb(1) << 10;      /* gw[10]  */
              g[3] |= rb(4);        /* gz[3:0] */
              b[1] |= rb(4);        /* bx[3:0] */
              b[0] |= rb(1) << 10;      /* bw[10]  */
              b[3] |= rb(1) << 1;       /* bz[1]   */
              b[2] |= rb(4);        /* by[3:0] */
              r[2] |= rb(4);        /* ry[3:0] */
              b[3] |= rb(1);            /* bz[0]   */
              b[3] |= rb(1) << 2;       /* bz[2]   */
              r[3] |= rb(4);        /* rz[3:0] */
              g[2] |= rb(1) << 4;       /* gy[4]   */
              b[3] |= rb(1) << 3;       /* bz[3]   */
              partition = rb(5);    /* d[4:0]  */
              mode = 3;
          } break;

          /* mode 5 */
          case 0b01010: {
              /* Partitition indices: 46 bits
                 Partition: 5 bits
                 Color Endpoints: 72 bits (11.444, 11.444, 11.555) */
              r[0] |= rb(10);       /* rw[9:0] */
              g[0] |= rb(10);       /* gw[9:0] */
              b[0] |= rb(10);       /* bw[9:0] */
              r[1] |= rb(4);        /* rx[3:0] */
              r[0] |= rb(1) << 10;      /* rw[10]  */
              b[2] |= rb(1) << 4;       /* by[4]   */
              g[2] |= rb(4);        /* gy[3:0] */
              g[1] |= rb(4);        /* gx[3:0] */
              g[0] |= rb(1) << 10;      /* gw[10]  */
              b[3] |= rb(1);            /* bz[0]   */
              g[3] |= rb(4);        /* gz[3:0] */
              b[1] |= rb(5);        /* bx[4:0] */
              b[0] |= rb(1) << 10;      /* bw[10]  */
              b[2] |= rb(4);        /* by[3:0] */
              r[2] |= rb(4);        /* ry[3:0] */
              b[3] |= rb(1) << 1;       /* bz[1]   */
              b[3] |= rb(1) << 2;       /* bz[2]   */
              r[3] |= rb(4);        /* rz[3:0] */
              b[3] |= rb(1) << 4;       /* bz[4]   */ 
              b[3] |= rb(1) << 3;       /* bz[3]   */
              partition = rb(5);    /* d[4:0]  */
              mode = 4;
          } break;

          /* mode 6 */
          case 0b01110: {
              /* Partitition indices: 46 bits
                 Partition: 5 bits
                 Color Endpoints: 72 bits (9555, 9555, 9555) */
              r[0] |= rb(9);        /* rw[8:0] */
              b[2] |= rb(1) << 4;       /* by[4]   */
              g[0] |= rb(9);        /* gw[8:0] */
              g[2] |= rb(1) << 4;       /* gy[4]   */
              b[0] |= rb(9);        /* bw[8:0] */
              b[3] |= rb(1) << 4;       /* bz[4]   */
              r[1] |= rb(5);        /* rx[4:0] */
              g[3] |= rb(1) << 4;       /* gz[4]   */
              g[2] |= rb(4);        /* gy[3:0] */
              g[1] |= rb(5);        /* gx[4:0] */
              b[3] |= rb(1);            /* bz[0]   */
              g[3] |= rb(4);        /* gx[3:0] */
              b[1] |= rb(5);        /* bx[4:0] */
              b[3] |= rb(1) << 1;       /* bz[1]   */
              b[2] |= rb(4);        /* by[3:0] */
              r[2] |= rb(5);        /* ry[4:0] */
              b[3] |= rb(1) << 2;       /* bz[2]   */
              r[3] |= rb(5);        /* rz[4:0] */
              b[3] |= rb(1) << 3;       /* bz[3]   */
              partition = rb(5);    /* d[4:0]  */
              mode = 5;
          } break;

          /* mode 7 */
          case 0b10010: {
              /* Partitition indices: 46 bits
                 Partition: 5 bits
                 Color Endpoints: 72 bits (8666, 8555, 8555) */
              r[0] |= rb(8);        /* rw[7:0] */
              g[3] |= rb(1) << 4;       /* gz[4]   */
              b[2] |= rb(1) << 4;       /* by[4]   */
              g[0] |= rb(8);        /* gw[7:0] */
              b[3] |= rb(1) << 2;       /* bz[2]   */
              g[2] |= rb(1) << 4;       /* gy[4]   */
              b[0] |= rb(8);        /* bw[7:0] */
              b[3] |= rb(1) << 3;       /* bz[3]   */
              b[3] |= rb(1) << 4;       /* bz[4]   */
              r[1] |= rb(6);        /* rx[5:0] */
              g[2] |= rb(4);        /* gy[3:0] */
              g[1] |= rb(5);        /* gx[4:0] */
              b[3] |= rb(1);            /* bz[0]   */
              g[3] |= rb(4);        /* gz[3:0] */
              b[1] |= rb(5);        /* bx[4:0] */
              b[3] |= rb(1) << 1;       /* bz[1]   */
              b[2] |= rb(4);        /* by[3:0] */
              r[2] |= rb(6);        /* ry[5:0] */
              r[3] |= rb(6);        /* rz[5:0] */
              partition = rb(5);    /* d[4:0]  */
              mode = 6;
          } break;

          /* mode 8 */
          case 0b10110: {
              /* Partitition indices: 46 bits
                 Partition: 5 bits
                 Color Endpoints: 72 bits (8555, 8666, 8555) */
              r[0] |= rb(8);        /* rw[7:0] */
              b[3] |= rb(1);            /* bz[0]   */
              b[2] |= rb(1) << 4;       /* by[4]   */
              g[0] |= rb(8);        /* gw[7:0] */
              g[2] |= rb(1) << 5;       /* gy[5]   */
              g[2] |= rb(1) << 4;       /* gy[4]   */
              b[0] |= rb(8);        /* bw[7:0] */
              g[3] |= rb(1) << 5;       /* gz[5]   */
              b[3] |= rb(1) << 4;       /* bz[4]   */
              r[1] |= rb(5);        /* rx[4:0] */
              g[3] |= rb(1) << 4;       /* gz[4]   */
              g[2] |= rb(4);        /* gy[3:0] */
              g[1] |= rb(6);        /* gx[5:0] */
              g[3] |= rb(4);        /* zx[3:0] */
              b[1] |= rb(5);        /* bx[4:0] */
              b[3] |= rb(1) << 1;       /* bz[1]   */
              b[2] |= rb(4);        /* by[3:0] */
              r[2] |= rb(5);        /* ry[4:0] */
              b[3] |= rb(1) << 2;       /* bz[2]   */
              r[3] |= rb(5);        /* rz[4:0] */
              b[3] |= rb(1) << 3;       /* bz[3]   */
              partition = rb(5);    /* d[4:0]  */
              mode = 7;
          } break;

          /* mode 9 */
          case 0b11010: {
              /* Partitition indices: 46 bits
                 Partition: 5 bits
                 Color Endpoints: 72 bits (8555, 8555, 8666) */
              r[0] |= rb(8);        /* rw[7:0] */
              b[3] |= rb(1) << 1;       /* bz[1]   */
              b[2] |= rb(1) << 4;       /* by[4]   */
              g[0] |= rb(8);        /* gw[7:0] */
              b[2] |= rb(1) << 5;       /* by[5]   */
              g[2] |= rb(1) << 4;       /* gy[4]   */
              b[0] |= rb(8);        /* bw[7:0] */
              b[3] |= rb(1) << 5;       /* bz[5]   */
              b[3] |= rb(1) << 4;       /* bz[4]   */
              r[1] |= rb(5);        /* bw[4:0] */
              g[3] |= rb(1) << 4;       /* gz[4]   */
              g[2] |= rb(4);        /* gy[3:0] */
              g[1] |= rb(5);        /* gx[4:0] */
              b[3] |= rb(1);            /* bz[0]   */
              g[3] |= rb(4);        /* gz[3:0] */
              b[1] |= rb(6);        /* bx[5:0] */
              b[2] |= rb(4);        /* by[3:0] */
              r[2] |= rb(5);        /* ry[4:0] */
              b[3] |= rb(1) << 2;       /* bz[2]   */
              r[3] |= rb(5);        /* rz[4:0] */
              b[3] |= rb(1) << 3;       /* bz[3]   */
              partition = rb(5);    /* d[4:0]  */
              mode = 8;
          } break;

          /* mode 10 */
          case 0b11110: {
              /* Partitition indices: 46 bits
                 Partition: 5 bits
                 Color Endpoints: 72 bits (6666, 6666, 6666) */
              r[0] |= rb(6);        /* rw[5:0] */
              g[3] |= rb(1) << 4;       /* gz[4]   */
              b[3] |= rb(1);            /* bz[0]   */
              b[3] |= rb(1) << 1;       /* bz[1]   */
              b[2] |= rb(1) << 4;       /* by[4]   */
              g[0] |= rb(6);        /* gw[5:0] */
              g[2] |= rb(1) << 5;       /* gy[5]   */
              b[2] |= rb(1) << 5;       /* by[5]   */
              b[3] |= rb(1) << 2;       /* bz[2]   */
              g[2] |= rb(1) << 4;       /* gy[4]   */
              b[0] |= rb(6);        /* bw[5:0] */
              g[3] |= rb(1) << 5;       /* gz[5]   */
              b[3] |= rb(1) << 3;       /* bz[3]   */
              b[3] |= rb(1) << 5;       /* bz[5]   */
              b[3] |= rb(1) << 4;       /* bz[4]   */
              r[1] |= rb(6);        /* rx[5:0] */
              g[2] |= rb(4);        /* gy[3:0] */
              g[1] |= rb(6);        /* gx[5:0] */
              g[3] |= rb(4);        /* gz[3:0] */
              b[1] |= rb(6);        /* bx[5:0] */
              b[2] |= rb(4);        /* by[3:0] */
              r[2] |= rb(6);        /* ry[5:0] */
              r[3] |= rb(6);        /* rz[5:0] */
              partition = rb(5);    /* d[4:0]  */
              mode = 9;
          } break;

          /* mode 11 */
          case 0b00011: {
              /* Partitition indices: 63 bits
                 Partition: 0 bits
                 Color Endpoints: 60 bits (10.10, 10.10, 10.10) */
              r[0] |= rb(10);       /* rw[9:0] */
              g[0] |= rb(10);       /* gw[9:0] */
              b[0] |= rb(10);       /* bw[9:0] */
              r[1] |= rb(10);       /* rx[9:0] */
              g[1] |= rb(10);       /* gx[9:0] */
              b[1] |= rb(10);       /* bx[9:0] */
              mode = 10;
          } break;

          /* mode 12 */
          case 0b00111: {
              /* Partitition indices: 63 bits
                 Partition: 0 bits
                 Color Endpoints: 60 bits (11.9, 11.9, 11.9) */
              r[0] |= rb(10);       /* rw[9:0] */
              g[0] |= rb(10);       /* gw[9:0] */
              b[0] |= rb(10);       /* bw[9:0] */
              r[1] |= rb(9);        /* rx[8:0] */
              r[0] |= rb(1) << 10;      /* rw[10]  */
              g[1] |= rb(9);        /* gx[8:0] */
              g[0] |= rb(1) << 10;      /* gw[10]  */
              b[1] |= rb(9);        /* bx[8:0] */
              b[0] |= rb(1) << 10;      /* bw[10]  */
              mode = 11;
          } break;

          /* mode 13 */
          case 0b01011: {
              /* Partitition indices: 63 bits
                 Partition: 0 bits
                 Color Endpoints: 60 bits (12.8, 12.8, 12.8) */
              r[0] |= rb(10);       /* rw[9:0] */
              g[0] |= rb(10);       /* gw[9:0] */
              b[0] |= rb(10);       /* bw[9:0] */
              r[1] |= rb(8);        /* rx[7:0] */
              r[0] |= rbr(2) << 10;/* rx[10:11] */
              g[1] |= rb(8);        /* gx[7:0] */
              g[0] |= rbr(2) << 10;/* gx[10:11] */
              b[1] |= rb(8);        /* bx[7:0] */
              b[0] |= rbr(2) << 10;/* bx[10:11] */
              mode = 12;
          } break;

          /* mode 14 */
          case 0b01111: {
              /* Partitition indices: 63 bits
                 Partition: 0 bits
                 Color Endpoints: 60 bits (16.4, 16.4, 16.4) */
              r[0] |= rb(10);       /* rw[9:0] */
              g[0] |= rb(10);       /* gw[9:0] */
              b[0] |= rb(10);       /* bw[9:0] */
              r[1] |= rb(4);        /* rx[3:0] */
              r[0] |= rbr(6) << 10;/* rw[10:15] */
              g[1] |= rb(4);        /* gx[3:0] */
              g[0] |= rbr(6) << 10;/* gw[10:15] */
              b[1] |= rb(4);        /* bx[3:0] */
              b[0] |= rbr(6) << 10;/* bw[10:15] */
              mode = 13;
          } break;

          default: { return null; }
      }
  const partitions = mode >= 10 ? 0 : 1;
  const width = BC6H_BITS[0][mode];
  // Delta endpoints are signed even in unsigned mode: sign-extend, add the
  // base endpoint modulo the mode's endpoint width, then unquantize.
  if (mode !== 9 && mode !== 10) {
    for (let i = 1; i < (partitions + 1) * 2; i++) {
      r[i] = (r[i] << (32 - BC6H_BITS[1][mode])) >> (32 - BC6H_BITS[1][mode]);
      g[i] = (g[i] << (32 - BC6H_BITS[2][mode])) >> (32 - BC6H_BITS[2][mode]);
      b[i] = (b[i] << (32 - BC6H_BITS[3][mode])) >> (32 - BC6H_BITS[3][mode]);
    }
    for (let i = 1; i < (partitions + 1) * 2; i++) {
      r[i] = (r[i] + r[0]) & ((1 << width) - 1);
      g[i] = (g[i] + g[0]) & ((1 << width) - 1);
      b[i] = (b[i] + b[0]) & ((1 << width) - 1);
    }
  }
  for (let i = 0; i < (partitions + 1) * 2; i++) {
    r[i] = bc6hUnquantize(r[i], width);
    g[i] = bc6hUnquantize(g[i], width);
    b[i] = bc6hUnquantize(b[i], width);
  }
  const weights = mode >= 10 ? BC6H_WEIGHT4 : BC6H_WEIGHT3;
  const out = new Uint16Array(48);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    let set = mode >= 10 ? ((i | j) ? 0 : 128) : BC6H_PARTITION[partition][i][j];
    let indexBits = mode >= 10 ? 4 : 3;
    if (set & 0x80) indexBits--;
    set &= 1;
    const index = rb(indexBits), ep = set * 2, q = (i * 4 + j) * 3;
    out[q] = bc6hFinish(bc6hInterpolate(r[ep], r[ep + 1], weights, index));
    out[q + 1] = bc6hFinish(bc6hInterpolate(g[ep], g[ep + 1], weights, index));
    out[q + 2] = bc6hFinish(bc6hInterpolate(b[ep], b[ep + 1], weights, index));
  }
  if (bitPos !== 128) throw new Error("Invalid BC6H block.");
  return out;
}

// BC7 is decoded by the browser's optional GPU extension in renderer.js.
// Decodes one stored face/slice of one texture entry. Cube faces, array
// layers and volume depth slices each store a full mip chain back to back, so
// the slice offset is slice * sliceBytes. Slice 0 keeps the original behavior;
// an absent or short slice is a documented error, never a crash.
export function decodeTexture(parsed, index = 0, slice = 0) {
  const t=parsed.textures[index], v=parsed.view;
  if (!t) throw new Error("Texture index is out of range.");
  if (!t.supported) throw new Error(t.reason);
  if (!Number.isSafeInteger(slice) || slice < 0) throw new Error("Face/slice index must be a non-negative integer.");
  const sliceCount=Math.max(1,t.slices);
  if (slice >= sliceCount) throw new Error("Face/slice "+slice+" is out of range: the texture stores "+sliceCount+" face/slice"+(sliceCount===1?"":"s")+".");
  const {width:w,height:h,format,length,formatName,slices}=t;
  // Multi-slice G1T entries store each mip for all slices before the next
  // mip. The preview uses mip 0, so its slice stride is the mip 0 byte size.
  const at=t.data+slice*length;
  span(v,at,length,t.dataEnd);
  if (formatName==="BC7") {
    return {width:w,height:h,format:formatName,slices,slice, compressed:new Uint8Array(v.buffer,v.byteOffset+at,length)};
  }
  const rgba=new Uint8ClampedArray(w*h*4);
  if (formatName==="RGBA8" || formatName==="BGRA8") {
    for (let i=0;i<w*h;i++) {
      const p=at+i*4, q=i*4;
      rgba[q]=v.getUint8(p+(format===1?2:0)); rgba[q+1]=v.getUint8(p+1);
      rgba[q+2]=v.getUint8(p+(format===1?0:2)); rgba[q+3]=v.getUint8(p+3);
    }
  } else if (formatName==="RGBA16F") {
    // 16-bit float channels; clamp to [0,1] for the 8-bit preview and map
    // non-finite values to zero instead of guessing a tone mapping.
    for (let i=0;i<w*h;i++) {
      const p=at+i*8, q=i*4;
      for (let k=0;k<4;k++) {
        const x=half(v.getUint16(p+k*2,true));
        rgba[q+k]=Math.round((Number.isFinite(x)?Math.min(1,Math.max(0,x)):0)*255);
      }
    }
  } else if (formatName==="R32F") {
    // One float32 channel per texel; replicate to grey with opaque alpha,
    // clamping to [0,1] and mapping non-finite values to zero like RGBA16F.
    for (let i=0;i<w*h;i++) {
      const p=at+i*4, q=i*4, x=v.getFloat32(p,true);
      const c=Math.round((Number.isFinite(x)?Math.min(1,Math.max(0,x)):0)*255);
      rgba[q]=c; rgba[q+1]=c; rgba[q+2]=c; rgba[q+3]=255;
    }
  } else if (formatName==="RGBA32F") {
    // Four float32 lanes per texel, clamped the same way as RGBA16F.
    for (let i=0;i<w*h;i++) {
      const p=at+i*16, q=i*4;
      for (let k=0;k<4;k++) {
        const x=v.getFloat32(p+k*4,true);
        rgba[q+k]=Math.round((Number.isFinite(x)?Math.min(1,Math.max(0,x)):0)*255);
      }
    }
  } else if (formatName==="RG8") {
    // 16 bpp linear: two 8-bit channels. The channel semantics are UNVERIFIED
    // (normal XY, luminance + alpha and specular + gloss all fit the corpus),
    // so show byte 0 as R and byte 1 as G with B=0 and opaque alpha.
    for (let i=0;i<w*h;i++) {
      const p=at+i*2, q=i*4;
      rgba[q]=v.getUint8(p); rgba[q+1]=v.getUint8(p+1);
      rgba[q+2]=0; rgba[q+3]=255;
    }
  } else if (formatName==="BC6H") {
    // Unsigned HDR half values are kept raw and clamped to [0,1] for the
    // 8-bit preview; the sRGB-style record flag is not applied (bc6hBlock).
    const bx=Math.ceil(w/4), by=Math.ceil(h/4);
    for (let y=0;y<by;y++) for (let x=0;x<bx;x++) {
      const block=bc6hBlock(v,at+(y*bx+x)*16);
      for (let j=0;j<16;j++) {
        const px=x*4+(j&3), py=y*4+(j>>2);
        if (px>=w || py>=h) continue;
        const q=(py*w+px)*4;
        for (let k=0;k<3;k++) {
          const f=block?half(block[j*3+k]):0;
          rgba[q+k]=Math.round((Number.isFinite(f)?Math.min(1,Math.max(0,f)):0)*255);
        }
        rgba[q+3]=255;
      }
    }
  } else {
    const blockBytes=(formatName==="BC1" || formatName==="BC4")?8:16;
    const bx=Math.ceil(w/4), by=Math.ceil(h/4);
    for (let y=0;y<by;y++) for (let x=0;x<bx;x++) {
      const p=at+(y*bx+x)*blockBytes, x0=x*4, y0=y*4;
      if (formatName==="BC4" || formatName==="BC5") {
        writeAlphaBlock(v,p,rgba,w,h,x0,y0,formatName==="BC5"?"rg":"red");
        continue;
      }
      writeColorBlock(v,p+(formatName==="BC1"?0:8),rgba,w,h,x0,y0,formatName!=="BC1");
      // Alpha is applied after the color, exactly as the former decoder did.
      if (formatName==="BC2") writeBinaryAlpha(v,p,rgba,w,h,x0,y0);
      else if (formatName==="BC3") writeAlphaBlock(v,p,rgba,w,h,x0,y0,"alpha");
    }
  }
  return {width:w,height:h,format:formatName,slices,slice,rgba};
}

// ktid bind tables carry no magic or header: just repeating 8-byte
// little-endian records of {u32 slot index, u32 texture object hash}. The
// object hashes are kidsobjdb object IDs, not G1T file IDs.
export function parseKTID(input) {
  const v = viewOf(input);
  if (v.byteLength % 8) throw new Error("KTID bind table size must be a multiple of 8 bytes.");
  const count = limited(v.byteLength / 8, MAX_KTID_RECORDS, "KTID record count");
  span(v, 0, count * 8);
  const records = [];
  for (let i = 0; i < count; i++) {
    const at = i * 8;
    records.push({slot: u32(v, at), object: u32(v, at + 4)});
  }
  return {kind:"ktid", records, view:v};
}

// kidsobjdb decoding lives in kidsobjdb.js; the re-export keeps the existing
// parseKidsobjdb import site (autolink, tests) unchanged.
export {parseKidsobjdb, readKidsobjdbRecord, readKidsobjdbHeader, buildNameTable, resolveParentChain,
  referenceHops, readG1SSetName, valueKind, valueKindName, compactRecord, compactCount, findCompactRecord,
  byteArrayText, KIDSOBJDB_EVIDENCE, KIDSOBJDB_NAME_TABLE, KIDSOBJDB_PROPERTY_NAMES,
  KIDSOBJDB_VALUE_KINDS, REFERENCE_HOP_EVIDENCE, MAX_KIDSOBJDB_RECORDS,
  MAX_KIDSOBJDB_COMPACT_RECORDS, MAX_KIDSOBJDB_PROPERTIES, KIDSOBJDB_VALUE_HEX,
  MAX_KIDSOBJDB_VALUES, MAX_KIDSOBJDB_VALUES_TOTAL} from "./kidsobjdb.js";

// oid object tables open with a 16-byte header {u32 declared max index, u32 0,
// u32 schema hash, u32 0} followed by 12-byte {u32 index, u32 object hash,
// u32 0} entries. Indices are unique but sparse; the declared max index equals
// the largest entry index in every verified file, so a mismatch is a warning
// rather than a rejection.
export function parseOID(input) {
  const v = viewOf(input);
  if (v.byteLength < 16) throw new Error("OID file is shorter than its 16-byte header.");
  if ((v.byteLength - 16) % 12) throw new Error("OID entry section must be a multiple of 12 bytes.");
  const count = limited((v.byteLength - 16) / 12, MAX_OID_ENTRIES, "OID entry count");
  span(v, 0, 16 + count * 12);
  const maxIndex = u32(v, 0), schema = u32(v, 8);
  const entries = [];
  let actualMaxIndex = null;
  for (let i = 0; i < count; i++) {
    const at = 16 + i * 12;
    const entry = {index: u32(v, at), object: u32(v, at + 4)};
    if (actualMaxIndex === null || entry.index > actualMaxIndex) actualMaxIndex = entry.index;
    entries.push(entry);
  }
  const warnings = [];
  if (count ? maxIndex !== actualMaxIndex : maxIndex !== 0) {
    warnings.push(count
      ? "Declared max index " + maxIndex + " does not match the largest entry index " + actualMaxIndex + "."
      : "Declared max index " + maxIndex + " but the entry list is empty.");
  }
  return {kind:"oid", maxIndex, actualMaxIndex, schema, entries, warnings, view:v};
}
function half(x) {
  const sign=(x&0x8000)?-1:1, exp=(x>>10)&31, mant=x&1023;
  return exp===0 ? sign * 2**(-14) * (mant/1024) :
    exp===31 ? NaN : sign * 2**(exp-15) * (1+mant/1024);
}
function vectorLayout(type, components) {
  const t=type>255 && !(type&255)?type>>8:type;
  const shape={1:[4,2],2:[4,3],3:[4,4],10:[2,2],11:[2,4]}[t];
  if(!shape || shape[1]<components || (components===3 && ![2,3,11].includes(t)))return null;
  return {bytes:shape[0],width:shape[0]*shape[1]};
}
function readVector(v, at, layout, components) {
  return Array.from({length:components},(_,i)=>layout.bytes===4?
    v.getFloat32(at+i*4,true):half(v.getUint16(at+i*2,true)));
}
function semantic(x) { return x>255 ? x>>8 : x; }

// Optional G1M sub-resources used for skinning and material review. Each is
// parsed leniently: a malformed optional section never blocks geometry preview.
function parseG1MSkeleton(v, chunk) {
  const start=chunk.start,end=chunk.end;
  span(v,start,12,end);
  const jointDataOffset=u32(v,start+12,end);
  const jointCount=limited(u16(v,start+20,end),4096,"Joint count");
  // Before G1MS 0032, joint IDs are implicit and no global table is stored.
  const version=Number(tag(v,start+4).split("").reverse().join(""));
  const tableCount=version>=32?limited(u16(v,start+22,end),4096,"Joint table count"):jointCount;
  const mapping=new Uint16Array(tableCount);
  for(let i=0;i<tableCount;i++)mapping[i]=version>=32?u16(v,start+28+i*2,end):i;
  const joints=[];
  for(let i=0;i<jointCount;i++) {
    const at=start+jointDataOffset+i*48;
    span(v,at,48,end);
    joints.push({
      scale:[v.getFloat32(at,true),v.getFloat32(at+4,true),v.getFloat32(at+8,true)],
      parent:v.getInt32(at+12,true),
      rotation:[v.getFloat32(at+16,true),v.getFloat32(at+20,true),v.getFloat32(at+24,true),v.getFloat32(at+28,true)],
      translation:[v.getFloat32(at+32,true),v.getFloat32(at+36,true),v.getFloat32(at+40,true)],
      w:v.getFloat32(at+44,true)
    });
  }
  // Validate the composed bind pose before exposing any skinning data.
  bindTransforms(joints);
  return {joints,mapping};
}
// G1MM (MM1G chunk): one u32 count followed by count 4x4 column-major float
// matrices. The first u32 of a G1MG palette entry indexes this array. For
// ordinary palettes the matrix equals inverse(world bind) under the stored
// (raw) quaternion convention - F006 146/146 within 2e-5, Saber 928/1,048 -
// while cloth-solver palettes match neither convention (Saber 0/45). Callers
// must therefore keep the derived inverse bind for cloth.
function parseG1MM(v, chunk) {
  const start=chunk.start, end=chunk.end;
  span(v,start,16,end);
  const count=limited(u32(v,start+12,end),65536,"Inverse bind matrix count");
  span(v,start+16,count*64,end);
  const matrices=[];
  for(let i=0;i<count;i++) {
    const m=new Float32Array(16);
    for(let k=0;k<16;k++)m[k]=v.getFloat32(start+16+i*64+k*4,true);
    if(!m.every(Number.isFinite))throw new Error("Non-finite inverse bind matrix.");
    matrices.push(m);
  }
  return {version:tag(v,start+4).split("").reverse().join(""),count,matrices};
}
// A G1MG palette section contains a list of variable-length palettes. Each
// submesh selects one palette, and its vertex indices address slots in that list.
function parseG1MPalettes(v, s) {
  const n=limited(u32(v,s.start,s.end),65536,"Palette count");
  const palettes=[];let at=s.start+4,total=0;
  for(let i=0;i<n;i++) {
    const count=limited(u32(v,at,s.end),65536,"Palette joint count");at+=4;
    total=limited(total+count,65536,"Total palette joints");
    span(v,at,count*12,s.end);
    const joints=[];
    for(let j=0;j<count;j++,at+=12) {
      joints.push({mappingId:v.getUint32(at,true),physics:v.getUint32(at+4,true),joint:v.getUint32(at+8,true)});
    }
    palettes.push(joints);
  }
  return palettes;
}
// Section 0x10002 contains one variable-length record per material.
// The first two words in each record include the flags and texture count.
function parseG1MMaterials(v, s) {
  const n=limited(u32(v,s.start,s.end),65536,"Material count");
  const materials=[];let at=s.start+4,total=0;
  for(let i=0;i<n;i++) {
    span(v,at,16,s.end);
    const flags=u32(v,at,s.end),count=u32(v,at+4,s.end);
    const unknown2=u32(v,at+8,s.end),unknown3=u32(v,at+12,s.end);at+=16;
    total=limited(total+count,65536,"Texture stage count");
    span(v,at,count*12,s.end);
    const textures=[];
    for(let j=0;j<count;j++,at+=12) {
      textures.push({index:u16(v,at,s.end),layer:u16(v,at+2,s.end),type:u16(v,at+4,s.end),
        other:u16(v,at+6,s.end),tileX:u16(v,at+8,s.end),tileY:u16(v,at+10,s.end)});
    }
    materials.push({flags,unknown2,unknown3,textures});
  }
  return materials;
}
// 0x10003 material parameter table: u32 groupCount, then per group u32
// recordCount and that many records of [u32 totalBytes][u32 nameFieldBytes]
// [u32 unknown08][u32 typeTag][padded NUL-terminated name][raw value bytes].
// The section itself does not pair groups with materials; submesh header
// fields do (see the 0x10008 binding below). The low 16 bits of typeTag are
// treated as the value KIND (1-4 = f32 component count, 5 = int32;
// public-implementation notes, not verified), and any other kind is kept as
// raw bytes. unknown08 and the value meanings are UNKNOWN.
export function parseG1MParams(v, s) {
  const groupCount=limited(u32(v,s.start,s.end),MAX_PARAM_GROUPS,"Material parameter group count");
  let at=s.start+4, records=0;
  const groups=[];
  for(let g=0;g<groupCount;g++) {
    const recordCount=limited(u32(v,at,s.end),MAX_PARAM_RECORDS,"Material parameter record count");
    at+=4;
    const params=[];
    for(let r=0;r<recordCount;r++) {
      limited(++records,MAX_PARAM_RECORDS_TOTAL,"Material parameter record count");
      const totalBytes=u32(v,at,s.end), nameFieldBytes=u32(v,at+4,s.end);
      const unknown08=u32(v,at+8,s.end), typeTag=u32(v,at+12,s.end);
      if(totalBytes<16 || nameFieldBytes>totalBytes-16)
        throw new Error("Invalid material parameter record size.");
      span(v,at,totalBytes,s.end);
      limited(nameFieldBytes,MAX_PARAM_NAME,"Material parameter name length");
      const nameAt=at+16;
      let nameLength=0;
      while(nameLength<nameFieldBytes && v.getUint8(nameAt+nameLength)!==0) nameLength++;
      if(nameLength===nameFieldBytes) throw new Error("Unterminated material parameter name.");
      if(!nameLength) throw new Error("Empty material parameter name.");
      for(let i=nameLength+1;i<nameFieldBytes;i++)
        if(v.getUint8(nameAt+i)!==0) throw new Error("Invalid material parameter name padding.");
      let name="";
      for(let i=0;i<nameLength;i++) {
        const code=v.getUint8(nameAt+i);
        if(code<0x20 || code>0x7e) throw new Error("Invalid material parameter name.");
        name+=String.fromCharCode(code);
      }
      const valueBytes=totalBytes-16-nameFieldBytes;
      limited(valueBytes,MAX_PARAM_VALUE,"Material parameter value length");
      const kind=typeTag&0xffff, known=kind>=1&&kind<=5;
      params.push({name,typeTag,kind,known,unknown08,values:new Uint8Array(v.buffer,v.byteOffset+nameAt+nameFieldBytes,valueBytes)});
      at+=totalBytes;
    }
    groups.push({params});
  }
  if(at!==s.end) throw new Error("Material parameter section has trailing bytes.");
  return groups;
}

// 0x10009 mesh groups: a ten-word header (the group count is the sum of
// words 4 and 5), then records of a 12-byte name, three u32 fields and a list
// of 0x10008 submesh indices. Names are usually hashed tags. The records are
// stored in two consecutive lists whose lengths are header words 4 and 5 (the
// public parsers call them submeshCount1/2), so each record keeps its list
// number and its ordinal inside that list: a saved visibility set identifies
// a record by that composite identity, never by its tag alone.
function parseG1MMeshGroups(v,chunk) {
  const start=chunk.start,end=chunk.end;
  span(v,start,0x28,end);
  const header=Array.from({length:10},(_,i)=>u32(v,start+i*4,end));
  const list1=header[4];
  const count=limited(list1+header[5],MAX_MESH_GROUPS,"Mesh group count");
  let at=start+0x28;
  const groups=[];let totalEntries=0;
  for(let i=0;i<count;i++) {
    span(v,at,28,end);
    let name="";
    for(let k=0;k<12;k++) {
      const code=v.getUint8(at+k);
      if(!code)break;
      name+=String.fromCharCode(code);
    }
    const kind=u32(v,at+16,end), sentinel=u32(v,at+20,end);
    const entries=limited(u32(v,at+24,end),65536,"Mesh group entry count");
    totalEntries=limited(totalEntries+entries,MAX_MESH_GROUP_ENTRIES,"Total mesh group entry count");
    at+=28;span(v,at,entries*4,end);
    const indices=[];
    for(let k=0;k<entries;k++)indices.push(u32(v,at+k*4,end));
    at+=entries*4;
    const inFirstList=i<list1;
    groups.push({name,kind,sentinel,list:inFirstList?1:2,ordinal:inFirstList?i:i-list1,indices});
  }
  if(at!==end) throw new Error("Mesh group section has trailing bytes.");
  return groups;
}

// NUN cloth submesh (0x10009 mesh kind 1) reconstruction streams. The
// attribute roles are the prior-art reading (Project-G1M, read for
// understanding only, never ported) and match the FSR layout structurally:
//   Position (sem 0)            -> control-point weights set 1 ("horizontal")
//   JointWeight (sem 1)         -> centre-of-mass weights set 1 ("vertical")
//   Binormal (sem 7)            -> control-point weights set 2
//   Color layer 1 (sem 10/L1)   -> centre-of-mass weights set 2
//   JointIndex layer 0 (sem 2)  -> control-point relative indices 1
//   PSize (sem 4)              -> control-point relative indices 2
//   Fog (sem 11)               -> control-point relative indices 3
//   UV layer 5 (sem 5/L5)      -> control-point relative indices 4
//   Normal (sem 3)             -> normal frame coords + extrusion depth in w
// Returns null instead of partial data when any stream is missing.
function readClothStreams(v, buffers, attrs, vs, vc) {
  const find=(sem,layer)=>attrs?.find(attr=>attr.sem===sem&&attr.layer===layer);
  const readFloats=attr=>{
    const buffer=attr&&buffers[attr.buffer], layout=attr&&vectorLayout(attr.type,4);
    if(!buffer||!layout||layout.bytes!==4||vs+vc>buffer.count||attr.offset+layout.width>buffer.stride)return null;
    const out=new Float32Array(vc*4);
    for(let j=0;j<vc;j++)for(let k=0;k<4;k++)
      out[j*4+k]=v.getFloat32(buffer.at+(vs+j)*buffer.stride+attr.offset+k*4,true);
    return out;
  };
  const readIndices=attr=>{
    const buffer=attr&&buffers[attr.buffer];
    // Types 5 and 7 store four unsigned components of 8 and 16 bits.
    // Read each layer using its declared width and retain the full values.
    const bytes=attr?.type===5?1:attr?.type===7?2:0;
    if(!buffer||!bytes||vs+vc>buffer.count||attr.offset+4*bytes>buffer.stride)return null;
    const out=bytes===1?new Uint8Array(vc*4):new Uint16Array(vc*4);
    for(let j=0;j<vc;j++)for(let k=0;k<4;k++){
      const at=buffer.at+(vs+j)*buffer.stride+attr.offset+k*bytes;
      out[j*4+k]=bytes===1?v.getUint8(at):v.getUint16(at,true);
    }
    return out;
  };
  const controlWeights=readFloats(find(0,0)), centerWeights=readFloats(find(1,0));
  const controlWeights2=readFloats(find(7,0)), centerWeights2=readFloats(find(10,1));
  const indexLayers=[readIndices(find(2,0)),readIndices(find(4,0)),readIndices(find(11,0)),readIndices(find(5,5))];
  const depthBuffer=(()=>{const attr=find(3,0);return attr&&buffers[attr.buffer]?{attr,buffer:buffers[attr.buffer]}:null;})();
  const depthLayout=depthBuffer&&vectorLayout(depthBuffer.attr.type,4);
  if(!controlWeights||!centerWeights||!controlWeights2||!centerWeights2||
     indexLayers.some(layer=>!layer)||!depthBuffer||!depthLayout||depthLayout.bytes!==4||
     vs+vc>depthBuffer.buffer.count||depthBuffer.attr.offset+depthLayout.width>depthBuffer.buffer.stride)return null;
  const depth=new Float32Array(vc);
  for(let j=0;j<vc;j++)
    depth[j]=v.getFloat32(depthBuffer.buffer.at+(vs+j)*depthBuffer.buffer.stride+depthBuffer.attr.offset+12,true);
  return {controlWeights,centerWeights,controlWeights2,centerWeights2,indexLayers,depth};
}

export function parseG1M(input) {
  const v=viewOf(input);
  span(v,0,24);
  if(tag(v,0)!=="_M1G") throw new Error("Expected a little-endian PC G1M file.");
  const end=u32(v,8), first=u32(v,12), count=limited(u32(v,20),4096,"Chunk count");
  if(end>v.byteLength || first<24 || first>=end) throw new Error("Invalid G1M header.");
  let p=first, geometry=null, skeletonChunk=null, multipleSkeletons=false, chunkNames=[], collChunk=null, nunoChunk=null, extraCollChunks=0, extraNunoChunks=0, inverseBindChunk=null, extraInverseBindChunks=0;
  for(let i=0;i<count;i++) {
    span(v,p,12,end);
    const name=tag(v,p), size=u32(v,p+8,end);
    if(size<12) throw new Error("Invalid G1M chunk size.");
    span(v,p,size,end);
    chunkNames.push(name);
    if(name==="GM1G") {
      if(geometry) throw new Error("Multiple geometry chunks are unsupported.");
      geometry={start:p,end:p+size,version:tag(v,p+4).split("").reverse().join("")};
    } else if(name==="SM1G") {
      if(skeletonChunk) multipleSkeletons=true;
      else skeletonChunk={start:p,end:p+size};
    } else if(name==="LLOC") {
      // Extra COLL/NUNO chunks are counted and warned like extra G1MS chunks;
      // only the first is previewed so geometry is never blocked.
      if(collChunk) extraCollChunks++; else collChunk={start:p,end:p+size};
    } else if(name==="ONUN") {
      if(nunoChunk) extraNunoChunks++; else nunoChunk={start:p,end:p+size};
    } else if(name==="MM1G") {
      if(inverseBindChunk) extraInverseBindChunks++; else inverseBindChunk={start:p,end:p+size};
    }
    p+=size;
  }
  if(!geometry) throw new Error("No G1MG geometry chunk found.");
  const g=geometry, newer=Number(g.version)>40;
  span(v,g.start,48,g.end);
  const n=limited(u32(v,g.start+44,g.end),4096,"Geometry sections");
  const sections=new Map();
  p=g.start+48;
  for(let i=0;i<n;i++) {
    const type=u32(v,p,g.end), size=u32(v,p+4,g.end);
    if(size<12) throw new Error("Invalid G1MG section size.");
    span(v,p,size,g.end);
    if(sections.has(type)) throw new Error("Duplicate G1MG section.");
    sections.set(type,{start:p+8,end:p+size});
    p+=size;
  }
  function cursor(type) {
    const s=sections.get(type);
    if(!s) throw new Error("Required geometry section " + hex(type) + " is missing.");
    let at=s.start;
    return {end:s.end, pos:()=>at,
      u32:()=>{const x=u32(v,at,s.end);at+=4;return x;},
      u16:()=>{span(v,at,2,s.end);const x=v.getUint16(at,true);at+=2;return x;},
      byte:()=>{span(v,at,1,s.end);return v.getUint8(at++);},
      skip:(n)=>{span(v,at,n,s.end);at+=n;},
      align:()=>{const q=(at+3)&~3;span(v,at,q-at,s.end);at=q;}
    };
  }
  const warnings=[];
  const optional=(label,fn)=>{
    try{return fn();}catch(error){warnings.push(label+": "+error.message);return null;}
  };
  const sectionOptional=(type,fn)=>{
    const s=sections.get(type);
    return s?optional(hex(type),()=>fn(s)):null;
  };
  if(multipleSkeletons)warnings.push("Multiple G1MS chunks are unsupported; skinning is disabled.");
  if(extraCollChunks)warnings.push("Multiple G1M COLL chunks are unsupported; only the first is previewed.");
  if(extraNunoChunks)warnings.push("Multiple G1M NUNO chunks are unsupported; only the first is previewed.");
  const inverseBinds=inverseBindChunk?optional("G1MM",()=>parseG1MM(v,inverseBindChunk)):null;
  if(extraInverseBindChunks)warnings.push("Multiple G1MM chunks are unsupported; only the first is used.");
  const skeleton=!multipleSkeletons && skeletonChunk?optional("G1MS",()=>parseG1MSkeleton(v,skeletonChunk)):null;
  // The COLL (LLOC) and NUNO (ONUN) chunks are optional previews: a malformed
  // one becomes a warning and never blocks geometry. Both resolve bone ids
  // through the G1MS mapping and compose against the bind-pose worlds.
  const clothWorlds=collChunk&&skeleton?optional("COLL bind pose",()=>computeWorlds(skeleton.joints)):null;
  const coll=collChunk?optional("COLL",()=>parseG1MColl(v,{start:collChunk.start,end:collChunk.end,mapping:skeleton?.mapping??null,worlds:clothWorlds})):null;
  const nuno=nunoChunk?optional("NUNO",()=>parseG1MNuno(v,{start:nunoChunk.start,end:nunoChunk.end,mapping:skeleton?.mapping??null,worlds:clothWorlds})):null;
  const palettes=sectionOptional(0x10006,s=>parseG1MPalettes(v,s));
  const materials=sectionOptional(0x10002,s=>parseG1MMaterials(v,s));
  const materialCount=materials?.length??null;
  const textureStages=materials?.flatMap((m,material)=>m.textures.map(t=>({...t,material})))??null;
  const materialParams=sectionOptional(0x10003,s=>parseG1MParams(v,s));
  const meshGroups=sectionOptional(0x10009,s=>parseG1MMeshGroups(v,s));
  // Each 0x10009 mesh entry tags the submeshes it lists with a mesh kind in the
  // low 16 bits of the record's first word: 0 ordinary, 1 NUN cloth solver mesh,
  // 2 physics "dangly" mesh (prior-art names from Project-G1M; the split is
  // measured - all 1,134 kind-1 records in the FSR corpus (805 unique payload
  // contents) carry no valid ordinary skinning, and sampled ones carry
  // solver-style attribute layers). A NUN cloth submesh does not store plain
  // vertex positions: its attributes are mostly control-point weights (95.4% of
  // sampled vertices) with 4.6% position-like values, plus indices that the
  // engine reconstructs against the cloth solver. Drawing them as ordinary
  // geometry piles them up at the model origin, so they are kept in a separate
  // list instead (attachment unresolved, reported by the viewer).
  const meshTypeOf=new Map();
  const conflictingMeshTypes=new Set();
  // The 0x10009 record's third word is the mesh's external id (the field the
  // public G1M tools call externalID). For NUN cloth submeshes the low digits
  // select the cloth entry inside the NUNO chunk (see cloth-reconstruct.js).
  const externalIDOf=new Map();
  const conflictingExternalIDs=new Set();
  if(meshGroups)for(const group of meshGroups)for(const index of group.indices) {
    const type=group.kind&0xffff;
    if(!meshTypeOf.has(index))meshTypeOf.set(index,type);
    else if(meshTypeOf.get(index)!==type)conflictingMeshTypes.add(index);
    if(!externalIDOf.has(index))externalIDOf.set(index,group.sentinel);
    else if(externalIDOf.get(index)!==group.sentinel)conflictingExternalIDs.add(index);
  }
  // Conflicting group references cannot establish that a source is cloth.
  // Keep it drawable regardless of the order of the groups.
  for(const index of conflictingMeshTypes)meshTypeOf.set(index,0);
  for(const index of conflictingExternalIDs)externalIDOf.set(index,null);
  const buffers=[], layouts=[], indices=[], submeshes=[], clothSubmeshes=[];
  let c=cursor(0x10004), totalV=0, totalI=0;
  let num=limited(c.u32(),65536,"Vertex buffer count");
  for(let i=0;i<num;i++) {
    c.u32(); const stride=c.u32(), count=c.u32(); if(newer)c.u32();
    if(!stride || stride>4096) throw new Error("Invalid vertex stride.");
    totalV+=count; limited(totalV,MAX_VERTICES,"Vertex count");
    const at=c.pos();c.skip(stride*count);buffers.push({at,stride,count});
  }
  c=cursor(0x10005); num=limited(c.u32(),65536,"Layout count");
  for(let i=0;i<num;i++) {
    const nb=limited(c.u32(),256,"Layout buffer count"), refs=[];
    for(let j=0;j<nb;j++)refs.push(c.u32());
    const na=limited(c.u32(),256,"Attribute count"), attrs=[];
    for(let j=0;j<na;j++) {
      const ref=c.u16(), offset=c.u16(), type=c.u16(), sem=semantic(c.byte()), layer=c.byte();
      attrs.push({buffer:refs[ref],offset,type,sem,layer});
    }
    layouts.push(attrs);
  }
  c=cursor(0x10007);num=limited(c.u32(),65536,"Index buffer count");
  for(let i=0;i<num;i++) {
    const count=c.u32(), bits=c.u32();if(newer)c.u32();
    if(![8,16,32].includes(bits)) throw new Error("Unsupported index width.");
    totalI+=count;limited(totalI,MAX_INDICES,"Index count");
    const bytes=bits/8, at=c.pos();c.skip(count*bytes);c.align();indices.push({at,count,bytes});
  }
  c=cursor(0x10008);num=limited(c.u32(),65536,"Submesh count");
  // Group entries refer to source 0x10008 records, including records whose
  // geometry may later be skipped. Discard invalid references only after the
  // source count is known, so skipped geometry does not shift group indices.
  if(meshGroups){
    let invalid=0;
    for(const group of meshGroups){
      const valid=group.indices.filter(index=>index<num);
      invalid+=group.indices.length-valid.length;group.indices=valid;
    }
    if(invalid)warnings.push(invalid+" out-of-range mesh group submesh reference"+(invalid===1?" was":"s were")+" ignored.");
    const conflicts=[...conflictingMeshTypes].filter(index=>index<num).length;
    if(conflicts)warnings.push(conflicts+" submesh"+(conflicts===1?" has":"es have")+" conflicting mesh group kinds; kept drawable.");
  }
  let renderedV=0, renderedI=0, totalPrimitives=0, extraPrimitives=0;
  // Submesh header fields 5 and 6 are the 0x10003 parameter-group index and
  // the material index (verified across the PC corpus). Keep only those two
  // fields per record, never the raw record: a material bound to several
  // groups stays as several entries. The record count is already bounded by
  // the submesh count cap, and out-of-range pairs are only a warning when
  // both source tables exist to check them against.
  const materialBindings=[];
  const groupCount=materialParams?.length??null;
  let ignoredBindings=0;
  for(let i=0;i<num;i++) {
    // Each submesh has a 9-word header followed by one 5-word record per primitive.
    const a=Array.from({length:9},()=>c.u32());
    if(materialCount!==null&&groupCount!==null&&(a[6]>=materialCount||a[5]>=groupCount))ignoredBindings++;
    else if(materialBindings.length<MAX_MATERIAL_BINDINGS)materialBindings.push({material:a[6],group:a[5]});
    const primitiveCount=limited(a[8],65536,"Submesh primitive count");
    totalPrimitives=limited(totalPrimitives+primitiveCount,65536,"Total primitive count");
    if(!primitiveCount)warnings.push("Submesh " + i + " has no primitives.");
    for(let k=0;k<primitiveCount;k++) {
      const [primitive,vs,vc,is,ic]=Array.from({length:5},()=>c.u32());
      // Preserve source submesh indices for the first primitive. Extra primitives
      // get distinct indices after the original submesh index range.
      const subIndex=k===0?i:num+extraPrimitives++;
      const layoutId=a[1], ibId=a[7];
      if(!vc || !ic) continue;
      const attrs=layouts[layoutId], ib=indices[ibId];
      const pos=attrs?.find(a=>a.sem===0 && a.layer===0);
      const normal=attrs?.find(a=>a.sem===3 && a.layer===0);
      const uv=attrs?.find(a=>a.sem===5 && a.layer===0);
      // Tangent frame (sem 6 L0) and second UV (sem 5 L1). Both are optional:
      // only some layouts carry them, and the submesh record flags their
      // presence instead of inventing values.
      const tangent=attrs?.find(a=>a.sem===6 && a.layer===0);
      const uv1=attrs?.find(a=>a.sem===5 && a.layer===1);
      // Rigid submeshes use palette slot zero for every vertex.
      const rigid=!!(a[0]&2);
      // Each blend layer pairs its own weights and indices. Two layers are
      // merged by weight into the renderer's four influences; more than two
      // are unsupported.
      const layerAttrs=sem=>(attrs??[]).filter(a=>a.sem===sem).sort((a,b)=>a.layer-b.layer);
      const weightAttrs=layerAttrs(1), jointAttrs=layerAttrs(2);
      const contiguous=list=>list.every((a,i)=>a.layer===i);
      const weightAttr=weightAttrs[0], jointAttr=jointAttrs[0];
      const extraBlend=!rigid && (weightAttrs.length>1 || jointAttrs.length>1 ||
        !contiguous(weightAttrs) || !contiguous(jointAttrs));
      // Only two contiguous, matching layers are merged; anything else is
      // reported as unsupported instead of paired by guess.
      const mergeBlend=extraBlend && weightAttrs.length===2 && jointAttrs.length===2 &&
        contiguous(weightAttrs) && contiguous(jointAttrs);
      // Some records carry one weight stream and several joint streams. The
      // extra joint streams have no weights of their own: measured on the FSR
      // corpus (2026-12-23: 2,140 non-zero entries across 53 ordinary records
      // in 3 models) 98.5% of their slots are zero in Saber's 37 records,
      // every non-zero entry is at slot 0, and none repeats a joint of layer 0.
      // Where a same-rig file stores the second weights they are small tail
      // influences (mean 0.044,
      // max 0.16 of the vertex), so the honest reading is "the rest of the
      // influence set, weights not stored here". A bind-pose test cannot tell
      // the candidate readings apart (every convex reading is identical at
      // bind) and the only reading it rejects is un-normalized weights, so no
      // weight is invented for the extra streams: the skin uses weight layer 0
      // with joint layer 0, renormalized below. Counter-observation: another
      // same-rig file stores the same joint tail with zero weights, so the
      // tail's content is not trusted per vertex. The ignored streams stay
      // observable on the submesh record as ignoredJointLayers and
      // ignoredJointEntries (non-zero joint bytes), never as silent data loss.
      const jointOnlyExtra=extraBlend && !mergeBlend && weightAttrs.length===1 && jointAttrs.length>1 &&
        contiguous(weightAttrs) && contiguous(jointAttrs);
      const vb=pos && buffers[pos.buffer];
      const posLayout=pos && vectorLayout(pos.type,3);
      if(!pos || !vb || !ib || !posLayout || ![3,4].includes(primitive) ||
         vs+vc>vb.count || is+ic>ib.count || pos.offset+posLayout.width>vb.stride) {
        warnings.push("Skipped submesh " + subIndex + " with an unsupported layout.");continue;
      }
      const maxFaces=primitive===3?ic:Math.max(0,ic-2)*3;
      renderedV+=vc;renderedI+=maxFaces;
      limited(renderedV,MAX_VERTICES,"Preview vertex count");limited(renderedI,MAX_INDICES,"Preview index count");
      if(extraBlend && !mergeBlend && !jointOnlyExtra)warnings.push("Submesh " + subIndex + " has unsupported additional blend layers; skinning is disabled.");
      // Weight attributes hold 1-4 float components per layer (type 2 is
      // three, type 3 is four); joint attributes are four unsigned bytes (type 5) or four unsigned shorts (type 7).
      const weightWidth=attr=>{
        const layout=attr?.type===0 ? {bytes:4,width:4} : attr ? vectorLayout(attr.type,1) : null;
        // Only 32-bit float weights are read; half and packed types stay unsupported.
        return layout && layout.bytes===4 ? Math.min(4,layout.width/4)*4 : 0;
      };
      const validWeight=attr=>{
        const width=weightWidth(attr), buffer=attr && buffers[attr.buffer];
        return width>0 && !!buffer && vs+vc<=buffer.count && attr.offset+width<=buffer.stride;
      };
      const validJoint=attr=>{
        const buffer=attr && buffers[attr.buffer];
        const width=attr?.type===5?4:attr?.type===7?8:0;
        return width>0 && !!buffer && vs+vc<=buffer.count && attr.offset+width<=buffer.stride;
      };
      const validWeightLayout=validWeight(weightAttr);
      const validJointLayout=validJoint(jointAttr);
      const validExtraBlend=!mergeBlend || (validWeight(weightAttrs[1]) && validJoint(jointAttrs[1]));
      if(!rigid && (weightAttr || jointAttr) && (!validWeightLayout || !validJointLayout || !validExtraBlend))
        warnings.push("Submesh " + subIndex + " has an incomplete or unsupported blend layout; skinning is disabled.");
      const rigidEntry=palettes?.[a[2]]?.[0];
      const validRigid=rigid && !!skeleton && !!rigidEntry && rigidEntry.joint<skeleton.joints.length;
      if(rigid && !validRigid)warnings.push("Submesh " + subIndex + " has an unavailable rigid palette; skinning is disabled.");
      let weights=(rigid ? validRigid : (!extraBlend || mergeBlend || jointOnlyExtra) && validWeightLayout && validJointLayout && validExtraBlend) ? new Float32Array(vc*4) : null;
      const wideJoints=!rigid && jointAttrs.some(a=>a.type===7);
      let joints=weights ? (wideJoints?new Uint16Array(vc*4):new Uint8Array(vc*4)) : null;
      const positions=new Float32Array(vc*3), normals=new Float32Array(vc*3), uvs=new Float32Array(vc*2);
      // Optional streams are allocated only when the layout declares them;
      // the flags turn false when a vertex read fails.
      const tangents=tangent?new Float32Array(vc*4):null, uvs1=uv1?new Float32Array(vc*2):null;
      const present={normals:true,uv:true,tangent:!!tangent,uv1:!!uv1};
      let ok=true, validWeights=true, extraJointEntries=0;
      for(let j=0;j<vc;j++) {
        const at=vb.at+(vs+j)*vb.stride+pos.offset;
        const xyz=readVector(v,at,posLayout,3);
        if(!xyz || xyz.some(x=>!Number.isFinite(x) || Math.abs(x)>1e12)) {ok=false;break;}
        positions.set(xyz,j*3);
        for(const [attr,out,dim,key] of [[normal,normals,3,"normals"],[uv,uvs,2,"uv"],[tangent,tangents,4,"tangent"],[uv1,uvs1,2,"uv1"]]) {
          if(!attr) {present[key]=false;continue;}
          const b=buffers[attr.buffer];
          const layout=vectorLayout(attr.type,dim);
          if(!b || !layout || vs+j>=b.count || attr.offset+layout.width>b.stride) {present[key]=false;continue;}
          const vec=readVector(v,b.at+(vs+j)*b.stride+attr.offset,layout,dim);
          if(!vec || vec.some(x=>!Number.isFinite(x))) present[key]=false;
          else out.set(vec,j*dim);
        }
        if(rigid && weights)weights[j*4]=1;
        else if(weights && validWeights) {
          // Gather every blend layer's influences, keep the four strongest and
          // normalize them. A single layer behaves exactly as before.
          const influences=[],layers=mergeBlend?2:1;
          for(let layer=0;layer<layers;layer++) {
            const wAttr=mergeBlend?weightAttrs[layer]:weightAttr;
            const jAttr=mergeBlend?jointAttrs[layer]:jointAttr;
            const wBuffer=buffers[wAttr.buffer], jBuffer=buffers[jAttr.buffer];
            const components=weightWidth(wAttr)/4;
            for(let k=0;k<components;k++) {
              const w=v.getFloat32(wBuffer.at+(vs+j)*wBuffer.stride+wAttr.offset+k*4,true);
              if(!Number.isFinite(w) || w<0)validWeights=false;
              if(w>0){const at=jBuffer.at+(vs+j)*jBuffer.stride+jAttr.offset;
                influences.push({weight:w,joint:jAttr.type===7?v.getUint16(at+2*k,true):v.getUint8(at+k)});}
            }
          }
          influences.sort((a,b)=>b.weight-a.weight);
          let sum=0;
          for(const influence of influences.slice(0,4))sum+=influence.weight;
          if(!Number.isFinite(sum) || sum<=0)validWeights=false;
          else for(let k=0;k<4;k++) {
            const influence=influences[k];
            weights[j*4+k]=influence?influence.weight/sum:0;
            joints[j*4+k]=influence?influence.joint:0;
          }
        }
        // Joint-only extra layers are ignored for the skin but stay
        // observable: count their non-zero entries for the submesh record.
        if(jointOnlyExtra)for(const attr of jointAttrs.slice(1)) {
          const jBuffer=buffers[attr.buffer];
          if(!jBuffer)continue;
          for(let k=0;k<4;k++)if(attr.type===7?v.getUint16(jBuffer.at+(vs+j)*jBuffer.stride+attr.offset+2*k,true):v.getUint8(jBuffer.at+(vs+j)*jBuffer.stride+attr.offset+k))extraJointEntries++;
        }
      }
      const hasNormals=present.normals, hasUV=present.uv, hasTangent=present.tangent, hasUV1=present.uv1;
      if(!ok) {warnings.push("Skipped submesh " + subIndex + " with unsupported positions.");continue;}
      if(!validWeights) {
        warnings.push("Submesh " + subIndex + " has invalid blend weights; skinning is disabled.");
        weights=null;joints=null;
      }
      if(joints) {
        const palette=palettes?.[a[2]];
        let valid=!!skeleton && !!palette;
        for(let vertex=0;vertex<vc && valid;vertex++) {
          const first=vertex*4;
          let fallback=-1;
          for(let k=first;k<first+4;k++) {
            if(weights[k]===0)continue;
            const x=joints[k], entry=palette[x/3];
            // External skeletons are not available to this viewer.
            // Palette joint indices address the local G1MS joint records.
            valid=x%3===0 && !!entry && entry.joint<skeleton.joints.length;
            if(!valid)break;
            if(fallback<0)fallback=x;
          }
          // The shader fetches all four slots, including zero-weight slots.
          // Point unused slots at a verified influence before uploading.
          if(valid && fallback>=0) {
            for(let k=first;k<first+4;k++)if(weights[k]===0)joints[k]=fallback;
          } else if(valid)valid=false;
        }
        if(!valid) {warnings.push("Submesh " + subIndex + " has unverified blend indices or an unavailable palette.");weights=null;joints=null;}
      }
      // D3D strip topologies use an all-ones index as the strip-cut marker
      // (0xFFFF / 0xFFFFFFFF for the 16- and 32-bit index formats D3D11
      // defines); it is not a vertex, so it must not poison the range check
      // below. There is no D3D 8-bit index format and no G1M evidence for an
      // 8-bit cut, so a 1-byte index of 255 stays an ordinary vertex.
      const stripCut=primitive===3||ib.bytes===1?null:(ib.bytes===2?0xFFFF:0xFFFFFFFF);
      const raw=new Uint32Array(ic);let min=Infinity,max=-Infinity;
      for(let j=0;j<ic;j++) {
        const at=ib.at+(is+j)*ib.bytes;
        const x=ib.bytes===1?v.getUint8(at):ib.bytes===2?v.getUint16(at,true):v.getUint32(at,true);
        raw[j]=x;
        if(x!==stripCut){min=Math.min(min,x);max=Math.max(max,x);}
      }
      // G1M submesh indices normally address the sliced vertex buffer.
      const base=max<vc?0:min>=vs && max<vs+vc?vs:-1;
      if(base<0) {warnings.push("Skipped submesh " + subIndex + " with out-of-range indices.");continue;}
      if(base)warnings.push("Submesh " + subIndex + " used the absolute-index fallback.");
      const triangles=new Uint32Array(maxFaces);let written=0;
      // D3D11 flat-shades with the leading vertex of each primitive. A strip's
      // leading vertex is its oldest one, which is the second element of the
      // GL winding order for odd triangles; keep that position per triangle so
      // the renderer can rotate correctly after this expansion (provoking.js).
      // Lists have no such ambiguity, so their leading array stays null.
      const leading=new Uint8Array(maxFaces/3);let leadingWritten=0;
      const add=(a,b,d,lead=0)=>{a-=base;b-=base;d-=base;if(a!==b && b!==d && a!==d){triangles[written++]=a;triangles[written++]=b;triangles[written++]=d;leading[leadingWritten++]=lead;}};
      if(primitive===3) {
        if(ic%3) {warnings.push("Skipped incomplete triangle list " + subIndex + ".");continue;}
        for(let j=0;j<ic;j+=3)add(raw[j],raw[j+1],raw[j+2]);
      } else {
        // A cut restarts the strip: drop the marker and reset the winding
        // parity, so the first triangle after it is an even triangle again
        // (leading vertex = first).
        let prev2=-1,prev1=-1,taken=0;
        for(let j=0;j<ic;j++) {
          const x=raw[j];
          if(x===stripCut){prev2=prev1=-1;taken=0;continue;}
          if(taken>=2) { if(taken&1)add(prev1,prev2,x,1); else add(prev2,prev1,x,0); }
          prev2=prev1;prev1=x;taken++;
        }
      }
      const faces=triangles.subarray(0,written);
      if(!hasNormals) computeNormals(positions,faces,normals);
      if(faces.length) {
        const meshType=meshTypeOf.get(i)??0;
        const record={index:subIndex,sourceIndex:i,positions,normals,uvs,tangents,hasTangent,uvs1,hasUV1,indices:faces,
          leading:primitive===3?null:leading.subarray(0,leadingWritten),hasUV,material:a[6],
          paletteIndex:a[2],meshType,externalID:externalIDOf.get(i)??null,
          ignoredJointLayers:jointOnlyExtra?jointAttrs.length-1:0,ignoredJointEntries:extraJointEntries,
          cloth:meshType===1?readClothStreams(v,buffers,attrs,vs,vc):null,
          skin:weights||joints?{weights,joints}:null};
        // Cloth solver meshes are not drawable geometry (see the mesh-kind note
        // above); they stay parsed and listed but never enter the model mesh.
        if(record.meshType===1)clothSubmeshes.push(record); else submeshes.push(record);
      }
    }
  }
  if(ignoredBindings)warnings.push(ignoredBindings+" submesh material binding"+(ignoredBindings===1?" was":"s were")+" out of range and ignored.");
  if(!submeshes.length && !clothSubmeshes.length) throw new Error("No supported static geometry found.");
  return {kind:"model",version:tag(v,4).split("").reverse().join(""),submeshes,clothSubmeshes,chunkNames,warnings,skeleton,palettes,materials,textureStages,materialCount,materialParams,coll,nuno,inverseBinds,
    materialBindings:materialBindings.length?materialBindings:null,meshGroups:meshGroups?.length?meshGroups:null};
}

export function computeNormals(positions,indices,normals=new Float32Array(positions.length)) {
  normals.fill(0);
  for(let i=0;i<indices.length;i+=3) {
    const a=indices[i]*3,b=indices[i+1]*3,c=indices[i+2]*3;
    const ux=positions[b]-positions[a],uy=positions[b+1]-positions[a+1],uz=positions[b+2]-positions[a+2];
    const vx=positions[c]-positions[a],vy=positions[c+1]-positions[a+1],vz=positions[c+2]-positions[a+2];
    const x=uy*vz-uz*vy,y=uz*vx-ux*vz,z=ux*vy-uy*vx;
    for(const p of [a,b,c]) {normals[p]+=x;normals[p+1]+=y;normals[p+2]+=z;}
  }
  for(let i=0;i<normals.length;i+=3) {
    const l=Math.hypot(normals[i],normals[i+1],normals[i+2])||1;
    normals[i]/=l;normals[i+1]/=l;normals[i+2]/=l;
  }
  return normals;
}


// Decoded preview allocations retained in addition to the source buffer.
// Every retained array is charged, including the optional tangent frame (4 f32
// = 16 B/vertex) and second UV (2 f32 = 8 B/vertex). Worst case is +24 B per
// vertex over the position+normal+UV streams (+75% of that base). The session
// cap (app.js MAX_SESSION) stays unchanged: over the mounted corpus the largest
// G1M costs ~35 MiB after this charge (+~5 MiB, ~7% of the cap), so no single
// file approaches it, and the charge keeps a session's counted total truthful.
export function estimateG1MPreviewBytes(model) {
  let bytes=[...(model.submeshes??[]),...(model.clothSubmeshes??[])].reduce((n,m)=>n+m.positions.byteLength+m.normals.byteLength+m.uvs.byteLength+(m.tangents?.byteLength??0)+(m.uvs1?.byteLength??0)+m.indices.byteLength,0);
  // Cloth reconstruction streams kept next to the cloth submeshes.
  for(const m of model.clothSubmeshes??[]) if(m.cloth)
    bytes+=m.cloth.controlWeights.byteLength+m.cloth.centerWeights.byteLength+
      m.cloth.controlWeights2.byteLength+m.cloth.centerWeights2.byteLength+
      m.cloth.depth.byteLength+m.cloth.indexLayers.reduce((n,layer)=>n+layer.byteLength,0);
  for(const set of model.coll?.sets??[]) {
    bytes+=128;
    for(const p of set.primitives) bytes+=256+p.matrix.byteLength+(p.world?.byteLength??0);
  }
  for(const section of model.nuno?.sections??[]) {
    bytes+=128;
    for(const sub of section.subs??[]) {
      bytes+=256+(sub.points?.length??0)*128+(sub.influences?.length??0)*96+
        (sub.distanceLimits?.length??0)*64+(sub.params?.length??0)*8;
      // The NUNO5 walk retains separate LOD descriptors and xyz arrays.
      for(const entry of sub.entries??[])
        bytes+=256+entry.lods.length*128+entry.controlPoints.length*96;
      for(const block of sub.typedBlocks??[]) bytes+=64+block.entries.length*64;
    }
  }
  return bytes;
}
