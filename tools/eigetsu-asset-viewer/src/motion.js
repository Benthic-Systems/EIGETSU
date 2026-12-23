// SPDX-License-Identifier: GPL-3.0-only
// Shared motion track model for the G2A and G1A decoders: cubic segment
// sampling and G1MS pose resolution. Containers, timing units and rotation
// encodings stay in the format modules.
import {computeWorlds} from "./skeleton.js";
export const ROTATION = 0, POSITION = 1, SCALE = 2;
// A camera track is not a skeletal channel. It carries the nine G1A opcode-102
// components (eye xyz, at xyz, roll, fov, aperture) as one multi-axis track, so
// the shared cubic sampler can evaluate it like any other track.
export const CAMERA = 3;
export const CAMERA_CHANNELS = 9;
export const CAMERA_CHANNEL_NAMES = ["eye x", "eye y", "eye z", "at x", "at y", "at z", "roll", "fov", "aperture"];

// Conservatively account for decoded arrays as well as the source file.
// Aliased binary offsets can expand into independent curves in memory.
function estimateTrackBytes(track) {
  const frames = track.frames;
  let bytes = 192 + (frames?.byteLength ?? (frames?.length ?? 0) * 8);
  for (const key of track.coefs ?? []) {
    bytes += 64;
    for (const row of key) bytes += 64 + row.length * 8;
  }
  return bytes;
}

export function estimateMotionBytes(motion, fileBytes = 0) {
  let bytes = fileBytes + 256;
  for (const bone of motion?.bones ?? []) {
    bytes += 128;
    for (const track of bone.tracks ?? []) bytes += estimateTrackBytes(track);
  }
  // Camera tracks hold the same expanded coefficient arrays as skeletal ones.
  for (const track of motion?.cameraTracks ?? []) bytes += 128 + estimateTrackBytes(track);
  // Opaque G1A blocks retain decoded raw keys too, so the session budget must
  // see them even though they never become skeletal tracks.
  for (const block of motion?.unknownBlocks ?? []) {
    bytes += 128;
    for (const component of block.components ?? []) {
      bytes += 128 + (component.times?.length ?? 0) * 8;
      for (const row of component.keys ?? []) bytes += 64 + (row?.length ?? 0) * (64 + 8);
    }
  }
  return bytes;
}

// Evaluate one key's cubic at t in [0, 1]. Rows are constant-first
// [c0, c1, c2, c3], each row holding one value per component.
export function sampleCubic(rows, t) {
  const out = new Array(rows[0].length);
  for (let axis = 0; axis < out.length; axis++) {
    out[axis] = ((rows[3][axis] * t + rows[2][axis]) * t + rows[1][axis]) * t + rows[0][axis];
  }
  return out;
}

// Segment index and normalized parameter for a frame. Both decoders expose
// start-key segments on this shared grid, ending at the next key or clip end.
export function segmentAt(frames, clipLength, frame) {
  const length = Number.isFinite(clipLength) && clipLength >= 0 ? clipLength : frames[frames.length - 1];
  const at = Number.isFinite(frame) ? frame : 0;
  if (at < frames[0]) return {seg: 0, t: 0};
  if (at >= length) return {seg: frames.length - 1, t: 1};
  // Find the last key at or before the requested frame.
  let lo = 0, hi = frames.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (frames[mid] <= at) lo = mid + 1;
    else hi = mid;
  }
  const seg = Math.max(0, lo - 1);
  const next = seg + 1 < frames.length ? frames[seg + 1] : length;
  const span = next - frames[seg];
  return {seg, t: span > 0 ? (at - frames[seg]) / span : 0};
}

// Evaluate one track at a frame, clamped to the clip.
export function sampleTrack(track, clipLength, frame) {
  const frames = track?.frames;
  if (!frames?.length) return [0, 0, 0];
  // A single G2A key is constant. A key at the clip end is a boundary
  // for the preceding segment and has no segment of its own.
  if (frames.length === 1) return track.coefs?.[0] ? sampleCubic(track.coefs[0], 0) : [0, 0, 0];
  if (track.terminalSegment != null && Number.isFinite(frame) && frame >= clipLength) {
    return track.terminalSegment < 0
      ? sampleCubic(track.coefs[0], 0)
      : sampleCubic(track.coefs[track.terminalSegment], 1);
  }
  const {seg, t} = segmentAt(frames, clipLength, frame);
  const coefs = track.coefs?.[seg];
  if (!coefs) return [0, 0, 0];
  return sampleCubic(coefs, t);
}

