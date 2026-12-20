// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {extractMotionBoneIds,skeletonGlobalBoneIds,heuristicBoneOverlap} from "../src/motion-discovery.js";
import {motionBoneIds as g1aBoneIds} from "../src/g1a.js";
import {motionBoneIds as g2aBoneIds} from "../src/g2a.js";
import {folderAssetKind} from "../src/library-query.js";

// Entirely synthetic G1A/G2A directories. No game data is embedded and no
// curve data is needed: discovery reads the bone directory only.
function g1a({boneIds = [0, 7], magic = "_A1G", version = "2400", count = boneIds.length, pad = 0} = {}) {
  const out = Buffer.alloc(0x34 + count * 8 + pad);
  out.write(magic, 0); out.write(version, 4); out.writeFloatLE(1, 0x10);
  out.writeUInt16LE(count, 0x30);
  boneIds.forEach((id, i) => out.writeUInt32LE(id >>> 0, 0x34 + i * 8));
  return out;
}
function g2a({version = "0400", boneIds = [], tableBytes, timingBytes = 0} = {}) {
  const table = Buffer.alloc(boneIds.length * 4);
  boneIds.forEach((id, i) => table.writeUInt32LE((id << 4) >>> 0, i * 4));
  const bytes = tableBytes ?? table.length;
  const header = Buffer.alloc(0x20);
  header.write("_A2G"); header.write(version, 4); header.writeFloatLE(60, 12);
  header.writeUInt32LE((10 | (bytes << 18)) >>> 0, 16);
  header.writeUInt32LE(timingBytes, 20);
  return Buffer.concat([header, table]);
}

test("G1A motion discovery reads bone IDs from the directory only", () => {
  const result = g1aBoneIds(g1a({boneIds: [0, 3, 0xFFFFFFFF]}));
  assert.equal(result.format, "G1A");
  assert.deepEqual(result.boneIds, [0, 3, 0xFFFFFFFF]);
  assert.deepEqual(g1aBoneIds(g1a({boneIds: []})), {format: "G1A", boneIds: []});
  const bytes = g1a({boneIds: [5]});
  const arrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  assert.deepEqual(g1aBoneIds(arrayBuffer).boneIds, [5]);
});

test("G1A motion discovery rejects bad magic, versions, limits and truncation", () => {
  assert.throws(() => g1aBoneIds(Buffer.alloc(0)), /G1A binary range/);
  assert.throws(() => g1aBoneIds(g1a({magic: "_A2G"})), /G1A motion file/);
  assert.throws(() => g1aBoneIds(g1a({version: "0400"})), /Unsupported G1A version/);
  const oversized = g1a({boneIds: []});
  oversized.writeUInt16LE(4097, 0x30);
  assert.throws(() => g1aBoneIds(oversized), /bone directory exceeds/);
  assert.throws(() => g1aBoneIds(g1a({boneIds: [1, 2]}).subarray(0, 0x38)), /G1A binary range/);
});

test("G2A motion discovery reads and wraps bone IDs without curve records", () => {
  assert.deepEqual(g2aBoneIds(g2a({boneIds: [0, 5, 9]})), {format: "G2A", boneIds: [0, 5, 9]});
  assert.deepEqual(g2aBoneIds(g2a({boneIds: [0x3FF, 0]})).boneIds, [1023, 1024]);
  assert.deepEqual(g2aBoneIds(g2a({version: "0500", boneIds: [0xFF, 2]})).boneIds, [255, 258]);
  assert.deepEqual(g2aBoneIds(g2a({boneIds: []})), {format: "G2A", boneIds: []});
});

test("G2A motion discovery rejects bad magic, versions and truncation", () => {
  assert.throws(() => g2aBoneIds(Buffer.alloc(0)), /G2A binary range/);
  const magic = g2a({boneIds: [1]}); magic.write("G2A_");
  assert.throws(() => g2aBoneIds(magic), /G2A motion file/);
  const version = g2a({boneIds: [1]}); version.write("0300", 4);
  assert.throws(() => g2aBoneIds(version), /Unsupported G2A version/);
  assert.throws(() => g2aBoneIds(g2a({boneIds: [1], tableBytes: 8})), /G2A binary range/);
});

test("extractMotionBoneIds dispatches by container magic", () => {
  assert.equal(extractMotionBoneIds(g1a()).format, "G1A");
  assert.equal(extractMotionBoneIds(g2a()).format, "G2A");
  assert.throws(() => extractMotionBoneIds(Buffer.from("NOPE")), /Unsupported motion container/);
  assert.throws(() => extractMotionBoneIds(Buffer.alloc(2)), /Unsupported motion container/);
  assert.throws(() => extractMotionBoneIds("not bytes"), /Expected a binary buffer/);
});

test("motion extensions stay out of the model and texture asset list", () => {
  assert.equal(folderAssetKind("g1a"), null);
  assert.equal(folderAssetKind("g2a"), null);
  assert.equal(folderAssetKind("G1M"), "model");
});

test("skeleton global bone IDs keep only mapped in-range joints", () => {
  const skeleton = {joints: new Array(3), mapping: Uint16Array.of(0, 0xFFFF, 2, 5)};
  assert.deepEqual([...skeletonGlobalBoneIds(skeleton)], [0, 2]);
  assert.equal(skeletonGlobalBoneIds({joints: [], mapping: Uint16Array.of()}).size, 0);
  assert.equal(skeletonGlobalBoneIds({}).size, 0);
  assert.equal(skeletonGlobalBoneIds(null).size, 0);
});

test("heuristic bone overlap reports motion coverage and diagnostic counts", () => {
  const exact = heuristicBoneOverlap([1, 2, 3], new Set([1, 2, 3]));
  assert.deepEqual(exact, {matched: 3, motionBoneCount: 3, skeletonBoneCount: 3,
    motionCoverage: 1, skeletonCoverage: 1, jaccard: 1, score: 1});
  const partial = heuristicBoneOverlap([1, 2, 3, 4], new Set([2, 4, 9]));
  assert.equal(partial.matched, 2);
  assert.equal(partial.motionCoverage, 0.5);
  assert.equal(partial.skeletonCoverage, 2 / 3);
  assert.equal(partial.jaccard, 2 / 5);
  assert.equal(partial.score, 0.5);
  assert.equal(heuristicBoneOverlap([1], [2]).score, 0);
  assert.equal(heuristicBoneOverlap([1, 2], [2, 3]).matched, 1);
});

test("heuristic bone overlap handles empty and duplicate inputs", () => {
  const emptyMotion = heuristicBoneOverlap([], new Set([1, 2]));
  assert.equal(emptyMotion.motionBoneCount, 0);
  assert.equal(emptyMotion.score, 0);
  assert.equal(emptyMotion.jaccard, 0);
  const emptySkeleton = heuristicBoneOverlap([1, 2], new Set());
  assert.equal(emptySkeleton.skeletonBoneCount, 0);
  assert.equal(emptySkeleton.score, 0);
  assert.equal(emptySkeleton.skeletonCoverage, 0);
  const duplicates = heuristicBoneOverlap([1, 1, 2], new Set([1]));
  assert.equal(duplicates.motionBoneCount, 2);
  assert.equal(duplicates.matched, 1);
  assert.equal(duplicates.score, 0.5);
  const nonIntegers = heuristicBoneOverlap([1, NaN, 1.5, "2"], new Set([1]));
  assert.equal(nonIntegers.motionBoneCount, 1);
  assert.equal(nonIntegers.score, 1);
});
