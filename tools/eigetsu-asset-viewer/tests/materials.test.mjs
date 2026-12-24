// SPDX-License-Identifier: GPL-3.0-only
// Synthetic material-stage tests. No game data is involved.
import test from "node:test";
import assert from "node:assert/strict";
import {stageTypeInfo, textureEntries, resolveStage, stageAssignments, assignableTargets, stageAssignmentIndex, materialStageMap, materialGroupMap, groupMaterialMap} from "../src/materials.js";

const texture = (supported = true) => ({supported, width: 4, height: 4, formatName: "BC1"});
const g1t = (id, textures) => ({id, name: id + ".g1t", data: {textures}});
const stage = (index, type = 3) => ({index, layer: 0, type, other: 0, tileX: 0, tileY: 0});

test("stage types map to labels with their evidence level", () => {
  assert.deepEqual(stageTypeInfo(3), {label: "Normal map", confidence: "verified"});
  for (const type of [8, 12]) assert.deepEqual(stageTypeInfo(type), {label: "Normal map", confidence: "unverified"});
  assert.deepEqual(stageTypeInfo(1), {label: "Diffuse", confidence: "unverified"});
  for (const type of [13, 14, 15, 19]) assert.deepEqual(stageTypeInfo(type), {label: "Specular or mask", confidence: "unverified"});
  for (const type of [0, 2, 7, 99]) assert.deepEqual(stageTypeInfo(type), {label: "Unknown", confidence: "unknown"});
});

test("stage indices resolve across two G1T files in load order", () => {
  const entries = textureEntries([g1t("a", [texture(), texture()]), g1t("b", [texture(), texture(), texture()])]);
  assert.deepEqual(entries.map(e => e.itemId + ":" + e.index), ["a:0", "a:1", "b:0", "b:1", "b:2"]);
  assert.equal(resolveStage(stage(0), entries).entry.itemId, "a");
  assert.equal(resolveStage(stage(2), entries).entry.itemId, "b");
  assert.equal(resolveStage(stage(2), entries).entry.index, 0);
  assert.equal(resolveStage(stage(4), entries).entry.itemId, "b");
  assert.equal(resolveStage(stage(4), entries).entry.index, 2);
});

test("out-of-range, negative and unsupported stages stay unresolved", () => {
  const entries = textureEntries([g1t("a", [texture(), texture(false)])]);
  const past = resolveStage(stage(2), entries);
  assert.equal(past.status, "unresolved");
  assert.match(past.reason, /outside 2 loaded texture entries/);
  assert.equal(resolveStage(stage(-1), entries).status, "unresolved");
  const unsupported = resolveStage(stage(1), entries);
  assert.equal(unsupported.status, "unresolved");
  assert.match(unsupported.reason, /unsupported/);
  assert.equal(resolveStage(stage(0), []).status, "unresolved");
});

test("unsupported entries still occupy their slot in the concatenation", () => {
  const entries = textureEntries([g1t("a", [texture(), texture(false), texture()])]);
  assert.equal(entries.length, 3);
  assert.equal(resolveStage(stage(2), entries).entry.index, 2);
});

test("stages retain their material and only diffuse stages auto-assign", () => {
  const textureItems = [g1t("a", [texture(), texture()]), g1t("b", [texture(), texture(), texture()])];
  const stages = [
    {...stage(0, 3), material: 0}, {...stage(2, 8), material: 0},
    {...stage(4, 1), material: 2}, {...stage(1, 1), material: 2},
    {...stage(5, 13), material: 3}
  ];
  const rows = stageAssignments({textureStages: stages, materialCount: 4, textureItems});
  assert.deepEqual(rows.map(r => r.material), [0, 0, 2, 2, 3]);
  assert.deepEqual(rows.map(r => r.label), ["Normal map", "Normal map", "Diffuse", "Diffuse", "Specular or mask"]);
  assert.deepEqual(rows.map(r => r.status), ["assigned", "assigned", "assigned", "assigned", "unresolved"]);
  assert.deepEqual(assignableTargets(rows), [{material: 2, itemId: "b", index: 2}]);
  assert.equal(materialStageMap(stages).get(0).type, 3);
  assert.equal(materialStageMap(stages).get(2).index, 4);
});

test("invalid material indices stay unresolved", () => {
  const rows = stageAssignments({textureStages: [{...stage(0), material: -1}, null],
    materialCount: 1, textureItems: [g1t("a", [texture()])]});
  assert.deepEqual(rows.map(row => row.status), ["unresolved", "unresolved"]);
  assert.equal(materialStageMap([{...stage(0), material: -1}]).size, 0);
});

test("a stage beyond the material count is unresolved", () => {
  const rows = stageAssignments({textureStages: [stage(0)], materialCount: 0, textureItems: [g1t("a", [texture()])]});
  assert.equal(rows[0].status, "unresolved");
  assert.match(rows[0].reason, /No material/);
  assert.deepEqual(assignableTargets(rows), []);
});