// Up vector for an authored camera: the reference up (0, 1, 0) rotated about
// the view axis (eye - at) by roll radians (right-handed Rodrigues rotation).
// The up axis is assumed to be the G1M Y-up convention - it is not verified for
// camera data - and roll's sign convention is likewise unconfirmed. A
// degenerate view axis or a non-finite roll keeps the reference up.
export function cameraUp(eye, at, roll) {
  const axis = [eye[0] - at[0], eye[1] - at[1], eye[2] - at[2]];
  const length = Math.hypot(...axis);
  if (!(length > 1e-8) || !Number.isFinite(roll)) return [0, 1, 0];
  const k = axis.map(x => x / length);
  const cos = Math.cos(roll), sin = Math.sin(roll), along = k[1];
  // Rodrigues for v = (0, 1, 0): v cos + (k x v) sin + k (k.v) (1 - cos),
  // with k x v = (-k[2], 0, k[0]).
  const cross = [-k[2], 0, k[0]];
  const up = [0, 1, 2].map(i => (i === 1 ? cos : 0) + cross[i] * sin + k[i] * along * (1 - cos));
  const norm = Math.hypot(...up);
  return norm > 1e-8 ? up.map(x => x / norm) : [0, 1, 0];
}

// Sample a camera track into a viewport camera state. fov stays in radians
// (the unit stored in the file); the renderer applies it only inside the
// reference viewer's 0.05-3 rad guard. aperture is informational. Eye and at
// are world-space points in the file's units; the caller normalizes them into
// display space together with the model.
export function sampleCameraTrack(track, clipLength, frame) {
  if (!track) return null;
  const value = sampleTrack(track, clipLength, frame);
  if (!Array.isArray(value) || value.length < CAMERA_CHANNELS) return null;
  if (!value.every(Number.isFinite)) throw new Error("Camera track produced a non-finite sample.");
  const eye = value.slice(0, 3), at = value.slice(3, 6);
  return {eye, at, roll: value[6], fov: value[7], aperture: value[8], up: cameraUp(eye, at, value[6])};
}

// Rotation vector (axis * angle) -> unit quaternion [x, y, z, w]. G2A encodes
// rotation as an exponential map.
export function expmapRotation(vector) {
  if (!vector || vector.length < 3 || !Number.isFinite(vector[0]) ||
      !Number.isFinite(vector[1]) || !Number.isFinite(vector[2])) {
    throw new Error("Rotation vector must have three finite components.");
  }
  const [x, y, z] = vector;
  const angle = Math.hypot(x, y, z);
  if (angle < 1e-6) return [x * 0.5, y * 0.5, z * 0.5, 1];
  const factor = Math.sin(angle / 2) / angle;
  return [x * factor, y * factor, z * factor, Math.cos(angle / 2)];
}

// Quaternion -> unit quaternion [x, y, z, w]. G1A keys are raw, non-unit
// quaternions; a zero quaternion falls back to the identity.
export function normalizeQuaternion(value) {
  const x = value?.[0] ?? 0, y = value?.[1] ?? 0, z = value?.[2] ?? 0, w = value?.[3] ?? 0;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) || !Number.isFinite(w)) {
    throw new Error("Quaternion must have finite components.");
  }
  const norm = Math.hypot(x, y, z, w);
  return norm > 1e-8 ? [x / norm, y / norm, z / norm, w / norm] : [0, 0, 0, 1];
}

// Sample both clips at the same elapsed time, holding the target at its end.
export function blendFrame(frame, primaryFps, targetFps, targetLength) {
  if (!Number.isFinite(frame) || !Number.isFinite(primaryFps) || primaryFps <= 0 ||
      !Number.isFinite(targetFps) || targetFps <= 0 ||
      !Number.isFinite(targetLength) || targetLength < 0) return 0;
  return Math.max(0, Math.min(targetLength, frame * targetFps / primaryFps));
}

// Clear stale blend state when either selection is invalid or a new clip loads.
export function reconcileBlendSelection(primaryIndex, blendIndex, weight, motionCount, reset = false) {
  const valid = index => Number.isInteger(index) && index >= 0 && index < motionCount;
  if (reset || !valid(primaryIndex) || !valid(blendIndex) || primaryIndex === blendIndex)
    return {selection: -1, weight: 0};
  return {selection: blendIndex, weight: Number.isFinite(weight) ? Math.max(0, Math.min(1, weight)) : 0};
}

// Shortest-arc quaternion interpolation. Both inputs are expected to be
// unit quaternions [x, y, z, w]; the result is normalized.
export function slerpRotation(a, b, t) {
  let x = b[0], y = b[1], z = b[2], w = b[3];
  let dot = a[0] * x + a[1] * y + a[2] * z + a[3] * w;
  if (dot < 0) { x = -x; y = -y; z = -z; w = -w; dot = -dot; }
  if (dot > 0.9995) {
    return normalizeQuaternion([a[0] + (x - a[0]) * t, a[1] + (y - a[1]) * t,
      a[2] + (z - a[2]) * t, a[3] + (w - a[3]) * t]);
  }
  const theta = Math.acos(Math.min(1, dot)), sin = Math.sin(theta);
  const first = Math.sin((1 - t) * theta) / sin, second = Math.sin(t * theta) / sin;
  return normalizeQuaternion([a[0] * first + x * second, a[1] * first + y * second,
    a[2] * first + z * second, a[3] * first + w * second]);
}

const lerpVector = (a, b, t) => a.map((value, axis) => value + ((b[axis] ?? value) - value) * t);

