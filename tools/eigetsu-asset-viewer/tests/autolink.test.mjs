// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {parseKidsobjdb,parseKTID} from "../src/formats.js";
import {CHAIN,AUTOLINK_LIMITS,normalizeFileId,indexFolderAssets,createObjectIndex,buildKidsobjdbIndex,resolveModelTextures,
  decodeRecordProperties,serializeObjectIndex,restoreObjectIndex,OBJECT_INDEX_VERSION} from "../src/autolink.js";
import {textureEntries,resolveStage} from "../src/materials.js";

// Synthetic fixtures only: no game payloads or resolution data are bundled.
const G1M=0x11111111,KTID=0x22222222,G1T_A=0x33333333,G1T_B=0x44444444;
const H_MODEL=0xA0000001,H_TEXTURES=0xB0000002,H_TEX_A=0xC0000003,H_TEX_B=0xC0000004,H_UNKNOWN=0xD0000005;

const VALUE_SIZES={0:1,1:1,2:2,3:2,4:4,5:4,6:8,7:8,8:4,10:16,12:8,13:12};
function valueBytes(props){
  const parts=[];
  for(const prop of props){
    const size=VALUE_SIZES[prop.type];
    for(const value of prop.values??[]){
      const b=Buffer.alloc(size);
      if(size===1)b.writeUInt8(value);
      else if(size===2)b.writeUInt16LE(value);
      else if(size===4)b.writeUInt32LE(value>>>0);
      parts.push(b);
    }
  }
  return Buffer.concat(parts);
}
function record(kind,{object,typeInfo=0,parent=0,props=[]}){
  const head=kind==="IDOK"?24:28;
  const values=valueBytes(props);
  const size=head+props.length*12+values.length;
  const bytes=Buffer.alloc(size+((4-size%4)%4));
  bytes.write(kind,0,"ascii");bytes.write("0100",4,"ascii");
  bytes.writeUInt32LE(size,8);bytes.writeUInt32LE(object>>>0,12);bytes.writeUInt32LE(typeInfo>>>0,16);
  if(kind==="RDOK")bytes.writeUInt32LE(parent>>>0,20);
  bytes.writeUInt32LE(props.length,head-4);
  props.forEach((prop,i)=>{
    const at=head+i*12;
    bytes.writeUInt32LE(prop.type,at);bytes.writeUInt32LE(prop.values?.length??0,at+4);bytes.writeUInt32LE(prop.name>>>0,at+8);
  });
  values.copy(bytes,head+props.length*12);
  return bytes;
}
// The real database payloads start with a "_DOK0000" header whose u32 at
// offset 8 is the first record offset.
function database(...records){
  const header=Buffer.alloc(28),body=Buffer.concat(records);
  header.write("_DOK0000",0,"ascii");header.writeUInt32LE(28,8);header.writeUInt32LE(10,12);
  header.writeUInt32LE(records.length,16);header.writeUInt32LE(28+body.length,24);
  return Buffer.concat([header,body]);
}
function bindTableBytes(...records){
  const bytes=Buffer.alloc(records.length*8);
  records.forEach((rec,i)=>{bytes.writeUInt32LE(rec.slot,i*8);bytes.writeUInt32LE(rec.object>>>0,i*8+4);});
  return bytes;
}
// A tiny fake folder: file ID -> metadata plus in-memory payloads.
function fakeFolder(files){
  const map=new Map(Object.entries(files).map(([id,value])=>[Number(id),value]));
  return {
    map,
    ktid:id=>map.get(id)?.ktid??null,
    g1t:new Set([...map].filter(([,value])=>value.ext==="g1t").map(([id])=>id))
  };
}
const modelDatabase=()=>parseKidsobjdb(database(
  record("IDOK",{object:H_MODEL,typeInfo:CHAIN.typeModel,props:[
    {type:4,name:CHAIN.modelData,values:[G1M]},
    {type:4,name:CHAIN.texturesState,values:[H_TEXTURES]}
  ]}),
  record("IDOK",{object:H_TEXTURES,typeInfo:CHAIN.typeTextures,props:[
    {type:4,name:CHAIN.bindTable,values:[KTID]}
  ]}),
  record("IDOK",{object:H_TEX_A,typeInfo:CHAIN.typeTextureStatic,props:[
    {type:4,name:CHAIN.texContext,values:[G1T_A]}
  ]}),
  record("IDOK",{object:H_TEX_B,typeInfo:CHAIN.typeTextureStatic,props:[
    {type:4,name:CHAIN.texContext,values:[G1T_B]}
  ]})
));
// Records are deliberately out of slot order.
const bindTable=()=>parseKTID(bindTableBytes({slot:1,object:H_TEX_B},{slot:0,object:H_TEX_A}));

