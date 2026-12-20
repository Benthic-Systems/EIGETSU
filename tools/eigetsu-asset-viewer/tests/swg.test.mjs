// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {parseSWG, estimateSWGBytes} from "../src/swg.js";

// Synthetic SWG tables. No game data is embedded.
const TAIL = Buffer.from([0x05, 0xff, 0x04, 0x00, 0x19, 0x00, 0x64, 0x00]);
function buildSWG({endian = "little", headerWord = 20, name = "def013", zero = 0, records = [], count = records.length} = {}) {
  const le = endian === "little";
  const u32 = (b, n, at) => le ? b.writeUInt32LE(n, at) : b.writeUInt32BE(n, at);
  const u16 = (b, n, at) => le ? b.writeUInt16LE(n, at) : b.writeUInt16BE(n, at);
  const f32 = (b, n, at) => le ? b.writeFloatLE(n, at) : b.writeFloatBE(n, at);
  const header = Buffer.alloc(20);
  header.write("SWGQ", 0, "ascii");
  u32(header, headerWord, 4); u16(header, count, 8); u16(header, zero, 10);
  Buffer.from(name, "ascii").copy(header, 12);
  const parts = records.map(r => {
    const bytes = Buffer.alloc(72);
    u16(bytes, r.id ?? 0, 0); u16(bytes, r.code ?? 0, 2);
    (r.floats ?? []).forEach((x, i) => f32(bytes, x, 4 + i * 4));
    (r.trailing ?? Buffer.alloc(8)).copy(bytes, 64);
    return bytes;
  });
  return Buffer.concat([header, ...parts]);
}

test("SWG parses a little-endian table with all record fields", () => {
  const floats = [90, 90, 90, 90, 10, 5, 60, 60, 0, 0, 0, 0, 0, 0.5, 1];
  const data = parseSWG(buildSWG({records: [
    {id: 1, code: 0x41a, floats, trailing: TAIL},
    {id: 2, code: 0x41b, floats: [0.7]}
  ]}));
  assert.equal(data.kind, "shader-params");
  assert.equal(data.format, "SWG");
  assert.equal(data.endianness, "little");
  assert.equal(data.headerWord, 20);
  assert.equal(data.name, "def013", "the name field is data, not a label");
  assert.equal(data.recordCount, 2);
  assert.deepEqual(data.warnings, []);
  assert.equal(data.records[0].id, 1);
  assert.equal(data.records[0].code, 0x41a);
  assert.equal(data.records[0].word, 0x041a0001);
  assert.deepEqual(data.records[0].floats, floats.map(Math.fround));
  assert.equal(data.records[0].trailing, "05 ff 04 00 19 00 64 00");
  assert.equal(data.records[1].id, 2);
  assert.equal(data.records[1].floats.length, 15);
});

test("SWG detects big-endian files from the header and decodes them identically", () => {
  const floats = [10, 5, 60, 60, 0.5, 1, 0.7];
  const record = {id: 3, code: 7, floats, trailing: TAIL};
  const little = parseSWG(buildSWG({records: [record]}));
  const big = parseSWG(buildSWG({endian: "big", headerWord: 20, records: [record]}));
  assert.equal(big.endianness, "big");
  assert.equal(big.headerWord, 20);
  assert.equal(big.name, "def013");
  assert.equal(big.records[0].id, little.records[0].id);
  assert.equal(big.records[0].code, little.records[0].code);
  assert.deepEqual(big.records[0].floats, little.records[0].floats);
  assert.equal(big.records[0].trailing, little.records[0].trailing,
    "the 8 trailing bytes are endianness-invariant");
});

test("SWG resolves an empty ambiguous count with the header word", () => {
  assert.equal(parseSWG(buildSWG({records: []})).endianness, "little");
  assert.equal(parseSWG(buildSWG({endian: "big", records: []})).endianness, "big");
});

test("SWG rejects a record count that does not match the file size", () => {
  const file = buildSWG({records: [{id: 1}], count: 2});
  assert.throws(() => parseSWG(file), /record count does not match the file size/);
});