// Blend two poses sampled from the same skeleton. Weight 0 keeps the first
// pose and 1 the second. A bone absent from one pose blends toward its base
// entry - the skeleton's bind TRS when supplied, otherwise identity - so
// cross-fading to a motion that does not animate a bone fades it back to the
// bind pose instead of collapsing it to the parent origin.
export function blendPoses(first, second, weight, base = null) {
  const n = Number(weight);
  const t = Number.isNaN(n) ? 0 : Math.max(0, Math.min(1, n === Infinity ? 1 : n));
  const out = new Map();
  const keys = new Set([...(first?.keys() ?? []), ...(second?.keys() ?? [])]);
  for (const key of keys) {
    const a = first?.get(key) ?? {}, b = second?.get(key) ?? {}, bind = base?.get(key) ?? {};
    const entry = {};
    if (a.rotation || b.rotation) entry.rotation = slerpRotation(a.rotation ?? bind.rotation ?? [0, 0, 0, 1], b.rotation ?? bind.rotation ?? [0, 0, 0, 1], t);
    if (a.translation || b.translation) entry.translation = lerpVector(a.translation ?? bind.translation ?? [0, 0, 0], b.translation ?? bind.translation ?? [0, 0, 0], t);
    if (a.scale || b.scale) entry.scale = lerpVector(a.scale ?? bind.scale ?? [1, 1, 1], b.scale ?? bind.scale ?? [1, 1, 1], t);
    out.set(key, entry);
  }
  return out;
}

// Diagnostic fit between a sampled motion and a skeleton's bind pose.
// Position tracks carry local bone translations, so a motion authored for the
// same rig stays near the skeleton's bind translations. A motion from another
// rig can still share global bone IDs - the overlap score is only a heuristic -
// while its translations sit orders of magnitude away. The median is judged
// against twice the bind world extent, so individual root or prop offsets do
// not trip it. This is a report, never a hard gate.
export function motionBindFit(motion, skeleton, frame) {
  const mapping = skeleton?.mapping, joints = skeleton?.joints;
  if (!motion?.bones || !mapping?.length || !joints?.length) return null;
  const deviations = [];
  for (const bone of motion.bones) {
    const global = bone.boneId;
    if (!Number.isInteger(global) || global < 0 || global >= mapping.length) continue;
    const local = mapping[global];
    if (local === 0xFFFF || !Number.isInteger(local) || local < 0 || local >= joints.length) continue;
    for (const track of bone.tracks) {
      if (track.channel !== POSITION) continue;
      const value = sampleTrack(track, motion.length, frame);
      if (!value.every(Number.isFinite)) continue;
      const bind = joints[local].translation;
      deviations.push(Math.hypot(value[0] - bind[0], value[1] - bind[1], value[2] - bind[2]));
    }
  }
  if (!deviations.length) return null;
  deviations.sort((a, b) => a - b);
  const medianDeviation = deviations[Math.floor(deviations.length / 2)];
  let extent = 0;
  for (const world of computeWorlds(joints))
    extent = Math.max(extent, Math.hypot(world[12], world[13], world[14]));
  const limit = Math.max(1, extent * 2);
  // Too few samples cannot separate a real mismatch from a prop offset.
  return {samples: deviations.length, medianDeviation, extent, limit,
    likelyForeign: deviations.length >= 8 && medianDeviation > limit};
}

// Resolve a motion onto a G1MS skeleton: global bone IDs index the
// global-to-local mapping, and 0xFFFF (or an out-of-range ID) is skipped.
// motion.rotationMode "quaternion" selects G1A's normalized quaternions;
// anything else uses G2A's exponential map.
export function samplePose(motion, skeleton, frame) {
  if (!motion?.bones) throw new Error("Expected a parsed motion.");
  const mapping = skeleton?.mapping, jointCount = skeleton?.joints?.length;
  const pose = new Map();
  if (!mapping?.length) return pose;
  for (const bone of motion.bones) {
    const global = bone.boneId;
    if (!Number.isInteger(global) || global < 0 || global >= mapping.length) continue;
    const local = mapping[global];
    if (local === 0xFFFF || !Number.isInteger(local) || local < 0) continue;
    if (jointCount !== undefined && local >= jointCount) continue;
    for (const track of bone.tracks) {
      if (track.channel !== ROTATION && track.channel !== POSITION && track.channel !== SCALE) continue;
      const value = sampleTrack(track, motion.length, frame);
      const entry = pose.get(local) ?? {};
      if (track.channel === ROTATION) {
        // G1A and G2A rotations share the active column-vector TRS convention
        // of G1MS joint rotations, so they are used directly (no conjugation).
        entry.rotation = motion.rotationMode === "quaternion" ? normalizeQuaternion(value) : expmapRotation(value);
      }
      else if (track.channel === POSITION) entry.translation = value;
      else if (track.channel === SCALE) entry.scale = value;
      else continue;
      pose.set(local, entry);
    }
  }
  return pose;
}
