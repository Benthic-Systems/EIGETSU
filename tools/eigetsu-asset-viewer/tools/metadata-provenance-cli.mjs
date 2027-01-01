// SPDX-License-Identifier: GPL-3.0-only
// Runner and original in-memory fixtures. Importing this module runs nothing.
// No paths, stdin, environment or file sink.
import {hash} from "node:crypto";
import {Socket} from "node:net";
import {scan} from "./metadata-provenance.mjs";

const words = (...values) => {
  const b = Buffer.alloc(values.length * 4);
  values.forEach((n, i) => b.writeUInt32LE(n, i * 4));
  return b;
};
const pack = (...parts) => Buffer.concat(parts.map(p => Buffer.from(p)));
function file(id, kind, bytes) {
  return {id, kind, size: bytes.length, sha256: hash("sha256", bytes),
    fill: destination => bytes.copy(destination)};
}

// Keep the schema constants independent of the reader.
function record(object, type, ...links) {
  return pack("IDOK0100", words(24 + links.length * 16, object, type, links.length),
    ...links.map(([property]) => words(5, 1, property)),
    words(...links.map(([, value]) => value)));
}
function db(...records) {
  const body = Buffer.concat(records);
  return pack("_DOK0000", words(28, 10, records.length, 0, body.length + 28), body);
}
function texture(count) {
  return pack("GT1G0500", words(28 + 16 * count, 28 + 4 * count, count, 10, 0),
    Buffer.alloc(count * 4), words(...Array.from({length: count}, (_, i) => 4 * count + 8 * i)),
    Buffer.alloc(count * 8));
}
function section(kind, ...rows) {
  const body = Buffer.concat(rows);
  return pack(words(kind, body.length + 12, rows.length), body);
}
function model(test) {
  if (test === "material-cap" || test === "stage-cap") {
    const materials = test === "material-cap"
      ? section(0x10002, ...Array.from({length: 4097}, () => words(0)))
      : section(0x10002, words(0, 8193, 0, 0));
    return pack("_M1G7300", words(materials.length + 72, 24, 0, 1), "GM1G4400",
      words(materials.length + 48), Buffer.alloc(32), words(3), materials);
  }
  const materials = section(0x10002,
    words(0, 1, 0, 0, test === "stage-gap" ? 2 : 1, 3, 0),
    words(0, 2, 0, 0, 0, 1, 0, 65537, 8, 0));
  const groups = section(0x10003, words(0), words(0));
  const list = words(3, 0, 3, 0, 3);
  const strip = words(test === "bad-topology" ? 1 : 4, 3, 4, 3, 4);
  const extras = test === "join-cap" ? 2048 : 0;
  const submeshes = section(0x10008,
    pack(words(0, 0, 0, 0, 0, 0, test === "material-gap" ? 2 : 1, 0, 2 + extras),
      list, strip, ...Array(extras).fill(list)),
    pack(words(0, 0, 0, 0, 0, test === "group-gap" ? 2 : 1,
      test === "group-conflict" ? 1 : 0, 0, 1), list));
  const data = pack(materials, groups, submeshes);
  return pack("_M1G7300", words(data.length + 72, 24, 0, 1),
    "GM1G4400", words(data.length + 48), Buffer.alloc(32), words(3), data);
}

// Expected facts, specified without parsing or walking the generated inputs.
// Two source records, three primitives, five primitive-stage associations.
function reference() {
  const common = {target: 1, modelId: 11, modelDb: 2, modelOffset: 28,
    stateId: 12, stateDb: 2, stateOffset: 84, tableId: 3, entry: 0, textureDb: 6};
  const first = {source: 0, ordinal: 0, topology: 3, viewerIndex: 0, material: 1, group: 0};
  const extra = {...first, ordinal: 1, topology: 4, viewerIndex: 2};
  const last = {source: 1, ordinal: 0, topology: 3, viewerIndex: 1, material: 0, group: 1};
  const x = {stage: 0, slot: 0, layer: 0, stageType: 1, textureId: 13, fileId: 4, textureOffset: 28};
  const y = {stage: 1, slot: 1, layer: 1, stageType: 8, textureId: 14, fileId: 5, textureOffset: 68};
  return [
    {...common, ...last, ...y, stage: 0, layer: 0, stageType: 3},
    {...common, ...extra, ...x}, {...common, ...extra, ...y},
    {...common, ...first, ...x}, {...common, ...first, ...y}
  ];
}

