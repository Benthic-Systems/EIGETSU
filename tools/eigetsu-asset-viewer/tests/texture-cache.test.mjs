// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {TextureCache,textureCacheKey,folderEntryIdentity,TEXTURE_CACHE_VERSION,textureCache} from "../src/texture-cache.js";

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
test("linked texture keys are stable across re-opens and never cross folders",()=>{
  const entry={path:"Game/data.fdata",name:"0x11111111.g1t",descriptor,size:100,lastModified:5};
  const sourceKey=folderEntryIdentity(entry);
  const first={fileId:"11111111",name:entry.name,sourceKey};
  const reopened={...first};
  assert.equal(textureCacheKey({folderName:"Game",item:first,index:0,slice:0}),
    textureCacheKey({folderName:"Game",item:reopened,index:0,slice:0}),
    "A new item object for the same source keeps the key");
  assert.notEqual(textureCacheKey({folderName:"Game",item:first,index:0,slice:0}),
    textureCacheKey({folderName:"Other",item:first,index:0,slice:0}),
    "The folder is always part of the key");
  assert.notEqual(textureCacheKey({folderName:"Game",entry,index:0,slice:0}),
    textureCacheKey({folderName:"Copy of Game",entry,index:0,slice:0}),
    "The same path and name in another folder do not collide");
  assert.equal(textureCacheKey({folderName:"Game",entry,index:0,slice:0}),
    textureCacheKey({folderName:"Game",item:{...first,sourceKey:folderEntryIdentity({...entry})},index:0,slice:0}),
    "Linked items and their folder entry share one identity");
});
test("a changed descriptor or loose fingerprint is a different source",()=>{
  const entry={path:"Game/data.fdata",name:"0x11111111.g1t",descriptor,size:100,lastModified:5};
  const key=folderEntryIdentity(entry);
  assert.notEqual(key,folderEntryIdentity({...entry,descriptor:{...descriptor,offset:17}}));
  assert.notEqual(key,folderEntryIdentity({...entry,path:"Game/other.fdata"}));
  const loose={path:"Game/a.g1t",name:"a.g1t",size:10,lastModified:2};
  assert.notEqual(folderEntryIdentity(loose),folderEntryIdentity({...loose,size:11}));
  assert.notEqual(folderEntryIdentity(loose),folderEntryIdentity({...loose,lastModified:3}));
});
test("A-B-A hits the decoded cache instead of decoding again",()=>{
  const cache=new TextureCache(1024);
  const source=fileId=>textureCacheKey({folderName:"Game",
    item:{fileId,name:"0x"+fileId+".g1t",sourceKey:"data.fdata|0x"+fileId+".g1t|16:80:64:1:2"},index:0,slice:0});
  const keyA=source("11111111"),keyB=source("22222222");
  let decodes=0;
  const lookup=key=>{
    const hit=cache.get(key);
    if(hit)return hit;
    decodes++;
    const value=image(4);
    cache.set(key,value);
    return value;
  };
  lookup(keyA);lookup(keyB);lookup(keyA);
  assert.equal(decodes,2,"A is decoded once and hit again after B");
  assert.equal(cache.stats().hits,1);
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
