// SPDX-License-Identifier: GPL-3.0-only
// Bounded, read-only kidsobjdb object database decoder and inspector helpers.
//
// Grammar validated against 3,775 corpus files / 625,107 records (see
// verification/kidsobjdb-grammar-2026-12-22.md):
//   header  "_DOK" + version "0000" + u32 headerSize (28) + u32 platform (10)
//           + u32 entryCount + u32 nameKtid + u32 totalSize
//   record  char8 tag+version ("IDOK"/"RDOK" + 4-char version), u32 size,
//           IDOK: u32 object, u32 typeInfo, u32 columns
//           RDOK: u32 object, u32 parentFile, u32 parentObject, u32 columns
//           12-byte descriptors {u32 type, u32 rows, u32 propertyId}
//           rows x value bytes, descriptor by descriptor
//   next record at align4(start + size); records tile every file to EOF.
// Ten value types occur: Bool, Byte, Int16, UInt16, Int32, UInt32, Float32,
// Vector2, Vector3, Vector4. Their widths solve 625,107/625,107 record size
// equations, 0 inconsistent. Type names are the public enum labels
// (External attribution); the widths are Verified from the data.
//
// Every field is labelled: the container/header/record framing and the value
// widths are Verified; the obj-* name table is Strongly supported; the header
// NameKTID and the OID object hash space remain Unknown.

export const KIDSOBJDB_MAGIC = "_DOK";
export const KIDSOBJDB_HEADER_SIZE = 28;
export const KIDSOBJDB_PLATFORM_WINDOWS = 10;

// Full records retain descriptors and decoded values, so they stay capped.
export const MAX_KIDSOBJDB_RECORDS = 4096;
// Compact records keep 8 u32 words per record (32 bytes) in one typed array,
// so the cap can exceed the largest corpus file (107,353 records) and is
// bounded at 1M records = 32 MiB of metadata.
export const MAX_KIDSOBJDB_COMPACT_RECORDS = 1048576;
export const MAX_KIDSOBJDB_PROPERTIES = 4096;
export const KIDSOBJDB_VALUE_HEX = 64;
export const MAX_KIDSOBJDB_VALUES = 64;
export const MAX_KIDSOBJDB_VALUES_TOTAL = 8192;

// Name table: WorldPQ (C4B9B28D) records carry one Byte array property
// C69EB271 holding an obj-* name (5,128 entries, 2,798 distinct).
export const KIDSOBJDB_NAME_TABLE = Object.freeze({property: 0xC69EB271, type: 0xC4B9B28D});
// Public-schema property names used by the inspector (External attribution:
// RDBExplorer; a name is a label, not a proof of the field semantics).
export const KIDSOBJDB_PROPERTY_NAMES = Object.freeze(new Map([
  [0xC69EB271, "WorldPQ name table"],
  [0x0B6E1578, "DisplaysetObjectNameHash"],
  [0x193025DF, "G1SFileResourceHash"],
  [0x7A1E1EF8, "TextureBindTableCSVFileResourceHash"],
  [0xAD260326, "KTGLShaderBindTableResourceHash"],
  [0x07AAF542, "KTGLShaderBindTableResourceHashForSwap"],
  [0x6C7321D2, "KTGLTexContextResourceHash"],
  [0x8AB68B3F, "KTGLModelDataResourceHash"],
  [0xF92C5190, "TexturesRenderStateObjectHash"],
  [0xDB59AAFC, "KTGL3DShaderRenderStateObjectHash"],
  [0x05D92ACC, "Flag"],
  [0x9A6003BE, "Quaternion"],
  [0x27D889E5, "WorldPosition"],
  [0x3807D594, "ParentObjectName"],
  [0x71DD9B9A, "SelfHash"]
]));

export const KIDSOBJDB_EVIDENCE = Object.freeze({
  container: "Verified",
  header: "Verified",
  records: "Verified",
  valueKinds: "Verified",
  nameTable: "Strongly supported",
  headerNameKtid: "Unknown",
  oidHashSpace: "Unknown",
  rdokSemantics: "Unknown"
});

