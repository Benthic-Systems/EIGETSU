// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {parseG1COX,entryCollisionShapes,estimateG1COXBytes} from "../src/g1cox.js";

// Entirely synthetic G1COX bytes built from the surveyed layout. No game data.
const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n>>>0);return b;};
const f32=n=>{const b=Buffer.alloc(4);b.writeFloatLE(n);return b;};
const cat=(...parts)=>Buffer.concat(parts.flat(Infinity));
const align16=n=>(n+15)&~15;
const PATH="Plugins\\FieldEditor4\\LAND\\s999-cmn-gim\\MHE_TMD4\\set\\obj.g1cox";
const IDENTITY_Q=[0,0,0,1];
// Rotation by 90 degrees around +Z.
const QUARTER_Z=[0,0,Math.SQRT1_2,Math.SQRT1_2];

function outer(pathText=PATH,{magic="C1GK",version=0x03030303,headerSize=16,textLength=null}={}){
  const text=Buffer.from(pathText,"ascii");
  return cat(Buffer.from(magic),u32(version),u32(headerSize),u32(textLength??text.length),text);
}
const oc1g=(type,body,version=50)=>cat(Buffer.from("OC1G"),u32(version),Buffer.from([0,0,1,type]),u32(16+body.length),body);
function primitiveBlob(subtype,records,scalars=[]){
  const body=cat(Buffer.from([subtype]),records.map(r=>cat(r.vector.map(f32),u32(r.word??0))),scalars.map(f32));
  return oc1g(0,body);
}
const boxBlob=({center=[1,2,3],extents=[2,3,4]}={})=>primitiveBlob(0,
  [{vector:center},{vector:[1,0,0]},{vector:[0,1,0]},{vector:[0,0,1]},{vector:extents}]);
const capsuleBlob=()=>primitiveBlob(3,[{vector:[1,2,3]},{vector:[1,0,0]}],[12.5,3.5]);
function hlpBlob(){
  const vertices=4,triangles=4,indexOffset=0x50,vertexOffset=0x68;
  const afterVertices=vertexOffset+vertices*16,secondAt=afterVertices+4;
  const payload=Math.max(indexOffset+triangles*6,afterVertices,secondAt)+8;
  const body=Buffer.alloc(payload);
  body.write("HLP_3",0);body.writeUInt32LE(payload,0x0c);
  body.writeUInt32LE(triangles,0x10);body.writeUInt32LE(indexOffset,0x14);body.writeUInt32LE(vertices,0x18);
  body.writeUInt16LE(vertexOffset,0x1c);body.writeUInt16LE(secondAt,0x1e);
  [[0,2,1],[0,1,3],[0,3,2],[1,2,3]].forEach((tri,i)=>tri.forEach((x,k)=>body.writeUInt16LE(x,indexOffset+i*6+k*2)));
  [[0,0,0],[1,0,0],[0,1,0],[0,0,1]].forEach((p,i)=>p.forEach((x,k)=>body.writeFloatLE(x,vertexOffset+i*16+k*4)));
  return oc1g(2,body);
}
function entry({flags=0,position=[0,0,0],quaternion=IDENTITY_Q,blob=boxBlob(),span=null,reserved=0}={}){
  const record=Buffer.alloc(48);
  record.writeUInt32LE(flags,0);record.writeUInt32LE(span??(48+blob.length),4);
  record.writeUInt32LE(reserved,8);
  position.forEach((x,k)=>record.writeFloatLE(x,16+k*4));
  quaternion.forEach((x,k)=>record.writeFloatLE(x,32+k*4));
  return cat(record,blob);
}
function g1cox(entries,{pathText=PATH,outer:outerOptions={},flags=0,blockSize=null,
  dataStart=null,count=null,offsets=null}={}){
  const head=outer(pathText,outerOptions),pad=align16(head.length)-head.length;
  const n=count??entries.length;
  const real=[];let at=0x18+4*n;
  for(const e of entries){real.push(at);at+=e.length;}
  const table=offsets??real;
  const block=cat(Buffer.from("XC1G0000"),u32(blockSize??at),u32(dataStart??(0x18+4*n)),u32(n),u32(flags),
    ...table.slice(0,n).map(u32),...entries);
  return {bytes:cat(head,Buffer.alloc(pad),block),dataOffset:head.length+pad};
}

