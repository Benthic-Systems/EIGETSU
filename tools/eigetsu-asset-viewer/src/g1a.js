// SPDX-License-Identifier: GPL-3.0-only
// Bounded, read-only decoder for little-endian PC G1A motion resources.
//
// Verified layout (664 _A1G payloads, version 2400): f32 duration in seconds at
// 0x10, u16 bone entry count at 0x30, u16 max bone ID at 0x32, then
// {u32 boneID, u32 blockOffset} directory entries at 0x34. A bone block starts
// at 0x30 + blockOffset*16 and holds a u32 opcode followed by {u32 keyCount,
// u32 dataOffset} component descriptors. Curve data starts at
// block + dataOffset*16 and uses 20 bytes per key: four f32 cubic coefficients
// then one f32 time. Coefficients are stored cubic-first [c3, c2, c1, c0].
// In 3.6M adjacent pairs, p(1) was within 1e-4 of the next constant 99.88%
// of the time. This continuity supports treating keys as segment ends and
// converting them to start keys, though it does not establish the convention.
// Key times and the duration
// are seconds; the player runs on frames, so frames are derived at 60 fps.
//
// Rotation keys are raw quaternions [x, y, z, w] that are frequently not unit
// (norm 0.67-1.20 at the 1st/99th percentile); they are normalized when
// sampled. G1A bone IDs are assumed to be the same global IDs as G2A (likely,
// unconfirmed), and whether rotation is absolute or bind-relative is unknown.
import {ROTATION, POSITION, SCALE, samplePose, normalizeQuaternion} from "./motion.js";
export {samplePose, normalizeQuaternion};

const MAGIC = "_A1G";
const VERSION = "2400";
const BLOCK_BASE = 0x30;
const DIRECTORY = 0x34;
const ENTRY_BYTES = 8;
const KEY_BYTES = 20;
const MAX_BONES = 4096;
const MAX_TRACK_KEYS = 4096;
// Shared offsets can otherwise expand a small file into unbounded curves.
const MAX_DECODED_TRACKS = 32768;
const MAX_DECODED_KEYS = 262144;
const MAX_COEFFICIENT_CELLS = 4194304;
const MAX_FRAMES = 0xFFFF;
const FPS = 60;

// Opcode channel layouts. Evidence from the 664 payloads: op 2's four
// components and op 4's first four form unit quaternions at every key (100%
// and 96% of blocks), op 6's components 0-2 stay near 1 (scale in 98% of
// blocks), its component 6 is the only near-1 middle component (rotation w),
// and components 7-9 reach large values (translation). Opcode 102 (nine
// descriptors, seen in 210 single-bone files) has no confirmed semantics and is
// skipped and counted; opcode 8 was never observed and is not claimed.
const LAYOUTS = new Map([
  [2, [{channel: ROTATION, components: 4}]],
  [4, [{channel: ROTATION, components: 4}, {channel: POSITION, components: 3}]],
  [6, [{channel: SCALE, components: 3}, {channel: ROTATION, components: 4}, {channel: POSITION, components: 3}]]
]);

function viewOf(input) {
  if (input instanceof ArrayBuffer) return new DataView(input);
  if (ArrayBuffer.isView(input)) return new DataView(input.buffer, input.byteOffset, input.byteLength);
  throw new Error("Expected a binary buffer.");
}
function span(v, at, size, end = v.byteLength) {
  if (!Number.isSafeInteger(at) || !Number.isSafeInteger(size) || at < 0 ||
      size < 0 || at + size > end || end > v.byteLength) {
    throw new Error("Truncated or invalid G1A binary range.");
  }
}
function tag(v, at) {
  span(v, at, 4);
  return String.fromCharCode(...new Uint8Array(v.buffer, v.byteOffset + at, 4));
}
function u16(v, at, end) { span(v, at, 2, end); return v.getUint16(at, true); }
function u32(v, at, end) { span(v, at, 4, end); return v.getUint32(at, true); }
function f32(v, at, end) { span(v, at, 4, end); return v.getFloat32(at, true); }

