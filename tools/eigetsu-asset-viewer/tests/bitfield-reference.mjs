// SPDX-License-Identifier: GPL-3.0-only
// Independent reference model of the D3D bitfield semantics, shared by the
// unit test (which compares it with a transcription of the shipped GLSL
// polyfills) and the browser test (which compares it with the polyfills
// executed in WebGL 2). Written with BigInt/loops rather than the 32-bit
// shift/mask tricks of the polyfills so that the two are not copies of one
// another.

// Values chosen for their bit patterns: empty, single low/high bits, sign
// boundaries, alternating bits, byte boundaries and arbitrary constants.
export const BITFIELD_VALUES = [
  0x00000000, 0x00000001, 0x00000002, 0x00000003, 0x00000004, 0x00000008,
  0x0000ffff, 0x00010000, 0x12345678, 0x55555555, 0x7fffffff, 0x80000000,
  0x9abcdef0, 0xaaaaaaaa, 0xdeadbeef, 0xfffffffe, 0xffffffff
].map(value => value >>> 0);

export const BITFIELD_OFFSETS = [-2, -1, 0, 1, 7, 8, 15, 16, 30, 31, 32, 33, 64];
export const BITFIELD_WIDTHS = [-2, -1, 0, 1, 7, 8, 15, 16, 30, 31, 32, 33, 64];

// SM5 uses the low five bits of both operands (including negative inputs).
// Bits extending beyond the word are discarded.
function clampRange(offset, bits) {
  const start = offset & 31;
  const width = Math.min(bits & 31, 32 - start);
  return {start, width};
}

export function referenceBfeU(value, offset, bits) {
  const {start, width} = clampRange(offset, bits);
  if (width === 0) return 0;
  const field = (BigInt(value >>> 0) >> BigInt(start)) & ((1n << BigInt(width)) - 1n);
  return Number(field & 0xffffffffn) >>> 0;
}

export function referenceBfeI(value, offset, bits) {
  const {start, width} = clampRange(offset, bits);
  if (width === 0) return 0;
  const raw = referenceBfeU(value, offset, bits);
  // Sign-extend from bit width-1 when the field is narrower than 32 bits.
  if (width === 32) return raw | 0;
  const sign = 1n << BigInt(width - 1);
  let field = BigInt(raw);
  if (field & sign) field |= ~((1n << BigInt(width)) - 1n) & 0xffffffffn;
  return Number(field & 0xffffffffn) | 0;
}

export function referenceBfi(base, insert, offset, bits) {
  const {start, width} = clampRange(offset, bits);
  if (width === 0) return base >>> 0;
  const mask = ((1n << BigInt(width)) - 1n) << BigInt(start);
  const merged = (BigInt(base >>> 0) & ~mask) | ((BigInt(insert >>> 0) << BigInt(start)) & mask);
  return Number(merged & 0xffffffffn) >>> 0;
}

export function referenceBrev(value) {
  let result = 0;
  for (let bit = 0; bit < 32; bit++) {
    if ((value >>> bit) & 1) result |= 1 << (31 - bit);
  }
  return result >>> 0;
}

export function referencePopc(value) {
  let count = 0;
  for (let bit = 0; bit < 32; bit++) count += (value >>> bit) & 1;
  return count;
}

export function referenceMsbU(value) {
  for (let bit = 31; bit >= 0; bit--) if ((value >>> bit) & 1) return bit;
  return -1;
}

export function referenceLsbU(value) {
  for (let bit = 0; bit < 32; bit++) if ((value >>> bit) & 1) return bit;
  return -1;
}

// Signed findMSB: the most significant bit that differs from the sign bit.
export function referenceMsbI(value) {
  const signed = value | 0;
  if (signed >= 0) return referenceMsbU(signed >>> 0);
  return referenceMsbU(~signed >>> 0);
}
