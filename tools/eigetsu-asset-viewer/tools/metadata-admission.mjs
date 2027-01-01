// SPDX-License-Identifier: GPL-3.0-only
// Fail-closed metadata admission for #203. Synthetic profile only.
// No filesystem import, CLI, path input or viewer state: the caller injects a
// host, and a claim document names every byte range it relies on. See
// metadata-admission.md before proposing any real-file host.
import {hash} from "node:crypto";
import {CHAIN as C} from "../src/autolink.js";
import {readKidsobjdbHeader, readKidsobjdbRecord} from "../src/kidsobjdb.js";

const MiB = 1024 * 1024;
export const LIMIT = Object.freeze({document: MiB, files: 256, file: MiB, bytes: 4 * MiB,
  records: 65_536, rows: 8192, joins: 16_384});
// Real file and object IDs are 32-bit hashes. This ceiling keeps them out.
export const SYNTHETIC_ID_MAX = 0xffff;
// Resource type hashes, as indexed by src/fdata.js.
const KIND = new Map([[0x563bdef1, "G1M"], [0xafbec60c, "G1T"], [0xad57ebba, "G1T"],
  [0x20a6a0bb, "KIDSOBJDB"], [0x8e39aa37, "KTID"]]);
const LINKS = new Set([C.modelData, C.texturesState, C.bindTable, C.texContext]);
// Every claim row carries the exact offset and size of its source record.
const CLAIMS = {
  objects: ["object", "type", "file", "offset", "size"],
  slots: ["slot", "object", "texture", "file", "offset", "size"],
  stages: ["material", "stage", "slot", "layer", "type", "offset", "size"],
  primitives: ["source", "ordinal", "topology", "material", "group", "kind",
    "firstVertex", "vertices", "firstIndex", "indices", "offset", "size"]
};
const STABLE = ["device", "inode", "links", "size", "modified", "changed"];

class Stop extends Error {
  constructor(reason, outcome) { super(); this.reason = reason; this.outcome = outcome; }
}
function check(test, reason, outcome = "UNKNOWN") {
  if (!test) throw new Stop(reason, outcome);
}
const uint = n => Number.isInteger(n) && n >= 0 && n <= 0xffffffff;
const synthetic = n => uint(n) && n > 0 && n <= SYNTHETIC_ID_MAX;
function shape(row, fields) {
  check(row && typeof row === "object" && !Array.isArray(row) &&
    Object.keys(row).length === fields.length && fields.every(k => Object.hasOwn(row, k)), "SCHEMA");
}

// Canonical JSON only. Comparing the re-encoded text also rejects duplicate
// keys, alternate number spellings, a BOM and trailing data.
function readDocument(input, pin) {
  check(input instanceof Uint8Array && typeof pin === "string" && /^[0-9a-f]{64}$/.test(pin), "SCHEMA");
  check(input.length <= LIMIT.document, "DOCUMENT_CAP", "PARTIAL");
  const bytes = Buffer.from(input);
  check(hash("sha256", bytes) === pin, "DOCUMENT_DIGEST", "PARTIAL");
  const text = bytes.toString("utf8");
  let doc;
  try { doc = JSON.parse(text); } catch { throw new Stop("SCHEMA", "UNKNOWN"); }
  check(JSON.stringify(doc) === text && Buffer.from(text).equals(bytes), "NOT_CANONICAL");
  shape(doc, ["schema", "profile", "target", "files", ...Object.keys(CLAIMS)]);
  check(doc.schema === "metadata-admission/1", "SCHEMA");
  check(doc.profile === "synthetic", "REAL_INPUT_DISABLED");
  return doc;
}

// Everything knowable from the document is settled before the first host call.
function plan(doc, charge) {
  const {target, files} = doc;
  check(uint(target) && Array.isArray(files) && files.length, "SCHEMA");
  charge("files", files.length);
  let previous = 0;
  const kinds = new Map();
  for (const f of files) {
    shape(f, ["id", "type", "size", "sha256"]);
    check(uint(f.id) && uint(f.size) && f.size > 0 && typeof f.sha256 === "string" &&
      /^[0-9a-f]{64}$/.test(f.sha256), "SCHEMA");
    check(synthetic(f.id), "REAL_INPUT_DISABLED");
    check(KIND.has(f.type), "FILE_TYPE");
    check(!kinds.has(f.id), "DUPLICATE_FILE", "AMBIGUOUS");
    check(f.id > previous, "FILE_ORDER");
    previous = f.id;
    check(f.size <= LIMIT.file, "FILE_CAP", "PARTIAL");
    charge("bytes", f.size);
    kinds.set(f.id, KIND.get(f.type));
  }
  const count = kind => [...kinds.values()].filter(k => k === kind).length;
  check(kinds.get(target) === "G1M" && count("G1M") === 1 && count("KTID") === 1 &&
    count("KIDSOBJDB") > 0, "FILE_SET");
  for (const [name, fields] of Object.entries(CLAIMS)) {
    check(Array.isArray(doc[name]) && doc[name].length, name.toUpperCase() + "_COVERAGE", "PARTIAL");
    charge("rows", doc[name].length);
    for (const row of doc[name]) {
      shape(row, fields);
      check(fields.every(k => uint(row[k])), "SCHEMA");
    }
  }
  const perMaterial = new Map();
  for (const s of doc.stages) perMaterial.set(s.material, (perMaterial.get(s.material) ?? 0) + 1);
  for (const p of doc.primitives) charge("joins", perMaterial.get(p.material) ?? 0);
  return kinds;
}

