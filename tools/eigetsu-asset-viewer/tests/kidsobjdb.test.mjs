// SPDX-License-Identifier: GPL-3.0-only
// Synthetic fixtures only (no game payloads) plus one corpus test that reads
// the private extraction in place and skips when it is absent.
import test from "node:test";
import assert from "node:assert/strict";
import {existsSync, readFileSync, readdirSync} from "node:fs";
import {join} from "node:path";
import {
  parseKidsobjdb, readKidsobjdbRecord, readKidsobjdbHeader, buildNameTable, resolveParentChain,
  referenceHops, readG1SSetName, compactRecord, compactCount, findCompactRecord, valueKind,
  KIDSOBJDB_NAME_TABLE, REFERENCE_HOP_EVIDENCE, MAX_KIDSOBJDB_RECORDS,
  MAX_KIDSOBJDB_COMPACT_RECORDS, KIDSOBJDB_VALUE_KINDS
} from "../src/kidsobjdb.js";

const hex32 = n => "0x" + (n >>> 0).toString(16).padStart(8, "0");

// Synthetic records: tag+version, u32 size, per-kind fields, u32 descriptor
// count, 12-byte descriptors and the descriptor values.
function valueBytes(descriptors) {
  const parts = [];
  for (const descriptor of descriptors) {
    const kind = valueKind(descriptor.type);
    for (const value of descriptor.values ?? []) {
      const bytes = Buffer.alloc(kind.width);
      switch (kind.id) {
        case 0: case 1: bytes.writeUInt8(value); break;
        case 2: bytes.writeInt16LE(value); break;
        case 3: bytes.writeUInt16LE(value); break;
        case 4: bytes.writeInt32LE(value); break;
        case 5: bytes.writeUInt32LE(value >>> 0); break;
        case 8: bytes.writeFloatLE(value); break;
        case 10: case 12: case 13: value.forEach((n, i) => bytes.writeFloatLE(n, i * 4)); break;
      }
      parts.push(bytes);
    }
  }
  return Buffer.concat(parts);
}
function rawRecord(kind, {version = "0000", object = 0x11111111, typeInfo = 0, parentFile = 0,
  parentObject = 0, descriptors = [], values = null} = {}) {
  const head = kind === "IDOK" ? 24 : 28;
  const bytes = values ?? valueBytes(descriptors);
  const size = head + descriptors.length * 12 + bytes.length;
  const record = Buffer.alloc(size);
  record.write(kind, 0, "ascii"); record.write(version, 4, "ascii"); record.writeUInt32LE(size, 8);
  record.writeUInt32LE(object >>> 0, 12);
  if (kind === "IDOK") record.writeUInt32LE(typeInfo >>> 0, 16);
  else { record.writeUInt32LE(parentFile >>> 0, 16); record.writeUInt32LE(parentObject >>> 0, 20); }
  record.writeUInt32LE(descriptors.length, head - 4);
  descriptors.forEach((descriptor, i) => {
    const at = head + i * 12;
    record.writeUInt32LE(descriptor.type, at);
    record.writeUInt32LE(descriptor.values?.length ?? 0, at + 4);
    record.writeUInt32LE(descriptor.name ?? 0, at + 8);
  });
  bytes.copy(record, head + descriptors.length * 12);
  return record;
}
function payload(records, {nameKtid = 0x00191e74, platform = 10, entryCount, totalSize} = {}) {
  const body = Buffer.concat(records.flatMap(record => [record, Buffer.alloc((4 - record.length % 4) % 4)]));
  const header = Buffer.alloc(28);
  header.write("_DOK0000", 0, "ascii");
  header.writeUInt32LE(28, 8); header.writeUInt32LE(platform, 12);
  header.writeUInt32LE(entryCount ?? records.length, 16);
  header.writeUInt32LE(nameKtid, 20);
  header.writeUInt32LE(totalSize ?? 28 + body.length, 24);
  return Buffer.concat([header, body]);
}

