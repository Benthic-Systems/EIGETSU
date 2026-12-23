// SPDX-License-Identifier: GPL-3.0-only
// Unit tests for the model-state presets: the render-parts chain, the GRP
// partition, the Default mask and the Default/All/Custom/Reset transitions.
// Synthetic data only; the real-corpus test at the end reads the private
// extraction in place and skips when it is absent.
import test from "node:test";
import assert from "node:assert/strict";
import {existsSync, readFileSync, readdirSync} from "node:fs";
import {join} from "node:path";
import {
  MODEL_STATE_CHAIN, DEFAULT_STATE_LABEL, MODEL_STATE_EVIDENCE, MODEL_STATE_ACTIONS,
  defaultStateHint, defaultStateSummary, modelStateOutcome, nextModelState,
  resolvePartsChain, grpPartRanges, validateGrpPartition, defaultVisibleKeys
} from "../src/model-state.js";
import {CHAIN, OBJECT_INDEX_VERSION} from "../src/autolink.js";
import {parseKidsobjdb, readKidsobjdbRecord, compactRecord} from "../src/kidsobjdb.js";
import {parseGRP} from "../src/grp.js";
import {parseG1M} from "../src/formats.js";
import {meshGroupRows} from "../src/mesh-groups.js";

const G1M = 0x11111111, GRP_ID = 0x22222222, MODEL = 0x33333333;
const CONTAINER = 0x44444444, PARTS = 0x55555555, EMPTY_PARTS = 0x66666666;
const PART_A = 0xA1000001, PART_B = 0xA1000002;

function entry(object, type, props = []) {
  return {object, type, props: new Map(props)};
}
function objects(...entries) {
  const map = new Map();
  for (const item of entries) {
    const list = map.get(item.object) ?? [];
    list.push(item);
    map.set(item.object, list);
  }
  return map;
}
// The chain as the object index would hold it: Model -> container -> Hi set.
function chainObjects({modelProps} = {}) {
  return objects(
    entry(MODEL, MODEL_STATE_CHAIN.modelType, modelProps ?? [
      [MODEL_STATE_CHAIN.modelG1M, [G1M]],
      [MODEL_STATE_CHAIN.modelPartsContainer, [CONTAINER]],
      [MODEL_STATE_CHAIN.modelGrpTable, [GRP_ID]]
    ]),
    entry(CONTAINER, MODEL_STATE_CHAIN.containerType, [[MODEL_STATE_CHAIN.containerHiParts, [PARTS]]]),
    entry(PARTS, MODEL_STATE_CHAIN.partsSetType, [[MODEL_STATE_CHAIN.partsSetArray, [PART_A, PART_B, PART_A]]])
  );
}

test("the chain resolves Model -> container -> Hi set -> part hashes", () => {
  const result = resolvePartsChain(chainObjects(), G1M);
  assert.equal(result.ok, true);
  assert.equal(result.reason, null);
  assert.equal(result.modelObject, MODEL);
  assert.equal(result.containerId, CONTAINER);
  assert.equal(result.partsSetId, PARTS);
  assert.equal(result.grpFileId, GRP_ID);
  assert.deepEqual(result.partHashes, [PART_A, PART_B], "part hashes are deduplicated");
});

test("a duplicate Model with an empty container does not mask a resolvable one", () => {
  const map = chainObjects();
  const list = map.get(MODEL);
  map.set(MODEL, [entry(MODEL, MODEL_STATE_CHAIN.modelType, [
    [MODEL_STATE_CHAIN.modelG1M, [G1M]],
    [MODEL_STATE_CHAIN.modelPartsContainer, [0]]
  ]), ...list]);
  assert.equal(resolvePartsChain(map, G1M).ok, true);
});

