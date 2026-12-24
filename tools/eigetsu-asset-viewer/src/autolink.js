// SPDX-License-Identifier: GPL-3.0-only
// Resolve a G1M model's textures from the game folder the user opened.
//
// The chain is database-driven (verified offline against the extraction):
//   G1M file ID
//   -> kidsobjdb object whose KTGLModelDataResourceHash property holds it
//   -> Textures render-state object (TexturesRenderStateObjectHash)
//   -> KTID bind table file ID (TextureBindTableCSVFileResourceHash)
//   -> KTID 8-byte records {u32 slot, u32 texture object hash}
//   -> kidsobjdb texture object (KTGLTexContextResourceHash) -> G1T file ID
//
// Slot order defines the merged texture list order. A slot that cannot be
// resolved is omitted, so later stage indices shift; callers must surface
// the missing count instead of treating the shifted list as exact.
//
// This module contains no game data. Every user-visible value is computed
// from the payloads the user's folder provides, and every walk is bounded.

import {MODEL_STATE_CHAIN} from "./model-state.js";

// Property name hashes and object type hashes from the database schema. The
// model-state chain shares this object index, so its properties are retained
// here too; model-state.js owns their ids, resolution and evidence labels.
export const CHAIN = Object.freeze({
  modelData: 0x8AB68B3F,
  texturesState: 0xF92C5190,
  bindTable: 0x7A1E1EF8,
  texContext: 0x6C7321D2,
  // Stage scene tree reads the collision reference of the same Model records.
  g1co: 0x1E9DEBBD,
  typeModel: 0xD40B3C8F,
  typeTextures: 0x3059B9C3,
  typeTextureStatic: 0xFF7DBFD4,
  partsContainer: MODEL_STATE_CHAIN.modelPartsContainer,
  partsFolder: MODEL_STATE_CHAIN.modelPartsFolder,
  folderPartsSets: MODEL_STATE_CHAIN.folderPartsSets,
  grpTable: MODEL_STATE_CHAIN.modelGrpTable,
  hiParts: MODEL_STATE_CHAIN.containerHiParts,
  partsArray: MODEL_STATE_CHAIN.partsSetArray
});
const CHAIN_NAMES = Object.freeze([CHAIN.modelData, CHAIN.texturesState, CHAIN.bindTable, CHAIN.texContext,
  CHAIN.g1co, CHAIN.partsContainer, CHAIN.partsFolder, CHAIN.folderPartsSets, CHAIN.grpTable,
  CHAIN.hiParts, CHAIN.partsArray]);
const CHAIN_NAME_SET = new Set(CHAIN_NAMES);

// Bounds for one object-database scan and one chain resolution. The defaults
// are sized for a full PC game install and still cap pathological input.
export const AUTOLINK_LIMITS = Object.freeze({
  maxDatabaseFiles: 8192,
  maxDatabaseBytes: 512 * 1024 * 1024,
  maxRecords: 1000000,
  maxObjects: 400000,
  maxTables: 64,
  maxTableEntries: 65536,
  maxSlots: 65536,
  maxChainHops: 200000,
  maxG1T: 1024
});

// Value sizes from the kidsobjdb property type table. Types 6/7 (u64) and the
// opaque composite types 8/10/12/13 are advanced over but never matched
// against a 32-bit file ID.
const VALUE_SIZES = new Map([[0,1],[1,1],[2,2],[3,2],[4,4],[5,4],[6,8],[7,8],[8,4],[10,16],[12,8],[13,12]]);
// A single descriptor's value count is bounded by the payload size. Cap it so
// one malformed record cannot allocate an unbounded value array.
const MAX_PROPERTY_VALUES = 65536;

function mergedLimits(limits) {
  const out = {...AUTOLINK_LIMITS};
  if (limits && typeof limits === "object") {
    for (const key of Object.keys(out)) {
      const value = limits[key];
      if (Number.isSafeInteger(value) && value > 0) out[key] = value;
    }
  }
  return out;
}

const hex8 = value => "0x" + (value >>> 0).toString(16).padStart(8, "0");

// Accept a file ID as an unsigned integer or an 8-digit hexadecimal string.
export function normalizeFileId(value) {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 0xFFFFFFFF) {
    return value >>> 0;
  }
  if (typeof value === "string" && /^\s*(?:0x)?[0-9a-f]{1,8}\s*$/i.test(value)) {
    return parseInt(value.trim().replace(/^0x/i, ""), 16) >>> 0;
  }
  return null;
}

