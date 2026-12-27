// SPDX-License-Identifier: GPL-3.0-only
// Unit tests for the viewer-only mesh-group visibility logic. Synthetic
// group tables only; no game data is embedded.
import test from "node:test";
import assert from "node:assert/strict";
import {MAIN_GROUP_KIND,MESH_GROUP_SET_SCHEMA,groupIdentity,identityKey,meshGroupRows,rowIndicesForList,presetVisibleKeys,
  hasMainGroups,triState,visibleGroupIdentities,makeSavedSet,validateSavedSet,resolveSavedSet,
  geometryFingerprint,meshModelKey,triangleCount} from "../src/mesh-groups.js";

function group(name,list,ordinal,kind,indices){return {name,list,ordinal,kind,sentinel:0,indices};}
function model(overrides={}){
  return {
    submeshes:[
      {index:0,sourceIndex:0,material:4,positions:new Float32Array(12),indices:new Uint16Array(6)},
      {index:2,sourceIndex:0,material:4,positions:new Float32Array(12),indices:new Uint16Array(6)},
      {index:1,sourceIndex:1,material:5,positions:new Float32Array(12),indices:new Uint16Array(3)}
    ],
    meshGroups:[group("tagA",1,0,0x20000,[0]),group("tagB",1,1,0x10000,[1]),group("tagC",2,0,0x10001,[1])],
    ...overrides
  };
}

test("the main-group heuristic selects the documented kind",()=>{
  assert.equal(MAIN_GROUP_KIND,0x20000);
});

test("group identities keep list, ordinal and tag",()=>{
  assert.deepEqual(groupIdentity({name:"A",list:2,ordinal:3}),{list:2,ordinal:3,tag:"A"});
  assert.deepEqual(groupIdentity({name:"A"}),{list:1,ordinal:0,tag:"A"});
  assert.equal(identityKey({list:2,ordinal:3,tag:"A"}),"2:3:A");
});

test("rows merge records sharing a tag and keep every identity, list and kind",()=>{
  const rows=meshGroupRows([group("A",1,0,0x20000,[0,1]),group("B",1,1,0x10000,[1]),
    group("A",2,0,0x20001,[2])]);
  assert.equal(rows.length,2);
  const [a,b]=rows;
  assert.equal(a.key,"A");
  assert.deepEqual(a.members,[{list:1,ordinal:0,tag:"A"},{list:2,ordinal:0,tag:"A"}]);
  assert.deepEqual([...a.lists],[1,2]);
  assert.deepEqual([...a.kinds].sort(),[0x20000,0x20001]);
  assert.deepEqual([...a.indices],[0,1,2]);
  assert.deepEqual([...a.indicesByList.get(1)],[0,1],"the list-1 submeshes of a merged tag stay addressable");
  assert.deepEqual([...a.indicesByList.get(2)],[2],"and its list-2 submeshes separately");
  assert.deepEqual([...rowIndicesForList(a,1)],[0,1]);
  assert.deepEqual([...rowIndicesForList(a,2)],[2]);
  assert.deepEqual([...b.indices],[1]);
  assert.deepEqual([...rowIndicesForList(b,1)],[1]);
  assert.deepEqual(meshGroupRows(null),[]);
});

test("the all preset keeps every row and the main preset only 0x20000 rows",()=>{
  const rows=meshGroupRows([group("A",1,0,0x20000,[0]),group("B",1,1,0x10000,[1]),group("C",2,0,0x20002,[2])]);
  assert.deepEqual([...presetVisibleKeys(rows,"all")],["A","B","C"]);
  assert.deepEqual([...presetVisibleKeys(rows,"main")],["A"]);
  assert.equal(hasMainGroups(rows),true);
});

test("the main preset falls back to every row when no 0x20000 record exists",()=>{
  const rows=meshGroupRows([group("A",1,0,0x10000,[0]),group("B",2,0,0x00000,[1])]);
  assert.equal(hasMainGroups(rows),false);
  assert.deepEqual([...presetVisibleKeys(rows,"main")],["A","B"]);
  assert.deepEqual([...presetVisibleKeys([],"main")],[]);
});

test("tri-state parents report on, off and mixed",()=>{
  const rows=[{on:true},{on:true}];
  assert.equal(triState(rows,row=>row.on),"on");
  assert.equal(triState(rows,()=>false),"off");
  rows[0].on=false;
  assert.equal(triState(rows,row=>row.on),"mixed");
});

test("visible identities skip synthetic rows and follow the checked mask",()=>{
  const rows=[{key:"A",members:[{list:1,ordinal:0,tag:"A"},{list:2,ordinal:0,tag:"A"}]},
    {key:"B",members:[{list:1,ordinal:1,tag:"B"}]},
    {key:"U",synthetic:true,members:[]}];
  assert.deepEqual(visibleGroupIdentities(rows,row=>row.key!=="B"),
    [{list:1,ordinal:0,tag:"A"},{list:2,ordinal:0,tag:"A"}]);
});

test("saved-set records are bounded and validated before use",()=>{
  const record=makeSavedSet({modelKey:"sha256:aa",geometryFingerprint:"fnv1a128:bb",name:"Base",
    visibleGroups:[{list:2,ordinal:1,tag:"tag",extra:"dropped"}]});
  assert.deepEqual(record,{schemaVersion:1,modelKey:"sha256:aa",geometryFingerprint:"fnv1a128:bb",name:"Base",
    source:"user",visibleGroups:[{list:2,ordinal:1,tag:"tag"}]});
  assert.deepEqual(validateSavedSet(record),record);
  assert.equal("extra" in validateSavedSet({...record,extra:true}),false,"unknown fields are dropped");
  assert.equal(validateSavedSet({...record,schemaVersion:2}),null);
  assert.equal(validateSavedSet({...record,source:"engine"}),null);
  assert.equal(validateSavedSet({...record,name:""}),null);
  assert.equal(validateSavedSet({...record,name:"x".repeat(65)}),null);
  assert.equal(validateSavedSet({...record,visibleGroups:[{list:3,ordinal:0,tag:"A"}]}),null);
  assert.equal(validateSavedSet({...record,visibleGroups:[{list:1,ordinal:-1,tag:"A"}]}),null);
  assert.equal(validateSavedSet({...record,visibleGroups:[{list:1,ordinal:0,tag:"A"},{list:1,ordinal:0,tag:"A"}]}),null);
  assert.equal(validateSavedSet(null),null);
  assert.equal(MESH_GROUP_SET_SCHEMA,1);
});