export const KIDSOBJDB_VALUE_KINDS = Object.freeze([
  {id: 0, name: "Bool", width: 1, components: 1},
  {id: 1, name: "Byte", width: 1, components: 1},
  {id: 2, name: "Int16", width: 2, components: 1},
  {id: 3, name: "UInt16", width: 2, components: 1},
  {id: 4, name: "Int32", width: 4, components: 1},
  {id: 5, name: "UInt32", width: 4, components: 1},
  {id: 8, name: "Float32", width: 4, components: 1},
  {id: 10, name: "Vector4", width: 16, components: 4},
  {id: 12, name: "Vector2", width: 8, components: 2},
  {id: 13, name: "Vector3", width: 12, components: 3}
]);
const VALUE_KIND_BY_ID = new Map(KIDSOBJDB_VALUE_KINDS.map(kind => [kind.id, kind]));
export function valueKind(type) {
  return VALUE_KIND_BY_ID.get(type) ?? null;
}
export function valueKindName(type) {
  return VALUE_KIND_BY_ID.get(type)?.name ?? "Unknown";
}

function viewOf(input) {
  if (input instanceof ArrayBuffer) return new DataView(input);
  if (ArrayBuffer.isView(input)) return new DataView(input.buffer, input.byteOffset, input.byteLength);
  throw new Error("Expected a binary buffer.");
}
function span(v, at, size, end = v.byteLength) {
  if (!Number.isSafeInteger(at) || !Number.isSafeInteger(size) || at < 0 ||
      size < 0 || at + size > end || end > v.byteLength) {
    throw new Error("Truncated or invalid kidsobjdb binary range.");
  }
}
function tag4(v, at, end) {
  span(v, at, 4, end);
  return String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));
}
function u32(v, at, end) {
  span(v, at, 4, end);
  return v.getUint32(at, true);
}
function limited(n, limit, label) {
  if (n > limit) throw new Error(label + " exceeds the viewer limit.");
  return n;
}
function fourCC(v, at) {
  const text = tag4(v, at);
  return /^[\x20-\x7e]{4}$/.test(text) ? text : "0x" + u32(v, at).toString(16).padStart(8, "0");
}
function hexBytes(v, at, length) {
  return Array.from(new Uint8Array(v.buffer, v.byteOffset + at, length),
    b => b.toString(16).padStart(2, "0")).join(" ");
}
const hex32 = n => "0x" + (n >>> 0).toString(16).padStart(8, "0");
export {hex32 as kidsobjdbHex32};

// The header is Verified in every corpus file; NameKTID is its own id
// namespace and stays Unknown.
export function readKidsobjdbHeader(input) {
  return readHeader(viewOf(input));
}
function readHeader(v) {
  if (v.byteLength < 4 || tag4(v, 0) !== KIDSOBJDB_MAGIC) {
    return {present: false, magic: null, version: null, headerSize: 0, platform: null,
      platformName: null, entryCount: null, nameKtid: null, nameKtidHex: null,
      nameKtidEvidence: "Unknown", totalSize: v.byteLength, warnings: []};
  }
  span(v, 0, KIDSOBJDB_HEADER_SIZE);
  const version = tag4(v, 4);
  if (version !== "0000") throw new Error("Unsupported kidsobjdb version " + JSON.stringify(version) + ".");
  const headerSize = u32(v, 8), platform = u32(v, 12), entryCount = u32(v, 16);
  const nameKtid = u32(v, 20), totalSize = u32(v, 24);
  if (headerSize < KIDSOBJDB_HEADER_SIZE || headerSize > v.byteLength)
    throw new Error("Invalid kidsobjdb header size " + headerSize + ".");
  if (totalSize !== v.byteLength)
    throw new Error("kidsobjdb header declares " + totalSize + " bytes but the payload has " + v.byteLength + ".");
  const warnings = [];
  if (platform !== KIDSOBJDB_PLATFORM_WINDOWS)
    warnings.push("Platform " + platform + " is not the surveyed platform 10.");
  return {present: true, magic: KIDSOBJDB_MAGIC, version, headerSize, platform,
    platformName: platform === KIDSOBJDB_PLATFORM_WINDOWS ? "WinMac" : "Unknown",
    entryCount, nameKtid, nameKtidHex: hex32(nameKtid), nameKtidEvidence: "Unknown",
    totalSize, warnings};
}

