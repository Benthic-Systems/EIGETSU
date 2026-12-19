// SPDX-License-Identifier: GPL-3.0-only
// Shared motion track model for the G2A and G1A decoders: cubic segment
// sampling and G1MS pose resolution. Containers, timing units and rotation
// encodings stay in the format modules.
export const ROTATION = 0, POSITION = 1, SCALE = 2;

// Evaluate one key's cubic at t in [0, 1]. Rows are constant-first
// [c0, c1, c2, c3], each row holding one value per component.
export function sampleCubic(rows, t) {
  const out = new Array(rows[0].length);
  for (let axis = 0; axis < out.length; axis++) {
    out[axis] = ((rows[3][axis] * t + rows[2][axis]) * t + rows[1][axis]) * t + rows[0][axis];
  }
  return out;
}

// Segment index and normalized parameter for a frame. Keys bound segments in
// order: G2A stores each segment's end frame and G1A its start frame, so the
// span runs to the next key or the clip length either way.
export function segmentAt(frames, clipLength, frame) {
  const length = Number.isFinite(clipLength) && clipLength >= 0 ? clipLength : frames[frames.length - 1];
  const at = Number.isFinite(frame) ? frame : 0;
  if (at <= frames[0]) return {seg: 0, t: 0};
  if (at >= length) return {seg: frames.length - 1, t: 1};
  let seg = frames.length - 1;
  for (let i = 0; i < frames.length - 1; i++) {
    if (frames[i] <= at && at < frames[i + 1]) { seg = i; break; }
  }
  const next = seg + 1 < frames.length ? frames[seg + 1] : length;
  return {seg, t: (at - frames[seg]) / Math.max(1, next - frames[seg])};
}

// Evaluate one track at a frame, clamped to the clip.
export function sampleTrack(track, clipLength, frame) {
  const frames = track?.frames;
  if (!frames?.length) return [0, 0, 0];
  const {seg, t} = segmentAt(frames, clipLength, frame);
  const coefs = track.coefs?.[seg];
  if (!coefs) return [0, 0, 0];
  return sampleCubic(coefs, t);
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
      const value = sampleTrack(track, motion.length, frame);
      const entry = pose.get(local) ?? {};
      if (track.channel === ROTATION) entry.rotation = motion.rotationMode === "quaternion" ? normalizeQuaternion(value) : expmapRotation(value);
      else if (track.channel === POSITION) entry.translation = value;
      else if (track.channel === SCALE) entry.scale = value;
      else continue;
      pose.set(local, entry);
    }
  }
  return pose;
}
