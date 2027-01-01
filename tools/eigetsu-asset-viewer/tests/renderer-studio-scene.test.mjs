// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {ModelViewport} from "../src/renderer.js";
import {createSyntheticIoriScene} from "../src/iori-scene-groups.js";

function fixture(){
  const deleted=[],view=Object.create(ModelViewport.prototype);
  view.disposed=false;view.meshes=[{preview:true}];view.selected=2;view.hidden=new Set([8]);
  view.yaw=.7;view.pitch=.2;view.distance=4.1;view.pan=[.1,.2,.3];view.studioSceneGroup=null;view.studioSceneVisible=false;view.studioVisiblePartIds=new Set();view.requests=0;
  view.gl={deleteVertexArray:value=>deleted.push(["vao",value]),deleteBuffer:value=>deleted.push(["buffer",value])};
  let serial=0,failAt=0;
  view.upload=source=>{
    serial++;if(serial===failAt)throw Error("upload failed");
    return {vao:{serial},bufs:[{serial}],ib:{serial},lb:null,count:source.indices.length,color:source.color,index:source.index,hasUV:false,skinned:false,
      center:[(source.positions[0]+source.positions[3])/2,(source.positions[1]+source.positions[4])/2,(source.positions[2]+source.positions[5])/2]};
  };
  view.request=()=>{view.requests++;};
  return {view,deleted,failAt:at=>{failAt=at;}};
}

test("renderer stages a separate scene group and leaves preview meshes and camera untouched",()=>{
  const {view}=fixture(),preview=view.meshes,camera=[view.yaw,view.pitch,view.distance,...view.pan];
  const override={yaw:1.1,pitch:.3,distance:5,pan:[.2,.3,.4]};view.cameraOverride=override;
  const group=view.stageStudioScene(createSyntheticIoriScene());
  assert.equal(group.meshes.length,5);assert.equal(group.partMeshes.size,5);assert.equal(view.meshes,preview);assert.equal(view.studioSceneGroup,null);
  assert.deepEqual([view.yaw,view.pitch,view.distance,...view.pan],camera);
  assert.equal(view.cameraOverride,override,"demo camera override remains owned by Preview");
  assert.notDeepEqual(group.box.center,[0,0,0]);assert.ok(group.box.scale>0);
});

test("present, per-part toggle and dismiss affect only the studio group",()=>{
  const {view}=fixture(),preview=view.meshes,group=view.stageStudioScene(createSyntheticIoriScene("pose-np"));
  view.presentStudioScene(group,new Set(group.partMeshes.keys()));
  assert.equal(view.studioSceneGroup,group);assert.equal(view.studioSceneVisible,true);assert.equal(view.meshes,preview);
  const id="scene-np-prop-a";view.setStudioScenePartVisible(group,id,false);assert.equal(view.studioVisiblePartIds.has(id),false);
  view.dismissStudioScene(group);assert.equal(view.studioSceneVisible,false);assert.equal(view.studioSceneGroup,group);
  view.presentStudioScene(group,new Set([id]));assert.equal(view.studioSceneVisible,true);assert.deepEqual([...view.studioVisiblePartIds],[id]);
});

test("scene replacement disposes old allocations without touching preview or new group",()=>{
  const {view,deleted}=fixture(),preview=view.meshes,old=view.stageStudioScene(createSyntheticIoriScene());
  view.presentStudioScene(old,new Set(old.partMeshes.keys()));
  const next=view.stageStudioScene(createSyntheticIoriScene("pose-np"));view.presentStudioScene(next,new Set(next.partMeshes.keys()));view.disposeStudioScene(old);
  assert.equal(view.studioSceneGroup,next);assert.equal(view.studioSceneVisible,true);assert.equal(view.meshes,preview);assert.equal(old.disposed,true);assert.equal(next.disposed,false);
  assert.equal(deleted.filter(([kind])=>kind==="vao").length,5);
});

test("partial staging failure releases every earlier allocation and preserves active group",()=>{
  const {view,deleted,failAt}=fixture(),old=view.stageStudioScene(createSyntheticIoriScene());
  view.presentStudioScene(old,new Set(old.partMeshes.keys()));failAt(7);
  assert.throws(()=>view.stageStudioScene(createSyntheticIoriScene("pose-np")),/upload failed/);
  assert.equal(view.studioSceneGroup,old);assert.equal(view.studioSceneVisible,true);assert.equal(old.disposed,false);
  assert.equal(deleted.filter(([kind])=>kind==="vao").length,1);
});
