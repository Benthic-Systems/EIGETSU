// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {webcrypto,createHash} from "node:crypto";
import {mkdtemp,writeFile,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {referenceEntries,searchCatalog,matchCatalog,fileIdFromName,makePersonalLabel,readPersonalLabels,sha256Bytes,markCatalogSelection,
  parseCatalog,buildCatalogModel,searchAssets,filterAssets,pageSlice,pickIdentity,resolveIdentity,identityLabel,hashAssetBytes,
  MAX_CATALOG_ENTRIES,MAX_CATALOG_IDENTITIES,MAX_IDENTITY_NAME,CATALOG_PAGE_SIZE} from "../src/catalog.js";
import {buildCatalog} from "../tools/build-catalog.mjs";
import {g1t} from "./fixtures.mjs";

const sha = (c = "a") => c.repeat(64);
const asset = (over = {}) => ({
  kind: "asset", fileId: "2d442b8d", typeId: "563bdef1", ext: "g1m", size: 100,
  sha256: sha("a"), archive: "b6e28c40/0x006f94db.fdata", offset: 16, ...over
});
const meta = (over = {}) => ({
  kind: "meta", schema: "eigetsu-catalog/1", generated: "2026-12-19T00:00:00.000Z",
  source: {entries: 1, archives: 1, extensions: 1, bytes: 100, duplicateGroups: 0, duplicateRows: 0},
  archives: {"b6e28c40/0x006f94db.fdata": {bytes: 50978, sha256: sha("b")}}, ...over
});
const jsonl = (...lines) => lines.map(line => typeof line === "string" ? line : JSON.stringify(line)).join("\n") + "\n";
const identity = (over = {}) => ({
  kind: "identity", sha256: sha("a"), fileId: "2d442b8d", name: "Synthetic Name",
  source: "embedded:texinfo", confidence: "high", ...over
});

test("catalog searches names, aliases, variants and file IDs",()=>{
  assert.equal(searchCatalog(referenceEntries,"sAbEr").length,5);
  assert.equal(searchCatalog(referenceEntries,"Yamato Takeru").length,4);
  assert.equal(searchCatalog(referenceEntries,"2d442b8d")[0].fileId,"2d442b8d");
  assert.equal(searchCatalog(referenceEntries,"Saber scene")[0].status,"reference");
  assert.deepEqual(searchCatalog(referenceEntries,"no such character"),[]);
});
test("reference entries have unique, valid hashes and clearly limited status",()=>{
  assert.equal(new Set(referenceEntries.map(e=>e.id)).size,referenceEntries.length);
  assert.equal(new Set(referenceEntries.map(e=>e.sha256)).size,referenceEntries.length);
  for(const e of referenceEntries){
    assert.match(e.fileId,/^[0-9a-f]{8}$/);assert.match(e.sha256,/^[0-9a-f]{64}$/);
    assert.match(e.status,/^(candidate|reference)$/);assert.match(e.evidence,/unverified/i);
  }
});
test("file name IDs are hints; matching requires the exact SHA-256",()=>{
  assert.equal(fileIdFromName("000000303710_284CE16D.g1m"),"284ce16d");
  assert.equal(fileIdFromName("284ce16d.g1m"),"284ce16d");
  assert.equal(fileIdFromName("saber.g1m"),null);
  assert.deepEqual(matchCatalog(referenceEntries,"284ce16d"),[]);
  assert.equal(matchCatalog(referenceEntries,referenceEntries[0].sha256).length,1);
});
test("personal labels retain evidence and survive validated storage round trips",()=>{
  const sha="a".repeat(64);
  const label=makePersonalLabel({name:" Saber ",aliases:"Takeru, Takeru, Yamato",variant:"Default",evidence:"Visual comparison",sha256:sha});
  assert.equal(label.status,"personal");assert.deepEqual(label.aliases,["Takeru","Yamato"]);
  assert.deepEqual(readPersonalLabels(JSON.stringify([label,label,{name:"bad"}])),[label]);
  assert.deepEqual(readPersonalLabels("broken"),[]);
  assert.throws(()=>makePersonalLabel({name:"Saber",sha256:sha}),/identification note/);
  assert.throws(()=>makePersonalLabel({name:"Saber",evidence:"note",sha256:"bad"}),/SHA-256/);
});
test("SHA-256 is computed locally and unavailable crypto is handled",async()=>{
  const bytes=new TextEncoder().encode("abc");
  assert.equal(await sha256Bytes(bytes,webcrypto),"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal(await sha256Bytes(bytes,{}),null);
});

test("catalog selection updates existing rows without replacing the focused button",()=>{
  const row=()=>({attributes:{},setAttribute(key,value){this.attributes[key]=value;}});
  const first=row(),second=row(),rows=[first,second];
  markCatalogSelection(rows,second);
  assert.equal(rows[1],second);
  assert.equal(first.attributes["aria-current"],"false");
  assert.equal(second.attributes["aria-current"],"true");
  markCatalogSelection(rows,first);
  assert.equal(first.attributes["aria-current"],"true");
  assert.equal(second.attributes["aria-current"],"false");
});
test("inventory catalog parses meta and asset lines",()=>{
  const parsed=parseCatalog(jsonl(meta(),asset(),asset({fileId:"772ad530",ext:"g1t",offset:208})));
  assert.equal(parsed.entries.length,2);assert.equal(parsed.errors,0);
  assert.equal(parsed.meta.schema,"eigetsu-catalog/1");
  assert.equal(parsed.meta.source.entries,1);
  assert.equal(parsed.meta.archives.get("b6e28c40/0x006f94db.fdata").sha256,sha("b"));
  assert.deepEqual(parsed.entries[0],{fileId:"2d442b8d",typeId:"563bdef1",ext:"g1m",size:100,sha256:sha("a"),archive:"b6e28c40/0x006f94db.fdata",offset:16});
  const bom="\uFEFF"+jsonl(meta(),asset()).replace(/\n/g,"\r\n");
  assert.equal(parseCatalog(bom).entries.length,1);
});
test("inventory catalog skips malformed lines and rejects invalid documents",()=>{
  const parsed=parseCatalog(jsonl(meta(),asset(),"{broken",asset({fileId:"xyz"}),asset({ext:"G1M"}),
    asset({sha256:"short"}),asset({size:-1}),asset({offset:1.5}),meta()));
  assert.equal(parsed.entries.length,1);
  assert.equal(parsed.errors,7);
  assert.throws(()=>parseCatalog(jsonl(asset())),/meta line/);
  assert.throws(()=>parseCatalog(""),/meta line/);
  assert.throws(()=>parseCatalog(jsonl(meta({schema:"other/2"}))),/Unsupported catalog schema/);
  assert.throws(()=>parseCatalog(jsonl(meta({generated:"not a date"}))),/generated/);
  const noSource=meta();delete noSource.source;
  assert.throws(()=>parseCatalog(jsonl(noSource)),/source counts/);
  const badArchive=meta();badArchive.archives={"a.fdata":{bytes:1,sha256:"nope"}};
  assert.throws(()=>parseCatalog(jsonl(badArchive)),/archive record/);
});
test("inventory catalog enforces the entry limit",()=>{
  const line=JSON.stringify(asset())+"\n";
  const text=jsonl(meta())+line.repeat(MAX_CATALOG_ENTRIES+1);
  assert.throws(()=>parseCatalog(text),/200,000/);
});
test("inventory search covers IDs, archive, extension, hash and identity text",()=>{
  const entries=[
    asset(),
    asset({fileId:"afbec60c",typeId:"afbec60c",ext:"g1t",sha256:sha("c"),archive:"aaaa/0x0001.fdata",offset:32}),
    asset({fileId:"284ce16d",typeId:"11112222",ext:"g1m",sha256:sha("d"),archive:"bbbb/0x0002.fdata",offset:48})
  ];
  const personal=[makePersonalLabel({name:"Local Saber",aliases:"Takeru",variant:"My variant",evidence:"Visual check",sha256:sha("d"),fileId:"284ce16d"})];
  const model=buildCatalogModel({entries,meta:meta(),references:referenceEntries,personal});
  const find=query=>searchAssets(model.entries,query,model.identityFor).map(e=>e.fileId);
  assert.deepEqual(find("2d442b8d"),["2d442b8d"]);
  assert.deepEqual(find("0x2d442b8d"),["2d442b8d"]);
  assert.deepEqual(find("0x563bdef1"),["2d442b8d"]);
  assert.deepEqual(find("g1t"),["afbec60c"]);
  assert.deepEqual(find("aaaa/0x0001"),["afbec60c"]);
  assert.deepEqual(find(sha("c").slice(0,12)),["afbec60c"]);
  assert.deepEqual(find("yamato takeru"),["2d442b8d"]);
  assert.deepEqual(find("local saber"),["284ce16d"]);
  assert.deepEqual(find("my variant"),["284ce16d"]);
  assert.deepEqual(find("g1m 284ce16d"),["284ce16d"]);
  assert.deepEqual(find("no such thing"),[]);
});
test("inventory filters by extension, identity and duplicates",()=>{
  const entries=[
    asset({fileId:"11111111",sha256:sha("1"),ext:"g1m",size:10}),
    asset({fileId:"22222222",sha256:sha("1"),ext:"g1t",size:20,offset:32}),
    asset({fileId:"284ce16d",sha256:sha("3"),ext:"g1m",offset:48}),
    asset({fileId:"44444444",sha256:sha("4"),ext:"oid",offset:64})
  ];
  const personal=[makePersonalLabel({name:"Saber",evidence:"Visual",sha256:sha("3"),fileId:"284ce16d"})];
  const model=buildCatalogModel({entries,references:referenceEntries,personal});
  const context={identityFor:model.identityFor,duplicateGroups:model.duplicateGroups};
  const ids=list=>list.map(e=>e.fileId);
  assert.deepEqual(ids(filterAssets(model.entries,{ext:"g1m"},context)),["11111111","284ce16d"]);
  assert.deepEqual(ids(filterAssets(model.entries,{identity:"personal"},context)),["284ce16d"]);
  assert.deepEqual(ids(filterAssets(model.entries,{identity:"unknown"},context)),["11111111","22222222","44444444"]);
  assert.deepEqual(ids(filterAssets(model.entries,{duplicatesOnly:true},context)),["11111111","22222222"]);
  assert.deepEqual(ids(filterAssets(model.entries,{ext:"g1t",duplicatesOnly:true},context)),["22222222"]);
});
test("inventory groups duplicate hashes and file-ID collisions",()=>{
  const entries=[
    asset({fileId:"aaaaaaaa",sha256:sha("9"),size:10}),
    asset({fileId:"aaaaaaaa",sha256:sha("9"),size:20,offset:32}),
    asset({fileId:"bbbbbbbb",sha256:sha("9"),size:30,offset:48}),
    asset({fileId:"cccccccc",sha256:sha("8"),size:40,offset:64})
  ];
  const model=buildCatalogModel({entries});
  const group=model.duplicateGroups.get(sha("9"));
  assert.equal(group.count,3);assert.equal(group.totalBytes,60);
  assert.equal(model.duplicateGroups.size,1);assert.equal(model.duplicateRows,3);
  assert.equal(model.fileIdGroups.get("aaaaaaaa").count,2);
  assert.equal(model.fileIdCollisions,1);
  assert.equal(model.stats.entries,4);assert.equal(model.stats.bytes,100);
});
test("identity precedence is personal, explicit verified, candidate, unknown",()=>{
  const base=asset();
  const candidate={...referenceEntries[0]};
  const personal=makePersonalLabel({name:"Mine",evidence:"Check",sha256:base.sha256,fileId:base.fileId});
  assert.equal(pickIdentity([]).kind,"unknown");
  assert.equal(pickIdentity([candidate]).kind,"candidate");
  assert.equal(pickIdentity([candidate,personal]).kind,"personal");
  assert.equal(pickIdentity([{...candidate,status:"verified"}]).kind,"verified");
  assert.equal(resolveIdentity(base,referenceEntries).kind,"candidate");
  assert.equal(resolveIdentity(base,referenceEntries).kind==="verified",false);
  assert.equal(resolveIdentity({...base,fileId:"ffffffff",sha256:sha("f")},referenceEntries).kind,"unknown");
  assert.equal(identityLabel({kind:"candidate"}),"Reference candidate · unverified");
});
test("inventory pagination slices rows and reports the remainder",()=>{
  const items=Array.from({length:250},(_,i)=>i);
  assert.equal(CATALOG_PAGE_SIZE,100);
  const first=pageSlice(items);
  assert.equal(first.items.length,100);assert.equal(first.total,250);assert.equal(first.remaining,150);assert.equal(first.hasMore,true);
  const second=pageSlice(items,200);assert.equal(second.items.length,200);assert.equal(second.remaining,50);
  const last=pageSlice(items,250);assert.equal(last.hasMore,false);assert.equal(last.remaining,0);
  assert.deepEqual(pageSlice(items,0),{items:[],total:250,shown:0,remaining:250,hasMore:true});
  assert.deepEqual(pageSlice([],100).items,[]);
});
test("G1T bytes are hashed for catalog matching when crypto is available",async()=>{
  const bytes=g1t();
  const expected=createHash("sha256").update(bytes).digest("hex");
  assert.equal(await hashAssetBytes("g1t",bytes,webcrypto),expected);
  assert.equal(await hashAssetBytes("g1m",new TextEncoder().encode("abc"),webcrypto),"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal(await hashAssetBytes("oid",bytes,webcrypto),null);
  assert.equal(await hashAssetBytes("g1t",bytes,{}),null);
  assert.equal(matchCatalog([{sha256:expected}],expected).length,1);
});
test("catalog v2 parses identity lines while v1 documents stay valid",()=>{
  const v2=parseCatalog(jsonl(meta({schema:"eigetsu-catalog/2",source:{...meta().source,identities:1}}),asset(),identity()));
  assert.equal(v2.meta.schema,"eigetsu-catalog/2");
  assert.equal(v2.entries.length,1);
  assert.deepEqual(v2.identities,[identity()]);
  assert.equal(v2.meta.source.identities,1);
  assert.equal(v2.errors,0);
  const v1=parseCatalog(jsonl(meta(),asset()));
  assert.equal(v1.meta.schema,"eigetsu-catalog/1");
  assert.deepEqual(v1.identities,[]);
  const mixed=parseCatalog(jsonl(meta(),identity()));
  assert.equal(mixed.identities.length,0);
  assert.equal(mixed.errors,1);
});
test("catalog v2 skips malformed identity lines and caps names",()=>{
  const parsed=parseCatalog(jsonl(meta({schema:"eigetsu-catalog/2"}),
    identity(),identity({sha256:"short"}),identity({fileId:"xyz"}),identity({name:"  "}),
    identity({source:"embedded:"}),identity({confidence:"certain"}),identity({name:"  "+"x".repeat(200)+"  "})));
  assert.equal(parsed.identities.length,2);
  assert.equal(parsed.errors,5);
  assert.equal(parsed.identities[1].name.length,MAX_IDENTITY_NAME);
});
test("catalog v2 enforces the identity cap",()=>{
  const line=JSON.stringify(identity())+"\n";
  const text=jsonl(meta({schema:"eigetsu-catalog/2"}))+line.repeat(MAX_CATALOG_IDENTITIES+1);
  assert.throws(()=>parseCatalog(text),/50,000/);
});
test("exact SHA-256 matches outrank file-ID hints",()=>{
  const target=asset({fileId:"2d442b8d",sha256:sha("a")});
  const personalHint=makePersonalLabel({name:"Hint label",evidence:"note",sha256:sha("b"),fileId:"2d442b8d"});
  const embeddedExact=identity({fileId:"ffffffff",sha256:sha("a"),name:"Exact name"});
  const exact=resolveIdentity(target,[],[personalHint],[embeddedExact]);
  assert.equal(exact.kind,"embedded");assert.equal(exact.exact,true);assert.equal(exact.hint,false);
  const hint=resolveIdentity(target,[],[personalHint],[]);
  assert.equal(hint.kind,"candidate");assert.equal(hint.hint,true);assert.equal(hint.exact,false);
  assert.equal(identityLabel(hint),"File ID hint");
});
test("exact identity order is verified, personal, embedded, candidate",()=>{
  const candidate={...referenceEntries[0],status:"candidate"};
  const verified={...referenceEntries[0],status:"verified"};
  const personal=makePersonalLabel({name:"Mine",evidence:"note",sha256:candidate.sha256,fileId:candidate.fileId});
  const embedded=identity({sha256:candidate.sha256,fileId:null,name:"Embedded"});
  assert.equal(pickIdentity([candidate]).kind,"candidate");
  assert.equal(pickIdentity([candidate,embedded]).kind,"embedded");
  assert.equal(pickIdentity([candidate,embedded,personal]).kind,"personal");
  assert.equal(pickIdentity([candidate,embedded,personal,verified]).kind,"verified");
});
test("embedded identities are searchable and filterable",()=>{
  const entries=[asset({fileId:"11111111",sha256:sha("1")}),asset({fileId:"22222222",sha256:sha("2"),offset:32})];
  const identities=[identity({sha256:sha("1"),fileId:"11111111",name:"Synthetic Embedded Name"})];
  const model=buildCatalogModel({entries,identities});
  assert.deepEqual(searchAssets(model.entries,"embedded name",model.identityFor,model.namesFor).map(e=>e.fileId),["11111111"]);
  const context={identityFor:model.identityFor,duplicateGroups:model.duplicateGroups};
  assert.deepEqual(filterAssets(model.entries,{identity:"embedded"},context).map(e=>e.fileId),["11111111"]);
  assert.deepEqual(filterAssets(model.entries,{identity:"unknown"},context).map(e=>e.fileId),["22222222"]);
  assert.equal(model.identityFor(entries[0]).kind,"embedded");
  assert.equal(model.namesFor(entries[0])[0].source,"embedded:texinfo");
});
test("catalog converter merges survey names as identity lines",async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),"eigetsu-catalog-"));
  try{
    const entriesPath=path.join(dir,"entries.jsonl"),archivesPath=path.join(dir,"archives.jsonl"),
      namesPath=path.join(dir,"names.jsonl"),outPath=path.join(dir,"catalog.jsonl");
    await writeFile(entriesPath,JSON.stringify({source:"a/0x0001.fdata",offset:16,file_id:"2d442b8d",type_id:"563bdef1",bytes:10,sha256:sha("a"),output:"payloads/a/000000000010_2d442b8d.g1m"})+"\n");
    await writeFile(archivesPath,JSON.stringify({source:"a/0x0001.fdata",bytes:100,sha256:sha("b")})+"\n");
    const survey=[
      JSON.stringify({sha256:sha("a"),file_id:"2d442b8d",ext:"g1m",name:" Synthetic Name ",source_format:"texinfo",where:"x",confidence:"high"}),
      JSON.stringify({sha256:sha("a"),file_id:"2d442b8d",ext:"g1m",name:"Other Name",source_format:"kscl",where:"y",confidence:"medium"})
    ];
    await writeFile(namesPath,[...survey,survey[0]].join("\n")+"\n");
    const summary=await buildCatalog({entriesPath,archivesPath,namesPath,outPath});
    assert.equal(summary.identities,2);
    const parsed=parseCatalog(await readFile(outPath,"utf8"));
    assert.equal(parsed.meta.schema,"eigetsu-catalog/2");
    assert.equal(parsed.meta.source.identities,2);
    assert.equal(parsed.entries.length,1);
    assert.deepEqual(parsed.identities.map(x=>[x.name,x.source,x.confidence]),
      [["Synthetic Name","embedded:texinfo","high"],["Other Name","embedded:kscl","medium"]]);
    assert.deepEqual(parsed.entries[0],{fileId:"2d442b8d",typeId:"563bdef1",ext:"g1m",size:10,sha256:sha("a"),archive:"a/0x0001.fdata",offset:16});
  }finally{await rm(dir,{recursive:true,force:true});}
});
