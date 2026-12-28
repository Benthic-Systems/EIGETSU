// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {parseG1M,estimateG1MPreviewBytes} from "../src/formats.js";
import {clothIndexLayers,clothControlPointEntries,reconstructClothMesh} from "../src/cloth-reconstruct.js";
import {createCatalogOpener} from "../src/catalog-open.js";
import {g1m,clothNunoFixture,wideClothIndices} from "./fixtures.mjs";

const layers=wideClothIndices();
const wide=()=>g1m({start:1,clothStreams:true,clothDeform:true,clothIndexTypes:[7,7,7,7],
  clothIndexValues:wideClothIndices,nuno:clothNunoFixture(),skeleton:1,
  meshGroups:[{name:"cloth",kind:1,externalID:0,indices:[0]}]});
function layoutAttributes(bytes){
  let chunk=bytes.indexOf("GM1G"), at=chunk+48;
  while(bytes.readUInt32LE(at)!==0x10005)at+=bytes.readUInt32LE(at+4);
  const payload=at+8, refs=bytes.readUInt32LE(payload+4);
  const countAt=payload+8+refs*4;
  const count=bytes.readUInt32LE(countAt);
  return Array.from({length:count},(_,i)=>countAt+4+i*8);
}

test("type 7 cloth indices retain all four unsigned components and reconstruct",()=>{
  const model=parseG1M(wide()), mesh=model.clothSubmeshes[0];
  assert.ok(mesh.cloth.indexLayers.every(x=>x instanceof Uint16Array));
  assert.deepEqual(clothIndexLayers(mesh.cloth,0),layers);
  const entry=clothControlPointEntries(model.nuno).entries[0];
  assert.equal(entry.controlPoints.length,399);
  const result=reconstructClothMesh(mesh,entry);
  // Both triangles must have nonzero area, with distinct wide control points.
  assert.deepEqual([...result.positions],[0,0,0,1,0,0,1,1,0,0,1,0]);
  for(const [a,b,c] of [[0,1,2],[0,2,3]]){
    const p=i=>result.positions.subarray(i*3,i*3+3);
    const [x,y,z]=[p(a),p(b),p(c)];
    assert.ok(Math.abs((y[0]-x[0])*(z[1]-x[1])-(y[1]-x[1])*(z[0]-x[0]))>0);
  }
  for(let i=0;i<4;i++){
    assert.deepEqual(clothIndexLayers(mesh.cloth,i),wideClothIndices(i));
    assert.ok(clothIndexLayers(mesh.cloth,i)[0][0]>255);
  }
  assert.equal(result.vertices,4);
  assert.ok(estimateG1MPreviewBytes(model)>0);
});

test("type 5 remains byte-sized and mixed declared widths are preserved",()=>{
  for(const types of [[5,5,5,5],[7,5,7,5]]){
    const values=layers.map((layer,i)=>layer.map(x=>types[i]===7?x+256:x%256));
    const model=parseG1M(g1m({clothStreams:true,clothIndexTypes:types,clothIndexValues:values,
      meshGroups:[{kind:1,externalID:0,indices:[0]}]}));
    const cloth=model.clothSubmeshes[0].cloth;
    assert.deepEqual(clothIndexLayers(cloth,0),values);
    cloth.indexLayers.forEach((array,i)=>assert.ok(array instanceof (types[i]===7?Uint16Array:Uint8Array)));
  }
});

test("unsigned 16-bit limit survives decoding and is checked against the entry",()=>{
  const values=layers.map(x=>[65535,...x.slice(1)]);
  const model=parseG1M(g1m({clothStreams:true,clothDeform:true,clothIndexTypes:[7,7,7,7],
    clothIndexValues:values,meshGroups:[{kind:1,externalID:0,indices:[0]}]}));
  const mesh=model.clothSubmeshes[0];
  assert.equal(mesh.cloth.indexLayers[0][0],65535);
  assert.match(reconstructClothMesh(mesh,{controlPoints:[[0,0,0]]}).reason,/out of range/);
  const points=Array.from({length:65536},(_,i)=>[i,0,0]);
  assert.equal(reconstructClothMesh(mesh,{controlPoints:points}).positions[0],65535);
});

test("unknown types and overrun layouts never expose partial cloth streams",()=>{
  for(const mutate of [
    (b,a)=>b.writeUInt16LE(6,a+4),
    (b,a)=>b.writeUInt16LE(119,a+2),
    (b,a)=>b.writeUInt16LE(65535,a),
    (b,a)=>b.writeUInt16LE(5,a+4) // Byte type is valid, checked separately below.
  ]){
    const bytes=wide();
    const attr=layoutAttributes(bytes).find(at=>bytes[at+6]===11);
    mutate(bytes,attr);
    const mesh=parseG1M(bytes).clothSubmeshes[0];
    if(bytes.readUInt16LE(attr+4)===5)assert.ok(mesh.cloth);
    else assert.equal(mesh.cloth,null);
  }
});

test("verified catalog open decodes the same wide cloth as explicit file parsing",async()=>{
  const bytes=wide(), hash=b=>createHash("sha256").update(b).digest("hex");
  const target={fileId:"12345678",ext:"g1m",sha256:hash(bytes)};
  const entry={key:"local",fileId:target.fileId,ext:"g1m"};
  let opened;
  const status=await createCatalogOpener().open(target,
    {connected:true,finished:true,complete:true,entries:[entry]},{
      read:async()=>bytes,hash,commit:(_entry,data)=>{opened=parseG1M(data);}
    });
  assert.equal(status,"opened");
  assert.deepEqual(clothIndexLayers(opened.clothSubmeshes[0].cloth,0),layers);
  const entryPoints=clothControlPointEntries(opened.nuno).entries[0];
  assert.deepEqual([...reconstructClothMesh(opened.clothSubmeshes[0],entryPoints).positions],[0,0,0,1,0,0,1,1,0,0,1,0]);
});
