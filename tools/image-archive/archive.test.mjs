// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readFile,mkdtemp,mkdir,writeFile,rm,realpath} from "node:fs/promises";
import {createHash} from "node:crypto";
import os from "node:os";
import path from "node:path";
import {checkCatalog,checkCollections,checkCollectionConsistency,collectionCatalogPath,hostedImagePath,imageType,publicURL,previewURL,archiveDisplayName,sortArchiveItems,hasCuratedPortrait,collectionKindLabel,itemVerificationLabel,matchesArchiveFilters,emptyArchiveMessage} from "../../website/archive/archive-core.js";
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


test("collection registry accepts kind/localOnly metadata and rejects invalid values",()=>{
  const official={id:"official-media-demo",title:"Official media (synthetic demo)",kind:"official-media",catalog:"collections/official-media-demo/catalog.json"};
  const ingame={id:"in-game-local-demo",title:"In-game captures (local-only demo)",kind:"in-game",localOnly:true,summary:"Local-only synthetic demo.",catalog:"collections/in-game-local-demo/catalog.json"};
  const registry={version:1,collections:[official,ingame]};
  assert.equal(checkCollections(registry),registry);
  assert.throws(()=>checkCollections({...registry,collections:[{...official,kind:"other"}]}),/kind/);
  assert.throws(()=>checkCollections({...registry,collections:[{...ingame,localOnly:"yes"}]}),/localOnly/);
});

test("local-only/in-game collections reject hosted media and kind mismatches stay backward-compatible",()=>{
  const hosted={name:"Hosted",filename:"demo.png",category:"Screenshot",character:null,size:1,sha256:"a".repeat(64),hostedPath:"media/demo.png"};
  const meta={name:"Meta",filename:"demo.png",category:"Screenshot",character:null,size:1,sha256:"b".repeat(64)};
  const ingameCatalog={version:1,kind:"in-game",title:"In-game",sourcePage:"https://example.com/eigetsu/demo/in-game",items:[meta]};
  const badInGame={...ingameCatalog,items:[{...hosted,sha256:"c".repeat(64)}]};
  assert.throws(()=>checkCatalog(badInGame),/hosted media/);
  assert.throws(()=>checkCollectionConsistency({id:"in-game-local-demo",title:"In-game",kind:"in-game",localOnly:true,catalog:"collections/in-game-local-demo/catalog.json"},badInGame),/hosted media/);
  assert.throws(()=>checkCollectionConsistency({id:"in-game-local-demo",title:"In-game",localOnly:true,catalog:"collections/in-game-local-demo/catalog.json"},{version:1,title:"No kind",sourcePage:"https://example.com/eigetsu/demo/in-game",items:[{...hosted,sha256:"d".repeat(64)}]}),/hosted media/);
  assert.throws(()=>checkCollectionConsistency({id:"official-media-demo",title:"Official",kind:"official-media",catalog:"collections/official-media-demo/catalog.json"},ingameCatalog),/kind/);
  // Backward-compatible: existing official catalog has no kind and no new required fields.
  const legacy={version:1,title:"Legacy",sourcePage:"https://example.com/page",items:[{...hosted,sha256:"e".repeat(64),imageUrl:"https://example.com/demo.png"}]};
  assert.equal(checkCatalog(legacy),legacy);
  assert.equal(checkCollectionConsistency({id:"fate-sr-third-anniversary",title:"Legacy",kind:"official-media",catalog:"catalog.json"},legacy),legacy);
});

test("catalog validates official-media metadata fields and verification states",()=>{
  const official=checkCatalog({
    version:1,kind:"official-media",title:"Official media (synthetic demo)",summary:"Synthetic demo.",
    sourcePage:"https://example.com/eigetsu/demo/official-media",
    items:[{
      name:"Demo artwork",filename:"demo-art.png",category:"Artwork",character:"Sample character",
      characters:["Sample character"],mediaType:"Artwork",title:"Demo artwork",date:"2026-01-01",
      sourceLink:"https://example.com/eigetsu/demo/artwork-01",credits:"Demo Artist (synthetic)",
      rights:"Demo rights (synthetic)",availability:"Metadata only.",verification:"verified",
      synthetic:true,notes:"Synthetic demo record.",size:100,sha256:"1".repeat(64)
    }]
  });
  assert.equal(official.items[0].verification,"verified");
  assert.throws(()=>checkCatalog({version:1,title:"Bad",sourcePage:"https://example.com/x",items:[{...official.items[0],sha256:"2".repeat(64),verification:"maybe"}]}),/verification/);
  assert.throws(()=>checkCatalog({version:1,title:"Bad",sourcePage:"https://example.com/x",items:[{...official.items[0],sha256:"3".repeat(64),sourceLink:"javascript:alert(1)"}]}),/source URL/);
  assert.throws(()=>checkCatalog({version:1,title:"Bad",sourcePage:"https://example.com/x",items:[{...official.items[0],sha256:"4".repeat(64),characters:[123]}]}),/characters/);
});

