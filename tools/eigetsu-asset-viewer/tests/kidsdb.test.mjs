// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {parseKidsdb, estimateKidsdbBytes, KIDSDB_EVIDENCE} from "../src/kidsdb.js";

// Synthetic KIDS object databases. No game data is embedded.
function record({objectId = 0, payload = Buffer.alloc(0), size} = {}) {
  const total = size ?? 16 + payload.length;
  const bytes = Buffer.alloc(total);
  bytes.write("INGK0000", 0, "ascii");
  bytes.writeUInt32LE(total, 8);
  bytes.writeUInt32LE(objectId, 12);
  payload.copy(bytes, 16, 0, Math.min(payload.length, Math.max(0, total - 16)));
  return bytes;
}
const pad4 = bytes => Buffer.concat([bytes, Buffer.alloc((4 - bytes.length % 4) % 4)]);
function buildKidsdb({magic = "_RGK0000", version = 10, count, databaseId = 0x71d601ff,
  reserved = 0, firstRecord = 32, records = [], size} = {}) {
  const body = Buffer.concat(records.map(pad4));
  const bytes = Buffer.alloc(Math.max(32, firstRecord) + body.length);
  bytes.write(magic, 0, "ascii");
  bytes.writeUInt32LE(firstRecord, 8);
  bytes.writeUInt32LE(version, 12);
  bytes.writeUInt32LE(count ?? records.length, 16);
  bytes.writeUInt32LE(databaseId, 20);
  bytes.writeUInt32LE(reserved, 24);
  bytes.writeUInt32LE(size ?? bytes.length, 28);
  body.copy(bytes, firstRecord);
  return bytes;
}

test("KIDS parses _RGK0000 and _TGK0000 headers and INGK records to EOF", () => {
  for (const [magic, family] of [["_RGK0000", "kidsrender"], ["_TGK0000", "kidstask"]]) {
    const data = parseKidsdb(buildKidsdb({magic, records: [
      record({objectId: 0x102e0433, payload: Buffer.from([1, 2, 3])}),
      record({objectId: 0x102e0433, payload: Buffer.alloc(40, 0x5a)})
    ]}));
    assert.equal(data.kind, "kids-records");
    assert.equal(data.format, "KIDS");
    assert.equal(data.magic, magic);
    assert.equal(data.family, family);
    assert.equal(data.version, 10);
    assert.equal(data.firstRecord, 32);
    assert.equal(data.declaredCount, 2);
    assert.equal(data.recordCount, 2);
    assert.equal(data.databaseId, 0x71d601ff);
    assert.equal(data.databaseIdHex, "0x71d601ff");
    assert.equal(data.distinctObjectIds, 1);
    assert.equal(data.payloadBytes, 3 + 40);
    assert.equal(data.records[0].offset, 32);
    assert.equal(data.records[0].size, 19);
    assert.equal(data.records[0].objectIdHex, "0x102e0433");
    assert.equal(data.records[0].payloadOffset, 48);
    assert.equal(data.records[0].payloadLength, 3);
    assert.equal(data.records[0].hex, "01 02 03");
    assert.equal(data.records[0].truncated, false);
    assert.equal(data.records[1].offset, 52, "records are padded to 4-byte alignment");
    assert.equal(data.records[1].truncated, true);
    assert.equal(data.records[1].hex.split(" ").length, 32, "the payload preview is bounded");
    assert.deepEqual(data.warnings, []);
    assert.equal(data.evidence.records, "Verified");
    assert.equal(KIDSDB_EVIDENCE.semantics, "Unknown");
  }
});

test("KIDS warns when the header count, version, reserved word or offset differ", () => {
  const data = parseKidsdb(buildKidsdb({version: 11, count: 9, reserved: 5, firstRecord: 36,
    records: [record({objectId: 1})]}));
  assert.equal(data.recordCount, 1);
  assert.match(data.warnings.join(" "), /Header count is 9 but 1 INGK record/);
  assert.match(data.warnings.join(" "), /Version 11 is not the surveyed version 10/);
  assert.match(data.warnings.join(" "), /Reserved header word is 5/);
  assert.match(data.warnings.join(" "), /First record offset is 36/);
});

