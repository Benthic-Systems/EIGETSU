// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readIoriCharmSidecar} from "../src/iori-charm-sidecar.js";
import {APPROVED_SOURCE_PROFILES} from "../src/iori-approved-import.js";

const hashA="1".repeat(64),hashB="2".repeat(64);
const source={meshSha256:hashA,transformSha256:hashB,swordParentBone:"Synthetic rig socket",
  swordObjectId:"Synthetic Sword Object",charmMeshId:"SyntheticCharm"};
const scene={kind:"approved-iori-scene/1",poseId:"pose-neutral",attachmentSource:source};
const descriptor=(parentKind="object",override={})=>({schema:"iori-charm-sidecar/1",meshSha256:source.meshSha256,transformSha256:source.transformSha256,
  poseId:"pose-neutral",swordId:"prop-c",charmId:"prop-unassigned",charmMeshId:source.charmMeshId,
  ...(parentKind==="bone"?{swordParentBone:source.swordParentBone}:{swordParentObject:source.swordObjectId}),
  swordParentConfirmed:true,pivotMethod:"estimated",pivot:[1.25,2.5,-.75],length:.4,gravity:9.81,...override});
const file=value=>{const bytes=new TextEncoder().encode(JSON.stringify(value));return {size:bytes.length,arrayBuffer:async()=>bytes.buffer};};

test("accepts explicit object-parent and bone-parent evidence for exact import metadata",async()=>{
  for(const [kind,id] of [["object",source.swordObjectId],["bone",source.swordParentBone]]){
    const result=await readIoriCharmSidecar(file(descriptor(kind)),scene);
    assert.equal(result.ok,true);assert.equal(result.spec.scene,scene);
    assert.equal(result.spec.evidence,"estimated-local");assert.equal(result.spec.parentConfirmed,true);
    assert.equal(result.spec.parentKind,kind);assert.equal(result.spec.parentId,id);
    assert.equal(result.spec.allowEstimatedPivot,true);assert.deepEqual(result.spec.pivot,[1.25,2.5,-.75]);
  }
});

test("rejects mismatched hashes, pose, charm, parent claims, missing/mixed parents and unknown fields",async()=>{
  for(const change of [
    value=>value.meshSha256="3".repeat(64),value=>value.transformSha256="4".repeat(64),
    value=>value.poseId="pose-np",value=>value.charmMeshId="OtherCharm",
    value=>value.swordParentObject="Other Object",value=>value.swordParentConfirmed=false,
    value=>value.charmId="prop-c",value=>delete value.swordParentObject,
    value=>value.swordParentBone=source.swordParentBone,value=>value.unrecognized=true
  ]){const value=descriptor();change(value);assert.equal((await readIoriCharmSidecar(file(value),scene)).ok,false);}
  const bone=descriptor("bone",{swordParentBone:"Other Bone"});
  assert.equal((await readIoriCharmSidecar(file(bone),scene)).ok,false);
});

test("both approved source profiles bind to the same strict sidecar contract",async()=>{
  for(const profile of APPROVED_SOURCE_PROFILES){
    const profiledScene={kind:"approved-iori-scene/1",poseId:"pose-neutral",attachmentSource:{...source,
      meshSha256:profile.meshes,transformSha256:profile.transforms}};
    const sidecar=descriptor("object",{meshSha256:profile.meshes,transformSha256:profile.transforms});
    assert.equal((await readIoriCharmSidecar(file(sidecar),profiledScene)).ok,true,profile.version);
  }
});

test("rejects invalid solver parameters and oversized input",async()=>{
  for(const [key,value] of [["pivot",[1,Infinity,3]],["length",0],["gravity",NaN]]){
    const sidecar=descriptor("object",{[key]:value});assert.equal((await readIoriCharmSidecar(file(sidecar),scene)).ok,false);
  }
  assert.equal((await readIoriCharmSidecar({size:16385,arrayBuffer:async()=>new ArrayBuffer(0)},scene)).ok,false);
  assert.equal((await readIoriCharmSidecar(file(descriptor()),null)).ok,false);
});