// Folder indexes store hexadecimal IDs, while database references are u32s.
export function indexFolderAssets(entries) {
  const assets = new Map();
  for (const entry of entries) {
    const id = normalizeFileId(entry?.fileId);
    if (id !== null && !assets.has(id)) assets.set(id, entry);
  }
  return assets;
}

function unique(values) {
  const seen = new Set(), out = [];
  for (const value of values) if (!seen.has(value)) { seen.add(value); out.push(value); }
  return out;
}

// Decode one kidsobjdb record's packed property values. Returns a Map of
// name hash -> numeric values, or null when a descriptor cannot be decoded
// exactly (unknown type or a value region that does not match its descriptors).
// With an "only" set, values are decoded only for those property names, but
// every descriptor is still validated and advanced over: the returned map has
// the same entries those names would have had without the filter.
export function decodeRecordProperties(record, view, only = null) {
  const start = record?.values?.offset, length = record?.values?.length;
  if (!view || !Number.isSafeInteger(start) || !Number.isSafeInteger(length) ||
      start < 0 || length < 0 || start + length > view.byteLength) return null;
  const end = start + length;
  let at = start;
  const properties = new Map();
  for (const descriptor of record.properties ?? []) {
    const size = VALUE_SIZES.get(descriptor.type);
    if (!size) return null;
    const count = descriptor.count;
    // Checking the whole span once is equivalent to the former per-value check.
    if (!Number.isSafeInteger(count) || count < 0 || at + size * count > end) return null;
    if ((!only || only.has(descriptor.name)) && descriptor.type <= 5) {
      const values = [], keep = Math.min(count, MAX_PROPERTY_VALUES);
      for (let i = 0; i < keep; i++) {
        const p = at + i * size;
        values.push(descriptor.type === 0 || descriptor.type === 1 ? view.getUint8(p)
          : descriptor.type === 2 || descriptor.type === 3 ? view.getUint16(p, true)
          : view.getUint32(p, true));
      }
      if (values.length) properties.set(descriptor.name, values);
    }
    at += size * count;
  }
  return at === end ? properties : null;
}

// Incremental object index. Callers feed parsed kidsobjdb records (or whole
// parsed payloads) while the source bytes are still available, and only the
// four chain-relevant properties of relevant objects are retained.
export function createObjectIndex(limits = {}) {
  const cap = mergedLimits(limits);
  const objectsByHash = new Map();
  let records = 0, objects = 0, files = 0, bytes = 0, skipped = 0, truncated = false, reason = null;
  const stop = message => {
    if (!truncated) { truncated = true; reason = message; }
    return false;
  };
  function addRecord(record, view) {
    if (truncated) return false;
    if (!record || typeof record !== "object" || !Array.isArray(record.properties)) {
      skipped++;
      return true;
    }
    if (records >= cap.maxRecords) return stop("Object database record cap reached.");
    records++;
    const properties = decodeRecordProperties(record, view, CHAIN_NAME_SET);
    if (!properties) { skipped++; return true; }
    const kept = new Map();
    for (const name of CHAIN_NAMES) {
      const values = properties.get(name);
      if (values?.length) kept.set(name, values);
    }
    if (!kept.size) return true;
    if (objects >= cap.maxObjects) return stop("Object index cap reached.");
    objects++;
    const entry = {object: record.object >>> 0, type: record.typeInfo >>> 0, props: kept};
    const list = objectsByHash.get(entry.object);
    if (list) list.push(entry);
    else objectsByHash.set(entry.object, [entry]);
    return true;
  }
  function addPayload(payload) {
    if (truncated) return false;
    if (!payload?.view || !Array.isArray(payload.records)) return true;
    if (files >= cap.maxDatabaseFiles) return stop("Object database file cap reached.");
    if (bytes + payload.view.byteLength > cap.maxDatabaseBytes) return stop("Object database byte cap reached.");
    files++;
    bytes += payload.view.byteLength;
    for (const record of payload.records) if (!addRecord(record, payload.view)) return false;
    return true;
  }
  function truncate(message) { stop(String(message || "Object database scan stopped.")); }
  function finish() {
    return {objectsByHash, records, objects, files, bytes, skipped, truncated, reason};
  }
  return {addRecord, addPayload, truncate, finish, limits: cap};
}

// Convenience wrapper for already-parsed kidsobjdb payloads.
export function buildKidsobjdbIndex(payloads, limits = {}) {
  const index = createObjectIndex(limits);
  for (const payload of payloads ?? []) if (!index.addPayload(payload)) break;
  return index.finish();
}

