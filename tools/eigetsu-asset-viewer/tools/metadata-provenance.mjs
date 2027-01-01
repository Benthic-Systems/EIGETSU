// SPDX-License-Identifier: GPL-3.0-only
// Closed synthetic profile for #203. No filesystem, renderer or viewer state.
import {hash, createHash} from "node:crypto";
import {CHAIN as C} from "../src/autolink.js";
import {readKidsobjdbHeader, readKidsobjdbRecord} from "../src/kidsobjdb.js";

const MiB = 1024 * 1024;
export const LIMIT = Object.freeze({
  files: 1_100_000, bytes: 128 * MiB, databases: 8192, records: 1_000_000,
  descriptors: 2_000_000, objects: 65_536, tables: 64, slots: 65_536,
  materials: 4096, stages: 8192, submeshes: 4096, primitives: 8192,
  joins: 4096
});
const FILE_BYTES = 16 * MiB;
const KEYS = [C.modelData, C.texturesState, C.bindTable, C.texContext];
const REQUIRED = new Map([
  [C.typeModel, [C.modelData, C.texturesState]],
  [C.typeTextures, [C.bindTable]],
  [C.typeTextureStatic, [C.texContext]]
]);

// Never publish an exception message, input string or partial witness.
class Stop extends Error {
  constructor(reason, outcome) {
    super();
    this.reason = reason;
    this.outcome = outcome;
  }
}
function check(test, reason = "MALFORMED", outcome = "UNKNOWN") {
  if (!test) throw new Stop(reason, outcome);
}
function unique(map, key, reason) {
  check(!map.has(key), reason, "AMBIGUOUS");
}
const uint = n => Number.isInteger(n) && n >= 0 && n <= 0xffffffff && !Object.is(n, -0);
function shape(row, fields) {
  check(row && Object.getPrototypeOf(row) === Object.prototype &&
    Reflect.ownKeys(row).length === fields.length &&
    fields.every(k => Object.hasOwn(Object.getOwnPropertyDescriptor(row, k) ?? {}, "value")),
    "SCHEMA");
}

// Each descriptor is supplied by the built-in generator. Its producer gets
// one fixed-size destination. Copy once to discard producer aliases before
// hashing and parsing. Neither the producer nor a path appears in the report.
function snapshot(file, index, charge, digest) {
  shape(file, ["id", "kind", "size", "sha256", "fill"]);
  const {id, kind, size, sha256, fill} = file;
  check(uint(id) && id && ["G1M", "KIDSOBJDB", "KTID", "G1T"].includes(kind) &&
    uint(size) && size && typeof sha256 === "string" && sha256.length === 64 &&
    /^[0-9a-f]{64}$/.test(sha256) && typeof fill === "function", "SCHEMA");
  unique(index.resources, id, "DUPLICATE_RESOURCE");
  if (kind === "KIDSOBJDB") charge("databases", 1);
  if (kind === "KTID") charge("tables", 1);
  check(size <= FILE_BYTES, "FILE_CAP", "PARTIAL");
  charge("bytes", size);
  const scratch = Buffer.alloc(size);
  let received;
  try { received = fill(scratch); }
  catch { throw new Stop("READ_FAILED", "PARTIAL"); }
  check(received === size && scratch.length === size, "SHORT_READ", "PARTIAL");
  const bytes = Buffer.from(scratch);
  const actual = hash("sha256", bytes);
  check(actual === sha256, "DIGEST", "PARTIAL");
  digest.update([kind, id, size, actual].join("/") + "\n");
  return {bytes, id, kind};
}

