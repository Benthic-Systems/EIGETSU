// SPDX-License-Identifier: GPL-3.0-only
// Bounded, read-only decoder for little-endian PC G2A motion resources.
// Track sampling and pose resolution are shared with G1A in ./motion.js.
import {sampleTrack, samplePose, expmapRotation} from "./motion.js";
export {sampleTrack, samplePose, expmapRotation};

const MAGIC = "_A2G";
const VERSION_0400 = "0400";
const VERSION_0500 = "0500";
const START = 0x20;
const RECORD_BYTES = 32;
const MAX_BONES = 4096;
const MAX_TRACK_KEYS = 4096;
// Offsets may alias. Bound decoded work independently of the file's size.
const MAX_DECODED_TRACKS = 32768;
const MAX_DECODED_KEYS = 262144;

function viewOf(input) {
  if (input instanceof ArrayBuffer) return new DataView(input);
  if (ArrayBuffer.isView(input)) return new DataView(input.buffer, input.byteOffset, input.byteLength);
  throw new Error("Expected a binary buffer.");
}
function span(v, at, size, end = v.byteLength) {
  if (!Number.isSafeInteger(at) || !Number.isSafeInteger(size) || at < 0 ||
      size < 0 || at + size > end || end > v.byteLength) {
    throw new Error("Truncated or invalid G2A binary range.");
  }
}
function tag(v, at) {
  span(v, at, 4);
  return String.fromCharCode(...new Uint8Array(v.buffer, v.byteOffset + at, 4));
}
function u16(v, at, end) { span(v, at, 2, end); return v.getUint16(at, true); }
function u32(v, at, end) { span(v, at, 4, end); return v.getUint32(at, true); }
function f32(v, at, end) { span(v, at, 4, end); return v.getFloat32(at, true); }
const align4 = n => (n + 3) & ~3;
const signed20 = n => n & 0x80000 ? n - 0x100000 : n;

// One 32-byte curve record: four u64 rows. Row bits: exponent [60:63],
// x mantissa [40:59], y [20:39], z [0:19]; mantissas are signed 20-bit.
function unpackRecord(v, at) {
  const rows = [];
  for (let r = 0; r < 4; r++) {
    const low = u32(v, at + r * 8), high = u32(v, at + r * 8 + 4);
    const scale = 2 ** (((high >>> 28) & 0xF) - 15);
    rows.push([
      signed20((high >>> 8) & 0xFFFFF) * scale,
      signed20(((high & 0xFF) << 12) | (low >>> 20)) * scale,
      signed20(low & 0xFFFFF) * scale
    ]);
  }
  return rows;
}

