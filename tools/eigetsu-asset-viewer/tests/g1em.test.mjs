// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {parseG1EM, estimateG1EMBytes} from "../src/g1em.js";

// Synthetic G1EM headers. No game data is embedded.
const HEADER = 0x50;
const STANDARD = [[1, 5], [5, 0], [1, 0], [0xb, 0], [1, 8], [0xb, 3], [1, 0x10], [0xd, 0xa],
  [1, 0x14], [0xa, 5], [1, 0x18], [0xb, 6], [0x226b, 0], [0x20, 0], [0x5639, 0], [1, 0], [0x32de, 0x3263]];
function buildG1EM({magic = "ME1G", version = "1000", entries = STANDARD,
  entryCount = entries.length, payload = Buffer.alloc(32)} = {}) {
  const bytes = Buffer.alloc(HEADER + payload.length);
  bytes.write(magic, 0, "ascii"); bytes.write(version, 4, "ascii");
  bytes.writeUInt32LE(entryCount, 8);
  entries.forEach(([key, value], i) => {
    const at = 0x0c + i * 4;
    if (at + 4 > HEADER) return;
    bytes.writeUInt16LE(key, at); bytes.writeUInt16LE(value, at + 2);
  });
  payload.copy(bytes, HEADER);
  return bytes;
}

test("G1EM parses the entry table, count data and payload extent", () => {
  const data = parseG1EM(buildG1EM({payload: Buffer.alloc(0x6000, 0x5a)}));
  assert.equal(data.kind, "effect-meta");
  assert.equal(data.format, "G1EM");
  assert.equal(data.magic, "ME1G");
  assert.equal(data.version, "1000");
  assert.equal(data.entryCount, 17);
  assert.equal(data.entries.length, 17);
  assert.deepEqual(data.entries[0], {index: 0, key: 1, value: 5, word: 0x00050001});
  assert.equal(data.recordCount, 5, "entry 0 value is exposed as count data");
  assert.deepEqual(data.offsets, [
    {index: 12, word: 0x226b, hex: "0x0000226b", inRange: true},
    {index: 14, word: 0x5639, hex: "0x00005639", inRange: true}
  ]);
  assert.equal(data.entries[16].word, 0x326332de);
  assert.equal(data.payloadOffset, 0x50);
  assert.equal(data.payloadLength, 0x6000);
  assert.equal(data.headerPadding, 0);
  assert.deepEqual(data.warnings, []);
});

test("G1EM composes offset entries as value << 16 | key and flags out-of-range ones", () => {
  const entries = STANDARD.map(e => [...e]);
  entries[12] = [0x1234, 0xabcd]; entries[14] = [0x0010, 0];
  const data = parseG1EM(buildG1EM({entries}));
  assert.equal(data.offsets[0].word, 0xabcd1234);
  assert.equal(data.offsets[0].inRange, false);
  assert.equal(data.offsets[1].word, 0x10);
  assert.equal(data.offsets[1].inRange, true);
  assert.match(data.warnings.join(" "), /Entry 12 offset 0xabcd1234 is outside the file/);
});

test("G1EM keeps a variant entry 0 as data and reports it", () => {
  const entries = STANDARD.map(e => [...e]);
  entries[0] = [0x32, 0xb5];
  const data = parseG1EM(buildG1EM({entries}));
  assert.equal(data.recordCount, null);
  assert.deepEqual(data.entries[0], {index: 0, key: 0x32, value: 0xb5, word: 0xb50032});
  assert.match(data.warnings.join(" "), /Entry 0 is \(50, 181\), not \(1, count\)/);
});

test("G1EM rejects an entry table that overlaps the payload", () => {
  const entries = [...STANDARD, [0, 0]];
  assert.throws(() => parseG1EM(buildG1EM({entries, entryCount: 18})), /overlaps the payload/);
});

test("G1EM caps the entry count and requires at least one entry", () => {
  const many = Array.from({length: 65}, () => [0, 0]);
  assert.throws(() => parseG1EM(buildG1EM({entries: many, entryCount: 65})), /entry count exceeds the viewer limit/);
  assert.throws(() => parseG1EM(buildG1EM({entries: [], entryCount: 0})), /no entries/);
});

test("G1EM accepts a short table and reports the unparsed header bytes", () => {
  const entries = STANDARD.slice(0, 16);
  const data = parseG1EM(buildG1EM({entries, payload: Buffer.alloc(7)}));
  assert.equal(data.entryCount, 16);
  assert.equal(data.headerPadding, 4);
  assert.equal(data.payloadOffset, 0x50);
  assert.equal(data.payloadLength, 7);
});

test("G1EM rejects truncation, bad magic, bad version and non-binary input", () => {
  assert.throws(() => parseG1EM(Buffer.alloc(0x4f)), /G1EM binary range/);
  assert.throws(() => parseG1EM(Buffer.alloc(0)), /G1EM binary range/);
  assert.throws(() => parseG1EM(buildG1EM({magic: "XF1G"})), /G1EM effect metadata/);
  assert.throws(() => parseG1EM(buildG1EM({version: "5200"})), /Unsupported G1EM version 5200/);
  assert.throws(() => parseG1EM(new Uint8Array()), /G1EM binary range/);
  assert.throws(() => parseG1EM("bytes"), /binary buffer/);
});

test("G1EM never validates against a file-size field", () => {
  // The format has no size field: any payload length from 0 to EOF is valid,
  // and bytes that look like a size are just payload.
  const empty = parseG1EM(buildG1EM({payload: Buffer.alloc(0)}));
  assert.equal(empty.payloadLength, 0);
  const huge = buildG1EM({payload: Buffer.alloc(4096, 0xff)});
  const data = parseG1EM(huge);
  assert.equal(data.payloadLength, 4096);
  assert.equal(data.payloadOffset + data.payloadLength, huge.length);
});

test("G1EM reads a view with a non-zero byte offset", () => {
  const file = buildG1EM({payload: Buffer.from([1, 2, 3, 4])});
  const outer = Buffer.alloc(file.length + 13, 0xaa);
  file.copy(outer, 9);
  const view = new Uint8Array(outer.buffer, outer.byteOffset + 9, file.length);
  const data = parseG1EM(view);
  assert.equal(data.entryCount, 17);
  assert.equal(data.payloadLength, 4);
  assert.equal(data.entries[12].word, 0x226b);
});

test("G1EM session estimate counts the source once and grows with entries", () => {
  const full = parseG1EM(buildG1EM());
  const short = parseG1EM(buildG1EM({entries: STANDARD.slice(0, 4)}));
  assert.ok(estimateG1EMBytes(full) >= full.view.byteLength);
  assert.ok(estimateG1EMBytes(full) > estimateG1EMBytes(short));
});

test("G1EM session estimate includes the full backing allocation of a sliced view", () => {
  const file = buildG1EM();
  const backing = new ArrayBuffer(8192);
  const slice = new Uint8Array(backing, 128, file.length);
  slice.set(file);
  const data = parseG1EM(slice);
  assert.equal(data.entryCount, 17);
  assert.ok(estimateG1EMBytes(data) >= backing.byteLength);
});
