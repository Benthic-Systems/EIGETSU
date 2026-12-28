// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {folderAssetKind,filterSessionAssets,filterFolderAssets,filterSavedRecords,folderDeepLinkIdentity,resolveFolderDeepLink,resolveSavedFolderAsset} from "../src/library-query.js";

test("archive links select the exact descriptor and reject ambiguous legacy paths",()=>{
  const first={path:"Folder/archive.fdata",fileId:"12345678",ext:"g1m",descriptor:{offset:16}};
  const second={...first,descriptor:{offset:32}};
  const entries=[first,second], link=folderDeepLinkIdentity(second);
  assert.notEqual(link,folderDeepLinkIdentity(first));
  assert.equal(resolveFolderDeepLink(entries,link),second);
  assert.equal(resolveFolderDeepLink(entries,first.path),null);
  assert.equal(resolveFolderDeepLink([first],first.path),first);
  const saved={path:first.path,name:"12345678.g1m"};
  const named=entries.map(entry=>({...entry,name:saved.name}));
  assert.equal(resolveSavedFolderAsset(named,saved),null);
  assert.equal(resolveSavedFolderAsset(named,{...saved,offset:32}),named[1]);
  const loose={path:"Folder/12345678.g1m"};
  assert.equal(resolveFolderDeepLink([loose],folderDeepLinkIdentity(loose)),loose);
});

test("folder extensions map only supported assets",()=>{
  assert.equal(folderAssetKind("G1M"),"model");
  assert.equal(folderAssetKind("g1t"),"texture");
  assert.equal(folderAssetKind("G1S"),"shader-set");
  assert.equal(folderAssetKind("G1E"),"effect");
  for(const ext of ["KTSR","srsa","sgcbin","file"])assert.equal(folderAssetKind(ext),"ktsr");
  assert.equal(folderAssetKind("KTS"),"texture-slots");
  assert.equal(folderAssetKind("133d2c3b"),"sid");
  assert.equal(folderAssetKind("133D2C3B"),"sid");
  assert.equal(folderAssetKind("fdata"),null);
  assert.equal(folderAssetKind(null),null);
});

test("folder shader sets remain visible in all and shader-set filters",()=>{
  const entries=[{ext:"g1s",searchText:"shader"}, {ext:"g1m",searchText:"model"}];
  assert.deepEqual(filterFolderAssets(entries,"","all"),entries);
  assert.deepEqual(filterFolderAssets(entries,"shader","shader-set"),[entries[0]]);
  assert.deepEqual(filterFolderAssets(entries,"","model"),[entries[1]]);
});

test("folder effects remain visible in all and effect filters",()=>{
  const entries=[{ext:"g1e",searchText:"effect"},{ext:"g1s",searchText:"shader"}];
  assert.deepEqual(filterFolderAssets(entries,"","all"),entries);
  assert.deepEqual(filterFolderAssets(entries,"","effect"),[entries[0]]);
});

