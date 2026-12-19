// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readFile,mkdtemp,mkdir,writeFile,rm,realpath} from "node:fs/promises";
import {createHash} from "node:crypto";
import os from "node:os";
import path from "node:path";
import {checkCatalog,checkCollections,collectionCatalogPath,hostedImagePath,imageType,publicURL,previewURL,archiveDisplayName,sortArchiveItems,hasCuratedPortrait} from "../../website/archive/archive-core.js";
import {verifyHosted,verifyCollections} from "./verify-hosted.mjs";

const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aXcAAAAASUVORK5CYII=","base64");
const sha256=createHash("sha256").update(png).digest("hex");
const item={name:"Fixture",filename:"fixture.png",category:"Illustration",character:"",
  size:png.length,sha256,hostedPath:"media/fixture.png",imageUrl:"https://example.com/fixture.png"};
const catalog={version:1,title:"Fixture collection",sourcePage:"https://example.com/page",items:[item]};

test("portrait crops are restricted to reviewed hosted image identities",async()=>{
  const actual=JSON.parse(await readFile(new URL("../../website/archive/catalog.json",import.meta.url),"utf8"));
  const reviewed=actual.items.filter(hasCuratedPortrait);
  assert.equal(reviewed.length,7);
  assert.ok(reviewed.every(x=>x.category==="Special panel"));
  assert.equal(hasCuratedPortrait({...reviewed[0],hostedPath:null}),false);
  assert.equal(hasCuratedPortrait({...reviewed[0],sha256:"0".repeat(64)}),false);
  assert.equal(hasCuratedPortrait(item),false);
});

test("only site-local raster paths can be displayed",()=>{
  assert.equal(hostedImagePath("media/fixture.png"),"media/fixture.png");
  for(const value of ["https://example.com/a.png","//example.com/a.png","../a.png",
    "media/../a.png","media/a.svg","media/a.png?x=1","media/a%2f.png","media/sub/a.png"])
    assert.throws(()=>hostedImagePath(value),undefined,value);
  assert.equal(imageType(png),"image/png");
  assert.throws(()=>imageType(Buffer.from("<svg/>")));
  assert.throws(()=>publicURL("javascript:alert(1)"));
});
test("catalog validates source records and rejects duplicate hashes",async()=>{
  assert.equal(checkCatalog(catalog),catalog);
  assert.throws(()=>checkCatalog({...catalog,items:[item,item]}),/duplicate/);
  const actual=JSON.parse(await readFile(new URL("../../website/archive/catalog.json",import.meta.url),"utf8"));
  checkCatalog(actual);
  assert.equal(actual.items.length,41);
  assert.ok(actual.items.every(item=>item.hostedPath?.startsWith("media/")));
  assert.equal(actual.sourcePage,"https://vivionblue.com/en/pages/fate2612");
  assert.equal(actual.items.reduce((n,x)=>n+x.size,0),31662817);
});
test("hosted files must match the catalog and cannot include unlisted media",async()=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),"eigetsu-hosted-test-"));
  try{
    await mkdir(path.join(dir,"media"));await writeFile(path.join(dir,item.hostedPath),png);
    assert.deepEqual(await verifyHosted(catalog,dir),{records:1,hosted:1});
    await writeFile(path.join(dir,"media","extra.png"),png);
    await assert.rejects(verifyHosted(catalog,dir),/Uncataloged/);
    await rm(path.join(dir,"media","extra.png"));
    await writeFile(path.join(dir,item.hostedPath),Buffer.from("not an image"));
    await assert.rejects(verifyHosted(catalog,dir));
  }finally{
    const actual=await realpath(dir),temp=await realpath(os.tmpdir());
    if(path.dirname(actual)!==temp||!path.basename(actual).startsWith("eigetsu-hosted-test-"))
      throw new Error("Refusing to remove an unexpected test directory.");
    await rm(actual,{recursive:true,force:true});
  }
});
test("landing page links to a storage-free archive",async()=>{
  const home=await readFile(new URL("../../website/index.html",import.meta.url),"utf8");
  const page=await readFile(new URL("../../website/archive/index.html",import.meta.url),"utf8");
  const script=await readFile(new URL("../../website/archive/archive.js",import.meta.url),"utf8");
  assert.match(home,/href="\.\/archive\/"/);
  assert.doesNotMatch(page,/backup|file-input|type="file"/i);
  assert.doesNotMatch(script,/indexedDB|localStorage|createObjectURL|fetchImage/);
});

