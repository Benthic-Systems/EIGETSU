// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {resolveExactLocalMovie} from "../src/catalog-movie-match.js";

const identity={fileId:"da4428a1",name:"A Wish",filename:"da4428a1.bin",sha256:"audited-hash"};
const entry=(name,hash,fileId=null)=>({name,path:"Movies/"+name,fileId,hash});
const resolver=(entries, options={})=>resolveExactLocalMovie(entries,identity,{
  read:async e=>new TextEncoder().encode(e.hash),hash:async bytes=>new TextDecoder().decode(bytes),...options
});

test("opens only a unique exact full-hash candidate",async()=>{
  const result=await resolver([entry("da4428a1.bin","audited-hash","da4428a1")]);
  assert.equal(result.status,"match");
});
test("filename or file ID alone never proves identity",async()=>{
  assert.equal((await resolver([entry("da4428a1.bin","wrong")])).status,"mismatch");
  assert.equal((await resolver([entry("other.bin","wrong","da4428a1")])).status,"mismatch");
});
test("ambiguous exact matches and missing candidates fail closed",async()=>{
  assert.equal((await resolver([entry("da4428a1.bin","audited-hash"),entry("da4428a1.bin","audited-hash")])).status,"ambiguous");
  assert.equal((await resolver([])).status,"missing");
});
test("stale asynchronous resolution cannot select a movie",async()=>{
  let live=true;
  const result=await resolver([entry("da4428a1.bin","audited-hash")],{
    hash:async()=>{live=false;return "audited-hash";},isLive:()=>live
  });
  assert.equal(result.status,"cancelled");
});

test("display title is distinct from the filename and unreadable candidates fail closed",async()=>{
  assert.equal((await resolver([entry("DA4428A1.BIN","audited-hash")])).status,"match");
  const result=await resolver([entry("da4428a1.bin","audited-hash"),entry("da4428a1.bin","unreadable")],{
    read:async e=>{if(e.hash==="unreadable")throw Error("read failed");return new TextEncoder().encode(e.hash);}
  });
  assert.equal(result.status,"unreadable");
});