function readValue(v, at, kind) {
  switch (kind.id) {
    case 0: return v.getUint8(at);
    case 1: return v.getUint8(at);
    case 2: return v.getInt16(at, true);
    case 3: return v.getUint16(at, true);
    case 4: return v.getInt32(at, true);
    case 5: return v.getUint32(at, true);
    case 8: return v.getFloat32(at, true);
    case 10: case 12: case 13: {
      const out = [];
      for (let i = 0; i < kind.components; i++) out.push(v.getFloat32(at + i * 4, true));
      return out;
    }
    default: return null;
  }
}

// Read one record at an offset. Values are decoded descriptor by descriptor
// with a bounded preview; the size equation is always validated when every
// descriptor type is known (a mismatch is rejected).
export function readKidsobjdbRecord(input, offset, options = {}) {
  const v = input instanceof DataView ? input : viewOf(input);
  return readRecord(v, offset, 0, options);
}
function readRecord(v, at, index, options) {
  const decodeValues = options.decodeValues !== false;
  const valuesHex = options.valuesHex !== false;
  const maxValuesPerProperty = options.maxValuesPerProperty ?? MAX_KIDSOBJDB_VALUES;
  const maxValuesTotal = options.maxValuesTotal ?? MAX_KIDSOBJDB_VALUES_TOTAL;
  // With decodeOnly, only the named properties are decoded; every descriptor is
  // still advanced over and validated, so callers can read one late property
  // without paying for the whole record.
  const decodeOnly = options.decodeOnly instanceof Set ? options.decodeOnly : null;
  span(v, at, 8);
  const kind = tag4(v, at);
  if (kind !== "IDOK" && kind !== "RDOK")
    throw new Error("Unknown kidsobjdb record tag " + JSON.stringify(kind) + ".");
  const version = fourCC(v, at + 4), size = u32(v, at + 8);
  const head = kind === "IDOK" ? 24 : 28;
  if (size < head) throw new Error("Invalid kidsobjdb record size " + size + " at offset " + at + ".");
  span(v, at, size);
  const object = u32(v, at + 12);
  const typeInfo = kind === "IDOK" ? u32(v, at + 16) : null;
  const parentFile = kind === "RDOK" ? u32(v, at + 16) : null;
  const parentObject = kind === "RDOK" ? u32(v, at + 20) : null;
  const columnCount = limited(u32(v, at + head - 4), MAX_KIDSOBJDB_PROPERTIES, "kidsobjdb property count");
  const descriptorsAt = at + head;
  span(v, descriptorsAt, columnCount * 12, at + size);
  const valuesAt = descriptorsAt + columnCount * 12;
  const valuesLength = at + size - valuesAt;
  const properties = [];
  let known = true, valueOffset = valuesAt;
  for (let i = 0; i < columnCount; i++) {
    const p = descriptorsAt + i * 12;
    const type = u32(v, p, at + size), count = u32(v, p + 4, at + size), name = u32(v, p + 8, at + size);
    const kindDef = valueKind(type);
    const descriptor = {type, count, name, kind: kindDef?.name ?? "Unknown",
      width: kindDef?.width ?? null, valueOffset: null, valueLength: null,
      decoded: null, decodedCount: 0, truncated: false};
    if (kindDef && known) {
      descriptor.valueOffset = valueOffset;
      descriptor.valueLength = kindDef.width * count;
      valueOffset += descriptor.valueLength;
    } else known = false;
    properties.push(descriptor);
  }
  const consistent = known ? valueOffset === valuesAt + valuesLength : null;
  if (consistent === false)
    throw new Error("kidsobjdb record value size mismatch: descriptors need " +
      (valueOffset - valuesAt) + " bytes but the record has " + valuesLength + ".");
  let budget = maxValuesTotal;
  for (const p of properties) {
    if (!decodeValues || !p.width || budget <= 0 || (decodeOnly && !decodeOnly.has(p.name))) continue;
    const kindDef = valueKind(p.type);
    const keep = Math.min(p.count, maxValuesPerProperty, budget);
    const decoded = [];
    for (let i = 0; i < keep; i++) decoded.push(readValue(v, p.valueOffset + i * kindDef.width, kindDef));
    p.decoded = decoded;
    p.decodedCount = decoded.length;
    p.truncated = decoded.length < p.count;
    budget -= decoded.length;
  }
  const shown = valuesHex ? Math.min(valuesLength, KIDSOBJDB_VALUE_HEX) : 0;
  return {index, offset: at, size, alignedSize: size + ((4 - size % 4) % 4), kind, version,
    object, objectHex: hex32(object),
    typeInfo, typeInfoHex: typeInfo === null ? null : hex32(typeInfo),
    parentFile, parentFileHex: parentFile === null ? null : hex32(parentFile),
    parentObject, parent: parentObject,
    columnCount, properties,
    values: {offset: valuesAt, length: valuesLength, layout: known ? "TYPED" : "UNKNOWN",
      consistent, hex: shown ? hexBytes(v, valuesAt, shown) : "",
      truncated: valuesLength > KIDSOBJDB_VALUE_HEX}};
}