// Parse one _A2G payload into bones, tracks and per-key cubic coefficients.
export function parseMotion(input) {
  const v = viewOf(input);
  span(v, 0, START);
  if (tag(v, 0) !== MAGIC) throw new Error("Expected a little-endian PC G2A motion file.");
  const version = tag(v, 4);
  if (version !== VERSION_0400 && version !== VERSION_0500) throw new Error("Unsupported G2A version " + version + ".");
  const fps = f32(v, 12);
  if (!Number.isFinite(fps) || fps <= 0) throw new Error("Invalid G2A frame rate.");
  const packed = u32(v, 16), timingBytes = u32(v, 20);
  const length = packed & 0x3FFF;
  const tableBytes = (packed >>> 18) & 0x3FFC;
  const dataStart = START + tableBytes + timingBytes;
  if (dataStart > v.byteLength) throw new Error("G2A timing table exceeds the file.");
  const recordCount = Math.floor((v.byteLength - dataStart) / RECORD_BYTES);
  const wide = version === VERSION_0500;
  const tableCount = tableBytes >>> 2;
  if (tableCount > MAX_BONES) throw new Error("G2A bone table exceeds the viewer limit.");
  const bones = [];
  let lastId = -1, wrap = 0, decodedTracks = 0, decodedKeys = 0;
  for (let i = 0; i < tableCount; i++) {
    const entry = u32(v, START + i * 4);
    const trackCount = entry & 0xF;
    let boneId = wide ? (entry >>> 4) & 0xFF : (entry >>> 4) & 0x3FF;
    const trackOffset = wide ? entry >>> 12 : entry >>> 14;
    // The 10/8-bit bone IDs wrap to the next block when they decrease.
    if (boneId < lastId) wrap++;
    lastId = boneId;
    boneId += wrap * (wide ? 256 : 1024);
    // The format rounds the directory's timing offset down to a 4-byte boundary.
    let cursor = Math.floor((START + tableBytes + trackOffset) / 4) * 4;
    decodedTracks += trackCount;
    if (decodedTracks > MAX_DECODED_TRACKS) throw new Error("G2A exceeds the viewer total track limit.");
    const tracks = [];
    for (let t = 0; t < trackCount; t++) {
      span(v, cursor, 8, dataStart);
      const channel = u16(v, cursor), keyCount = u16(v, cursor + 2), firstRecord = u32(v, cursor + 4);
      if (keyCount > MAX_TRACK_KEYS) throw new Error("G2A track exceeds the viewer key limit.");
      decodedKeys += keyCount;
      if (decodedKeys > MAX_DECODED_KEYS) throw new Error("G2A exceeds the viewer total key limit.");
      span(v, cursor + 8, keyCount * 2, dataStart);
      if (keyCount && firstRecord + keyCount > recordCount) throw new Error("G2A track references missing curve records.");
      const frames = new Uint16Array(keyCount);
      for (let k = 0; k < keyCount; k++) {
        frames[k] = u16(v, cursor + 8 + 2 * k);
        if (frames[k] > length || (k && frames[k] < frames[k - 1])) {
          throw new Error("G2A key times are outside the clip or not ordered.");
        }
      }
      cursor = align4(cursor + 8 + keyCount * 2);
      // Repeated clip-end keys have no duration. The last positive span
      // supplies the endpoint, even when several keys share the boundary.
      let terminalSegment = null;
      if (keyCount > 1 && frames[keyCount - 1] === length) {
        terminalSegment = keyCount - 2;
        while (terminalSegment >= 0 && frames[terminalSegment] === length) terminalSegment--;
      }
      tracks.push({channel, frames, firstRecord, coefs: [], terminalSegment});
    }
    bones.push({boneId, tracks});
  }
  // Validate all directory references and budgets before expanding records.
  for (const bone of bones) for (const track of bone.tracks) {
    for (let k = 0; k < track.frames.length; k++) {
      track.coefs.push(unpackRecord(v, dataStart + RECORD_BYTES * (track.firstRecord + k)));
    }
  }
  return {kind: "motion", format: "G2A", version, fps, length, bones, recordCount};
}

// Directory-only bone-ID extraction for motion discovery. Curve records are
// not read; IDs use the same wrap rule as parseMotion.
export function motionBoneIds(input) {
  const v = viewOf(input);
  span(v, 0, START);
  if (tag(v, 0) !== MAGIC) throw new Error("Expected a little-endian PC G2A motion file.");
  const version = tag(v, 4);
  if (version !== VERSION_0400 && version !== VERSION_0500) throw new Error("Unsupported G2A version " + version + ".");
  const tableBytes = (u32(v, 16) >>> 18) & 0x3FFC;
  const tableCount = tableBytes >>> 2;
  if (tableCount > MAX_BONES) throw new Error("G2A bone table exceeds the viewer limit.");
  span(v, START, tableBytes);
  const wide = version === VERSION_0500, ids = [];
  let lastId = -1, wrap = 0;
  for (let i = 0; i < tableCount; i++) {
    const entry = u32(v, START + i * 4);
    let boneId = wide ? (entry >>> 4) & 0xFF : (entry >>> 4) & 0x3FF;
    // The 10/8-bit bone IDs wrap to the next block when they decrease.
    if (boneId < lastId) wrap++;
    lastId = boneId;
    boneId += wrap * (wide ? 256 : 1024);
    ids.push(boneId);
  }
  return {format: "G2A", boneIds: ids};
}

