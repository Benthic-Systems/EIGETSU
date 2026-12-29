import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildIdentity, stampReleaseBuild } from "../stamp-release-build.mjs";
import releases from "../../../website/shared/site/release-notes.js";
const env={GITHUB_SHA:"a".repeat(40),GITHUB_RUN_ID:"1234",GITHUB_RUN_ATTEMPT:"1"};
const now=new Date("2026-12-29T06:25:00Z");
test("stamp identifies candidate build but never claims confirmed deployment",()=>{
 const b=buildIdentity(releases,env,now);assert.equal(b.releaseId,releases.candidate.id);assert.equal(b.commit,env.GITHUB_SHA);assert.equal(b.builtAt,now.toISOString());assert.equal(b.deployedAt,undefined);assert.equal(b.runId,"1234");assert.throws(()=>buildIdentity(releases,{},now));
});
test("stamp adds one local build record and refuses duplicate stamps",()=>{
 const d=mkdtempSync(join(tmpdir(),"eigetsu-build-stamp-"));try{const p=join(d,"notes.js");writeFileSync(p,"// fixture\n");stampReleaseBuild(p,releases,env,now);assert.match(readFileSync(p,"utf8"),/EIGETSU_RELEASE_BUILD/);assert.throws(()=>stampReleaseBuild(p,releases,env,now));}finally{rmSync(d,{recursive:true,force:true});}
});
