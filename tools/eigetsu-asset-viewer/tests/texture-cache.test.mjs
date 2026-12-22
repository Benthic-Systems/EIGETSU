// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {TextureCache,textureCacheKey,TEXTURE_CACHE_VERSION,textureCache} from "../src/texture-cache.js";

const image = bytes => ({width:1,height:1,rgba:new Uint8ClampedArray(bytes)});
const descriptor = {offset:16,payload:80,packed:100,raw:64,kind:1,id:0x11111111,type:0x563bdef1,flags:0};

test("the cache stays within its byte budget and evicts the least recently used entry",()=>{
  const cache=new TextureCache(12);
  assert.equal(cache.set("a",image(4)),true);
  assert.equal(cache.set("b",image(4)),true);
  assert.equal(cache.set("c",image(4)),true);
  assert.equal(cache.bytes,12);
  assert.deepEqual(cache.get("a"),image(4)); // a becomes the most recent
  assert.equal(cache.set("d",image(4)),true);
  assert.equal(cache.entries.has("b"),false);
  // a was refreshed by the get above, so c is now the least recent.
  assert.deepEqual([...cache.entries.keys()],["c","a","d"]);
  assert.equal(cache.bytes,12);
  assert.equal(cache.stats().evictions,1);
  assert.equal(cache.get("b"),null);
});
test("the cache refuses entries it cannot bound",()=>{
  const cache=new TextureCache(8);
  assert.equal(cache.set("big",image(12)),false,"an entry larger than the budget is never cached");
  assert.equal(cache.set("",image(4)),false);
  assert.equal(cache.set("no-rgba",{width:1,height:1}),false);
  assert.equal(cache.set("a",image(4)),true);
  assert.equal(cache.set("a",image(8)),true,"replacing an entry updates the byte count");
  assert.equal(cache.bytes,8);
  assert.equal(cache.entries.size,1);
});
test("clearing the cache drops entries and bytes but keeps the counters",()=>{
  const cache=new TextureCache(16);
  cache.set("a",image(4));cache.get("a");cache.get("missing");
  cache.clear();
  assert.deepEqual(cache.stats(),{entries:0,bytes:0,maxBytes:16,hits:1,misses:1,evictions:0});
  assert.ok(textureCache instanceof TextureCache);
});
test("identity keys are stable metadata and never transient item IDs",()=>{
  const entry={path:"Game/data.fdata",name:"0x11111111.g1t",descriptor,size:100,lastModified:5};
  const first=textureCacheKey({folderName:"Game",entry,index:0,slice:0});
  assert.equal(first,textureCacheKey({folderName:"Game",entry:{...entry},index:0,slice:0}),"The same bytes give the same key");
  assert.ok(first.endsWith("|v"+TEXTURE_CACHE_VERSION));
  assert.notEqual(first,textureCacheKey({folderName:"Other",entry,index:0,slice:0}),"A different folder is a different key");
  assert.notEqual(first,textureCacheKey({folderName:"Game",entry:{...entry,path:"Game/other.fdata"},index:0,slice:0}));
  assert.notEqual(first,textureCacheKey({folderName:"Game",entry:{...entry,descriptor:{...descriptor,offset:17}},index:0,slice:0}));
  assert.notEqual(first,textureCacheKey({folderName:"Game",entry,index:1,slice:0}));
  assert.notEqual(first,textureCacheKey({folderName:"Game",entry,index:0,slice:1}));
  const loose=textureCacheKey({folderName:"Game",entry:{path:"Game/a.g1t",name:"a.g1t",size:10,lastModified:2},index:0,slice:0});
  assert.notEqual(loose,textureCacheKey({folderName:"Game",entry:{path:"Game/a.g1t",name:"a.g1t",size:11,lastModified:2},index:0,slice:0}));
  assert.match(textureCacheKey({folderName:"Game",item:{name:"a.g1t",size:10,sha256:"ab"},index:0,slice:0}),
    /nosource\|Game\|a\.g1t\|10\|ab/);
});
test("hash-less standalone textures with the same name and size do not collide",()=>{
  const first={name:"texture.g1t",size:10},second={name:"texture.g1t",size:10};
  const a=textureCacheKey({item:first,index:0,slice:0});
  const b=textureCacheKey({item:second,index:0,slice:0});
  assert.notEqual(a,b,"Distinct items get distinct identities");
  assert.equal(a,textureCacheKey({item:first,index:0,slice:0}),"The same item is stable");
  const cache=new TextureCache(64);
  cache.set(a,{rgba:new Uint8ClampedArray([1,0,0,255])});
  cache.set(b,{rgba:new Uint8ClampedArray([0,0,1,255])});
  assert.deepEqual([...cache.get(a).rgba],[1,0,0,255]);
  assert.deepEqual([...cache.get(b).rgba],[0,0,1,255]);
});