test("file IDs accept integers and hexadecimal strings",()=>{
  assert.equal(normalizeFileId(0x12345678),0x12345678);
  assert.equal(normalizeFileId("12345678"),0x12345678);
  assert.equal(normalizeFileId("0x12345678"),0x12345678);
  assert.equal(normalizeFileId(""),null);
  assert.equal(normalizeFileId("not-an-id"),null);
  assert.equal(normalizeFileId(-1),null);
});

test("object records parse with and without the database header",()=>{
  const one=record("IDOK",{object:H_TEX_A,typeInfo:CHAIN.typeTextureStatic});
  const two=record("RDOK",{object:H_TEX_B,parent:H_TEX_A});
  assert.equal(parseKidsobjdb(database(one,two)).records.length,2);
  assert.equal(parseKidsobjdb(Buffer.concat([one,two])).records.length,2);
});

test("happy chain resolves G1T IDs in slot order",async()=>{
  const folder=fakeFolder({[G1M]:{ext:"g1m"},[KTID]:{ext:"ktid",ktid:bindTable()},
    [G1T_A]:{ext:"g1t"},[G1T_B]:{ext:"g1t"}});
  const result=await resolveModelTextures({g1mFileId:G1M,kidsobjdb:[modelDatabase()],
    ktid:folder.ktid,g1t:folder.g1t});
  assert.deepEqual(result.g1tIds,[G1T_A,G1T_B]);
  assert.equal(result.missing.length,0);
  assert.equal(result.reason,null);
  assert.equal(result.truncated,false);
});

test("hexadecimal folder entries resolve numeric KTID and G1T references",async()=>{
  const entries=[{fileId:"22222222",ext:"ktid",table:bindTable()},
    {fileId:"0x33333333",ext:"g1t"},{fileId:"44444444",ext:"g1t"},
    {fileId:"33333333",ext:"g1t",duplicate:true},{fileId:null,ext:"g1t"}];
  const assets=indexFolderAssets(entries);
  assert.equal(assets.size,3);
  assert.equal(assets.get(G1T_A),entries[1],"First duplicate wins");
  const result=await resolveModelTextures({g1mFileId:G1M,kidsobjdb:[modelDatabase()],
    ktid:id=>assets.get(id)?.table,g1t:id=>assets.get(id)?.ext==="g1t"});
  assert.deepEqual(result.g1tIds,[G1T_A,G1T_B]);
  assert.equal(result.missing.length,0);
});

test("a missing G1T is reported instead of silently mis-assigning later slots",async()=>{
  const folder=fakeFolder({[G1M]:{ext:"g1m"},[KTID]:{ext:"ktid",ktid:bindTable()},[G1T_A]:{ext:"g1t"}});
  const result=await resolveModelTextures({g1mFileId:G1M,kidsobjdb:[modelDatabase()],
    ktid:folder.ktid,g1t:folder.g1t});
  assert.deepEqual(result.g1tIds,[G1T_A]);
  assert.equal(result.missing.length,1);
  assert.equal(result.missing[0].slot,1);
  assert.match(result.reason,/1 texture reference could not be resolved/);
});

test("a broken reference returns a partial result with a reason",async()=>{
  const broken=parseKidsobjdb(database(
    record("IDOK",{object:H_MODEL,typeInfo:CHAIN.typeModel,props:[
      {type:4,name:CHAIN.modelData,values:[G1M]},
      {type:4,name:CHAIN.texturesState,values:[H_UNKNOWN]}
    ]})
  ));
  const result=await resolveModelTextures({g1mFileId:G1M,kidsobjdb:[broken],
    ktid:()=>null,g1t:()=>false});
  assert.deepEqual(result.g1tIds,[]);
  assert.equal(result.missing.length,1);
  assert.match(result.missing[0].message,/Textures object/);
  assert.match(result.reason,/could not be resolved/);
});