// Read one component curve: keyCount cubic keys at block + dataOffset*16, with
// all coefficient rows first and the time array after them.
function readCurve(v, block, keyCount, dataOffset, duration, length, budget) {
  if (++budget.tracks > MAX_DECODED_TRACKS) throw new Error("G1A exceeds the viewer total track limit.");
  if (keyCount === 0) return null;
  if (keyCount > MAX_TRACK_KEYS) throw new Error("G1A channel exceeds the viewer key limit.");
  budget.keys += keyCount;
  if (budget.keys > MAX_DECODED_KEYS) throw new Error("G1A exceeds the viewer total key limit.");
  const base = block + dataOffset * 16;
  span(v, base, keyCount * KEY_BYTES);
  const frames = [], rows = [], times = [];
  for (let k = 0; k < keyCount; k++) {
    const key = base + k * 16;
    const stored = [f32(v, key), f32(v, key + 4), f32(v, key + 8), f32(v, key + 12)];
    if (!stored.every(Number.isFinite)) throw new Error("G1A key has non-finite coefficients.");
    const time = f32(v, base + keyCount * 16 + k * 4);
    if (!Number.isFinite(time) || time < 0 || time > duration + 1e-4) {
      throw new Error("G1A key time is outside the motion duration.");
    }
    if (k && time < times[k - 1]) throw new Error("G1A key times are not ordered.");
    times.push(time);
    // Stored cubic-first; keep constant-first rows [c0, c1, c2, c3].
    rows.push([stored[3], stored[2], stored[1], stored[0]]);
    frames.push(Math.max(0, Math.min(length, time * FPS)));
  }
  return {frames, rows};
}

// G1A keys describe segments ending at their timestamps. Convert them to
// start-key segments for the shared sampler, then hold the final endpoint.
function extend(curve, length) {
  const frames = [0], rows = [];
  let start = 0, endpoint = curve.rows[0][0];
  for (let k = 0; k < curve.frames.length; k++) {
    const end = curve.frames[k];
    if (end <= start) continue; // Zero-time keys have no interval.
    const row = curve.rows[k];
    rows.push(row);
    frames.push(end);
    endpoint = row[0] + row[1] + row[2] + row[3];
    start = end;
  }
  if (start < length) {
    rows.push([endpoint, 0, 0, 0]);
    frames.push(length);
  }
  rows.push([endpoint, 0, 0, 0]);
  return {frames, rows};
}

// Re-express constant-first rows p(u) on [t0, t1] as q(v) on [from, to],
// q(v) = p(alpha + beta*v). A cubic restricted to a subinterval stays cubic.
function reparam(rows, t0, t1, from, to) {
  const [d, c, b, a] = rows;
  const span = t1 - t0;
  const alpha = (from - t0) / span, beta = (to - from) / span;
  return [
    ((a * alpha + b) * alpha + c) * alpha + d,
    3 * a * alpha * alpha * beta + 2 * b * alpha * beta + c * beta,
    3 * a * alpha * beta * beta + b * beta * beta,
    a * beta * beta * beta
  ];
}

// Merge component curves onto one frame grid. Each component keeps its own
// segment times, so intervals are re-parameterized exactly per component.
function buildTrack(channel, curves, length, budget) {
  if (curves.some(curve => !curve)) return null;
  const comps = curves.map(curve => extend(curve, length));
  const frames = [...new Set(comps.flatMap(comp => comp.frames))].sort((a, b) => a - b);
  budget.cells += frames.length * curves.length * 4;
  if (budget.cells > MAX_COEFFICIENT_CELLS) throw new Error("G1A exceeds the viewer expanded coefficient limit.");
  const coefs = [];
  for (let k = 0; k < frames.length - 1; k++) coefs.push([[], [], [], []]);
  comps.forEach((comp, axis) => {
    let segment = 0;
    for (let k = 0; k < frames.length - 1; k++) {
      const from = frames[k], to = frames[k + 1];
      let rows;
      if (from < comp.frames[0]) rows = [comp.rows[0][0], 0, 0, 0];
      else if (from >= comp.frames[comp.frames.length - 1]) rows = [comp.rows[comp.rows.length - 1][0], 0, 0, 0];
      else {
        while (segment < comp.frames.length - 2 && from >= comp.frames[segment + 1]) segment++;
        rows = reparam(comp.rows[segment], comp.frames[segment], comp.frames[segment + 1], from, to);
      }
      for (let r = 0; r < 4; r++) coefs[k][r][axis] = rows[r];
    }
  });
  const final = [[], [], [], []];
  comps.forEach((comp, axis) => {
    final[0][axis] = comp.rows[comp.rows.length - 1][0];
    final[1][axis] = final[2][axis] = final[3][axis] = 0;
  });
  coefs.push(final);
  return {channel, frames: Float64Array.from(frames), coefs};
}

