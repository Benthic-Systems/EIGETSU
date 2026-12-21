// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {parseSID, estimateSIDBytes, sidSummary, sidEvidenceLines,
  SID_COLUMNS, SID_STRIDES, MAX_SID_RECORDS} from "../src/sid.js";

// Synthetic SID tables. No game data is embedded.
function table({strideWords = 2, records = [], header = null, extra = 0} = {}) {
  const bytes = Buffer.alloc(12 + records.length * strideWords * 4 + extra);
  [0, strideWords, records.length].forEach((value, i) => bytes.writeUInt32LE(value >>> 0, i * 4));
  if (header) header.forEach((value, i) => bytes.writeUInt32LE(value >>> 0, i * 4));
  records.forEach((words, i) => words.forEach((value, w) =>
    bytes.writeUInt32LE(value >>> 0, 12 + (i * strideWords + w) * 4)));
  return bytes;
}

test("SID parses both stride variants and exposes every word verbatim", () => {
  const two = parseSID(table({strideWords: 2, records: [[0xd933a0c9, 0x2c029b1b], [0x00201e6c, 0x26f0b2ce]]}));
  assert.equal(two.kind, "sid");
  assert.equal(two.format, "SID");
  assert.equal(two.strideWords, 2);
  assert.equal(two.recordBytes, 8);
  assert.equal(two.recordCount, 2);
  assert.deepEqual(two.records.map(record => record.words), [[0xd933a0c9, 0x2c029b1b], [0x00201e6c, 0x26f0b2ce]]);
  assert.deepEqual(two.records.map(record => record.index), [0, 1]);
  assert.deepEqual(two.distinct, [2, 2]);
  assert.equal(two.columns.length, 2, "stride 2 has only the two named columns");

  const four = parseSID(table({strideWords: 4, records: [[1, 2, 3, 4], [5, 6, 3, 4]]}));
  assert.equal(four.strideWords, 4);
  assert.equal(four.recordBytes, 16);
  assert.deepEqual(four.records[0].words, [1, 2, 3, 4]);
  assert.deepEqual(four.records[1].words, [5, 6, 3, 4]);
  assert.deepEqual(four.distinct, [2, 2, 1, 1]);
  assert.equal(four.columns.length, 4);
  assert.deepEqual(SID_STRIDES, [2, 4]);
});

test("SID column evidence: shader and object IDs supported, later words Unknown", () => {
  const two = parseSID(table({records: [[7, 8]]}));
  assert.deepEqual(two.columns.map(column => column.label), ["Shader ID", "Object ID"]);
  assert.deepEqual(two.columns.map(column => column.evidence), ["Strongly supported", "Strongly supported"]);
  const four = parseSID(table({strideWords: 4, records: [[7, 8, 9, 10]]}));
  assert.deepEqual(four.columns.map(column => column.evidence), ["Strongly supported", "Strongly supported", "Unknown", "Unknown"]);
  assert.equal(SID_COLUMNS.length, 4);
  const lines = sidEvidenceLines(four);
  assert.equal(lines.length, 5);
  assert.match(lines[0], /Header .*Verified/);
  assert.match(lines[1], /col0 Shader ID - Strongly supported/);
  assert.match(lines[2], /col1 Object ID - Strongly supported/);
  assert.match(lines[3], /col2 Word 2 - Unknown/);
  assert.match(lines[4], /col3 Word 3 - Unknown/);
  assert.equal(sidEvidenceLines(two).length, 3);
});

test("SID summary counts records, stride and distinct values", () => {
  const data = parseSID(table({strideWords: 4, records: [[1, 2, 3, 4], [1, 2, 5, 4]]}));
  const text = sidSummary(data);
  assert.match(text, /^2 records/);
  assert.match(text, /4-word stride \(16-byte records\)/);
  assert.match(text, /1 distinct shader IDs/);
  assert.match(text, /1 distinct object IDs/);
  assert.match(text, /2 distinct word 2 values/);
  assert.match(text, /1 distinct word 3 values/);
  assert.match(sidSummary(parseSID(table({records: [[1, 2]]}))), /^1 record/);
});