function database(bytes, databaseId, index, charge) {
  const header = readKidsobjdbHeader(bytes);
  check(header.present && header.headerSize === 28 && !header.warnings.length &&
    header.entryCount > 0, "DB_HEADER");
  charge("records", header.entryCount);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  let at = header.headerSize;
  for (let i = 0; i < header.entryCount; i++) {
    check(at + 24 <= bytes.length && bytes.readUInt32LE(at) === 0x4b4f4449, "IDOK_REQUIRED");
    const columns = bytes.readUInt32LE(at + 20);
    check(columns <= 256, "COLUMN_CAP", "PARTIAL");
    charge("descriptors", columns);
    const r = readKidsobjdbRecord(view, at, {decodeValues: false, valuesHex: false});
    check(r.version === "0100" && r.object && r.typeInfo && at + r.alignedSize <= bytes.length,
      "DB_RECORD");
    unique(index.ids, r.object, "DUPLICATE_OBJECT");
    index.ids.add(r.object);
    const required = REQUIRED.get(r.typeInfo);
    const names = new Set(), links = new Map();
    for (const p of r.properties) {
      unique(names, p.name, "DUPLICATE_PROPERTY");
      names.add(p.name);
      check(p.count && p.width && p.valueOffset !== null, "DESCRIPTOR");
      if (!KEYS.includes(p.name)) continue;
      check(required?.includes(p.name) && p.type === 5, "PROPERTY_TYPE");
      check(p.count === 1, "MULTIPLE_LINKS", "AMBIGUOUS");
      const id = view.getUint32(p.valueOffset, true);
      check(id, "NULL_LINK");
      links.set(p.name, id);
    }
    check(r.values.consistent === true, "DB_RECORD");
    if (required) {
      check(links.size === required.length, "MISSING_PROPERTY");
      charge("objects", 1);
      index.objects.set(r.object, {type: r.typeInfo, links, database: databaseId, offset: at});
    }
    at += r.alignedSize;
  }
  check(at === bytes.length, "DB_COUNT");
}

function table(bytes, charge) {
  check(bytes.length > 0 && bytes.length % 8 === 0, "TABLE_SIZE");
  const count = bytes.length / 8;
  charge("slots", count);
  const slots = new Map();
  for (let i = 0; i < count; i++) {
    const slot = bytes.readUInt32LE(i * 8), object = bytes.readUInt32LE(i * 8 + 4);
    unique(slots, slot, "DUPLICATE_SLOT");
    check(slot < count && object, "SLOT_GAP");
    slots.set(slot, object);
  }
  return slots;
}

// The fixture has exactly the 28-byte G1T header, flags, offset table
// and bare eight-byte entry headers. No image data or format inference.
function entryCount(b) {
  const count = b.readUInt32LE(16), at = b.readUInt32LE(12);
  check(b.toString("latin1", 0, 8) === "GT1G0500" && b.readUInt32LE(8) === b.length &&
    count > 0 && count <= 4096 && at === 28 + 4 * count && b.length === 28 + 16 * count &&
    b.readUInt32LE(20) === 10 && b.readUInt32LE(24) === 0, "G1T_HEADER");
  for (let i = 0; i < count; i++) {
    const offset = b.readUInt32LE(at + 4 * i);
    check(b.readUInt32LE(28 + 4 * i) === 0 && offset === 4 * count + 8 * i &&
      b.readBigUInt64LE(at + offset) === 0n, "G1T_ENTRY");
  }
  return count;
}

