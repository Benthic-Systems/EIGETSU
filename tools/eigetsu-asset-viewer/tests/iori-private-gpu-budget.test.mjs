// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {studioGPUAdmission} from '../src/iori-appearance-renderer.js';
const MiB=1024*1024;
function plan(images, vertices=8){
  const group={partMeshes:new Map([['body',{studioVertices:vertices}]])};
  return [group,{ranges:images.map(image=>({part:'body',visible:true,indices:3,binding:{image}}))}];
}
const img=()=>({width:2048,height:2048});
test('four logical RGBA images need 64 MiB plus UVs, admitted only by the bounded private option',()=>{
  const args=plan(Array.from({length:4},img));
  assert.throws(()=>studioGPUAdmission(...args,0,false));assert.throws(()=>studioGPUAdmission(...args,0,'true'));
  assert.equal(studioGPUAdmission(...args,0,true),64*MiB+64);
  assert.throws(()=>studioGPUAdmission(...plan(Array.from({length:5},img)),0,true));
});
test('combined budget stays at 96 MiB incl active plan, exactly at the threshold allowed',()=>{
  const args=plan(Array.from({length:4},img)), bytes=64*MiB+64;
  assert.equal(studioGPUAdmission(...args,96*MiB-bytes,true),bytes);
  assert.throws(()=>studioGPUAdmission(...args,96*MiB-bytes+1,true));
  assert.throws(()=>studioGPUAdmission(...args,bytes,true)); // full/full
});
test('counts shared images once, ignores hidden textures but charges their per-part UVs',()=>{
  const image=img(),[g,p]=plan([image,image,img(),img()]);p.ranges[2].visible=false;p.ranges[3].indices=0;
  assert.equal(studioGPUAdmission(g,p),16*MiB+64);
  assert.throws(()=>studioGPUAdmission(g,p,-1));assert.throws(()=>studioGPUAdmission(g,p,NaN));
});
test('rejects nonpositive or invalid input dimensions and missing or unassigned parts',()=>{
  for(const x of [0,-1,Infinity,NaN,.5])assert.throws(()=>studioGPUAdmission(...plan([{width:x,height:1}])));
  const [g,p]=plan([img()]);p.ranges[0].part='not-a-part';assert.throws(()=>studioGPUAdmission(g,p));
  p.ranges[0].part='prop-unassigned';g.partMeshes.set('prop-unassigned',{studioVertices:10});
  assert.throws(()=>studioGPUAdmission(g,p));
});
