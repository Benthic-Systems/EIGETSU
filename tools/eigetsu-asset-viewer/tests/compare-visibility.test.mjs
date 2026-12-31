// SPDX-License-Identifier: GPL-3.0-only
// Synthetic comparison models only. No game archives or renderer are loaded.
import test from "node:test";
import assert from "node:assert/strict";
import {createSlotVisibility, replaceSlotVisibility, UNGROUPED_ROW_KEY} from "../src/compare-visibility.js";

const meshes = [
  {index:0, sourceIndex:10, indices:[0,1,2]},
  {index:3, sourceIndex:20, indices:[0,1,2,3,4,5]},
  {index:7, sourceIndex:30, indices:[0,1,2]}
];
const groups = [
  {key:"main", kinds:[0x20000], indices:[10,20]},
  {key:"detail", kinds:[0x10000], indices:[20]},
  {key:"free", kinds:[], indices:[30]}
];
const make = (slot="A", key="m1", fp="g1", mask=null) =>
  createSlotVisibility({slot, modelKey:key, geometryFingerprint:fp, meshes, groups, mask});

test("each compare slot owns independent defaults and masks", () => {
  const a=make("A"), b=make("B");
  a.setGroupVisible("main", false);
  assert.deepEqual(a.rendererHiddenIndices(), [0]);
  assert.deepEqual(b.rendererHiddenIndices(), []);
  assert.equal(a.snapshot().kind, "custom");
  assert.equal(b.snapshot().kind, "default");
});

test("fresh default shows all; main preset follows the existing heuristic and fallback", () => {
  const state=make();
  assert.deepEqual(state.rendererHiddenIndices(), []);
  state.applyPreset("main");
  assert.deepEqual(state.rendererHiddenIndices(), [7]);
  const noMain= createSlotVisibility({slot:"A",modelKey:"x",geometryFingerprint:"y",meshes,
    groups:groups.map(g=>({...g,kinds:[]}))});
  noMain.applyPreset("main");
  assert.deepEqual(noMain.rendererHiddenIndices(), [], "no main-kind rows falls back to all");
});

test("source mask composes with group visibility and uses renderer IDs for hidden output", () => {
  const state=make();
  state.setSourceVisible("detail",20,false);
  assert.deepEqual(state.rendererHiddenIndices(), [3]);
  state.setGroupVisible("main",false);
  assert.deepEqual(state.rendererHiddenIndices(), [0,3]);
  state.setSourceVisible("main",10,false);
  assert.deepEqual(state.rendererHiddenIndices(), [0,3]);
});

test("reenabling a hidden parent source opens its group while keeping hidden siblings hidden", () => {
  const state=createSlotVisibility({slot:"A",modelKey:"m",geometryFingerprint:"g",meshes,
    groups:[{key:"parent",indices:[10,20]},{key:"other",indices:[30]}]});
  state.setGroupVisible("parent",false);
  state.setSourceVisible("parent",10,true);
  assert.deepEqual(state.rendererHiddenIndices(), [3]);
  assert.deepEqual([...state.snapshot().visibleGroupKeys].sort(), ["other","parent"]);
  assert.deepEqual(state.snapshot().hiddenSources, [20]);
});

test("turning a group back on clears its manual source hides like the main viewer", () => {
  const state=make();
  state.setSourceVisible("main",10,false);
  assert.deepEqual(state.rendererHiddenIndices(), [0]);
  state.setGroupVisible("main",false);
  state.setGroupVisible("main",true);
  assert.deepEqual(state.rendererHiddenIndices(), []);
  assert.equal(state.snapshot().kind,"custom");
});

test("one hidden source hides every renderer mesh mapped to that source", () => {
  const state=createSlotVisibility({slot:"A",modelKey:"m",geometryFingerprint:"g",
    meshes:[...meshes,{index:9,sourceIndex:20}],groups});
  state.setSourceVisible("detail",20,false);
  assert.deepEqual(state.rendererHiddenIndices(), [3,9]);
});

test("sources without group rows get a synthetic ungrouped row", () => {
  const state=createSlotVisibility({slot:"A",modelKey:"m",geometryFingerprint:"g",meshes,
    groups:groups.filter(group=>group.key!=="free")});
  assert.ok(state.snapshot().visibleGroupKeys.includes(UNGROUPED_ROW_KEY));
  state.setGroupVisible(UNGROUPED_ROW_KEY,false);
  assert.deepEqual(state.rendererHiddenIndices(), [7]);
});