test("folder slot tables remain visible in all and texture-slot filters",()=>{
  const entries=[{ext:"kts",searchText:"slots"},{ext:"g1s",searchText:"shader"}];
  assert.deepEqual(filterFolderAssets(entries,"","all"),entries);
  assert.deepEqual(filterFolderAssets(entries,"slots","texture-slots"),[entries[0]]);
});
test("folder GRP, SWG and G1EM entries map to their listing kinds",()=>{
  assert.equal(folderAssetKind("GRP"),"grp");
  assert.equal(folderAssetKind("swg"),"shader-params");
  assert.equal(folderAssetKind("G1EM"),"effect-meta");
  const entries=[{ext:"grp",searchText:"group"},{ext:"swg",searchText:"shader"},{ext:"g1em",searchText:"effect"}];
  assert.deepEqual(filterFolderAssets(entries,"","all"),entries);
  assert.deepEqual(filterFolderAssets(entries,"","grp"),[entries[0]]);
  assert.deepEqual(filterFolderAssets(entries,"","shader-params"),[entries[1]]);
  assert.deepEqual(filterFolderAssets(entries,"effect","effect-meta"),[entries[2]]);
});
test("folder RIGBIN, KIDS and KTF2 entries map to their inspector kinds",()=>{
  assert.equal(folderAssetKind("RIGBIN"),"rig-table");
  assert.equal(folderAssetKind("kidsrender"),"kids-records");
  assert.equal(folderAssetKind("KIDSTASK"),"kids-records");
  assert.equal(folderAssetKind("5B2970FC"),"ktf2");
  const entries=[{ext:"rigbin",searchText:"rig"},{ext:"kidsrender",searchText:"render"},
    {ext:"kidstask",searchText:"task"},{ext:"5b2970fc",searchText:"container"}];
  assert.deepEqual(filterFolderAssets(entries,"","all"),entries);
  assert.deepEqual(filterFolderAssets(entries,"","rig-table"),[entries[0]]);
  assert.deepEqual(filterFolderAssets(entries,"","kids-records"),[entries[1],entries[2]]);
  assert.deepEqual(filterFolderAssets(entries,"task","kids-records"),[entries[2]]);
  assert.deepEqual(filterFolderAssets(entries,"","ktf2"),[entries[3]]);
});

