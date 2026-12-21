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

test("folder traversal includes motion containers and ignores unrelated files",async()=>{
  const root=directory("Game",[["a.G1A",file("a.G1A")],["b.g2a",file("b.g2a")],["c.exe",file("c.exe")]]);
  const result=await collectFolderFiles(root);
  assert.deepEqual(result.paths,["Game/a.G1A","Game/b.g2a"]);
  assert.deepEqual(result.files.map(x=>x.name),["a.G1A","b.g2a"]);
});

test("folder traversal and saved indexes include loose G1S shader sets",async()=>{
  const root=directory("Game",[["shaders",directory("shaders",[["a.G1S",file("a.G1S")]])],
    ["b.g1s.bak",file("b.g1s.bak")]]);
  const result=await collectFolderFiles(root);
  assert.deepEqual(result.paths,["Game/shaders/a.G1S"]);
  assert.deepEqual(result.files.map(x=>x.name),["a.G1S"]);
  const shader={key:"shader-1",name:"a.G1S",ext:"g1s",path:result.paths[0],fileId:null};
  const snapshot=folderSnapshot("Game",[shader],true);
  assert.deepEqual(readFolderSnapshot(snapshot).entries,[shader]);
  assert.equal(matchesFolderSnapshot(snapshot,"Game",[{...shader,key:"new"}],true),true);
});

test("folder traversal and saved indexes include loose G1E effects",async()=>{
  const root=directory("Game",[["effects",directory("effects",[["a.G1E",file("a.G1E")]])],
    ["b.g1e.bak",file("b.g1e.bak")]]);
  const result=await collectFolderFiles(root);
  assert.deepEqual(result.paths,["Game/effects/a.G1E"]);
  assert.deepEqual(result.files.map(x=>x.name),["a.G1E"]);
  const effect={key:"effect-1",name:"a.G1E",ext:"g1e",path:result.paths[0],fileId:null};
  const snapshot=folderSnapshot("Game",[effect],true);
  assert.deepEqual(readFolderSnapshot(snapshot).entries,[effect]);
  assert.equal(matchesFolderSnapshot(snapshot,"Game",[{...effect,key:"new"}],true),true);
});

test("folder traversal and saved indexes include loose KTS slot tables",async()=>{
  const root=directory("Game",[["textures",directory("textures",[["a.KTS",file("a.KTS")]])],
    ["b.kts.bak",file("b.kts.bak")]]);
  const result=await collectFolderFiles(root);
  assert.deepEqual(result.paths,["Game/textures/a.KTS"]);
  assert.deepEqual(result.files.map(x=>x.name),["a.KTS"]);
  const slots={key:"slots-1",name:"a.KTS",ext:"kts",path:result.paths[0],fileId:null};
  const snapshot=folderSnapshot("Game",[slots],true);
  assert.deepEqual(readFolderSnapshot(snapshot).entries,[slots]);
  assert.equal(matchesFolderSnapshot(snapshot,"Game",[{...slots,key:"new"}],true),true);
});
test("folder traversal and saved indexes include loose GRP, SWG and G1EM files",async()=>{
  const root=directory("Game",[["bundles",directory("bundles",[["a.GRP",file("a.GRP")],
    ["b.SWG",file("b.SWG")],["c.g1em",file("c.g1em")]])]]);
  const result=await collectFolderFiles(root);
  assert.deepEqual(result.paths,["Game/bundles/a.GRP","Game/bundles/b.SWG","Game/bundles/c.g1em"]);
  const entries=result.files.map((f,i)=>({key:"listing-"+i,name:f.name,
    ext:f.name.split(".").pop().toLowerCase(),path:result.paths[i],fileId:null}));
});
test("folder traversal and saved indexes include loose RIGBIN, KIDS and KTF2 files",async()=>{
  const root=directory("Game",[["rigs",directory("rigs",[["a.RIGBIN",file("a.RIGBIN")],
    ["b.kidsrender",file("b.kidsrender")],["c.KIDSTASK",file("c.KIDSTASK")],["d.5b2970fc",file("d.5b2970fc")]])]]);
  const result=await collectFolderFiles(root);
  assert.deepEqual(result.paths,["Game/rigs/a.RIGBIN","Game/rigs/b.kidsrender","Game/rigs/c.KIDSTASK","Game/rigs/d.5b2970fc"]);
  const entries=result.files.map((f,i)=>({key:"unviewed-"+i,name:f.name,
    ext:f.name.split(".").pop().toLowerCase(),path:result.paths[i],fileId:null}));
  const snapshot=folderSnapshot("Game",entries,true);
  assert.deepEqual(readFolderSnapshot(snapshot).entries,entries);
});
test("folder traversal and saved indexes include loose G1MX, G1P, G1COX and KSCL files",async()=>{
  const root=directory("Game",[["breakables",directory("breakables",[["a.G1MX",file("a.G1MX")],
    ["b.G1P",file("b.G1P")],["c.g1cox",file("c.g1cox")],["d.KSCL",file("d.KSCL")]])]]);
  const result=await collectFolderFiles(root);
  assert.deepEqual(result.paths,["Game/breakables/a.G1MX","Game/breakables/b.G1P","Game/breakables/c.g1cox","Game/breakables/d.KSCL"]);
  const entries=result.files.map((f,i)=>({key:"breakable-"+i,name:f.name,
    ext:f.name.split(".").pop().toLowerCase(),path:result.paths[i],fileId:null}));
  const snapshot=folderSnapshot("Game",entries,true);
  assert.deepEqual(readFolderSnapshot(snapshot).entries,entries);
});

