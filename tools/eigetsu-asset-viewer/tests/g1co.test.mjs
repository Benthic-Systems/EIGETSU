// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {parseG1CO} from "../src/g1co.js";

// Entirely synthetic G1CO bytes built from the surveyed layout. No game data.
const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n>>>0);return b;};
const f32=n=>{const b=Buffer.alloc(4);b.writeFloatLE(n);return b;};
const cat=(...parts)=>Buffer.concat(parts.flat(Infinity));
// The container's u32 at 0x08 has the variant family in its byte at 0x0B.
const container=(type,body,{version=50,size=null}={})=>
  cat(Buffer.from("OC1G"),u32(version),Buffer.from([0,0,1,type]),u32(size??16+body.length),body);

const IDENTITY=[[1,0,0],[0,1,0],[0,0,1]];
const TETRA_POSITIONS=[[0,0,0],[1,0,0],[0,1,0],[0,0,1]];
const TETRA_TRIANGLES=[[0,2,1],[0,1,3],[0,3,2],[1,2,3]];

function hlpFile({vertices=4,triangles=4,positions=TETRA_POSITIONS,indexTriangles=null,
  indexOffset=0x50,vertexOffset=0x68,secondOffset=null,w=()=>0}={}) {
  const afterVertices=vertexOffset+vertices*16;
  const secondAt=secondOffset??afterVertices+4;
  const payload=Math.max(indexOffset+triangles*6,afterVertices,secondAt)+8;
  // Header fields are file offsets 0x10..0x3F, i.e. payload offsets 0x00..0x2F.
  const body=Buffer.alloc(payload);
  body.write("HLP_3",0x00);
  body.writeUInt32LE(payload,0x0c);
  body.writeUInt32LE(triangles,0x10);
  body.writeUInt32LE(indexOffset,0x14);
  body.writeUInt32LE(vertices,0x18);
  body.writeUInt16LE(vertexOffset,0x1c);
  body.writeUInt16LE(secondAt,0x1e);
  for(let i=0;i<8;i++){body.writeUInt16LE(afterVertices,0x20+i*4);body.writeUInt16LE(2,0x22+i*4);}
  for(let i=0;i<triangles;i++) {
    const tri=indexTriangles?.[i]??TETRA_TRIANGLES[i%TETRA_TRIANGLES.length];
    tri.forEach((x,k)=>body.writeUInt16LE(x,indexOffset+i*6+k*2));
  }
  for(let i=0;i<vertices;i++) {
    const p=positions[i%positions.length],at=vertexOffset+i*16;
    for(let k=0;k<3;k++)body.writeFloatLE(p[k],at+k*4);
    body.writeUInt32LE(w(i),at+12);
  }
  return container(2,body);
}

function primitive(subtype,records,{scalars=[]}={}) {
  return container(0,cat(Buffer.from([subtype]),
    records.map(r=>cat((r.vector??[0,0,0]).map(f32),u32(r.word??0))),scalars.map(f32)));
}

function hvbFile({nodes=4,stride=48,table=null,fit=true}={}) {
  const body=Buffer.alloc(0x28+(fit?nodes*48:0));
  body.write("HVB_2",0);
  body.writeUInt32LE(0,0x08);
  body.writeUInt32LE(body.length,0x0c);
  body.writeUInt32LE(nodes,0x10);
  body.writeUInt32LE(stride,0x14);
  body.writeUInt32LE(88,0x18);
  body.writeUInt32LE(table??(nodes+1)*48,0x1c);
  body.writeUInt32LE(158,0x20);
  body.writeUInt32LE(1968,0x24);
  return container(1,body);
}

test("G1CO parses an HLP_3 triangle hull",()=>{
  const parsed=parseG1CO(hlpFile());
  assert.equal(parsed.kind,"g1co");
  assert.equal(parsed.format,"G1CO");
  assert.equal(parsed.version,50);
  assert.equal(parsed.variant,"HLP_3");
  assert.equal(parsed.subtype,null);
  assert.deepEqual(parsed.counts,{vertices:4,triangles:4,maxIndex:3});
  assert.equal(parsed.header.indexOffset,0x50);
  assert.equal(parsed.header.vertexOffset,0x68);
  assert.equal(parsed.shapes.length,1);
  assert.equal(parsed.shapes[0].type,"hull");
  assert.deepEqual([...parsed.shapes[0].indices],[0,2,1,0,1,3,0,3,2,1,2,3]);
  assert.equal(parsed.shapes[0].positions.length,12);
  assert.ok(Math.abs(parsed.bounds.diagonal-Math.sqrt(3))<1e-6);
  assert.deepEqual(parsed.warnings,[]);
});

test("HLP_3 surfaces anomalous vertex records as an explicit unknown",()=>{
  const parsed=parseG1CO(hlpFile({w:i=>i===1?7:0}));
  assert.equal(parsed.variant,"HLP_3");
  assert.equal(parsed.shapes.length,0,"an interleaved hull is not drawn");
  assert.equal(parsed.bounds,null);
  assert.match(parsed.warnings.join(" "),/non-zero w/);
  assert.match(parsed.warnings.join(" "),/UNKNOWN/);
});

