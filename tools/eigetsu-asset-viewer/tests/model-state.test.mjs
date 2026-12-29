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
  resolvePartsChain, grpPartRanges, validateGrpPartition, defaultVisibleKeys,
  REFERENCE_APPEARANCE_LABEL, REFERENCE_APPEARANCE_SPEC, REFERENCE_STATE_EVIDENCE,
  referenceStateHint, referenceStateSummary, referenceStateFallback,
  resolveFolderPartsSets, grpPartBlocks, referenceAppearanceVisibility, referenceVisibleKeys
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
  // Coherent and Reference appearance are additional viewer states; neither replaces an entry.
  assert.deepEqual([...MODEL_STATE_ACTIONS], ["default", "all", "coherent", "reference", "custom", "reset"]);
  assert.equal(nextModelState("all", "reference"), "reference");
  assert.equal(nextModelState("reference", "manual-edit"), "custom");
  assert.equal(nextModelState("reference", "all"), "all");
  assert.equal(nextModelState("reference", "coherent"), "coherent");
  assert.equal(nextModelState("reference", "default"), "default");
  assert.equal(nextModelState("reference", "reset"), "default");
  assert.equal(nextModelState("reference", "custom"), "custom");
  assert.equal(nextModelState("reference", "unknown"), "reference");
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
  assert.match(hint, /shared folder parts/);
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
  assert.equal(OBJECT_INDEX_VERSION, 4, "the retained chain changed, so the persisted index version is bumped");
  assert.equal(CHAIN.partsFolder, MODEL_STATE_CHAIN.modelPartsFolder);
  assert.equal(CHAIN.folderPartsSets, MODEL_STATE_CHAIN.folderPartsSets);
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


// ---- Reference appearance (Inferred): exact GRP part membership ----
const PART_BODY = 0x3057221F, PART_BRAID_LONG = 0x87603344, PART_BRAID_SHORT = 0xE80CEEE6;
const PART_SLEEVES = 0x47AB9E97, PART_HILT = 0x6B899DC5, PART_FEET = 0xF7CF53B8;
const PART_MASK_A = 0xB6CB4E25, PART_MASK_B = 0xE93E8605;
const PART_BLADE_A = 0xBE31EEC2, PART_BLADE_B = 0x82C3D0E1, PART_BLADE_C = 0x4755B300;
const PART_UNCOVERED = 0xC326D0FB, PART_B586 = 0xB586DFD8;

function syntheticBlocks(){
  return [
    {index:0, hash:PART_BODY, m:3, n:3, q:1, list1Sources:[0,1,2], list2Sources:[3], sources:[0,1,2,3]},
    {index:1, hash:PART_MASK_A, m:1, n:1, q:1, list1Sources:[4], list2Sources:[5], sources:[4,5]},
    {index:2, hash:PART_MASK_B, m:1, n:1, q:1, list1Sources:[6], list2Sources:[7], sources:[6,7]},
    {index:3, hash:PART_BRAID_SHORT, m:1, n:1, q:0, list1Sources:[8], list2Sources:[], sources:[8]},
    {index:4, hash:PART_BRAID_LONG, m:1, n:1, q:0, list1Sources:[9], list2Sources:[], sources:[9]},
    {index:5, hash:PART_SLEEVES, m:1, n:1, q:0, list1Sources:[10], list2Sources:[], sources:[10]},
    {index:6, hash:PART_BLADE_A, m:1, n:1, q:0, list1Sources:[11], list2Sources:[], sources:[11]},
    {index:7, hash:PART_HILT, m:1, n:1, q:0, list1Sources:[12], list2Sources:[], sources:[12]},
    {index:8, hash:PART_FEET, m:1, n:1, q:0, list1Sources:[13], list2Sources:[], sources:[13]},
    {index:9, hash:PART_UNCOVERED, m:2, n:2, q:0, list1Sources:[14,15], list2Sources:[], sources:[14,15]}
  ];
}
function syntheticGroups(){
  const l1=[[0],[1],[2],[4],[6],[8],[9],[10],[11],[12],[13],[14],[15]];
  const l2=[[3],[5],[7]];
  return [
    ...l1.map((indices,ordinal)=>({list:1,ordinal,name:"@L1",kind:0x20000,indices})),
    ...l2.map((indices,ordinal)=>({list:2,ordinal,name:"@L2",kind:0x20000,indices}))
  ];
}
function syntheticRecords(){
  return syntheticBlocks().map(({index,hash,m,n,q})=>({index,hash,m,n,q}));
}
function syntheticSets(){
  const main=[PART_BODY,PART_BRAID_LONG,PART_SLEEVES,PART_HILT,PART_FEET];
  return [
    {id:0x95D294EE,partHashes:main},
    {id:0x7B1403AF,partHashes:[...main,PART_BLADE_A]},
    {id:0x60557270,partHashes:[...main,PART_BLADE_B]},
    {id:0x4596E131,partHashes:[PART_BODY,PART_BRAID_LONG,PART_SLEEVES,PART_BLADE_C,PART_FEET]},
    {id:0x2AD84FF2,partHashes:main},
    {id:0xBFDE0AF6,partHashes:[]},
    {id:0xA51F79B7,partHashes:[PART_BODY,PART_BRAID_SHORT,PART_SLEEVES,PART_BLADE_A,PART_HILT,PART_FEET]},
    {id:0x4EB1F3DF,partHashes:[PART_BODY,PART_BRAID_SHORT,PART_SLEEVES,PART_BLADE_B,PART_HILT,PART_FEET]}
  ];
}