test("main preset hides the synthetic ungrouped row when main-kind rows exist", () => {
  const withUngrouped={slot:"A",modelKey:"m1",geometryFingerprint:"g1",meshes,
    groups:groups.filter(group=>group.key!=="free")};
  const state=createSlotVisibility(withUngrouped);
  assert.ok(state.snapshot().visibleGroupKeys.includes(UNGROUPED_ROW_KEY));
  state.applyPreset("main");
  assert.deepEqual([...state.snapshot().visibleGroupKeys].sort(),["main"],"ungrouped is hidden by the main heuristic");
  assert.deepEqual(state.rendererHiddenIndices(),[7]);
  const noMain=createSlotVisibility({slot:"A",modelKey:"m",geometryFingerprint:"g",meshes,
    groups:withUngrouped.groups.map(group=>({...group,kinds:[]}))});
  noMain.applyPreset("main");
  assert.ok(noMain.snapshot().visibleGroupKeys.includes(UNGROUPED_ROW_KEY),"fallback shows every row including ungrouped");
});

test("explicit single-mesh isolation overrides drawing without changing the mask", () => {
  const state=make();
  state.setGroupVisible("main",false);
  const before=state.snapshot();
  assert.deepEqual(state.rendererHiddenIndices(3), [0,7]);
  assert.deepEqual(state.snapshot(),before,"the renderer filter is a temporary visual override");
  assert.deepEqual(state.rendererHiddenIndices(), [0]);
  assert.throws(() => state.rendererHiddenIndices(20), /renderer submesh index/,
    "source IDs cannot be mistaken for renderer IDs");
});

test("a rejected mask leaves the current mask unchanged", () => {
  const state=make();
  state.setGroupVisible("main",false);
  const before=state.snapshot();
  assert.throws(()=>state.applyMask({...before,visibleGroupKeys:["missing"]}),/unknown group/);
  assert.deepEqual(state.snapshot(),before);
});

test("reset restores the valid all-groups mask and clears manual hides", () => {
  const state=make();
  state.setGroupVisible("main",false);
  state.setSourceVisible("detail",20,false);
  assert.deepEqual(state.resetToDefault().visibleGroupKeys,["main","detail","free"]);
  assert.deepEqual(state.snapshot().hiddenSources,[]);
  assert.deepEqual(state.rendererHiddenIndices(),[]);
});

test("verified masks require exact model and geometry identity and known addresses", () => {
  const mask={modelKey:"m1",geometryFingerprint:"g1",kind:"verified",
    visibleGroupKeys:["main"],hiddenSources:[30]};
  const state=make("A","m1","g1",mask);
  assert.equal(state.snapshot().kind,"verified");
  assert.deepEqual(state.rendererHiddenIndices(),[7]);
  assert.throws(()=>make("A","m2","g1",mask),/model key mismatch/);
  assert.throws(()=>make("A","m1","g2",mask),/geometry fingerprint mismatch/);
  assert.throws(()=>make("A","m1","g1",{...mask,hiddenSources:[99]}),/unknown source index/);
});

test("model replacement drops old selection by creating a fresh slot state", () => {
  const before=make("B");
  before.setGroupVisible("main",false);
  const after=replaceSlotVisibility(before,{slot:"B",modelKey:"m2",geometryFingerprint:"g2",meshes,groups});
  assert.equal(after.snapshot().kind,"default");
  assert.equal(after.snapshot().modelKey,"m2");
  assert.deepEqual(after.rendererHiddenIndices(),[]);
  assert.throws(()=>replaceSlotVisibility(before,{slot:"A",modelKey:"m2",geometryFingerprint:"g2",meshes,groups}),/slot ownership/);
});

test("renderer submesh IDs are validated, and group/source mismatches are rejected", () => {
  assert.throws(()=>createSlotVisibility({slot:"A",modelKey:"m",geometryFingerprint:"g",meshes:[...meshes,{index:3,sourceIndex:40}],groups}),/must be unique/);
  assert.throws(()=>createSlotVisibility({slot:"A",modelKey:"m",geometryFingerprint:"g",meshes,groups:[{key:"bad",indices:[999]}]}),/unknown source index/);
});
