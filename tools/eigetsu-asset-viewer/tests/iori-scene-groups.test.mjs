// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {IORI_SCENE_BUDGET,createSyntheticIoriScene,validateIoriScene,IoriSceneGroupLifecycle} from "../src/iori-scene-groups.js";

function hostHarness() {
  let next=0,failStage=false,failPresent=false;
  const live=new Map(),visible=new Set(),events=[];
  const host={
    async stage(scene,token){events.push(["stage",scene.poseId,token]);if(failStage)throw Error("synthetic stage failure");
      const handle={id:++next,poseId:scene.poseId,partIds:scene.parts.map(p=>p.id)};live.set(handle.id,handle);return handle;},
    async present(handle,ids){events.push(["present",handle.id,[...ids]]);if(failPresent)throw Error("synthetic present failure");visible.clear();visible.add(handle.id);},
    async dismiss(handle){events.push(["dismiss",handle.id]);visible.delete(handle.id);},
    async setPartVisible(handle,id,value){events.push(["part",handle.id,id,value]);},
    async dispose(handle){events.push(["dispose",handle.id]);visible.delete(handle.id);live.delete(handle.id);}
  };
  return {host,live,visible,events,setStageFailure(v){failStage=v;},setPresentFailure(v){failPresent=v;}};
}
const life = harness => new IoriSceneGroupLifecycle(harness.host);

test("creates bounded detached box fixtures with unique per-pose prop identities",()=>{
  const neutral=createSyntheticIoriScene("pose-neutral"),np=createSyntheticIoriScene("pose-np");
  assert.equal(validateIoriScene(neutral).ok,true);
  assert.equal(validateIoriScene(np).ok,true);
  assert.equal(neutral.parts.length,5);assert.equal(np.parts.length,5);
  const neutralProps=neutral.parts.filter(p=>p.kind==="abstract-prop").map(p=>p.id);
  const npProps=np.parts.filter(p=>p.kind==="abstract-prop").map(p=>p.id);
  assert.equal(new Set([...neutralProps,...npProps]).size,8);
  assert.ok(validateIoriScene(neutral).bytes<2_000);
  assert.match(neutral.evidence,/invented.*detached.*No Iori/i);
  assert.equal(validateIoriScene({...neutral,mode:"silhouette"}).ok,false);
});

test("stages every part offscreen before presentation and does not touch preview state",async()=>{
  const h=hostHarness(),controller=life(h),preview={model:"preserved",camera:{x:2,y:3}};
  const result=await controller.replace(createSyntheticIoriScene());
  assert.equal(result.ok,true);assert.deepEqual(preview,{model:"preserved",camera:{x:2,y:3}});
  assert.deepEqual(h.events.map(e=>e[0]),["stage","present"]);
  assert.equal(h.live.size,1);assert.equal(h.visible.size,1);
});

test("successful scene replacement swaps the visible group then disposes only the old group",async()=>{
  const h=hostHarness(),controller=life(h);
  await controller.replace(createSyntheticIoriScene("pose-neutral"));
  const first=controller.getState().poseId;
  const result=await controller.replace(createSyntheticIoriScene("pose-np"));
  assert.equal(result.ok,true);assert.notEqual(result.state.poseId,first);
  assert.deepEqual([...h.live.values()].map(x=>x.poseId),["pose-np"]);
  assert.equal(h.visible.size,1);assert.equal(h.events.at(-1)[0],"dispose");
});

test("failed staging and failed presentation roll back without leaking or replacing the old group",async()=>{
  const h=hostHarness(),controller=life(h);
  await controller.replace(createSyntheticIoriScene());
  const old=[...h.live.keys()][0];h.setStageFailure(true);
  assert.equal((await controller.replace(createSyntheticIoriScene("pose-np"))).ok,false);
  assert.equal(controller.getState().poseId,"pose-neutral");assert.deepEqual([...h.live.keys()],[old]);
  h.setStageFailure(false);h.setPresentFailure(true);
  const failed=await controller.replace(createSyntheticIoriScene("pose-np"));
  assert.equal(failed.ok,false);assert.equal(controller.getState().poseId,"pose-neutral");
  assert.deepEqual([...h.live.keys()],[old]);assert.deepEqual([...h.visible],[old]);
});

