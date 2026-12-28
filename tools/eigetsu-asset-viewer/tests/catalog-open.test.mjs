// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createCatalogOpener,resolveCatalogModel,catalogSelectionKey,MAX_CATALOG_CANDIDATES} from "../src/catalog-open.js";
import {parseG1M} from "../src/formats.js";
import {g1m} from "./fixtures.mjs";

const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const bytes = g1m(), other = g1m({skeleton:1});
const target = {fileId:"12345678",sha256:digest(bytes),ext:"g1m"};
const entry = {key:"local",fileId:target.fileId,ext:"g1m"};
const folder = (...entries) => ({connected:true,finished:true,complete:true,indexing:false,entries});
function deferred(){
  let resolve;
  const promise = new Promise(r => {resolve=r;});
  return {promise,resolve};
}

test("one model candidate uses the decoded hash and the model decoder", async () => {
  const opener=createCatalogOpener(), session={current:"previous"};
  const result=await opener.open(target,folder(entry),{
    read:async e=>{assert.equal(e,entry);return bytes;},hash:digest,
    commit:(e,data,sha,live)=>{
      assert.ok(live());assert.equal(sha,target.sha256);
      const model=parseG1M(data);assert.equal(model.kind,"model");
      session.current=e.key;return "opened";
    }
  });
  assert.equal(result,"opened");assert.equal(session.current,"local");
  assert.equal(resolveCatalogModel(target,folder({...entry,fileId:"87654321",sha256:target.sha256})).status,"ready");
});

test("ambiguous, missing, stale and disconnected candidates never read", async () => {
  const cases=[
    [target,folder(...Array.from({length:MAX_CATALOG_CANDIDATES+1},(_,i)=>({...entry,key:String(i)}))),"ambiguous"],
    [target,folder({...entry,ext:"g1t"}),"missing"],
    [target,folder(),"missing"],
    [target,{...folder(entry),connected:false},"disconnected"],
    [target,{...folder(entry),complete:false},"incomplete"],
    [target,{...folder(entry),indexing:true},"incomplete"],
    [{...target,ext:"g1t"},folder(entry),"unsupported"],
    [{fileId:target.fileId},folder(entry),"unsupported"]
  ];
  for(const [t,f,status] of cases){
    assert.equal(await createCatalogOpener().open(t,f,{
      read:()=>assert.fail("unexpected read"),hash:()=>assert.fail("unexpected hash"),commit:()=>assert.fail("unexpected commit")
    }),status);
  }
});

test("collisions require one verified payload and no unreadable candidates", async () => {
  const second={...entry,key:"second"};
  for(const [payloads,status,key] of [
    [[other,bytes],"opened","second"], [[bytes,other],"opened","local"],
    [[bytes,bytes],"ambiguous",null], [[other,other],"mismatch",null],
    [[bytes,null],"ambiguous",null], [[null,bytes],"ambiguous",null]
  ]){
    let current="previous";
    const result=await createCatalogOpener().open(target,folder(entry,second),{
      read:async e=>{const data=payloads[e===entry?0:1];if(!data)throw Error("denied");return data;},
      hash:digest,commit:e=>{current=e.key;}
    });
    assert.equal(result,status);assert.equal(current,key??"previous");
  }
});

test("renamed models require existing exact hash metadata and are reverified", async () => {
  const renamed={...entry,key:"renamed",fileId:null};
  assert.equal(resolveCatalogModel(target,folder(renamed)).status,"missing");
  for(const [payload,status] of [[bytes,"opened"],[other,"mismatch"]]){
    let current="previous";
    assert.equal(await createCatalogOpener().open(target,folder(renamed),{
      knownHash:e=>e.key==="renamed"?target.sha256:null,
      read:async()=>payload,hash:digest,commit:e=>{current=e.key;}
    }),status);
    assert.equal(current,status==="opened"?"renamed":"previous");
  }
});

test("mismatch, denied access, unavailable hash and decode failure preserve the current model", async () => {
  const session={current:"previous"};
  for(const [read,hash,commit,status] of [
    [async()=>other,digest,()=>assert.fail("wrong hash committed"),"mismatch"],
    [async()=>{throw new Error("permission denied");},digest,()=>assert.fail("denied read committed"),"failed"],
    [async()=>bytes,()=>null,()=>assert.fail("missing hash committed"),"failed"],
    [async()=>bytes,digest,()=>{parseG1M(Buffer.from("invalid"));session.current="wrong";},"failed"]
  ]){
    assert.equal(await createCatalogOpener().open(target,folder(entry),{read,hash,commit}),status);
    assert.equal(session.current,"previous");
  }
});

test("a later selection wins over a delayed read", async () => {
  const opener=createCatalogOpener(), pending=deferred(), session={current:"previous"};
  const first=opener.open(target,folder(entry),{
    read:()=>pending.promise,hash:digest,commit:()=>{session.current="stale";}
  });
  const second=await opener.open(target,folder(entry),{
    read:async()=>bytes,hash:digest,commit:()=>{session.current="new";}
  });
  pending.resolve(bytes);
  assert.equal(second,"opened");assert.equal(await first,"cancelled");assert.equal(session.current,"new");
});

test("back, forward, folder changes and cancellation invalidate delayed hashing", async () => {
  for(const action of ["back","forward","folder change","cancel"]){
    const opener=createCatalogOpener(), pending=deferred(), hashing=deferred();
    let valid=true,current="previous";
    const task=opener.open(target,folder(entry),{
      read:async()=>bytes,hash:()=>{hashing.resolve();return pending.promise;},stillValid:()=>valid,
      commit:()=>{current="stale";}
    });
    await hashing.promise;
    if(action==="folder change")valid=false;
    else opener.cancel();
    current=action;pending.resolve(target.sha256);
    assert.equal(await task,"cancelled");assert.equal(current,action);
  }
});

test("catalog links distinguish reference and inventory selections, including duplicate hashes", () => {
  assert.equal(catalogSelectionKey({id:"reference"}),"entry:reference");
  assert.notEqual(catalogSelectionKey({...target,archive:"a",offset:1},true),
    catalogSelectionKey({...target,archive:"a",offset:2},true));
  assert.equal(catalogSelectionKey(null),null);
});
