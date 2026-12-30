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
function wishElement(hex,payload){return Buffer.concat([Buffer.from(hex,"hex"),Buffer.from([0x80|payload.length]),payload]);}
function wishUint(value,length=1){const out=Buffer.alloc(length);for(let i=length-1;i>=0;i--){out[i]=value&255;value=Math.floor(value/256);}return out;}
function wishWebm(){
  const text=s=>Buffer.from(s,"latin1");
  const ebml=wishElement("1a45dfa3",Buffer.concat([wishElement("4282",text("webm")),wishElement("4287",wishUint(4))]));
  const info=wishElement("1549a966",wishElement("4489",Buffer.from([0x40,0xc8,0x1c,0x80,0,0,0,0])));
  const video=wishElement("e0",Buffer.concat([wishElement("b0",wishUint(1920,2)),wishElement("ba",wishUint(1080,2))]));
  const track=wishElement("ae",Buffer.concat([wishElement("83",wishUint(1)),wishElement("86",text("V_VP9")),video]));
  const tracks=wishElement("1654ae6b",track);
  const segment=Buffer.concat([Buffer.from("18538067ff","hex"),info,tracks,Buffer.from("1f43b67580","hex")]);
  return Buffer.concat([ebml,segment]);
}
const hash=b=>createHash("sha256").update(b).digest("hex");
const wishBytes=wishWebm(),wishHash=hash(wishBytes);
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
        const source=data.toString().replace("72c87e7f10fc8742f1aa630ffb26b5dfc883005cf6c508df6cf66591c7fade28",wishHash);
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
    // Center the target in every scrollable ancestor, then wait for layout
    // before measuring the pointer location.
    const box=await evaluate(`(async()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)return null;
      for(let parent=e.parentElement;parent;parent=parent.parentElement){
        const style=getComputedStyle(parent),scrolls=/(auto|scroll|hidden)/.test(style.overflowY)&&parent.scrollHeight>parent.clientHeight;
        if(scrolls){const r=e.getBoundingClientRect(),p=parent.getBoundingClientRect();parent.scrollTop+=(r.top+r.height/2)-(p.top+p.height/2);}
      }
      const r0=e.getBoundingClientRect();if(r0.top<0||r0.bottom>innerHeight)window.scrollBy(0,(r0.top+r0.height/2)-innerHeight/2);
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      // Browser Back can restore its previous scroll position after the first layout pass.
      for(let parent=e.parentElement;parent;parent=parent.parentElement){
        const style=getComputedStyle(parent),scrolls=/(auto|scroll|hidden)/.test(style.overflowY)&&parent.scrollHeight>parent.clientHeight;
        if(scrolls){const r=e.getBoundingClientRect(),p=parent.getBoundingClientRect();parent.scrollTop+=(r.top+r.height/2)-(p.top+p.height/2);}
      }
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));      const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,w:r.width,h:r.height,
        top:r.top,bottom:r.bottom,left:r.left,right:r.right,hit:(()=>{const h=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {ok:e.contains(h),tag:h?.tagName,id:h?.id,cls:h?.className};})(),viewportHeight:innerHeight,viewportWidth:innerWidth,ancestors:(()=>{const a=[];for(let p=e.parentElement;p;p=p.parentElement){const q=p.getBoundingClientRect();a.push({tag:p.tagName,id:p.id,cls:p.className,top:q.top,height:q.height,client:p.clientHeight,scroll:p.scrollHeight,st:p.scrollTop,overflow:getComputedStyle(p).overflowY});}return a;})()};})()`);
    assert.ok(box?.w&&box.h&&box.top>=0&&box.bottom<=box.viewportHeight&&box.left>=0&&box.right<=box.viewportWidth,"visible control "+selector+" "+JSON.stringify(box));
    assert.equal(box.hit.ok,true,"actual pointer target "+selector+" "+JSON.stringify(box));
    await send("Input.dispatchMouseEvent",{type:"mousePressed",x:box.x,y:box.y,button:"left",clickCount:1});
    await send("Input.dispatchMouseEvent",{type:"mouseReleased",x:box.x,y:box.y,button:"left",clickCount:1});
  };  const ensurePreview=async()=>{
    const inBrowse=await evaluate('["catalog","folder"].includes(document.querySelector(".workspace").dataset.libraryView)');
    if(inBrowse){await click("#preview-shortcut");await wait('!["catalog","folder"].includes(document.querySelector(".workspace").dataset.libraryView)',"preview visible");}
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
  const selectCatalog=async name=>{
    await click("#catalog-tab");
    const selector=`.asset-row[data-fixture="${name}"]`;
    const found=await evaluate(`(()=>{const e=[...document.querySelectorAll(".asset-row")].find(x=>x.querySelector(".asset-name")?.textContent===${JSON.stringify(name)});
      if(!e)return false;e.dataset.fixture=${JSON.stringify(name)};return true;})()`);
    assert.ok(found,"catalog row "+name);await click(selector);await click("#catalog-open");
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
  await click('.asset-row[data-fixture="renamed"]');await click("#folder-selection-open");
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
  await ensurePreview();
  await click("#files-tab");
  await evaluate("window.__release();true");
  await wait('document.querySelector("#files-tab").getAttribute("aria-pressed")==="true"',"navigation wins");
  await new Promise(r=>setTimeout(r,300));
  assert.equal(await title(),"renamed.g1m");

  // A failed bounded header read remains a relevant uniqueness candidate.
  await evaluate('(()=>{const arrayBuffer=File.prototype.arrayBuffer,slice=File.prototype.slice;File.prototype.arrayBuffer=function(){if(this.webkitRelativePath.includes("/unreadable/"))return Promise.reject(Error("synthetic denied read"));return arrayBuffer.call(this);};File.prototype.slice=function(...args){const blob=slice.apply(this,args);if(this.webkitRelativePath.includes("/unreadable/"))return {arrayBuffer:()=>Promise.reject(Error("synthetic denied header"))};return blob;};})()');
  await selectFolder("WishDuplicate",[["readable/da4428a1.bin",wishBytes],["unreadable/da4428a1.bin",wishBytes]]);
  await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:true});
  const selectWish=async()=>{
    await click("#catalog-tab");
    await evaluate('document.querySelector("#search").value="A Wish";document.querySelector("#search").dispatchEvent(new Event("input"));true');
    await wait('!![...document.querySelectorAll("#library-list .asset-row")].find(e=>e.textContent.includes("A Wish"))',"A Wish catalog row");
    await evaluate('(()=>{const row=[...document.querySelectorAll("#library-list .asset-row")].find(e=>e.textContent.includes("A Wish"));row.dataset.fixture="wish";return true;})()');
    await click('.asset-row[data-fixture="wish"]');
    await click("#catalog-open");
  };
  await selectWish();
  await wait('document.querySelector("#catalog-message").textContent.includes("A candidate could not be read")',"unreadable duplicate fails closed");
  assert.equal(await title(),"renamed.g1m");
  assert.equal(await evaluate('document.querySelector("#catalog-open").textContent'),"Choose local file manually","unreadable identity offers explicit fallback");
  await click("#catalog-open");
  assert.equal(await evaluate('document.querySelector("#movie-link-dialog").open'),true,"fallback opens the local file chooser");
  await evaluate('window.showOpenFilePicker=undefined;window.__movieManualPicker=false;document.querySelector("#movie-link-input").click=()=>{window.__movieManualPicker=true;};true');
  await click("#movie-link-choose");
  await wait("window.__movieManualPicker===true","manual chooser requested despite saved bookmark");
  await evaluate(`(()=>{
    document.querySelector("#movie-link-name").value="Saved bookmark";
    const transfer=new DataTransfer();transfer.items.add(new File([Uint8Array.from(atob(${JSON.stringify(wishBytes.toString("base64"))}),c=>c.charCodeAt(0))],"bookmark.webm",{type:"video/webm",lastModified:1700000000000}));
    const input=document.querySelector("#movie-link-input");input.files=transfer.files;input.dispatchEvent(new Event("change"));return true;
  })()`);
  await wait('!document.querySelector("#movie-link-save").disabled',"bookmark candidate verified");
  await click("#movie-link-save");
  await wait('!document.querySelector("#movie-link-dialog").open',"separate movie bookmark saved");
  assert.equal(await evaluate('document.querySelector("#catalog-open").textContent'),"Choose local file manually","bookmark does not replace manual fallback action");

  // Hold the exact candidate hash while the real mobile Back control is used.
  await selectFolder("WishUnique",[["da4428a1.bin",wishBytes]]);
  await evaluate('(()=>{const subtle=crypto.subtle,original=subtle.digest.bind(subtle);window.__holdWishHash=true;window.__wishHashStarted=false;subtle.digest=(algorithm,bytes)=>{if(window.__holdWishHash&&!window.__wishHashStarted){window.__wishHashStarted=true;return new Promise(resolve=>window.__releaseWishHash=()=>original(algorithm,bytes).then(resolve));}return original(algorithm,bytes);};})()');
  await selectWish();
  await wait("window.__wishHashStarted===true","held A Wish hash");
  await click("#catalog-back");
  await evaluate("window.__holdWishHash=false;window.__releaseWishHash();true");
  await wait('document.querySelector(".workspace").dataset.mobilePanel==="library"',"Back returns to catalog list");
  await new Promise(r=>setTimeout(r,300));
  assert.equal(await evaluate('document.querySelector("#catalog-tab").getAttribute("aria-pressed")'),"true");
  assert.equal(await title(),"renamed.g1m","stale hash cannot override Back");
  await evaluate('document.querySelector("#clear").click();true');
  await selectFolder("WishSecondReadFailure",[["da4428a1.bin",wishBytes]]);
  await evaluate('(()=>{const arrayBuffer=File.prototype.arrayBuffer;window.__wishExactReads=0;File.prototype.arrayBuffer=function(...args){if(this.name==="da4428a1.bin"&&++window.__wishExactReads===2)return Promise.reject(Error("synthetic second read failure"));return arrayBuffer.apply(this,args);};})()');
  await selectWish();
  await wait('document.querySelector("#catalog-open").textContent==="Choose local file manually" && document.querySelector("#catalog-message").textContent.includes("could not be read again")',"second read failure offers manual fallback");
  await click("#catalog-open");
  assert.equal(await evaluate('document.querySelector("#movie-link-dialog").open'),true,"manual fallback opens the chooser even when a bookmark exists");
  assert.equal(await evaluate('document.querySelector("#movie-link-name").value'),"Saved bookmark","bookmark remains available separately");
  await click("#movie-link-close");
  await selectFolder("WishUnique",[["da4428a1.bin",wishBytes]]);
  await selectWish();
  await wait('document.querySelector("#files-tab").getAttribute("aria-pressed")==="true" && document.querySelector("#asset-title").textContent==="A Wish"',"unique exact match opens A Wish");
  // Imported inventory models use the same explicit SHA-256 folder resolver.
  await evaluate('document.querySelector("#clear").click();true');
  await selectFolder("ImportedFolder",[["unique_11111111.g1m",good],["duplicateA_22222222.g1m",other],["duplicateB_22222222.g1m",other]]);
  const importedArchive="ImportedFolder/data.fdata";
  const importedEntries=[
    {fileId:"11111111",typeId:"563bdef1",ext:"g1m",size:good.length,sha256:hash(good),archive:importedArchive,offset:16},
    {fileId:"22222222",typeId:"563bdef1",ext:"g1m",size:other.length,sha256:hash(other),archive:importedArchive,offset:32},
    {fileId:"33333333",typeId:"563bdef1",ext:"g1m",size:other.length,sha256:"f".repeat(64),archive:importedArchive,offset:48}
  ];
  const importedText=[
    JSON.stringify({kind:"meta",schema:"eigetsu-catalog/2",generated:"2026-12-29T00:00:00.000Z",source:{entries:3,archives:1,extensions:1,bytes:good.length+other.length*2,duplicateGroups:0,duplicateRows:0},archives:{[importedArchive]:{bytes:1,sha256:"0".repeat(64)}}}),
    ...importedEntries.map(entry=>JSON.stringify({kind:"asset",fileId:entry.fileId,typeId:entry.typeId,ext:entry.ext,size:entry.size,sha256:entry.sha256,archive:entry.archive,offset:entry.offset}))
  ].join("\n");
  await evaluate(`(()=>{const transfer=new DataTransfer();transfer.items.add(new File([${JSON.stringify(importedText)}],"imported-catalog.jsonl"));const input=document.querySelector("#catalog-input");input.files=transfer.files;input.dispatchEvent(new Event("change"));return true;})()`);
  await wait('document.querySelector("#catalog-import-status").textContent.includes("Loaded")',"imported catalog loaded with fresh session");
  await evaluate('document.querySelector("#catalog-tab").click();document.querySelector("#search").value="";document.querySelector("#search").dispatchEvent(new Event("input"));window.__manualPicker=false;document.querySelector("#file-input").click=()=>{window.__manualPicker=true;};true');
  const beforeInventoryOpen=await title();
  await evaluate('(()=>{const row=[...document.querySelectorAll("#library-list .asset-row")].find(row=>row.title.includes("11111111"));if(!row)throw Error("unique row missing");row.click();return true;})()');
  assert.equal(await title(),beforeInventoryOpen,"selecting an imported inventory row does not open it");
  await click("#asset-open");
  await wait('document.querySelector("#asset-title").textContent==="unique_11111111.g1m" || !document.querySelector("#asset-message").textContent.startsWith("Checking")',"explicit imported Open completes resolution");
  assert.equal(await title(),"unique_11111111.g1m",await evaluate('document.querySelector("#asset-message").textContent'));
  assert.equal(await evaluate("window.__manualPicker"),false,"verified folder match does not fall through to the file picker");
  await click("#catalog-tab");
  await evaluate('(()=>{const row=[...document.querySelectorAll("#library-list .asset-row")].find(row=>row.title.includes("22222222"));if(!row)throw Error("duplicate row missing");row.click();return true;})()');
  await click("#asset-open");
  await wait('document.querySelector("#asset-message").textContent.includes("uniquely verified")',"imported duplicate candidates stay ambiguous");
  assert.equal(await title(),"unique_11111111.g1m","ambiguous imported matches do not change the open model");
  assert.equal(await evaluate("window.__manualPicker"),false,"ambiguous imported matches do not silently open another file");
  await click("#catalog-tab");
  await evaluate('(()=>{const rows=[...document.querySelectorAll("#library-list .asset-row")];const row=rows.find(row=>row.title.includes("33333333"));if(!row)throw Error(JSON.stringify(rows.map(row=>({title:row.title,text:row.textContent}))));row.click();return true;})()');
  await click("#asset-open");
  assert.equal(await evaluate("window.__manualPicker"),true,"hash mismatch is rejected before offering manual verification");
  assert.equal(await title(),"unique_11111111.g1m","mismatched imported file is never opened");
  await evaluate('document.querySelector("#file-input").dispatchEvent(new Event("cancel"));delete document.querySelector("#file-input").click;true');
  await send("Page.reload");
  await wait('document.readyState==="complete" && document.querySelector("#catalog-tab")',"reload restores the built-in catalog");
  await selectFolder("WishSecondReadFailure",[["da4428a1.bin",wishBytes]]);
  await evaluate('(()=>{const arrayBuffer=File.prototype.arrayBuffer;window.__wishExactReads=0;File.prototype.arrayBuffer=function(...args){if(this.name==="da4428a1.bin"&&++window.__wishExactReads===2)return Promise.reject(Error("synthetic second read failure"));return arrayBuffer.apply(this,args);};})()');
  await selectWish();
  await wait('document.querySelector("#catalog-open").textContent==="Choose local file manually" && document.querySelector("#catalog-message").textContent.includes("could not be read again")',"second read failure offers manual fallback");
  await click("#catalog-open");
  assert.equal(await evaluate('document.querySelector("#movie-link-dialog").open'),true,"manual fallback opens the chooser even when a bookmark exists");
  assert.equal(await evaluate('document.querySelector("#movie-link-name").value'),"Saved bookmark","bookmark remains available separately");
  await click("#movie-link-close");
  await selectFolder("WishUnique",[["da4428a1.bin",wishBytes]]);
  await selectWish();
});