test("an object id is only followed to a record of the expected type", () => {
  const map = objects(
    entry(MODEL, MODEL_STATE_CHAIN.modelType, [
      [MODEL_STATE_CHAIN.modelG1M, [G1M]],
      [MODEL_STATE_CHAIN.modelPartsContainer, [CONTAINER]],
      [MODEL_STATE_CHAIN.modelGrpTable, [GRP_ID]]
    ]),
    entry(CONTAINER, MODEL_STATE_CHAIN.partsSetType, [[MODEL_STATE_CHAIN.containerHiParts, [PARTS]]]),
    entry(PARTS, MODEL_STATE_CHAIN.partsSetType, [[MODEL_STATE_CHAIN.partsSetArray, [PART_A]]])
  );
  const result = resolvePartsChain(map, G1M);
  assert.equal(result.ok, false);
  assert.match(result.reason, /parts container/);
});

test("each unresolved hop falls back with its own reason", () => {
  const base = () => chainObjects();
  assert.match(resolvePartsChain(objects(), G1M).reason, /No Model record/);
  assert.match(resolvePartsChain(objects(), -1).reason, /No valid G1M file ID/);
  let map = base(); map.delete(CONTAINER);
  assert.match(resolvePartsChain(map, G1M).reason, /parts container record was not found/);
  map = chainObjects();
  map.get(CONTAINER)[0].props.set(MODEL_STATE_CHAIN.containerHiParts, [0]);
  assert.match(resolvePartsChain(map, G1M).reason, /no Hi parts set/);
  map = chainObjects(); map.delete(PARTS);
  assert.match(resolvePartsChain(map, G1M).reason, /Hi parts set record was not found/);
  map = chainObjects();
  map.get(PARTS)[0].props.set(MODEL_STATE_CHAIN.partsSetArray, []);
  assert.match(resolvePartsChain(map, G1M).reason, /Hi parts set is empty/);
  map = chainObjects({modelProps: [
    [MODEL_STATE_CHAIN.modelG1M, [G1M]],
    [MODEL_STATE_CHAIN.modelPartsContainer, [CONTAINER]],
    [MODEL_STATE_CHAIN.modelGrpTable, [0]]
  ]});
  assert.match(resolvePartsChain(map, G1M).reason, /no GRP group table/);
});

test("GRP records map to list-1 group ranges in file order", () => {
  const {ranges, totalGroups} = grpPartRanges([
    {index: 0, hash: PART_A, m: 1, n: 1},
    {index: 1, hash: PART_B, m: 2, n: 3},
    {index: 2, hash: 0x99999999, m: 0, n: 0},
    {index: 3, hash: PART_A, m: 1, n: 2}
  ]);
  assert.equal(totalGroups, 4, "empty records cover no groups");
  assert.deepEqual(ranges.get(PART_A), [{start: 0, count: 1, index: 0}, {start: 3, count: 1, index: 3}]);
  assert.deepEqual(ranges.get(PART_B), [{start: 1, count: 2, index: 1}]);
  assert.equal(ranges.has(0x99999999), false);
});

test("the GRP partition must cover list 1 exactly with matching submesh counts", () => {
  const groups = [{indices: [0, 1]}, {indices: [2]}, {indices: [3, 4]}];
  assert.equal(validateGrpPartition([{index: 0, m: 2, n: 3}, {index: 1, m: 1, n: 2}], groups).ok, true);
  const short = validateGrpPartition([{index: 0, m: 2, n: 3}], groups);
  assert.equal(short.ok, false);
  assert.match(short.reason, /covers 2 list-1 group\(s\) but this model has 3/);
  const over = validateGrpPartition([{index: 0, m: 4, n: 5}], groups);
  assert.equal(over.ok, false);
  assert.match(over.reason, /more groups/);
  const badCount = validateGrpPartition([{index: 0, m: 1, n: 9}, {index: 1, m: 2, n: 3}], groups);
  assert.equal(badCount.ok, false);
  assert.match(badCount.reason, /GRP record 0 names 9 submesh\(es\) but its group range has 2/);
});

