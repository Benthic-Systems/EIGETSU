// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {createThumbnailManager,createBrowserThumbnailEncoder,ThumbnailCache,thumbnailKey,
  downsampleRGBA,peekTextureCache,THUMBNAIL_SIZE,THUMBNAIL_CONCURRENCY,THUMBNAIL_MAX_BYTES} from "../src/texture-thumbnails.js";
import {SpeculationContexts,SpeculationScheduler} from "../src/speculation.js";
import {textureCache,textureCacheKey} from "../src/texture-cache.js";

const image = (w=8,h=8,color=[120,60,30,255]) => ({width:w,height:h,
  rgba:new Uint8ClampedArray(w*h*4).fill(0).map((_,i)=>color[i%4])});
const fakeEncode = rgba => "data:image/png;base64," + Buffer.from(rgba).toString("base64");
const harness = ({decodeCalls=0, maxDecode=0, cacheBytes=THUMBNAIL_MAX_BYTES, enabled=()=>true, yieldFn=()=>new Promise(r=>setImmediate(r))}={}) => {
  const contexts = new SpeculationContexts();
  const scheduler = new SpeculationScheduler({contexts, limit:THUMBNAIL_CONCURRENCY});
  let decodes = 0, activeDecodes = 0, peakDecodes = 0;
  const cache = new ThumbnailCache(cacheBytes);
  const manager = createThumbnailManager({
    cache, scheduler, contexts, enabled, yieldFn, size:THUMBNAIL_SIZE,
    encode:fakeEncode,
    decode:async () => {
      decodes++; activeDecodes++; peakDecodes = Math.max(peakDecodes, activeDecodes);
      if (maxDecode) await new Promise(r=>setTimeout(r,maxDecode));
      activeDecodes--;
      return image();
    }
  });
  return {manager, cache, scheduler, contexts,
    stats:()=>({...manager.stats(), decodes, peakDecodes})};
};

test("thumbnails are generated only on explicit request, then cached by stable key",async()=>{
  const h=harness();
  const key=textureCacheKey({folderName:"game",item:{name:"0x1234.g1t",size:9},index:0,slice:0});
  assert.equal(h.stats().generated,0,"no thumbnail before request");
  assert.equal(h.stats().decodes,0,"no decode before request");
  const first=await h.manager.request(key,{item:{name:"0x1234.g1t",size:9}});
  assert.ok(first.startsWith("data:image/png;base64,"));
  assert.equal(h.stats().generated,1);
  assert.equal(h.stats().decodes,1);
  const second=await h.manager.request(key,{item:{name:"0x1234.g1t",size:9}});
  assert.equal(second,first,"cache hit returns the same thumbnail");
  assert.equal(h.stats().decodes,1,"cache hit does not decode again");
  assert.equal(thumbnailKey(key),key+"|thumb"+THUMBNAIL_SIZE+"|v1");
});

test("concurrency is bounded by 2 and the cache never exceeds its byte budget",async()=>{
  const budget=66000;
  const h=harness({maxDecode:8,cacheBytes:budget});
  const items=Array.from({length:10},(_,i)=>({name:"tex-"+i,size:i+1}));
  const keys=items.map(item=>textureCacheKey({folderName:"game",item}));
  await Promise.all(keys.map((key,i)=>h.manager.request(key,{item:items[i]})));
  assert.ok(h.stats().peakActive<=THUMBNAIL_CONCURRENCY,"bounded active thumbnails: "+h.stats().peakActive);
  assert.ok(h.stats().peakDecodes<=THUMBNAIL_CONCURRENCY,"bounded concurrent decodes: "+h.stats().peakDecodes);
  assert.equal(h.stats().generated,10);
  assert.ok(h.cache.stats().bytes<=budget,"cache bytes within budget: "+h.cache.stats().bytes);
  assert.ok(h.cache.stats().entries<10,"LRU evicted old entries");
  assert.ok(h.cache.stats().evictions>0);
});

test("cancel drops queued and in-flight work on rapid model switching",async()=>{
  const h=harness({maxDecode:10});
  const items=Array.from({length:8},(_,i)=>({name:"m1-"+i,size:i+1}));
  const keys=items.map(item=>textureCacheKey({folderName:"game",item}));
  const pending=keys.map((key,i)=>h.manager.request(key,{item:items[i]}));
  await new Promise(r=>setImmediate(r));
  h.manager.cancel();
  const results=await Promise.all(pending);
  assert.ok(results.every(value=>value===null),"no obsolete thumbnail commits");
  const generatedAfterCancel=h.stats().generated;
  const nextKey=textureCacheKey({folderName:"game",item:{name:"m2",size:1}});
  assert.ok(await h.manager.request(nextKey,{item:{name:"m2",size:1}}),"new model still works");
  assert.equal(h.stats().generated,generatedAfterCancel+1);
});

test("disable option generates nothing and skips requests",async()=>{
  let enabled=true;
  const h=harness({enabled:()=>enabled});
  const key=textureCacheKey({folderName:"game",item:{name:"tex",size:1}});
  enabled=false;
  assert.equal(await h.manager.request(key,{item:{name:"tex",size:1}}),null);
  assert.equal(h.stats().decodes,0,"disabled generates no decode");
  assert.equal(h.stats().skipped,1);
  enabled=true;
  assert.ok(await h.manager.request(key,{item:{name:"tex",size:1}}));
  assert.equal(h.stats().generated,1);
});

test("thumbnails stay in memory only and never use storage",async()=>{
  const writes=[];
  const priorLocal=Object.getOwnPropertyDescriptor(globalThis,"localStorage");
  const priorIDB=Object.getOwnPropertyDescriptor(globalThis,"indexedDB");
  Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{setItem:(k,v)=>writes.push([k,v])}});
  Object.defineProperty(globalThis,"indexedDB",{configurable:true,value:{open:()=>{throw new Error("indexedDB.open called");}}});
  try{
    const h=harness();
    const key=textureCacheKey({folderName:"game",item:{name:"tex",size:1}});
    const value=await h.manager.request(key,{item:{name:"tex",size:1}});
    assert.ok(value.startsWith("data:image/"));
    assert.deepEqual(writes,[],"no storage writes");
  }finally{
    if(priorLocal)Object.defineProperty(globalThis,"localStorage",priorLocal);else delete globalThis.localStorage;
    if(priorIDB)Object.defineProperty(globalThis,"indexedDB",priorIDB);else delete globalThis.indexedDB;
  }
});

test("downsample, peekTextureCache isolation and browser encoder availability",()=>{
  const src=image(4,4,[10,20,30,255]);
  const small=downsampleRGBA(src,2);
  assert.equal(small.length,2*2*4);
  assert.deepEqual([...small.slice(0,4)],[10,20,30,255]);
  assert.equal(downsampleRGBA({width:0,height:0,rgba:src.rgba},2),null);
  const key=textureCacheKey({folderName:"f",item:{name:"a",size:1}});
  assert.equal(peekTextureCache(key),null);
  textureCache.set(key,src);
  assert.equal(peekTextureCache(key),src);
  const before=textureCache.stats();
  peekTextureCache(key);
  assert.deepEqual(textureCache.stats(),before,"peek does not alter cache counters");
  textureCache.clear();
  assert.equal(typeof createBrowserThumbnailEncoder(),"function");
});
