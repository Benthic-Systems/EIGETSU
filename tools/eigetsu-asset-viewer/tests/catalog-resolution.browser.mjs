// SPDX-License-Identifier: GPL-3.0-only
// Exercises the shipped UI in an isolated headless profile using only
// generated models, a corrupt byte string and a synthetic catalog.
import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createServer} from "node:http";
import {deflateSync} from "node:zlib";
import {mkdtemp, readFile, realpath, rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {browserAssets} from "../tools/modules.mjs";
import {g1m} from "./fixtures.mjs";

const good=g1m(), other=g1m({skeleton:1}), corrupt=Buffer.from("synthetic invalid model");
const archived=g1m({start:1});
// Independent synthetic FData writer with compressed chunks.
function archiveFixture(records){
  const parts=records.map(([id,data])=>{
    const chunks=[];
    for(let p=0;p<data.length;p+=16384){
      const compressed=deflateSync(data.subarray(p,p+16384)),prefix=Buffer.alloc(4);
      prefix.writeUInt32LE(compressed.length);chunks.push(prefix,compressed);
    }
    const packed=Buffer.concat(chunks),span=48+packed.length,part=Buffer.alloc(Math.ceil(span/16)*16);
    part.write("IDRK0000");part.writeBigUInt64LE(BigInt(part.length),8);
    part.writeBigUInt64LE(BigInt(packed.length),16);part.writeBigUInt64LE(BigInt(data.length),24);
    part.writeUInt32LE(1,32);part.writeUInt32LE(id,36);part.writeUInt32LE(0x563bdef1,40);
    part.writeUInt32LE(1<<20,44);
    // Payload ends at the declared span, with padding before it.
    packed.copy(part,part.length-packed.length);return part;
  });
  return Buffer.concat([Buffer.alloc(16),...parts]);
}
const hash=b=>createHash("sha256").update(b).digest("hex");
const target=(name,fileId,bytes)=>({id:name,name,aliases:[],variant:"Synthetic",status:"reference",
  evidence:"Synthetic test fixture",fileId,sha256:hash(bytes)});
const entries=[
  target("Unique","12345678",good), target("Duplicate","23456789",good),
  target("Renamed","34567890",other), target("Corrupt","45678901",corrupt),
  target("Slow","56789012",good),target("Archive","67890123",archived)
];

test("catalog resolution in the browser uses verified local payloads and respects navigation", {timeout:180000}, async t=>{
  const executable=await findChromium();
  const profile=await mkdtemp(path.join(os.tmpdir(),"catalog-resolution-"));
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
        // Preserve exports: app.js imports allReferenceEntries (and referenceEntries).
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
    if(path.dirname(actual)!==parent||!path.basename(actual).startsWith("catalog-resolution-"))throw Error("Unexpected profile path");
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
    const box=await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)return null;
      e.scrollIntoView({block:"center"});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,w:r.width,h:r.height};})()`);
    assert.ok(box?.w&&box.h,"visible control "+selector);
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
      document.querySelector("#topbar-folder-name").textContent.includes(${JSON.stringify(name)})`,"folder indexed "+name);
  };
  const selectCatalog=async name=>{
    await click("#catalog-tab");
    const selector=`.asset-row[data-fixture="${name}"]`;
    const found=await evaluate(`(()=>{const e=[...document.querySelectorAll(".asset-row")].find(x=>x.querySelector(".asset-name")?.textContent===${JSON.stringify(name)});
      if(!e)return false;e.dataset.fixture=${JSON.stringify(name)};return true;})()`);
    assert.ok(found,"catalog row "+name);await click(selector);
  };
  const title=()=>evaluate('document.querySelector("#asset-title").textContent');
  const message=()=>evaluate('document.querySelector("#catalog-message").textContent');
  await send("Page.enable");await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await send("Page.navigate",{url:"http://127.0.0.1:"+server.address().port+"/"});
  try{await wait('!!document.querySelector("#folder-remember") && !document.querySelector("#folder-remember").disabled',"viewer ready");}
  catch(error){throw Error(error.message+" "+JSON.stringify(await evaluate('({url:location.href,state:document.readyState,title:document.title,body:document.body?.innerText.slice(0,250),resources:performance.getEntriesByType("resource").filter(x=>x.responseStatus>=400).map(x=>x.name)})')));}

  await selectFolder("UniqueFolder",[["a_12345678.g1m",other],["b_12345678.g1m",good]]);
  await selectCatalog("Unique");
  await wait('document.querySelector("#asset-title").textContent==="b_12345678.g1m"',"unique verified model opens");
  const previous=await title(), openedHash=await evaluate("location.hash");
  assert.ok(openedHash.includes("asset=")||openedHash.includes("file="),"opened selection has a history link");
  const initialHistory=await send("Page.getNavigationHistory");
  assert.ok(initialHistory.currentIndex>0);
  await send("Page.navigateToHistoryEntry",{entryId:initialHistory.entries[initialHistory.currentIndex-1].id});
  await wait(`location.href===${JSON.stringify(initialHistory.entries[initialHistory.currentIndex-1].url)}`,"back restored");
  await send("Page.navigateToHistoryEntry",{entryId:initialHistory.entries[initialHistory.currentIndex].id});
  await wait(`location.hash===${JSON.stringify(openedHash)} && document.querySelector("#asset-title").textContent===${JSON.stringify(previous)}`,"forward restored");

  await selectFolder("ArchiveFolder",[["synthetic.fdata",archiveFixture([[0x67890123,other],[0x67890123,archived]])]]);
  await selectCatalog("Archive");
  await wait('document.querySelector("#asset-title").textContent==="0x67890123.g1m"',"decoded archive payload opens");
  const archiveTitle=await title();

  await selectFolder("DuplicateFolder",[["a_23456789.g1m",good],["b_23456789.g1m",good]]);
  await selectCatalog("Duplicate");
  await wait('document.querySelector("#catalog-message").textContent.includes("uniquely verified")',"duplicate payload chooser");
  assert.equal(await title(),archiveTitle);

  await selectFolder("RenameFolder",[["renamed.g1m",other]]);
  await selectCatalog("Renamed");
  await wait('document.querySelector("#catalog-message").textContent.includes("open it explicitly")',"renamed fallback");
  assert.equal(await title(),archiveTitle);
  await click("#folder-tab");
  await wait('!![...document.querySelectorAll(".asset-row")].find(x=>x.textContent.includes("renamed.g1m"))',"renamed folder row");
  await evaluate(`(()=>{const row=[...document.querySelectorAll(".asset-row")].find(x=>x.textContent.includes("renamed.g1m"));row.dataset.fixture="renamed";})()`);
  await click('.asset-row[data-fixture="renamed"]');
  await wait('document.querySelector("#asset-title").textContent==="renamed.g1m"',"explicit renamed open");
  await evaluate(`(()=>{window.__renamedReads=0;const read=File.prototype.arrayBuffer;
    File.prototype.arrayBuffer=function(){if(this.name==="renamed.g1m")window.__renamedReads++;return read.call(this);};})()`);
  await selectCatalog("Renamed");
  await wait('window.__renamedReads>0 && document.querySelector("#files-tab").getAttribute("aria-pressed")==="true"',"known renamed hash reverified");
  assert.equal(await title(),"renamed.g1m");

  await selectFolder("CorruptFolder",[["bad_45678901.g1m",corrupt]]);
  await selectCatalog("Corrupt");
  await wait('document.querySelector("#catalog-message").textContent.includes("could not be read or decoded")',"corrupt model rejected");
  assert.equal(await title(),"renamed.g1m");

  await selectFolder("SlowFolder",[["slow_56789012.g1m",good]]);
  await evaluate(`(()=>{const read=File.prototype.arrayBuffer;window.__started=false;
    File.prototype.arrayBuffer=function(){if(this.name!=="slow_56789012.g1m")return read.call(this);
      window.__started=true;return new Promise(resolve=>{window.__release=()=>read.call(this).then(resolve);});};})()`);
  await selectCatalog("Slow");
  await wait("window.__started===true","delayed read started");
  await click("#files-tab");
  await evaluate("window.__release();true");
  await wait('document.querySelector("#files-tab").getAttribute("aria-pressed")==="true"',"navigation wins");
  await new Promise(r=>setTimeout(r,300));
  assert.equal(await title(),"renamed.g1m");
});
