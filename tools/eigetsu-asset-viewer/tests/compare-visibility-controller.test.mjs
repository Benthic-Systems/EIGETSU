// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {ComparisonController} from "../src/compare.js";
import {parseG1M} from "../src/formats.js";
import {g1m} from "./fixtures.mjs";
import {UNGROUPED_ROW_KEY, UNNAMED_GROUP_KEY_PREFIX, internalGroupKey} from "../src/compare-visibility.js";

const makeModel=(id,source=10)=>({
  id,name:id,kind:"model",
  data:{submeshes:[
    {index:0,sourceIndex:source,label:"Renderer 0",positions:new Float32Array([0,0,0]),indices:new Uint16Array([0])},
    {index:3,sourceIndex:source+10,label:"Renderer 3",positions:new Float32Array([1,0,0]),indices:new Uint16Array([0])}
  ],meshGroups:[{name:"Body",kind:0x20000,indices:[source,source+10]}]}
});

function harness(models){
  const viewports=[];
  const controller=new ComparisonController({
    createViewport:()=>{
      const vp={hidden:[],resetCount:0,disposed:false,wire:false,yaw:.1,pitch:.2,distance:4,pan:[0,0,0],
        fitDistance:()=>4,setModel(){},setHidden(indices){this.hidden=[...indices]},request(){},reset(){this.resetCount++},dispose(){this.disposed=true}};
      viewports.push(vp);return vp;
    },
    getModel:id=>models.get(String(id))??null,
    listModels:()=>[...models.values()].map(({id,name})=>({id,name})),
    applyAppearance:()=>{},yieldTurn:async()=>{}
  });
  return {controller,viewports};
}

test("controller keeps independent panes, group masks, mesh override, replacement reset, and camera",async()=>{
  const first=makeModel("one"),second=makeModel("two",50),models=new Map([["one",first],["two",second]]);
  const {controller,viewports}=harness(models);
  await controller.open({A:"one",B:"two",auto:false});
  const resetCounts=viewports.map(vp=>vp.resetCount);
  const a=controller.slots.A,b=controller.slots.B;
  assert.deepEqual(a.viewport.hidden,[]);assert.deepEqual(b.viewport.hidden,[]);
  controller.setGroupVisibility("A","Body",false);
  assert.deepEqual(a.viewport.hidden,[0,3]);assert.deepEqual(b.viewport.hidden,[]);
  const saved=a.visibility.snapshot();
  controller.setMeshVisibility("A","3");
  assert.deepEqual(a.viewport.hidden,[0]);
  assert.deepEqual(a.visibility.snapshot(),saved,"single renderer mesh filter leaves the pane mask unchanged");
  controller.setMeshVisibility("A","");
  assert.deepEqual(a.viewport.hidden,[0,3],"clearing mesh filter restores the group mask");
  controller.applyVisibilityPreset("A","default");
  assert.deepEqual(a.viewport.hidden,[]);assert.deepEqual(b.viewport.hidden,[]);
  assert.deepEqual(viewports.map(vp=>vp.resetCount),resetCounts,"visibility changes do not reframe either pane");
  controller.setGroupVisibility("B","Body",false);
  assert.deepEqual(b.viewport.hidden,[0,3]);assert.deepEqual(a.viewport.hidden,[]);
  await controller.select("A","two");
  assert.equal(a.visibility.snapshot().modelKey,controller.slots.A.visibility.snapshot().modelKey);
  assert.equal(a.visibility.snapshot().kind,"default");
  assert.deepEqual(a.viewport.hidden,[]);
  controller.close();
});

test("controller drops group rows with no drawable source instead of throwing",async()=>{
  const model=makeModel("one");model.data.meshGroups=[{name:"bad",kind:0x20000,indices:[999]}];
  const {controller}=harness(new Map([["one",model]]));
  await controller.open({A:"one",B:"",auto:false});
  assert.equal(controller.slots.A.status,"ready");
  assert.deepEqual(controller.slots.A.groups,
    [{key:UNGROUPED_ROW_KEY,label:"Ungrouped",count:2,kinds:[]}],"only the synthetic ungrouped row remains");
  assert.deepEqual(controller.slots.A.viewport.hidden,[]);
  controller.close();
});

test("replacement clears renderer IDs and applies a fresh default mask without touching the other pane",async()=>{
  const first=makeModel("one"),second=makeModel("two",50),third=makeModel("three",70);
  const models=new Map([["one",first],["two",second],["three",third]]);
  const {controller,viewports}=harness(models);
  await controller.open({A:"one",B:"two",auto:false});
  const a=controller.slots.A,b=controller.slots.B;
  controller.setGroupVisibility("A","Body",false);
  controller.setGroupVisibility("B","Body",false);
  const resetsBefore=viewports.map(vp=>vp.resetCount);
  assert.deepEqual(a.viewport.hidden,[0,3]);assert.deepEqual(b.viewport.hidden,[0,3]);
  await controller.select("A","three");
  assert.equal(a.status,"ready");assert.equal(a.visibility.snapshot().kind,"default");
  assert.deepEqual(a.viewport.hidden,[]);
  assert.deepEqual(b.viewport.hidden,[0,3],"the other pane keeps its independent mask");
  assert.deepEqual(viewports.map(vp=>vp.resetCount),resetsBefore,"replacement does not add a camera reset");
  controller.close();
});

