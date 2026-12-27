// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {parseG1MColl,collOverlayShapes,collRows,collTypeName,collTypeEvidence,collColliderShapes} from "../src/coll.js";
import {computeWorlds,multiply} from "../src/skeleton.js";
import {parseG1M} from "../src/formats.js";
import {collFixture,g1m} from "./fixtures.mjs";

// Entirely synthetic LLOC bytes built from the surveyed layout. No game data.
const IDENTITY=[1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1];
const translation=(x,y,z)=>[1,0,0,0, 0,1,0,0, 0,0,1,0, x,y,z,1];

test("COLL parses sets, primitives and the stored fields",()=>{
  const parsed=parseG1MColl(collFixture({sets:[
    {usage:1,entries:[{type:5,boneId:0,scale:[2,3,2,0]},{type:6,boneId:1,scale:[1.5,1.5,1.5,0]}]},
    {usage:3,entries:[{type:2,boneId:7,scale:[1,2,3,0]}]}
  ]}));
  assert.equal(parsed.kind,"coll");
  assert.equal(parsed.version,"4100");
  assert.equal(parsed.versionNumber,0x41);
  assert.equal(parsed.objectCount,1);
  assert.equal(parsed.unknown1,0x00020001);
  assert.equal(parsed.setCount,2);
  assert.equal(parsed.primitiveCount,3);
  assert.deepEqual(parsed.sets.map(set=>set.usage),[1,3]);
  assert.deepEqual(parsed.sets.map(set=>set.primitives.length),[2,1]);
  const capsule=parsed.sets[0].primitives[0];
  assert.equal(capsule.type,5);
  assert.equal(capsule.typeName,"Capsule-like");
  assert.deepEqual(capsule.scale,[2,3,2,0]);
  assert.deepEqual([...capsule.matrix],IDENTITY);
  assert.equal(capsule.color,0x00ff00ff);
  assert.equal(capsule.rigid,true);
  assert.equal(capsule.local,null);
  assert.equal(capsule.world,null);
  assert.equal(capsule.boneState,"outOfRange","no mapping was supplied");
  assert.deepEqual(parsed.warnings,[]);
});

test("COLL resolves global bone ids through the G1MS mapping and composes X = W(bone) @ M",()=>{
  const joints=[
    {scale:[1,1,1],parent:-1,rotation:[0,0,0,1],translation:[0,0,0],w:0},
    {scale:[1,1,1],parent:0,rotation:[0,0,0,1],translation:[1,0,0],w:0},
    {scale:[1,1,1],parent:1,rotation:[0,0,0,1],translation:[0,2,0],w:0}
  ];
  const worlds=computeWorlds(joints);
  const matrix=translation(10,0,0);
  const parsed=parseG1MColl(collFixture({sets:[{usage:1,entries:[
    {type:5,boneId:1,matrix},
    {type:5,boneId:0,matrix},
    {type:5,boneId:0xffff,matrix}
  ]}]}),{mapping:Uint16Array.of(0xffff,2,1),worlds});
  const [resolved,unmapped,rawMissing]=parsed.sets[0].primitives;
  assert.equal(resolved.local,2);
  assert.equal(resolved.boneState,"resolved");
  const expected=multiply(worlds[2],Float32Array.from(matrix));
  assert.deepEqual([...resolved.world],[...expected]);
  assert.deepEqual([resolved.world[12],resolved.world[13],resolved.world[14]],[11,2,0]);
  assert.equal(unmapped.boneState,"absent","the mapping entry is 0xFFFF");
  assert.equal(unmapped.world,null);
  assert.equal(rawMissing.boneState,"absent","a raw 0xFFFF bone id is never resolved");
  assert.deepEqual(parsed.bones,{resolved:1,absent:2,outOfRange:0});
});

test("COLL keeps a non-rigid matrix but warns instead of rejecting it",()=>{
  const parsed=parseG1MColl(collFixture({sets:[{usage:1,entries:[{matrix:[2,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]}]}]}));
  assert.equal(parsed.sets[0].primitives[0].rigid,false);
  assert.ok(Math.abs(parsed.sets[0].primitives[0].determinant-2)<1e-6);
  assert.match(parsed.warnings.join(" "),/non-rigid matrix/);
});

