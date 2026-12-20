// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {parseGRP, estimateGRPBytes} from "../src/grp.js";

// Synthetic GRP records. No game data is embedded.
const record = ({hash = 0, p = 0, n = 0, q = 0, reserved1 = 0, m = 0, q2 = q, reserved2 = 0} = {}) => {
  const bytes = Buffer.alloc(32);
  [hash, p, n, q, reserved1, m, q2, reserved2].forEach((value, i) => bytes.writeUInt32LE(value >>> 0, i * 4));
  return bytes;
};
const file = (...records) => Buffer.concat(records);

test("GRP parses 32-byte records and exposes every field verbatim", () => {
  const data = parseGRP(file(
    record({hash: 0x3057221f, p: 1, n: 2, q: 3, reserved1: 0, m: 2, q2: 3}),
    record({hash: 0x2a, p: 2, n: 542, q: 8, reserved1: 7, m: 0, q2: 8, reserved2: 9})
  ));
  assert.equal(data.kind, "grp");
  assert.equal(data.format, "GRP");
  assert.equal(data.recordCount, 2);
  assert.equal(data.warningCount, 0);
  const [first, second] = data.records;
  assert.deepEqual([first.hash, first.p, first.n, first.q, first.reserved1, first.m, first.q2, first.reserved2],
    [0x3057221f, 1, 2, 3, 0, 2, 3, 0]);
  assert.equal(first.hashHex, "0x3057221f");
  assert.equal(second.hashHex, "0x0000002a", "short hashes are padded to eight hex digits");
  assert.deepEqual([second.reserved1, second.reserved2], [7, 9], "reserved words stay data");
});

test("GRP reports q2 != q and m > n as counted warnings without rejecting", () => {
  const data = parseGRP(file(
    record({hash: 1, n: 4, m: 2, q: 1, q2: 1}),
    record({hash: 2, n: 0, m: 5, q: 6, q2: 1}),
    record({hash: 3, n: 1, m: 9, q: 0, q2: 0})
  ));
  assert.equal(data.recordCount, 3);
  assert.equal(data.q2Mismatches, 1);
  assert.equal(data.mExceedsN, 2);
  assert.equal(data.warningCount, 3);
  assert.match(data.warnings[0], /Record 1: q2 1 does not equal q 6/);
  assert.match(data.warnings[1], /Record 1: m 5 exceeds n 0/);
  assert.match(data.warnings[2], /Record 2: m 9 exceeds n 1/);
});

test("GRP bounds the warning text but keeps exact counts", () => {
  const data = parseGRP(file(...Array.from({length: 20}, (_, i) => record({hash: i, q: 1, q2: 2}))));
  assert.equal(data.q2Mismatches, 20);
  assert.equal(data.warningCount, 20);
  assert.equal(data.warnings.length, 16);
});

test("GRP rejects empty files and sizes that are not a multiple of 32", () => {
  assert.throws(() => parseGRP(Buffer.alloc(0)), /GRP file is empty/);
  assert.throws(() => parseGRP(Buffer.alloc(31)), /multiple of 32/);
  assert.throws(() => parseGRP(Buffer.alloc(33)), /multiple of 32/);
  assert.throws(() => parseGRP(Buffer.alloc(32 + 1)), /multiple of 32/);
});

test("GRP accepts exactly the record cap and rejects one more", () => {
  const cap = 65536;
  assert.equal(parseGRP(Buffer.alloc(cap * 32)).records.length, cap);
  assert.throws(() => parseGRP(Buffer.alloc((cap + 1) * 32)), /record count exceeds the viewer limit/);
});

test("GRP reads a view with a non-zero byte offset and rejects non-binary input", () => {
  const bytes = file(record({hash: 0xdeadbeef, n: 7, m: 3}));
  const outer = Buffer.alloc(bytes.length + 9, 0xaa);
  bytes.copy(outer, 5);
  const view = new Uint8Array(outer.buffer, outer.byteOffset + 5, bytes.length);
  const data = parseGRP(view);
  assert.equal(data.recordCount, 1);
  assert.equal(data.records[0].hashHex, "0xdeadbeef");
  assert.equal(data.records[0].n, 7);
  assert.throws(() => parseGRP("not bytes"), /binary buffer/);
});

test("GRP session estimate counts the source once and grows with records", () => {
  const one = parseGRP(file(record({hash: 1})));
  const two = parseGRP(file(record({hash: 1}), record({hash: 2})));
  assert.ok(estimateGRPBytes(one) >= one.view.byteLength);
  assert.ok(estimateGRPBytes(two) > estimateGRPBytes(one));
});

test("GRP session estimate includes the full backing allocation of a sliced view", () => {
  const backing = new ArrayBuffer(8192);
  const slice = new Uint8Array(backing, 128, 32);
  slice.set(record({hash: 42}));
  const data = parseGRP(slice);
  assert.equal(data.records[0].hash, 42);
  assert.ok(estimateGRPBytes(data) >= backing.byteLength);
});