function summarizeRecord(record) {
  return {index: record.index, offset: record.offset, size: record.size, kind: record.kind,
    version: record.version, object: record.object, objectHex: record.objectHex,
    typeInfo: record.typeInfo, typeInfoHex: record.typeInfoHex,
    parentFile: record.parentFile, parentFileHex: record.parentFileHex,
    parentObject: record.parentObject, parent: record.parent,
    columnCount: record.columnCount, descriptorCount: record.columnCount,
    valuesOffset: record.values.offset, valuesLength: record.values.length,
    valuesLayout: record.values.layout, valuesConsistent: record.values.consistent};
}

// Compact metadata: 8 u32 words per record in one growable typed array.
//   [offset, object, typeInfo|parentFile, parentObject, columns, size, kind, 0]
// kind is 0 for IDOK and 1 for RDOK. This is the bounded form the inspector
// uses: a 1M-record cap costs 32 MiB, independent of payload bytes.
const COMPACT_STRIDE = 8;
const C_OFFSET = 0, C_OBJECT = 1, C_TYPE = 2, C_PARENT = 3, C_COLUMNS = 4, C_SIZE = 5, C_KIND = 6;
// Decode the compact metadata for one record index into the normal summary
// shape. Every other field is re-read from the payload on demand.
export function compactRecord(compact, index) {
  if (!compact || !Number.isSafeInteger(index) || index < 0 || index >= compact.count)
    return null;
  const base = index * COMPACT_STRIDE, words = compact.words;
  const kind = words[base + C_KIND] === 0 ? "IDOK" : "RDOK";
  return {index, offset: words[base + C_OFFSET], kind,
    object: words[base + C_OBJECT], objectHex: hex32(words[base + C_OBJECT]),
    typeInfo: kind === "IDOK" ? words[base + C_TYPE] : null,
    typeInfoHex: kind === "IDOK" ? hex32(words[base + C_TYPE]) : null,
    parentFile: kind === "RDOK" ? words[base + C_TYPE] : null,
    parentFileHex: kind === "RDOK" ? hex32(words[base + C_TYPE]) : null,
    parentObject: kind === "RDOK" ? words[base + C_PARENT] : null,
    parent: kind === "RDOK" ? words[base + C_PARENT] : null,
    columnCount: words[base + C_COLUMNS], size: words[base + C_SIZE]};
}
export function compactCount(compact) {
  return compact?.count ?? 0;
}

