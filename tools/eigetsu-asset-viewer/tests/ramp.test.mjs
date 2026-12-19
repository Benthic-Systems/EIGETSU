// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {rampRowV,materialRampIndices} from "../src/ramp.js";
import {ModelViewport} from "../src/renderer.js";

// Synthetic material parameters in the shape parseG1MParams returns.
const intValue=n=>{const bytes=new Uint8Array(4);new DataView(bytes.buffer).setInt32(0,n,true);return bytes;};
const f32Value=n=>{const bytes=new Uint8Array(4);new DataView(bytes.buffer).setFloat32(0,n,true);return bytes;};
const param=(name,kind,values)=>({name,kind,values});

test("rampRowV samples the center of a row and clamps to the texture",()=>{
  assert.equal(rampRowV(1,256),.5/256);
  assert.ok(Math.abs(rampRowV(20,256)-19.5/256)<1e-12);
  assert.equal(rampRowV(3.5,10),(3.5-.5)/10,"f32 indices keep their fraction");
  assert.equal(rampRowV(20,1),1,"a one-row texture clamps to v=1");
  assert.equal(rampRowV(1000,10),1,"large indices clamp to v=1");
  // The observed indices {0-6, 8, 10, 18, 20} all land in the first 21 rows.
  for(const index of [1,2,3,4,5,6,8,10,18,20])assert.ok(rampRowV(index,256)<21/256);
});

test("rampRowV returns null for no ramp or an unusable height",()=>{
  for(const index of [0,-1,-.5,NaN,Infinity,-Infinity])assert.equal(rampRowV(index,256),null);
  for(const height of [0,-4,NaN,Infinity])assert.equal(rampRowV(5,height),null);
  assert.equal(rampRowV(undefined,256),null);
});

test("materialRampIndices reads the first rampIndex int or f32 per group",()=>{
  const model={materialParams:[
    {params:[param("rampIndex",5,intValue(3))]},
    {params:[param("rampIndex",1,f32Value(20))]},
    {params:[param("nMtrID",5,intValue(2))]},
    {params:[param("rampIndex",5,intValue(4)),param("rampIndex",5,intValue(9))]},
    {params:[param("rampIndex",2,new Uint8Array(8))]},
    {params:[param("rampIndex",5,new Uint8Array(2))]},
    {params:[param("rampIndex",1,f32Value(0))]}
  ]};
  assert.deepEqual(materialRampIndices(model),[3,20,null,4,null,null,0]);
});

test("materialRampIndices honors byte offsets and missing sections",()=>{
  const backing=new Uint8Array(8);
  new DataView(backing.buffer).setInt32(4,7,true);
  assert.deepEqual(materialRampIndices({materialParams:[{params:[param("rampIndex",5,backing.subarray(4))]}]}),[7]);
  assert.deepEqual(materialRampIndices({materialParams:null}),[]);
  assert.deepEqual(materialRampIndices({}),[]);
  assert.deepEqual(materialRampIndices(null),[]);
  assert.deepEqual(materialRampIndices({materialParams:[{}]}),[null]);
});

test("the toon toggle drives the ramp uniforms",()=>{
  const viewport=Object.create(ModelViewport.prototype),ints=[],floats=[],noop=()=>{};
  viewport.gl={
    ELEMENT_ARRAY_BUFFER:1,TRIANGLES:2,UNSIGNED_INT:3,TEXTURE0:4,TEXTURE2:5,TEXTURE_2D:6,
    COLOR_BUFFER_BIT:8,DEPTH_BUFFER_BIT:16,DEPTH_TEST:32,CULL_FACE:64,
    viewport:noop,clearColor:noop,clear:noop,enable:noop,disable:noop,useProgram:noop,
    uniformMatrix4fv:noop,uniform3fv:noop,uniform4fv:noop,bindVertexArray:noop,bindBuffer:noop,
    uniform1i:(loc,value)=>{if(loc==="uToon"||loc==="uRamp")ints.push([loc,value]);},
    uniform1f:(loc,value)=>{if(loc==="uRampV")floats.push(value);},
    activeTexture:noop,bindTexture:noop,drawElements:noop
  };
  viewport.canvas={clientWidth:100,clientHeight:100,width:100,height:100};
  Object.assign(viewport,{grid:false,wire:false,selected:-1,box:{center:[0,0,0],scale:1},pan:[0,0,0],
    yaw:0,pitch:0,distance:4,loc:{uToon:"uToon",uRamp:"uRamp",uRampV:"uRampV"},
    meshes:[{index:0,material:1,vao:{},count:3,ib:{},color:[1,1,1,1]}],
    rampIndices:[null,3],rampHeight:256,rampTexture:{},toon:false});
  const original=globalThis.devicePixelRatio;
  const frame=()=>{ints.length=0;floats.length=0;viewport.draw();
    return {toon:ints.find(x=>x[0]==="uToon")[1],unit:ints.find(x=>x[0]==="uRamp")[1],v:floats.at(-1)};};
  try{
    globalThis.devicePixelRatio=1;
    assert.deepEqual(frame(),{toon:0,unit:2,v:2.5/256},"disabled even with a ramp bound");
    viewport.toon=true;
    assert.deepEqual(frame(),{toon:1,unit:2,v:2.5/256});
    viewport.rampIndices[1]=0;
    assert.deepEqual(frame(),{toon:0,unit:2,v:-1},"rampIndex 0 means no ramp");
    viewport.rampIndices[1]=3;viewport.rampTexture=null;
    assert.deepEqual(frame(),{toon:0,unit:0,v:-1},"no ramp texture disables the unit and v");
  }finally{
    if(original===undefined)delete globalThis.devicePixelRatio;
    else globalThis.devicePixelRatio=original;
  }
});