test("a cyclic object graph terminates and resolves each bind table once",async()=>{
  const db=parseKidsobjdb(database(
    record("IDOK",{object:H_MODEL,typeInfo:CHAIN.typeModel,props:[
      {type:4,name:CHAIN.modelData,values:[G1M]},
      {type:4,name:CHAIN.texturesState,values:[H_TEXTURES]}
    ]}),
    // Three copies of each record make the cycle fan out without a visited set.
    ...Array(3).fill(record("IDOK",{object:H_TEXTURES,typeInfo:CHAIN.typeTextures,props:[
      {type:4,name:CHAIN.bindTable,values:[KTID]}
    ]})),
    ...Array(3).fill(record("IDOK",{object:H_TEXTURES,typeInfo:CHAIN.typeTextureStatic,props:[
      {type:4,name:CHAIN.texContext,values:[G1T_A]}
    ]}))
  ));
  const table=parseKTID(bindTableBytes({slot:0,object:H_TEXTURES}));
  const result=await resolveModelTextures({g1mFileId:G1M,kidsobjdb:[db],
    ktid:new Map([[KTID,table]]),g1t:new Set([G1T_A])});
  assert.deepEqual(result.g1tIds,[G1T_A]);
  assert.equal(result.reason,null);
});

test("object and table caps stop the walk with an explicit partial result",async()=>{
  const objectCapped=await resolveModelTextures({g1mFileId:G1M,kidsobjdb:[modelDatabase()],
    ktid:new Map([[KTID,bindTable()]]),g1t:new Set([G1T_A,G1T_B]),limits:{maxObjects:1}});
  assert.equal(objectCapped.truncated,true);
  assert.match(objectCapped.reason,/cap/i);
  assert.ok(objectCapped.missing.length>=1);

  const ordered=parseKTID(bindTableBytes({slot:0,object:H_TEX_A},{slot:1,object:H_TEX_B}));
  const tableCapped=await resolveModelTextures({g1mFileId:G1M,kidsobjdb:[modelDatabase()],
    ktid:new Map([[KTID,ordered]]),g1t:new Set([G1T_A,G1T_B]),limits:{maxTableEntries:1}});
  assert.equal(tableCapped.truncated,true);
  assert.deepEqual(tableCapped.g1tIds,[G1T_A]);
  assert.match(tableCapped.reason,/cap/i);

  const fileCapped=buildKidsobjdbIndex([modelDatabase(),modelDatabase()],{maxDatabaseFiles:1});
  assert.equal(fileCapped.truncated,true);
  assert.equal(fileCapped.files,1);
});

test("the incremental index keeps only chain-relevant properties",()=>{
  const db=parseKidsobjdb(database(
    record("IDOK",{object:H_UNKNOWN,typeInfo:0x12345678,props:[{type:4,name:0x55555555,values:[1]}]}),
    record("IDOK",{object:H_MODEL,typeInfo:CHAIN.typeModel,props:[
      {type:4,name:CHAIN.modelData,values:[G1M]},
      {type:4,name:0x66666666,values:[2]}
    ]})
  ));
  const index=createObjectIndex(AUTOLINK_LIMITS);
  for(const rec of db.records)index.addRecord(rec,db.view);
  const result=index.finish();
  assert.equal(result.records,2);
  assert.equal(result.objects,1);
  const entry=result.objectsByHash.get(H_MODEL)[0];
  assert.deepEqual([...entry.props.keys()],[CHAIN.modelData]);
});

test("chain-filtered decode returns exactly the unfiltered chain properties",()=>{
  const db=parseKidsobjdb(database(record("IDOK",{object:H_MODEL,typeInfo:CHAIN.typeModel,props:[
    {type:4,name:CHAIN.modelData,values:[G1M]},
    {type:2,name:0xDEADBEEF,values:[1,2,3]},
    {type:4,name:CHAIN.texturesState,values:[H_TEXTURES]},
    {type:0,name:0x12345678,values:[7]}]})));
  const rec=db.records[0],chain=new Set([CHAIN.modelData,CHAIN.texturesState,CHAIN.bindTable,CHAIN.texContext]);
  const full=decodeRecordProperties(rec,db.view), filtered=decodeRecordProperties(rec,db.view,chain);
  assert.deepEqual([...filtered.keys()].sort(),[CHAIN.modelData,CHAIN.texturesState].sort());
  for(const [name,values] of filtered) assert.deepEqual(values,full.get(name));
  // Validation is not skipped: a bad span or unknown type still fails.
  assert.equal(decodeRecordProperties({...rec,values:{offset:rec.values.offset,length:rec.values.length-1}},db.view,chain),null);
  assert.equal(decodeRecordProperties({...rec,properties:[{name:CHAIN.modelData,type:99,count:1}]},db.view,chain),null);
});