test("all ten value kinds decode with their verified widths", () => {
  const descriptors = [
    {type: 0, name: 1, values: [1, 0]},
    {type: 1, name: 2, values: [0x41, 0x42, 0]},
    {type: 2, name: 3, values: [-2]},
    {type: 3, name: 4, values: [65535]},
    {type: 4, name: 5, values: [-3]},
    {type: 5, name: 6, values: [0xDEADBEEF]},
    {type: 8, name: 7, values: [1.5]},
    {type: 10, name: 8, values: [[1, 2, 3, 4]]},
    {type: 12, name: 9, values: [[5, 6]]},
    {type: 13, name: 10, values: [[7, 8, 9]]}
  ];
  const db = parseKidsobjdb(payload([rawRecord("IDOK", {descriptors})]));
  assert.equal(db.stats.records, 1);
  const record = db.records[0];
  assert.equal(record.values.layout, "TYPED");
  assert.equal(record.values.consistent, true);
  assert.deepEqual(record.properties.map(p => p.kind),
    ["Bool", "Byte", "Int16", "UInt16", "Int32", "UInt32", "Float32", "Vector4", "Vector2", "Vector3"]);
  assert.deepEqual(record.properties.map(p => p.decoded),
    [[1, 0], [0x41, 0x42, 0], [-2], [65535], [-3], [0xDEADBEEF], [1.5],
      [[1, 2, 3, 4]], [[5, 6]], [[7, 8, 9]]]);
  assert.deepEqual(KIDSOBJDB_VALUE_KINDS.map(k => k.width), [1, 1, 2, 2, 4, 4, 4, 16, 8, 12]);
});

test("record sizing tiles a synthetic database with 0 inconsistent equations", () => {
  const records = [];
  const types = [0, 1, 2, 3, 4, 5, 8, 10, 12, 13];
  for (let i = 0; i < 200; i++) {
    const descriptors = [];
    for (let d = 0; d < i % 5; d++) {
      const type = types[(i + d) % types.length], kind = valueKind(type), rows = (i + d) % 4;
      descriptors.push({type, name: i * 16 + d, values: Array.from({length: rows}, (_, k) =>
        kind.components === 1 ? (type === 8 ? 0.5 : k) : Array.from({length: kind.components}, (_, c) => k + c))});
    }
    records.push(rawRecord(i % 3 ? "IDOK" : "RDOK",
      {object: 1000 + i, typeInfo: 7, parentFile: 0x00000ABC, parentObject: 999, descriptors}));
  }
  const bytes = payload(records);
  const db = parseKidsobjdb(bytes, {maxRecords: 1000});
  assert.equal(db.stats.records, 200);
  assert.equal(db.stats.sizeErrors, 0);
  assert.equal(db.stats.paddingErrors, 0);
  assert.equal(db.stats.bytesWalked, bytes.length);
  assert.equal(db.stats.trailingBytes, 0);
  assert.equal(db.header.entryCount, 200);
  assert.equal(db.stats.headerCountMatches, true);
  let expected = 28;
  for (const record of db.records) {
    assert.equal(record.offset, expected);
    expected += record.size + (4 - record.size % 4) % 4;
  }
  assert.equal(expected, bytes.length);
});

test("an inconsistent value size equation is rejected", () => {
  const record = rawRecord("IDOK", {descriptors: [{type: 5, name: 1, values: [1]}], values: Buffer.alloc(2)});
  assert.throws(() => parseKidsobjdb(record), /value size mismatch/);
});

test("an unknown descriptor type keeps the record bounded", () => {
  const record = rawRecord("IDOK", {descriptors: [{type: 99, name: 1, values: []}], values: Buffer.alloc(6)});
  const db = parseKidsobjdb(record);
  assert.equal(db.records[0].values.layout, "UNKNOWN");
  assert.equal(db.records[0].values.consistent, null);
  assert.equal(db.records[0].properties[0].kind, "Unknown");
});