test("SWG rejects a record section that is not a multiple of 72 bytes", () => {
  const file = Buffer.concat([buildSWG({records: [{id: 1}]}), Buffer.alloc(4)]);
  assert.throws(() => parseSWG(file), /multiple of 72/);
});

test("SWG rejects truncation, bad magic and non-binary input", () => {
  assert.throws(() => parseSWG(Buffer.alloc(0)), /SWG binary range/);
  assert.throws(() => parseSWG(Buffer.alloc(19)), /SWG binary range/);
  const bad = buildSWG({records: [{id: 1}]});
  bad.write("SWGR", 0, "ascii");
  assert.throws(() => parseSWG(bad), /SWG shader parameter table/);
  assert.throws(() => parseSWG({}), /binary buffer/);
});

test("SWG validates the name field and its padding", () => {
  const bad = buildSWG({records: [{id: 1}]});
  bad.writeUInt8(0x1f, 12);
  assert.throws(() => parseSWG(bad), /name field/);
  const padding = buildSWG({name: "def", records: [{id: 1}]});
  padding.writeUInt8(1, 16);
  assert.throws(() => parseSWG(padding), /padding/);
});

test("SWG warns about unknown header words and a non-zero header u16", () => {
  const data = parseSWG(buildSWG({headerWord: 16, zero: 1, records: [{id: 1}]}));
  assert.equal(data.headerWord, 16);
  assert.match(data.warnings.join(" "), /neither 12 nor 20/);
  assert.match(data.warnings.join(" "), /0x0A is 1/);
});

test("SWG accepts exactly the record cap and rejects one more", () => {
  const cap = 4096;
  assert.equal(parseSWG(buildSWG({records: Array.from({length: cap}, (_, i) => ({id: i}))})).recordCount, cap);
  assert.throws(() => parseSWG(buildSWG({records: Array.from({length: cap + 1}, (_, i) => ({id: i}))})),
    /record count exceeds the viewer limit/);
});

test("SWG reads a view with a non-zero byte offset", () => {
  const file = buildSWG({records: [{id: 9, code: 4, floats: [1.5], trailing: TAIL}]});
  const outer = Buffer.alloc(file.length + 11, 0xaa);
  file.copy(outer, 7);
  const view = new Uint8Array(outer.buffer, outer.byteOffset + 7, file.length);
  const data = parseSWG(view);
  assert.equal(data.records[0].id, 9);
  assert.equal(data.records[0].floats[0], 1.5);
  assert.equal(data.records[0].trailing, "05 ff 04 00 19 00 64 00");
});

test("SWG resolves a nonzero palindromic record count using the header word", () => {
  const records = Array.from({length: 257}, (_, i) => ({id: i, code: 0x1234, floats: [1.5]}));
  const data = parseSWG(buildSWG({endian: "big", headerWord: 12, records}));
  assert.equal(data.endianness, "big");
  assert.equal(data.records[256].id, 256);
  assert.equal(data.records[256].code, 0x1234);
  assert.equal(data.records[256].floats[0], 1.5);
});

test("SWG session estimate accounts for the entire retained backing buffer", () => {
  const file = buildSWG({records: [{id: 1}]});
  const backing = new ArrayBuffer(file.length + 10000);
  const slice = new Uint8Array(backing, 123, file.length);
  slice.set(file);
  const data = parseSWG(slice);
  const compact = parseSWG(Uint8Array.from(file));
  assert.equal(estimateSWGBytes(data) - estimateSWGBytes(compact), 10000);
});

test("SWG session estimate counts the source once and grows with records", () => {
  const one = parseSWG(buildSWG({records: [{id: 1}]}));
  const two = parseSWG(buildSWG({records: [{id: 1}, {id: 2}]}));
  assert.ok(estimateSWGBytes(one) >= one.view.byteLength);
  assert.ok(estimateSWGBytes(two) > estimateSWGBytes(one));
});