// Walk the payload. Options:
//   maxRecords   full records default 4096, compact records default 1M
//   onRecord     streaming visitor; nothing is retained when it is set
//   compact      store 32-byte-per-record metadata instead of record objects
//   summaryOnly  retain summary records (no descriptors or decoded values)
//   decodeValues / valuesHex / maxValuesPerProperty / maxValuesTotal
export function parseKidsobjdb(input, options = {}) {
  const v = viewOf(input);
  const compact = options.compact === true;
  const summaryOnly = options.summaryOnly === true;
  const maxRecords = options.maxRecords ??
    (compact ? MAX_KIDSOBJDB_COMPACT_RECORDS : MAX_KIDSOBJDB_RECORDS);
  const onRecord = options.onRecord ?? null;
  const header = readHeader(v);
  const records = [];
  const stats = {records: 0, idok: 0, rdok: 0, bytesWalked: 0, sizeErrors: 0,
    paddingErrors: 0, headerCountMatches: null, trailingBytes: 0};
  let words = null, capacity = 0;
  if (compact && !onRecord) {
    capacity = Math.min(1024, maxRecords);
    words = new Uint32Array(capacity * COMPACT_STRIDE);
  }
  const grow = needed => {
    if (needed <= capacity) return;
    let next = capacity;
    while (next < needed && next < maxRecords) next *= 2;
    next = Math.min(Math.max(next, needed), maxRecords);
    const grown = new Uint32Array(next * COMPACT_STRIDE);
    grown.set(words.subarray(0, stats.records * COMPACT_STRIDE));
    words = grown;
    capacity = next;
  };
  // Compact and summary records retain no descriptors or values, so the walk
  // skips value decoding unless a streaming visitor asks for full records.
  const recordOptions = (compact || summaryOnly) && !onRecord
    ? {...options, decodeValues: false, valuesHex: false}
    : options;
  let at = header.present ? header.headerSize : 0;
  while (at < v.byteLength) {
    limited(stats.records + 1, maxRecords, "kidsobjdb record count");
    const record = readRecord(v, at, stats.records, recordOptions);
    stats.records++;
    if (record.kind === "IDOK") stats.idok++; else stats.rdok++;
    if (onRecord) onRecord(record);
    else if (compact) {
      grow(stats.records);
      const base = (stats.records - 1) * COMPACT_STRIDE;
      words[base + C_OFFSET] = record.offset;
      words[base + C_OBJECT] = record.object;
      words[base + C_TYPE] = record.kind === "IDOK" ? record.typeInfo : record.parentFile;
      words[base + C_PARENT] = record.kind === "RDOK" ? record.parentObject : 0;
      words[base + C_COLUMNS] = record.columnCount;
      words[base + C_SIZE] = record.size;
      words[base + C_KIND] = record.kind === "IDOK" ? 0 : 1;
    } else records.push(summaryOnly ? summarizeRecord(record) : record);
    const pad = (4 - record.size % 4) % 4;
    for (let i = 0; i < pad; i++) {
      const position = at + record.size + i;
      if (position < v.byteLength && v.getUint8(position) !== 0) stats.paddingErrors++;
    }
    at += record.size;
    if (at < v.byteLength) {
      at += pad;
      if (at > v.byteLength) throw new Error("kidsobjdb record padding extends past the end of the payload.");
    }
  }
  stats.bytesWalked = at;
  stats.trailingBytes = v.byteLength - at;
  if (header.present) {
    stats.headerCountMatches = header.entryCount === stats.records;
    if (!stats.headerCountMatches)
      header.warnings.push("Header entry count " + header.entryCount + " does not match " + stats.records + " record(s) read.");
  }
  const compactResult = compact && !onRecord
    ? {stride: COMPACT_STRIDE, count: stats.records, words: words.subarray(0, stats.records * COMPACT_STRIDE)}
    : null;
  return {kind: "kidsobjdb", format: "kidsobjdb", header, records, compact: compactResult,
    stats, evidence: KIDSOBJDB_EVIDENCE, view: v};
}

// Decode the obj-* name table from the C4B9B28D WorldPQ records. The strings
// and counts are Verified; the chain from names to models is Strongly
// supported (prior character-names report).
export function buildNameTable(view, records, {maxNames = 8192, maxNameLength = 256} = {}) {
  const names = new Map();
  let scanned = 0, truncated = false;
  for (const record of nameTableCandidates(records)) {
    if (record.typeInfo !== KIDSOBJDB_NAME_TABLE.type) continue;
    scanned++;
    if (names.size >= maxNames) { truncated = true; break; }
    let full;
    try {
      full = readKidsobjdbRecord(view, record.offset,
        {decodeOnly: new Set([KIDSOBJDB_NAME_TABLE.property]),
          maxValuesPerProperty: maxNameLength, maxValuesTotal: maxNameLength});
    } catch { continue; }
    for (const property of full.properties) {
      if (property.name !== KIDSOBJDB_NAME_TABLE.property) continue;
      const text = byteArrayText(property.decoded, maxNameLength);
      if (text) names.set(record.object, text);
    }
  }
  return {names, scanned, truncated};
}
// Yield WorldPQ candidates from a record array or compact metadata without
// materialising every compact record.
function* nameTableCandidates(records) {
  if (Array.isArray(records)) { yield* records; return; }
  if (!records?.words) return;
  for (let i = 0; i < records.count; i++) {
    const base = i * records.stride;
    if (records.words[base + C_KIND] === 0 && records.words[base + C_TYPE] === KIDSOBJDB_NAME_TABLE.type) {
      yield {index: i, object: records.words[base + C_OBJECT], offset: records.words[base + C_OFFSET],
        typeInfo: KIDSOBJDB_NAME_TABLE.type};
    }
  }
}
// First compact record matching a predicate, without building the whole list.
export function findCompactRecord(compact, predicate) {
  if (!compact?.words) return null;
  for (let i = 0; i < compact.count; i++) {
    const record = compactRecord(compact, i);
    if (predicate(record)) return record;
  }
  return null;
}
// Printable byte array to text up to the first NUL; null when not text.
export function byteArrayText(values, maxLength = 256) {
  if (!Array.isArray(values) || !values.length) return null;
  let text = "";
  for (const byte of values) {
    if (text.length >= maxLength) break;
    if (byte === 0) break;
    if (!Number.isInteger(byte) || byte < 0x20 || byte > 0x7e) return null;
    text += String.fromCharCode(byte);
  }
  return text || null;
}

