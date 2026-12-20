// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {parseG1MNuno,nunoOverlayShapes,nunoRows} from "../src/nuno.js";
import {nunoFixture} from "./fixtures.mjs";

// Entirely synthetic ONUN bytes built from the surveyed layout. No game data.
const u16=n=>{const b=Buffer.alloc(2);b.writeUInt16LE(n);return b;};
const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n>>>0);return b;};
const i32=n=>{const b=Buffer.alloc(4);b.writeInt32LE(n);return b;};
const f32=n=>{const b=Buffer.alloc(4);b.writeFloatLE(n);return b;};
const cat=(...parts)=>Buffer.concat(parts.flat(Infinity));
const NUNO3=0x00030003,NUNO4=0x00030004,NUNO5=0x00030005;
const FRAME=[1,0,0, 0,1,0, 0,0,1];

function nuno4Sub({parent=0,parentB=0,headerWords=[1,3,1,1,0,0,0],params=Array.from({length:39},()=>0),
  frame=FRAME,points=null,cpc=null,tail=Buffer.alloc(0)}={}){
  const list=points??Array.from({length:cpc??3},(_,i)=>({position:[i,0,0],weight:1,f4:0,fraction:i/((cpc??3)-1||1),length:i?1:0}));
  const paramBytes=Buffer.alloc(params.length*4);params.forEach((x,i)=>paramBytes.writeFloatLE(x,i*4));
  return cat(u16(parent),u16(parentB),u32(list.length),u32(1),...headerWords.map(u32),u32(paramBytes.length),paramBytes,
    ...frame.map(f32),
    list.map(point=>cat(...point.position.map(f32),f32(point.weight),f32(point.f4),f32(point.fraction),f32(point.length))),
    tail);
}

function typedBlock(entries,{type=3,subtype=4,declared=null}={}){
  return cat(u16(type),u16(declared??16+8*entries.length),u32(subtype),u32(entries.length),
    entries.flatMap(entry=>[u32(entry.index),f32(entry.value)]));
}

function nuno3Sub({parent=0,cpc=2,unknownSections=1,words=[0,0,2,1,0],blockBody=Buffer.alloc(8),
  points=null,influences=null,tail=null}={}){
  // The block span includes its own size word at w10.
  const blockSize=4+blockBody.length;
  const list=points??Array.from({length:cpc},(_,i)=>({position:[i,1,2],weight:1}));
  const inf=influences??Array.from({length:cpc},(_,i)=>({p1:i,p2:-1,p3:i,p4:-1,p5:0,p6:1}));
  const tailBytes=tail??cat(Buffer.alloc(unknownSections*48),Buffer.alloc(words[2]*8),f32(73.17),u32(5),u32(0));
  // w8 is the survey's seek word, w9 is Unknown and w10 is the block size.
  return cat(u16(parent),u16(0),u32(cpc),u32(unknownSections),...words.map(i32),u32(0),u32(0),u32(blockSize),blockBody,
    list.map(point=>cat(...point.position.map(f32),f32(point.weight))),
    inf.map(record=>cat(i32(record.p1),i32(record.p2),i32(record.p3),i32(record.p4),f32(record.p5),f32(record.p6))),
    tailBytes);
}

test("NUNO parses the container and a NUNO4 section",()=>{
  const sub=nuno4Sub({params:[0.5,...Array.from({length:38},()=>0)]});
  const parsed=parseG1MNuno(nunoFixture({sections:[{type:NUNO4,subs:[sub]}]}));
  assert.equal(parsed.kind,"nuno");
  assert.equal(parsed.version,"5300");
  assert.equal(parsed.sectionCount,1);
  assert.equal(parsed.controlPointCount,3);
  const section=parsed.sections[0];
  assert.equal(section.typeName,"NUNO4");
  assert.equal(section.subCount,1);
  const cloth=section.subs[0];
  assert.equal(cloth.parentA,0);
  assert.equal(cloth.controlPointCount,3);
  assert.equal(cloth.paramBlockSize,156);
  assert.equal(cloth.params.length,39);
  assert.equal(cloth.params[0],0.5);
  assert.deepEqual(cloth.frame,FRAME);
  assert.deepEqual(cloth.points.map(point=>point.position),[ [0,0,0],[1,0,0],[2,0,0] ]);
  assert.deepEqual(cloth.points.map(point=>point.weight),[1,1,1]);
  assert.deepEqual(cloth.points.map(point=>point.fraction),[0,0.5,1]);
  assert.deepEqual(cloth.points.map(point=>point.length),[0,1,1]);
  assert.deepEqual(cloth.typedBlocks,[]);
  assert.deepEqual(parsed.warnings,[]);
});