test("SID accepts a zero-record table", () => {
  const data = parseSID(table({records: []}));
  assert.equal(data.recordCount, 0);
  assert.deepEqual(data.records, []);
  assert.deepEqual(data.distinct, [0, 0]);
  assert.match(sidSummary(data), /^0 records/);
});

test("SID rejects a nonzero header word 0", () => {
  assert.throws(() => parseSID(table({records: [[1, 2]], header: [1, 2, 1]})),
    /header word 0 must be zero \(found 0x00000001\)/);
});

test("SID rejects unsupported strides", () => {
  for (const strideWords of [0, 1, 3, 5, 8, 0xffffffff]) {
    assert.throws(() => parseSID(table({strideWords, records: []})),
      /Unsupported SID stride/);
  }
});

test("SID rejects truncated, oversized and mismatched payloads", () => {
  assert.throws(() => parseSID(Buffer.alloc(0)), /shorter than its 12-byte header/);
  assert.throws(() => parseSID(Buffer.alloc(8)), /shorter than its 12-byte header/);
  assert.throws(() => parseSID(Buffer.alloc(11)), /shorter than its 12-byte header/);
  // A header that declares more records than the payload holds.
  assert.throws(() => parseSID(table({records: [[1, 2]], header: [0, 2, 2]})), /does not match 12 \+ count/);
  // A header that declares fewer records than the payload holds.
  assert.throws(() => parseSID(table({records: [[1, 2], [3, 4]], header: [0, 2, 1]})), /does not match 12 \+ count/);
  // Trailing bytes after the declared records.
  assert.throws(() => parseSID(table({records: [[1, 2]], extra: 4})), /does not match 12 \+ count/);
  // Unsupported stride is reported before a size mismatch would be.
  assert.throws(() => parseSID(table({strideWords: 3, records: [[1, 2, 3]]})), /Unsupported SID stride/);
});

test("SID accepts exactly the record cap and rejects one more", () => {
  const cap = MAX_SID_RECORDS;
  const records = Array.from({length: cap}, (_, i) => [i, i]);
  assert.equal(parseSID(table({records})).recordCount, cap);
  const over = Array.from({length: cap + 1}, (_, i) => [i, i]);
  assert.throws(() => parseSID(table({records: over})), /record count exceeds the viewer limit/);
});

test("SID reads a view with a non-zero byte offset and rejects non-binary input", () => {
  const bytes = table({records: [[0xdeadbeef, 7]]});
  const outer = Buffer.alloc(bytes.length + 9, 0xaa);
  bytes.copy(outer, 5);
  const view = new Uint8Array(outer.buffer, outer.byteOffset + 5, bytes.length);
  const data = parseSID(view);
  assert.equal(data.recordCount, 1);
  assert.deepEqual(data.records[0].words, [0xdeadbeef, 7]);
  assert.throws(() => parseSID("not bytes"), /binary buffer/);
  assert.throws(() => parseSID(null), /binary buffer/);
});

test("SID session estimate counts the source once and grows with records", () => {
  const one = parseSID(table({records: [[1, 2]]}));
  const two = parseSID(table({records: [[1, 2], [3, 4]]}));
  assert.ok(estimateSIDBytes(one) >= one.view.byteLength);
  assert.ok(estimateSIDBytes(two) > estimateSIDBytes(one));
});

test("SID session estimate includes the full backing allocation of a sliced view", () => {
  const backing = new ArrayBuffer(8192);
  const slice = new Uint8Array(backing, 128, 12 + 8);
  table({records: [[42, 1]]}).copy(slice);
  const data = parseSID(slice);
  assert.deepEqual(data.records[0].words, [42, 1]);
  assert.ok(estimateSIDBytes(data) >= backing.byteLength);
});