test("GRP part blocks partition list 1 and list 2 by m/n/q submesh counts", () => {
  const result=grpPartBlocks(syntheticRecords(),syntheticGroups());
  assert.equal(result.ok,true,result.reason);
  assert.equal(result.blocks.length,10);
  assert.equal(result.list1Groups,13);
  assert.equal(result.list2Groups,3);
  assert.equal(result.totalSources,16);
  assert.deepEqual(result.blocks[0].list1Ordinals,[0,1,2]);
  assert.deepEqual(result.blocks[0].list1Sources,[0,1,2],"n list-1 submeshes");
  assert.deepEqual(result.blocks[0].list2Sources,[3],"q list-2 submeshes");
  assert.deepEqual(result.blocks[4].sources,[9],"long braid part");
  assert.deepEqual(result.blocks.map(b=>b.sources).flat().sort((a,b)=>a-b),Array.from({length:16},(_,i)=>i));
});

test("GRP part blocks refuse a mismatched or overlapping table", () => {
  const groups=syntheticGroups(),records=syntheticRecords();
  assert.match(grpPartBlocks([...records,{index:10,hash:0xDEADBEEF,m:1,n:1,q:0}],groups).reason,/more list-1 groups/);
  assert.match(grpPartBlocks(records.slice(0,-1),groups).reason,/covers 11 list-1 groups/);
  const badN=records.map(r=>r.index===0?{...r,n:4}:r);
  assert.match(grpPartBlocks(badN,groups).reason,/names 4 list-1 submesh/);
  const badQ=records.map(r=>r.index===0?{...r,q:2}:r);
  assert.match(grpPartBlocks(badQ,groups).reason,/overshoots|more list-2/);
  const overlap=groups.map(g=>g.ordinal===2?{...g,indices:[0]}:g);
  assert.match(grpPartBlocks(records,overlap).reason,/overlap|names/);
});

