// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {openSync, closeSync, lstatSync, mkdtempSync, realpathSync, rmdirSync, rmSync, statSync,
  symlinkSync, unlinkSync, writeFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {tmpdir} from "node:os";
import {dirname, join} from "node:path";

const cli = fileURLToPath(new URL("../tools/scan-metadata-provenance.mjs", import.meta.url));
function run(args, stdout = "pipe", path = cli, cwd = undefined) {
  const child = spawnSync(process.execPath, ["--max-old-space-size=192", path, ...args], {
    cwd, encoding: "utf8", stdio: ["ignore", stdout, "pipe"], timeout: 60000,
    maxBuffer: 2 * 1024 * 1024, windowsHide: true
  });
  assert.ifError(child.error);
  assert.equal(child.signal, null);
  assert.equal(child.stderr, "");
  assert.doesNotMatch(child.stdout ?? "", /PRIVATE_MARKER|[\\/]{2}|\.mjs|\.json/i);
  return child;
}
function report(name, outcome, reason) {
  const child = run(["--synthetic", name]);
  const r = JSON.parse(child.stdout);
  assert.equal(child.status, outcome === "AGREE" ? 0 : 2);
  assert.equal(r.schema, "synthetic-association/1");
  assert.equal(r.authority, "UNVERIFIED");
  assert.equal(r.outcome, outcome);
  assert.equal(r.reason, reason);
  if (reason) {
    assert.deepEqual(Object.keys(r).sort(), ["authority", "outcome", "reason", "rows", "schema", "used"]);
    assert.deepEqual(r.rows, []);
  } else {
    assert.equal(r.rows.length, 5);
    assert.equal(r.differences, outcome === "AGREE" ? 0 : 1);
    assert.match(r.inventorySha256, /^[0-9a-f]{64}$/);
    for (const {mismatches = [], ...row} of r.rows) {
      assert.ok(Object.values(row).every(Number.isSafeInteger));
      if (!r.differences) assert.deepEqual(mismatches, []);
    }
  }
  return r;
}

test("strict join preserves stage order, source ordinals, topology and extra viewer indices", () => {
  const r = report("agree", "AGREE");
  assert.deepEqual(r.used, {files: 6, bytes: 652, databases: 2, records: 4, descriptors: 5,
    objects: 4, tables: 1, slots: 2, materials: 2, stages: 3, submeshes: 2, primitives: 3, joins: 5});
  assert.deepEqual(r.types, {modelId: 0xd40b3c8f, stateId: 0x3059b9c3,
    textureId: 0xff7dbfd4, target: "G1M", tableId: "KTID", fileId: "G1T"});
  assert.deepEqual(r.properties, {target: 0x8ab68b3f, stateId: 0xf92c5190,
    tableId: 0x7a1e1ef8, fileId: 0x6c7321d2});
  assert.deepEqual(r.rows.map(x => [x.source, x.ordinal, x.viewerIndex, x.topology,
    x.material, x.group, x.stage, x.slot, x.fileId]), [
    [0, 0, 0, 3, 1, 0, 0, 0, 4], [0, 0, 0, 3, 1, 0, 1, 1, 5],
    [0, 1, 2, 4, 1, 0, 0, 0, 4], [0, 1, 2, 4, 1, 0, 1, 1, 5],
    [1, 0, 1, 3, 0, 1, 0, 1, 5]
  ]);
  assert.deepEqual(report("read-once", "AGREE"), r);
});

const conflicts = {topology: "topology", index: "viewerIndex", material: "material",
  stage: "stageType", texture: "fileId"};
