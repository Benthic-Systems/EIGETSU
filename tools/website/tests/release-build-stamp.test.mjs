import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildIdentity, stampReleaseBuild } from "../stamp-release-build.mjs";
import releaseManifest from "../../../website/shared/site/release-notes.js";
const releases = [...releaseManifest];
const env={GITHUB_SHA:"a".repeat(40),GITHUB_RUN_ID:"1234",GITHUB_RUN_ATTEMPT:"1"};
const now=new Date("2026-12-29T06:25:00Z");
test("stamp identifies receipt-only build but never claims confirmed deployment",()=>{
 const b=buildIdentity(releases,env,now,{receiptOnly:true});assert.equal(b.releaseId,releases[0].id);assert.equal(b.commit,env.GITHUB_SHA);assert.equal(b.builtAt,now.toISOString());assert.equal(b.deployedAt,undefined);assert.equal(b.runId,"1234");assert.equal(b.receiptOnly,true);assert.throws(()=>buildIdentity(releases,{},now,{receiptOnly:true}));assert.throws(()=>buildIdentity(releases,env,now));
});
test("receipt mode is not inferred from a missing candidate",()=>{
 assert.throws(()=>buildIdentity(releases,env,now));
});
test("stamp adds one local build record and refuses duplicate stamps",()=>{
 const d=mkdtempSync(join(tmpdir(),"eigetsu-build-stamp-"));try{const p=join(d,"notes.js");writeFileSync(p,"// fixture\n");stampReleaseBuild(p,releases,env,now,{receiptOnly:true});assert.match(readFileSync(p,"utf8"),/EIGETSU_RELEASE_BUILD/);assert.throws(()=>stampReleaseBuild(p,releases,env,now,{receiptOnly:true}));}finally{rmSync(d,{recursive:true,force:true});}
});