test("saved sets restore by composite identity, never by tag alone",()=>{
  const rows=meshGroupRows([group("A",1,0,0x20000,[0]),group("A",2,0,0x10000,[1]),group("B",2,1,0x10000,[2])]);
  const fingerprint=geometryFingerprint(model());
  const record=makeSavedSet({modelKey:"m",geometryFingerprint:fingerprint,name:"set",
    visibleGroups:[{list:2,ordinal:0,tag:"A"},{list:2,ordinal:1,tag:"B"}]});
  const result=resolveSavedSet(record,rows,fingerprint);
  assert.equal(result.ok,true);
  assert.deepEqual([...result.visible],["A","B"]);
  // The same tag in another list cannot satisfy a saved identity.
  const wrong=makeSavedSet({modelKey:"m",geometryFingerprint:fingerprint,name:"set",
    visibleGroups:[{list:1,ordinal:5,tag:"A"}]});
  assert.deepEqual(resolveSavedSet(wrong,rows,fingerprint),{ok:false,reason:"identity"});
});

test("a fingerprint mismatch is refused before any identity is resolved",()=>{
  const rows=meshGroupRows([group("A",1,0,0x20000,[0])]);
  const record=makeSavedSet({modelKey:"m",geometryFingerprint:"fnv1a128:other",name:"set",
    visibleGroups:[{list:1,ordinal:0,tag:"A"}]});
  assert.deepEqual(resolveSavedSet(record,rows,geometryFingerprint(model())),{ok:false,reason:"fingerprint"});
});

test("geometry fingerprints are stable and change with the group table or geometry",()=>{
  const base=geometryFingerprint(model());
  assert.match(base,/^fnv1a128:[0-9a-f]{32}$/);
  assert.equal(geometryFingerprint(model()),base);
  const changedIndices=model({meshGroups:[group("tagA",1,0,0x20000,[0,1]),group("tagB",1,1,0x10000,[1]),group("tagC",2,0,0x10001,[1])]});
  assert.notEqual(geometryFingerprint(changedIndices),base);
  const changedKind=model({meshGroups:[group("tagA",1,0,0x20001,[0]),group("tagB",1,1,0x10000,[1]),group("tagC",2,0,0x10001,[1])]});
  assert.notEqual(geometryFingerprint(changedKind),base);
  const changedOrder=model({meshGroups:[group("tagB",1,0,0x10000,[1]),group("tagA",1,1,0x20000,[0]),group("tagC",2,0,0x10001,[1])]});
  assert.notEqual(geometryFingerprint(changedOrder),base);
  const changedMesh=model({submeshes:[{index:0,sourceIndex:0,material:4,positions:new Float32Array(15),indices:new Uint16Array(6)}]});
  assert.notEqual(geometryFingerprint(changedMesh),base);
  assert.equal(geometryFingerprint(null),geometryFingerprint({}));
});

test("model keys use content identity and disambiguate G1MX entries",()=>{
  assert.equal(meshModelKey({sha256:"ab",name:"a.g1m"}),"sha256:ab");
  assert.equal(meshModelKey({name:"demo",size:12}),"name:demo|size:12");
  assert.equal(meshModelKey({sha256:"ab",g1mxModelIndex:3}),"sha256:ab#model=3");
});

test("the triangle counter follows the hidden renderer set",()=>{
  const meshes=[{index:0,indices:new Uint16Array(6)},{index:1,indices:new Uint16Array(3)}];
  assert.deepEqual(triangleCount(meshes),{shown:3,total:3});
  assert.deepEqual(triangleCount(meshes,new Set([0])),{shown:1,total:3});
  assert.deepEqual(triangleCount(null,new Set([0])),{shown:0,total:0});
});

test("individual visibility and saved masks preserve hidden siblings",async()=>{
  const {sourceIsVisible,setSourceVisible,visibleGroupSources}=await import("../src/mesh-groups.js");
  const rows=[{key:"A",checked:false,indices:new Set([0,1])},
    {key:"B",checked:true,indices:new Set([1,2])}];
  const hidden=new Set([2]);
  setSourceVisible(rows[0],0,true,rows,hidden);
  assert.equal(rows[0].checked,true);
  assert.equal(sourceIsVisible(0,rows,hidden,visibleGroupSources(rows)),true);
  assert.equal(sourceIsVisible(2,rows,hidden,visibleGroupSources(rows)),false);
  const record=makeSavedSet({modelKey:"model",geometryFingerprint:"fp",name:"Last",
    visibleGroups:[{list:1,ordinal:0,tag:"A"}],hiddenSources:hidden});
  const groupRows=[{key:"A",members:[{list:1,ordinal:0,tag:"A"}],indices:new Set([0,1,2])}];
  assert.deepEqual([...resolveSavedSet(record,groupRows,"fp").hiddenSources],[2]);
  assert.equal(resolveSavedSet({...record,hiddenSources:[99]},groupRows,"fp").ok,false);
  assert.equal(validateSavedSet({...record,hiddenSources:[-1]}),null);
});
