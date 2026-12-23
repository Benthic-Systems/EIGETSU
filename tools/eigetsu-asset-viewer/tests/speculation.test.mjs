// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {SpeculationContexts,SpeculationScheduler,SPECULATION_BYTES} from "../src/speculation.js";

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

test("units start in priority order and run bounded",async()=>{
  const scheduler=new SpeculationScheduler({limit:1});
  const order=[];let active=0,peak=0;
  const unit=name=>async()=>{
    order.push("start "+name);active++;peak=Math.max(peak,active);
    await settle();
    active--;order.push("end "+name);
  };
  // Occupy the only slot so the next three are queued together.
  let release;
  const blocker=scheduler.schedule(()=>new Promise(resolve=>{release=resolve;}),{priority:"foreground"});
  const low=scheduler.schedule(unit("idle"),{priority:"idle"});
  const high=scheduler.schedule(unit("foreground"),{priority:"foreground"});
  const mid=scheduler.schedule(unit("interactive"),{priority:"interactive"});
  await settle();
  release();
  await Promise.all([blocker,low,high,mid]);
  assert.deepEqual(order,["start foreground","end foreground","start interactive","end interactive","start idle","end idle"]);
  assert.equal(peak,1,"never more than the limit run at once");
  assert.equal(scheduler.stats().peakActive,1);
});

test("a foreground epoch bump aborts a running speculative unit after its await",async()=>{
  const contexts=new SpeculationContexts();
  const scheduler=new SpeculationScheduler({contexts,limit:1});
  let release,committed=false;
  const running=scheduler.schedule(async valid=>{
    await new Promise(resolve=>{release=resolve;});
    if(valid())committed=true;
    return "done";
  },{priority:"idle"});
  const queued=scheduler.schedule(async()=>"queued",{priority:"idle"});
  await settle();
  contexts.bumpForeground();
  release();
  assert.equal(await running,undefined,"the aborted result is discarded");
  assert.equal(committed,false,"the unit does not commit after the epoch changed");
  assert.equal(await queued,undefined,"a queued unit never starts");
  assert.equal(scheduler.stats().aborted,2);
});

test("a foreground-priority unit ignores the foreground epoch",async()=>{
  const contexts=new SpeculationContexts();
  const scheduler=new SpeculationScheduler({contexts,limit:1});
  const unit=scheduler.schedule(async valid=>{
    contexts.bumpForeground();
    await settle();
    return valid()?"kept":"aborted";
  },{priority:"foreground"});
  assert.equal(await unit,"kept");
});

test("folder and scope changes abort units",async()=>{
  const contexts=new SpeculationContexts();
  const scheduler=new SpeculationScheduler({contexts,limit:1});
  const folder=scheduler.schedule(async()=>"folder",{priority:"foreground"});
  contexts.bumpFolder();
  assert.equal(await folder,undefined);
  const scope=scheduler.schedule(async()=>"scope",{priority:"foreground"});
  contexts.bumpScope();
  assert.equal(await scope,undefined);
});

test("an idle warm-up queued behind a linking run is aborted by its scope bump",async()=>{
  const contexts=new SpeculationContexts();
  const scheduler=new SpeculationScheduler({contexts,limit:1});
  let release,started=false;
  const blocker=scheduler.schedule(()=>new Promise(resolve=>{release=resolve;}),{priority:"foreground"});
  const warm=scheduler.schedule(async valid=>{started=true;return valid()?"warm":"aborted";},{priority:"idle"});
  await settle();
  contexts.bumpScope(); // a model open starts a linking run
  release();
  await blocker;
  assert.equal(await warm,undefined);
  assert.equal(started,false,"the warm-up never starts after the linking run began");
});
test("the byte sub-cap reserves in-flight work",async()=>{
  const scheduler=new SpeculationScheduler({limit:4,maxBytes:10});
  const releases=[];
  const unit=async()=>new Promise(resolve=>releases.push(resolve));
  const first=scheduler.schedule(unit,{priority:"foreground",bytes:6});
  const second=scheduler.schedule(unit,{priority:"foreground",bytes:6});
  const third=scheduler.schedule(unit,{priority:"foreground",bytes:4});
  await settle();
  assert.equal(scheduler.stats().active,2,"only units that fit the sub-cap start");
  assert.equal(scheduler.stats().bytes,10);
  assert.equal(scheduler.stats().queued,1);
  releases.shift()();
  await settle();
  assert.equal(scheduler.stats().active,2,"the reserved slot is reused by the waiting unit");
  assert.equal(scheduler.stats().queued,0);
  releases.shift()();releases.shift()();
  await Promise.all([first,second,third]);
  assert.equal(scheduler.stats().peakBytes,10);
  assert.ok(SPECULATION_BYTES<=128*1024*1024,"the sub-cap stays under the linked-texture budget");
});