test("filters match category/type/verification/search and keep hosted-only behavior",()=>{
  const items=[
    {name:"Demo artwork",title:"Demo artwork",filename:"demo-art.png",category:"Artwork",character:"Sample character",characters:["Sample character"],mediaType:"Artwork",verification:"verified",credits:"Demo Artist",sha256:"a".repeat(64),size:1},
    {name:"Demo merch",title:"Demo merchandise",filename:"demo-merch.jpg",category:"Merchandise",character:null,characters:["Sample character"],mediaType:"Merchandise",verification:"uncertain",notes:"incomplete",hostedPath:"media/demo.png",sha256:"b".repeat(64),size:1}
  ];
  assert.equal(matchesArchiveFilters(items[0],{query:"artist"}),true);
  assert.equal(matchesArchiveFilters(items[1],{category:"Artwork"}),false);
  assert.equal(matchesArchiveFilters(items[0],{mediaType:"Artwork"}),true);
  assert.equal(matchesArchiveFilters(items[1],{verification:"verified"}),false);
  assert.equal(matchesArchiveFilters(items[0],{hostedOnly:true}),false);
  assert.equal(matchesArchiveFilters(items[1],{hostedOnly:true}),true);
  assert.equal(matchesArchiveFilters(items[1],{query:"incomplete"}),true);
});

test("search matches computed Collection image labels from the existing catalog",async()=>{
  const actual=JSON.parse(await readFile(new URL("../../website/archive/catalog.json",import.meta.url),"utf8"));
  const item17=actual.items[16];
  const item18=actual.items[17];
  assert.equal(archiveDisplayName(item17,16),"Collection image 17");
  assert.equal(archiveDisplayName(item18,17),"Collection image 18");
  assert.equal(matchesArchiveFilters(item17,{query:"Collection image 17",displayName:archiveDisplayName(item17,16)}),true);
  assert.equal(matchesArchiveFilters(item18,{query:"collection image 18",displayName:archiveDisplayName(item18,17)}),true);
  assert.equal(matchesArchiveFilters(item17,{query:"Collection image 18",displayName:archiveDisplayName(item17,16)}),false);
  // without displayName the computed label is not matched
  assert.equal(matchesArchiveFilters(item17,{query:"Collection image 17"}),false);
});

test("search matches computed display label for synthetic metadata records",()=>{
  const item={name:"demo-ingame-capture-01",filename:"demo-ingame-capture-01.png",category:"Other",size:1,sha256:"1".repeat(64)};
  const label=archiveDisplayName(item,0);
  assert.equal(label,"Collection image 1");
  assert.equal(matchesArchiveFilters(item,{query:"Collection image 1",displayName:label}),true);
  assert.equal(matchesArchiveFilters(item,{query:"collection image 1",displayName:label}),true);
  assert.equal(matchesArchiveFilters(item,{query:"Collection image 2",displayName:label}),false);
});

test("distinct collection kinds and empty states are explicit",()=>{
  assert.equal(collectionKindLabel("official-media"),"Official media");
  assert.equal(collectionKindLabel("in-game"),"In-game");
  assert.equal(itemVerificationLabel("uncertain"),"Uncertain");
  assert.match(emptyArchiveMessage({hasItems:false,localOnly:true,kind:"in-game"}),/local-only/i);
  assert.match(emptyArchiveMessage({hasItems:true,kind:"official-media"}),/No matching/);
  assert.match(emptyArchiveMessage({hasItems:false,kind:"official-media"}),/No items/);
});

test("actual archive registry distinguishes in-game and official media demo collections",async()=>{
  const registry=JSON.parse(await readFile(new URL("../../website/archive/collections.json",import.meta.url),"utf8"));
  checkCollections(registry);
  const byId=new Map(registry.collections.map(x=>[x.id,x]));
  assert.equal(byId.get("fate-sr-third-anniversary").kind,"official-media");
  assert.equal(byId.get("official-media-demo").kind,"official-media");
  assert.equal(byId.get("in-game-local-demo").kind,"in-game");
  assert.equal(byId.get("in-game-local-demo").localOnly,true);
  for(const id of ["official-media-demo","in-game-local-demo"]){
    const entry=byId.get(id);
    const catalog=checkCatalog(JSON.parse(await readFile(new URL("../../website/archive/"+entry.catalog,import.meta.url),"utf8")));
    assert.ok(catalog.items.length>0);
    assert.ok(catalog.items.every(item=>item.synthetic===true));
    assert.ok(catalog.items.every(item=>item.hostedPath==null));
    assert.ok(catalog.items.every(item=>typeof item.sourceLink==="string"));
    assert.ok(catalog.items.every(item=>item.verification==="verified"||item.verification==="uncertain"));
  }
});

test("archive page exposes filter and metadata controls for the pilot",async()=>{
  const page=await readFile(new URL("../../website/archive/index.html",import.meta.url),"utf8");
  const script=await readFile(new URL("../../website/archive/archive.js",import.meta.url),"utf8");
  const css=await readFile(new URL("../../website/archive/archive.css",import.meta.url),"utf8");
  for (const token of ["id=\"media-type\"", "id=\"verification\"", "id=\"collection-kind\"", "id=\"collection-local-note\"", "id=\"preview-media-type\"", "id=\"preview-rights\"", "id=\"preview-verification\""]) {
    assert.ok(page.includes(token), token);
  }
  assert.match(script,/collectionKindLabel/);
  assert.match(script,/emptyArchiveMessage/);
  assert.match(script,/matchesArchiveFilters/);
  assert.match(script,/checkCollectionConsistency/);
  assert.match(script,/data-sha256/);
  assert.match(script,/aria-label/);
  assert.match(script,/displayName:archiveDisplayName/);
  assert.match(script,/querySelectorAll\("\[data-sha256\]"\)/);
  assert.match(css,/record-card/);
});