// Resolve an RDOK record's parent chain. `lookup` is a Map or function from
// parent file id to that database's compact or summary records. Each hop is
// labelled: Verified when the parent IDOK record is found, Unknown otherwise.
export function resolveParentChain(record, lookup, {maxDepth = 8} = {}) {
  const hops = [];
  let current = record;
  const seen = new Set();
  while (current && current.kind === "RDOK" && hops.length < maxDepth) {
    const fileId = current.parentFile >>> 0, objectId = current.parentObject >>> 0;
    const key = fileId + ":" + objectId;
    if (seen.has(key)) {
      hops.push({depth: hops.length + 1, fileId, fileIdHex: hex32(fileId), object: objectId,
        objectHex: hex32(objectId), fileAvailable: true, found: false, kind: null,
        typeInfo: null, evidence: "Unknown", note: "Cycle in the parent chain."});
      break;
    }
    seen.add(key);
    const database = typeof lookup === "function" ? lookup(fileId) : lookup?.get?.(fileId) ?? null;
    const target = database?.records?.find(row => row.kind === "IDOK" && row.object === objectId) ?? null;
    hops.push({depth: hops.length + 1, fileId, fileIdHex: hex32(fileId), object: objectId,
      objectHex: hex32(objectId), fileAvailable: !!database, found: !!target,
      kind: target?.kind ?? null, typeInfo: target?.typeInfo ?? null,
      evidence: target ? "Verified" : database ? "Unknown" : "Unknown",
      note: target ? "IDOK record in the parent file."
        : database ? "The parent file is loaded but has no matching IDOK record."
        : "The parent file is not available in this session."});
    current = target;
  }
  return {hops, resolved: hops.length > 0 && hops.at(-1).found,
    truncated: hops.length >= maxDepth && current?.kind === "RDOK"};
}

// Read the 32-byte set name at 0x10 of a G1S container without decoding its
// DXBC payload. Format detail from g1s.js (Verified).
export function readG1SSetName(input) {
  const v = viewOf(input);
  if (v.byteLength < 0x30) return null;
  if (tag4(v, 0) !== "_S2G") return null;
  let name = "";
  for (let i = 0; i < 32; i++) {
    const byte = v.getUint8(0x10 + i);
    if (byte === 0) break;
    if (byte < 0x20 || byte > 0x7e) return null;
    name += String.fromCharCode(byte);
  }
  return name || null;
}

// Evidence for each reference hop. Rates are from the 2026-12-22 grammar
// report: KTID object ids are IDOK ids 99.85%, SID column 1 values are IDOK
// ids 99.87%, and all 94 distinct KTGLShaderIDHash values occur in SID
// column 0 (94/94).
export const REFERENCE_HOP_EVIDENCE = Object.freeze({
  object: {evidence: "Verified", rate: "kidsobjdb record id"},
  name: {evidence: "Strongly supported", rate: "C69EB271 / C4B9B28D"},
  ktidObject: {evidence: "Verified", rate: "99.85% of KTID object ids are IDOK ids"},
  sidObject: {evidence: "Verified", rate: "99.87% of SID column 1 values are IDOK ids"},
  sidShader: {evidence: "Verified", rate: "94/94 KTGLShaderIDHash values occur in SID column 0"},
  g1sObject: {evidence: "partial", rate: "object -> G1SFileResourceHash resolves for 71.7%"},
  g1sName: {evidence: "Verified", rate: "32-byte G1S set name at 0x10"},
  ktidFile: {evidence: "Verified", rate: "KTGLShaderBindTableResourceHash -> KTID"},
  sidFile: {evidence: "partial", rate: "83.3% of SID file ids are referenced"},
  unknown: {evidence: "Unknown", rate: null}
});