test("the _DOK header decodes and NameKTID stays Unknown", () => {
  const bytes = payload([rawRecord("IDOK")], {nameKtid: 0x0029cb13});
  const db = parseKidsobjdb(bytes);
  assert.equal(db.header.present, true);
  assert.equal(db.header.version, "0000");
  assert.equal(db.header.headerSize, 28);
  assert.equal(db.header.platform, 10);
  assert.equal(db.header.platformName, "WinMac");
  assert.equal(db.header.entryCount, 1);
  assert.equal(db.header.nameKtid, 0x0029cb13);
  assert.equal(db.header.nameKtidEvidence, "Unknown");
  assert.equal(db.header.totalSize, bytes.length);
  assert.equal(db.stats.headerCountMatches, true);
  assert.deepEqual(readKidsobjdbHeader(bytes), db.header);
});

test("a bare IDOK/RDOK sequence has no header", () => {
  const db = parseKidsobjdb(rawRecord("IDOK"));
  assert.equal(db.header.present, false);
  assert.equal(db.stats.records, 1);
});

test("the header total size is validated", () => {
  assert.throws(() => parseKidsobjdb(payload([rawRecord("IDOK")], {totalSize: 1})), /declares 1 bytes/);
});

test("an entry-count mismatch is a warning, not a rejection", () => {
  const db = parseKidsobjdb(payload([rawRecord("IDOK")], {entryCount: 2}));
  assert.equal(db.stats.headerCountMatches, false);
  assert.match(db.header.warnings.join(" "), /entry count 2/);
});

test("compact metadata admits more than 4096 records with a fixed footprint", () => {
  const record = rawRecord("IDOK", {object: 7, typeInfo: 9});
  const bytes = Buffer.concat(Array(5000).fill(record));
  const db = parseKidsobjdb(bytes, {compact: true});
  assert.equal(db.records.length, 0);
  assert.equal(compactCount(db.compact), 5000);
  assert.equal(db.compact.stride, 8);
  assert.equal(db.compact.words.length, 5000 * db.compact.stride);
  const first = compactRecord(db.compact, 0);
  assert.equal(first.kind, "IDOK"); assert.equal(first.object, 7); assert.equal(first.typeInfo, 9);
  assert.equal(compactRecord(db.compact, 4999).object, 7);
  assert.equal(compactRecord(db.compact, 5000), null);
  assert.ok(findCompactRecord(db.compact, record => record.object === 7));
  assert.throws(() => parseKidsobjdb(bytes, {maxRecords: MAX_KIDSOBJDB_RECORDS}), /limit/);
  assert.ok(MAX_KIDSOBJDB_COMPACT_RECORDS > 5000);
});

test("onRecord streams without retaining records", () => {
  const records = [rawRecord("IDOK"), rawRecord("RDOK", {parentFile: 1, parentObject: 2})];
  const seen = [];
  const db = parseKidsobjdb(payload(records), {onRecord: record => seen.push(record.kind)});
  assert.deepEqual(seen, ["IDOK", "RDOK"]);
  assert.equal(db.records.length, 0);
  assert.equal(db.stats.records, 2);
});

test("an RDOK parent chain resolves through the filename hash part", () => {
  const parentFileId = 0x12dc4a1d;
  const parent = parseKidsobjdb(Buffer.concat([
    rawRecord("IDOK", {object: 0xAAAA0001, typeInfo: 0xD40B3C8F}),
    rawRecord("IDOK", {object: 0xAAAA0002, typeInfo: 0x3059B9C3})
  ]), {summaryOnly: true});
  const rdok = parseKidsobjdb(rawRecord("RDOK",
    {object: 0xBBBB0001, parentFile: parentFileId, parentObject: 0xAAAA0002})).records[0];
  const chain = resolveParentChain(rdok, fileId => fileId === parentFileId ? parent : null);
  assert.equal(chain.resolved, true);
  assert.equal(chain.hops.length, 1);
  assert.equal(chain.hops[0].fileId, parentFileId);
  assert.equal(chain.hops[0].object, 0xAAAA0002);
  assert.equal(chain.hops[0].typeInfo, 0x3059B9C3);
  assert.equal(chain.hops[0].evidence, "Verified");
  const missing = resolveParentChain(rdok, () => null);
  assert.equal(missing.resolved, false);
  assert.equal(missing.hops[0].evidence, "Unknown");
  assert.match(missing.hops[0].note, /not available/);
});