test("HLP_3 rejects a triangle count that breaks T = 2V - 4",()=>{
  assert.throws(()=>parseG1CO(hlpFile({triangles:5})),/T = 2V - 4/);
});

test("HLP_3 rejects an out-of-range index",()=>{
  assert.throws(()=>parseG1CO(hlpFile({indexTriangles:[[0,1,4],[0,1,2],[1,2,3],[0,2,3]]})),/index 4 is out of range/);
});

test("HLP_3 bounds-checks the vertex block against the payload",()=>{
  const full=hlpFile();
  // Keep the container and payload size fields consistent while cutting the
  // vertex block short: the parser must reject the out-of-payload read.
  const cut=Buffer.from(full.subarray(0,16+0xa0));
  cut.writeUInt32LE(cut.length,0x0c);
  cut.writeUInt32LE(cut.length-16,0x1c);
  assert.throws(()=>parseG1CO(cut),/outside the payload/);
});

test("HLP_3 rejects overlapping index and vertex blocks",()=>{
  const file=hlpFile();
  file.writeUInt32LE(0x68,0x24);
  assert.throws(()=>parseG1CO(file),/index and vertex blocks overlap/);
});

test("HLP_3 does not interpret anomalous vertex layouts as coordinates",()=>{
  const file=hlpFile({w:i=>i===1?1:0});
  file.writeFloatLE(NaN,16+0x68);
  const parsed=parseG1CO(file);
  assert.equal(parsed.shapes.length,0);
  assert.match(parsed.warnings.join(" "),/UNKNOWN/);
});

test("HLP_3 caps the vertex count",()=>{
  const body=Buffer.alloc(0x60);
  body.write("HLP_3",0x00);
  body.writeUInt32LE(0x60,0x0c);
  body.writeUInt32LE(0,0x10);
  body.writeUInt32LE(0x50,0x14);
  body.writeUInt32LE(70000,0x18);
  body.writeUInt16LE(0x50,0x1c);
  body.writeUInt16LE(0x58,0x1e);
  assert.throws(()=>parseG1CO(container(2,body)),/limit/);
});

test("Primitive subtype 0 parses an oriented box",()=>{
  const parsed=parseG1CO(primitive(0,[{vector:[1,2,3]},...IDENTITY.map(vector=>({vector})),{vector:[2,3,4]}]));
  assert.equal(parsed.variant,"Primitive");
  assert.equal(parsed.subtype,0);
  assert.equal(parsed.shapes.length,1);
  assert.equal(parsed.shapes[0].type,"box");
  assert.deepEqual(parsed.shapes[0].center,[1,2,3]);
  assert.deepEqual(parsed.shapes[0].extents,[2,3,4]);
  assert.deepEqual(parsed.shapes[0].rotation,IDENTITY);
});

test("Primitive subtype 0 rejects a non-orthonormal rotation",()=>{
  const rows=[{vector:[1,0,0]},{vector:[1,0,0]},{vector:[0,0,1]}];
  assert.throws(()=>parseG1CO(primitive(0,[{vector:[0,0,0]},...rows,{vector:[1,1,1]}])),/not orthogonal/);
  const long=[{vector:[2,0,0]},{vector:[0,1,0]},{vector:[0,0,1]}];
  assert.throws(()=>parseG1CO(primitive(0,[{vector:[0,0,0]},...long,{vector:[1,1,1]}])),/not unit length/);
  const reflected=[{vector:[1,0,0]},{vector:[0,1,0]},{vector:[0,0,-1]}];
  assert.throws(()=>parseG1CO(primitive(0,[{vector:[0,0,0]},...reflected,{vector:[1,1,1]}])),/determinant/);
});

test("Primitive subtype 0 rejects non-positive extents and non-finite values",()=>{
  assert.throws(()=>parseG1CO(primitive(0,[{vector:[0,0,0]},...IDENTITY.map(vector=>({vector})),{vector:[1,0,-2]}])),/extents must be positive/);
  assert.throws(()=>parseG1CO(primitive(0,[{vector:[NaN,0,0]},...IDENTITY.map(vector=>({vector})),{vector:[1,1,1]}])),/not finite/);
  assert.throws(()=>parseG1CO(primitive(0,[{vector:[0,0,0]},{vector:[1,0,0]}])),/must be 97 bytes/);
});

test("Primitive subtype 3 parses a capsule-like record with Unknown radius",()=>{
  const parsed=parseG1CO(primitive(3,[{vector:[1,2,3]},{vector:[0,1,0]}],{scalars:[12.5,3.5]}));
  assert.equal(parsed.subtype,3);
  assert.equal(parsed.shapes.length,1);
  assert.equal(parsed.shapes[0].type,"capsule");
  assert.deepEqual(parsed.shapes[0].position,[1,2,3]);
  assert.deepEqual(parsed.shapes[0].axis,[0,1,0]);
  assert.deepEqual(parsed.shapes[0].scalars,[12.5,3.5]);
  assert.match(parsed.unknown.join(" "),/radius/);
});