// Label one u32 value against the id spaces the caller has loaded. The
// context maps are plain Maps/Sets so the function stays synchronous and
// testable; app.js fills them from the opened folder on demand.
export function referenceHops(value, context = {}) {
  const id = value >>> 0;
  const objects = context.objects ?? new Map();
  const names = context.names ?? new Map();
  const ktidObjects = context.ktidObjects ?? new Map();
  const sidRowsByObject = context.sidRowsByObject ?? new Map();
  const g1sByObject = context.g1sByObject ?? new Map();
  const ktidFiles = context.ktidFiles ?? new Set();
  const sidFiles = context.sidFiles ?? new Set();
  const g1sNames = context.g1sNames ?? new Map();
  const hops = [];
  const add = (space, label, hopValue, extra = {}) =>
    hops.push({space, label, value: hopValue, valueHex: typeof hopValue === "number" ? hex32(hopValue) : null,
      evidence: "Unknown", rate: null, ...extra});
  const push = (space, label, extra = {}) => add(space, label, id, extra);
  // The object -> SID bind table -> shader id -> G1S set name chain. Each hop
  // keeps its own evidence label and corpus rate.
  const addObjectChain = object => {
    const sidRows = sidRowsByObject.get(object) ?? [];
    if (sidRows.length) {
      add("sid-object", "SID col1 object", object,
        {evidence: "Verified", rate: REFERENCE_HOP_EVIDENCE.sidObject.rate});
      add("shader", "SID col0 shader id", sidRows[0].shader >>> 0,
        {evidence: "Verified", rate: REFERENCE_HOP_EVIDENCE.sidShader.rate});
    }
    const g1s = g1sByObject.get(object) ?? [];
    if (g1s.length) {
      add("g1s-object", "G1S file", g1s[0].fileId >>> 0,
        {evidence: "partial", rate: REFERENCE_HOP_EVIDENCE.g1sObject.rate});
      if (g1s[0].name) add("g1s-name", "G1S set name", g1s[0].name,
        {evidence: "Verified", rate: REFERENCE_HOP_EVIDENCE.g1sName.rate});
    }
  };
  if (objects.has(id)) {
    push("object", "IDOK object", {evidence: "Verified", rate: REFERENCE_HOP_EVIDENCE.object.rate});
    if (names.has(id)) push("name", "obj-* name", {value: names.get(id), valueHex: null,
      evidence: "Strongly supported", rate: REFERENCE_HOP_EVIDENCE.name.rate});
    addObjectChain(id);
    return hops;
  }
  if (ktidObjects.has(id)) {
    push("ktid-object", "KTID object id", {evidence: "Verified", rate: REFERENCE_HOP_EVIDENCE.ktidObject.rate});
    addObjectChain(id);
    return hops;
  }
  if (ktidFiles.has(id)) {
    push("ktid-file", "KTID bind table", {evidence: "Verified", rate: REFERENCE_HOP_EVIDENCE.ktidFile.rate});
    // Follow the first object of the table so the chain is visible from a
    // file id; a table can hold thousands, so only one path is shown.
    const first = context.ktidObjectsByFile?.get(id)?.[0];
    if (first !== undefined) {
      add("ktid-object", "KTID object id", first, {evidence: "Verified", rate: REFERENCE_HOP_EVIDENCE.ktidObject.rate});
      addObjectChain(first);
    }
    return hops;
  }
  if (sidFiles.has(id)) {
    push("sid-file", "SID bind table", {evidence: "partial", rate: REFERENCE_HOP_EVIDENCE.sidFile.rate});
    return hops;
  }
  if (g1sNames.has(id)) {
    push("g1s-file", "G1S shader set", {value: g1sNames.get(id), valueHex: null,
      evidence: "Verified", rate: REFERENCE_HOP_EVIDENCE.g1sName.rate});
    return hops;
  }
  push("unknown", "no known id space", {evidence: "Unknown", rate: null});
  return hops;
}