test("version-1 snapshots accept motion entries and older indexes still load",()=>{
  const motion={key:"motion-1",name:"0x12345678.g1a",ext:"g1a",path:"Game/motion",fileId:null};
  const second={key:"motion-2",name:"clip.g2a",ext:"g2a",path:"Game/motion",fileId:null};
  const snapshot=folderSnapshot("Game",[entry,motion,second],true);
  assert.equal(snapshot.version,1);
  assert.deepEqual(readFolderSnapshot(snapshot),snapshot);
  assert.equal(matchesFolderSnapshot(snapshot,"Game",
    [{...entry,key:"new-1"},{...motion,key:"new-2"},{...second,key:"new-3"}],true),true);
  // A version-1 snapshot written before motions were indexed still reads.
  const legacy={version:1,name:"Game",complete:true,entries:[{...entry}]};
  assert.deepEqual(readFolderSnapshot(legacy),legacy);
});

test("saved indexes keep bounded movie metadata for .bin movies",()=>{
  const movie={container:"webm",playable:true,durationSeconds:12.345,width:1920,height:1080,
    codecId:"V_VP9",trackCount:1,videoTrackCount:1,audioTrackCount:0};
  const bin={key:"movie-1",name:"4bce0ba6.bin",ext:"bin",path:"Game/ebc8c781/4bce0ba6.bin",fileId:"4bce0ba6",movie};
  const snapshot=folderSnapshot("Game",[entry,bin],true);
  assert.deepEqual(readFolderSnapshot(snapshot),snapshot);
  assert.deepEqual(readFolderSnapshot(snapshot).entries.find(e=>e.ext==="bin").movie,movie);
  // A .bin entry must carry a movie descriptor, and other extensions must not.
  assert.equal(readFolderSnapshot({...snapshot,entries:[{...bin,movie:undefined}]}),null);
  assert.equal(readFolderSnapshot({...snapshot,entries:[{...bin,movie:{container:"exe"}}]}),null);
  assert.equal(readFolderSnapshot({...snapshot,entries:[{...entry,movie}]}),null);
});
test("folder traversal includes .bin files for movie classification",async()=>{
  const root=directory("Game",[["ebc8c781",directory("ebc8c781",[["4bce0ba6.bin",file("4bce0ba6.bin")]])],
    ["readme.txt",file("readme.txt")]]);
  const result=await collectFolderFiles(root);
  assert.deepEqual(result.paths,["Game/ebc8c781/4bce0ba6.bin"]);
});
test("TEXINFO survives folder index serialization",()=>{
  const e={...entry,name:"atlas.TEXINFO",ext:"texinfo"};
  const snapshot=folderSnapshot("Game",[e],true);
  assert.deepEqual(readFolderSnapshot(snapshot).entries,[e]);
});
test("folder traversal and saved indexes include MTL files",async()=>{
  const root=directory("Game",[["a.MTL",file("a.MTL")]]);
  const result=await collectFolderFiles(root);
  assert.deepEqual(result.paths,["Game/a.MTL"]);
  const entry={key:"mtl-1",name:"a.MTL",ext:"mtl",path:"Game/a.MTL",fileId:null};
  const snapshot=folderSnapshot("Game",[entry],true);
  assert.deepEqual(readFolderSnapshot(snapshot).entries,[entry]);
});

test("folder traversal and saved indexes include SID bind tables",async()=>{
  const root=directory("Game",[["a.133d2c3b",file("a.133d2c3b")]]);
  const result=await collectFolderFiles(root);
  assert.deepEqual(result.paths,["Game/a.133d2c3b"]);
  const entry={key:"sid-1",name:"a.133d2c3b",ext:"133d2c3b",path:"Game/a.133d2c3b",fileId:null};
  assert.deepEqual(readFolderSnapshot(folderSnapshot("Game",[entry],true)).entries,[entry]);
});
test("folder traversal indexes sound banks and filters unrelated generic containers",async()=>{
  const raw=Buffer.alloc(76);raw.write("IDRK");raw.write("TSRS",56);raw.write("KTSR",72);
  const generic=(name,bytes)=>({kind:"file",async getFile(){return {name,
    slice:(a,b)=>new Blob([bytes.subarray(a,b)])};}});
  const root=directory("Game",[["a.KTSR",file("a.KTSR")],["b.srsa",file("b.srsa")],
    ["c.sgcbin",file("c.sgcbin")],["d.file",generic("d.file",raw)],
    ["other.file",generic("other.file",Buffer.alloc(76))]]);
  const result=await collectFolderFiles(root);
  assert.deepEqual(result.paths,["Game/a.KTSR","Game/b.srsa","Game/c.sgcbin","Game/d.file"]);
  const entries=["ktsr","srsa","sgcbin","file"].map((ext,i)=>({key:String(i),name:"a."+ext,ext,path:"Game",fileId:null}));
  assert.deepEqual(readFolderSnapshot(folderSnapshot("Game",entries,true)).entries,entries);
});
