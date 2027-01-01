// SPDX-License-Identifier: GPL-3.0-only
// Invented bytes only, in disposable temporary directories. The filesystem
// host below exists to attack the admission contract. It is deliberately naive
// about links, is not shipped as a tool and is not a reviewed real-file host.
import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {spawnSync} from "node:child_process";
import {closeSync, fstatSync, linkSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync,
  readSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {admit, LIMIT, SYNTHETIC_ID_MAX} from "../tools/metadata-admission.mjs";

const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const words = (...values) => {
  const b = Buffer.alloc(values.length * 4);
  values.forEach((n, i) => b.writeUInt32LE(n, i * 4));
  return b;
};
const pack = (...parts) => Buffer.concat(parts.map(p => Buffer.from(p)));
const section = (type, ...parts) => {
  const body = pack(...parts);
  return pack(words(type, body.length + 8), body);
};
const chunk = (tag, body) => pack(tag, words(body.length + 12), body);
const record = (object, type, ...links) => pack("IDOK0100", words(24 + links.length * 16, object, type, links.length,
  ...links.flatMap(([name]) => [5, 1, name]), ...links.map(([, value]) => value)));
const instance = (object, parent) => pack("RDOK0100", words(28, object, 2, parent, 0));
const db = (...records) => {
  const body = pack(...records);
  return pack("_DOK0000", words(28, 10, records.length, 0, body.length + 28), body);
};
const texture = (count = 1) => pack("GT1G0500", words(28 + 16 * count, 28 + 4 * count, count, 10, 0),
  Buffer.alloc(count * 4), words(...Array.from({length: count}, (_, i) => 4 * count + 8 * i)), Buffer.alloc(count * 8));

// Type and property constants are spelled out, not imported from the reader.
const G1M = 0x563bdef1, G1T = 0xafbec60c, DB = 0x20a6a0bb, KTID = 0x8e39aa37;
const MODEL = 0xd40b3c8f, STATE = 0x3059b9c3, TEXTURE = 0xff7dbfd4;
const MODEL_DATA = 0x8ab68b3f, TEXTURES = 0xf92c5190, TABLE = 0x7a1e1ef8, CONTEXT = 0x6c7321d2;
const EXT = new Map([[G1M, "g1m"], [G1T, "g1t"], [DB, "kidsobjdb"], [KTID, "ktid"]]);

const mesh = (kind, ...sources) => pack(Buffer.from("tag\0\0\0\0\0\0\0\0\0"),
  words(0, kind, 10001, sources.length, ...sources));
function model({materials, groups, submeshes, meshes, extra = [], chunks = [chunk("ONUN5300", words(0))]} = {}) {
  const sections = [
    materials ?? section(0x10002, words(2), words(0, 1, 0, 0, 1, 3, 0), words(0, 2, 0, 0, 0, 1, 0, 0x10002, 1, 0)),
    groups ?? section(0x10003, words(2, 0, 0)),
    section(0x10004, words(1), "OPAQUE!!"),
    submeshes ?? section(0x10008, words(2),
      words(0, 0, 0, 0, 0, 0, 1, 0, 2), words(3, 0, 3, 0, 3), words(4, 3, 4, 3, 4),
      words(0, 0, 0, 0, 0, 1, 0, 0, 1), words(3, 7, 5, 7, 6)),
    meshes ?? section(0x10009, words(0, 0, 0, 0, 1, 1, 0, 0, 0, 0), mesh(0x20000, 0), mesh(1, 1)),
    ...extra];
  const geometry = chunk("GM1G4400", pack(Buffer.alloc(32), words(sections.length), ...sections));
  const body = pack(...chunks, geometry);
  return pack("_M1G7300", words(24 + body.length, 24, 0, chunks.length + 1), body);
}

// The database also holds a second model for another G1M (a DLC-style
// sibling) and an unrelated instance record. Neither may be selected.
const owner = record(11, MODEL, [MODEL_DATA, 1], [TEXTURES, 12]);
const state = record(12, STATE, [TABLE, 3]);
const sibling = record(21, MODEL, [MODEL_DATA, 9], [TEXTURES, 22]);
const texA = record(13, TEXTURE, [CONTEXT, 4]), texB = record(14, TEXTURE, [CONTEXT, 5]);
const patch = (bytes, at, value) => { const b = Buffer.from(bytes); b.writeUInt32LE(value, at); return b; };

// Expected facts, written down by hand. Slots 0 and 2 repeat one texture.
const claims = () => ({
  objects: [[11, MODEL, 2, 28, 56], [12, STATE, 2, 84, 40], [13, TEXTURE, 6, 28, 40], [14, TEXTURE, 6, 68, 40]]
    .map(([object, type, file, offset, size]) => ({object, type, file, offset, size})),
  slots: [[0, 13, 4, 8], [1, 14, 5, 0], [2, 13, 4, 16]]
    .map(([slot, object, tex, offset]) => ({slot, object, texture: tex, file: 3, offset, size: 8})),
  stages: [[0, 0, 1, 0, 3, 116], [1, 0, 0, 0, 1, 144], [1, 1, 2, 1, 1, 156]]
    .map(([material, stage, slot, layer, type, offset]) => ({material, stage, slot, layer, type, offset, size: 12})),
  primitives: [[0, 0, 3, 1, 0, 0, 0, 3, 0, 3, 256], [0, 1, 4, 1, 0, 0, 3, 4, 3, 4, 276], [1, 0, 3, 0, 1, 1, 7, 5, 7, 6, 332]]
    .map(([source, ordinal, topology, material, group, kind, firstVertex, vertices, firstIndex, indices, offset]) =>
      ({source, ordinal, topology, material, group, kind, firstVertex, vertices, firstIndex, indices, offset, size: 20}))
});
function bundle(changes = {}) {
  const files = new Map([[1, [G1M, model()]], [2, [DB, db(owner, state, sibling)]],
    [3, [KTID, words(1, 14, 0, 13, 2, 13)]], [4, [G1T, texture()]], [5, [G1T, texture()]],
    [6, [DB, db(texA, texB, instance(30, 99))]]]);
  for (const [id, value] of Object.entries(changes)) {
    if (value) files.set(+id, Array.isArray(value) ? value : [files.get(+id)[0], value]);
    else files.delete(+id);
  }
  const doc = {schema: "metadata-admission/1", profile: "synthetic", target: 1,
    files: [...files].sort((a, b) => a[0] - b[0]).map(([id, [type, bytes]]) => ({id, type, size: bytes.length, sha256: sha(bytes)})),
    ...claims()};
  return {files, doc};
}

const fileName = (id, type) => id.toString(16).padStart(8, "0") + "." + EXT.get(type);
function diskHost(root, counts = {opens: 0, reads: 0, closes: 0}) {
  const facts = (s, rest) => ({regular: s.isFile(), links: s.nlink, device: s.dev, inode: s.ino, size: s.size,
    modified: s.mtimeNs, changed: s.ctimeNs, ...rest});
  return {
    counts,
    candidates({id, type}) {
      const found = [], wanted = fileName(id, type);
      const walk = (dir, depth) => {
        for (const name of readdirSync(dir)) {
          const path = join(dir, name);
          if (name === wanted) found.push(path);
          else if (depth && statSync(path).isDirectory()) walk(path, depth - 1);
        }
      };
      walk(root, 2);
      return found;
    },
    facts: path => facts(lstatSync(path, {bigint: true}), {direct: realpathSync.native(path) === path}),
    open(path) {
      counts.opens++;
      const fd = openSync(path, "r");
      return {facts: () => facts(fstatSync(fd, {bigint: true})),
        read: b => { counts.reads++; return readSync(fd, b, 0, b.length, 0); },
        close: () => { counts.closes++; closeSync(fd); }};
    }
  };
}
// Runs in its own directory. Cleanup unlinks any junction before recursing.
function withDisk(files, run) {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), "metadata-admission-")));
  const root = join(base, "root"), links = [];
  try {
    mkdirSync(join(root, "data"), {recursive: true});
    const path = id => join(root, "data", fileName(id, files.get(id)[0]));
    for (const [id, [, bytes]] of files) writeFileSync(path(id), bytes);
    return run({base, root, path, host: diskHost(root), junction(target, at) {
      // Node refuses to create links under a path-scoped permission model, so
      // the containment run asks the shell for the same disposable junction.
      try { symlinkSync(target, at, "junction"); }
      catch (error) {
        if (error.code !== "ERR_ACCESS_DENIED") throw error;
        const child = process.platform === "win32"
          ? spawnSync("cmd.exe", ["/d", "/c", "mklink", "/J", at, target], {windowsHide: true})
          : spawnSync("ln", ["-s", target, at]);
        assert.equal(child.status, 0);
      }
      links.push(at);
    }});
  } finally {
    for (const at of links) try { unlinkSync(at); } catch { rmdirSync(at); }
    rmSync(base, {recursive: true, force: true});
  }
}
function submit(doc, host, mutate = text => text) {
  const bytes = Buffer.from(mutate(JSON.stringify(doc)));
  return admit(bytes, sha(bytes), host);
}
function rejected(r, outcome, reason) {
  assert.deepEqual([r.outcome, r.reason], [outcome, reason]);
  assert.deepEqual(Object.keys(r).sort(), ["authority", "mount", "outcome", "reason", "rows", "schema", "scope", "used"]);
  assert.deepEqual(r.rows, []);
  assert.doesNotMatch(JSON.stringify(r), /PRIVATE_MARKER|\\|\.(?:g1m|g1t|ktid|kidsobjdb)|root|data\//);
}
const forbidden = new Proxy({}, {get() { throw new Error("PRIVATE_MARKER"); }});
// Resolves the case through real files on disk.
function onDisk(changes, edit = () => {}) {
  const {files, doc} = bundle(changes);
  edit(doc);
  return withDisk(files, ({host}) => submit(doc, host));
}

test("admits an exact bundle, retains repeated slots and never claims a mount", () => {
  const {files, doc} = bundle();
  withDisk(files, ({host}) => {
    const r = submit(doc, host);
    assert.equal(r.reason, undefined);
    assert.deepEqual([r.outcome, r.scope, r.authority, r.mount], ["ADMIT", "SYNTHETIC", "UNVERIFIED", "UNKNOWN"]);
    assert.deepEqual(r.rows.map(x => [x.source, x.ordinal, x.topology, x.material, x.group, x.stage, x.stageType,
      x.slot, x.object, x.texture, x.deformer]), [
      [0, 0, 3, 1, 0, 0, 1, 0, 13, 4, "NONE_DECLARED"], [0, 0, 3, 1, 0, 1, 1, 2, 13, 4, "NONE_DECLARED"],
      [0, 1, 4, 1, 0, 0, 1, 0, 13, 4, "NONE_DECLARED"], [0, 1, 4, 1, 0, 1, 1, 2, 13, 4, "NONE_DECLARED"],
      [1, 0, 3, 0, 1, 0, 3, 1, 14, 5, "UNRESOLVED"]]);
    assert.deepEqual(r.used, {files: 6, bytes: [...files.values()].reduce((n, [, b]) => n + b.length, 0),
      records: 6, rows: 13, joins: 5});
    assert.deepEqual(host.counts, {opens: 6, reads: 6, closes: 6}, "one read per file");
  });
});

test("real input stays disabled and the module has no filesystem or runtime entry", () => {
  const {doc} = bundle();
  rejected(submit({...doc, profile: "local"}, forbidden), "UNKNOWN", "REAL_INPUT_DISABLED");
  const big = bundle({[SYNTHETIC_ID_MAX + 1]: [G1T, texture()]});
  rejected(submit(big.doc, forbidden), "UNKNOWN", "REAL_INPUT_DISABLED");
  rejected(onDisk({2: db(owner, state, record(SYNTHETIC_ID_MAX + 1, 42))}), "UNKNOWN", "REAL_INPUT_DISABLED");
  const source = readFileSync(new URL("../tools/metadata-admission.mjs", import.meta.url), "utf8");
  assert.deepEqual([...source.matchAll(/^import .* from "(.*)";$/gm)].map(m => m[1]),
    ["node:crypto", "../src/autolink.js", "../src/kidsobjdb.js"]);
  assert.doesNotMatch(source, /\bprocess\b|import\(|require\(|fetch\(/);
});

test("the claim document is pinned, canonical and closed before the host is touched", () => {
  const {doc} = bundle(), bytes = Buffer.from(JSON.stringify(doc));
  rejected(admit(bytes, sha("other"), forbidden), "PARTIAL", "DOCUMENT_DIGEST");
  rejected(admit(bytes, "nope", forbidden), "UNKNOWN", "SCHEMA");
  rejected(admit(bytes.toString(), sha(bytes), forbidden), "UNKNOWN", "SCHEMA");
  for (const mutate of [t => t + "\n", t => "\ufeff" + t, t => t.replace('"target":1', '"target":1e0'),
    t => t.replace('"target":1', '"target":2,"target":1')]) {
    const r = submit(doc, forbidden, mutate);
    assert.equal(r.outcome, "UNKNOWN");
    assert.match(r.reason, /^(NOT_CANONICAL|SCHEMA)$/);
  }
  for (const edit of [d => { d.path = "../PRIVATE_MARKER"; }, d => { d.files[0].path = "PRIVATE_MARKER"; },
    d => { d.slots[0].name = "PRIVATE_MARKER"; }, d => { delete d.stages[0].size; }, d => { d.slots[0].slot = -1; },
    d => { d.schema = "metadata-admission/2"; }, d => { d.files[0].sha256 = "PRIVATE_MARKER"; }, d => { d.target = "1"; }]) {
    const copy = structuredClone(doc);
    edit(copy);
    rejected(submit(copy, forbidden), "UNKNOWN", "SCHEMA");
  }
});

const planned = {
  "unknown resource type": [d => { d.files[3].type = 0x12345678; }, "UNKNOWN", "FILE_TYPE"],
  "duplicate file ID": [d => { d.files[4].id = 4; }, "AMBIGUOUS", "DUPLICATE_FILE"],
  "unordered files": [d => { d.files.reverse(); }, "UNKNOWN", "FILE_ORDER"],
  "target that is not the model": [d => { d.target = 4; }, "UNKNOWN", "FILE_SET"],
  "second model file": [d => { d.files[3].type = G1M; }, "UNKNOWN", "FILE_SET"],
  "second bind table": [d => { d.files[3].type = KTID; }, "UNKNOWN", "FILE_SET"],
  "no object database": [d => { d.files = d.files.filter(f => f.type !== DB); }, "UNKNOWN", "FILE_SET"],
  "empty claim family": [d => { d.stages = []; }, "PARTIAL", "STAGES_COVERAGE"]
};
for (const [name, [edit, outcome, reason]] of Object.entries(planned)) test(name + " is refused before I/O", () => {
  const {doc} = bundle();
  edit(doc);
  rejected(submit(doc, forbidden), outcome, reason);
});

test("budgets are exact and reserved before I/O", () => {
  // At the limit the plan passes and the forbidden host is reached. One more
  // unit is refused without touching it.
  const at = (edit, reason) => {
    const {doc} = bundle();
    edit(doc);
    rejected(submit(doc, forbidden), "PARTIAL", reason);
  };
  const files = n => d => { for (let id = 7; d.files.length < n; id++) d.files.push({...d.files[3], id}); };
  at(files(LIMIT.files), "READ_FAILED");
  at(files(LIMIT.files + 1), "FILES_CAP");
  at(d => { d.files[3].size = LIMIT.file; }, "READ_FAILED");
  at(d => { d.files[3].size = LIMIT.file + 1; }, "FILE_CAP");
  const bytes = extra => d => {
    const rest = d.files[1].size + d.files[2].size + d.files[5].size;
    Object.assign(d.files[0], {size: LIMIT.file});
    Object.assign(d.files[3], {size: LIMIT.file});
    Object.assign(d.files[4], {size: LIMIT.file});
    d.files.push({...d.files[3], id: 7, size: LIMIT.file - rest + extra});
  };
  at(bytes(0), "READ_FAILED");
  at(bytes(1), "BYTES_CAP");
  const rows = n => d => { while (d.objects.length + 9 < n) d.objects.push(d.objects[0]); };
  at(rows(LIMIT.rows), "READ_FAILED");
  at(rows(LIMIT.rows + 1), "ROWS_CAP");
  const joins = n => d => {
    d.stages = Array(128).fill(d.stages[0]);
    d.primitives = Array(n).fill(d.primitives[2]);
  };
  at(joins(LIMIT.joins / 128), "READ_FAILED");
  at(joins(LIMIT.joins / 128 + 1), "JOINS_CAP");
  const large = Buffer.alloc(LIMIT.document + 1, 32);
  rejected(admit(large, sha(large), forbidden), "PARTIAL", "DOCUMENT_CAP");
  // The record budget spans databases and is charged from the header alone.
  const huge = Buffer.from(db(texA, texB));
  huge.writeUInt32LE(LIMIT.records - 2, 16);
  const r = onDisk({6: huge});
  rejected(r, "PARTIAL", "RECORDS_CAP");
  assert.equal(r.used.records, 3);
});

// Claim fields are checked against bytes one at a time.
const edits = {
  objects: ["OBJECT", "TYPE", "FILE", "OFFSET", "SIZE"],
  slots: ["SLOT", "OBJECT", "TEXTURE", "FILE", "OFFSET", "SIZE"],
  stages: ["MATERIAL", "STAGE", "SLOT", "LAYER", "TYPE", "OFFSET", "SIZE"],
  primitives: ["SOURCE", "ORDINAL", "TOPOLOGY", "MATERIAL", "GROUP", "KIND", "FIRSTVERTEX", "VERTICES",
    "FIRSTINDEX", "INDICES", "OFFSET", "SIZE"]
};
for (const [name, fields] of Object.entries(edits)) {
  test(name + " claims must match type, offset, size and identity exactly", () => {
    for (const field of fields) {
      rejected(onDisk({}, d => {
        const row = d[name][1], key = Object.keys(row).find(k => k.toUpperCase() === field);
        row[key] += 1;
      }), "CONTRADICT", name.toUpperCase() + "_" + field);
    }
    for (const edit of [d => d[name].pop(), d => d[name].push(d[name][0])])
      rejected(onDisk({}, edit), "PARTIAL", name.toUpperCase() + "_COVERAGE");
  });
}

const geometry = (...parts) => ({1: model(...parts)});
const sub = (...parts) => geometry({submeshes: section(0x10008, ...parts)});
const head = (group, material, count) => words(0, 0, 0, 0, 0, group, material, 0, count);
const groupHead = words(0, 0, 0, 0, 2, 0, 0, 0, 0, 0);
const metadata = {
  // Duplicate candidates.
  "two models claim the target": [{2: db(owner, state, record(15, MODEL, [MODEL_DATA, 1], [TEXTURES, 12]))}, "AMBIGUOUS", "DUPLICATE_MODEL"],
  ...Object.fromEntries([["four bytes", 1, 4, [1]], ["two shorts", 3, 2, [1]], ["a vector", 12, 1, [1, 0]]].map(([label, type, count, value]) =>
    ["a second model hides the target in " + label, [{2: db(owner, state, pack("IDOK0100",
      words(36 + value.length * 4, 15, MODEL, 1, type, count, MODEL_DATA, ...value)))}, "UNKNOWN", "LINK_TYPE"]])),
  "a link the chain never reads has a narrow type": [{2: db(owner, state, pack("IDOK0100", words(40, 15, 42, 1, 1, 4, CONTEXT, 4)))}, "UNKNOWN", "LINK_TYPE"],
  "a model has another version": [{1: patch(model(), 4, 0x30303030)}, "UNKNOWN", "MODEL_HEADER"],
  "the geometry has another version": [{1: patch(model(), 44, 0x30303030)}, "UNKNOWN", "CHUNK"],
  "a texture has another version": [{4: patch(texture(), 4, 0x30303030)}, "UNKNOWN", "G1T_HEADER"],
  "a slot row is repeated exactly": [{3: words(1, 14, 0, 13, 2, 13, 2, 13)}, "AMBIGUOUS", "DUPLICATE_SLOT"],
  "a foreign type also claims the target": [{2: db(owner, state, record(15, 42, [MODEL_DATA, 1]))}, "AMBIGUOUS", "DUPLICATE_MODEL"],
  "a DLC database redefines the texture state": [{7: [DB, db(state)]}, "AMBIGUOUS", "DUPLICATE_OBJECT"],
  "a DLC database redefines one texture": [{7: [DB, db(record(13, TEXTURE, [CONTEXT, 5]))]}, "AMBIGUOUS", "DUPLICATE_OBJECT"],
  "an instance inherits from a chain object": [{6: db(texA, texB, instance(30, 13))}, "AMBIGUOUS", "INHERITED_OBJECT"],
  "one link holds two values": [{6: db(pack("IDOK0100", words(44, 13, TEXTURE, 1, 5, 2, CONTEXT, 4, 5)), texB)}, "AMBIGUOUS", "MULTIPLE_LINKS"],
  "one record repeats a link": [{6: db(record(13, TEXTURE, [CONTEXT, 4], [CONTEXT, 5]), texB)}, "AMBIGUOUS", "DUPLICATE_PROPERTY"],
  "a multi-entry container shifts later slots": [{4: texture(2)}, "AMBIGUOUS", "MULTI_ENTRY"],
  // Wrong types and targets.
  "no model owns the target": [{2: db(sibling, state)}, "PARTIAL", "MISSING_OBJECT"],
  "the owner has the wrong type": [{2: db(patch(owner, 16, 42), state)}, "UNKNOWN", "OBJECT_TYPE"],
  "a slot points at a non-texture": [{3: words(1, 14, 0, 12, 2, 13)}, "UNKNOWN", "OBJECT_TYPE"],
  "a link has the wrong value type": [{6: db(patch(texA, 24, 4), texB)}, "UNKNOWN", "LINK_TYPE"],
  "a link is missing": [{6: db(record(13, TEXTURE), texB)}, "UNKNOWN", "LINK_TYPE"],
  "a link is null": [{6: db(patch(texA, 36, 0), texB)}, "UNKNOWN", "NULL_LINK"],
  "a texture link names a table": [{6: db(patch(texA, 36, 3), texB)}, "UNKNOWN", "LINK_TARGET"],
  "a texture file is absent": [{6: db(patch(texA, 36, 8), texB)}, "PARTIAL", "MISSING_FILE"],
  "an unbound texture file is bundled": [{7: [G1T, texture()]}, "UNKNOWN", "SURPLUS_FILE"],
  // Incomplete slots.
  "a slot is missing": [{3: words(1, 14, 0, 13, 3, 13)}, "PARTIAL", "SLOT_GAP"],
  "a slot is empty": [{3: words(1, 14, 0, 13, 2, 0)}, "PARTIAL", "SLOT_GAP"],
  "a slot occurs twice": [{3: words(1, 14, 0, 13, 1, 13)}, "AMBIGUOUS", "DUPLICATE_SLOT"],
  "a slot's object is undefined": [{3: words(1, 14, 0, 13, 2, 16)}, "PARTIAL", "MISSING_OBJECT"],
  "the table has a partial row": [{3: Buffer.alloc(12)}, "UNKNOWN", "TABLE_SIZE"],
  // Containers.
  "a database has the wrong platform": [{2: patch(db(owner, state), 12, 9)}, "UNKNOWN", "DB_HEADER"],
  "a database undercounts its records": [{2: patch(db(owner, state), 16, 1)}, "UNKNOWN", "DB_COUNT"],
  "a record has an unknown value type": [{2: db(owner, state, record(40, 42, [1, 1]).fill(99, 24, 25))}, "UNKNOWN", "DB_RECORD"],
  "a record overruns its database": [{2: patch(db(owner, state), 36, 4096)}, "UNKNOWN", "MALFORMED"],
  "a texture header is truncated": [{4: patch(texture(), 8, 40)}, "UNKNOWN", "G1T_HEADER"],
  "a model declares another size": [{1: patch(model(), 8, 999)}, "UNKNOWN", "MODEL_HEADER"],
  "a chunk overruns the model": [{1: patch(model(), 32, 4096)}, "UNKNOWN", "CHUNK"],
  "chunks do not tile": [{1: patch(model(), 20, 1)}, "UNKNOWN", "CHUNK"],
  "there are two geometry chunks": [geometry({chunks: [chunk("GM1G4400", Buffer.alloc(36))]}), "AMBIGUOUS", "CHUNK"],
  "a section repeats": [geometry({extra: [section(0x10003, words(2))]}), "UNKNOWN", "SECTION"],
  "a section has trailing data": [geometry({materials: section(0x10002, words(1, 0, 1, 0, 0, 1, 3, 0, 0))}), "UNKNOWN", "SECTION"],
  "a section count overruns": [geometry({materials: section(0x10002, words(9, 0, 1, 0, 0, 1, 3, 0))}), "UNKNOWN", "SECTION"],
  "sections do not tile the chunk": [{1: patch(model({extra: [section(0x10099, words(1))]}), 84, 5)}, "UNKNOWN", "SECTION"],
  "a used section is missing": [geometry({groups: section(0x10099, words(2))}), "UNKNOWN", "SECTION"],
  "the mesh table is missing": [geometry({meshes: section(0x10098, words(2))}), "UNKNOWN", "SECTION"],
  // Topology and primitive identity.
  "a topology is unsupported": [sub(words(1), head(0, 0, 1), words(1, 0, 3, 0, 3)), "UNKNOWN", "PRIMITIVE"],
  "a list is not whole triangles": [sub(words(1), head(0, 0, 1), words(3, 0, 4, 0, 4)), "UNKNOWN", "PRIMITIVE"],
  "a submesh has no primitive": [sub(words(1), head(0, 0, 0)), "UNKNOWN", "MATERIAL_BINDING"],
  "a material is out of range": [sub(words(1), head(0, 2, 1), words(3, 0, 3, 0, 3)), "UNKNOWN", "MATERIAL_BINDING"],
  "a parameter group is out of range": [sub(words(1), head(2, 0, 1), words(3, 0, 3, 0, 3)), "UNKNOWN", "MATERIAL_BINDING"],
  "strip and list primitives trade places": [sub(words(2), head(0, 1, 2), words(4, 3, 4, 3, 4), words(3, 0, 3, 0, 3),
    head(1, 0, 1), words(3, 7, 5, 7, 6)), "CONTRADICT", "PRIMITIVES_TOPOLOGY"],
  // Mesh kind and deformer gaps.
  "a mesh has no kind": [geometry({meshes: section(0x10009, groupHead, mesh(0, 0), mesh(0, 0))}), "UNKNOWN", "MESH_UNLISTED"],
  "a mesh has two kinds": [geometry({meshes: section(0x10009, groupHead, mesh(0, 0, 1), mesh(1, 1))}), "AMBIGUOUS", "MESH_KIND_CONFLICT"],
  "a mesh kind is unknown": [geometry({meshes: section(0x10009, groupHead, mesh(0, 0), mesh(3, 1))}), "UNKNOWN", "MESH_KIND"],
  "a mesh row names no submesh": [geometry({meshes: section(0x10009, groupHead, mesh(0, 0), mesh(1, 2))}), "UNKNOWN", "MESH_KIND"],
  "cloth has no NUNO chunk": [geometry({chunks: []}), "UNKNOWN", "DEFORMER_GAP"],
  "there are two NUNO chunks": [geometry({chunks: [chunk("ONUN5300", words(0)), chunk("ONUN5300", words(0))]}), "UNKNOWN", "DEFORMER_GAP"]
};
for (const [name, [changes, outcome, reason]] of Object.entries(metadata))
  test(name + " fails closed", () => rejected(onDisk(changes), outcome, reason));

test("matching claims cannot rescue a stage without a slot or a primitive without a stage", () => {
  const gap = section(0x10002, words(2), words(0, 1, 0, 0, 3, 3, 0), words(0, 2, 0, 0, 0, 1, 0, 0x10002, 1, 0));
  rejected(onDisk(geometry({materials: gap}), d => { d.stages[0].slot = 3; }), "UNKNOWN", "STAGE_SLOT");
  const bare = section(0x10002, words(2), words(0, 2, 0, 0, 0, 1, 0, 0x10002, 1, 0), words(0, 0, 0, 0));
  rejected(onDisk(geometry({materials: bare}), d => {
    d.stages = [{...d.stages[1], material: 0, offset: 116}, {...d.stages[2], material: 0, offset: 128}];
    // The fixture drops one 12-byte stage ahead of the primitives.
    for (const p of d.primitives) p.offset -= 12;
  }), "PARTIAL", "UNTEXTURED_PRIMITIVE");
});

// Real files, junctions and hard links in the disposable directory.
function attack(name, outcome, reason, prepare) {
  test(name, () => {
    const {files, doc} = bundle();
    withDisk(files, disk => {
      const host = prepare({...disk, files, doc}) ?? disk.host;
      rejected(submit(doc, host), outcome, reason);
      assert.equal(disk.host.counts.opens, disk.host.counts.closes, "every handle is closed");
    });
  });
}
// Run an action once, just before or after one host call on one file.
function race(host, path, {beforeOpen, beforeRead, afterClose}) {
  return {...host, open(name) {
    if (name !== path) return host.open(name);
    beforeOpen?.();
    const handle = host.open(name);
    return {...handle, read(b) { beforeRead?.(); return handle.read(b); },
      close() { handle.close(); afterClose?.(); }};
  }};
}
const replace = (path, bytes) => { writeFileSync(path + ".new", bytes); renameSync(path + ".new", path); };
const inPlace = (path, bytes) => {
  const {atime, mtime} = statSync(path);
  writeFileSync(path, bytes);
  utimesSync(path, atime, mtime);
};

attack("a missing local file is partial", "PARTIAL", "MISSING_FILE", ({path}) => { rmSync(path(5)); });
attack("a copy elsewhere under the root is a duplicate candidate", "AMBIGUOUS", "DUPLICATE_CANDIDATE", ({root, path, files}) => {
  mkdirSync(join(root, "dlc"));
  writeFileSync(join(root, "dlc", fileName(4, G1T)), files.get(4)[1]);
  assert.ok(statSync(path(4)).isFile());
});
attack("a file reached only through a junction is an alias", "UNKNOWN", "ALIAS", ({base, root, path, junction}) => {
  mkdirSync(join(base, "outside"));
  renameSync(path(4), join(base, "outside", fileName(4, G1T)));
  junction(join(base, "outside"), join(root, "alias"));
});
attack("a junction back into the root duplicates every candidate", "AMBIGUOUS", "DUPLICATE_CANDIDATE",
  ({root, junction}) => { junction(join(root, "data"), join(root, "alias")); });
attack("a hard link is an alias", "UNKNOWN", "ALIAS", ({base, path}) => { linkSync(path(4), join(base, "second")); });
attack("two IDs cannot share one file", "UNKNOWN", "ALIAS", ({host, path}) =>
  ({...host, candidates: q => q.id === 5 ? [path(4)] : host.candidates(q)}));
attack("a directory is not a file", "UNKNOWN", "ALIAS", ({path}) => { rmSync(path(4)); mkdirSync(path(4)); });
attack("a filesystem without stable identity is refused", "UNKNOWN", "IDENTITY", ({host}) =>
  ({...host, facts: p => ({...host.facts(p), inode: 0n})}));
attack("a size other than the pin is refused unread", "CONTRADICT", "FILE_SIZE", ({path}) => { writeFileSync(path(1), "x"); });
attack("same-size foreign content fails its digest", "CONTRADICT", "FILE_DIGEST", ({path, files}) => {
  writeFileSync(path(4), Buffer.alloc(files.get(4)[1].length));
});
attack("a file replaced before open is detected", "PARTIAL", "CHANGED", ({host, path, files}) =>
  race(host, path(4), {beforeOpen: () => replace(path(4), files.get(4)[1])}));
attack("an in-place rewrite with a restored timestamp is detected", "PARTIAL", "CHANGED", ({host, path, files}) =>
  race(host, path(4), {beforeRead: () => inPlace(path(4), files.get(4)[1])}));
attack("a rewrite after the last handle check is detected", "PARTIAL", "CHANGED", ({host, path, files}) =>
  race(host, path(4), {afterClose: () => inPlace(path(4), files.get(4)[1])}));
attack("a rewrite the filesystem hides still fails its digest", "CONTRADICT", "FILE_DIGEST", ({host, path}) =>
  ({...host, open(name) {
    const handle = host.open(name);
    return {...handle, read(b) { const n = handle.read(b); if (name === path(4)) b[0] ^= 1; return n; }};
  }}));
test("a file swapped before open is refused without reading it", () => {
  const {files, doc} = bundle();
  withDisk(files, ({host, path}) => {
    rejected(submit(doc, race(host, path(1), {beforeOpen: () => replace(path(1), files.get(1)[1])})), "PARTIAL", "CHANGED");
    assert.deepEqual(host.counts, {opens: 1, reads: 0, closes: 1});
  });
});
attack("real growth is caught by the spare byte even when the reported size is stale", "PARTIAL", "READ_SIZE", ({host, path, files}) => {
  const size = BigInt(files.get(4)[1].length);
  writeFileSync(path(4), pack(files.get(4)[1], "x"));
  const stale = f => f.size === size + 1n ? {...f, size} : f;
  return {...host, facts: p => stale(host.facts(p)), open(p) {
    const handle = host.open(p);
    return {...handle, facts: () => stale(handle.facts())};
  }};
});
for (const [name, size] of [["grown", n => n + 1], ["short", n => n - 1]])
  attack("a " + name + " read is refused even when facts look stable", "PARTIAL", "READ_SIZE", ({host, path}) =>
    ({...host, open(p) {
      const handle = host.open(p);
      return {...handle, read(b) { const n = handle.read(b); return p === path(4) ? size(n) : n; }};
    }}));
attack("an early file changed during a later read fails the final sweep", "PARTIAL", "CHANGED", ({host, path, files}) =>
  race(host, path(6), {afterClose: () => replace(path(1), files.get(1)[1])}));
attack("a second candidate that appears mid-run fails the final sweep", "AMBIGUOUS", "DUPLICATE_CANDIDATE",
  ({host, root, path, files}) => race(host, path(6), {afterClose: () => writeFileSync(join(root, fileName(1, G1M)), files.get(1)[1])}));
attack("a directory swapped for a junction mid-run fails the final sweep", "UNKNOWN", "ALIAS",
  ({host, base, root, path, junction}) => race(host, path(6), {afterClose() {
    renameSync(join(root, "data"), join(base, "moved"));
    junction(join(base, "moved"), join(root, "data"));
  }}));
attack("host failures are reported without their message", "PARTIAL", "READ_FAILED", ({host, path}) =>
  race(host, path(4), {beforeRead() { throw new Error("PRIVATE_MARKER"); }}));