test("NUNO4 decodes typed blocks and keeps every other trailing byte as an Unknown span",()=>{
  const tail=cat(Buffer.alloc(4),typedBlock([{index:2,value:0.03},{index:3,value:0.15}]),Buffer.alloc(6));
  const parsed=parseG1MNuno(nunoFixture({sections:[{type:NUNO4,subs:[nuno4Sub({tail})]}]}));
  const cloth=parsed.sections[0].subs[0];
  assert.equal(cloth.typedBlocks.length,1);
  assert.equal(cloth.typedBlocks[0].declaredSize,32);
  assert.equal(cloth.typedBlocks[0].length,28,"the writer stores 4 bytes fewer than it declares");
  assert.deepEqual(cloth.typedBlocks[0].entries.map(entry=>entry.index),[2,3]);
  cloth.typedBlocks[0].entries.forEach((entry,i)=>assert.ok(Math.abs(entry.value-[0.03,0.15][i])<1e-6));
  const covered=cloth.unknownSpans.reduce((n,entry)=>n+entry.length,0);
  assert.equal(covered,tail.length-cloth.typedBlocks[0].length);
  assert.ok(cloth.unknownSpans.every(entry=>entry.reason.includes("Unknown")));
});

test("NUNO4 finds the next sub-section header and parses every sub",()=>{
  const a=nuno4Sub({parent:1,params:Array.from({length:39},(_,i)=>i)});
  const b=nuno4Sub({parent:2,cpc:2});
  const parsed=parseG1MNuno(nunoFixture({sections:[{type:NUNO4,subs:[a,b]}]}));
  const subs=parsed.sections[0].subs;
  assert.equal(subs.length,2);
  assert.equal(subs[0].parentA,1);
  assert.equal(subs[1].parentA,2);
  assert.equal(subs[1].controlPointCount,2);
  assert.equal(parsed.controlPointCount,5);
});

test("NUNO3 decodes points, influences and the exact tail arrays",()=>{
  const parsed=parseG1MNuno(nunoFixture({sections:[{type:NUNO3,subs:[nuno3Sub()]}]}));
  const cloth=parsed.sections[0].subs[0];
  assert.equal(cloth.section,"NUNO3");
  assert.equal(cloth.points.length,2);
  assert.deepEqual(cloth.points[0].position,[0,1,2]);
  assert.equal(cloth.influences.length,2);
  assert.equal(cloth.collisionEntries.length,1);
  assert.equal(cloth.collisionEntries[0].boneIndex,5);
  assert.equal(cloth.collisionEntries[0].sub,0);
  assert.ok(Math.abs(cloth.collisionEntries[0].radius-73.17)<1e-4);
  assert.equal(cloth.tailDecoded,true);
  assert.equal(parsed.collisionCount,1);
  assert.ok(cloth.unknownSpans.some(entry=>entry.reason.includes("parameter block")));
  assert.ok(cloth.unknownSpans.some(entry=>entry.reason.includes("48-byte sections")));
});

test("NUNO3 flags a tail that does not match the documented array sizes",()=>{
  const parsed=parseG1MNuno(nunoFixture({sections:[{type:NUNO3,subs:[nuno3Sub({tail:Buffer.alloc(13)})]}]}));
  const cloth=parsed.sections[0].subs[0];
  assert.equal(cloth.tailDecoded,false);
  assert.equal(cloth.collisionEntries.length,0);
  assert.ok(cloth.unknownSpans.some(entry=>entry.reason.includes("does not match")));
});

test("NUNO3 warns instead of dropping points whose weight is not 1",()=>{
  const points=[{position:[0,0,0],weight:0},{position:[1,0,0],weight:1}];
  const parsed=parseG1MNuno(nunoFixture({sections:[{type:NUNO3,subs:[nuno3Sub({points})]}]}));
  assert.equal(parsed.sections[0].subs[0].points.length,2);
  assert.match(parsed.warnings.join(" "),/weight/);
});