test("reference appearance selects S0/S4 from Folder data and resolves exact GRP membership", () => {
  const {blocks}=grpPartBlocks(syntheticRecords(),syntheticGroups());
  const ref=referenceAppearanceVisibility({partsSets:syntheticSets(),blocks});
  assert.equal(ref.ok,true);
  assert.equal(ref.chosen.id,0x95D294EE,"S0 chosen first in Folder order");
  assert.equal(ref.identicalCandidates,true,"S0 and S4 part lists are identical");
  assert.equal(ref.discriminator,null,"no discriminator between identical duplicates");
  assert.deepEqual([...ref.selectedList1].sort((a,b)=>a-b),[0,1,2,9,10,12,13],
    "selected parts include list-1 body, long braid, sleeve/lining, hilt and feet");
  assert.deepEqual([...ref.selectedList2].sort((a,b)=>a-b),[3],
    "body part includes its list-2 eye layer");
  assert.deepEqual([...ref.uncoveredList2Sources].sort((a,b)=>a-b),[5,7],
    "uncovered list-2 hair shell and cloth stay visible");
  assert.deepEqual([...ref.hiddenSources].sort((a,b)=>a-b),[4,6,8,11],
    "mask A, mask B, short braid and unsheathed blade excluded via GRP parts");
  assert.deepEqual([...ref.visibleSources].sort((a,b)=>a-b),[0,1,2,3,5,7,9,10,12,13,14,15],
    "eye layers, hair shell, cloth, sleeve lining and uncovered hands/collar preserved");
  assert.deepEqual([...ref.retainedUncoveredParts].sort((a,b)=>a-b),[PART_UNCOVERED].sort((a,b)=>a-b));
  assert.deepEqual([...ref.hiddenParts].sort((a,b)=>a-b),[PART_MASK_A,PART_MASK_B,PART_BRAID_SHORT,PART_BLADE_A].sort((a,b)=>a-b));
  const rows=meshGroupRows(syntheticGroups());
  const keys=referenceVisibleKeys(rows,ref.visibleSources);
  assert.ok(keys.size>=2);
  assert.match(referenceStateSummary(ref,ref.visibleSources,16),/INFERRED/);
  assert.match(referenceStateSummary(ref,ref.visibleSources,16),/Unknown/);
  assert.match(referenceStateSummary(ref,ref.visibleSources,16),/0x95d294ee/);
  assert.match(referenceStateSummary(ref,ref.visibleSources,16),/identical duplicate/);
  assert.match(referenceStateFallback("no Folder"),/Unknown/);
});

test("reference appearance reports the discriminator when candidate part lists differ", () => {
  const {blocks}=grpPartBlocks(syntheticRecords(),syntheticGroups());
  const sets=syntheticSets().map(set=>set.id===0x2AD84FF2?{...set,partHashes:[...set.partHashes,PART_UNCOVERED]}:set);
  const ref=referenceAppearanceVisibility({partsSets:sets,blocks});
  assert.equal(ref.ok,true);
  assert.equal(ref.identicalCandidates,false);
  assert.match(ref.discriminator,/0xc326d0fb/);
  assert.equal(ref.chosen.id,0x95D294EE);
});

test("reference appearance refuses a Folder with no reference-consistent PartsSet", () => {
  const {blocks}=grpPartBlocks(syntheticRecords(),syntheticGroups());
  const ref=referenceAppearanceVisibility({partsSets:[{id:1,partHashes:[PART_BLADE_A]}],blocks});
  assert.equal(ref.ok,false);
  assert.match(ref.reason,/No Folder PartsSet/);
});

test("reference state evidence labels never claim an authentic game default", () => {
  assert.equal(REFERENCE_APPEARANCE_LABEL,"Reference appearance (Inferred)");
  assert.equal(REFERENCE_STATE_EVIDENCE.referenceComposition,"Inferred");
  assert.equal(REFERENCE_STATE_EVIDENCE.gameDefaultSelection,"Unknown");
  assert.equal(REFERENCE_STATE_EVIDENCE.runtimeList2Treatment,"Unknown");
  assert.equal(REFERENCE_APPEARANCE_SPEC.maskParts.length,2);
  const hint=referenceStateHint();
  assert.match(hint,/INFERRED/);
  assert.match(hint,/Verified/);
  assert.match(hint,/Unknown/);
  assert.match(hint,/Not auto-applied/);
  assert.equal(/\bgame default\b(?! selection)/.test(hint),false);
});

