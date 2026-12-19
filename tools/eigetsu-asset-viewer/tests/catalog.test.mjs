// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {webcrypto} from "node:crypto";
import {referenceEntries,searchCatalog,matchCatalog,fileIdFromName,makePersonalLabel,readPersonalLabels,sha256Bytes,markCatalogSelection} from "../src/catalog.js";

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
