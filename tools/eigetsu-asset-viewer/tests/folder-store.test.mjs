// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {folderSnapshot,readFolderSnapshot,folderPermission,collectFolderFiles,createFolderStore,matchesFolderSnapshot,planFolderReuse,readSessionRecord,
  sameArchiveFingerprints,sameLooseDatabases,sameDatabaseOrder} from "../src/folder-store.js";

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

// A saved descriptor is only the entry's byte range; it is re-checked against
// the archive when opened, and never carries payload bytes.
const descriptor={offset:16,payload:80,packed:100,raw:64,kind:1,id:0x12345678,type:0x563bdef1,flags:0};
const archiveEntry={...entry,key:"archive-1",path:"Game/data.fdata",descriptor};
const looseEntry={key:"loose-1",name:"sample.g1m",ext:"g1m",path:"Game/sample.g1m",fileId:null,size:10,lastModified:1000};
test("version 2 snapshots round-trip descriptors and archive fingerprints",()=>{
  const archives=[{path:"Game/data.fdata",size:1000,lastModified:2000}];
  const snapshot=folderSnapshot("Game",[archiveEntry,looseEntry],true,archives);
  assert.equal(snapshot.version,2);
  assert.deepEqual(readFolderSnapshot(snapshot),snapshot);
  // Version 1 indexes keep their original shape and still load.
  const legacy=folderSnapshot("Game",[entry],true);
  assert.equal(legacy.version,1);
  assert.deepEqual(readFolderSnapshot(legacy),legacy);
  assert.equal(readFolderSnapshot({...snapshot,archives:undefined}),null);
  for(const bad of [
    {...snapshot,entries:[{...archiveEntry,descriptor:{...descriptor,offset:-1}}]},
    {...snapshot,entries:[{...archiveEntry,descriptor:{...descriptor,flags:2**32}}]},
    {...snapshot,entries:[{...archiveEntry,descriptor:{...descriptor,payload:8}}]},
    {...snapshot,entries:[{...looseEntry,size:-1}]},
    {...snapshot,entries:[{...looseEntry,lastModified:NaN}]},
    {...snapshot,archives:[{path:"Game/data.fdata",size:-1,lastModified:1}]},
    {...snapshot,archives:[{path:"",size:1,lastModified:1}]}
  ]) assert.equal(readFolderSnapshot(bad),null);
});
function listingFile(name,size,lastModified){return {name,size,lastModified};}
function listing(name,pairs){
  return {name,files:pairs.map(([file])=>file),paths:pairs.map(([,path])=>path)};
}
test("version 3 snapshots round-trip database entries and older versions still read",()=>{
  const database={key:"db-1",name:"0x22222222.ktid",ext:"ktid",path:"Game/data.fdata",fileId:"22222222",
    descriptor:{...descriptor,id:0x22222222,type:0x8e39aa37}};
  const archives=[{path:"Game/data.fdata",size:1000,lastModified:2000}];
  const snapshot=folderSnapshot("Game",[archiveEntry],[ ],[...archives],[database]);
  assert.equal(snapshot.version,3);
  const read=readFolderSnapshot(snapshot);
  assert.deepEqual(read.databases,[database]);
  assert.deepEqual(read.entries,[archiveEntry]);
  assert.deepEqual(read.archives,archives);
  // A version 2 snapshot reads with no databases field, as before.
  const v2=folderSnapshot("Game",[archiveEntry],true,archives);
  assert.equal(v2.version,2);
  assert.equal("databases" in readFolderSnapshot(v2),false);
  // The version 1 shape is unchanged.
  const v1=folderSnapshot("Game",[entry],true);
  assert.equal(v1.version,1);
  assert.deepEqual(readFolderSnapshot(v1),v1);
  // Databases must be well-formed ktid/kidsobjdb entries.
  for(const bad of [
    {...snapshot,databases:[{...database,ext:"g1m"}]},
    {...snapshot,databases:[{...database,descriptor:{...database.descriptor,flags:2**32}}]},
    {...snapshot,databases:undefined},
    {...snapshot,archives:undefined}
  ]) assert.equal(readFolderSnapshot(bad),null);
  assert.throws(()=>folderSnapshot("Game",[archiveEntry],[],null,[database]),/invalid to remember/);
});
test("incremental reuse keeps unchanged archives and loose entries",()=>{
  const saved=folderSnapshot("Game",[archiveEntry,looseEntry],true,[
    {path:"Game/data.fdata",size:1000,lastModified:2000}
  ]);
  const unchanged=planFolderReuse(saved,listing("Game",[
    [listingFile("data.fdata",1000,2000),"Game/data.fdata"],
    [listingFile("sample.g1m",10,1000),"Game/sample.g1m"]
  ]));
  assert.equal(unchanged.reusedArchives,1);
  assert.deepEqual(unchanged.newArchives,[]);
  assert.deepEqual(unchanged.reusedArchiveEntries.map(e=>e.key),["archive-1"]);
  assert.deepEqual(unchanged.reusedLoose.map(x=>x.entry.key),["loose-1"]);
  assert.deepEqual(unchanged.newLoose,[]);
  assert.equal(unchanged.dropped,0);
});
test("incremental reuse re-indexes changed and new archives and drops removed ones",()=>{
  const saved=folderSnapshot("Game",[archiveEntry,looseEntry],true,[
    {path:"Game/data.fdata",size:1000,lastModified:2000}
  ]);
  const changed=planFolderReuse(saved,listing("Game",[
    [listingFile("data.fdata",1001,2000),"Game/data.fdata"]
  ]));
  assert.equal(changed.reusedArchives,0);
  assert.deepEqual(changed.newArchives.map(x=>[x.path,x.index]),[["Game/data.fdata",0]]);
  assert.deepEqual(changed.reusedArchiveEntries,[]);
  assert.equal(changed.dropped,2,"The changed archive and removed loose file are not reused");
  const added=planFolderReuse(saved,listing("Game",[
    [listingFile("data.fdata",1000,2000),"Game/data.fdata"],
    [listingFile("extra.fdata",5,6),"Game/extra.fdata"],
    [listingFile("sample.g1m",10,1000),"Game/sample.g1m"]
  ]));
  assert.deepEqual(added.newArchives.map(x=>[x.path,x.index]),[["Game/extra.fdata",1]]);
  assert.equal(added.reusedArchives,1);
  assert.equal(added.dropped,0);
  const removed=planFolderReuse(saved,listing("Game",[[listingFile("sample.g1m",10,1000),"Game/sample.g1m"]]));
  assert.equal(removed.removedArchives,1,"A saved archive missing from the listing is reported");
  assert.equal(removed.reusedArchives,0);
});
test("incremental reuse falls back on identity mismatch, version 1 and partial indexes",()=>{
  const pairs=[[listingFile("data.fdata",1000,2000),"Game/data.fdata"]];
  const saved=folderSnapshot("Game",[archiveEntry],true,[{path:"Game/data.fdata",size:1000,lastModified:2000}]);
  assert.equal(planFolderReuse(saved,listing("Other",pairs)),null,"A different folder name is not trusted");
  const legacy=folderSnapshot("Game",[entry],true);
  assert.equal(planFolderReuse(legacy,listing("Game",pairs)),null,"Version 1 snapshots have no fingerprints");
  const partial=folderSnapshot("Game",[archiveEntry],false,[{path:"Game/data.fdata",size:1000,lastModified:2000}]);
  assert.equal(planFolderReuse(partial,listing("Game",pairs)),null,"A partial index cannot be verified");
  assert.equal(planFolderReuse(saved,{name:"Game",files:[],paths:[]}).dropped,1,"An empty listing drops every saved entry");
});
test("incremental reuse keeps database entries of unchanged archives",()=>{
  const database={key:"db-1",name:"0x22222222.ktid",ext:"ktid",path:"Game/data.fdata",fileId:"22222222",
    descriptor:{...descriptor,id:0x22222222,type:0x8e39aa37}};
  const saved=folderSnapshot("Game",[archiveEntry],true,[{path:"Game/data.fdata",size:1000,lastModified:2000}],[database]);
  const unchanged=planFolderReuse(saved,listing("Game",[[listingFile("data.fdata",1000,2000),"Game/data.fdata"]]));
  assert.deepEqual(unchanged.reusedDatabaseEntries.map(e=>e.key),["db-1"]);
  assert.equal(unchanged.droppedDatabases,0);
  assert.equal(unchanged.reusedArchives,1);
  const changed=planFolderReuse(saved,listing("Game",[[listingFile("data.fdata",1001,2000),"Game/data.fdata"]]));
  assert.deepEqual(changed.reusedDatabaseEntries,[]);
  assert.equal(changed.droppedDatabases,1);
  const removed=planFolderReuse(saved,listing("Game",[]));
  assert.equal(removed.removedArchives,1);
  assert.equal(removed.droppedDatabases,1);
});
test("unchanged indexes compare saved databases",()=>{
  const database={key:"db-1",name:"0x22222222.ktid",ext:"ktid",path:"Game/data.fdata",fileId:"22222222",descriptor};
  const snapshot=folderSnapshot("Game",[archiveEntry],true,[{path:"Game/data.fdata",size:1000,lastModified:2000}],[database]);
  const archives=[{path:"Game/data.fdata",size:1000,lastModified:2000}];
  assert.equal(matchesFolderSnapshot(snapshot,"Game",[archiveEntry],true,archives,[{...database,key:"new"}]),true);
  assert.equal(matchesFolderSnapshot(snapshot,"Game",[archiveEntry],true,archives,[]),false);
  assert.equal(matchesFolderSnapshot(snapshot,"Game",[archiveEntry],true,archives),false,"Missing databases are not assumed unchanged");
  assert.equal(matchesFolderSnapshot(snapshot,"Game",[archiveEntry],true,archives,[{...database,name:"other.ktid"}]),false);
});
test("version 2 snapshots keep movie metadata beside fingerprints",()=>{
  const movie={container:"webm",playable:true,durationSeconds:12.345,width:1920,height:1080,
    codecId:"V_VP9",trackCount:1,videoTrackCount:1,audioTrackCount:0};
  const bin={key:"movie-1",name:"4bce0ba6.bin",ext:"bin",path:"Game/movies/4bce0ba6.bin",fileId:"4bce0ba6",
    movie,size:362000000,lastModified:1700000000000};
  const snapshot=folderSnapshot("Game",[bin,archiveEntry],true,[{path:"Game/data.fdata",size:1000,lastModified:2000}]);
  assert.equal(snapshot.version,2);
  const read=readFolderSnapshot(snapshot);
  assert.deepEqual(read.entries.find(e=>e.ext==="bin").movie,movie);
  assert.equal(read.entries.find(e=>e.ext==="bin").size,362000000);
  // A version 1 movie snapshot still reads and keeps its metadata.
  const legacy=folderSnapshot("Game",[bin],true);
  assert.equal(legacy.version,1);
  assert.deepEqual(readFolderSnapshot(legacy).entries[0].movie,movie);
});
test("session records are validated and keep only bounded metadata",()=>{
  const record={version:1,folderName:"Game",
    asset:{path:"Game/data.fdata",name:"0x12345678.g1m",ext:"g1m",fileId:"12345678"},
    camera:{yaw:.5,pitch:.2,distance:4,pan:[1,2,3]},
    motion:{clip:"a.g1a",source:"file",path:null,blend:null,frame:3,blendWeight:.5,loop:true,camera:false},
    texture:{index:1,slice:0,surface:{path:"Game/surface.g1t",name:"surface.g1t",fileId:null,index:2,slice:0}},
    panel:null,workspace:null,
    restoreEnabled:true,savedAt:1234};
  assert.deepEqual(readSessionRecord(record),record);
  for(const mode of ["auto","manual"]){
    const withMode={...record,texture:{...record.texture,mode}};
    assert.deepEqual(readSessionRecord(withMode),withMode);
  }
  const archived={...record,asset:{...record.asset,offset:32}};
  assert.deepEqual(readSessionRecord(archived),archived);
  assert.equal(readSessionRecord({...record,asset:{...record.asset,offset:-1}}),null);
  assert.deepEqual(readSessionRecord({...record,texture:{...record.texture,
    surface:{...record.texture.surface,path:null,fileId:"12345678"}}}).texture.surface,
  {path:null,name:"surface.g1t",fileId:"12345678",index:2,slice:0});
  // A legacy transient surface ID cannot be resolved after a reload.
  assert.equal(readSessionRecord({...record,texture:{...record.texture,surface:"file-3"}}).texture.surface,null);
  assert.equal(readSessionRecord({...record,motion:{...record.motion,source:"folder",path:"Game/clip.g1a"}}).motion.path,"Game/clip.g1a");
  assert.deepEqual(readSessionRecord({...record,motion:{...record.motion,
    blend:{clip:"b.g1a",source:"folder",path:"Game/b.g1a"}}}).motion.blend,
  {clip:"b.g1a",source:"folder",path:"Game/b.g1a"});
  // Extra fields - including binary content - are never part of the record.
  const dirty={...record,file:new Uint8Array([1,2]),buffer:new ArrayBuffer(4),bytes:new Uint8Array(2)};
  assert.deepEqual(readSessionRecord(dirty),record);
  for(const bad of [null,{...record,version:2},{...record,restoreEnabled:"yes"},{...record,folderName:""},
    {...record,motion:{...record.motion,path:""}},{...record,motion:{...record.motion,clip:""}},
    {...record,motion:{...record.motion,blend:{clip:"",source:"file",path:null}}},
    {...record,motion:{...record.motion,blend:{clip:"b.g1a",source:"memory",path:null}}},
    {...record,asset:{...record.asset,ext:"exe"}},{...record,asset:{...record.asset,path:""}},
    {...record,camera:{...record.camera,pan:[1,2]}},{...record,camera:{...record.camera,pitch:3}},
    {...record,motion:{...record.motion,blendWeight:2}},{...record,motion:{...record.motion,source:"memory"}},
    {...record,texture:{...record.texture,index:-1}},{...record,texture:{...record.texture,mode:"unknown"}},
    {...record,texture:{...record.texture,surface:5}},
    {...record,texture:{...record.texture,surface:{...record.texture.surface,name:""}}},
    {...record,texture:{...record.texture,surface:{...record.texture.surface,index:-1}}},
    {...record,texture:{...record.texture,surface:{...record.texture.surface,fileId:"bad"}}},
    {...record,panel:{width:-1,height:2}},{...record,savedAt:-1}])
    assert.equal(readSessionRecord(bad),null);
});