// Parse one _A1G payload into the same track model as G2A.
export function parseG1A(input) {
  const v = viewOf(input);
  span(v, 0, DIRECTORY);
  if (tag(v, 0) !== MAGIC) throw new Error("Expected a little-endian PC G1A motion file.");
  const version = tag(v, 4);
  if (version !== VERSION) throw new Error("Unsupported G1A version " + version + ".");
  const duration = f32(v, 0x10);
  if (!Number.isFinite(duration) || duration < 0) throw new Error("Invalid G1A duration.");
  const length = duration * FPS;
  if (length > MAX_FRAMES) throw new Error("G1A duration exceeds the viewer frame limit.");
  const boneCount = u16(v, 0x30), maxBone = u16(v, 0x32);
  if (boneCount > MAX_BONES) throw new Error("G1A bone directory exceeds the viewer limit.");
  span(v, DIRECTORY, boneCount * ENTRY_BYTES);
  const bones = [];
  let skippedBlocks = 0;
  const budget = {tracks: 0, keys: 0, cells: 0};
  for (let i = 0; i < boneCount; i++) {
    const entry = DIRECTORY + i * ENTRY_BYTES;
    const boneId = u32(v, entry);
    const block = BLOCK_BASE + u32(v, entry + 4) * 16;
    span(v, block, 4);
    const opcode = u32(v, block);
    const layout = LAYOUTS.get(opcode);
    if (!layout) { skippedBlocks++; continue; }
    const tracks = [];
    let cursor = block + 4;
    for (const {channel, components} of layout) {
      const curves = [];
      for (let c = 0; c < components; c++, cursor += ENTRY_BYTES) {
        span(v, cursor, ENTRY_BYTES);
        curves.push(readCurve(v, block, u32(v, cursor), u32(v, cursor + 4), duration, length, budget));
      }
      const track = buildTrack(channel, curves, length, budget);
      if (track) tracks.push(track);
    }
    bones.push({boneId, tracks});
  }
  return {kind: "motion", format: "G1A", version, fps: FPS, length, duration, maxBone,
    bones, skippedBlocks, rotationMode: "quaternion"};
}

// Directory-only bone-ID extraction for motion discovery. Curve data is not
// read, so this stays cheap even for large files.
export function motionBoneIds(input) {
  const v = viewOf(input);
  span(v, 0, DIRECTORY);
  if (tag(v, 0) !== MAGIC) throw new Error("Expected a little-endian PC G1A motion file.");
  if (tag(v, 4) !== VERSION) throw new Error("Unsupported G1A version " + tag(v, 4) + ".");
  const boneCount = u16(v, 0x30);
  if (boneCount > MAX_BONES) throw new Error("G1A bone directory exceeds the viewer limit.");
  span(v, DIRECTORY, boneCount * ENTRY_BYTES);
  const ids = [];
  for (let i = 0; i < boneCount; i++) {
    const boneId = u32(v, DIRECTORY + i * ENTRY_BYTES);
    if (Number.isInteger(boneId) && boneId >= 0) ids.push(boneId);
  }
  return {format: "G1A", boneIds: ids};
}