test("a finished object index round-trips from its metadata form",async()=>{
  const index=buildKidsobjdbIndex([modelDatabase()]);
  const serialized=JSON.parse(JSON.stringify(serializeObjectIndex(index)));
  const restored=restoreObjectIndex(serialized);
  assert.ok(restored);
  assert.equal(restored.objects,index.objects);
  assert.equal(restored.objectsByHash.size,index.objectsByHash.size);
  assert.equal(restored.truncated,index.truncated);
  const folder=fakeFolder({[G1M]:{ext:"g1m"},[KTID]:{ext:"ktid",ktid:bindTable()},
    [G1T_A]:{ext:"g1t"},[G1T_B]:{ext:"g1t"}});
  const args={g1mFileId:G1M,ktid:folder.ktid,g1t:folder.g1t};
  const before=await resolveModelTextures({...args,objects:index});
  const after=await resolveModelTextures({...args,objects:restored});
  assert.deepEqual(after,before);
  assert.deepEqual(after.g1tIds,[G1T_A,G1T_B]);
});

test("a saved object index is rejected on a version bump or invalid data",()=>{
  const serialized=serializeObjectIndex(buildKidsobjdbIndex([modelDatabase()]));
  assert.equal(OBJECT_INDEX_VERSION,serialized.version);
  assert.ok(restoreObjectIndex(serialized));
  for(const bad of [
    {...serialized,version:OBJECT_INDEX_VERSION+1},
    {...serialized,objects:serialized.objects+1},
    {...serialized,data:[[1,2,[CHAIN.modelData,1,0x100000000]]]},
    {...serialized,data:[[1,2,[0x99999999,1,1]]]},
    {...serialized,data:[[1,2,[CHAIN.modelData,2,1]]]},
    {...serialized,data:[[1,2,[CHAIN.modelData,0]]]},
    {...serialized,data:[[1,2,[]]]},
    {...serialized,data:[]}
  ]) assert.equal(restoreObjectIndex(bad),null);
  assert.equal(restoreObjectIndex(null),null);
});

test("serialization preserves duplicate-hash resolution order",()=>{
  const first=parseKidsobjdb(database(record("IDOK",{object:H_TEX_A,typeInfo:CHAIN.typeTextureStatic,props:[
    {type:4,name:CHAIN.texContext,values:[G1T_A]}]})));
  const second=parseKidsobjdb(database(record("IDOK",{object:H_TEX_A,typeInfo:CHAIN.typeTextureStatic,props:[
    {type:4,name:CHAIN.texContext,values:[G1T_B]}]})));
  const build=payloads=>{const index=createObjectIndex(AUTOLINK_LIMITS);for(const payload of payloads)index.addPayload(payload);return index.finish();};
  const order=index=>[...index.objectsByHash.get(H_TEX_A)].map(entry=>entry.props.get(CHAIN.texContext)[0]);
  const fresh=build([first,second]);
  assert.deepEqual(order(fresh),[G1T_A,G1T_B]);
  assert.deepEqual(order(restoreObjectIndex(JSON.parse(JSON.stringify(serializeObjectIndex(fresh))))),
    [G1T_A,G1T_B],"Restore keeps the scan order");
  // The same set in the other order resolves the duplicate hash differently,
  // so the order - not just the set - is what the cache must validate.
  assert.deepEqual(order(build([second,first])),[G1T_B,G1T_A]);
});
test("the saved object index is bounded metadata only",()=>{
  const serialized=serializeObjectIndex(buildKidsobjdbIndex([modelDatabase()]));
  const plain=value=>value===null||["number","boolean","string"].includes(typeof value)||
    (Array.isArray(value)?value.every(plain):Object.getPrototypeOf(value)===Object.prototype&&Object.values(value).every(plain));
  assert.equal(plain(serialized),true);
  assert.deepEqual(Object.keys(serialized).sort(),["bytes","data","files","objects","reason","records","skipped","truncated","version"]);
  for(const row of serialized.data){
    assert.equal(row.length,3);
    assert.ok(Number.isInteger(row[0])&&Number.isInteger(row[1]));
  }
});

