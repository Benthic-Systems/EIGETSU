// SPDX-License-Identifier: GPL-3.0-only
// Bounded, read-only decoder for little-endian PC G1A motion resources.
//
// Verified layout (664 _A1G payloads, version 2400): u8 dataType at 0x0C
// (0 = model, 1 = camera), f32 duration in seconds at 0x10, u16 bone entry
// count at 0x30, u16 max bone ID at 0x32, then {u32 boneID, u32 blockOffset}
// directory entries at 0x34. A bone block starts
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
import {ROTATION, POSITION, SCALE, CAMERA, CAMERA_CHANNELS, samplePose, normalizeQuaternion} from "./motion.js";
export {samplePose, normalizeQuaternion};

const MAGIC = "_A1G";
const VERSION = "2400";
const DATA_TYPE = 0x0C;
const CAMERA_DATA_TYPE = 1;
const BLOCK_BASE = 0x30;
const DIRECTORY = 0x34;
const ENTRY_BYTES = 8;
const KEY_BYTES = 20;
const MAX_BONES = 4096;
const MAX_TRACK_KEYS = 4096;
// Shared offsets can otherwise expand a small file into unbounded curves.
// Decoded motion memory, not source bytes, is the real constraint. The charge
// is calibrated to retained heap - the memory the viewer keeps for the session -
// measured in Node 24 after GC (--expose-gc): 580-586 bytes per decoded key on
// the two largest corpus motions (278,619 and 274,536 keys) and 834 at worst
// with disjoint component times and ten-axis tracks. Each key is charged 896,
// the worst measurement plus about 7%. One 256 MiB budget is shared by the
// skeletal, camera and opaque decoders, so the nominal per-file bound is the
// actual one rather than three times it. It admits 299,593 keys - both corpus
// motions fit with headroom - while a runaway table still fails safely.
const MAX_DECODED_TRACKS = 32768;
const MAX_DECODED_BYTES = 256 * 1024 * 1024;
const KEY_DECODE_BYTES = 896;
const MAX_COEFFICIENT_CELLS = 4194304;
const MAX_FRAMES = 0xFFFF;
// Unknown-opcode blocks are kept opaque. The descriptor count is inferred only
// when the table is self-consistent, so a bogus table cannot expand forever.
const MAX_OPAQUE_DESCRIPTORS = 64;
const FPS = 60;

// Opcode channel layouts. Evidence from the 664 payloads: op 2's four
// components and op 4's first four form unit quaternions at every key (100%
// and 96% of blocks), op 6's components 0-2 stay near 1 (scale in 98% of
// blocks), its component 6 is the only near-1 middle component (rotation w),
// and components 7-9 reach large values (translation). Opcode 102 (nine
// descriptors, seen in 210 single-bone files) is a camera block when the
// payload's dataType byte is 1 (camera): its nine components are eye xyz,
// at xyz, roll, fov and aperture (see readCameraTrack). In a dataType-0 payload
// it stays opaque (see readOpaqueBlock) and is never mapped to a skeletal
// channel; opcode 8 was never observed and is not claimed.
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
  budget.bytes += keyCount * KEY_DECODE_BYTES;
  if (budget.bytes > MAX_DECODED_BYTES) throw new Error("G1A exceeds the viewer decoded-byte budget.");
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

// Unknown-opcode blocks carry no confirmed semantics, so they are never
// mapped to a skeletal channel. The descriptor count is inferred only when it
// is self-consistent: every descriptor is in range and the 16-byte-aligned end
// of the table does not pass the first curve data offset. This reproduces the
// observed opcode 102 layout (9 descriptors, first data offset 80 = 4+9*8
// rounded to 16) without assuming it.
function inferOpaqueDescriptors(v, block, end) {
  const limit = Math.min(MAX_OPAQUE_DESCRIPTORS, Math.floor((end - block - 4) / ENTRY_BYTES));
  const descriptors = [];
  let minData = Infinity, best = null;
  for (let n = 1; n <= limit; n++) {
    const at = block + 4 + (n - 1) * ENTRY_BYTES;
    const keyCount = u32(v, at, end);
    const dataOffset = u32(v, at + 4, end);
    if (keyCount > 0) {
      const dataAt = block + dataOffset * 16;
      if (dataAt > end) break;
      if (dataAt < minData) minData = dataAt;
    }
    descriptors.push({keyCount, dataOffset});
    if (minData !== Infinity && block + Math.ceil((4 + n * ENTRY_BYTES) / 16) * 16 <= minData) best = n;
  }
  return best === null ? null : descriptors.slice(0, best);
}