test("resolveFolderPartsSets follows Model -> Folder -> PartsSet records", () => {
  const map=objects(
    entry(MODEL,MODEL_STATE_CHAIN.modelType,[
      [MODEL_STATE_CHAIN.modelG1M,[G1M]],
      [MODEL_STATE_CHAIN.modelPartsFolder,[0x77777777]],
      [MODEL_STATE_CHAIN.modelGrpTable,[GRP_ID]]
    ]),
    entry(0x77777777,MODEL_STATE_CHAIN.folderType,[[MODEL_STATE_CHAIN.folderPartsSets,[0x95D294EE,0x2AD84FF2,0xBFDE0AF6]]]),
    entry(0x95D294EE,MODEL_STATE_CHAIN.partsSetType,[[MODEL_STATE_CHAIN.partsSetArray,[PART_BODY,PART_HILT,PART_BODY]]]),
    entry(0x2AD84FF2,MODEL_STATE_CHAIN.partsSetType,[[MODEL_STATE_CHAIN.partsSetArray,[PART_BODY,PART_HILT]]]),
    entry(0xBFDE0AF6,MODEL_STATE_CHAIN.partsSetType,[[MODEL_STATE_CHAIN.partsSetArray,[]]])
  );
  const result=resolveFolderPartsSets(map,G1M);
  assert.equal(result.ok,true);
  assert.equal(result.folderId,0x77777777);
  assert.equal(result.grpFileId,GRP_ID);
  assert.deepEqual(result.partsSets.map(set=>set.id),[0x95D294EE,0x2AD84FF2,0xBFDE0AF6]);
  assert.deepEqual(result.partsSets[0].partHashes,[PART_BODY,PART_HILT],"part hashes deduplicated");
  assert.equal(resolveFolderPartsSets(map,0xDEADBEEF).ok,false);
  map.delete(0x77777777);
  assert.match(resolveFolderPartsSets(map,G1M).reason,/Folder record was not found/);
});

test("real corpus: Saber Folder S0/S4 are identical and reference visibility matches 13 references",
  {skip: !existsSync(process.env.EIGETSU_MODEL_STATE_CORPUS ?? "E:\\FateSR-Private-Extraction-f2daff3\\payloads") ? "extraction not present" : false,
   timeout: 600000}, () => {
    const CORPUS = process.env.EIGETSU_MODEL_STATE_CORPUS ?? "E:\\FateSR-Private-Extraction-f2daff3\\payloads";
    const all=walk(CORPUS),byId=new Map();
    for(const file of all){const m=/_([0-9a-f]{8})\.[a-z0-9]+$/i.exec(file);if(!m)continue;const id=parseInt(m[1],16);const list=byId.get(id)??[];list.push(file);byId.set(id,list);}
    const g1m=parseG1M(readFileSync((byId.get(0xB5ED3FEA)??[]).find(f=>f.toLowerCase().endsWith(".g1m"))));
    const grp=parseGRP(readFileSync((byId.get(0xBCDCD168)??[]).find(f=>f.toLowerCase().endsWith(".grp"))));
    const objectsByHash=new Map(),props=new Map([
      [MODEL_STATE_CHAIN.modelType,[MODEL_STATE_CHAIN.modelG1M,MODEL_STATE_CHAIN.modelPartsFolder,MODEL_STATE_CHAIN.modelGrpTable]],
      [MODEL_STATE_CHAIN.folderType,[MODEL_STATE_CHAIN.folderPartsSets]],
      [MODEL_STATE_CHAIN.partsSetType,[MODEL_STATE_CHAIN.partsSetArray]]
    ]);
    for(const file of all.filter(f=>f.toLowerCase().endsWith(".kidsobjdb"))){
      const bytes=readFileSync(file),db=parseKidsobjdb(bytes,{compact:true});
      for(let i=0;i<db.compact.count;i++){
        const rec=compactRecord(db.compact,i);if(rec.kind!=="IDOK")continue;
        const names=props.get(rec.typeInfo);if(!names)continue;
        const full=readKidsobjdbRecord(db.view,rec.offset,{decodeOnly:new Set(names),maxValuesPerProperty:64});
        const list=objectsByHash.get(rec.object)??[];
        list.push({object:rec.object,type:rec.typeInfo,props:new Map(full.properties.map(p=>[p.name,p.decoded??[]]))});
        objectsByHash.set(rec.object,list);
      }
    }
    const folderSets=resolveFolderPartsSets(objectsByHash,0xB5ED3FEA);
    assert.equal(folderSets.ok,true);
    assert.equal(folderSets.folderId,0x12539743);
    assert.equal(folderSets.partsSets.length,11);
    const s0=folderSets.partsSets.find(set=>set.id===0x95D294EE),s4=folderSets.partsSets.find(set=>set.id===0x2AD84FF2);
    assert.ok(s0&&s4);
    assert.deepEqual(s0.partHashes,s4.partHashes,"S0 and S4 part lists are identical (no discriminator)");
    assert.deepEqual(s0.partHashes,[0x3057221F,0xB586DFD8,0x87603344,0x47AB9E97,0x6B899DC5,0xF7CF53B8]);
    const blocks=grpPartBlocks(grp.records,g1m.meshGroups);
    assert.equal(blocks.ok,true,blocks.reason);
    assert.equal(blocks.list1Groups,57);
    assert.equal(blocks.list2Groups,7);
    assert.equal(blocks.totalSources,64);
    assert.deepEqual(blocks.blocks[0].list2Sources,[32,33],"body part carries list-2 eye layers");
    assert.deepEqual(blocks.blocks[4].list2Sources,[39],"0xB586DFD8 is a list-2-only part (q=1)");
    const ref=referenceAppearanceVisibility({partsSets:folderSets.partsSets,blocks:blocks.blocks});
    assert.equal(ref.ok,true);
    assert.equal(ref.chosen.id,0x95D294EE);
    assert.equal(ref.identicalCandidates,true);
    assert.deepEqual([...ref.hiddenSources].sort((a,b)=>a-b),[35,37,41,59,60,61],
      "excludes two fox masks, short braid and three unsheathed blades via exact GRP parts");
    assert.equal(ref.visibleSources.size,58);
    for(const eye of [5,6,7,8,9,10,32,33])assert.ok(ref.visibleSources.has(eye),"eye layer "+eye+" preserved");
    for(const hair of [36,38,39])assert.ok(ref.visibleSources.has(hair),"hair shell "+hair+" preserved (coincident shells not discarded)");
    for(const sleeve of [43,44,45,46,47])assert.ok(ref.visibleSources.has(sleeve),"sleeve/lining "+sleeve+" preserved");
    for(const cloth of [25,26,27,28,29,30,31,53,54,55,56,57,58])assert.ok(ref.visibleSources.has(cloth),"cloth "+cloth+" preserved");
    assert.ok(ref.visibleSources.has(42),"long braid 42 kept");
    assert.ok(ref.visibleSources.has(62),"hilt 62 kept");
    assert.ok(ref.visibleSources.has(23),"scabbard 23 kept");
    assert.deepEqual([...ref.uncoveredList2Sources].sort((a,b)=>a-b),[36,38,57,58]);
    const rows=meshGroupRows(g1m.meshGroups);
    const keys=referenceVisibleKeys(rows,ref.visibleSources);
    assert.ok(keys.size>0);
    const summary=referenceStateSummary(ref,ref.visibleSources,blocks.totalSources);
    assert.match(summary,/INFERRED/);
    assert.match(summary,/Unknown/);
    assert.match(summary,/58 of 64 submesh/);
  });

