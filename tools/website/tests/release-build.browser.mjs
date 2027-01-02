// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdir,mkdtemp,readFile,realpath,rm,writeFile} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {connectCDP,findChromium,launchChromium,waitFor} from "../../eigetsu-asset-viewer/tools/browser-harness.mjs";
import candidateReleases from "./fixtures/release-notes.candidate.js";
import realReleases from "../../../website/shared/site/release-notes.js";
import {buildIdentity} from "../stamp-release-build.mjs";
const releases = candidateReleases;
const root=new URL("../../../website/",import.meta.url);
test("release dialog separates confirmed release and candidate across keyboard, viewport, and theme states",{timeout:60000},async t=>{
 const profile=await mkdtemp(path.join(os.tmpdir(),"eigetsu-release-build-"));let stamped=false,cdp,launched;
 const id=buildIdentity(releases,{GITHUB_SHA:"a".repeat(40),GITHUB_RUN_ID:"1234",GITHUB_RUN_ATTEMPT:"1"},new Date("2026-12-29T06:25:00Z"));
 const server=createServer(async(req,res)=>{try{
  const name=new URL(req.url,"http://127.0.0.1").pathname.slice(1)||"index.html";
  if(name!=="index.html"&&!/^shared\/(site|theme)\/[a-z0-9.-]+$/i.test(name)){res.writeHead(204).end();return;}
  let bytes;
  if(name==="shared/site/release-notes.js"){
    bytes=await readFile(new URL("../tools/website/tests/fixtures/release-notes.candidate.js", root),"utf8");
  } else {
    bytes=await readFile(new URL(name,root),"utf8");
  }
  if(name==="index.html")bytes=bytes.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,tag=>/\bsrc="[^"]*shared\/(?:theme|site)\//i.test(tag)?tag:"");
  if(stamped&&name==="shared/site/release-notes.js")bytes+="\nwindow.EIGETSU_RELEASE_BUILD="+JSON.stringify(id)+";";
  res.writeHead(200,{"Content-Type":name.endsWith(".js")?"text/javascript":name.endsWith(".css")?"text/css":"text/html","Cache-Control":"no-store"}).end(bytes);
 }catch{res.writeHead(404).end();}});
 t.after(async()=>{if(cdp){try{await cdp.call("Browser.close");}catch{}cdp.close();}if(launched?.browser&&launched.browser.exitCode===null&&launched.browser.signalCode===null)launched.browser.kill();if(launched?.exited)await Promise.race([launched.exited,new Promise(r=>setTimeout(r,3000))]);server.closeAllConnections();await new Promise(r=>server.close(r));const actual=await realpath(profile),parent=await realpath(os.tmpdir());if(path.dirname(actual)!==parent||!path.basename(actual).startsWith("eigetsu-release-build-"))throw Error("Unexpected profile path");await rm(actual,{recursive:true,force:true,maxRetries:6,retryDelay:200});});
 await new Promise(r=>server.listen(0,"127.0.0.1",r));launched=await launchChromium(await findChromium(),profile);cdp=await connectCDP(launched.endpoint);
 const {targetId}=await cdp.call("Target.createTarget",{url:"about:blank"});const {sessionId}=await cdp.call("Target.attachToTarget",{targetId,flatten:true});
 const send=(method,params={})=>cdp.call(method,params,sessionId),evaluate=async expression=>{const r=await send("Runtime.evaluate",{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.text);return r.result.value;};
 const capture=async name=>{const image=await send("Page.captureScreenshot",{format:"png",captureBeyondViewport:false});const dir=fileURLToPath(new URL("../../../.review-evidence/",import.meta.url));await mkdir(dir,{recursive:true});await writeFile(path.join(dir,name),Buffer.from(image.data,"base64"));};
 await send("Page.enable");await send("Runtime.enable");await send("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});const url="http://127.0.0.1:"+server.address().port+"/";
 await send("Page.navigate",{url});await waitFor(()=>evaluate('!!document.querySelector(".eigetsu-release-dialog")'),"preview release dialog");
 await evaluate('window.EIGETSUTheme.set("light");document.querySelector("[data-eigetsu-whats-new]").focus();true');
 await evaluate('document.querySelector("[data-eigetsu-whats-new]").click();true');
 assert.equal(await evaluate('document.activeElement.className'),"eigetsu-release-close");
 await capture("release-desktop-light.png");
 assert.match(await evaluate('document.querySelector(".eigetsu-release-candidate").textContent'),/publication not confirmed/);
 assert.match(await evaluate('document.querySelector(".eigetsu-release-current").textContent'),/2026-12-28.3/);
 assert.equal(await evaluate('document.querySelector(".eigetsu-release-current time").textContent'),await evaluate('"Published "+new Intl.DateTimeFormat(undefined,{year:"numeric",month:"short",day:"numeric",hour:"numeric",minute:"2-digit",timeZoneName:"short"}).format(new Date("2026-12-29T03:17:19.5800187Z"))'));
 assert.equal(await evaluate('document.querySelector(".eigetsu-release-notes").open'),false);
 await send("Input.dispatchKeyEvent",{type:"keyDown",key:"Tab",code:"Tab"});await send("Input.dispatchKeyEvent",{type:"keyUp",key:"Tab",code:"Tab"});
 assert.equal(await evaluate('document.activeElement.matches(".eigetsu-release-index button")'),true);
 await evaluate('document.querySelector(".eigetsu-release-candidate .eigetsu-release-notes > summary").focus();true');
 await send("Input.dispatchKeyEvent",{type:"keyDown",key:" ",code:"Space",windowsVirtualKeyCode:32});await send("Input.dispatchKeyEvent",{type:"keyUp",key:" ",code:"Space",windowsVirtualKeyCode:32});
 assert.equal(await evaluate('document.querySelector(".eigetsu-release-candidate .eigetsu-release-notes").open'),true);
 assert.match(await evaluate('document.querySelector(".eigetsu-release-candidate .eigetsu-release-notes").textContent'),/Human translation is still pending/);
 await send("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});await send("Input.dispatchKeyEvent",{type:"keyUp",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
 await waitFor(()=>evaluate('!document.querySelector(".eigetsu-release-dialog").open'),"Escape closes release dialog");
 assert.equal(await evaluate('document.activeElement.matches("[data-eigetsu-whats-new]")'),true);
 await evaluate('window.EIGETSUTheme.set("dark");document.querySelector("[data-eigetsu-whats-new]").click();true');
 assert.equal(await evaluate('document.documentElement.getAttribute("data-theme")'),"dark");
 await capture("release-desktop-dark.png");
 await evaluate('document.querySelector(".eigetsu-release-close").click();true');
 await send("Emulation.setDeviceMetricsOverride",{width:390,height:480,deviceScaleFactor:1,mobile:true});
 await evaluate('window.EIGETSUTheme.set("light");document.querySelector("[data-eigetsu-whats-new]").click();true');
 assert.equal(await evaluate('document.documentElement.getAttribute("data-theme")'),"light");
 await capture("release-mobile-light.png");
 assert.equal(await evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth'),true);
 assert.equal(await evaluate('document.querySelector(".eigetsu-release-dialog").getBoundingClientRect().width <= innerWidth'),true);
 assert.equal(await evaluate('document.querySelector(".eigetsu-release-dialog").scrollHeight >= document.querySelector(".eigetsu-release-dialog").clientHeight'),true);
 await evaluate('document.querySelector(".eigetsu-release-close").click();window.EIGETSUTheme.set("dark");document.querySelector("[data-eigetsu-whats-new]").click();true');
 assert.equal(await evaluate('document.documentElement.getAttribute("data-theme")'),"dark");
 await capture("release-mobile-dark.png");
 await evaluate('document.querySelector(".eigetsu-release-history > summary").focus();true');
 await send("Input.dispatchKeyEvent",{type:"keyDown",key:" ",code:"Space",windowsVirtualKeyCode:32});await send("Input.dispatchKeyEvent",{type:"keyUp",key:" ",code:"Space",windowsVirtualKeyCode:32});
 assert.equal(await evaluate('document.querySelector(".eigetsu-release-history").open'),true);
 assert.match(await evaluate('document.querySelector(".eigetsu-release-history").textContent'),/2026-12-28.2/);
 await evaluate('document.querySelector(".eigetsu-release-close").click();true');
 stamped=true;await send("Page.navigate",{url});await waitFor(()=>evaluate('document.querySelector(".eigetsu-release-candidate time")?.dateTime==="2026-12-29T06:25:00.000Z"'),"stamped candidate build");
 assert.match(await evaluate('document.querySelector(".eigetsu-release-candidate time").textContent'),/^Built /);assert.match(await evaluate('document.querySelector(".eigetsu-release-candidate").textContent'),/Cleaner workspace/);assert.match(await evaluate('document.querySelector(".eigetsu-release-current time").textContent'),/^Published /);assert.match(await evaluate('document.querySelector(".eigetsu-release-history").textContent'),/2026-12-28.2[\s\S]*2026-12-28.1/);
 assert.equal(await evaluate('localStorage.getItem("eigetsu-website-release")'),releases.candidate.id);console.log("Stamped current candidate and prior confirmed history verified",id.releaseId);
});

test("confirmed-only receipt dialog renders published release without candidate",{timeout:60000},async t=>{
 const profile=await mkdtemp(path.join(os.tmpdir(),"eigetsu-confirmed-"));let stamped=false,cdp,launched;
 const id=buildIdentity([...realReleases],{GITHUB_SHA:"a".repeat(40),GITHUB_RUN_ID:"1234",GITHUB_RUN_ATTEMPT:"1"},new Date("2026-12-29T06:25:00Z"),{receiptOnly:true});
 const server=createServer(async(req,res)=>{try{
  const name=new URL(req.url,"http://127.0.0.1").pathname.slice(1)||"index.html";
  if(name!=="index.html"&&!/^shared\/(site|theme)\/[a-z0-9.-]+$/i.test(name)){res.writeHead(204).end();return;}
  let bytes=name==="shared/site/release-notes.js" ? "globalThis.EIGETSU_RELEASES="+JSON.stringify([...realReleases])+";" : await readFile(new URL(name,root),"utf8");
  if(name==="index.html")bytes=bytes.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,tag=>/\bsrc="[^"]*shared\/(?:theme|site)\//i.test(tag)?tag:"");
  if(stamped&&name==="shared/site/release-notes.js")bytes+="\nwindow.EIGETSU_RELEASE_BUILD="+JSON.stringify(id)+";";
  res.writeHead(200,{"Content-Type":name.endsWith(".js")?"text/javascript":name.endsWith(".css")?"text/css":"text/html","Cache-Control":"no-store"}).end(bytes);
 }catch{res.writeHead(404).end();}});
 t.after(async()=>{if(cdp){try{await cdp.call("Browser.close");}catch{}cdp.close();}if(launched?.browser&&launched.browser.exitCode===null&&launched.browser.signalCode===null)launched.browser.kill();if(launched?.exited)await Promise.race([launched.exited,new Promise(r=>setTimeout(r,3000))]);server.closeAllConnections();await new Promise(r=>server.close(r));const actual=await realpath(profile),parent=await realpath(os.tmpdir());if(path.dirname(actual)!==parent||!path.basename(actual).startsWith("eigetsu-confirmed-"))throw Error("Unexpected profile path");await rm(actual,{recursive:true,force:true,maxRetries:6,retryDelay:200});});
 await new Promise(r=>server.listen(0,"127.0.0.1",r));launched=await launchChromium(await findChromium(),profile);cdp=await connectCDP(launched.endpoint);
 const {targetId}=await cdp.call("Target.createTarget",{url:"about:blank"});const {sessionId}=await cdp.call("Target.attachToTarget",{targetId,flatten:true});
 const send=(method,params={})=>cdp.call(method,params,sessionId),evaluate=async expression=>{const r=await send("Runtime.evaluate",{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.text);return r.result.value;};
 await send("Page.enable");await send("Runtime.enable");await send("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});const url="http://127.0.0.1:"+server.address().port+"/";
 await send("Page.navigate",{url});await waitFor(()=>evaluate('!!document.querySelector(".eigetsu-release-dialog")'),"preview release dialog");
 await evaluate('window.EIGETSUTheme.set("light");document.querySelector("[data-eigetsu-whats-new]").focus();true');
 await evaluate('document.querySelector("[data-eigetsu-whats-new]").click();true');
 assert.equal(await evaluate('document.querySelector(".eigetsu-release-candidate")'),null);
 assert.match(await evaluate('document.querySelector(".eigetsu-release-current").textContent'),/2027-01-02\.1/);
 assert.equal(await evaluate('document.querySelector(".eigetsu-release-current time").dateTime'),"2027-01-02T06:10:18Z");
 await evaluate('document.querySelector(".eigetsu-release-history > summary").click();true');
 assert.equal(await evaluate('document.querySelector(".eigetsu-release-history").open'),true);
 await evaluate('document.querySelector(".eigetsu-release-close").click();true');
 stamped=true;await send("Page.navigate",{url});await waitFor(()=>evaluate('document.querySelector(".eigetsu-release-current time")?.dateTime==="2027-01-02T06:10:18Z"'),"confirmed-only stamped");
 assert.equal(await evaluate('document.querySelector(".eigetsu-release-candidate")'),null);
 console.log("Confirmed-only receipt dialog verified",id.releaseId);
});
