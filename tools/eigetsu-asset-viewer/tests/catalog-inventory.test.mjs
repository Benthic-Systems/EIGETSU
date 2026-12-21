// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,writeFile,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {assembleInventoryCatalog,catalogInputKind,extensionOf,entryProblem,archiveProblem} from "../src/catalog-inventory.js";
import {parseCatalog,buildCatalogModel,MAX_CATALOG_ENTRIES} from "../src/catalog.js";
import {buildCatalog} from "../tools/build-catalog.mjs";

const sha = (c = "a") => c.repeat(64);
const entry = (over = {}) => ({
  source: "a/0x0001.fdata", offset: 16, file_id: "2d442b8d", type_id: "563bdef1",
  flags: 4194304, packed_bytes: 131, bytes: 160, sha256: sha("a"),
  trailing_packed_bytes: 2, output: "payloads/a/0x0001/000000000010_2d442b8d.g1m", ...over
});
const archive = (over = {}) => ({
  source: "a/0x0001.fdata", bytes: 50978, sha256: sha("b"),
  sha256_after: sha("b"), unchanged: true, extracted: 5, errors: 0, ...over
});
const jsonl = (...lines) => lines.map(line => typeof line === "string" ? line : JSON.stringify(line)).join("\n") + "\n";
const archiveObject = map => Object.fromEntries(map);

test("inventory files are detected from their first non-empty line", () => {
  assert.equal(catalogInputKind(jsonl(entry())), "entries");
  assert.equal(catalogInputKind(jsonl(archive())), "archives");
  assert.equal(catalogInputKind(jsonl({kind: "meta", schema: "eigetsu-catalog/2"})), "catalog");
  assert.equal(catalogInputKind("\uFEFF" + jsonl(entry()).replace(/\n/g, "\r\n")), "entries");
  assert.equal(catalogInputKind("{broken\n" + JSON.stringify(entry()) + "\n"), "entries");
  assert.equal(catalogInputKind("{broken\n" + JSON.stringify(archive()) + "\n"), "archives");
  assert.equal(catalogInputKind("{}\n" + JSON.stringify({...entry(), bytes:-1}) + "\n" + JSON.stringify(entry())), "entries");
  assert.equal(catalogInputKind("{broken\n" + JSON.stringify({kind:"meta",schema:"eigetsu-catalog/2"})), null);
  assert.equal(catalogInputKind(JSON.stringify({kind:"asset"}) + "\n" + JSON.stringify(entry())), null);
  assert.equal(catalogInputKind(""), null);
  assert.equal(catalogInputKind(jsonl({hello: "world"})), null);
  assert.equal(catalogInputKind(jsonl({...entry(), output: ""})), null);
});

test("entries and archives assemble the catalog the viewer browses", () => {
  const entriesText = jsonl(entry(),
    entry({file_id: "afbec60c", type_id: "afbec60c", bytes: 268236, sha256: sha("a"),
      output: "payloads/a/0x0001/0000000000d0_afbec60c.g1t"}));
  const archivesText = jsonl(archive());
  const assembled = assembleInventoryCatalog({entriesText, archivesText});
  assert.equal(assembled.meta.schema, "eigetsu-catalog/2");
  assert.deepEqual(assembled.meta.source,
    {entries: 2, archives: 1, extensions: 2, bytes: 268396, duplicateGroups: 1, duplicateRows: 2});
  assert.deepEqual(assembled.meta.archives.get("a/0x0001.fdata"), {bytes: 50978, sha256: sha("b")});
  assert.deepEqual(assembled.entries, [
    {fileId: "2d442b8d", typeId: "563bdef1", ext: "g1m", size: 160, sha256: sha("a"), archive: "a/0x0001.fdata", offset: 16},
    {fileId: "afbec60c", typeId: "afbec60c", ext: "g1t", size: 268236, sha256: sha("a"), archive: "a/0x0001.fdata", offset: 16}
  ]);
  assert.deepEqual(assembled.identities, []);
  assert.equal(assembled.errors, 0);
  assert.equal(assembled.archivesLoaded, true);
  const model = buildCatalogModel({entries: assembled.entries, identities: assembled.identities});
  assert.deepEqual(model.extensionList, [{ext: "g1m", count: 1}, {ext: "g1t", count: 1}]);
  assert.equal(model.duplicateGroups.size, 1);
  // A both-file assembly round-trips through the strict eigetsu-catalog parser.
  const text = jsonl({kind: "meta", ...assembled.meta, archives: archiveObject(assembled.meta.archives)},
    ...assembled.entries.map(asset => ({kind: "asset", ...asset})));
  const parsed = parseCatalog(text);
  assert.deepEqual(parsed.entries, assembled.entries);
  assert.equal(parsed.errors, 0);
});