test("failed replacement clears old hidden IDs and leaves the other pane intact",async()=>{
  const first=makeModel("one"),second=makeModel("two",50),bad={id:"bad",name:"bad",data:{submeshes:[],meshGroups:[]}};
  const {controller}=harness(new Map([["one",first],["two",second],["bad",bad]]));
  await controller.open({A:"one",B:"two",auto:false});
  controller.setGroupVisibility("A","Body",false);
  controller.setGroupVisibility("B","Body",false);
  await controller.select("A","bad");
  assert.equal(controller.slots.A.status,"error");assert.deepEqual(controller.slots.A.viewport.hidden,[]);
  assert.deepEqual(controller.slots.B.viewport.hidden,[0,3]);
  controller.close();
});

test("cancelled replacement cannot apply stale visibility to a later selection",async()=>{
  const first=makeModel("one"),second=makeModel("two",50),third=makeModel("three",70);
  const models=new Map([["one",first],["two",second],["three",third]]);
  let release;let block=false;
  const {controller}=harness(models);
  controller.yieldTurn=()=>block?new Promise(resolve=>{release=resolve;}):Promise.resolve();
  await controller.open({A:"one",B:"two",auto:false});
  controller.setGroupVisibility("A","Body",false);
  block=true;
  const cancelled=controller.select("A","three");
  await Promise.resolve();
  block=false;
  const latest=controller.select("A","two");
  release();
  assert.equal(await cancelled,false);assert.equal(await latest,true);
  assert.deepEqual(controller.slots.A.viewport.hidden,[]);
  controller.close();
});

// Synthetic G1M covering ordinary, kind-1 cloth, skipped, empty, unnamed and
// literal "@ungrouped" group records in one parse. No game files are used.
function mixedFixture(){
  const quad={materialIndex:0,primitives:[{primitive:3,vertexStart:0,vertexCount:4,indexStart:0,indexCount:3}]};
  return Buffer.from(g1m({
    indices:[0,1,2],positions:[[0,0,0],[1,0,0],[1,1,0],[0,1,0]],materials:[[0]],
    submeshes:[
      quad, // source 0: ordinary main group
      {materialIndex:0,primitives:[{primitive:0,vertexStart:0,vertexCount:4,indexStart:0,indexCount:3}]}, // source 1: skipped
      quad, // source 2: kind-1 cloth
      quad, // source 3: unnamed group
      quad, // source 4: no group -> synthetic ungrouped
      quad  // source 5: literal "@ungrouped" tag
    ],
    meshGroups:[
      {name:"Body",kind:0x20000,indices:[0]},
      {name:"Empty",kind:0,indices:[1]},
      {name:"Cloth",kind:1,indices:[2]},
      {name:"",kind:0x20000,indices:[3]},
      {name:"@ungrouped",kind:0,indices:[5]}
    ]
  }));
}

test("parseG1M separates ordinary, skipped and kind-1 cloth sources while keeping group records",()=>{
  const data=parseG1M(mixedFixture());
  assert.deepEqual(data.submeshes.map(mesh=>mesh.sourceIndex),[0,3,4,5],"skipped and cloth sources are not drawable");
  assert.deepEqual(data.clothSubmeshes.map(mesh=>mesh.sourceIndex),[2],"kind 1 stays in clothSubmeshes");
  assert.deepEqual(data.meshGroups.map(group=>[group.name,group.indices]),
    [["Body",[0]],["Empty",[1]],["Cloth",[2]],["",[3]],["@ungrouped",[5]]]);
});

test("ComparisonController filters cloth/skipped/empty rows and gives unnamed groups collision-safe keys",async()=>{
  const data=parseG1M(mixedFixture());
  const model={id:"mixed",name:"mixed.g1m",kind:"model",data};
  const {controller}=harness(new Map([["mixed",model]]));
  await controller.open({A:"mixed",B:"",auto:false});
  const slot=controller.slots.A;
  assert.equal(slot.status,"ready");
  assert.deepEqual(slot.groups.map(group=>group.key),
    ["Body", UNNAMED_GROUP_KEY_PREFIX+"1:3", internalGroupKey("@ungrouped"), UNGROUPED_ROW_KEY]);
  assert.equal(slot.groups[1].label,"Unnamed group");
  assert.equal(slot.groups[2].label,"@ungrouped");
  assert.equal(slot.groups.some(group=>/Cloth|Empty/.test(group.key)),false,"cloth and empty rows dropped");
  assert.deepEqual(slot.viewport.hidden,[],"default mask shows every drawable submesh");
  controller.setGroupVisibility("A",UNNAMED_GROUP_KEY_PREFIX+"1:3",false);
  assert.deepEqual(slot.viewport.hidden,[3],"unnamed group toggles only its own drawable source");
  controller.setGroupVisibility("A",internalGroupKey("@ungrouped"),false);
  assert.deepEqual(slot.viewport.hidden,[3,5],"literal @ungrouped tag does not collide with the synthetic row");
  controller.applyVisibilityPreset("A","main");
  assert.deepEqual(slot.viewport.hidden,[4,5],"Main preset hides ungrouped and non-main literal @ungrouped");
  controller.applyVisibilityPreset("A","all");
  assert.deepEqual(slot.viewport.hidden,[]);
  controller.close();
});