// Decode raw curves only when the inferred table is bounds-checked inside the
// block and the shared G1A key layout (four f32 coefficients then the time
// array) stays consistent: finite values, ordered times within the duration.
// Failure keeps the opaque record without curves; nothing is guessed.
function readOpaqueComponents(v, block, end, descriptors, duration, budget) {
  const components = [];
  for (const {keyCount, dataOffset} of descriptors) {
    if (keyCount === 0) { components.push({keyCount: 0, times: [], keys: []}); continue; }
    if (keyCount > MAX_TRACK_KEYS) return null;
    // Charge every attempted curve, including rejected curves, to the same
    // file budget as mapped and camera tracks. This bounds repeated malformed
    // aliases without a second per-category allowance.
    if (keyCount * KEY_DECODE_BYTES > MAX_DECODED_BYTES - budget.bytes) return null;
    budget.bytes += keyCount * KEY_DECODE_BYTES;
    const base = block + dataOffset * 16;
    if (keyCount * KEY_BYTES > end - base) return null;
    const times = [], keys = [];
    for (let k = 0; k < keyCount; k++) {
      const at = base + k * 16;
      const row = [f32(v, at, end), f32(v, at + 4, end), f32(v, at + 8, end), f32(v, at + 12, end)];
      if (!row.every(Number.isFinite)) return null;
      const time = f32(v, base + keyCount * 16 + k * 4, end);
      if (!Number.isFinite(time) || time < 0 || time > duration + 1e-4 || (k && time < times[k - 1])) return null;
      times.push(time); keys.push(row);
    }
    components.push({keyCount, times, keys});
  }
  return components;
}

// Preserve an unmapped bone block as an opaque record. `end` is the next block
// start or the payload end, so byteLength is an established upper bound rather
// than a guessed block size.
function readOpaqueBlock(v, block, end, boneId, opcode, duration, budget) {
  const record = {boneId, opcode, offset: block, byteLength: end - block, descriptorCount: null, components: null};
  const descriptors = inferOpaqueDescriptors(v, block, end);
  if (!descriptors) return record;
  record.descriptorCount = descriptors.length;
  record.components = readOpaqueComponents(v, block, end, descriptors, duration, budget);
  return record;
}

// A camera block is the nine-descriptor opcode-102 block in a dataType-1
// payload. Components follow the reference camera model: eye xyz (0-2),
// at xyz (3-5), roll (6), fov in radians (7), aperture (8). Eye and at are
// world-space points in the file's units, assumed to share the G1M Y-up
// convention (unverified); aperture is informational. The curve layout is the
// shared G1A one - cubic-first coefficients over the segment ending at each key
// time - so readCurve and buildTrack are reused unchanged: interpolation is
// exact at keys (C0) while the source curves are only approximately C1.
// A structural failure returns null and the caller keeps the block opaque, so
// a corrupt camera block cannot break model tracks in the same file.
function readCameraTrack(v, block, end, boneId, duration, length, budget) {
  const tableEnd = block + 4 + CAMERA_CHANNELS * ENTRY_BYTES;
  if (tableEnd > end) return null;
  const dataStart = block + Math.ceil((tableEnd - block) / 16) * 16;
  const curves = [];
  try {
    for (let c = 0; c < CAMERA_CHANNELS; c++) {
      const at = block + 4 + c * ENTRY_BYTES;
      const keyCount = u32(v, at, end), dataOffset = u32(v, at + 4, end);
      const base = block + dataOffset * 16;
      // Every camera channel must exist, and its curve must follow the
      // descriptor table while staying inside this block's extent.
      if (keyCount === 0 || base < dataStart || keyCount * KEY_BYTES > end - base) return null;
      curves.push(readCurve(v, block, keyCount, dataOffset, duration, length, budget));
    }
    const track = buildTrack(CAMERA, curves, length, budget);
    if (!track) return null;
    track.boneId = boneId;
    track.channels = CAMERA_CHANNELS;
    track.componentKeyCounts = curves.map(curve => curve.frames.length);
    track.keyCount = track.componentKeyCounts.reduce((sum, count) => sum + count, 0);
    return track;
  } catch {
    return null;
  }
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
  // Component keys before merging: the per-track key count the file declares.
  const keyCount = curves.reduce((sum, curve) => sum + curve.frames.length, 0);
  return {channel, frames: Float64Array.from(frames), coefs, keyCount};
}