test("the toon ramp is opt-in and only scales the diffuse term",async()=>{
  const source=await readFile(new URL("../src/renderer.js",import.meta.url),"utf8");
  assert.match(source,/this\.toon=false/,"the constructor keeps the ramp off");
  assert.match(source,/if\(uToon && uRampV>=0\.0\)diffuse\*=texture\(uRamp,vec2\(key,uRampV\)\)\.rgb;/);
  assert.match(source,/vec3 mapped=\(diffuse\+spec\)/,"specular stays outside the ramp modulation");
});

test("ramp uploads preserve the previous texture and restore the active unit on failure",()=>{
  const bindings=new Map(),deleted=[];let active=0,next=0,error=0;
  const gl={
    TEXTURE0:0,TEXTURE2:2,TEXTURE_2D:3,MAX_TEXTURE_SIZE:4,NO_ERROR:0,
    RGBA:5,UNSIGNED_BYTE:6,UNPACK_ALIGNMENT:7,TEXTURE_MIN_FILTER:8,TEXTURE_MAG_FILTER:9,
    TEXTURE_WRAP_S:10,TEXTURE_WRAP_T:11,LINEAR:12,REPEAT:13,CLAMP_TO_EDGE:14,
    activeTexture:u=>{active=u;},bindTexture:(_,t)=>bindings.set(active,t),
    createTexture:()=>({id:++next}),deleteTexture:t=>deleted.push(t),
    getParameter:()=>1024,pixelStorei:()=>{},texImage2D:()=>{},texParameteri:()=>{},
    getError:()=>{const e=error;error=0;return e;}
  };
  const view=Object.create(ModelViewport.prototype);Object.assign(view,{gl,request:()=>{}});
  const image={width:2,height:1,rgba:new Uint8Array(8)};
  view.setRampTexture(image);const ramp=view.rampTexture;
  view.setTexture(image);const diffuse=view.texture;
  assert.equal(active,gl.TEXTURE0);assert.equal(bindings.get(gl.TEXTURE0),diffuse);
  assert.equal(bindings.get(gl.TEXTURE2),ramp);
  error=1;assert.throws(()=>view.setRampTexture(image),/could not upload/);
  assert.equal(view.rampTexture,ramp);assert.equal(view.rampHeight,1);
  assert.equal(bindings.get(gl.TEXTURE2),ramp);assert.equal(bindings.get(gl.TEXTURE0),diffuse);
  assert.equal(active,gl.TEXTURE0);assert.equal(deleted.includes(ramp),false);
  assert.throws(()=>view.setRampTexture({...image,width:1025}),/size limit/);
  assert.equal(view.rampTexture,ramp);assert.equal(active,gl.TEXTURE0);
  view.setRampTexture(null);assert.equal(view.rampTexture,null);assert.equal(view.rampHeight,0);
});
test("setModel drops ramp indices from the previous model",()=>{
  const view=Object.create(ModelViewport.prototype);
  view.upload=()=>({});view.clearMeshes=()=>{view.meshes=[];};view.request=()=>{};
  view.rampIndices=[1,2];
  view.setModel([{index:0,positions:Float32Array.of(0,0,0)}]);
  assert.equal(view.rampIndices,null);
});