test("COLL warns about unexpected entry fields without dropping the primitive",()=>{
  const parsed=parseG1MColl(collFixture({sets:[{usage:1,entries:[
    {scale:[1,1,1,7],childSetId:2,unknown:9,color:0x0000ff00}
  ]}]}));
  assert.equal(parsed.primitiveCount,1);
  assert.equal(parsed.sets[0].primitives[0].color,0x0000ff00);
  const warnings=parsed.warnings.join(" ");
  assert.match(warnings,/fourth scale/);
  assert.match(warnings,/child set/);
  assert.match(warnings,/unknown word/);
});

test("COLL rejects malformed containers and bounds",()=>{
  const good=collFixture();
  assert.throws(()=>parseG1MColl(Buffer.alloc(0)),/COLL binary range/);
  assert.throws(()=>parseG1MColl(good.subarray(0,20)),/COLL binary range/);
  const badTag=Buffer.from(good);badTag.write("LOCL",0);
  assert.throws(()=>parseG1MColl(badTag),/G1M COLL chunk/);
  assert.throws(()=>parseG1MColl(collFixture({version:"4101"})),/Unsupported COLL version/);
  assert.throws(()=>parseG1MColl(collFixture({objectCount:2})),/object count/);
  assert.throws(()=>parseG1MColl(collFixture({dataSize:1})),/data size/);
  assert.throws(()=>parseG1MColl(collFixture({sets:Array.from({length:5000},()=>({usage:1,entries:[]}))})),/set count/);
  assert.throws(()=>parseG1MColl(collFixture({sets:[{usage:1,entries:[{}]}]}).subarray(0,120)),/chunk size|COLL binary range/);
  const trailing=Buffer.from(good);trailing.writeUInt32LE(0,24,"set count zero leaves the set bytes unconsumed");
  assert.throws(()=>parseG1MColl(trailing),/trailing bytes/);
});

test("COLL rejects a set whose primitive list overruns the chunk",()=>{
  const good=collFixture({sets:[{usage:1,entries:[{}]}]});
  good.writeUInt32LE(2,32,"the set's entry count claims two entries");
  assert.throws(()=>parseG1MColl(good),/COLL binary range/);
});

test("COLL primitive count is capped",()=>{
  const sets=Array.from({length:600},()=>({usage:1,entries:Array.from({length:110},()=>({}))}));
  assert.throws(()=>parseG1MColl(collFixture({sets})),/primitive count/);
});

test("COLL overlay shapes cover spheres, capsules and boxes",()=>{
  const parsed=parseG1MColl(collFixture({sets:[{usage:1,entries:[
    {type:6,scale:[2,2,2,0]},
    {type:5,scale:[2,3,2,0]},
    {type:2,scale:[1,2,3,0]},
    {type:9,scale:[1,1,1,0]}
  ]}]}));
  const shapes=collOverlayShapes(parsed);
  assert.deepEqual(shapes.map(shape=>shape.type),["sphere","capsule","box"]);
  assert.deepEqual(shapes[0].center,[0,0,0]);
  assert.equal(shapes[0].radius,2);
  assert.deepEqual(shapes[1].axis,[0,1,0]);
  assert.deepEqual(shapes[1].scalars,[2,3]);
  assert.deepEqual(shapes[2].extents,[1,2,3]);
  assert.deepEqual(shapes[2].rotation,[[1,0,0],[0,1,0],[0,0,1]]);
  assert.deepEqual(collOverlayShapes(null),[]);
});

test("COLL overlay shapes follow the bone world transform",()=>{
  const joints=[{scale:[1,1,1],parent:-1,rotation:[0,0,0,1],translation:[5,0,0],w:0}];
  const worlds=computeWorlds(joints);
  const parsed=parseG1MColl(collFixture({sets:[{usage:1,entries:[{type:6,scale:[2,2,2,0]}]}]}),
    {mapping:Uint16Array.of(0),worlds});
  const [sphere]=collOverlayShapes(parsed);
  assert.deepEqual(sphere.center,[5,0,0]);
  assert.equal(sphere.radius,2);
});

