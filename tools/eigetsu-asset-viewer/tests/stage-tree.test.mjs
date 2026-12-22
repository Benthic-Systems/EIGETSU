// SPDX-License-Identifier: GPL-3.0-only
// Synthetic fixtures only (no game payloads) plus one corpus test that reads
// the private extraction in place and skips when it is absent.
import test from "node:test";
import assert from "node:assert/strict";
import {existsSync, readFileSync, readdirSync} from "node:fs";
import {join} from "node:path";
import {
  stageToken, groupObjectsByStage, stageObjectRows, stageEvidenceText, stageModelFileId,
  stageDecodeProperties, stageFamily, STAGE_MODEL_OBJECT, STAGE_MODEL_TYPE, STAGE_TEXTURES_STATE,
  STAGE_BIND_TABLE, STAGE_ASSET_FAMILIES, STAGE_EVIDENCE
} from "../src/stage-tree.js";
import {parseKidsobjdb, buildNameTable, readKidsobjdbRecord, compactRecord} from "../src/kidsobjdb.js";

const hex32 = n => "0x" + (n >>> 0).toString(16).padStart(8, "0");

test("stage tokens come from obj-* names, case-insensitively", () => {
  assert.equal(stageToken("obj-s510-ArtBoard-back-01"), "s510");
  assert.equal(stageToken("obj-gim-S507-dummy-A"), "s507");
  assert.equal(stageToken("obj-s000-castle"), "s000");
  assert.equal(stageToken("obj-foo-s123-bar-s456"), "s123");
  assert.equal(stageToken("s999"), "s999");
  assert.equal(stageToken("obj-twn-shop"), null);
  assert.equal(stageToken("obj-mesh123"), null);
  assert.equal(stageToken("obj-s12-short"), null);
  assert.equal(stageToken(null), null);
  assert.equal(stageToken(undefined), null);
});

test("objects group by stage and untokened objects stay listed", () => {
  const groups = groupObjectsByStage([
    {object: 0x14, name: "obj-twn-shop"},
    {object: 0x11, name: "obj-s000-gate"},
    {object: 0x12, name: "obj-s012-tree"},
    {object: 0x13, name: "obj-gim-S507-dummy-A"},
    {object: 0x10, name: "obj-s000-castle"}
  ]);
  assert.deepEqual(groups.stages.map(group => group.stage), ["s000", "s012", "s507"]);
  assert.deepEqual(groups.stages[0].objects.map(entry => entry.name), ["obj-s000-castle", "obj-s000-gate"]);
  assert.deepEqual(groups.unstaged.map(entry => entry.name), ["obj-twn-shop"]);
  assert.equal(groups.named, 5);
  assert.equal(groups.tokened, 4);
  assert.deepEqual(groupObjectsByStage([]).stages, []);
});

test("stage reference rows resolve model, G1M, G1CO, KTID and G1T with labels", () => {
  const namedProperties = new Map([[STAGE_MODEL_OBJECT, [0x111]]]);
  const objectsByHash = new Map([
    [0x111, [{type: STAGE_MODEL_TYPE, props: new Map([
      [0x8AB68B3F, [0xAAA]], [0x1E9DEBBD, [0xBBB]], [STAGE_TEXTURES_STATE, [0x222]]])}]],
    [0x222, [{type: 0x3059B9C3, props: new Map([[STAGE_BIND_TABLE, [0x333]]])}]]
  ]);
  const assets = new Map([
    [0xAAA, {ext: "g1m", name: "00000001_aaaa.g1m"}],
    [0xBBB, {ext: "g1co", name: "00000002_bbbb.g1co"}],
    [0xCCC, {ext: "g1t", name: "00000003_cccc.g1t"}]
  ]);
  const rows = stageObjectRows({name: "obj-s000-castle", object: 0x10, namedProperties,
    objectsByHash, assets, g1tIds: [0xCCC]});
  const row = (family, value) => rows.find(entry => entry.family === family && entry.value === value);
  assert.equal(rows[0].family, "name");
  assert.equal(rows[0].evidence, "Strongly supported");
  assert.equal(row("model", 0x111).evidence, "Strongly supported");
  const g1m = row("g1m", 0xAAA);
  assert.equal(g1m.evidence, "Verified");
  assert.equal(g1m.resolution, "00000001_aaaa.g1m");
  assert.match(g1m.rate, /100% of G1M/);
  assert.equal(row("g1co", 0xBBB).evidence, "Verified");
  assert.equal(row("g1co", 0xBBB).resolution, "00000002_bbbb.g1co");
  assert.equal(row("textures", 0x222).evidence, "Strongly supported");
  assert.equal(row("ktid", 0x333).evidence, "Verified");
  const g1t = row("g1t", 0xCCC);
  assert.equal(g1t.evidence, "partial");
  assert.equal(g1t.resolution, "00000003_cccc.g1t");
  assert.match(g1t.rate, /99\.8%/);
  for (const family of ["g1e", "g1em"]) {
    const unlinked = rows.find(entry => entry.family === family);
    assert.equal(unlinked.evidence, "Unknown");
    assert.match(unlinked.note, /No established link from stage objects to Effect records/);
  }
  assert.ok(rows.every(entry => !("transform" in entry) && !("position" in entry)));
  assert.equal(stageModelFileId(namedProperties, objectsByHash), 0xAAA);
  assert.equal(stageModelFileId(new Map(), objectsByHash), null);
});