test("saved-index cache comparisons reject malformed records instead of throwing",()=>{
  const archive={path:"Game/data.fdata",size:1,lastModified:2};
  const database={path:"Game/a.ktid",name:"a.ktid",size:3,lastModified:4};
  assert.equal(sameArchiveFingerprints([archive],[archive]),true);
  assert.equal(sameLooseDatabases([database],[{...database}]),true);
  for(const bad of [null,{},42,"x",[]]){
    assert.equal(sameArchiveFingerprints([bad],[archive]),false);
    assert.equal(sameLooseDatabases([bad],[database]),false);
    assert.equal(sameArchiveFingerprints([archive],[bad]),false);
    assert.equal(sameLooseDatabases([database],[bad]),false);
  }
  assert.equal(sameArchiveFingerprints([archive,archive],[archive]),false);
  assert.equal(sameLooseDatabases([database],[database,database]),false);
  // Duplicates on both sides are still malformed.
  assert.equal(sameArchiveFingerprints([archive,archive],[archive,archive]),false);
  assert.equal(sameLooseDatabases([database,database],[database,database]),false);
  // Sparse arrays have holes that every() would skip.
  const sparse=new Array(3);sparse[0]="a";
  assert.equal(sameDatabaseOrder(sparse,["a",undefined,undefined]),false);
  assert.equal(sameDatabaseOrder(new Array(2),new Array(2)),false);
  assert.equal(sameDatabaseOrder(["a","b"],["a","b"]),true);
  assert.equal(sameDatabaseOrder(["a","b"],["b","a"]),false);
});