test("G1COX lists entries with transforms and decoded inner blobs",()=>{
  const parsed=parseG1COX(g1cox([
    entry({flags:0,position:[10,20,30]}),
    entry({flags:2,position:[-1,-2,-3],quaternion:QUARTER_Z,blob:hlpBlob()}),
    entry({blob:capsuleBlob()})
  ]).bytes);
  assert.equal(parsed.kind,"g1cox");
  assert.equal(parsed.format,"G1COX");
  assert.equal(parsed.path,PATH);
  assert.equal(parsed.flags,0);
  assert.equal(parsed.entryCount,3);
  assert.deepEqual(parsed.entries.map(e=>e.flags),[0,2,0]);
  assert.deepEqual(parsed.entries[0].position,[10,20,30]);
  assert.equal(parsed.entries[0].identity,true);
  assert.equal(parsed.entries[1].identity,false);
  assert.equal(parsed.entries[0].variant,"Primitive");
  assert.equal(parsed.entries[0].subtype,0);
  assert.equal(parsed.entries[1].variant,"HLP_3");
  assert.equal(parsed.entries[2].subtype,3);
  assert.equal(parsed.counts.hulls,1);
  assert.equal(parsed.counts.primitives,2);
  assert.equal(parsed.counts.failed,0);
  assert.deepEqual(parsed.warnings,[]);
});

test("entry transforms rotate then translate box, capsule and hull geometry",()=>{
  const parsed=parseG1COX(g1cox([
    entry({position:[10,20,30],quaternion:QUARTER_Z,blob:boxBlob()}),
    entry({position:[1,0,0],quaternion:QUARTER_Z,blob:capsuleBlob()}),
    entry({position:[10,20,30],quaternion:QUARTER_Z,blob:hlpBlob()})
  ]).bytes);
  const [box]=entryCollisionShapes(parsed.entries[0]);
  // +90 degrees about Z maps (x, y) to (-y, x), then the entry position adds.
  assert.ok(Math.abs(box.center[0]-8)<1e-5);
  assert.ok(Math.abs(box.center[1]-21)<1e-5);
  assert.ok(Math.abs(box.center[2]-33)<1e-5);
  assert.deepEqual(box.extents,[2,3,4]);
  const rounded=box.rotation.map(row=>row.map(x=>Math.round(x*1e6)/1e6));
  assert.deepEqual(rounded,[[0,1,0],[-1,0,0],[0,0,1]]);
  const [capsule]=entryCollisionShapes(parsed.entries[1]);
  assert.ok(Math.abs(capsule.position[0]+1)<1e-5);
  assert.ok(Math.abs(capsule.axis[0])<1e-5&&Math.abs(capsule.axis[1]-1)<1e-5);
  const [hull]=entryCollisionShapes(parsed.entries[2]);
  assert.equal(hull.type,"hull");
  assert.ok(Math.abs(hull.positions[0]-10)<1e-5);
  assert.ok(Math.abs(hull.positions[1]-20)<1e-5);
  assert.ok(Math.abs(hull.positions[3]-10)<1e-5);
  assert.ok(Math.abs(hull.positions[4]-21)<1e-5);
});

test("an undecodable inner blob keeps the entry with its error",()=>{
  const parsed=parseG1COX(g1cox([
    entry({blob:oc1g(0,cat(Buffer.from([0]),Buffer.alloc(5*16)),49)}),
    entry({blob:boxBlob()})
  ]).bytes);
  assert.equal(parsed.entryCount,2);
  assert.equal(parsed.entries[0].blob,null);
  assert.match(parsed.entries[0].error,/Unsupported G1CO version 49/);
  assert.equal(parsed.entries[1].blob.variant,"Primitive");
  assert.equal(parsed.counts.failed,1);
  assert.match(parsed.warnings.join(" "),/1 of 2 entries could not be decoded/);
});