// Stream the inventory. Only the generator reuses a template. Every row
// must pay for its own snapshot, digest and validation.
function* inventory(n) {
  const template = file(100, "G1T", texture(1));
  for (let i = 0; i < n; i++) yield {...template, id: 100 + i};
}
function bulk(id, start, n) {
  const b = Buffer.alloc(28 + n * 24);
  pack("_DOK0000", words(28, 10, n, 0, b.length)).copy(b);
  const row = record(1, 42);
  for (let i = 0; i < n; i++) {
    row.writeUInt32LE(start + i, 12);
    row.copy(b, 28 + 24 * i);
  }
  return file(id, "KIDSOBJDB", b);
}
function objectBulk(n) {
  const row = record(11, 0xd40b3c8f, [0x8ab68b3f, 1], [0xf92c5190, 12]);
  const b = Buffer.alloc(28 + n * row.length);
  pack("_DOK0000", words(28, 10, n, 0, b.length)).copy(b);
  for (let i = 0; i < n; i++) {
    row.writeUInt32LE(1000 + i, 12);
    row.copy(b, 28 + i * row.length);
  }
  return file(2, "KIDSOBJDB", b);
}
function descriptorBulk(id, start, n) {
  const row = record(1, 42, ...Array.from({length: 256}, (_, i) => [0x10000 + i, 1]));
  const b = Buffer.alloc(28 + n * row.length);
  pack("_DOK0000", words(28, 10, n, 0, b.length)).copy(b);
  for (let i = 0; i < n; i++) {
    row.writeUInt32LE(start + i, 12);
    row.copy(b, 28 + i * row.length);
  }
  return file(id, "KIDSOBJDB", b);
}
function* byteLimit() {
  for (let i = 0; i < 8; i++) {
    const b = Buffer.alloc(16 * 1024 * 1024);
    pack("_DOK0000", words(28, 10, 1, 0, b.length), "IDOK0100",
      words(b.length - 28, 100 + i, 42, 1, 1, b.length - 64, 1)).copy(b);
    yield file(100 + i, "KIDSOBJDB", b);
  }
  yield {...file(200, "G1T", texture(1)), fill: forbidden};
}
function forbidden() {
  throw new Error("PRIVATE_MARKER");
}

