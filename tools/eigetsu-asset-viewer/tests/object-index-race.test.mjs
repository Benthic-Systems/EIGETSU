// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";

test("a superseded index build cannot capture a newer token or folder",async()=>{
  const app=await readFile(new URL("../src/app.js",import.meta.url),"utf8");
  const start=app.indexOf("let objectIndexTask=null;");
  const end=app.indexOf("async function buildObjectIndex(",start);
  assert.ok(start>=0&&end>start);
  const builds=[];
  const context={folderGeneration:1,autoLinkIndex:null,buildObjectIndex(token){
    return new Promise(resolve=>builds.push({token,resolve}));
  }};
  const api=runInNewContext(app.slice(start,end)+";({objectIndex})",context);
  const first=api.objectIndex(1),second=api.objectIndex(2),shared=api.objectIndex(2);
  assert.deepEqual(builds.map(b=>b.token),[1,2]);
  builds[0].resolve("old");assert.equal(await first,"old");
  context.folderGeneration=2;
  const third=api.objectIndex(2);
  assert.deepEqual(builds.map(b=>b.token),[1,2,2]);
  builds[1].resolve("previous folder");builds[2].resolve("current");
  assert.equal(await second,"previous folder");assert.equal(await shared,"previous folder");
  assert.equal(await third,"current");
});