test("NUNO5 exposes the shared prefix and flags the body as Unknown",()=>{
  const sub=cat(u16(3),u16(0),u32(5),u32(1),i32(1),i32(5),i32(1),i32(1),i32(0),Buffer.alloc(8,0xab));
  const parsed=parseG1MNuno(nunoFixture({sections:[{type:NUNO5,subs:[sub]}]}));
  const cloth=parsed.sections[0].subs[0];
  assert.equal(cloth.section,"NUNO5");
  assert.equal(cloth.parentA,3);
  assert.equal(cloth.controlPointCount,5);
  assert.equal(cloth.points.length,0);
  assert.equal(cloth.unknownSpans.length,1);
  assert.equal(cloth.unknownSpans[0].length,8);
  assert.match(cloth.unknownSpans[0].reason,/Unknown/);
});

test("NUNO resolves the parent bone through the mapping table",()=>{
  const sub=nuno4Sub({parent:2});
  const parsed=parseG1MNuno(nunoFixture({sections:[{type:NUNO4,subs:[sub]}]}),{mapping:Uint16Array.of(0xffff,1,0)});
  const cloth=parsed.sections[0].subs[0];
  assert.equal(cloth.parentLocal,0);
  assert.equal(cloth.parentState,"resolved");
  const absent=parseG1MNuno(nunoFixture({sections:[{type:NUNO4,subs:[nuno4Sub({parent:0})]}]}),{mapping:Uint16Array.of(0xffff)});
  assert.equal(absent.sections[0].subs[0].parentState,"absent");
});

test("NUNO keeps unknown section types as Unknown spans",()=>{
  const parsed=parseG1MNuno(nunoFixture({sections:[{type:0x00030009,subs:[Buffer.alloc(8)]}]}));
  const section=parsed.sections[0];
  assert.equal(section.typeName,null);
  assert.equal(section.unknownSpans.length,1);
  assert.equal(section.unknownSpans[0].length,8+12-12+0+0,"the 8-byte body after the 12-byte section header");
  assert.match(parsed.warnings.join(" "),/Unknown NUNO section type/);
});

test("NUNO rejects malformed containers and bounds",()=>{
  const good=nunoFixture({sections:[{type:NUNO5,subs:[cat(u16(0),u16(0),u32(1),u32(0),i32(0),i32(0),i32(0),i32(0),i32(0))]}]});
  assert.throws(()=>parseG1MNuno(Buffer.alloc(0)),/NUNO binary range/);
  const badTag=Buffer.from(good);badTag.write("NUNU",0);
  assert.throws(()=>parseG1MNuno(badTag),/G1M NUNO chunk/);
  assert.throws(()=>parseG1MNuno(nunoFixture({version:"6300"})),/Unsupported NUNO version/);
  const badSize=Buffer.from(good);badSize.writeUInt32LE(1,8);
  assert.throws(()=>parseG1MNuno(badSize),/chunk size/);
  const overrun=Buffer.from(good);overrun.writeUInt32LE(1000,0x10+4);
  assert.throws(()=>parseG1MNuno(overrun),/NUNO binary range/);
  const notTiling=Buffer.concat([good,Buffer.alloc(4)]);
  notTiling.writeUInt32LE(notTiling.length,8);
  assert.throws(()=>parseG1MNuno(notTiling),/do not tile/);
  assert.throws(()=>parseG1MNuno(nunoFixture({sections:[{type:NUNO3,subs:[Buffer.alloc(20)]}]})),/NUNO binary range/);
});

test("NUNO overlay draws control point chains and markers",()=>{
  const parsed=parseG1MNuno(nunoFixture({sections:[{type:NUNO4,subs:[nuno4Sub({cpc:3})]}]}));
  const shapes=nunoOverlayShapes(parsed);
  assert.equal(shapes[0].type,"polyline");
  assert.equal(shapes[0].points.length,3);
  const markers=shapes.find(shape=>shape.type==="segments");
  assert.equal(markers.points.length,3*3*2,"three axis segments per point, two endpoints each");
  assert.deepEqual(nunoOverlayShapes(null),[]);
});

