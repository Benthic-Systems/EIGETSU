// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {blendPoses,slerpRotation} from "../src/motion.js";

const close=(a,b,eps=1e-6)=>a.every((x,i)=>Math.abs(x-b[i])<eps);

test("slerpRotation interpolates halfway between rotations",()=>{
  const a=[0,0,0,1], b=[0,0,Math.SQRT1_2,Math.SQRT1_2];
  const mid=slerpRotation(a,b,0.5);
  assert.ok(close(mid,[0,0,Math.sin(Math.PI/8),Math.cos(Math.PI/8)]));
});

test("slerpRotation takes the shortest arc",()=>{
  assert.ok(close(slerpRotation([0,0,0,1],[0,0,0,-1],0.5),[0,0,0,1]));
});

test("blendPoses keeps the endpoints and clamps the weight",()=>{
  const a=new Map([[0,{rotation:[0,0,0,1],translation:[1,2,3]}]]);
  const b=new Map([[0,{rotation:[0,0,Math.SQRT1_2,Math.SQRT1_2],translation:[3,4,5]}]]);
  assert.deepEqual(blendPoses(a,b,0).get(0).translation,[1,2,3]);
  assert.deepEqual(blendPoses(a,b,1).get(0).translation,[3,4,5]);
  assert.deepEqual(blendPoses(a,b,5).get(0).translation,[3,4,5]);
  assert.deepEqual(blendPoses(a,b,-1).get(0).translation,[1,2,3]);
  assert.deepEqual(blendPoses(a,b,NaN).get(0).translation,[1,2,3]);
});

test("blendPoses interpolates translation, scale and rotation",()=>{
  const a=new Map([[2,{rotation:[0,0,0,1],translation:[0,0,0],scale:[1,1,1]}]]);
  const b=new Map([[2,{rotation:[0,0,Math.SQRT1_2,Math.SQRT1_2],translation:[2,4,6],scale:[3,3,3]}]]);
  const mid=blendPoses(a,b,0.5).get(2);
  assert.deepEqual(mid.translation,[1,2,3]);
  assert.deepEqual(mid.scale,[2,2,2]);
  assert.ok(close(mid.rotation,[0,0,Math.sin(Math.PI/8),Math.cos(Math.PI/8)]));
});

test("blendPoses fades a bone missing from one pose toward its bind value",()=>{
  const a=new Map([[0,{rotation:[0,0,0,1],translation:[2,0,0],scale:[2,2,2]}]]);
  const mid=blendPoses(a,new Map(),0.5).get(0);
  assert.deepEqual(mid.translation,[1,0,0]);
  assert.deepEqual(mid.scale,[1.5,1.5,1.5]);
  assert.ok(close(mid.rotation,[0,0,0,1]));
});