test("COLL collider shapes reuse the overlay placement and skip unresolved or unsupported primitives",()=>{
  const joints=[{scale:[1,1,1],parent:-1,rotation:[0,0,0,1],translation:[5,0,0],w:0}];
  const worlds=computeWorlds(joints);
  const parsed=parseG1MColl(collFixture({sets:[{usage:1,entries:[
    {type:6,scale:[2,2,2,0],boneId:0},
    {type:5,scale:[2,3,2,0],boneId:0,matrix:translation(0,1,0)},
    {type:2,scale:[1,2,3,0],boneId:0},
    {type:6,scale:[2,2,2,0],boneId:0xffff}
  ]}]}),{mapping:Uint16Array.of(0),worlds});
  const result=collColliderShapes(parsed);
  assert.equal(result.shapes.length,2);
  assert.equal(result.unsupported,1,"the box-like family has no verified shape semantics");
  assert.equal(result.unresolved,1,"an unresolved bone is never placed at a guessed frame");
  const [sphere,capsule]=result.shapes;
  assert.deepEqual(sphere.center,[5,0,0]);
  assert.equal(sphere.radius,2);
  assert.deepEqual(capsule.a,[5,-2,0]);
  assert.deepEqual(capsule.b,[5,4,0]);
  assert.equal(capsule.radius,2);
  // The display overlay and the collision mode share one interpretation.
  const overlay=collOverlayShapes(parsed);
  const overlaySphere=overlay.find(shape=>shape.type==="sphere");
  assert.deepEqual(sphere.center,overlaySphere.center);
  assert.equal(sphere.radius,overlaySphere.radius);
  const overlayCapsule=overlay.find(shape=>shape.type==="capsule");
  assert.deepEqual(capsule.a,[overlayCapsule.position[0],overlayCapsule.position[1]-overlayCapsule.scalars[1],overlayCapsule.position[2]]);
  assert.equal(capsule.radius,overlayCapsule.scalars[0]);
  assert.deepEqual(collColliderShapes(null),{shapes:[],unresolved:0,unsupported:0});
});

test("COLL collider shapes are empty when no bone resolves",()=>{
  const parsed=parseG1MColl(collFixture({sets:[{usage:1,entries:[{type:6}]}]}));
  assert.deepEqual(collColliderShapes(parsed),{shapes:[],unresolved:1,unsupported:0});
});

test("COLL capsule endpoints follow a rotated axis in all coordinates",()=>{
  const matrix=[1,0,0,0, 0,0,1,0, 0,-1,0,0, 4,5,6,1];
  const worlds=computeWorlds([{scale:[1,1,1],parent:-1,rotation:[0,0,0,1],translation:[0,0,0],w:0}]);
  const parsed=parseG1MColl(collFixture({sets:[{usage:1,entries:[{type:5,boneId:0,scale:[2,3,2,0],matrix}]}]}),
    {mapping:Uint16Array.of(0),worlds});
  const [capsule]=collColliderShapes(parsed).shapes;
  assert.deepEqual(capsule.a,[4,5,3]);
  assert.deepEqual(capsule.b,[4,5,9]);
});

test("COLL usage rows aggregate sets and primitives",()=>{
  const parsed=parseG1MColl(collFixture({sets:[
    {usage:1,entries:[{type:5},{type:6}]},
    {usage:1,entries:[{type:5}]},
    {usage:3,entries:[{type:2}]}
  ]}));
  const rows=collRows(parsed);
  assert.equal(rows.length,5,"three usage aggregates plus one row per set");
  assert.deepEqual(rows.slice(0,2).map(row=>[row.scope,row.primitives,row.types]),[
    ["Usage 1",3,"5×2 6×1"],
    ["Usage 3",1,"2×1"]
  ]);
  assert.equal(rows[2].scope,"Set 0");
  assert.equal(rows[2].summary,"");
  assert.deepEqual(collRows(null),[]);
});

test("COLL type labels separate measured equalities from hypotheses",()=>{
  assert.equal(collTypeName(5),"Capsule-like");
  assert.equal(collTypeName(6),"Sphere-like");
  assert.equal(collTypeName(2),"Box-like");
  assert.equal(collTypeName(9),"Unknown");
  assert.match(collTypeEvidence(5),/Strongly supported/);
  assert.match(collTypeEvidence(2),/Hypothesis/);
  assert.match(collTypeEvidence(9),/Unknown/);
});