for (const [name, field] of Object.entries(conflicts)) {
  test("independent reference detects wrong " + field, () => {
    const r = report("wrong-" + name, "CONTRADICT");
    assert.deepEqual(r.rows.flatMap(x => x.mismatches ?? []), [field]);
  });
}
const negatives = {
  UNKNOWN: {
    "zero-slot": "SLOT_GAP", "zero-link": "NULL_LINK",
    "slot-gap": "SLOT_GAP", "stage-gap": "STAGE_SLOT", "missing-object": "OBJECT_TYPE",
    "wrong-object": "OBJECT_TYPE", "wrong-owner": "PROPERTY_TYPE", "wrong-resource": "RESOURCE_TYPE",
    "wrong-table": "RESOURCE_TYPE", "missing-file": "MISSING_RESOURCE", "bad-descriptor": "DESCRIPTOR",
    "bad-width": "PROPERTY_TYPE", "bad-count": "INVALID_INPUT", "unsupported-record": "IDOK_REQUIRED",
    "bad-topology": "PRIMITIVE", "material-gap": "MATERIAL_BINDING", "group-gap": "MATERIAL_BINDING",
    "empty-db": "DB_HEADER", "db-count": "DB_COUNT", path: "SCHEMA", "extra-field": "SCHEMA",
    "invalid-identity": "REFERENCE", "bad-entry": "G1T_ENTRY", "bad-type": "SCHEMA",
    "bad-size": "SCHEMA", "bad-digest": "SCHEMA", trailing: "MODEL_HEADER"
  },
  AMBIGUOUS: {
    "repeated-object": "REPEATED_BINDING", "repeated-file": "REPEATED_BINDING",
    "duplicate-slot": "DUPLICATE_SLOT", "multi-entry": "MULTI_ENTRY",
    "duplicate-property": "DUPLICATE_PROPERTY", "multiple-links": "MULTIPLE_LINKS",
    "duplicate-object": "DUPLICATE_OBJECT", "late-duplicate": "DUPLICATE_RESOURCE",
    "two-models": "MULTIPLE_MODELS", "duplicate-reference": "DUPLICATE_REFERENCE",
    "group-conflict": "MULTIPLE_GROUPS"
  },
  PARTIAL: {
    "missing-stage": "COVERAGE", empty: "EMPTY_OR_INVALID", incomplete: "INVENTORY_COUNT",
    skipped: "READ_FAILED", "short-read": "SHORT_READ", digest: "DIGEST",
    "join-cap": "JOINS_CAP", "files-cap": "FILES_CAP"
  }
};
for (const [outcome, cases] of Object.entries(negatives)) {
  for (const [name, reason] of Object.entries(cases)) {
    test(name + " fails closed", () => report(name, outcome, reason));
  }
}