test("Default keeps covered list-1 rows, merged tags and the synthetic row", () => {
  const groups = [
    {name: "A", kind: 0x20000, list: 1, ordinal: 0, indices: [0]},
    {name: "B", kind: 0x20000, list: 1, ordinal: 1, indices: [1]},
    {name: "A", kind: 0x20000, list: 2, ordinal: 0, indices: [2]},
    {name: "C", kind: 0x20000, list: 1, ordinal: 2, indices: [3]}
  ];
  const rows = meshGroupRows(groups);
  rows.push({key: "ungrouped", tag: "", synthetic: true, members: [], indices: new Set([4])});
  const {ranges} = grpPartRanges([{index: 0, hash: PART_A, m: 2, n: 2}, {index: 1, hash: PART_B, m: 1, n: 1}]);
  const result = defaultVisibleKeys(rows, [PART_A, 0xDEADBEEF], ranges);
  assert.deepEqual([...result.keys].sort(), ["A", "B", "ungrouped"],
    "A is visible through its list-1 member; the list-2-only tag is never matched by ordinal alone");
  assert.equal(result.matchedParts, 1);
  assert.equal(result.unmatchedParts, 1);
  assert.deepEqual([...result.covered].sort(), [0, 1]);
  assert.deepEqual([...result.hiddenSources], [2],
    "the merged row keeps its list-2 submesh hidden: the chain is list 1 only");
  const shared = meshGroupRows([
    {name: "A", list: 1, ordinal: 0, indices: [0]},
    {name: "A", list: 2, ordinal: 0, indices: [0]}
  ]);
  const sharedResult = defaultVisibleKeys(shared, [PART_A], grpPartRanges([{hash: PART_A, m: 1, n: 1}]).ranges);
  assert.deepEqual([...sharedResult.hiddenSources], [],
    "a submesh also claimed by a covered list-1 record is never hidden");
});

test("the selector keeps Default, All, Custom and Reset and adds Coherent", () => {
  assert.equal(nextModelState("all", "default"), "default");
  assert.equal(nextModelState("default", "all"), "all");
  assert.equal(nextModelState("all", "custom"), "custom");
  assert.equal(nextModelState("default", "manual-edit"), "custom");
  assert.equal(nextModelState("custom", "reset"), "default");
  assert.equal(nextModelState("custom", "reset"), nextModelState("custom", "default"));
  assert.equal(nextModelState("all", "unknown"), "all");
  // Coherent is an additional viewer heuristic; it never replaces an entry.
  assert.deepEqual([...MODEL_STATE_ACTIONS], ["default", "all", "coherent", "custom", "reset"]);
  assert.equal(nextModelState("default", "coherent"), "coherent");
  assert.equal(nextModelState("coherent", "all"), "all");
  assert.equal(nextModelState("coherent", "default"), "default");
  assert.equal(nextModelState("coherent", "manual-edit"), "custom");
  assert.equal(nextModelState("coherent", "custom"), "custom");
  assert.equal(nextModelState("coherent", "unknown"), "coherent");
});

test("preset transitions stay independent and Reset returns to Default from every state", () => {
  // Coherent is never sticky: All, Custom and Default all replace it.
  assert.equal(nextModelState("coherent", "all"), "all");
  assert.equal(nextModelState("coherent", "custom"), "custom");
  assert.equal(nextModelState("coherent", "default"), "default");
  // Reset is the Default action from every state (the app re-resolves the chain).
  for (const state of ["all", "coherent", "custom", "default"])
    assert.equal(nextModelState(state, "reset"), "default", state);
  // Round trips do not remember the previous preset.
  assert.equal(nextModelState(nextModelState("all", "coherent"), "all"), "all");
  assert.equal(nextModelState(nextModelState("custom", "coherent"), "custom"), "custom");
  // The Coherent preview writes nothing; only a manual edit turns it Custom.
  assert.equal(nextModelState("coherent", "manual-edit"), "custom");
});