// Strict metadata subset of formats.js. No vertex/index buffers. Sections
// must tile the chunk. Primitive ordinal and topology are distinct fields.
function model(b, charge) {
  const word = at => b.readUInt32LE(at);
  check(b.toString("latin1", 0, 8) === "_M1G7300" && word(8) === b.length &&
    word(12) === 24 && word(16) === 0 && word(20) === 1 &&
    b.toString("latin1", 24, 32) === "GM1G4400" && word(32) === b.length - 24 &&
    word(68) === 3, "MODEL_HEADER");
  let cursor = 72;
  function section(kind, parse) {
    const size = word(cursor + 4), end = cursor + size;
    check(word(cursor) === kind && size >= 12 && end <= b.length, "SECTION");
    cursor += 8;
    function take(n = 4) {
      const start = cursor;
      check(cursor + n <= end, "SECTION_RANGE");
      cursor += n;
      return word(start);
    }
    const count = take();
    check(count > 0, "EMPTY_SECTION");
    parse(count, take);
    check(cursor === end, "SECTION_SIZE");
  }
  const materials = [], primitives = [];
  let groups;
  section(0x10002, (n, take) => {
    charge("materials", n);
    for (let material = 0; material < n; material++) {
      take();
      const count = take();
      take(8);
      check(count, "EMPTY_MATERIAL");
      charge("stages", count);
      const stages = [];
      for (let stage = 0; stage < count; stage++) {
        const pair = take(), type = take(8) & 0xffff;
        stages.push({stage, slot: pair & 0xffff, layer: pair >>> 16, stageType: type});
      }
      materials.push(stages);
    }
  });
  section(0x10003, (n, take) => {
    check(n <= LIMIT.materials, "GROUP_CAP", "PARTIAL");
    groups = n;
    for (let i = 0; i < n; i++) check(take() === 0, "PARAMETERS_UNSUPPORTED");
  });
  const bindings = new Map();
  section(0x10008, (n, take) => {
    charge("submeshes", n);
    let extra = n;
    for (let source = 0; source < n; source++) {
      take(20);
      const group = take(), material = take();
      take();
      const count = take();
      check(count && group < groups && material < materials.length, "MATERIAL_BINDING");
      check(!bindings.has(material) || bindings.get(material) === group,
        "MULTIPLE_GROUPS", "AMBIGUOUS");
      bindings.set(material, group);
      charge("primitives", count);
      for (let ordinal = 0; ordinal < count; ordinal++) {
        const topology = take(), vs = take(), vc = take(), is = take(), ic = take();
        check((topology === 3 || topology === 4) && vc >= 3 && ic >= 3 &&
          (topology !== 3 || ic % 3 === 0) && vs + vc <= 2 ** 32 && is + ic <= 2 ** 32,
          "PRIMITIVE");
        primitives.push({source, ordinal, topology, viewerIndex: ordinal ? extra++ : source,
          material, group});
      }
    }
  });
  check(cursor === b.length && bindings.size === materials.length, "MODEL_COVERAGE");
  return {primitives, materials};
}

function resolve(index, target, charge) {
  const {objects, resources, tables, models} = index;
  function resource(id, kind) {
    check(resources.has(id), "MISSING_RESOURCE");
    check(resources.get(id) === kind, "RESOURCE_TYPE");
  }
  function object(id, type) {
    const item = objects.get(id);
    check(item && item.type === type, "OBJECT_TYPE");
    return item;
  }
  resource(target, "G1M");
  let modelId;
  for (const [id, item] of objects) {
    if (item.links.get(C.modelData) !== target) continue;
    check(modelId === undefined, "MULTIPLE_MODELS", "AMBIGUOUS");
    modelId = id;
  }
  const owner = object(modelId, C.typeModel);
  const stateId = owner.links.get(C.texturesState);
  const state = object(stateId, C.typeTextures);
  const tableId = state.links.get(C.bindTable);
  resource(tableId, "KTID");
  const slots = tables.get(tableId), bindings = [];
  const boundFiles = new Set();
  // Resolve even the slots no stage selects. Any hole could shift later
  // entries in the viewer's flattened load order.
  for (let slot = 0; slot < slots.size; slot++) {
    const textureId = slots.get(slot);
    const texture = object(textureId, C.typeTextureStatic);
    const fileId = texture.links.get(C.texContext);
    resource(fileId, "G1T");
    // Reusing one container could collapse entries in a deduplicating loader.
    unique(boundFiles, fileId, "REPEATED_BINDING");
    boundFiles.add(fileId);
    check(!index.multi.has(fileId), "MULTI_ENTRY", "AMBIGUOUS");
    bindings.push({textureId, fileId, entry: 0, textureDb: texture.database,
      textureOffset: texture.offset});
  }
  const {primitives, materials} = models.get(target);
  const rows = [];
  for (const p of primitives) {
    const stages = materials[p.material];
    charge("joins", stages.length);
    for (const stage of stages) {
      check(stage.slot < bindings.length, "STAGE_SLOT");
      rows.push({target, modelId, modelDb: owner.database, modelOffset: owner.offset,
        stateId, stateDb: state.database, stateOffset: state.offset, tableId,
        ...p, ...stage, ...bindings[stage.slot]});
    }
  }
  return rows;
}

