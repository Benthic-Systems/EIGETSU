// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {folderSnapshot,readFolderSnapshot,folderPermission,collectFolderFiles,createFolderStore,matchesFolderSnapshot} from "../src/folder-store.js";

const entry={key:"archive-1",name:"0x12345678.g1m",ext:"g1m",path:"Game/data.fdata",fileId:"12345678"};
test("saved snapshots contain only bounded index metadata",()=>{
  const snapshot=folderSnapshot("Game",[{...entry,file:new Uint8Array([1]),descriptor:{payload:123}}],true);
  assert.deepEqual(snapshot,{version:1,name:"Game",complete:true,entries:[entry]});
  assert.deepEqual(readFolderSnapshot(snapshot),snapshot);
  assert.throws(()=>folderSnapshot("Game",[{...entry,ext:"exe"}]),/invalid metadata/);
  for(const bad of [null,{...snapshot,version:2},{...snapshot,complete:null},
    {...snapshot,entries:[{...entry,fileId:"bad"}]},{...snapshot,entries:[{...entry,path:""}]}]){
    assert.equal(readFolderSnapshot(bad),null);
  }
});
test("partial indexes retain their incomplete status",()=>{
  assert.equal(readFolderSnapshot(folderSnapshot("Game",[entry],false)).complete,false);
});
test("permission checks query on startup and request only when explicitly asked",async()=>{
  const calls=[];
  const handle={
    async queryPermission(options){calls.push(["query",options]);return "prompt";},
    async requestPermission(options){calls.push(["request",options]);return "granted";}
  };
  assert.equal(await folderPermission(handle),"prompt");
  assert.deepEqual(calls,[["query",{mode:"read"}]]);
  assert.equal(await folderPermission(handle,true),"granted");
  assert.deepEqual(calls[1],["request",{mode:"read"}]);
  assert.equal(await folderPermission({queryPermission(){throw Error("blocked");}}),"unavailable");
  assert.equal(await folderPermission(null),"unavailable");
});
function directory(name,entries){return {kind:"directory",name,async *entries(){yield* entries;}};}
function file(name){return {kind:"file",async getFile(){return {name};}};}
test("directory traversal retains relative paths and ignores unrelated files",async()=>{
  const root=directory("Game",[["readme.txt",file("readme.txt")],["data",directory("data",[
    ["a.fdata",file("a.fdata")],["b.G1M",file("b.G1M")]])],["c.g1t",file("c.g1t")]]);
  const result=await collectFolderFiles(root);
  assert.deepEqual(result.paths,["Game/data/a.fdata","Game/data/b.G1M","Game/c.g1t"]);
  assert.deepEqual(result.files.map(x=>x.name),["a.fdata","b.G1M","c.g1t"]);
  await assert.rejects(collectFolderFiles(root,{maxFiles:2}),/file limit/);
  await assert.rejects(collectFolderFiles(root,{maxDepth:0}),/nesting depth/);
  await assert.rejects(collectFolderFiles(root,{shouldContinue:()=>false}),/canceled/);
});
test("unavailable storage and inaccessible files fail without inventing a saved index",async()=>{
  const store=createFolderStore(null);
  await assert.rejects(store.load(),/unavailable/);
  await assert.rejects(store.save(folderSnapshot("Game",[entry],true),null,0),/unavailable/);
  await assert.rejects(store.clear(0),/unavailable/);
  const root=directory("Game",[["a.g1m",{kind:"file",async getFile(){throw Error("revoked");}}]]);
  await assert.rejects(collectFolderFiles(root),/revoked/);
});

test("unchanged indexes ignore session keys and order, preserving duplicate counts",()=>{
  const second={...entry,key:"second",name:"other.g1m"};
  const snapshot=folderSnapshot("Game",[entry,second,entry],true);
  assert.equal(matchesFolderSnapshot(snapshot,"Game",[
    {...second,key:"new-1"},{...entry,key:"new-2"},{...entry,key:"new-3"}
  ],true),true);
  assert.equal(matchesFolderSnapshot(snapshot,"Game",[entry,second,second],true),false);
  assert.equal(matchesFolderSnapshot(snapshot,"Game",[entry,second,entry],false),false);
  assert.equal(matchesFolderSnapshot(snapshot,"Other",[entry,second,entry],true),false);
});