test("entries-only loads keep archive hashes honestly unknown", () => {
  const assembled = assembleInventoryCatalog({entriesText: jsonl(entry(),
    entry({source: "b/0x0002.fdata", offset: 32, output: "payloads/b/0x0002/000000000020_2d442b8d.weird-ext"}))});
  assert.equal(assembled.archivesLoaded, false);
  assert.deepEqual([...assembled.meta.archives], [
    ["a/0x0001.fdata", {bytes: null, sha256: null}],
    ["b/0x0002.fdata", {bytes: null, sha256: null}]
  ]);
  assert.equal(assembled.meta.source.archives, 2);
  assert.deepEqual(assembled.entries.map(asset => asset.ext), ["g1m", "bin"]);
  // Real eigetsu catalogs remain strictly validated: a null archive hash is rejected.
  const text = jsonl({kind: "meta", ...assembled.meta, archives: archiveObject(assembled.meta.archives)},
    ...assembled.entries.map(asset => ({kind: "asset", ...asset})));
  assert.throws(() => parseCatalog(text), /archive record/);
});

test("malformed and truncated inventory lines are skipped and counted", () => {
  const truncated = JSON.stringify(entry()).slice(0, 60);
  const assembled = assembleInventoryCatalog({
    entriesText: jsonl(entry(), "{broken", truncated, entry({file_id: "xyz"}), entry({bytes: -1}),
      entry({offset: 1.5}), entry({sha256: "short"}), entry({output: ""}), archive(), "[]"),
    archivesText: jsonl(archive(), "{broken", archive({sha256: "nope"}), archive({bytes: -1}), archive())
  });
  assert.equal(assembled.entries.length, 1);
  assert.equal(assembled.entryErrors, 9);
  assert.equal(assembled.archiveErrors, 4);
  assert.equal(assembled.errors, 13);
  assert.equal(assembled.meta.archives.size, 1);
});

test("the entry cap is enforced while assembling", () => {
  const line = JSON.stringify(entry()) + "\n";
  assert.throws(() => assembleInventoryCatalog({entriesText: line.repeat(MAX_CATALOG_ENTRIES + 1)}), /200,000/);
});

test("a supplied archives file must cover every referenced archive", () => {
  assert.throws(() => assembleInventoryCatalog({
    entriesText: jsonl(entry({source: "b/0x0002.fdata"})), archivesText: jsonl(archive())
  }), /missing from archives\.jsonl/);
});

test("an empty entries inventory is rejected", () => {
  assert.throws(() => assembleInventoryCatalog({entriesText: "{broken\n"}), /no valid entries/);
  assert.throws(() => assembleInventoryCatalog({}), /must be text/);
});

test("the extension comes from the output suffix with a bin fallback", () => {
  assert.equal(extensionOf("payloads/a/000_2d442b8d.g1m"), "g1m");
  assert.equal(extensionOf("payloads/a/000_2d442b8d.G1T"), "g1t");
  assert.equal(extensionOf("payloads\\a\\000_2d442b8d.oid"), "oid");
  assert.equal(extensionOf("payloads/a/no-extension"), "bin");
  assert.equal(extensionOf("payloads/a/trailing."), "bin");
  assert.equal(extensionOf("payloads/a/odd.name-ext"), "bin");
  assert.equal(extensionOf(""), "bin");
});

test("shared validators describe the first invalid field", () => {
  assert.equal(entryProblem(entry()), null);
  assert.equal(entryProblem(null), "expected an object");
  assert.equal(entryProblem(entry({file_id: "ABCDEF12"})), "invalid file_id");
  assert.equal(archiveProblem(archive()), null);
  assert.equal(archiveProblem(archive({bytes: 1.5})), "invalid bytes");
});

test("assembly matches tools/build-catalog.mjs on the same inventory", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "eigetsu-inventory-"));
  try {
    const entriesPath = path.join(dir, "entries.jsonl");
    const archivesPath = path.join(dir, "archives.jsonl");
    const outPath = path.join(dir, "catalog.jsonl");
    const entriesText = jsonl(entry(),
      entry({source: "b/0x0002.fdata", offset: 208, file_id: "afbec60c", bytes: 20, sha256: sha("c"),
        output: "payloads/b/0x0002/0000000000d0_afbec60c.ktid"}),
      entry({sha256: sha("c")}));
    const archivesText = jsonl(archive(), archive({source: "b/0x0002.fdata", bytes: 7, sha256: sha("d")}));
    await writeFile(entriesPath, entriesText);
    await writeFile(archivesPath, archivesText);
    await buildCatalog({entriesPath, archivesPath, outPath});
    const converted = parseCatalog(await readFile(outPath, "utf8"));
    const assembled = assembleInventoryCatalog({entriesText, archivesText});
    assert.deepEqual(assembled.entries, converted.entries);
    assert.deepEqual(assembled.meta.source, converted.meta.source);
    assert.equal(assembled.meta.archives.size, converted.meta.archives.size);
    for (const [name, info] of converted.meta.archives) assert.deepEqual(assembled.meta.archives.get(name), info);
  } finally { await rm(dir, {recursive: true, force: true}); }
});