test("the obj-* name table is read from C4B9B28D records", () => {
  const name = Buffer.from("obj-s510-ArtBoard-back-01", "ascii");
  const world = rawRecord("IDOK", {object: 0x12340001, typeInfo: KIDSOBJDB_NAME_TABLE.type,
    descriptors: [{type: 1, name: 0x11111111, values: [1, 2, 3]},
      {type: 1, name: KIDSOBJDB_NAME_TABLE.property, values: [...name]}]});
  const other = rawRecord("IDOK", {object: 0x12340002, typeInfo: 1,
    descriptors: [{type: 1, name: KIDSOBJDB_NAME_TABLE.property, values: [0xff, 0xfe]}]});
  const db = parseKidsobjdb(payload([world, other]), {summaryOnly: true});
  const table = buildNameTable(db.view, db.records);
  assert.equal(table.names.get(0x12340001), "obj-s510-ArtBoard-back-01");
  assert.equal(table.names.has(0x12340002), false);
  const compact = parseKidsobjdb(payload([world, other]), {compact: true});
  const compactTable = buildNameTable(compact.view, compact.compact);
  assert.equal(compactTable.names.get(0x12340001), "obj-s510-ArtBoard-back-01");
});

test("reference hops carry an evidence label per space", () => {
  const object = 0x1000, shader = 0xD933A0C9, g1s = 0x2000;
  const context = {
    objects: new Set([object]),
    names: new Map([[object, "obj-test"]]),
    ktidObjects: new Map([[0x3000, {fileId: 0x4000, slot: 0}]]),
    ktidObjectsByFile: new Map([[0x4000, [0x3000]]]),
    sidRowsByObject: new Map([[object, [{fileId: 0x5000, shader}]],
      [0x3000, [{fileId: 0x5000, shader}]]]),
    g1sByObject: new Map([[object, [{fileId: g1s, name: "test_shader_set"}]],
      [0x3000, [{fileId: g1s, name: "test_shader_set"}]]]),
    ktidFiles: new Set([0x4000]),
    sidFiles: new Set([0x5000]),
    g1sNames: new Map([[g1s, "test_shader_set"]])
  };
  const hops = referenceHops(object, context);
  assert.deepEqual(hops.map(h => h.space), ["object", "name", "sid-object", "shader", "g1s-object", "g1s-name"]);
  assert.equal(hops[0].evidence, "Verified");
  assert.equal(hops[1].evidence, "Strongly supported");
  assert.match(hops[2].rate, /99\.87%/);
  assert.match(hops[3].rate, /94\/94/);
  assert.equal(hops[4].evidence, "partial");
  assert.equal(hops[5].value, "test_shader_set");
  const ktidHops = referenceHops(0x3000, context);
  assert.deepEqual(ktidHops.map(h => h.space),
    ["ktid-object", "sid-object", "shader", "g1s-object", "g1s-name"]);
  assert.match(ktidHops[0].rate, /99\.85%/);
  // A KTID file id follows its first object so the whole chain stays visible.
  assert.deepEqual(referenceHops(0x4000, context).map(h => h.space),
    ["ktid-file", "ktid-object", "sid-object", "shader", "g1s-object", "g1s-name"]);
  const sidHops = referenceHops(0x5000, context);
  assert.deepEqual(sidHops.map(h => h.space), ["sid-file"]);
  assert.equal(sidHops[0].evidence, "partial");
  const named = referenceHops(g1s, context);
  assert.deepEqual(named.map(h => h.space), ["g1s-file"]);
  assert.equal(named[0].value, "test_shader_set");
  const unknown = referenceHops(0xDEAD, context);
  assert.equal(unknown[0].space, "unknown");
  assert.equal(unknown[0].evidence, "Unknown");
  assert.equal(REFERENCE_HOP_EVIDENCE.unknown.evidence, "Unknown");
});

