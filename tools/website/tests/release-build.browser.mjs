// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,readFile,realpath,rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {connectCDP,findChromium,launchChromium,waitFor} from "../../eigetsu-asset-viewer/tools/browser-harness.mjs";
import releases from "../../../website/shared/site/release-notes.js";
import {buildIdentity} from "../stamp-release-build.mjs";
const root=new URL("../../../website/",import.meta.url);
test("unstamped preview and stamped build use honest release identity",{timeout:60000},async t=>{
 const profile=await mkdtemp(path.join(os.tmpdir(),"eigetsu-release-build-"));let stamped=false,cdp,launched;
 const id=buildIdentity(releases,{GITHUB_SHA:"a".repeat(40),GITHUB_RUN_ID:"1234",GITHUB_RUN_ATTEMPT:"1"},new Date("2026-12-29T06:25:00Z"));
 const server=createServer(async(req,res)=>{try{
  const name=new URL(req.url,"http://127.0.0.1").pathname.slice(1)||"index.html";
  if(name!=="index.html"&&!/^shared\/(site|theme)\/[a-z0-9.-]+$/i.test(name)){res.writeHead(204).end();return;}
  let bytes=await readFile(new URL(name,root),"utf8");
  if(name==="index.html")bytes=bytes.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,tag=>/\bsrc="[^"]*shared\/(?:theme|site)\//i.test(tag)?tag:"");
  if(stamped&&name==="shared/site/release-notes.js")bytes+="\nwindow.EIGETSU_RELEASE_BUILD="+JSON.stringify(id)+";";
  res.writeHead(200,{"Content-Type":name.endsWith(".js")?"text/javascript":name.endsWith(".css")?"text/css":"text/html","Cache-Control":"no-store"}).end(bytes);
 }catch{res.writeHead(404).end();}});
 t.after(async()=>{if(cdp){try{await cdp.call("Browser.close");}catch{}cdp.close();}if(launched?.browser&&launched.browser.exitCode===null&&launched.browser.signalCode===null)launched.browser.kill();if(launched?.exited)await Promise.race([launched.exited,new Promise(r=>setTimeout(r,3000))]);server.closeAllConnections();await new Promise(r=>server.close(r));const actual=await realpath(profile),parent=await realpath(os.tmpdir());if(path.dirname(actual)!==parent||!path.basename(actual).startsWith("eigetsu-release-build-"))throw Error("Unexpected profile path");await rm(actual,{recursive:true,force:true,maxRetries:6,retryDelay:200});});
 await new Promise(r=>server.listen(0,"127.0.0.1",r));launched=await launchChromium(await findChromium(),profile);cdp=await connectCDP(launched.endpoint);
 const {targetId}=await cdp.call("Target.createTarget",{url:"about:blank"});const {sessionId}=await cdp.call("Target.attachToTarget",{targetId,flatten:true});
 const send=(method,params={})=>cdp.call(method,params,sessionId),evaluate=async expression=>{const r=await send("Runtime.evaluate",{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.text);return r.result.value;};
 await send("Page.enable");await send("Runtime.enable");await send("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});const url="http://127.0.0.1:"+server.address().port+"/";
 await send("Page.navigate",{url});await waitFor(()=>evaluate('!!document.querySelector(".eigetsu-release-dialog")'),"preview release dialog");
 await evaluate('document.querySelector("[data-eigetsu-whats-new]").click();true');
 assert.match(await evaluate('document.querySelector(".eigetsu-release-candidate").textContent'),/publication not confirmed/);assert.match(await evaluate('document.querySelector(".eigetsu-release-current time").textContent'),/^Published/);
 await evaluate('document.querySelector(".eigetsu-release-close").click();true');
 stamped=true;await send("Page.navigate",{url});await waitFor(()=>evaluate('document.querySelector(".eigetsu-release-current time")?.dateTime==="2026-12-29T06:25:00.000Z"'),"stamped current release");
 assert.match(await evaluate('document.querySelector(".eigetsu-release-current time").textContent'),/^Built /);assert.match(await evaluate('document.querySelector(".eigetsu-release-current").textContent'),/Cleaner workspace/);assert.equal(await evaluate('!!document.querySelector(".eigetsu-release-candidate")'),false);assert.match(await evaluate('document.querySelector(".eigetsu-release-history").textContent'),/Published/);
 assert.equal(await evaluate('localStorage.getItem("eigetsu-website-release")'),releases.candidate.id);console.log("Stamped current candidate and prior confirmed history verified",id.releaseId);
});
