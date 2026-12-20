// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {blendPoses,slerpRotation} from "../src/motion.js";
import {bindPoseMap,computeWorlds} from "../src/skeleton.js";

const close=(a,b,eps=1e-6)=>a.every((x,i)=>Math.abs(x-b[i])<eps);

test("slerpRotation interpolates halfway between rotations",()=>{
  const mid=slerpRotation([0,0,0,1],[0,0,Math.SQRT1_2,Math.SQRT1_2],0.5);
  assert.ok(close(mid,[0,0,Math.sin(Math.PI/8),Math.cos(Math.PI/8)]));
});

test("slerpRotation takes the shortest arc",()=>{
  assert.ok(close(slerpRotation([0,0,0,1],[0,0,0,-1],0.5),[0,0,0,1]));
});

test("slerpRotation is exact at the endpoints and stays normalized near parallel",()=>{
  const b=[0,0,Math.SQRT1_2,Math.SQRT1_2];
  assert.deepEqual(slerpRotation([0,0,0,1],b,0),[0,0,0,1]);
  assert.ok(close(slerpRotation([0,0,0,1],b,1),b));
  const near=[1e-4,0,0,Math.sqrt(1-1e-8)], mid=slerpRotation([0,0,0,1],near,0.5);
  assert.ok(Math.abs(Math.hypot(...mid)-1)<1e-12);
});

test("blendPoses keeps the endpoints and clamps the weight",()=>{
  const a=new Map([[0,{rotation:[0,0,0,1],translation:[1,2,3]}]]);
  const b=new Map([[0,{rotation:[0,0,Math.SQRT1_2,Math.SQRT1_2],translation:[3,4,5]}]]);
  assert.deepEqual(blendPoses(a,b,0).get(0).translation,[1,2,3]);
  assert.deepEqual(blendPoses(a,b,1).get(0).translation,[3,4,5]);
  assert.deepEqual(blendPoses(a,b,5).get(0).translation,[3,4,5]);
  assert.deepEqual(blendPoses(a,b,-1).get(0).translation,[1,2,3]);
  assert.deepEqual(blendPoses(a,b,NaN).get(0).translation,[1,2,3]);
  assert.deepEqual(blendPoses(a,b,Infinity).get(0).translation,[3,4,5]);
});

test("blendPoses interpolates translation, scale and rotation",()=>{
  const a=new Map([[2,{rotation:[0,0,0,1],translation:[0,0,0],scale:[1,1,1]}]]);
  const b=new Map([[2,{rotation:[0,0,Math.SQRT1_2,Math.SQRT1_2],translation:[2,4,6],scale:[3,3,3]}]]);
  const mid=blendPoses(a,b,0.5).get(2);
  assert.deepEqual(mid.translation,[1,2,3]);
  assert.deepEqual(mid.scale,[2,2,2]);
  assert.ok(close(mid.rotation,[0,0,Math.sin(Math.PI/8),Math.cos(Math.PI/8)]));
});

test("blendPoses fades a bone missing from one pose toward its bind TRS",()=>{
  const a=new Map([[0,{rotation:[0,0,0,1],translation:[4,0,0],scale:[3,3,3]}]]);
  const base=new Map([[0,{rotation:[0,0,0,1],translation:[2,0,0],scale:[2,2,2]}]]);
  const mid=blendPoses(a,new Map(),0.5,base).get(0);
  assert.deepEqual(mid.translation,[3,0,0]);
  assert.deepEqual(mid.scale,[2.5,2.5,2.5]);
  assert.ok(close(mid.rotation,[0,0,0,1]));
});

test("blendPoses falls back to identity without a base",()=>{
  const a=new Map([[0,{rotation:[0,0,0,1],translation:[2,0,0],scale:[2,2,2]}]]);
  const mid=blendPoses(a,new Map(),0.5).get(0);
  assert.deepEqual(mid.translation,[1,0,0]);
  assert.deepEqual(mid.scale,[1.5,1.5,1.5]);
  assert.ok(close(mid.rotation,[0,0,0,1]));
});

test("blendPoses includes bones present in only one pose",()=>{
  const out=blendPoses(new Map(),new Map([[3,{translation:[6,0,0]}]]),1);
  assert.deepEqual(out.get(3).translation,[6,0,0]);
});

test("blendPoses is symmetric and never mutates its inputs",()=>{
  const a={rotation:[0,0,0,1],translation:[1,2,3]}, b={rotation:[0,0,Math.SQRT1_2,Math.SQRT1_2],translation:[3,4,5]};
  const first=new Map([[7,a]]), second=new Map([[7,b]]);
  const snapshot=JSON.stringify([...first.entries()]);
  const forward=blendPoses(first,second,0.3).get(7), backward=blendPoses(second,first,0.7).get(7);
  assert.ok(close(forward.rotation,backward.rotation,1e-9));
  assert.deepEqual(forward.translation,backward.translation);
  assert.equal(JSON.stringify([...first.entries()]),snapshot);
});

test("blendPoses fades rotation toward a non-identity base",()=>{
  const a=new Map([[0,{rotation:[0,0,0,1]}]]);
  const base=new Map([[0,{rotation:[0,0,Math.SQRT1_2,Math.SQRT1_2]}]]);
  assert.ok(close(blendPoses(a,new Map(),1,base).get(0).rotation,[0,0,Math.SQRT1_2,Math.SQRT1_2]));
  const mid=blendPoses(a,new Map(),0.5,base).get(0).rotation;
  assert.ok(close(mid,[0,0,Math.sin(Math.PI/8),Math.cos(Math.PI/8)]));
});

test("blending toward the bind pose reproduces the bind world transforms",()=>{
  // The bind rotation is non-identity, so a convention mismatch would show.
  const joints=[
    {parent:-1,rotation:[0,0,0,1],translation:[10,0,0],scale:[1,1,1]},
    {parent:0,rotation:[0,0,Math.SQRT1_2,Math.SQRT1_2],translation:[1,0,0],scale:[2,2,2]}
  ];
  const bind=bindPoseMap({joints});
  const pose=new Map([[1,{rotation:[0,0,0,1],translation:[4,0,0]}]]);
  const blended=blendPoses(pose,new Map(),1,bind);
  const expected=computeWorlds(joints,new Map()), actual=computeWorlds(joints,blended);
  assert.equal(actual.length,expected.length);
  for(let i=0;i<expected.length;i++)
    for(let k=0;k<16;k++)
      assert.ok(Math.abs(actual[i][k]-expected[i][k])<1e-5,"joint "+i+" element "+k);
});