test("Default falls back to All with the reason, never silently", () => {
  const ok = modelStateOutcome("default", {ok: true});
  assert.equal(ok.state, "default");
  assert.equal(ok.label, DEFAULT_STATE_LABEL);
  assert.equal(ok.notice, null);
  const failed = modelStateOutcome("reset", {ok: false, reason: "The Hi parts set is empty."});
  assert.equal(failed.state, "all");
  assert.match(failed.notice, /Reset unavailable: The Hi parts set is empty\./);
  assert.match(failed.notice, /Showing All groups instead/);
  assert.match(failed.notice, /Unknown/);
});

test("evidence labels are explicit and the default is never called the game default", () => {
  assert.deepEqual(MODEL_STATE_EVIDENCE,
    {partIds: "Verified", grpPartition: "Verified", hiAppearance: "Inferred", defaultSelection: "Unknown"});
  assert.equal(DEFAULT_STATE_LABEL, "Inferred default (render-parts Hi set)");
  const hint = defaultStateHint();
  assert.ok(hint.startsWith(DEFAULT_STATE_LABEL));
  assert.match(hint, /Verified/);
  assert.match(hint, /Inferred/);
  assert.match(hint, /Unknown/);
  assert.equal(/\bgame default\b(?! selection)/.test(DEFAULT_STATE_LABEL), false);
  const summary = defaultStateSummary({partHashes: [1, 2, 3]}, {keys: new Set(["a", "b"]),
    matchedParts: 2, unmatchedParts: 1, covered: new Set([0, 1, 2, 3])}, 5);
  assert.match(summary, /2 of 3 part id\(s\)/);
  assert.match(summary, /1 name no part here/);
  assert.match(summary, /4 of 5 list-1 group\(s\)/);
});

test("the shared object index retains the model-state chain properties", () => {
  assert.equal(CHAIN.partsContainer, MODEL_STATE_CHAIN.modelPartsContainer);
  assert.equal(CHAIN.grpTable, MODEL_STATE_CHAIN.modelGrpTable);
  assert.equal(CHAIN.hiParts, MODEL_STATE_CHAIN.containerHiParts);
  assert.equal(CHAIN.partsArray, MODEL_STATE_CHAIN.partsSetArray);
  assert.equal(CHAIN.g1co, 0x1E9DEBBD, "the stage scene tree resolves collision through the shared index");
  assert.equal(OBJECT_INDEX_VERSION, 3, "the retained chain changed, so the persisted index version is bumped");
});