// Synthetic Iori-shaped chain: 114 ordered slots -> 59 distinct texture
// objects and 59 distinct G1T files, with one G1T bound to 22 slots.
// No game data is bundled; every hash below is invented.
const IORI_SLOTS=114,IORI_DISTINCT=59,IORI_HEAVY=22;
const hexId=value=>"0x"+(value>>>0).toString(16).padStart(8,"0");
function ioriShape(){
  const texObject=i=>0xC1000000+i, g1tId=i=>0x50000000+i, g1t=new Set(), expected=[];
  const records=[
    record("IDOK",{object:H_MODEL,typeInfo:CHAIN.typeModel,props:[
      {type:4,name:CHAIN.modelData,values:[G1M]},
      {type:4,name:CHAIN.texturesState,values:[H_TEXTURES]}
    ]}),
    record("IDOK",{object:H_TEXTURES,typeInfo:CHAIN.typeTextures,props:[
      {type:4,name:CHAIN.bindTable,values:[KTID]}
    ]})
  ];
  for(let i=0;i<IORI_DISTINCT;i++){
    records.push(record("IDOK",{object:texObject(i),typeInfo:CHAIN.typeTextureStatic,props:[
      {type:4,name:CHAIN.texContext,values:[g1tId(i)]}
    ]}));
    g1t.add(g1tId(i));
  }
  const slotRecords=[];
  for(let slot=0;slot<IORI_SLOTS;slot++){
    const tex=slot<IORI_HEAVY?0:1+((slot-IORI_HEAVY)%(IORI_DISTINCT-1));
    expected.push(g1tId(tex));
    slotRecords.push({slot,object:texObject(tex)});
  }
  // Physical record order is reversed: slot order, not file order, is authoritative.
  return {db:parseKidsobjdb(database(...records)),
    table:parseKTID(bindTableBytes(...slotRecords.reverse())),g1t,expected};
}

test("114 slots with repeated G1T references keep slot order and one linked item per slot",async()=>{
  const {db,table,g1t,expected}=ioriShape();
  const result=await resolveModelTextures({g1mFileId:G1M,kidsobjdb:[db],
    ktid:new Map([[KTID,table]]),g1t});
  assert.equal(result.g1tIds.length,114);
  assert.deepEqual(result.g1tIds,expected);
  assert.equal(new Set(result.g1tIds).size,59);
  assert.equal(result.g1tIds.filter(id=>id===expected[0]).length,22);
  assert.deepEqual(result.missing,[]);
  assert.equal(result.reason,null);
  assert.equal(result.truncated,false);
  // app.js appends one linked-texture item per resolved slot with no dedupe.
  const linked=result.g1tIds.map((id,slot)=>({id:"linked-"+slot,fileId:id,
    name:"Texture_"+hexId(id)+".g1t",data:{textures:[{supported:true,width:4,height:4}]}}));
  assert.equal(new Set(linked.map(item=>item.id)).size,114);
  const entries=textureEntries(linked);
  assert.equal(entries.length,114);
  assert.deepEqual(entries.map((e,i)=>hexId(linked[i].fileId)),expected.map(hexId));
  assert.equal(entries.filter((e,i)=>linked[i].fileId===expected[0]).length,22);
  assert.equal(resolveStage({index:113,type:1},entries).entry.itemId,linked[113].id);
});

test("duplicate KTID slots keep the first record in physical order",async()=>{
  const table=parseKTID(bindTableBytes(
    {slot:2,object:H_TEX_B},{slot:0,object:H_TEX_A},
    {slot:2,object:H_TEX_A},{slot:1,object:H_TEX_A},{slot:1,object:H_TEX_B}));
  const result=await resolveModelTextures({g1mFileId:G1M,kidsobjdb:[modelDatabase()],
    ktid:new Map([[KTID,table]]),g1t:new Set([G1T_A,G1T_B])});
  assert.deepEqual(result.g1tIds,[G1T_A,G1T_A,G1T_B]);
  assert.deepEqual(result.missing,[]);
  assert.equal(result.reason,null);
});

test("a missing per-slot texture object is reported with its slot and hop",async()=>{
  const table=parseKTID(bindTableBytes(
    {slot:2,object:H_TEX_B},{slot:0,object:H_TEX_A},{slot:1,object:H_UNKNOWN}));
  const result=await resolveModelTextures({g1mFileId:G1M,kidsobjdb:[modelDatabase()],
    ktid:new Map([[KTID,table]]),g1t:new Set([G1T_A,G1T_B])});
  assert.deepEqual(result.g1tIds,[G1T_A,G1T_B]);
  assert.equal(result.missing.length,1);
  assert.deepEqual({hop:result.missing[0].hop,slot:result.missing[0].slot,
    fileId:result.missing[0].fileId,object:result.missing[0].object},
    {hop:"texture",slot:1,fileId:KTID,object:H_UNKNOWN});
  assert.equal(result.missing[0].message,"Texture object "+hexId(H_UNKNOWN)+" was not found.");
  assert.equal(result.reason,"1 texture reference could not be resolved.");
  assert.equal(result.truncated,false);
});