test("KIDS rejects a declared size that does not match the file", () => {
  const bytes = buildKidsdb({records: [record({objectId: 1})]});
  assert.throws(() => parseKidsdb(bytes.subarray(0, bytes.length - 4)),
    /declares \d+ bytes but the file has \d+/);
  const header = buildKidsdb({size: 32});
  assert.throws(() => parseKidsdb(Buffer.concat([header, Buffer.from("INGK0000")])),
    /declares 32 bytes but the file has 40/);
});

test("KIDS rejects bad magic, truncation and an offset outside the file", () => {
  assert.throws(() => parseKidsdb(Buffer.alloc(0)), /KIDS binary range/);
  assert.throws(() => parseKidsdb(Buffer.alloc(31)), /KIDS binary range/);
  assert.throws(() => parseKidsdb(buildKidsdb({magic: "_DOK0000"})), /KIDS object database/);
  assert.throws(() => parseKidsdb(buildKidsdb({firstRecord: 31})), /Invalid KIDS record offset/);
  const outside = buildKidsdb();
  outside.writeUInt32LE(outside.length + 4, 8);
  assert.throws(() => parseKidsdb(outside), /Invalid KIDS record offset/);
});

test("KIDS rejects unknown tags, short records and records that overrun the file", () => {
  const badTag = buildKidsdb({records: [record({objectId: 1})]});
  badTag.write("XXXX0000", 32, "ascii");
  assert.throws(() => parseKidsdb(badTag), /Unknown KIDS record tag/);
  const short = buildKidsdb({records: [record({objectId: 1})]});
  short.writeUInt32LE(12, 32 + 8);
  assert.throws(() => parseKidsdb(short), /Invalid KIDS record size/);
  const overrun = buildKidsdb({records: [record({objectId: 1})]});
  overrun.writeUInt32LE(64, 32 + 8);
  assert.throws(() => parseKidsdb(overrun), /KIDS binary range/);
});

test("KIDS rejects record padding that extends past the end of the file", () => {
  // A 17-byte record ends one byte before EOF, so align4 would step past it.
  const bytes = Buffer.alloc(32 + 17);
  bytes.write("_RGK0000", 0, "ascii");
  bytes.writeUInt32LE(32, 8); bytes.writeUInt32LE(10, 12);
  bytes.writeUInt32LE(1, 16); bytes.writeUInt32LE(0x71d601ff, 20);
  bytes.writeUInt32LE(0, 24); bytes.writeUInt32LE(bytes.length, 28);
  bytes.write("INGK0000", 32, "ascii");
  bytes.writeUInt32LE(17, 40); bytes.writeUInt32LE(1, 44);
  assert.throws(() => parseKidsdb(bytes), /padding extends past the end/);
});

test("KIDS accepts exactly the record cap and rejects one more", () => {
  const cap = 65536;
  assert.equal(parseKidsdb(buildKidsdb({records: Array.from({length: cap}, () => record({objectId: 1}))})).recordCount, cap);
  assert.throws(() => parseKidsdb(buildKidsdb({records: Array.from({length: cap + 1}, () => record({objectId: 1}))})),
    /record count exceeds the viewer limit/);
});

test("KIDS reads a view with a non-zero byte offset and rejects non-binary input", () => {
  const bytes = buildKidsdb({records: [record({objectId: 7, payload: Buffer.from([9])})]});
  const outer = Buffer.alloc(bytes.length + 11, 0xaa);
  bytes.copy(outer, 5);
  const view = new Uint8Array(outer.buffer, outer.byteOffset + 5, bytes.length);
  const data = parseKidsdb(view);
  assert.equal(data.recordCount, 1);
  assert.equal(data.records[0].objectId, 7);
  assert.throws(() => parseKidsdb("not bytes"), /binary buffer/);
});

test("KIDS session estimate counts the source once and grows with records", () => {
  const one = parseKidsdb(buildKidsdb({records: [record({objectId: 1})]}));
  const two = parseKidsdb(buildKidsdb({records: [record({objectId: 1}), record({objectId: 2})]}));
  assert.ok(estimateKidsdbBytes(one) >= one.view.byteLength);
  assert.ok(estimateKidsdbBytes(two) > estimateKidsdbBytes(one));
  const backing = new ArrayBuffer(8192);
  const slice = new Uint8Array(backing, 128, 48);
  slice.set(buildKidsdb({records: [record({objectId: 1})]}));
  assert.ok(estimateKidsdbBytes(parseKidsdb(slice)) >= backing.byteLength);
});