function facts(source, direct) {
  const f = source();
  check(f && f.regular === true && (!direct || f.direct === true), "ALIAS");
  check(STABLE.every(k => typeof f[k] === "bigint") && f.inode > 0n, "IDENTITY");
  check(f.links === 1n, "ALIAS");
  return Object.fromEntries(STABLE.map(k => [k, f[k]]));
}
const same = (a, b) => STABLE.every(k => a[k] === b[k]);

// Locate exactly one candidate, bind its path identity to the open handle,
// read once with one spare byte to expose growth, then parse only the copy
// that was hashed. The caller repeats settle() after the last file.
function acquire(file, host, seen) {
  function locate() {
    const names = host.candidates({id: file.id, type: file.type});
    check(Array.isArray(names) && names.length, "MISSING_FILE", "PARTIAL");
    check(names.length === 1, "DUPLICATE_CANDIDATE", "AMBIGUOUS");
    return names[0];
  }
  const name = locate();
  const before = facts(() => host.facts(name), true);
  check(before.size === BigInt(file.size), "FILE_SIZE", "CONTRADICT");
  const identity = before.device + ":" + before.inode;
  check(!seen.has(identity), "ALIAS");
  seen.add(identity);
  const scratch = Buffer.alloc(file.size + 1);
  const handle = host.open(name);
  let received;
  try {
    check(same(before, facts(() => handle.facts(), false)), "CHANGED", "PARTIAL");
    received = handle.read(scratch);
  } finally { handle.close(); }
  check(received === file.size, "READ_SIZE", "PARTIAL");
  const bytes = Buffer.from(scratch.subarray(0, file.size));
  check(hash("sha256", bytes) === file.sha256, "FILE_DIGEST", "CONTRADICT");
  const settle = () => check(locate() === name &&
    same(before, facts(() => host.facts(name), true)), "CHANGED", "PARTIAL");
  settle();
  return {bytes, settle};
}

function database(bytes, file, index, charge) {
  const header = readKidsobjdbHeader(bytes);
  check(header.present && header.headerSize === 28 && !header.warnings.length, "DB_HEADER");
  charge("records", header.entryCount);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  let at = 28;
  for (let i = 0; i < header.entryCount; i++) {
    const r = readKidsobjdbRecord(view, at, {decodeValues: false, valuesHex: false});
    check(r.values.consistent === true && r.version === "0100", "DB_RECORD");
    check(synthetic(r.object), "REAL_INPUT_DISABLED");
    const links = new Map();
    for (const p of r.properties) {
      if (!LINKS.has(p.name)) continue;
      check(!links.has(p.name), "DUPLICATE_PROPERTY", "AMBIGUOUS");
      // Any other width could hide a second owner, so it is refused everywhere.
      check(p.width === 4, "LINK_TYPE");
      const values = [];
      for (let k = 0; k < p.count; k++) values.push(view.getUint32(p.valueOffset + k * 4, true));
      links.set(p.name, {type: p.type, values});
    }
    const row = {object: r.object, type: r.typeInfo ?? 0, file, offset: at, size: r.size, links};
    if (r.kind === "RDOK") index.inherited.add(r.parentObject);
    if (index.objects.has(r.object)) index.objects.get(r.object).push(row);
    else index.objects.set(r.object, [row]);
    at = Math.min(at + r.alignedSize, bytes.length);
  }
  check(at === bytes.length, "DB_COUNT");
}