// The reference is specified independently of the metadata writer. Equal
// lengths alone cannot detect swapped ownership, missing or surplus stages.
const FIELDS = [
  "target", "modelId", "modelDb", "modelOffset", "stateId", "stateDb", "stateOffset",
  "tableId", "source", "ordinal", "topology", "viewerIndex", "material", "group",
  "stage", "slot", "layer", "stageType", "textureId", "fileId", "entry", "textureDb", "textureOffset"
];
function compare(rows, reference) {
  check(Array.isArray(reference) && reference.length && reference.length <= LIMIT.joins, "REFERENCE");
  const expected = new Map();
  const key = r => [r.target, r.source, r.ordinal, r.stage].join("/");
  for (const r of reference) {
    shape(r, FIELDS);
    check(FIELDS.every(k => uint(r[k])), "REFERENCE");
    unique(expected, key(r), "DUPLICATE_REFERENCE");
    expected.set(key(r), r);
  }
  check(rows.length && rows.length === expected.size, "COVERAGE", "PARTIAL");
  let differences = 0;
  for (const r of rows) {
    const other = expected.get(key(r));
    check(other, "COVERAGE", "PARTIAL");
    expected.delete(key(r));
    const mismatches = FIELDS.filter(k => r[k] !== other[k]);
    if (mismatches.length) {
      r.mismatches = mismatches;
      differences++;
    }
  }
  check(!expected.size, "COVERAGE", "PARTIAL");
  return differences;
}

export function scan(fixture) {
  const used = Object.fromEntries(Object.keys(LIMIT).map(key => [key, 0]));
  const base = {schema: "synthetic-association/1", authority: "UNVERIFIED", used};
  function charge(key, amount) {
    check(uint(amount) && amount <= LIMIT[key] - used[key], key.toUpperCase() + "_CAP", "PARTIAL");
    used[key] += amount;
  }
  try {
    shape(fixture, ["target", "count", "files", "reference"]);
    const {target, count, files, reference} = fixture;
    check(uint(target) && target && uint(count) && count, "EMPTY_OR_INVALID", "PARTIAL");
    check(count <= LIMIT.files, "FILES_CAP", "PARTIAL");
    const digest = createHash("sha256");
    const index = {resources: new Map(), ids: new Set(), objects: new Map(),
      tables: new Map(), models: new Map(), multi: new Set()};
    for (const file of files) {
      check(used.files < count, "INVENTORY_COUNT", "PARTIAL");
      charge("files", 1);
      const {bytes, id, kind} = snapshot(file, index, charge, digest);
      index.resources.set(id, kind);
      switch (kind) {
        case "KIDSOBJDB":
          database(bytes, id, index, charge);
          break;
        case "G1M": index.models.set(id, model(bytes, charge)); break;
        case "KTID":
          index.tables.set(id, table(bytes, charge));
          break;
        case "G1T": if (entryCount(bytes) !== 1) index.multi.add(id); break;
      }
    }
    check(used.files === count && used.records, "INVENTORY_COUNT", "PARTIAL");
    const rows = resolve(index, target, charge);
    const differences = compare(rows, reference);
    return {...base, outcome: differences ? "CONTRADICT" : "AGREE", differences,
      inventorySha256: digest.digest("hex"),
      types: {modelId: C.typeModel, stateId: C.typeTextures, textureId: C.typeTextureStatic,
        target: "G1M", tableId: "KTID", fileId: "G1T"},
      properties: {target: C.modelData, stateId: C.texturesState, tableId: C.bindTable,
        fileId: C.texContext}, rows};
  } catch (error) {
    return {...base, outcome: error instanceof Stop ? error.outcome : "UNKNOWN",
      reason: error instanceof Stop ? error.reason : "INVALID_INPUT", rows: []};
  }
}
