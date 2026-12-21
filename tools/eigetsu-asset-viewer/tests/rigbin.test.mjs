// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {parseRigbin, estimateRigbinBytes, RIGBIN_EVIDENCE} from "../src/rigbin.js";

// Synthetic BGIR tables. No game data is embedded.
function buildRigbin({magic = "BGIR", version = 2, size, id = 0, records = []} = {}) {
  const bytes = Buffer.alloc(16 + records.length * 16);
  bytes.write(magic, 0, "ascii");
  bytes.writeUInt32LE(version, 4);
  bytes.writeUInt32LE(size ?? bytes.length, 8);
  bytes.writeUInt32LE(id, 12);
  records.forEach((record, i) => {
    const values = Array.isArray(record) ? record : [record.x ?? 0, record.y ?? 0, record.z ?? 0, record.w ?? 0];
    values.forEach((value, j) => bytes.writeFloatLE(value, 16 + i * 16 + j * 4));
  });
  return bytes;
}

test("RIGBIN parses the BGIR header and 16-byte float4 records", () => {
  const data = parseRigbin(buildRigbin({id: 0x55912b1d, records: [
    [0.5, 0.5, 0.5, 0.5],
    [90, 0.05, 0.9, 0.5]
  ]}));
  assert.equal(data.kind, "rig-table");
  assert.equal(data.format, "RIGBIN");
  assert.equal(data.magic, "BGIR");
  assert.equal(data.version, 2);
  assert.equal(data.declaredSize, 48);
  assert.equal(data.id, 0x55912b1d);
  assert.equal(data.idHex, "0x55912b1d");
  assert.equal(data.recordCount, 2);
  assert.deepEqual(data.records[0].values, [0.5, 0.5, 0.5, 0.5]);
  assert.deepEqual(data.records[1].words, [90, 0.05, 0.9, 0.5].map(value => {
    const word = Buffer.alloc(4); word.writeFloatLE(value); return word.readUInt32LE(0);
  }));
  assert.deepEqual(data.warnings, []);
  assert.equal(data.evidence.container, "Verified");
  assert.equal(data.evidence.records, "Strongly supported");
  assert.equal(RIGBIN_EVIDENCE.semantics, "Hypothesis");
});

test("RIGBIN accepts an empty record section", () => {
  const data = parseRigbin(buildRigbin());
  assert.equal(data.recordCount, 0);
  assert.deepEqual(data.records, []);
  assert.deepEqual(data.warnings, []);
});

test("RIGBIN warns about an unsurveyed version and non-finite values", () => {
  const data = parseRigbin(buildRigbin({version: 3, records: [[1, 2, 3, 4], [NaN, Infinity, -Infinity, 0], [Infinity, 0, 0, 0]]}));
  assert.equal(data.recordCount, 3);
  assert.equal(data.nonFinite, 4);
  assert.match(data.warnings.join(" "), /Version 3 is not the surveyed version 2/);
  assert.match(data.warnings.join(" "), /4 non-finite float value\(s\) found/);
});

test("RIGBIN rejects a size field that does not match the file", () => {
  assert.throws(() => parseRigbin(buildRigbin({records: [[1, 2, 3, 4]]}).subarray(0, 16)),
    /declares 32 bytes but the file has 16/);
  assert.throws(() => parseRigbin(buildRigbin({size: 17, records: [[1, 2, 3, 4]]})),
    /declares 17 bytes but the file has 32/);
});

test("RIGBIN rejects bad magic, truncation and a payload that is not a multiple of 16", () => {
  assert.throws(() => parseRigbin(Buffer.alloc(0)), /RIGBIN binary range/);
  assert.throws(() => parseRigbin(Buffer.alloc(15)), /RIGBIN binary range/);
  assert.throws(() => parseRigbin(buildRigbin({magic: "GIRB"})), /RIGBIN rig metadata/);
  const ragged = Buffer.concat([buildRigbin(), Buffer.alloc(3)]);
  ragged.writeUInt32LE(ragged.length, 8);
  assert.throws(() => parseRigbin(ragged), /multiple of 16/);
});

test("RIGBIN accepts exactly the record cap and rejects one more", () => {
  const cap = 4096;
  assert.equal(parseRigbin(buildRigbin({records: Array.from({length: cap}, () => [0, 0, 0, 0])})).recordCount, cap);
  assert.throws(() => parseRigbin(buildRigbin({records: Array.from({length: cap + 1}, () => [0, 0, 0, 0])})),
    /record count exceeds the viewer limit/);
});

test("RIGBIN reads a view with a non-zero byte offset and rejects non-binary input", () => {
  const bytes = buildRigbin({records: [[1.5, 2.5, 3.5, 4.5]]});
  const outer = Buffer.alloc(bytes.length + 7, 0xaa);
  bytes.copy(outer, 3);
  const view = new Uint8Array(outer.buffer, outer.byteOffset + 3, bytes.length);
  const data = parseRigbin(view);
  assert.deepEqual(data.records[0].values, [1.5, 2.5, 3.5, 4.5]);
  assert.throws(() => parseRigbin("not bytes"), /binary buffer/);
});

test("RIGBIN session estimate counts the source once and grows with records", () => {
  const one = parseRigbin(buildRigbin({records: [[1, 0, 0, 0]]}));
  const two = parseRigbin(buildRigbin({records: [[1, 0, 0, 0], [2, 0, 0, 0]]}));
  assert.ok(estimateRigbinBytes(one) >= one.view.byteLength);
  assert.ok(estimateRigbinBytes(two) > estimateRigbinBytes(one));
  const backing = new ArrayBuffer(8192);
  const slice = new Uint8Array(backing, 128, 32);
  slice.set(buildRigbin({records: [[1, 2, 3, 4]]}));
  assert.ok(estimateRigbinBytes(parseRigbin(slice)) >= backing.byteLength);
});