test("NUNO rows label Unknown fields instead of guessing",()=>{
  const parsed=parseG1MNuno(nunoFixture({sections:[{type:NUNO5,subs:[cat(u16(1),u16(0),u32(2),u32(0),i32(1),i32(2),i32(3),i32(4),i32(5),Buffer.alloc(4))]}]}));
  const rows=nunoRows(parsed);
  assert.ok(rows.some(row=>row.field==="Header words"&&row.value.includes("Unknown")));
  assert.ok(rows.some(row=>row.field==="Body"&&row.value==="Unknown"));
  assert.deepEqual(nunoRows(null),[]);
});

test("G1M parsing exposes NUNO and tolerates a malformed chunk",async()=>{
  const {parseG1M}=await import("../src/formats.js");
  const {g1m}=await import("./fixtures.mjs");
  const nuno=nunoFixture({sections:[{type:NUNO4,subs:[nuno4Sub()]}]});
  const model=parseG1M(g1m({nuno}));
  assert.ok(model.chunkNames.includes("ONUN"));
  assert.equal(model.nuno.kind,"nuno");
  assert.equal(model.nuno.controlPointCount,3);
  assert.equal(model.coll,null);
  const broken=Buffer.from(nuno);broken.write("XXXX",4);
  const tolerated=parseG1M(g1m({nuno:broken}));
  assert.equal(tolerated.nuno,null);
  assert.ok(tolerated.warnings.some(w=>w.includes("NUNO")));
  assert.ok(tolerated.submeshes.length,"geometry still previews");
});

test("NUNO panel lists sections and labels Unknown fields",async()=>{
  const {readFileSync}=await import("node:fs");
  const {runInNewContext}=await import("node:vm");
  const app=readFileSync(new URL("../src/app.js",import.meta.url),"utf8");
  const start=app.indexOf("const CLOTH_COLL_LIST_LIMIT"),end=app.indexOf("function showModel(",start);
  const elements=new Map();
  const element=()=>({hidden:false,textContent:"",children:[],colSpan:0,
    replaceChildren(...x){this.children=[...x];},append(...x){this.children.push(...x);}});
  const $=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);};
  const makeNode=(tag,text,cls)=>{const n=element();n.tag=tag;n.textContent=text??"";n.className=cls??"";return n;};
  const context={$,node:makeNode,fmt:String,document:{createTextNode:text=>({textContent:text})},collRows:()=>[],nunoRows};
  const render=runInNewContext(app.slice(start,end)+"\nrenderClothPanels",context);
  const sub=cat(u16(1),u16(0),u32(2),u32(0),i32(1),i32(2),i32(3),i32(4),i32(5),Buffer.alloc(4));
  const nuno=parseG1MNuno(nunoFixture({sections:[{type:NUNO5,subs:[sub]}]}));
  render(null,nuno);
  assert.equal(elements.get("nuno-panel").hidden,false);
  assert.equal(elements.get("coll-panel").hidden,true);
  assert.match(elements.get("nuno-summary").textContent,/1 section/);
  const tableText=JSON.stringify(elements.get("nuno-rows").children);
  assert.match(tableText,/Header words/);
  assert.match(tableText,/Unknown/);
});

test("model selection wires the cloth and NUNO overlay toggles",async()=>{
  const {readFileSync}=await import("node:fs");
  const app=readFileSync(new URL("../src/app.js",import.meta.url),"utf8");
  assert.match(app,/\[model\.coll,collOverlayShapes,/);
  assert.match(app,/\[model\.nuno,nunoOverlayShapes,/);
  assert.match(app,/\$\("coll-overlay"\)\.addEventListener\("change"/);
  assert.match(app,/\$\("nuno-overlay"\)\.addEventListener\("change"/);
  assert.match(app,/\$\("cloth-coll-controls"\)\.hidden=!model\.coll&&!model\.nuno/);
  assert.match(app,/renderClothPanels\(model\.coll,model\.nuno\)/);
});

test("NUNO limits total control points across sections",()=>{
  const sub=nuno4Sub({cpc:32769,params:[]});
  const bytes=nunoFixture({sections:[{type:NUNO4,subs:[sub]},{type:NUNO4,subs:[sub]}]});
  assert.throws(()=>parseG1MNuno(bytes),/total control point count exceeds/);
});