// ---- Real corpus: read the private extraction in place, skip when absent ----
const CORPUS = process.env.EIGETSU_MODEL_STATE_CORPUS ?? "E:\\FateSR-Private-Extraction-f2daff3\\payloads";
function walk(dir, out = []) {
  for (const item of readdirSync(dir, {withFileTypes: true})) {
    const full = join(dir, item.name);
    if (item.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}
const hex = value => "0x" + (value >>> 0).toString(16).padStart(8, "0");

test("real corpus: a Model record's Hi parts set partitions its G1M list-1 groups",
  {skip: !existsSync(CORPUS) ? "extraction not present" : false, timeout: 600000}, () => {
    const all = walk(CORPUS), byId = new Map();
    for (const file of all) {
      const match = /_([0-9a-f]{8})\.[a-z0-9]+$/i.exec(file);
      if (!match) continue;
      const id = parseInt(match[1], 16);
      const list = byId.get(id) ?? [];
      list.push(file);
      byId.set(id, list);
    }
    const files = all.filter(file => file.toLowerCase().endsWith(".kidsobjdb")).sort();
    assert.ok(files.length > 0, "kidsobjdb files exist");
    const models = new Map(), sixCs = new Map(), partsSets = new Map();
    const evaluated = new Set(), rejected = [], g1mCache = new Map(), grpCache = new Map();
    let accepted = null, candidates = 0;
    outer:
    for (const file of files) {
      const bytes = readFileSync(file);
      const db = parseKidsobjdb(bytes, {compact: true});
      for (let i = 0; i < db.compact.count; i++) {
        const record = compactRecord(db.compact, i);
        if (record.kind !== "IDOK") continue;
        const type = record.typeInfo;
        if (type !== MODEL_STATE_CHAIN.modelType && type !== MODEL_STATE_CHAIN.containerType &&
            type !== MODEL_STATE_CHAIN.partsSetType) continue;
        const names = type === MODEL_STATE_CHAIN.modelType
          ? [MODEL_STATE_CHAIN.modelG1M, MODEL_STATE_CHAIN.modelPartsContainer, MODEL_STATE_CHAIN.modelGrpTable]
          : type === MODEL_STATE_CHAIN.containerType
            ? [MODEL_STATE_CHAIN.containerHiParts]
            : [MODEL_STATE_CHAIN.partsSetArray];
        const full = readKidsobjdbRecord(db.view, record.offset, {decodeOnly: new Set(names), maxValuesPerProperty: 64});
        const props = new Map(full.properties.map(property => [property.name, property.decoded ?? []]));
        if (type === MODEL_STATE_CHAIN.modelType) {
          if (!models.has(record.object)) models.set(record.object, props);
        } else if (type === MODEL_STATE_CHAIN.containerType) {
          const hi = (props.get(MODEL_STATE_CHAIN.containerHiParts) ?? [])[0] ?? 0;
          if (hi) sixCs.set(record.object, hi);
        } else {
          const parts = (props.get(MODEL_STATE_CHAIN.partsSetArray) ?? []).filter(Boolean);
          if (parts.length) partsSets.set(record.object, parts);
        }
        for (const [object, props6] of models) {
          if (evaluated.has(object)) continue;
          const g1m = (props6.get(MODEL_STATE_CHAIN.modelG1M) ?? [])[0] ?? 0;
          const container = (props6.get(MODEL_STATE_CHAIN.modelPartsContainer) ?? [])[0] ?? 0;
          const grp = (props6.get(MODEL_STATE_CHAIN.modelGrpTable) ?? [])[0] ?? 0;
          const hi = sixCs.get(container);
          if (!g1m || !grp || !hi || !partsSets.has(hi)) continue;
          evaluated.add(object);
          candidates++;
          const grpPath = (byId.get(grp) ?? []).find(path => path.toLowerCase().endsWith(".grp"));
          const g1mPath = (byId.get(g1m) ?? []).find(path => path.toLowerCase().endsWith(".g1m"));
          if (!grpPath || !g1mPath) { rejected.push(hex(object) + ": files missing"); continue; }
          if (!g1mCache.has(g1m)) g1mCache.set(g1m, parseG1M(readFileSync(g1mPath)));
          if (!grpCache.has(grp)) grpCache.set(grp, parseGRP(readFileSync(grpPath)));
          const model = g1mCache.get(g1m), grpData = grpCache.get(grp);
          const list1 = (model.meshGroups ?? []).filter(group => group.list === 1);
          const partition = validateGrpPartition(grpData.records, list1);
          const {ranges, totalGroups} = grpPartRanges(grpData.records);
          const visible = defaultVisibleKeys(meshGroupRows(model.meshGroups ?? []), partsSets.get(hi), ranges);
          if (!partition.ok) { rejected.push(hex(object) + ": " + partition.reason); continue; }
          if (totalGroups !== list1.length) { rejected.push(hex(object) + ": group count"); continue; }
          if (visible.matchedParts < 1 || visible.keys.size < 1) {
            rejected.push(hex(object) + ": Hi set names no list-1 group");
            continue;
          }
          accepted = {object, g1m, grp, hi, list1, visible};
          break outer;
        }
      }
    }
    assert.ok(accepted, "a Model record whose Hi parts set selects list-1 groups was found" +
      " (candidates " + candidates + "; rejected " + rejected.slice(0, 5).join("; ") + ")");
    assert.ok(accepted.visible.covered.size > 0);
    for (const ordinal of accepted.visible.covered) assert.ok(ordinal < accepted.list1.length);
    assert.ok(accepted.list1.length > 0);
  });
