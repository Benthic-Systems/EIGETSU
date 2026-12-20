// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {parseMTL, MTL_TRAILING_LIST_LIMIT} from "../src/mtl.js";

// Synthetic .mtl fixtures: [A, B, C, D], A records {hash, n, stages}, then
// C + D trailing pairs. counts overrides individual header words and n
// overrides a record's declared stage count, so inconsistent or truncated
// fixtures can be built.
function mtl({materials = [], trailingFirst = [], trailingSecond = [], counts = {}, extra = 0} = {}) {
  const stages = materials.reduce((n, m) => n + (m.n ?? m.stages.length), 0);
  const words = [counts.A ?? materials.length, counts.B ?? stages,
    counts.C ?? trailingFirst.length, counts.D ?? trailingSecond.length];
  for (const m of materials) words.push(m.hash >>> 0, m.n ?? m.stages.length, ...m.stages);
  for (const pair of [...trailingFirst, ...trailingSecond]) words.push(pair[0], pair[1]);
  const bytes = Buffer.alloc(words.length * 4 + extra);
  words.forEach((w, i) => bytes.writeUInt32LE(w >>> 0, i * 4));
  return bytes;
}

test("MTL parses a single material record", () => {
  const m = parseMTL(mtl({materials: [{hash: 0xdeadbeef, stages: [3, 1]}]}));
  assert.equal(m.kind, "mtl");
  assert.equal(m.materialCount, 1);
  assert.equal(m.stageCount, 2);
  assert.equal(m.trailingFirstCount, 0);
  assert.equal(m.trailingSecondCount, 0);
  assert.equal(m.trailingCount, 0);
  assert.equal(m.materials.length, 1);
  assert.equal(m.materials[0].hash, 0xdeadbeef);
  assert.equal(m.materials[0].hashHex, "0xdeadbeef");
  assert.deepEqual(m.materials[0].stages, [3, 1]);
  assert.deepEqual(m.trailingPairs, []);
  assert.equal(m.trailingTruncated, false);
});

test("MTL parses multiple records and preserves stage order", () => {
  const m = parseMTL(mtl({materials: [
    {hash: 1, stages: [5]},
    {hash: 2, stages: [0, 9, 4]},
    {hash: 3, stages: []}
  ]}));
  assert.equal(m.materialCount, 3);
  assert.equal(m.stageCount, 4);
  assert.deepEqual(m.materials.map(x => x.stages), [[5], [0, 9, 4], []]);
  assert.deepEqual(m.materials.map(x => x.hash), [1, 2, 3]);
});

test("MTL pads short hashes to eight hex digits", () => {
  const m = parseMTL(mtl({materials: [{hash: 0x0000000a, stages: []}]}));
  assert.equal(m.materials[0].hashHex, "0x0000000a");
});

test("MTL separates the C and D trailing pair groups", () => {
  const m = parseMTL(mtl({materials: [{hash: 7, stages: [1]}],
    trailingFirst: [[0, 10], [1, 11]], trailingSecond: [[2, 12]]}));
  assert.equal(m.trailingFirstCount, 2);
  assert.equal(m.trailingSecondCount, 1);
  assert.equal(m.trailingCount, 3);
  assert.deepEqual(m.trailingPairs, [
    {group: "C", first: 0, second: 10},
    {group: "C", first: 1, second: 11},
    {group: "D", first: 2, second: 12}
  ]);
  assert.equal(m.trailingTruncated, false);
});

test("MTL accepts an empty binding list", () => {
  const m = parseMTL(Buffer.alloc(16));
  assert.equal(m.materialCount, 0);
  assert.equal(m.stageCount, 0);
  assert.deepEqual(m.materials, []);
  assert.deepEqual(m.trailingPairs, []);
});

test("MTL rejects a stage count that does not match the records", () => {
  assert.throws(() => parseMTL(mtl({materials: [{hash: 1, stages: [2, 3]}], counts: {B: 3}})),
    /declares 3 stage indices but the material records hold 2/);
  assert.throws(() => parseMTL(mtl({counts: {B: 1}})),
    /declares 1 stage indices but the material records hold 0/);
});

test("MTL rejects truncation in the header, records and trailing pairs", () => {
  assert.throws(() => parseMTL(Buffer.alloc(0)), /16-byte header/);
  assert.throws(() => parseMTL(Buffer.alloc(15)), /16-byte header/);
  // Header only, but one material record is declared.
  assert.throws(() => parseMTL(mtl({counts: {A: 1}})), /Truncated/);
  // Record header present, declared stage list cut.
  assert.throws(() => parseMTL(mtl({materials: [{hash: 1, stages: [], n: 1}]})), /Truncated/);
  // Trailing pair declared but only half present.
  assert.throws(() => parseMTL(Buffer.concat([mtl({counts: {C: 1}}), Buffer.alloc(4)])), /Truncated/);
});

test("MTL rejects undeclared trailing bytes", () => {
  assert.throws(() => parseMTL(mtl({materials: [{hash: 1, stages: [1]}], extra: 4})), /undeclared trailing/);
  assert.throws(() => parseMTL(Buffer.concat([Buffer.alloc(16), Buffer.alloc(8)])), /undeclared trailing/);
});

test("MTL rejects counts beyond the viewer limits", () => {
  assert.throws(() => parseMTL(mtl({counts: {A: 65537}})), /material count exceeds/);
  assert.throws(() => parseMTL(mtl({counts: {B: 1000001}})), /stage count exceeds/);
  assert.throws(() => parseMTL(mtl({counts: {C: 65537}})), /trailing pair count exceeds/);
  assert.throws(() => parseMTL(mtl({counts: {D: 65537}})), /trailing pair count exceeds/);
  assert.throws(() => parseMTL(mtl({counts: {C: 40000, D: 40000}})), /trailing pair count exceeds/);
});

test("MTL bounds every record read by the actual file length", () => {
  // Two records declared, one record of bytes present.
  assert.throws(() => parseMTL(mtl({materials: [{hash: 1, stages: [1]}], counts: {A: 2, B: 2}})), /Truncated/);
  // A huge per-record stage count cannot read past the payload.
  assert.throws(() => parseMTL(mtl({materials: [{hash: 1, stages: [], n: 1000}]})), /Truncated/);
});

test("MTL caps the listed trailing pairs but keeps the total count", () => {
  const total = MTL_TRAILING_LIST_LIMIT + 3;
  const pairs = Array.from({length: total}, (_, i) => [i, i + 1]);
  const m = parseMTL(mtl({trailingFirst: pairs}));
  assert.equal(m.trailingCount, total);
  assert.equal(m.trailingPairs.length, MTL_TRAILING_LIST_LIMIT);
  assert.equal(m.trailingTruncated, true);
  assert.deepEqual(m.trailingPairs.at(-1), {group: "C", first: MTL_TRAILING_LIST_LIMIT - 1, second: MTL_TRAILING_LIST_LIMIT});
});