test("verified bindings resolve each material's parameter group", () => {
  const map = materialGroupMap([{material: 2, group: 0}], {materialCount: 3, groupCount: 1});
  assert.deepEqual(map.get(2), [0]);
  assert.equal(map.has(0), false);
  assert.deepEqual(groupMaterialMap(map).get(0), [2]);
  assert.deepEqual([...materialGroupMap([{material: 99, group: 7}])], [[99, [7]]]);
});

test("a material bound to several groups keeps all of them", () => {
  const map = materialGroupMap([
    {material: 0, group: 4}, {material: 0, group: 5}, {material: 0, group: 5}, {material: 1, group: 5}
  ], {materialCount: 2, groupCount: 6});
  assert.deepEqual(map.get(0), [4, 5]);
  assert.deepEqual(map.get(1), [5]);
  assert.deepEqual(groupMaterialMap(map).get(5), [0, 1]);
});

test("missing binding data falls back to positional groups", () => {
  assert.equal(materialGroupMap(null), null);
  assert.equal(materialGroupMap(undefined), null);
  assert.equal(materialGroupMap("0x10008"), null);
  assert.equal(materialGroupMap([]).size, 0);
  assert.equal(groupMaterialMap(null).size, 0);
});

test("malformed binding records are rejected", () => {
  const map = materialGroupMap([
    {material: 3, group: 0}, {material: 0, group: 9}, {material: -1, group: 0},
    {material: 0, group: -2}, {material: 1.5, group: 0}, {material: "1", group: 0},
    {material: 0}, null, {material: 0, group: 1}
  ], {materialCount: 3, groupCount: 2});
  assert.deepEqual([...map], [[0, [1]]]);
});

test("the assignment index skips unresolved rows before a valid stage", () => {
  const textureItems = [g1t("a", [texture(false), texture()])];
  const rows = stageAssignments({textureStages: [{...stage(0, 1), material: 0}, {...stage(1, 1), material: 0}],
    materialCount: 1, textureItems});
  assert.equal(rows[0].status, "unresolved");
  assert.equal(rows[0].entry, undefined);
  const index = stageAssignmentIndex(rows);
  assert.equal(index.size, 1);
  assert.equal(index.get("0:a:1").entry.index, 1);
  assert.equal(stageAssignmentIndex(null).size, 0);
  assert.equal(stageAssignmentIndex([{material: 0, status: "unresolved"}]).size, 0);
});

test("the assignment index prefers the diffuse row when stages share a texture", () => {
  const shared = type => ({status: "assigned", material: 0, stage: {type}, entry: {itemId: "a", index: 0}});
  assert.equal(stageAssignmentIndex([shared(16), shared(1)]).get("0:a:0").stage.type, 1,
    "a later diffuse stage wins over the ramp stage that shares the texture");
  assert.equal(stageAssignmentIndex([shared(1), shared(16)]).get("0:a:0").stage.type, 1,
    "an earlier diffuse stage is not overwritten");
  assert.equal(stageAssignmentIndex([shared(16), shared(21)]).get("0:a:0").stage.type, 16,
    "without a diffuse stage the first resolved row is kept");
});

test("no stages or no textures yields an empty assignment list", () => {
  assert.deepEqual(stageAssignments({textureStages: null, textureItems: [g1t("a", [texture()])]}), []);
  assert.deepEqual(assignableTargets(stageAssignments({textureStages: [stage(0)], textureItems: []})), []);
});

test("one G1T shared across materials and repeated chain slots resolves every target",()=>{
  // The same G1T id occupies chain slots 0..1 and slot 3 without dedupe.
  const textureItems=[g1t("shared",[texture(),texture()]),g1t("other",[texture()]),g1t("shared",[texture()])];
  const entries=textureEntries(textureItems);
  assert.deepEqual(entries.map(e=>e.itemId+":"+e.index),["shared:0","shared:1","other:0","shared:0"]);
  const stages=[
    {...stage(0,1),material:0},{...stage(0,1),material:1},
    {...stage(3,1),material:2},{...stage(1,1),material:3}
  ];
  const rows=stageAssignments({textureStages:stages,materialCount:4,textureItems});
  assert.deepEqual(rows.map(r=>r.status),["assigned","assigned","assigned","assigned"]);
  assert.deepEqual(assignableTargets(rows),[
    {material:0,itemId:"shared",index:0},{material:1,itemId:"shared",index:0},
    {material:2,itemId:"shared",index:0},{material:3,itemId:"shared",index:1}
  ]);
  const index=stageAssignmentIndex(rows);
  assert.equal(index.get("0:shared:0").material,0);
  assert.equal(index.get("2:shared:0").material,2);
  assert.equal(index.get("3:shared:1").material,3);
});