test("a missing or unreadable KTID file yields one ktid diagnostic",async()=>{
  const args={g1mFileId:G1M,kidsobjdb:[modelDatabase()],g1t:new Set([G1T_A,G1T_B])};
  const absent=await resolveModelTextures({...args,ktid:()=>null});
  assert.deepEqual(absent.g1tIds,[]);
  assert.equal(absent.missing.length,1);
  assert.equal(absent.missing[0].hop,"ktid");
  assert.equal(absent.missing[0].fileId,KTID);
  assert.equal(absent.missing[0].message,"KTID file "+hexId(KTID)+" was not found in the folder.");
  assert.equal(absent.reason,"1 texture reference could not be resolved.");
  const corrupt=await resolveModelTextures({...args,ktid:()=>{throw new Error("bad KTID");}});
  assert.deepEqual(corrupt.missing,absent.missing);
  assert.equal(corrupt.reason,absent.reason);
  assert.equal(corrupt.truncated,false);
});

test("invalid G1M identifiers and unresolved KTID entries return explicit diagnostics",async()=>{
  for(const bad of [null,undefined,"","not-an-id",-1,0x100000000,NaN]){
    const result=await resolveModelTextures({g1mFileId:bad,kidsobjdb:[modelDatabase()],
      ktid:()=>null,g1t:()=>false});
    assert.deepEqual(result.g1tIds,[]);
    assert.deepEqual(result.missing,[]);
    assert.equal(result.reason,"No valid G1M file ID.");
    assert.equal(result.truncated,false);
  }
  const empty=await resolveModelTextures({g1mFileId:G1M,kidsobjdb:[modelDatabase()],
    ktid:new Map([[KTID,parseKTID(bindTableBytes())]]),g1t:new Set([G1T_A])});
  assert.deepEqual(empty.g1tIds,[]);
  assert.equal(empty.missing.length,1);
  assert.equal(empty.missing[0].hop,"ktid");
  assert.equal(empty.missing[0].message,"KTID bind table has no records.");
  assert.equal(empty.reason,"1 texture reference could not be resolved.");
  // A texture object with several G1T candidates uses the first one present
  // an unresolved slot is reported while later slots still resolve.
  const db=parseKidsobjdb(database(
    record("IDOK",{object:H_MODEL,typeInfo:CHAIN.typeModel,props:[
      {type:4,name:CHAIN.modelData,values:[G1M]},
      {type:4,name:CHAIN.texturesState,values:[H_TEXTURES]}
    ]}),
    record("IDOK",{object:H_TEXTURES,typeInfo:CHAIN.typeTextures,props:[
      {type:4,name:CHAIN.bindTable,values:[KTID]}
    ]}),
    record("IDOK",{object:H_TEX_A,typeInfo:CHAIN.typeTextureStatic,props:[
      {type:4,name:CHAIN.texContext,values:[0xDEADBEEF,G1T_A,G1T_B]}
    ]}),
    record("IDOK",{object:H_TEX_B,typeInfo:CHAIN.typeTextureStatic,props:[
      {type:4,name:CHAIN.texContext,values:[0xDEADBEEF]}
    ]})
  ));
  const table=parseKTID(bindTableBytes(
    {slot:0,object:H_TEX_A},{slot:1,object:H_TEX_B},{slot:2,object:H_TEX_A}));
  const unresolved=await resolveModelTextures({g1mFileId:G1M,kidsobjdb:[db],
    ktid:new Map([[KTID,table]]),g1t:new Set([G1T_A,G1T_B])});
  assert.deepEqual(unresolved.g1tIds,[G1T_A,G1T_A]);
  assert.equal(unresolved.missing.length,1);
  assert.deepEqual({hop:unresolved.missing[0].hop,slot:unresolved.missing[0].slot},
    {hop:"g1t",slot:1});
  assert.equal(unresolved.missing[0].message,"No G1T file was found for slot 1.");
  assert.equal(unresolved.reason,"1 texture reference could not be resolved.");
});