test("shared parts infer only a distinguishable base and reject missing evidence", async () => {
  const {sharedPartsVisibility,sharedPartsSummary}=await import("../src/model-state.js");
  const blocks=[{hash:1,sources:[0,1]},{hash:2,sources:[2]},{hash:3,sources:[3]},{hash:4,sources:[4]}];
  const sets=[{partHashes:[1,2,99]},{partHashes:[1,3]},{partHashes:[1,2]}];
  const result=sharedPartsVisibility(sets,blocks);
  assert.equal(result.ok,true);
  assert.deepEqual([...result.visibleSources],[0,1]);
  assert.deepEqual([...result.hiddenSources],[2,3,4]);
  assert.equal(result.variantCount,2);
  assert.match(sharedPartsSummary(result),/Inferred.*Unknown.*All/);
  assert.equal(sharedPartsVisibility([sets[0],sets[2]],blocks).ok,false);
  assert.equal(sharedPartsVisibility([{partHashes:[2]},{partHashes:[3]}],blocks).ok,false);
  assert.equal(sharedPartsVisibility(Array(129).fill(sets[0]),blocks).ok,false);
});

test("approved neutral profile requires the exact file and ordinary source identities", async () => {
  const {approvedNeutralVisibility,approvedNeutralSummary,SABER_NEUTRAL_PROFILE:p}=await import("../src/model-state.js");
  const ids=[...Array.from({length:25},(_,i)=>i),...Array.from({length:21},(_,i)=>i+32),59,60,61,62,63];
  assert.equal(ids.length,51);
  assert.equal(new Set(ids).size,51);
  assert.deepEqual([...p.visible,...p.hidden].sort((a,b)=>a-b),ids);
  assert.deepEqual([...p.hidden],[34,35,36,37,38,40,41,43,44,45,46,59,60,61]);
  for (const id of [11,22,23,39,50,51,52,62]) assert.ok(p.visible.includes(id));
  assert.ok(!p.visible.includes(34));
  assert.ok(p.hidden.includes(34));
  const item={sha256:p.sha256,data:{submeshes:ids.map(sourceIndex=>({sourceIndex}))}};
  const result=approvedNeutralVisibility(item);
  assert.equal(result.ok,true);
  assert.equal(result.visibleSources.size,37);
  assert.equal(result.hiddenSources.size,14);
  assert.match(approvedNeutralSummary(result),/MASTER-directed M4.*Inferred.*not the game default/);
  assert.equal(approvedNeutralVisibility({...item,sha256:"0".repeat(64)}),null);
  assert.equal(approvedNeutralVisibility({...item,demo:true}),null);
  assert.equal(approvedNeutralVisibility({...item,g1mxModelIndex:0}),null);
  assert.equal(approvedNeutralVisibility({...item,data:{submeshes:item.data.submeshes.slice(1)}}).ok,false);
  const duplicate=item.data.submeshes.slice();duplicate[0]=duplicate[1];
  assert.equal(approvedNeutralVisibility({...item,data:{submeshes:duplicate}}).ok,false);
});