function fixture(test) {
  const owner = record(11, 0xd40b3c8f, [0x8ab68b3f, 1], [0xf92c5190, 12]);
  const state = record(12, 0x3059b9c3, [0x7a1e1ef8, 3]);
  const tex = record(13, 0xff7dbfd4, [0x6c7321d2, 4]);
  const other = record(14, 0xff7dbfd4, [0x6c7321d2, 5]);
  const slots = words(1, 14, 0, 13);
  const expected = reference();
  switch (test) {
    case "repeated-object": slots.writeUInt32LE(13, 4); break;
    case "repeated-file": other.writeUInt32LE(4, 36); break;
    case "zero-slot": slots.writeUInt32LE(0, 4); break;
    case "zero-link": state.writeUInt32LE(0, 36); break;
    case "slot-gap": slots.writeUInt32LE(2); break;
    case "duplicate-slot": slots.writeUInt32LE(0); break;
    case "missing-object": slots.writeUInt32LE(15, 4); break;
    case "wrong-object": slots.writeUInt32LE(12, 4); break;
    case "wrong-resource": tex.writeUInt32LE(3, 36); break;
    case "wrong-table": state.writeUInt32LE(4, 36); break;
    case "wrong-owner": owner.writeUInt32LE(42, 16); break;
    case "bad-descriptor": tex.writeUInt32LE(99, 24); break;
    case "bad-width": tex.writeUInt32LE(8, 24); break;
    case "bad-count": tex.writeUInt32LE(0xffffffff, 28); break;
    case "duplicate-property": owner.writeUInt32LE(0x8ab68b3f, 44); break;
    case "unsupported-record": owner.write("RDOK"); break;
    case "wrong-topology": expected[1].topology = 3; break;
    case "wrong-index": expected[1].viewerIndex = 1; break;
    case "wrong-material": expected[0].material = 1; break;
    case "wrong-texture": expected[0].fileId = 4; break;
    case "wrong-stage": expected[0].stageType = 8; break;
    case "missing-stage": expected.pop(); break;
    case "duplicate-reference": expected.push(expected[0]); break;
    case "extra-field": expected[0].name = "PRIVATE_MARKER"; break;
    case "invalid-identity": expected[0].source = -1; break;
    case "bad-entry": case "bad-type": case "bad-size": case "bad-digest": case "trailing":
    case "agree": case "large": case "join-cap": case "empty": case "incomplete":
    case "late-duplicate": case "duplicate-object": case "two-models": case "multi-entry":
    case "stage-gap": case "bad-topology": case "group-gap": case "group-conflict":
    case "material-gap": case "skipped": case "short-read": case "digest":
    case "records-cap": case "records-exact": case "file-cap": case "bytes-cap":
    case "files-cap": case "missing-file": case "path": case "read-once":
    case "multiple-links": case "empty-db": case "db-count": case "late-failure":
    case "missing-property": case "column-cap": case "zero-count": case "surplus-inventory":
    case "table-size": case "inventory-overrun": case "slot-cap": case "table-cap": case "bad-g1t-header":
    case "section-bounds": case "section-tiling": case "model-coverage":
    case "material-cap": case "stage-cap":
    case "objects-cap": case "descriptors-cap":
      break;
    default: return null;
  }
  const a = db(owner, state), b = db(tex, other);
  if (test === "db-count") b.writeUInt32LE(1, 16);
  const files = [file(1, "G1M", model(test)), file(2, "KIDSOBJDB", a),
    file(3, "KTID", slots), file(4, "G1T", texture(test === "multi-entry" ? 2 : 1)),
    file(5, "G1T", texture(1)), file(6, "KIDSOBJDB", b)];
  if (test === "missing-property") files[1] = file(2, "KIDSOBJDB", db(record(11, 0xd40b3c8f, [0xf92c5190, 12]), state));
  if (test === "column-cap") files[1] = file(2, "KIDSOBJDB", db(record(11, 42,
    ...Array.from({length: 257}, () => [0x11111111, 1]))));
  if (test === "zero-count") {
    // Zero values and a matching record size, so the reader accepts it.
    const invalid = record(11, 0xd40b3c8f, [0x8ab68b3f, 1]).subarray(0, 36);
    invalid.writeUInt32LE(36, 8);
    invalid.writeUInt32LE(0, 28);
    files[1] = file(2, "KIDSOBJDB", db(invalid, state));
  }
  if (test === "surplus-inventory") files.push(file(7, "G1T", texture(1)));
  if (test === "table-size") files[2] = file(3, "KTID", Buffer.alloc(7));
  if (test === "slot-cap") {
    const count = 65537, data = Buffer.alloc(count * 8);
    for (let i = 0; i < count; i++) { data.writeUInt32LE(i, i * 8); data.writeUInt32LE(1000 + i, i * 8 + 4); }
    files[2] = file(3, "KTID", data);
  }
  if (test === "table-cap") {
    for (let i = 0; i < 64; i++) files.push(file(100 + i, "KTID", words(0, 13)));
  }
  if (test === "bad-g1t-header") { const data = texture(1); data.write("GT1G0400"); files[3] = file(4, "G1T", data); }
  if (test === "section-bounds" || test === "section-tiling" || test === "model-coverage") {
    const data = model("agree");
    if (test === "section-bounds") data.writeUInt32LE(data.length, 76);
    if (test === "section-tiling") data.writeUInt32LE(data.readUInt32LE(76) + 1, 76);
    if (test === "model-coverage") { data.writeUInt32LE(0, 260 + 20); data.writeUInt32LE(1, 260 + 24); }
    files[0] = file(1, "G1M", data);
  }
  if (test === "objects-cap") files[1] = objectBulk(65537);
  const spec = {target: 1, count: files.length, files, reference: expected};
  switch (test) {
    case "bad-entry": {
      const bad = texture(1);
      bad.writeUInt32LE(0, 32);
      files[3] = file(4, "G1T", bad);
      break;
    }
    case "bad-type": files[3].kind = "PRIVATE_MARKER"; break;
    case "bad-size": files[0].size = NaN; break;
    case "bad-digest": files[0].sha256 = "PRIVATE_MARKER"; break;
    case "trailing": files[0] = file(1, "G1M", pack(model(test), words(0))); break;
    case "empty": return {...spec, files: [], count: 0};
    case "incomplete": return {...spec, count: 7};
    // One row more than declared. It must be refused before it is read.
    case "inventory-overrun":
      return {...spec, count: files.length,
        files: [...files, {...file(7, "G1T", texture(1)), fill: forbidden}]};
    case "missing-file": files.splice(4, 1); break;
    case "late-duplicate": files.push(file(4, "KTID", slots)); break;
    case "duplicate-object": files.push(file(7, "KIDSOBJDB", db(tex))); break;
    case "two-models": {
      const copy = Buffer.from(owner);
      copy.writeUInt32LE(15, 12);
      files.push(file(7, "KIDSOBJDB", db(copy)));
      break;
    }
    case "multiple-links": {
      const row = pack(tex, words(5));
      row.writeUInt32LE(44, 8);
      row.writeUInt32LE(2, 28);
      files[5] = file(6, "KIDSOBJDB", db(row, other));
      break;
    }
    case "empty-db": files.push(file(7, "KIDSOBJDB", db())); break;
    case "read-once": {
      let calls = 0;
      files[1].fill = out => ++calls === 1 ? a.copy(out) : forbidden();
      break;
    }
    case "skipped": files[5].fill = forbidden; break;
    case "short-read": files[5].fill = () => 0; break;
    case "digest": b[0] ^= 1; break;
    case "path": files[2].path = "../PRIVATE_MARKER"; break;
    case "file-cap": files[0].size = 16 * 1024 * 1024 + 1; files[0].fill = forbidden; break;
    case "bytes-cap": return {...spec, count: 9, files: byteLimit()};
    case "files-cap": return {...spec, count: 1_100_001, files: []};
    case "table-cap": return {...spec, count: files.length, files};
    case "descriptors-cap": return {...spec, count: 9, files: (function* () {
      yield* files;
      yield descriptorBulk(7, 100000, 2700);
      yield descriptorBulk(8, 102700, 2700);
      yield descriptorBulk(9, 105400, 2413);
    })()};
    case "records-exact": case "records-cap":
      files.push(bulk(7, 100, 500000), bulk(8, 500100, test === "records-cap" ? 499997 : 499996));
      break;
    case "large": case "late-failure":
      return {...spec, count: 1_000_006, files: (function* () {
        yield* files;
        yield* inventory(999999);
        yield test === "large" ? file(1000099, "G1T", texture(1)) : file(4, "G1T", texture(1));
      })()};
  }
  return {...spec, count: files.length};
}

// The only output is a single private in-memory report delivered to a
// terminal or pipe. Never open a path or write to an inherited regular file.
export function main(args) {
  if (!(process.stdout instanceof Socket)) {
    process.exitCode = 64;
    return;
  }
  try {
    const spec = args.length === 2 && args[0] === "--synthetic" ? fixture(args[1]) : null;
    if (!spec) {
      process.exitCode = 64;
      return;
    }
    const report = scan(spec);
    const scratch = Buffer.from(JSON.stringify(report) + "\n");
    if (scratch.length > 2 * 1024 * 1024) throw new Error();
    process.exitCode = report.outcome === "AGREE" ? 0 : 2;
    process.stdout.on("error", () => { process.exitCode = 70; });
    process.stdout.write(scratch);
  } catch {
    process.exitCode = 70;
  }
}