test("unresolved stage references stay visible as Unknown, never hidden", () => {
  const rows = stageObjectRows({name: "obj-s000-castle", namedProperties: new Map([[STAGE_MODEL_OBJECT, [0x999]]]),
    objectsByHash: new Map(), assets: new Map([[0xAAA, {ext: "g1m", name: "a.g1m"}]]), g1tIds: null});
  assert.ok(rows.some(entry => entry.family === "model-record" && entry.evidence === "Unknown"));
  const g1mMissing = stageObjectRows({name: "obj-s000-castle", namedProperties: new Map([[STAGE_MODEL_OBJECT, [0x111]]]),
    objectsByHash: new Map([[0x111, [{type: STAGE_MODEL_TYPE, props: new Map([[0x8AB68B3F, [0xAAA]]])}]]]),
    assets: new Map()});
  assert.equal(g1mMissing.find(entry => entry.family === "g1m").resolution, "not in the opened folder");
  assert.equal(g1mMissing.find(entry => entry.family === "g1t").evidence, "Unknown");
  assert.match(g1mMissing.find(entry => entry.family === "g1t").note, /Open the game folder/);
  const noModel = stageObjectRows({name: "obj-s000-castle", namedProperties: new Map()});
  assert.equal(noModel.find(entry => entry.family === "model").evidence, "Unknown");
});

test("the evidence statement labels grouping, references and transforms", () => {
  const text = stageEvidenceText();
  assert.match(text, /Stage grouping: Strongly supported/);
  assert.match(text, /Asset references: Verified/);
  assert.match(text, /Transforms: Hypothesis/);
  assert.equal(STAGE_EVIDENCE.grouping.evidence, "Strongly supported");
  assert.equal(STAGE_EVIDENCE.transforms.evidence, "Hypothesis");
  assert.deepEqual(STAGE_ASSET_FAMILIES.map(family => family.family), ["g1m", "g1co", "g1t", "g1e", "g1em"]);
  assert.equal(stageFamily("g1m").property, 0x8AB68B3F);
  assert.equal(stageFamily("g1t").evidence, "partial");
  assert.equal(stageFamily("g1e").evidence, "Unknown");
  assert.ok(stageDecodeProperties().includes(STAGE_MODEL_OBJECT));
  assert.ok(stageDecodeProperties().includes(STAGE_TEXTURES_STATE));
  assert.ok(stageDecodeProperties().includes(STAGE_BIND_TABLE));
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
test("real corpus: 41 stage tokens group every named object and models resolve",
  {skip: !existsSync(CORPUS) ? "extraction not present" : false, timeout: 600000}, () => {
    const files = walk(CORPUS);
    assert.equal(files.length, 3775);
    const entries = [];
    const modelProps = new Map(), nameModels = new Map();
    const decodeOnly = new Set(stageDecodeProperties());
    for (const file of files) {
      const buffer = readFileSync(file);
      const db = parseKidsobjdb(buffer, {compact: true});
      const table = buildNameTable(db.view, db.compact);
      for (const [object, name] of table.names) entries.push({object, name});
      for (let i = 0; i < db.compact.count; i++) {
        const meta = compactRecord(db.compact, i);
        if (meta.kind !== "IDOK" || (meta.typeInfo !== STAGE_MODEL_TYPE &&
            meta.typeInfo !== 0x3059B9C3 && meta.typeInfo !== 0xC4B9B28D)) continue;
        const full = readKidsobjdbRecord(db.view, meta.offset,
          {decodeOnly, maxValuesPerProperty: 64, maxValuesTotal: 4096});
        const props = new Map(full.properties.filter(property => property.decoded?.length)
          .map(property => [property.name, property.decoded]));
        if (!props.size) continue;
        if (full.typeInfo === 0xC4B9B28D) nameModels.set(full.object, props.get(STAGE_MODEL_OBJECT) ?? []);
        else modelProps.set(full.object, [{type: full.typeInfo, props}]);
      }
    }
    assert.equal(entries.length, 5128);
    const groups = groupObjectsByStage(entries);
    assert.equal(groups.stages.length, 41);
    // 18 names use an uppercase token (obj-gim-S507-...); grouping is
    // case-insensitive, so they count as tokened stage objects.
    assert.equal(groups.tokened, 1993);
    assert.equal(groups.unstaged.length, 3135);
    for (const group of groups.stages) assert.match(group.stage, /^s\d{3}$/);
    const stages = groups.stages.map(group => group.stage);
    assert.deepEqual(stages, [...stages].sort());
    // Every named object's model object lives in another database, so this is
    // the cross-file chain the stage view resolves: name -> model hash ->
    // Model record -> G1M file id.
    let resolved = 0;
    for (const entry of entries) {
      for (const modelHash of nameModels.get(entry.object) ?? []) {
        const model = (modelProps.get(modelHash) ?? []).find(candidate => candidate.type === STAGE_MODEL_TYPE);
        assert.ok(model, hex32(modelHash));
        assert.ok((model.props.get(0x8AB68B3F) ?? []).length, hex32(modelHash));
        resolved++;
        break;
      }
    }
    assert.ok(resolved >= new Set(entries.map(entry => entry.object)).size);
  });