// A finished object index is pure metadata: u32 object/type/property hashes and
// their numeric values plus scan counters - no strings from the game data and
// no payload bytes. This version is part of the saved cache key: bump it when
// decodeRecordProperties or the retained chain changes (v4 retains the
// Model -> Folder PartsSet array used by the inferred reference appearance).
export const OBJECT_INDEX_VERSION = 4;
const isU32 = value => Number.isInteger(value) && value >= 0 && value <= 0xFFFFFFFF;

// Compact metadata form: [object hash, object type, flat [name, count, ...values]].
export function serializeObjectIndex(index) {
  if (!index || !(index.objectsByHash instanceof Map)) return null;
  const data = [];
  for (const [hash, list] of index.objectsByHash) {
    for (const entry of list) {
      const flat = [];
      for (const [name, values] of entry.props) flat.push(name, values.length, ...values);
      data.push([hash >>> 0, entry.type >>> 0, flat]);
    }
  }
  return {version: OBJECT_INDEX_VERSION, records: index.records, objects: index.objects,
    files: index.files, bytes: index.bytes, skipped: index.skipped,
    truncated: index.truncated === true, reason: index.reason ?? null, data};
}

// Rebuild a finished index from serializeObjectIndex output. Every field is
// validated and bounded; a malformed or foreign record returns null so the
// caller rebuilds instead of serving bad data.
export function restoreObjectIndex(serialized) {
  if (!serialized || serialized.version !== OBJECT_INDEX_VERSION ||
      !Array.isArray(serialized.data) || serialized.data.length > AUTOLINK_LIMITS.maxObjects ||
      !Number.isSafeInteger(serialized.objects) || serialized.objects !== serialized.data.length) return null;
  for (const key of ["records", "files", "bytes", "skipped"])
    if (!Number.isSafeInteger(serialized[key]) || serialized[key] < 0) return null;
  if (typeof serialized.truncated !== "boolean" ||
      !(serialized.reason === null || (typeof serialized.reason === "string" && serialized.reason.length <= 256))) return null;
  const objectsByHash = new Map();
  for (const row of serialized.data) {
    if (!Array.isArray(row) || row.length !== 3) return null;
    const [hash, type, flat] = row;
    if (!isU32(hash) || !isU32(type) || !Array.isArray(flat)) return null;
    const props = new Map();
    for (let i = 0; i < flat.length;) {
      const name = flat[i++], count = flat[i++];
      if (!CHAIN_NAME_SET.has(name) || !Number.isSafeInteger(count) || count <= 0 ||
          count > MAX_PROPERTY_VALUES || i + count > flat.length) return null;
      const values = [];
      for (let k = 0; k < count; k++) {
        const value = flat[i++];
        if (!isU32(value)) return null;
        values.push(value);
      }
      props.set(name, values);
    }
    if (!props.size) return null;
    const entry = {object: hash, type, props};
    const list = objectsByHash.get(hash);
    if (list) list.push(entry); else objectsByHash.set(hash, [entry]);
  }
  return {objectsByHash, records: serialized.records, objects: serialized.objects,
    files: serialized.files, bytes: serialized.bytes, skipped: serialized.skipped,
    truncated: serialized.truncated, reason: serialized.reason};
}

function asLookup(source) {
  if (source instanceof Map) return key => source.get(key) ?? null;
  if (typeof source === "function") return source;
  return () => null;
}
function asIdTest(source) {
  if (typeof source === "function") return source;
  const set = source instanceof Set ? source : Array.isArray(source) ? new Set(source) : null;
  return set ? id => set.has(id) : () => false;
}

