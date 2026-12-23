// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {InFlight} from "../src/inflight.js";

test("two concurrent consumers share one read",async()=>{
  const reads=new InFlight();let calls=0,finish;
  const read=()=>{calls++;return new Promise(resolve=>{finish=resolve;});};
  const first=reads.run("file",read),second=reads.run("file",read);
  assert.equal(first,second);
  assert.equal(calls,1,"The source is read once");
  finish("parsed");
  assert.equal(await first,"parsed");
  assert.equal(await second,"parsed");
});
test("a result is served until its owner releases it",async()=>{
  const reads=new InFlight();let calls=0;
  const read=async()=>++calls;
  assert.equal(await reads.run("file",read),1);
  assert.equal(await reads.run("file",read),1,"A later consumer reuses the parsed result");
  assert.equal(calls,1);
  reads.clear();
  assert.equal(reads.size,0);
  assert.equal(await reads.run("file",read),2,"After the release the source is read again");
});
test("a failed read is not cached",async()=>{
  const reads=new InFlight();let calls=0;
  const read=async()=>{calls++;throw new Error("read failed");};
  await assert.rejects(reads.run("file",read),/read failed/);
  await assert.rejects(reads.run("file",read),/read failed/);
  assert.equal(calls,2,"The next consumer retries instead of reusing the failure");
});