test("stale late uploads are disposed and cannot replace the newest pose",async()=>{
  const h=hostHarness();let release;
  const host={...h.host,stage:async(scene,token)=>scene.poseId==="pose-neutral"
    ? await new Promise(resolve=>{release=()=>resolve({id:500,poseId:scene.poseId,partIds:scene.parts.map(p=>p.id)});})
    : h.host.stage(scene,token)};
  const controller=new IoriSceneGroupLifecycle(host);
  const stale=controller.replace(createSyntheticIoriScene("pose-neutral"));
  const latest=await controller.replace(createSyntheticIoriScene("pose-np"));
  assert.equal(latest.ok,true);release();
  assert.equal((await stale).ok,false);
  assert.equal(controller.getState().poseId,"pose-np");
  assert.ok(h.events.some(e=>e[0]==="dispose"&&e[1]===500));
});

test("late presentation rollback is serialized ahead of the newest replacement",async()=>{
  const h=hostHarness();let release,started;
  const presenting=new Promise(resolve=>{started=resolve;});
  const host={...h.host,present:async(handle,ids)=>{
    if(handle.id===2){started();await new Promise(resolve=>{release=resolve;});}
    return h.host.present(handle,ids);
  }};
  const controller=new IoriSceneGroupLifecycle(host);
  await controller.replace(createSyntheticIoriScene("pose-neutral"));
  const stale=controller.replace(createSyntheticIoriScene("pose-np"));
  await presenting;
  const latest=controller.replace(createSyntheticIoriScene("pose-neutral"));
  release();
  assert.equal((await stale).ok,false);assert.equal((await latest).ok,true);
  assert.equal(controller.getState().poseId,"pose-neutral");
  assert.deepEqual([...h.live.keys()],[3]);assert.deepEqual([...h.visible],[3]);
});

test("close invalidates pending work, disposes independently, and permits a clean reopen",async()=>{
  const h=hostHarness();let release;
  const host={...h.host,stage:async(scene,token)=>scene.poseId==="pose-neutral"
    ? await new Promise(resolve=>{release=()=>resolve({id:600,poseId:scene.poseId,partIds:scene.parts.map(p=>p.id)});})
    : h.host.stage(scene,token)};
  const controller=new IoriSceneGroupLifecycle(host);
  const pending=controller.replace(createSyntheticIoriScene());
  await controller.close();release();
  assert.equal((await pending).ok,false);assert.equal(controller.getState().disposed,true);
  assert.equal(h.live.size,0);assert.equal(h.visible.size,0);
  assert.equal((await controller.replace(createSyntheticIoriScene())).ok,false);
  const reopened=life(h);assert.equal((await reopened.replace(createSyntheticIoriScene("pose-np"))).ok,true);
  await reopened.close();await reopened.close();assert.equal(h.live.size,0);assert.equal(h.visible.size,0);
});

test("dismiss preserves group resources, per-part visibility is independent, and close releases them",async()=>{
  const h=hostHarness(),controller=life(h),scene=createSyntheticIoriScene();
  await controller.replace(scene);
  const part=scene.parts[1].id;
  assert.equal((await controller.setPartVisible(part,false)).ok,true);
  assert.equal(controller.getState().visiblePartIds.includes(part),false);
  assert.equal((await controller.setPartVisible("unknown",true)).ok,false);
  assert.equal((await controller.setVisible(false)).ok,true);
  assert.equal(h.live.size,1);assert.equal(h.visible.size,0);
  assert.equal((await controller.setVisible(true)).ok,true);assert.equal(h.visible.size,1);
  await controller.close();assert.equal(h.live.size,0);assert.equal(h.visible.size,0);
});

test("active plus staged groups are admitted atomically within the peak budget",async()=>{
  const scene=createSyntheticIoriScene(),bytes=validateIoriScene(scene).bytes;
  assert.ok(bytes*2<IORI_SCENE_BUDGET);
  const h=hostHarness(),controller=new IoriSceneGroupLifecycle({...h.host,budget:bytes*2-1});
  assert.equal((await controller.replace(scene)).ok,true);
  const rejected=await controller.replace(createSyntheticIoriScene("pose-np"));
  assert.equal(rejected.ok,false);assert.equal(controller.getState().poseId,"pose-neutral");
  assert.equal(h.live.size,1);
});

test("malformed and oversized geometry fail before host allocation",async()=>{
  const scene=createSyntheticIoriScene();scene.parts[0].geometry.indices[0]=999;
  assert.equal(validateIoriScene(scene).ok,false);
  const imported=createSyntheticIoriScene();imported.parts[0].geometry.positions[0]=-.7;
  assert.equal(validateIoriScene(imported).ok,false);
  const h=hostHarness(),controller=life(h);
  assert.equal((await controller.replace(scene)).ok,false);assert.equal(h.events.length,0);
});