test("G1M parsing exposes COLL and tolerates a malformed chunk",async()=>{
  const {parseG1M}=await import("../src/formats.js");
  const {g1m}=await import("./fixtures.mjs");
  const coll=collFixture({sets:[{usage:1,entries:[{type:6,scale:[2,2,2,0]}]}]});
  const model=parseG1M(g1m({coll}));
  assert.ok(model.chunkNames.includes("LLOC"));
  assert.equal(model.coll.kind,"coll");
  assert.equal(model.coll.primitiveCount,1);
  assert.equal(model.nuno,null);
  const broken=Buffer.from(coll);broken.write("XXXX",12);
  const tolerated=parseG1M(g1m({coll:broken}));
  assert.equal(tolerated.coll,null);
  assert.ok(tolerated.warnings.some(w=>w.includes("COLL")));
  assert.ok(tolerated.submeshes.length,"geometry still previews");
});

test("COLL panel renders usage aggregates, sets and Unknown-free rows",async()=>{
  const {readFileSync}=await import("node:fs");
  const {runInNewContext}=await import("node:vm");
  const app=readFileSync(new URL("../src/app.js",import.meta.url),"utf8");
  const start=app.indexOf("const CLOTH_COLL_LIST_LIMIT"),end=app.indexOf("function showModel(",start);
  const elements=new Map();
  const element=()=>({hidden:false,textContent:"",children:[],colSpan:0,
    replaceChildren(...x){this.children=[...x];},append(...x){this.children.push(...x);}});
  const $=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);};
  const makeNode=(tag,text,cls)=>{const n=element();n.tag=tag;n.textContent=text??"";n.className=cls??"";return n;};
  const context={$,node:makeNode,fmt:String,document:{createTextNode:text=>({textContent:text})},collRows,nunoRows:()=>[],updateResearchFieldCounts(){}};
  const render=runInNewContext(app.slice(start,end)+"\nrenderClothPanels",context);
  const coll=parseG1MColl(collFixture({sets:[{usage:1,entries:[{type:5},{type:6}]},{usage:3,entries:[{type:2}]}]}));
  render(coll,null);
  assert.equal(elements.get("coll-panel").hidden,false);
  assert.equal(elements.get("nuno-panel").hidden,true);
  assert.match(elements.get("coll-summary").textContent,/2 sets/);
  assert.match(elements.get("coll-summary").textContent,/3 primitives/);
  assert.equal(elements.get("coll-rows").children.length,4,"two usage rows plus two set rows");
  render(null,null);
  assert.equal(elements.get("coll-panel").hidden,true);
});

test("a duplicate COLL chunk warns instead of blocking geometry",()=>{
  const chunk=collFixture();
  const model=parseG1M(g1m({coll:[chunk,chunk]}));
  assert.ok(model.warnings.some(w=>/Multiple G1M COLL chunks/.test(w)));
  assert.ok(model.coll);
  assert.ok(model.submeshes.length);
});

test("COLL bounds repeated per-primitive warnings",()=>{
  const entries=Array.from({length:30},()=>({scale:[1,1,1,7],unknown:9}));
  const parsed=parseG1MColl(collFixture({sets:[{usage:1,entries}]}));
  assert.equal(parsed.primitiveCount,30);
  assert.equal(parsed.warnings.length,17);
  assert.match(parsed.warnings.at(-1),/additional COLL warnings omitted/);
});
test("decoded cloth contributes to the model preview budget",async()=>{
  const {estimateG1MPreviewBytes}=await import("../src/formats.js");
  const model=parseG1M(g1m({coll:collFixture()}));
  assert.ok(estimateG1MPreviewBytes(model)>estimateG1MPreviewBytes({...model,coll:null}));
});

test("G1M COLL overlay uses the stored rotated bind frame",()=>{
  const half=Math.SQRT1_2;
  const coll=collFixture({sets:[{usage:1,entries:[
    {type:6,boneId:0,scale:[1,1,1,0],matrix:translation(2,0,0)}
  ]}]});
  const model=parseG1M(g1m({skeleton:1,jointOverrides:{
    0:{rotation:[0,0,half,half],translation:[3,4,5]}
  },coll}));
  const [sphere]=collOverlayShapes(model.coll);
  assert.ok(sphere,"the rotated primitive resolves through the skeleton");
  [3,6,5].forEach((v,k)=>assert.ok(Math.abs(sphere.center[k]-v)<1e-5,
    "center coordinate "+k+" follows the positive Z rotation"));
});