test("the G1S set name is read from the 0x10 field", () => {
  const bytes = Buffer.alloc(0x40);
  bytes.write("_S2G", 0); bytes.write("5000", 4); bytes.write("my_shader_set", 0x10, "ascii");
  assert.equal(readG1SSetName(bytes), "my_shader_set");
  assert.equal(readG1SSetName(Buffer.alloc(8)), null);
});

test("a record can be decoded on demand from its compact offset", () => {
  const record = rawRecord("IDOK", {object: 0x42,
    descriptors: [{type: 5, name: 0xABCD, values: [10, 20]}]});
  const db = parseKidsobjdb(payload([record]), {compact: true});
  const meta = compactRecord(db.compact, 0);
  const full = readKidsobjdbRecord(db.view, meta.offset);
  assert.equal(full.object, 0x42);
  assert.deepEqual(full.properties[0].decoded, [10, 20]);
});

// ---- Real corpus: read the private extraction in place, skip when absent ----
const CORPUS = "E:\\FateSR-Private-Extraction-f2daff3\\payloads";
function walk(dir, out = []) {
  for (const entry of readdirSync(dir, {withFileTypes: true})) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name.toLowerCase().endsWith(".kidsobjdb")) out.push(full);
  }
  return out;
}
test("real corpus: every kidsobjdb tiles exactly with the verified grammar",
  {skip: !existsSync(CORPUS) ? "extraction not present" : false, timeout: 600000}, () => {
    const files = walk(CORPUS);
    assert.equal(files.length, 3775);
    const byFileId = new Map(files.map(file =>
      [parseInt(/_([0-9a-f]{8})\.kidsobjdb$/i.exec(file)[1], 16), file]));
    let records = 0, idok = 0, rdok = 0, bytes = 0, names = 0;
    const distinctNames = new Set(), rdokSamples = [];
    for (const file of files) {
      const buffer = readFileSync(file);
      bytes += buffer.length;
      const db = parseKidsobjdb(buffer, {compact: true});
      assert.equal(db.header.present, true, file);
      assert.equal(db.stats.headerCountMatches, true, file);
      assert.equal(db.stats.sizeErrors, 0, file);
      assert.equal(db.stats.paddingErrors, 0, file);
      assert.equal(db.stats.trailingBytes, 0, file);
      records += db.stats.records; idok += db.stats.idok; rdok += db.stats.rdok;
      const table = buildNameTable(db.view, db.compact);
      for (const name of table.names.values()) { names++; distinctNames.add(name); }
      if (rdokSamples.length < 20) {
        for (let i = 0; i < db.compact.count && rdokSamples.length < 20; i++) {
          const record = compactRecord(db.compact, i);
          if (record.kind === "RDOK") rdokSamples.push(record);
        }
      }
    }
    assert.equal(bytes, 368792160);
    assert.equal(records, 625107);
    assert.equal(idok, 570498);
    assert.equal(rdok, 54609);
    // 5,128 obj-* name entries; the exact ASCII read yields 2,645 distinct
    // strings (the 2026-12-22 report's 2,798 counted a different set).
    assert.equal(names, 5128);
    assert.equal(distinctNames.size, 2645);
    // RDOK parents are IDOK records in the file named by the filename hash part.
    for (const record of rdokSamples) {
      const parentPath = byFileId.get(record.parentFile);
      assert.ok(parentPath, hex32(record.parentFile));
      const parent = parseKidsobjdb(readFileSync(parentPath), {compact: true});
      const chain = resolveParentChain(record, () =>
        ({records: {find: predicate => findCompactRecord(parent.compact, predicate)}}));
      assert.equal(chain.resolved, true, hex32(record.parentFile) + "/" + hex32(record.parentObject));
    }
  });