// Resolve the ordered G1T file IDs for one G1M file ID.
//   kidsobjdb: iterable of parseKidsobjdb() results (ignored when objects is set)
//   objects:   a finished createObjectIndex()/buildKidsobjdbIndex() result
//   ktid:      Map<fileId, parseKTID()> or (fileId) => parseKTID()|null|Promise
//   g1t:       Set/array of available G1T file IDs or (fileId) => boolean
// Returns {g1tIds, missing, reason, truncated}. reason is null only when the
// whole chain resolved; missing entries describe each broken hop or slot.
export async function resolveModelTextures({g1mFileId, kidsobjdb = [], objects = null, ktid = null, g1t = null, limits = {}} = {}) {
  const cap = mergedLimits(limits);
  const g1m = normalizeFileId(g1mFileId);
  const g1tIds = [], missing = [];
  if (g1m === null) return {g1tIds, missing, reason: "No valid G1M file ID.", truncated: false};
  const index = objects?.objectsByHash ? objects : buildKidsobjdbIndex(kidsobjdb, cap);
  const lookupKtid = asLookup(ktid), hasG1t = asIdTest(g1t);
  let truncated = !!index.truncated, reason = index.truncated ? (index.reason ?? "Object database cap reached.") : null;
  const stop = message => { if (!truncated) { truncated = true; reason = message; } };

  const models = [];
  for (const entries of index.objectsByHash.values()) {
    for (const entry of entries) {
      if (entry.props.get(CHAIN.modelData)?.includes(g1m)) models.push(entry);
    }
  }
  if (!models.length) {
    const why = truncated ? reason : "No model object references this G1M file ID.";
    missing.push({hop: "model", fileId: g1m, message: why});
    return {g1tIds, missing, reason: why, truncated};
  }

  const seenTextures = new Set(), seenTables = new Set();
  let tables = 0, slots = 0, hops = 0;
  outer:
  for (const model of models) {
    const texturesHashes = unique(model.props.get(CHAIN.texturesState) ?? []);
    if (!texturesHashes.length) {
      missing.push({hop: "textures", object: model.object, message: "Model object has no Textures render-state reference."});
      continue;
    }
    for (const texturesHash of texturesHashes) {
      if (seenTextures.has(texturesHash)) continue;
      seenTextures.add(texturesHash);
      const texturesObjects = (index.objectsByHash.get(texturesHash) ?? []).filter(entry => entry.type === CHAIN.typeTextures);
      if (!texturesObjects.length) {
        missing.push({hop: "textures", object: texturesHash, message: "Textures object " + hex8(texturesHash) + " was not found."});
        continue;
      }
      for (const texturesObject of texturesObjects) {
        const ktidIds = unique(texturesObject.props.get(CHAIN.bindTable) ?? []);
        if (!ktidIds.length) {
          missing.push({hop: "ktid", object: texturesObject.object, message: "Textures object has no KTID bind-table reference."});
          continue;
        }
        for (const ktidId of ktidIds) {
          if (seenTables.has(ktidId)) continue;
          if (++tables > cap.maxTables) { stop("KTID table cap reached."); break outer; }
          seenTables.add(ktidId);
          let table = null;
          try { table = await lookupKtid(ktidId); } catch { table = null; }
          if (!table || !Array.isArray(table.records)) {
            missing.push({hop: "ktid", fileId: ktidId, message: "KTID file " + hex8(ktidId) + " was not found in the folder."});
            continue;
          }
          const count = Math.min(table.records.length, cap.maxTableEntries);
          if (table.records.length > cap.maxTableEntries) stop("KTID record cap reached.");
          // Slot order defines the merged list order; the first record for a
          // repeated slot wins so the result stays deterministic.
          const bySlot = new Map();
          for (let i = 0; i < count; i++) {
            const record = table.records[i];
            if (!record || !Number.isSafeInteger(record.slot) || record.slot < 0) continue;
            if (!bySlot.has(record.slot)) bySlot.set(record.slot, record.object);
          }
          if (!bySlot.size) {
            missing.push({hop: "ktid", fileId: ktidId, message: "KTID bind table has no records."});
            continue;
          }
          for (const slot of [...bySlot.keys()].sort((a, b) => a - b)) {
            if (++slots > cap.maxSlots) { stop("KTID slot cap reached."); break outer; }
            if (++hops > cap.maxChainHops) { stop("Texture chain hop cap reached."); break outer; }
            if (g1tIds.length >= cap.maxG1T) { stop("Resolved texture cap reached."); break outer; }
            const objectHash = bySlot.get(slot);
            const textureObjects = (index.objectsByHash.get(objectHash) ?? []).filter(entry => entry.type === CHAIN.typeTextureStatic);
            if (!textureObjects.length) {
              missing.push({hop: "texture", fileId: ktidId, slot, object: objectHash, message: "Texture object " + hex8(objectHash) + " was not found."});
              continue;
            }
            let resolved = null;
            for (const textureObject of textureObjects) {
              for (const value of textureObject.props.get(CHAIN.texContext) ?? []) {
                if (hasG1t(value)) { resolved = value; break; }
              }
              if (resolved !== null) break;
            }
            if (resolved === null) {
              missing.push({hop: "g1t", fileId: ktidId, slot, object: objectHash, message: "No G1T file was found for slot " + slot + "."});
              continue;
            }
            g1tIds.push(resolved);
          }
          if (truncated) break outer;
        }
      }
    }
  }
  if (!truncated && missing.length) {
    reason = missing.length + " texture " + (missing.length === 1 ? "reference could" : "references could") + " not be resolved.";
  }
  return {g1tIds, missing, reason, truncated};
}