// Metadata words of a G1M. Vertex and index sections are stepped over, never
// interpreted. Chunks and sections must tile; the four used here must exist.
// Tags are stored reversed. Only the versions the synthetic bundles use pass.
function model(b) {
  const word = at => b.readUInt32LE(at), tag = at => b.toString("latin1", at, at + 4);
  check(tag(0) === "_M1G" && tag(4) === "7300" && word(8) === b.length && word(12) >= 24 && word(12) < b.length, "MODEL_HEADER");
  let at = word(12), geometry = null, nuno = 0;
  for (let i = word(20); i > 0; i--) {
    const size = word(at + 8);
    check(size >= 12 && at + size <= b.length, "CHUNK");
    if (tag(at) === "GM1G") {
      check(!geometry, "CHUNK", "AMBIGUOUS");
      check(tag(at + 4) === "4400", "CHUNK");
      geometry = {at, end: at + size};
    } else if (tag(at) === "ONUN") nuno++;
    at += size;
  }
  check(at === b.length && geometry, "CHUNK");
  const sections = new Map();
  at = geometry.at + 48;
  for (let i = word(geometry.at + 44); i > 0; i--) {
    const type = word(at), size = word(at + 4);
    check(size >= 12 && at + size <= geometry.end && !sections.has(type), "SECTION");
    sections.set(type, {at: at + 8, end: at + size});
    at += size;
  }
  check(at === geometry.end, "SECTION");
  function section(type, parse) {
    const s = sections.get(type);
    check(s, "SECTION");
    let cursor = s.at;
    const take = bytes => {
      const start = cursor;
      cursor += bytes;
      check(cursor <= s.end, "SECTION");
      return start;
    };
    parse(take);
    check(cursor === s.end, "SECTION");
  }
  const stages = [], primitives = [], kinds = new Map();
  let materials = 0, sources = 0;
  section(0x10002, take => {
    materials = word(take(4));
    for (let material = 0; material < materials; material++) {
      const count = word(take(16) + 4);
      for (let stage = 0; stage < count; stage++) {
        const offset = take(12);
        stages.push({material, stage, slot: b.readUInt16LE(offset), layer: b.readUInt16LE(offset + 2),
          type: b.readUInt16LE(offset + 4), offset, size: 12});
      }
    }
  });
  check(sections.has(0x10003), "SECTION");
  const groups = word(sections.get(0x10003).at);
  section(0x10008, take => {
    sources = word(take(4));
    for (let source = 0; source < sources; source++) {
      const head = take(36), group = word(head + 20), material = word(head + 24), count = word(head + 32);
      check(count && group < groups && material < materials, "MATERIAL_BINDING");
      for (let ordinal = 0; ordinal < count; ordinal++) {
        const offset = take(20);
        const [topology, firstVertex, vertices, firstIndex, indices] =
          [0, 4, 8, 12, 16].map(k => word(offset + k));
        check((topology === 3 || topology === 4) && vertices >= 3 && indices >= 3 &&
          (topology !== 3 || indices % 3 === 0), "PRIMITIVE");
        primitives.push({source, ordinal, topology, material, group, kind: null,
          firstVertex, vertices, firstIndex, indices, offset, size: 20});
      }
    }
  });
  // Mesh kinds: 0 ordinary, 1 cloth solver (NUNO), 2 physics mesh.
  section(0x10009, take => {
    const head = take(40);
    for (let i = word(head + 16) + word(head + 20); i > 0; i--) {
      const row = take(28), kind = word(row + 16) & 0xffff, count = word(row + 24);
      check(kind <= 2, "MESH_KIND");
      for (let k = 0; k < count; k++) {
        const source = word(take(4));
        check(source < sources, "MESH_KIND");
        check((kinds.get(source) ?? kind) === kind, "MESH_KIND_CONFLICT", "AMBIGUOUS");
        kinds.set(source, kind);
      }
    }
  });
  check(kinds.size === sources, "MESH_UNLISTED");
  for (const p of primitives) p.kind = kinds.get(p.source);
  check(nuno <= 1 && (nuno === 1 || ![...kinds.values()].includes(1)), "DEFORMER_GAP");
  return {stages, primitives};
}

function textureEntries(b) {
  const end = b.readUInt32LE(8), table = b.readUInt32LE(12), count = b.readUInt32LE(16);
  check(b.toString("latin1", 0, 8) === "GT1G0500" && end === b.length && count > 0 &&
    table >= 28 + count * 4 && table + count * 4 <= end, "G1T_HEADER");
  return count;
}

