// SPDX-License-Identifier: GPL-3.0-only
// Dependency-free PNG encoder for decoded RGBA textures. The IDAT stream uses
// stored (uncompressed) deflate blocks so the same code runs in Node tests and
// in the browser without a compression library.

const MAX_PIXELS = 16 * 1024 * 1024;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes) {
  let a = 1, b = 0;
  for (let i = 0; i < bytes.length; i++) {
    a = (a + bytes[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function chunk(type, data) {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

// zlib stream with stored deflate blocks (each at most 65,535 bytes).
function storedZlib(bytes) {
  const blocks = Math.max(1, Math.ceil(bytes.length / 65535));
  const out = new Uint8Array(2 + blocks * 5 + bytes.length + 4);
  out[0] = 0x78; out[1] = 0x01;
  let at = 2;
  for (let i = 0; i < blocks; i++) {
    const start = i * 65535, length = Math.min(65535, bytes.length - start);
    out[at++] = i === blocks - 1 ? 1 : 0;
    out[at++] = length & 255; out[at++] = length >>> 8;
    out[at++] = ~length & 255; out[at++] = (~length >>> 8) & 255;
    out.set(bytes.subarray(start, start + length), at); at += length;
  }
  const adler = adler32(bytes);
  out[at++] = adler >>> 24; out[at++] = (adler >>> 16) & 255;
  out[at++] = (adler >>> 8) & 255; out[at++] = adler & 255;
  return out.subarray(0, at);
}

// Encode 8-bit RGBA pixels as a truecolour-with-alpha PNG.
export function encodePNG(rgba, width, height) {
  if (!ArrayBuffer.isView(rgba) || rgba.BYTES_PER_ELEMENT !== 1) {
    throw new Error("PNG input must be RGBA bytes.");
  }
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0) {
    throw new Error("PNG dimensions must be positive integers.");
  }
  if (width * height > MAX_PIXELS) throw new Error("PNG dimensions exceed the encoder limit.");
  if (rgba.length !== width * height * 4) {
    throw new Error("PNG input must hold width \u00d7 height RGBA pixels.");
  }
  const pixels = new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength);
  const stride = width * 4 + 1;
  const raw = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    raw.set(pixels.subarray(y * width * 4, (y + 1) * width * 4), y * stride + 1);
  }
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width); view.setUint32(4, height);
  header[8] = 8; header[9] = 6; header[10] = 0; header[11] = 0; header[12] = 0;
  const signature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const chunks = [chunk("IHDR", header), chunk("IDAT", storedZlib(raw)), chunk("IEND", new Uint8Array(0))];
  const out = new Uint8Array(signature.length + chunks.reduce((n, c) => n + c.length, 0));
  out.set(signature);
  let at = signature.length;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}