test("G1COX validates the outer GK1 header",()=>{
  assert.throws(()=>parseG1COX(Buffer.alloc(0)),/G1COX binary range/);
  assert.throws(()=>parseG1COX(g1cox([entry()],{outer:{magic:"C1GX"}}).bytes),/Expected a G1COX compound collision file/);
  assert.throws(()=>parseG1COX(g1cox([entry()],{outer:{version:1}}).bytes),/Unsupported G1COX version/);
  assert.throws(()=>parseG1COX(g1cox([entry()],{outer:{headerSize:20}}).bytes),/header size 20/);
  assert.throws(()=>parseG1COX(g1cox([entry()],{outer:{textLength:100000}}).bytes),/G1COX binary range/);
  const invalid=Buffer.from(g1cox([entry()]).bytes);invalid[16]=1;
  assert.throws(()=>parseG1COX(invalid),/Invalid G1COX editor path/);
});

test("G1COX validates the XC1G block and offset table",()=>{
  const base=g1cox([entry(),entry()]);
  const file=Buffer.from(base.bytes);file.write("XC1H",base.dataOffset,4);
  assert.throws(()=>parseG1COX(file),/XC1G compound collision list/);
  const version=Buffer.from(base.bytes);version.write("0001",base.dataOffset+4,4);
  assert.throws(()=>parseG1COX(version),/Unsupported XC1G version/);
  assert.throws(()=>parseG1COX(g1cox([entry()],{blockSize:1}).bytes),/block size/);
  assert.throws(()=>parseG1COX(g1cox([entry()],{dataStart:0x18}).bytes),/data start/);
  assert.throws(()=>parseG1COX(g1cox([entry(),entry()],{offsets:[0x20,0x18]}).bytes),/not ascending/);
  assert.throws(()=>parseG1COX(g1cox([entry()],{offsets:[0x20]}).bytes),/first entry offset/);
  assert.throws(()=>parseG1COX(g1cox([entry(),entry()],{offsets:[0x20,0x100000]}).bytes),/outside the XC1G block/);
});

test("G1COX checks each entry span against its offset extent",()=>{
  assert.throws(()=>parseG1COX(g1cox([entry({span:16})]).bytes),/span 16 does not match/);
});

test("G1COX warns about a non-unit quaternion and rejects non-finite ones",()=>{
  const parsed=parseG1COX(g1cox([entry({quaternion:[0,0,0,2]})]).bytes);
  assert.match(parsed.warnings.join(" "),/quaternion length is 2/);
  assert.deepEqual(parsed.entries[0].quaternion,[0,0,0,1]);
  assert.throws(()=>parseG1COX(g1cox([entry({quaternion:[NaN,0,0,1]})]).bytes),/invalid quaternion/);
});

test("G1COX exposes the flags word and reserved words as warnings",()=>{
  const parsed=parseG1COX(g1cox([entry({reserved:5})],{flags:1}).bytes);
  assert.equal(parsed.flags,1);
  assert.match(parsed.warnings.join(" "),/flags word is 1/);
  assert.match(parsed.warnings.join(" "),/reserved words/);
});

test("G1COX limits the entry count",()=>{
  const base=g1cox([entry()]),file=Buffer.from(base.bytes);
  file.writeUInt32LE(5000,base.dataOffset+16);
  assert.throws(()=>parseG1COX(file),/exceeds the viewer limit/);
});

test("G1COX estimate counts the source buffer and decoded blobs",()=>{
  const parsed=parseG1COX(g1cox([entry(),entry({blob:hlpBlob()})]).bytes);
  assert.ok(estimateG1COXBytes(parsed)>=parsed.view.byteLength);
});

test("G1COX header ending at the path is a documented error, not a RangeError", () => {
  const bytes = new Uint8Array(20);
  const view = new DataView(bytes.buffer);
  "C1GK".split("").forEach((c, i) => bytes[i] = c.charCodeAt(0));
  view.setUint32(4, 0x03030303, true);
  view.setUint32(8, 16, true);
  view.setUint32(12, 4, true);
  for (let i = 0; i < 4; i++) bytes[16 + i] = 0x61 + i; // path text, no NUL, no padding room
  assert.throws(() => parseG1COX(bytes), error => error instanceof Error && !(error instanceof RangeError) && /leaves no container data/.test(error.message));
});