test("caps apply before the forbidden producer can run, including across databases", () => {
  assert.equal(report("file-cap", "PARTIAL", "FILE_CAP").used.bytes, 0);
  const r = report("bytes-cap", "PARTIAL", "BYTES_CAP");
  assert.equal(r.used.bytes, 128 * 1024 * 1024);
  assert.equal(r.used.databases, 8);
});
test("global record reservation accepts exactly one million and rejects one more", () => {
  assert.equal(report("records-exact", "AGREE").used.records, 1_000_000);
  assert.equal(report("records-cap", "PARTIAL", "RECORDS_CAP").used.records, 500004);
});
test("stream a million extra descriptors and detect a duplicate even in the final row", () => {
  const good = report("large", "AGREE");
  assert.equal(good.used.files, 1_000_006);
  assert.equal(good.used.bytes, 44_000_652);
  const late = report("late-failure", "AMBIGUOUS", "DUPLICATE_RESOURCE");
  assert.equal(late.used.files, good.used.files);
  assert.equal(late.used.bytes, good.used.bytes - 44);
});
test("no path mode, output option, traversal, junction argument or echoed diagnostics", () => {
  for (const args of [[], ["--root", "PRIVATE_MARKER"], ["--synthetic", "../PRIVATE_MARKER"],
    ["--synthetic", "agree", "--out", cli], ["--synthetic", "PRIVATE_MARKER/junction/child"],
    ["--synthetic", "agree", "--input", cli], ["--synthetic", "__proto__"]]) {
    const child = run(args);
    assert.equal(child.status, 64);
    assert.equal(child.stdout, "");
  }
});
test("decline regular-file stdout even when it aliases the CLI source", () => {
  const fd = openSync(cli, "r");
  try { assert.equal(run(["--synthetic", "agree"], fd).status, 64); }
  finally { closeSync(fd); }
});
test("regular-file redirection truncates before the scanner can refuse it", () => {
  const dir = mkdtempSync(join(tmpdir(), "metadata-provenance-"));
  const output = join(dir, "disposable-report.json");
  try {
    writeFileSync(output, "disposable sentinel");
    const fd = openSync(output, "w");
    let child;
    try { child = run(["--synthetic", "agree"], fd); }
    finally { closeSync(fd); }
    assert.equal(statSync(output).size, 0);
    assert.equal(child.status, 64);
  } finally { rmSync(dir, {recursive: true, force: true}); }
});
test("importing the runner module is inert even with runnable arguments", () => {
  const url = new URL("../tools/metadata-provenance-cli.mjs", import.meta.url).href;
  const child = spawnSync(process.execPath, ["--input-type=module", "-e",
    `await import(${JSON.stringify(url)})`, "--", "--synthetic", "slot-gap"],
  {encoding: "utf8", timeout: 10000, windowsHide: true});
  assert.ifError(child.error);
  assert.equal(child.status, 0);
  assert.equal(child.stdout, "");
  assert.equal(child.stderr, "");
});
test("a directory junction or symlink alias runs the same CLI as the direct path", () => {
  const source = dirname(cli), entry = "scan-metadata-provenance.mjs";
  const dir = mkdtempSync(join(tmpdir(), "metadata-provenance-"));
  const alias = join(dir, "alias");
  try {
    // "junction" applies to Windows only. Elsewhere this is a directory symlink.
    symlinkSync(source, alias, "junction");
    assert.ok(lstatSync(alias).isSymbolicLink());
    assert.equal(realpathSync(alias), realpathSync(source));
    const direct = report("slot-gap", "UNKNOWN", "SLOT_GAP");
    for (const [path, cwd] of [[cli], [join(alias, entry)], [entry, alias]]) {
      const gap = run(["--synthetic", "slot-gap"], "pipe", path, cwd);
      assert.equal(gap.status, 2);
      assert.deepEqual(JSON.parse(gap.stdout), direct);
      const agree = run(["--synthetic", "agree"], "pipe", path, cwd);
      assert.equal(agree.status, 0);
      assert.equal(JSON.parse(agree.stdout).rows.length, 5);
      for (const args of [["--bogus"], ["--synthetic", "bogus"]]) {
        const bogus = run(args, "pipe", path, cwd);
        assert.equal(bogus.status, 64);
        assert.equal(bogus.stdout, "");
      }
    }
  } finally {
    // Remove the link itself, then the empty directory. Neither call recurses,
    // so cleanup cannot reach the source files.
    try { unlinkSync(alias); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
    rmdirSync(dir);
  }
  assert.ok(statSync(cli).isFile());
});

const focusedNegatives = {
  "missing-property": ["UNKNOWN", "MISSING_PROPERTY"], "column-cap": ["PARTIAL", "COLUMN_CAP"],
  "table-size": ["UNKNOWN", "TABLE_SIZE"], "zero-count": ["UNKNOWN", "DESCRIPTOR"],
  "bad-g1t-header": ["UNKNOWN", "G1T_HEADER"], "section-bounds": ["UNKNOWN", "SECTION"],
  "section-tiling": ["UNKNOWN", "SECTION_SIZE"], "model-coverage": ["UNKNOWN", "MODEL_COVERAGE"],
  "material-cap": ["PARTIAL", "MATERIALS_CAP"], "stage-cap": ["PARTIAL", "STAGES_CAP"],
  "slot-cap": ["PARTIAL", "SLOTS_CAP"], "table-cap": ["PARTIAL", "TABLES_CAP"],
  "objects-cap": ["PARTIAL", "OBJECTS_CAP"], "descriptors-cap": ["PARTIAL", "DESCRIPTORS_CAP"]
};
for (const [name, [outcome, reason]] of Object.entries(focusedNegatives)) {
  test(name + " bounded regression", () => report(name, outcome, reason));
}
test("inventory overrun against the declared count fails before the extra row is read", () => {
  const r = report("inventory-overrun", "PARTIAL", "INVENTORY_COUNT");
  assert.equal(r.used.files, 6);
  assert.equal(r.used.bytes, 652);
});
test("surplus synthetic inventory does not imply associations", () => {
  const r = report("surplus-inventory", "AGREE");
  assert.equal(r.used.files, 7);
  assert.equal(r.rows.length, 5);
});