// Parse one _A1G payload into the same track model as G2A.
export function parseG1A(input) {
  const v = viewOf(input);
  span(v, 0, DIRECTORY);
  if (tag(v, 0) !== MAGIC) throw new Error("Expected a little-endian PC G1A motion file.");
  const version = tag(v, 4);
  if (version !== VERSION) throw new Error("Unsupported G1A version " + version + ".");
  const dataType = v.getUint8(DATA_TYPE);
  const duration = f32(v, 0x10);
  if (!Number.isFinite(duration) || duration < 0) throw new Error("Invalid G1A duration.");
  const length = duration * FPS;
  if (length > MAX_FRAMES) throw new Error("G1A duration exceeds the viewer frame limit.");
  const boneCount = u16(v, 0x30), maxBone = u16(v, 0x32);
  if (boneCount > MAX_BONES) throw new Error("G1A bone directory exceeds the viewer limit.");
  span(v, DIRECTORY, boneCount * ENTRY_BYTES);
  const entries = [];
  for (let i = 0; i < boneCount; i++) {
    const entry = DIRECTORY + i * ENTRY_BYTES;
    const boneId = u32(v, entry);
    const block = BLOCK_BASE + u32(v, entry + 4) * 16;
    span(v, block, 4);
    entries.push({boneId, block});
  }
  // A block's extent is bounded by the next block start, or the payload end.
  const starts = [...new Set(entries.map(entry => entry.block))].sort((a, b) => a - b);
  const blockEnds = new Map(starts.map((start, i) => [start, i + 1 < starts.length ? starts[i + 1] : v.byteLength]));
  const bones = [];
  const cameraTracks = [];
  const unknownBlocks = [];
  let skippedBlocks = 0;
  // One byte budget is shared by every decoder in the file: skeletal tracks,
  // camera tracks and opaque raw keys all charge the same cumulative total.
  const budget = {tracks: 0, cells: 0, bytes: 0};
  // Skeletal blocks decode first so a malformed camera or opaque region
  // cannot starve them of the shared budget. Within each category the entries
  // keep directory order, so the output is unchanged by the two passes.
  for (const {boneId, block} of entries) {
    const opcode = u32(v, block);
    const layout = LAYOUTS.get(opcode);
    if (!layout) continue;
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
  // Camera attempts and opaque raw keys share what the skeletal pass left.
  for (const {boneId, block} of entries) {
    const opcode = u32(v, block);
    if (LAYOUTS.has(opcode)) continue;
    if (dataType === CAMERA_DATA_TYPE && opcode === 102) {
      const track = readCameraTrack(v, block, blockEnds.get(block), boneId, duration, length, budget);
      if (track) { cameraTracks.push(track); continue; }
    }
    skippedBlocks++;
    unknownBlocks.push(readOpaqueBlock(v, block, blockEnds.get(block), boneId, opcode, duration, budget));
  }
  return {kind: "motion", format: "G1A", version, fps: FPS, length, duration, maxBone,
    bones, cameraTracks, skippedBlocks, unknownBlocks, rotationMode: "quaternion"};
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