// Resolve every table slot, including slots no stage uses. Repeated objects
// and files stay separate slots: the game's own tables repeat them.
function bindings(target, files, kinds, index) {
  function only(id, type) {
    const rows = index.objects.get(id);
    check(rows, "MISSING_OBJECT", "PARTIAL");
    check(rows.length === 1, "DUPLICATE_OBJECT", "AMBIGUOUS");
    check(!index.inherited.has(id), "INHERITED_OBJECT", "AMBIGUOUS");
    check(rows[0].type === type, "OBJECT_TYPE");
    used.set(id, rows[0]);
    return rows[0];
  }
  function link(row, name, kind) {
    const p = row.links.get(name);
    check(p && p.type === 5, "LINK_TYPE");
    check(p.values.length === 1, "MULTIPLE_LINKS", "AMBIGUOUS");
    check(p.values[0], "NULL_LINK");
    if (kind) {
      check(kinds.has(p.values[0]), "MISSING_FILE", "PARTIAL");
      check(kinds.get(p.values[0]) === kind, "LINK_TARGET");
    }
    return p.values[0];
  }
  const used = new Map(), owners = [];
  for (const rows of index.objects.values()) for (const row of rows)
    if (row.links.get(C.modelData)?.values.includes(target)) owners.push(row);
  check(owners.length, "MISSING_OBJECT", "PARTIAL");
  check(owners.length === 1, "DUPLICATE_MODEL", "AMBIGUOUS");
  const owner = only(owners[0].object, C.typeModel);
  link(owner, C.modelData, "G1M");
  const state = only(link(owner, C.texturesState), C.typeTextures);
  const ktid = link(state, C.bindTable, "KTID");
  const b = files.get(ktid), count = b.length / 8, slots = [];
  check(Number.isInteger(count), "TABLE_SIZE");
  for (let i = 0; i < count; i++) {
    const offset = i * 8, slot = b.readUInt32LE(offset), object = b.readUInt32LE(offset + 4);
    check(!slots[slot], "DUPLICATE_SLOT", "AMBIGUOUS");
    check(slot < count && object, "SLOT_GAP", "PARTIAL");
    const texture = link(only(object, C.typeTextureStatic), C.texContext, "G1T");
    // A stage index equals a slot only while every container has one entry.
    check(textureEntries(files.get(texture)) === 1, "MULTI_ENTRY", "AMBIGUOUS");
    slots[slot] = {slot, object, texture, file: ktid, offset, size: 8};
  }
  const bound = new Set(slots.map(s => s.texture));
  check([...kinds].every(([id, kind]) => kind !== "G1T" || bound.has(id)), "SURPLUS_FILE");
  const objects = [...used.values()].map(({links, ...row}) => row).sort((a, b) => a.object - b.object);
  return {objects, slots};
}

// Claims are canonical: same rows, same order, same value in every field.
function compare(name, claimed, derived) {
  const label = name.toUpperCase();
  check(claimed.length === derived.length, label + "_COVERAGE", "PARTIAL");
  derived.forEach((row, i) => {
    for (const k of CLAIMS[name]) check(claimed[i][k] === row[k], label + "_" + k.toUpperCase(), "CONTRADICT");
  });
}

// ADMIT means this synthetic bundle is internally exact and unambiguous. It
// never upgrades authority, identifies a character or describes a mount.
export function admit(documentBytes, documentSha256, host) {
  const used = {files: 0, bytes: 0, records: 0, rows: 0, joins: 0};
  const base = {schema: "metadata-admission-report/1", scope: "SYNTHETIC", authority: "UNVERIFIED",
    mount: "UNKNOWN", used};
  const charge = (key, n) => {
    check(n <= LIMIT[key] - used[key], key.toUpperCase() + "_CAP", "PARTIAL");
    used[key] += n;
  };
  try {
    const doc = readDocument(documentBytes, documentSha256);
    const kinds = plan(doc, charge);
    const files = new Map(), settles = [], seen = new Set();
    try {
      for (const file of doc.files) {
        const {bytes, settle} = acquire(file, host, seen);
        files.set(file.id, bytes);
        settles.push(settle);
      }
      // An earlier file may have changed while a later one was read.
      for (const settle of settles) settle();
    } catch (error) {
      throw error instanceof Stop ? error : new Stop("READ_FAILED", "PARTIAL");
    }
    const index = {objects: new Map(), inherited: new Set()};
    for (const [id, kind] of kinds) if (kind === "KIDSOBJDB") database(files.get(id), id, index, charge);
    const derived = {...bindings(doc.target, files, kinds, index), ...model(files.get(doc.target))};
    for (const name of Object.keys(CLAIMS)) compare(name, doc[name], derived[name]);
    const rows = [];
    for (const p of derived.primitives) {
      const stages = derived.stages.filter(s => s.material === p.material);
      check(stages.length, "UNTEXTURED_PRIMITIVE", "PARTIAL");
      for (const s of stages) {
        const binding = derived.slots[s.slot];
        check(binding, "STAGE_SLOT");
        rows.push({source: p.source, ordinal: p.ordinal, topology: p.topology, material: p.material,
          group: p.group, kind: p.kind, deformer: p.kind ? "UNRESOLVED" : "NONE_DECLARED",
          stage: s.stage, layer: s.layer, stageType: s.type, slot: s.slot,
          object: binding.object, texture: binding.texture, entry: 0});
      }
    }
    return {...base, outcome: "ADMIT", documentSha256, rows};
  } catch (error) {
    // Never publish an exception message, host name or partial witness.
    return {...base, outcome: error instanceof Stop ? error.outcome : "UNKNOWN",
      reason: error instanceof Stop ? error.reason : "MALFORMED", rows: []};
  }
}