test("the asset type selector filters new inspector kinds in both libraries",()=>{
  const html=readFileSync(new URL("../src/index.html",import.meta.url),"utf8");
  const selector=/<select id="type-filter">([\s\S]*?)<\/select>/.exec(html)?.[1];
  assert.ok(selector,"asset type selector exists");
  const options=new Set([...selector.matchAll(/<option value="([^"]+)"/g)].map(m=>m[1]));
  const entries=[{ext:"rigbin",kind:"rig-table"},{ext:"kidsrender",kind:"kids-records"},
    {ext:"kidstask",kind:"kids-records"},{ext:"5b2970fc",kind:"ktf2"}];
  const session=entries.map(e=>({...e,name:"sample."+e.ext,searchText:"sample."+e.ext}));
  for(const kind of ["rig-table","kids-records","ktf2"]){
    assert.ok(options.has(kind),kind+" is available in the selector");
    const expected=session.filter(e=>e.kind===kind);
    assert.deepEqual(filterSessionAssets(session,"",kind),expected);
    assert.deepEqual(filterFolderAssets(session,"",kind),expected);
  }
});
test("folder G1MX, G1P, G1COX and KSCL entries map to their preview kinds",()=>{
  assert.equal(folderAssetKind("G1MX"),"model-pack");
  assert.equal(folderAssetKind("g1p"),"physics");
  assert.equal(folderAssetKind("G1COX"),"g1cox");
  assert.equal(folderAssetKind("KSCL"),"kscl");
  const entries=[{ext:"g1mx",searchText:"pack"},{ext:"g1p",searchText:"physics"},{ext:"g1cox",searchText:"compound"},{ext:"kscl",searchText:"tree"}];
  assert.deepEqual(filterFolderAssets(entries,"","all"),entries);
  assert.deepEqual(filterFolderAssets(entries,"","model-pack"),[entries[0]]);
  assert.deepEqual(filterFolderAssets(entries,"","physics"),[entries[1]]);
  assert.deepEqual(filterFolderAssets(entries,"compound","g1cox"),[entries[2]]);
  assert.deepEqual(filterFolderAssets(entries,"tree","kscl"),[entries[3]]);
});

test("only .bin entries classified as movies map to the movie kind",()=>{
  assert.equal(folderAssetKind("BIN"),null);
  assert.equal(folderAssetKind("bin",{movie:{container:"webm"}}),"movie");
  const entries=[{ext:"bin",movie:{container:"webm"},searchText:"4bce0ba6 webm"},
    {ext:"bin",searchText:"unclassified"},{ext:"g1m",searchText:"model"}];
  assert.deepEqual(filterFolderAssets(entries,"","movie"),[entries[0]]);
  assert.equal(filterFolderAssets(entries,"","all").length,2);
});

test("session type and case-insensitive search compose",()=>{
  const entries=[{name:"Wave pattern",kind:"texture"},{name:"Wave gate",kind:"model"},{name:"Gate",kind:"model"}];
  assert.deepEqual(filterSessionAssets(entries," WAVE  gate ","model"),[entries[1]]);
  assert.deepEqual(filterSessionAssets(entries,"wave","texture"),[entries[0]]);
  assert.equal(filterSessionAssets(entries,"","all").length,3);
  assert.equal(filterSessionAssets(entries,"","unknown").length,0);
});

test("session movie search uses only stored classification metadata",()=>{
  const entries=[
    {name:"My linked cutscene",kind:"movie",data:{container:"webm",codecId:"V_VP9"}},
    {name:"Another clip",kind:"movie",data:{container:"mp4"}},
    {name:"Mystery clip",kind:"movie",data:{}},
    {name:"wave.bin",kind:"model"},
  ];
  // Stored container is searchable.
  assert.deepEqual(filterSessionAssets(entries,"webm","movie"),[entries[0]]);
  assert.deepEqual(filterSessionAssets(entries,"MP4","movie"),[entries[1]]);
  // Name still matches.
  assert.deepEqual(filterSessionAssets(entries,"linked","movie"),[entries[0]]);
  // No stored container means no invented classification match.
  assert.deepEqual(filterSessionAssets(entries,"webm","all").map(x=>x.name),["My linked cutscene"]);
  assert.deepEqual(filterSessionAssets(entries,"mp4","all").map(x=>x.name),["Another clip"]);
  // Unknown movie without stored classification does not match unrelated container terms.
  assert.deepEqual(filterSessionAssets(entries,"mp4","movie").map(x=>x.name),["Another clip"]);
});

test("folder filters use indexed names and IDs without including unsupported entries",()=>{
  const entries=[
    {ext:"g1m",searchText:"Saber 12345678 archive"},
    {ext:"g1t",searchText:"Saber 87654321 archive"},
    {ext:"other",searchText:"Saber 12345678"}
  ];
  assert.deepEqual(filterFolderAssets(entries,"saber ARCHIVE","model"),[entries[0]]);
  assert.deepEqual(filterFolderAssets(entries,"87654321","texture"),[entries[1]]);
  assert.equal(filterFolderAssets(entries,"","all").length,2);
});

test("folder TEXINFO entries are visible in all and texture info filters",()=>{
  const entries=[{ext:"texinfo",searchText:"atlas"},{ext:"g1t",searchText:"texture"}];
  assert.equal(folderAssetKind("TEXINFO"),"texinfo");
  assert.deepEqual(filterFolderAssets(entries,"","all"),entries);
  assert.deepEqual(filterFolderAssets(entries,"atlas","texinfo"),[entries[0]]);
});
test("folder MTL entries are visible in material filters",()=>{
  const entries=[{ext:"mtl",searchText:"binding"},{ext:"g1t",searchText:"texture"}];
  assert.equal(folderAssetKind("MTL"),"mtl");
  assert.equal(folderAssetKind("g1co"),"g1co");
  assert.deepEqual(filterFolderAssets(entries,"","all"),entries);
  assert.deepEqual(filterFolderAssets(entries,"binding","mtl"),[entries[0]]);
});

test("saved favorites/recent records filter by normalized name and type",()=>{
  const entries=[
    {name:"alpha.g1m",ext:"g1m"},
    {name:"beta.g1t",ext:"g1t"},
  ];
  assert.deepEqual(filterSavedRecords(entries," beta "),[entries[1]]);
  assert.deepEqual(filterSavedRecords(entries,"G1M"),[entries[0]]);
  assert.deepEqual(filterSavedRecords(entries,""),entries);
  assert.deepEqual(filterSavedRecords(entries,"missing"),[]);
});
