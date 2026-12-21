// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {parseKTF2, estimateKTF2Bytes, KTF2_EVIDENCE} from "../src/ktf2.js";

// Synthetic 2FTK0000 containers with a _MHK0100 block. No game data is embedded.
function buildKtf2({magic = "2FTK0000", version = 10, size, headerWords = [0, 0, 0],
  blockOffset = 32, blockVersion = 10, blockSize, pairA = 16, pairB = 16, value = 500,
  table = Buffer.alloc(64), trailing = Buffer.alloc(0)} = {}) {
  const block = Buffer.alloc(24 + table.length);
  block.write("_MHK0100", 0, "ascii");
  block.writeUInt32LE(blockVersion, 8);
  block.writeUInt32LE(blockSize ?? block.length, 12);
  block.writeUInt16LE(pairA, 16);
  block.writeUInt16LE(pairB, 18);
  block.writeFloatLE(value, 20);
  table.copy(block, 24);
  const bytes = Buffer.alloc(blockOffset + block.length + trailing.length);
  bytes.write(magic, 0, "ascii");
  bytes.writeUInt32LE(version, 8);
  bytes.writeUInt32LE(size ?? bytes.length, 12);
  headerWords.forEach((word, i) => bytes.writeUInt32LE(word, 16 + i * 4));
  bytes.writeUInt32LE(blockOffset, 28);
  block.copy(bytes, blockOffset);
  trailing.copy(bytes, blockOffset + block.length);
  return bytes;
}

test("KTF2 parses the container header and the _MHK0100 block summary", () => {
  const table = Buffer.alloc(16);
  [0, 2, 2, 7].forEach((word, i) => table.writeUInt32LE(word, i * 4));
  const data = parseKTF2(buildKtf2({pairA: 128, pairB: 128, value: 250, table}));
  assert.equal(data.kind, "ktf2");
  assert.equal(data.format, "KTF2");
  assert.equal(data.magic, "2FTK0000");
  assert.equal(data.version, 10);
  assert.equal(data.declaredSize, 32 + 24 + 16);
  assert.deepEqual(data.headerWords, {at16: 0, at20: 0, at24: 0});
  assert.equal(data.block.offset, 32);
  assert.equal(data.block.version, 10);
  assert.equal(data.block.size, 40);
  assert.equal(data.block.pairA, 128);
  assert.equal(data.block.pairB, 128);
  assert.equal(data.block.value, 250);
  assert.equal(data.block.zeroWords, 1);
  assert.equal(data.block.twoWords, 2);
  assert.equal(data.block.nonZeroWords, 3);
  assert.equal(data.block.tailBytes, 0);
  assert.equal(data.trailingBytes, 0);
  assert.deepEqual(data.warnings, []);
  assert.equal(data.evidence.container, "Verified");
  assert.equal(KTF2_EVIDENCE.identity, "Strongly supported");
  assert.equal(KTF2_EVIDENCE.block, "Unknown");
});

test("KTF2 keeps unknown header words as data and counts prefix sentinels", () => {
  const bytes = buildKtf2({headerWords: [0xffffffff, 250, 0xffffffff]});
  const data = parseKTF2(bytes);
  assert.deepEqual(data.headerWords, {at16: 0xffffffff, at20: 250, at24: 0xffffffff});
  assert.equal(data.prefix.sentinels, 2);
  assert.ok(data.prefix.nonZeroWords >= 4);
});

test("KTF2 warns about an unsurveyed version and an unaligned block", () => {
  const data = parseKTF2(buildKtf2({version: 11, blockVersion: 12, blockOffset: 34}));
  assert.equal(data.block.offset, 34);
  assert.match(data.warnings.join(" "), /Header version 11/);
  assert.match(data.warnings.join(" "), /Block version 12/);
  assert.match(data.warnings.join(" "), /not 4-byte aligned/);
});

test("KTF2 rejects a declared size that does not match the file", () => {
  const bytes = buildKtf2();
  assert.throws(() => parseKTF2(bytes.subarray(0, bytes.length - 4)),
    /declares \d+ bytes but the file has \d+/);
  assert.throws(() => parseKTF2(buildKtf2({size: 64})), /declares 64 bytes but the file has/);
});

test("KTF2 rejects bad magic, truncation and a block offset outside the file", () => {
  assert.throws(() => parseKTF2(Buffer.alloc(0)), /KTF2 binary range/);
  assert.throws(() => parseKTF2(Buffer.alloc(31)), /KTF2 binary range/);
  assert.throws(() => parseKTF2(buildKtf2({magic: "KTF20000"})), /KTF2 container/);
  const outside = buildKtf2();
  outside.writeUInt32LE(outside.length + 8, 28);
  assert.throws(() => parseKTF2(outside), /block offset .* is outside the file/);
  const insideHeader = buildKtf2();
  insideHeader.writeUInt32LE(16, 28);
  assert.throws(() => parseKTF2(insideHeader), /block offset 16 is outside the file/);
});

test("KTF2 rejects a missing block tag and a block that overruns the file", () => {
  const wrongTag = buildKtf2();
  wrongTag.write("_XXX0100", 32, "ascii");
  assert.throws(() => parseKTF2(wrongTag), /Expected a _MHK0100 block/);
  const overrun = buildKtf2();
  overrun.writeUInt32LE(overrun.length, 32 + 12);
  assert.throws(() => parseKTF2(overrun), /extends past the end of the file/);
});

test("KTF2 requires the complete block header and a block ending at EOF", () => {
  for (const blockSize of [0, 1, 12, 23]) {
    assert.throws(() => parseKTF2(buildKtf2({blockSize})), /smaller than its 24-byte header/);
  }
  const trailing = buildKtf2({trailing: Buffer.alloc(4)});
  assert.throws(() => parseKTF2(trailing), /block ends before the end of the file/);
  const shorter = buildKtf2({blockSize: 24});
  assert.throws(() => parseKTF2(shorter), /block ends before the end of the file/);
  assert.equal(parseKTF2(buildKtf2({table: Buffer.alloc(0)})).block.size, 24);
});

test("KTF2 reads a view with a non-zero byte offset and rejects non-binary input", () => {
  const bytes = buildKtf2({pairA: 200, pairB: 200});
  const outer = Buffer.alloc(bytes.length + 9, 0xaa);
  bytes.copy(outer, 3);
  const view = new Uint8Array(outer.buffer, outer.byteOffset + 3, bytes.length);
  const data = parseKTF2(view);
  assert.equal(data.block.pairA, 200);
  assert.throws(() => parseKTF2("not bytes"), /binary buffer/);
});

test("KTF2 session estimate counts the source once", () => {
  const data = parseKTF2(buildKtf2());
  assert.ok(estimateKTF2Bytes(data) >= data.view.byteLength);
  const backing = new ArrayBuffer(8192);
  const slice = new Uint8Array(backing, 128, 32 + 24 + 64);
  slice.set(buildKtf2());
  assert.ok(estimateKTF2Bytes(parseKTF2(slice)) >= backing.byteLength);
});