test("collection registry restricts IDs and catalog paths",()=>{
  const first={id:"first",title:"First",catalog:"catalog.json"};
  const second={id:"second",title:"Second",catalog:"collections/second/catalog.json"};
  const registry={version:1,collections:[first,second]};
  assert.equal(checkCollections(registry),registry);
  for(const value of ["../catalog.json","https://example.com/catalog.json",
      "collections/../catalog.json","collections/second/other.json"])
    assert.throws(()=>collectionCatalogPath(value));
  assert.throws(()=>checkCollections({...registry,collections:[first,first]}),/Duplicate/);
  assert.throws(()=>checkCollections({...registry,collections:[{...second,id:"other"}]}),/match/);
  assert.throws(()=>checkCollections({...registry,collections:[]}));
});
test("integrity verification includes every collection and detects conflicting shared files",async()=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),"eigetsu-collections-test-"));
  try{
    await mkdir(path.join(dir,"media"));
    await mkdir(path.join(dir,"collections","second"),{recursive:true});
    await writeFile(path.join(dir,"media","fixture.png"),png);
    const registry={version:1,collections:[
      {id:"first",title:"First",catalog:"catalog.json"},
      {id:"second",title:"Second",catalog:"collections/second/catalog.json"}
    ]};
    await writeFile(path.join(dir,"collections.json"),JSON.stringify(registry));
    await writeFile(path.join(dir,"catalog.json"),JSON.stringify(catalog));
    const second=path.join(dir,"collections","second","catalog.json");
    await writeFile(second,JSON.stringify(catalog));
    assert.deepEqual(await verifyCollections(dir),{collections:2,records:2,hosted:1});
    await writeFile(second,JSON.stringify({...catalog,items:[{...item,sha256:"0".repeat(64)}]}));
    await assert.rejects(verifyCollections(dir),/Conflicting hosted identity/);
  }finally{
    const actual=await realpath(dir),temp=await realpath(os.tmpdir());
    if(path.dirname(actual)!==temp||!path.basename(actual).startsWith("eigetsu-collections-test-"))
      throw new Error("Refusing to remove an unexpected test directory.");
    await rm(actual,{recursive:true,force:true});
  }
});

test("image links preserve the hosted subpath and replace old preview parameters",()=>{
  const url=new URL(previewURL("https://example.com/EIGETSU/archive/?collection=old&image=old&x=1#main","first",sha256));
  assert.equal(url.pathname,"/EIGETSU/archive/");
  assert.equal(url.searchParams.get("collection"),"first");
  assert.equal(url.searchParams.get("image"),sha256);
  assert.equal(url.searchParams.has("x"),false);
  assert.equal(url.hash,"");
  for(const [id,hash] of [["../other",sha256],["first","bad"],["first","A".repeat(64)]])
    assert.throws(()=>previewURL(url,id,hash),/Invalid preview identity/);
});

test("gallery sorting is stable, numeric and keeps original labels and input order",()=>{
  const entries=[
    {name:"z",filename:"z.png",category:"Other"},
    {name:"Panel 10",filename:"p10.png",category:"Panel"},
    {name:"Panel 2",filename:"p2.png",category:"Panel"},
    {name:"Panel 2",filename:"p2b.png",category:"Panel"}
  ];
  assert.equal(archiveDisplayName(entries[0],0),"Collection image 1");
  assert.deepEqual(sortArchiveItems(entries,"name-asc"),[entries[0],entries[2],entries[3],entries[1]]);
  assert.deepEqual(sortArchiveItems(entries,"name-desc"),[entries[1],entries[2],entries[3],entries[0]]);
  assert.deepEqual(sortArchiveItems(entries,"category"),[entries[0],entries[2],entries[3],entries[1]]);
  assert.deepEqual(sortArchiveItems(entries,"unknown"),entries);
  assert.equal(entries[0].name,"z");
});

test("opaque source filenames have descriptive labels without changing image identity",async()=>{
  const actual=JSON.parse(await readFile(new URL("../../website/archive/catalog.json",import.meta.url),"utf8"));
  const expected=[
    ["Fate_4ee7e0bd-88b2-49ac-99a5-6574342c5b0f.webp","3rd anniversary lottery · Merchandise overview","4313724522501a85aa4dc5d5542984c757022c9e6f2dd64099f52670b0c3d5c8"],
    ["Fate_de04eff2-5b82-4630-b9f9-92ab3702e35e.webp","3rd anniversary lottery · Prize lineup","cc436a65fc593feb51e0b930d15b2980dac857b94c33d4100df0047e18cd6735"],
    ["1_f1e8e379-47fd-4e83-b6c6-460d7a9bdfce.webp","3rd anniversary lottery · Set bonuses","d66cf322025da0084390ccdb5d6e4f30f6f34afb16d2f99b1bc4f1b49e9d1a9d"]
  ];
  for(const [filename,name,sha256] of expected){
    const entry=actual.items.find(x=>x.filename===filename);
    assert.ok(entry,filename);
    assert.equal(entry.name,name);
    assert.equal(archiveDisplayName(entry,actual.items.indexOf(entry)),name);
    assert.equal(entry.sha256,sha256);
    assert.equal(entry.hostedPath,"media/"+filename.replace(/\.webp$/,".jpg"));
    assert.equal(entry.character,null);
  }
});