test("Iori base, Iori DLC and Saber DLC use exact hash-bound inferred masks", async () => {
  const {approvedNeutralVisibility,approvedNeutralSummary,EIGETSU_NEUTRAL_PROFILES,SABER_NEUTRAL_PROFILE}=await import("../src/model-state.js");
  const cases=[
    {profile:EIGETSU_NEUTRAL_PROFILES[0],sources:[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,26,27,28,29,30,31,32,33,34,39,40,41,42,43,44,45,46,47,48],hidden:[32,33,39,40,41,47]},
    {profile:EIGETSU_NEUTRAL_PROFILES[1],sources:[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,20,21,22,23,24,26,28,29,30,31,32,33,34,35,36,37,38,39,40],hidden:[23,28,29,31,32,33,39]},
    {profile:EIGETSU_NEUTRAL_PROFILES[2],sources:[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,44,45,46,47,48,49,50,51,52,53,54,55,56,57,58,59,60,61,62,63],hidden:[46,48,49,50,52,53,58,59,60]}
  ];
  assert.deepEqual(cases.map(c=>c.profile.label),["Miyamoto Iori appearance (Inferred)","Miyamoto Iori DLC appearance (Inferred)","Saber DLC appearance (Inferred)"]);
  for(const {profile,sources,hidden} of cases){
    assert.deepEqual([...profile.hidden],hidden);
    const item={sha256:profile.sha256,data:{submeshes:sources.map(sourceIndex=>({sourceIndex})),clothSubmeshes:[{sourceIndex:999}]}};
    const result=approvedNeutralVisibility(item);
    assert.equal(result.ok,true,profile.label);
    assert.deepEqual([...result.hiddenSources].sort((a,b)=>a-b),hidden);
    assert.deepEqual([...result.visibleSources].sort((a,b)=>a-b),sources.filter(id=>!hidden.includes(id)));
    assert.match(approvedNeutralSummary(result),new RegExp(profile.label.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")));
    const swapped={...item,sha256:cases.find(c=>c.profile!==profile).profile.sha256};
    assert.equal(approvedNeutralVisibility(swapped).ok,false,"wrong profile hash is never borrowed");
    assert.equal(approvedNeutralVisibility({...item,data:{submeshes:sources.slice(1).map(sourceIndex=>({sourceIndex}))}}).ok,false,"missing source fails closed");
    const duplicate=sources.map(sourceIndex=>({sourceIndex}));duplicate[0]={sourceIndex:sources[1]};
    assert.equal(approvedNeutralVisibility({...item,data:{submeshes:duplicate}}).ok,false,"duplicate source fails closed");
    const split=sources.map(sourceIndex=>({sourceIndex}));split[0]={sourceIndex:999};
    assert.equal(approvedNeutralVisibility({...item,data:{submeshes:split}}).ok,false,"split or changed source fails closed");
  }
  assert.equal(SABER_NEUTRAL_PROFILE.sha256,"f559e778d4e032216fe63bba7a68568f1f1dc4204ebeccafd5dbb40eefe57818");
});
