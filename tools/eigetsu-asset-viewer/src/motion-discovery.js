// SPDX-License-Identifier: GPL-3.0-only
// Motion discovery helpers: directory-only bone-ID extraction and a clearly
// heuristic overlap score against a skeleton's global bone-ID set. Nothing
// here decodes curves, loads motions or applies poses.
import {motionBoneIds as motionBoneIdsFromG1A} from "./g1a.js";
import {motionBoneIds as motionBoneIdsFromG2A} from "./g2a.js";

function magicOf(input) {
  let bytes;
  if (input instanceof ArrayBuffer) bytes = new Uint8Array(input, 0, Math.min(4, input.byteLength));
  else if (ArrayBuffer.isView(input)) bytes = new Uint8Array(input.buffer, input.byteOffset, Math.min(4, input.byteLength));
  else throw new Error("Expected a binary buffer.");
  if (bytes.length < 4) throw new Error("Unsupported motion container (expected G2A or G1A).");
  return String.fromCharCode(...bytes);
}

// Select the directory-only extractor by container magic.
export function extractMotionBoneIds(input) {
  const magic = magicOf(input);
  if (magic === "_A1G") return motionBoneIdsFromG1A(input);
  if (magic === "_A2G") return motionBoneIdsFromG2A(input);
  throw new Error("Unsupported motion container (expected G2A or G1A).");
}

// Global bone IDs the skeleton can actually pose: mapping[global] is a local
// joint index in range, and 0xFFFF marks an unmapped global ID.
export function skeletonGlobalBoneIds(skeleton) {
  const out = new Set();
  const mapping = skeleton?.mapping;
  const jointCount = skeleton?.joints?.length ?? 0;
  if (!mapping?.length) return out;
  for (let global = 0; global < mapping.length; global++) {
    const local = mapping[global];
    if (local === 0xFFFF) continue;
    if (!Number.isInteger(local) || local < 0 || local >= jointCount) continue;
    out.add(global);
  }
  return out;
}

// Heuristic only: a shared global bone ID does not prove the motion belongs to
// this model. The primary score is the fraction of the motion's bones that the
// skeleton can pose; skeletonCoverage and jaccard are diagnostic fields.
export function heuristicBoneOverlap(motionBoneIds, skeletonBoneIds) {
  const motionSet = new Set((motionBoneIds ?? []).filter(Number.isInteger));
  const skeletonSet = skeletonBoneIds instanceof Set
    ? skeletonBoneIds : new Set(skeletonBoneIds ?? []);
  let matched = 0;
  for (const id of motionSet) if (skeletonSet.has(id)) matched++;
  const union = new Set([...motionSet, ...skeletonSet]).size;
  return {
    matched,
    motionBoneCount: motionSet.size,
    skeletonBoneCount: skeletonSet.size,
    motionCoverage: motionSet.size ? matched / motionSet.size : 0,
    skeletonCoverage: skeletonSet.size ? matched / skeletonSet.size : 0,
    jaccard: union ? matched / union : 0,
    score: motionSet.size ? matched / motionSet.size : 0
  };
}