test("Primitive subtype 3 validates the axis and scalars",()=>{
  assert.throws(()=>parseG1CO(primitive(3,[{vector:[0,0,0]},{vector:[0,2,0]}],{scalars:[1,2]})),/unit vector/);
  assert.throws(()=>parseG1CO(primitive(3,[{vector:[0,0,0]},{vector:[0,1,0]}],{scalars:[-1,2]})),/positive and finite/);
  assert.throws(()=>parseG1CO(primitive(3,[{vector:[0,0,0]},{vector:[0,1,0]}],{scalars:[1,NaN]})),/positive and finite/);
});

test("an unverified primitive subtype is listed as Unknown instead of guessed",()=>{
  const parsed=parseG1CO(primitive(7,[]));
  assert.equal(parsed.variant,"Primitive");
  assert.equal(parsed.subtype,7);
  assert.equal(parsed.shapes.length,0);
  assert.match(parsed.warnings[0],/not decoded/);
});

test("HVB_2 exposes only the verified header constants",()=>{
  const parsed=parseG1CO(hvbFile());
  assert.equal(parsed.variant,"HVB_2");
  assert.deepEqual(parsed.counts,{nodes:4});
  assert.equal(parsed.header.nodeStride,48);
  assert.equal(parsed.header.nodeTable,240);
  assert.equal(parsed.shapes.length,0);
  assert.match(parsed.unknown.join(" "),/Unknown/);
  assert.throws(()=>parseG1CO(hvbFile({fit:false})),/does not fit the payload/);
  assert.throws(()=>parseG1CO(hvbFile({stride:32})),/48/);
  assert.throws(()=>parseG1CO(hvbFile({table:0})),/\(N \+ 1\) \* 48/);
  assert.throws(()=>parseG1CO(hvbFile({nodes:70000,table:70001*48})),/limit/);
});

test("G1CO validates the container and bounds",()=>{
  assert.throws(()=>parseG1CO(Buffer.alloc(0)),/G1CO binary range/);
  assert.throws(()=>parseG1CO(cat(Buffer.from("OC1H"),Buffer.alloc(12))),/G1CO collision file/);
  assert.throws(()=>parseG1CO(container(2,hlpFile().subarray(16),{version:49})),/Unsupported G1CO version/);
  assert.throws(()=>parseG1CO(Buffer.concat([Buffer.from("OC1G"),u32(50),Buffer.from([0,0,1,9]),u32(16)])),/type byte/);
  assert.throws(()=>parseG1CO(container(2,hlpFile().subarray(16),{size:999})),/does not match the file length/);
  assert.throws(()=>parseG1CO(container(1,Buffer.alloc(8))),/G1CO binary range/);
});

test("G1CO accepts ArrayBuffer and typed-array inputs",()=>{
  const bytes=hlpFile();
  const copy=new Uint8Array(bytes);
  assert.equal(parseG1CO(copy.buffer).variant,"HLP_3");
  assert.equal(parseG1CO(new DataView(copy.buffer)).variant,"HLP_3");
});

test("G1CO capsule selection frames its standalone axis and clears on selection change",async()=>{
  const {readFileSync}=await import("node:fs");
  const {runInNewContext}=await import("node:vm");
  const app=readFileSync(new URL("../src/app.js",import.meta.url),"utf8");
  const start=app.indexOf("function showG1CO("),end=app.indexOf("function show(){",start);
  const elements=new Map(),calls=[];
  const element=()=>({hidden:false,checked:true,classList:{remove(){}},replaceChildren(){},setAttribute(){},append(){}});
  const $=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);};
  const vp={grid:true,setModel(){calls.push("model-cleared");},setCollisionShapes(s){calls.push(s);},setCollisionVisible(){},frameCollision(){calls.push("framed");}};
  const context={$,node:element,document:{createTextNode:()=>""},details(){},metrics(){},fmt:String,
    fmtVector:String,notice(){},viewError(e){throw Error(e);},ensureViewport:()=>vp,updateResearchFieldCounts(){},
    collisionShapes:null,collisionItemId:null,collisionModelId:null,viewport:vp};
  const show=runInNewContext(app.slice(start,end)+"\nshowG1CO",context);
  const shapes=[{type:"capsule",position:[0,0,0],axis:[1,0,0],scalars:[1,2]}];
  show({id:"capsule",name:"capsule",data:{variant:"Primitive",subtype:3,counts:{},shapes,warnings:[],unknown:[]}});
  assert.ok(calls.includes(shapes));
  assert.ok(calls.includes("framed"));
  calls.length=0;context.collisionModelId="model";
  show({id:"capsule",name:"capsule",data:{variant:"Primitive",subtype:3,counts:{},shapes,warnings:[],unknown:[]}});
  assert.ok(calls.includes(shapes),"collision is attached to the displayed model");
  assert.ok(!calls.includes("model-cleared")&&!calls.includes("framed"),"model and camera are retained");
  assert.match(app.slice(end,app.indexOf("async function openFiles",end)),/collisionShapes=null;collisionItemId=null;viewport\?\.setCollisionShapes\(null\)/);
});
