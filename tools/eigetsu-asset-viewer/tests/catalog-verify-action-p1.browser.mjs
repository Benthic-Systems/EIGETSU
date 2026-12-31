// SPDX-License-Identifier: GPL-3.0-only
// P1 regression: a connected-folder candidate with only an ID/known-hash path must
// show a visible click-time verification action (not a hidden/zero-sized button).
// Actual SHA-256 verification still happens on click; only a verified match earns
// "Open in Preview".
import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createServer} from "node:http";
import {mkdtemp, readFile, realpath, rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {browserAssets} from "../tools/modules.mjs";
import {g1m} from "./fixtures.mjs";

const good=g1m(), other=g1m({skeleton:1});
const hash=b=>createHash("sha256").update(b).digest("hex");
const target=(name,fileId,bytes)=>({id:name,name,aliases:[],variant:"Synthetic",status:"reference",
  evidence:"Synthetic test fixture",fileId,sha256:hash(bytes)});
const entries=[
  target("Unique","12345678",good), target("Duplicate","23456789",good),
  target("Renamed","34567890",other), target("Corrupt","45678901",Buffer.from("synthetic invalid model")),
];

test("catalog shows verify action before verification and Open in Preview after verified open", {timeout:180000}, async t=>{
  const executable=await findChromium();
  const profile=await mkdtemp(path.join(os.tmpdir(),"catalog-verify-p1-"));
  const server=createServer(async(req,res)=>{
    const name=new URL(req.url,"http://127.0.0.1").pathname.slice(1)||"index.html";
    if(req.method!=="GET"||!browserAssets.has(name)){res.writeHead(404).end();return;}
    try{
      let data;
      if(name.startsWith("fonts/")||name.startsWith("shared/")){
        try{data=await readFile(new URL("../"+name,import.meta.url));}
        catch(error){if(error.code!=="ENOENT")throw error;data=await readFile(new URL("../../../website/"+name,import.meta.url));}
      }else data=await readFile(new URL("../src/"+name,import.meta.url));
      if(name==="catalog.js"){
        const source=data.toString();
        const refStart=source.indexOf("export const referenceEntries = [");
        const researchStart=source.indexOf("export const researchReferenceEntries = [");
        const start=researchStart>=0?researchStart:refStart;
        const end=source.indexOf("const hashPattern",start);
        if(start<0||refStart<0||end<0)throw Error("Catalog fixture substitution failed");
        const fixture="export const researchReferenceEntries = [];\n"
          +"export const referenceEntries = "+JSON.stringify(entries)+";\n"
          +"export const allReferenceEntries = [...referenceEntries, ...researchReferenceEntries];\n";
        data=source.slice(0,start)+fixture+source.slice(end);
      }
      res.writeHead(200,{"Content-Type":browserAssets.get(name),"Cache-Control":"no-store"}).end(data);
    }catch(error){console.error("Fixture server:",name,error.message);res.writeHead(500).end();}
  });
  let launched,cdp;
  t.after(async()=>{
    if(cdp){try{await cdp.call("Browser.close");}catch{}cdp.close();}
    if(launched?.browser.exitCode===null&&launched.browser.signalCode===null)launched.browser.kill();
    if(launched)await Promise.race([launched.exited,new Promise(r=>setTimeout(r,3000))]);
    server.closeAllConnections();await new Promise(r=>server.close(r));
    const actual=await realpath(profile),parent=await realpath(os.tmpdir());
    if(path.dirname(actual)!==parent||!path.basename(actual).startsWith("catalog-verify-p1-"))throw Error("Unexpected profile path");
    await rm(actual,{recursive:true,force:true,maxRetries:6,retryDelay:200});
  });
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  launched=await launchChromium(executable,profile);
  cdp=await connectCDP(launched.endpoint);
  const {targetId}=await cdp.call("Target.createTarget",{url:"about:blank"});
  const {sessionId}=await cdp.call("Target.attachToTarget",{targetId,flatten:true});
  const send=(method,params={})=>cdp.call(method,params,sessionId);
  const evaluate=async expression=>{
    const r=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
    if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description??r.exceptionDetails.text);
    return r.result.value;
  };
  const wait=(expression,label)=>waitFor(()=>evaluate(expression),label,30000);
  const click=async selector=>{
    const box=await evaluate(`(async()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)return null;
      for(let parent=e.parentElement;parent;parent=parent.parentElement){
        const style=getComputedStyle(parent),scrolls=/(auto|scroll|hidden)/.test(style.overflowY)&&parent.scrollHeight>parent.clientHeight;
        if(scrolls){const r=e.getBoundingClientRect(),p=parent.getBoundingClientRect();parent.scrollTop+=(r.top+r.height/2)-(p.top+p.height/2);}
      }
      const r0=e.getBoundingClientRect();if(r0.top<0||r0.bottom>innerHeight)window.scrollBy(0,(r0.top+r0.height/2)-innerHeight/2);
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,w:r.width,h:r.height,
        top:r.top,bottom:r.bottom,left:r.left,right:r.right,hit:(()=>{const h=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {ok:e.contains(h),tag:h?.tagName,id:h?.id};})(),vw:innerWidth,vh:innerHeight};})()`);
    assert.ok(box?.w&&box.h&&box.top>=0&&box.bottom<=box.vh&&box.left>=0&&box.right<=box.vw,"visible control "+selector+" "+JSON.stringify(box));
    assert.equal(box.hit.ok,true,"actual pointer target "+selector+" "+JSON.stringify(box));
    await send("Input.dispatchMouseEvent",{type:"mousePressed",x:box.x,y:box.y,button:"left",clickCount:1});
    await send("Input.dispatchMouseEvent",{type:"mouseReleased",x:box.x,y:box.y,button:"left",clickCount:1});
  };
  const selectFolder=async(name,files)=>{
    const items=files.map(([filename,b])=>[name+"/"+filename,b.toString("base64")]);
    await evaluate(`(()=>{const dt=new DataTransfer();
      for(const [p,b] of ${JSON.stringify(items)}){
        const f=new File([Uint8Array.from(atob(b),c=>c.charCodeAt(0))],p.split("/").pop(),{lastModified:1700000000000});
        Object.defineProperty(f,"webkitRelativePath",{value:p});dt.items.add(f);
      }
      const input=document.querySelector("#folder-input");input.files=dt.files;input.dispatchEvent(new Event("change"));return true;
    })()`);
    await wait(`document.querySelector("#folder-status").textContent.includes("Found ") &&
      document.querySelector("#status-folder").textContent.includes(${JSON.stringify(name)})`,"folder indexed "+name);
  };
  const selectCatalogRow=async name=>{
    await click("#catalog-tab");
    const selector=`.asset-row[data-fixture="${name}"]`;
    const found=await evaluate(`(()=>{const e=[...document.querySelectorAll(".asset-row")].find(x=>x.querySelector(".asset-name")?.textContent===${JSON.stringify(name)});
      if(!e)return false;e.dataset.fixture=${JSON.stringify(name)};return true;})()`);
    assert.ok(found,"catalog row "+name);
    await click(selector);
  };

  await send("Page.enable");await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await send("Page.navigate",{url:"http://127.0.0.1:"+server.address().port+"/"});
  await wait('!!document.querySelector("#folder-remember") && !document.querySelector("#folder-remember").disabled',"viewer ready");

  // ID-only candidate: folder indexed by name gives fileId candidate, not pre-verified SHA.
  await selectFolder("UniqueFolder",[["a_12345678.g1m",other],["b_12345678.g1m",good]]);
  await selectCatalogRow("Unique");

  const pre = await evaluate(`(()=>{const open=document.querySelector("#catalog-open"); const manual=document.querySelector("#catalog-manual");
    const r=open.getBoundingClientRect(); return {openText:open.textContent, openHidden:open.hidden, manualText:manual?.textContent, manualHidden:manual?.hidden,
      instructions:document.querySelector("#catalog-instructions").textContent, w:r.width, h:r.height};})()`);
  assert.equal(pre.openHidden,false,"verify action visible for ID candidate");
  assert.equal(pre.openText,"Verify and open","preverification label is action, not verified claim");
  assert.ok(pre.w>0 && pre.h>0,"preverification action has visible bounding box");
  assert.match(pre.instructions,/local candidate/i,"instructions describe candidate");
  assert.doesNotMatch(pre.instructions,/verified local match was found/i,"must not claim verified before click-time verification");
  assert.equal(pre.manualText,"Open manually");
  assert.equal(pre.manualHidden,false);

  // Click-time verification must actually verify SHA-256 and open the right file.
  await click("#catalog-open");
  await wait('document.querySelector("#asset-title").textContent==="b_12345678.g1m"',"unique verified model opens after click-time verification");

  // After verified open, the catalog state for the same selection should present verified/open state.
  await click("#catalog-tab");
  await selectCatalogRow("Unique");
  const post = await evaluate(`(()=>{const open=document.querySelector("#catalog-open");
    return {openText:open.textContent, openHidden:open.hidden, instructions:document.querySelector("#catalog-instructions").textContent};})()`);
  assert.equal(post.openHidden,false);
  assert.equal(post.openText,"Open in Preview","verified local match uses Open in Preview");
  assert.match(post.instructions,/already open in Preview|verified matching file/i);
});
