// SPDX-License-Identifier: GPL-3.0-only
// Synthetic-file acceptance for session-row removal, undo and tablet controls.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,realpath,rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {findChromium,launchChromium,waitFor} from "../tools/browser-harness.mjs";
import {browserAssets} from "../tools/modules.mjs";
import {readBrowserAsset} from "../tools/browser-assets.mjs";
import {g1t} from "./fixtures.mjs";

test("session file remove and undo stays local and usable at tablet width",{timeout:180000},async t=>{
  const executable=await findChromium(),profile=await mkdtemp(path.join(os.tmpdir(),"library-remove-ui-"));
  const server=createServer(async(req,res)=>{
    const name=new URL(req.url,"http://127.0.0.1").pathname.slice(1)||"index.html";
    if(req.method!=="GET"||!browserAssets.has(name)){res.writeHead(404).end();return;}
    try{const bytes=await readBrowserAsset(name,import.meta.url);
      res.writeHead(200,{"Content-Type":browserAssets.get(name),"Cache-Control":"no-store"}).end(bytes);
    }catch{res.writeHead(500).end();}
  });
  let launched,ws,sessionId;
  t.after(async()=>{
    if(ws){try{ws.send(JSON.stringify({id:999999,method:"Browser.close"}));}catch{}ws.close();}
    if(launched){await Promise.race([launched.exited,new Promise(resolve=>setTimeout(resolve,3000))]);
      if(launched.browser.exitCode===null&&launched.browser.signalCode===null){launched.browser.kill();await launched.exited;}}
    server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
    const actual=await realpath(profile);assert.equal(path.dirname(actual),await realpath(os.tmpdir()));await rm(actual,{recursive:true,force:true,maxRetries:6,retryDelay:200});
  });
  await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
  launched=await launchChromium(executable,profile);ws=new WebSocket(launched.endpoint);
  await new Promise((resolve,reject)=>{ws.addEventListener("open",resolve,{once:true});ws.addEventListener("error",reject,{once:true});});
  let seq=0;const pending=new Map();ws.addEventListener("message",event=>{const msg=JSON.parse(event.data);if(!msg.id)return;const item=pending.get(msg.id);if(!item)return;pending.delete(msg.id);clearTimeout(item.timer);msg.error?item.reject(new Error(msg.error.message)):item.resolve(msg.result);});
  const call=(method,params={},sid)=>new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(new Error("CDP timeout: "+method));},15000);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params,...(sid?{sessionId:sid}:{})}));});
  const {targetId}=await call("Target.createTarget",{url:"http://127.0.0.1:"+server.address().port});
  ({sessionId}=await call("Target.attachToTarget",{targetId,flatten:true}));
  const send=(method,params={})=>call(method,params,sessionId);
  const evaluate=async expression=>{const result=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.text);return result.result.value;};
  await send("Page.enable");await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride",{width:768,height:900,deviceScaleFactor:1,mobile:false});
  await waitFor(()=>evaluate('!!document.querySelector("#folder-remember")&&!document.querySelector("#folder-remember").disabled'),"viewer initialization");
  await waitFor(()=>evaluate('[...document.styleSheets].some(s=>s.href?.endsWith("/style.css")&&s.cssRules.length>0)'),"viewer stylesheet");
  await evaluate('document.querySelector("#files-tab").click()');
  await waitFor(()=>evaluate('[...document.querySelectorAll(".asset-name")].some(e=>e.textContent==="Procedural gate")'),"session list initialization");
  const a=g1t({widthExp:2,heightExp:2}),b=g1t({widthExp:2,heightExp:2,blocks:Buffer.from([1,2,3,4,5,6,7,8])});
  const base64=x=>x.toString("base64");
  await evaluate(`(()=>{const input=document.querySelector("#file-input"),d=new DataTransfer();
    d.items.add(new File([Uint8Array.from(atob("${base64(a)}"),c=>c.charCodeAt(0))],"first-session.g1t"));
    d.items.add(new File([Uint8Array.from(atob("${base64(b)}"),c=>c.charCodeAt(0))],"second-session.g1t"));
    input.files=d.files;input.dispatchEvent(new Event("change",{bubbles:true}));return true;})()`);
  await waitFor(()=>evaluate('[...document.querySelectorAll(".asset-name")].some(e=>e.textContent==="second-session.g1t")||!!document.querySelector("#notice")?.textContent'),"synthetic session files or parse feedback");
  assert.equal(await evaluate('[...document.querySelectorAll(".asset-name")].some(e=>e.textContent==="second-session.g1t")'),true,await evaluate('document.querySelector("#notice")?.textContent||"file open did not finish"'));
  assert.equal(await evaluate('document.querySelector("#search").placeholder'),"Search files");
  assert.equal(await evaluate('document.querySelector("#search").getAttribute("aria-label")'),"Filter assets");
  for(const width of [601,768,850]){
    await send("Emulation.setDeviceMetricsOverride",{width,height:900,deviceScaleFactor:1,mobile:false});
    const fit=await evaluate('(()=>{const e=document.querySelector("#search"),s=getComputedStyle(e),c=document.createElement("canvas").getContext("2d");c.font=s.font;return {label:e.placeholder,available:e.clientWidth-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight),text:c.measureText(e.placeholder).width}})()');
    assert.ok(fit.text<=fit.available,`session placeholder fits at ${width}px: ${JSON.stringify(fit)}`);
  }
  await send("Emulation.setDeviceMetricsOverride",{width:768,height:900,deviceScaleFactor:1,mobile:false});
  const selectedRemove=await evaluate('(()=>{const row=document.querySelector("#library-list .asset-row-wrap.is-current"),button=row?.querySelector(".session-remove"),r=row?.getBoundingClientRect(),b=button?.getBoundingClientRect();return {label:button?.getAttribute("aria-label"),within:!!r&&!!b&&b.left>=r.left&&b.right<=r.right&&b.top>=r.top&&b.bottom<=r.bottom,fill:getComputedStyle(row).backgroundColor,plain:getComputedStyle(document.querySelector("#library-list .asset-row-wrap:not(.is-current)")).backgroundColor,className:row?.className,width:r?.width}})()');
  assert.equal(selectedRemove.label,"Remove second-session.g1t from session");assert.equal(selectedRemove.within,true,JSON.stringify(selectedRemove));assert.notEqual(selectedRemove.fill,selectedRemove.plain,"the selected row is filled "+JSON.stringify(selectedRemove));
  assert.equal(await evaluate('getComputedStyle(document.querySelector("#files-tab")).overflowWrap'),"normal");
  await evaluate('document.querySelector("#type-filter").value="texture";document.querySelector("#type-filter").dispatchEvent(new Event("change",{bubbles:true}))');
  const first='document.querySelector("#library-list .asset-row-wrap:has(.asset-name[title=\"first-session.g1t\"])")';
  const rows=await evaluate('([...document.querySelectorAll("#library-list .asset-row")].filter(e=>e.textContent.includes("session.g1t")).length)');
  assert.equal(rows,2);
  await evaluate('(()=>{const row=[...document.querySelectorAll("#library-list .asset-row-wrap")].find(e=>e.querySelector(".asset-name")?.textContent==="first-session.g1t");row.querySelector(".session-remove").click();return true;})()');
  assert.equal(await evaluate('[...document.querySelectorAll(".asset-name")].some(e=>e.textContent==="first-session.g1t")'),false);
  assert.equal(await evaluate('document.querySelector("#library-toasts").textContent.includes("Removed first-session.g1t")'),true);
  await evaluate('document.querySelector("#search").value="session.g1t";document.querySelector("#search").dispatchEvent(new Event("input",{bubbles:true}))');
  await evaluate('(()=>{const row=[...document.querySelectorAll("#library-list .asset-row-wrap")].find(e=>e.querySelector(".asset-name")?.textContent==="second-session.g1t");row.querySelector(".session-remove").click();return true;})()');
  assert.equal(await evaluate('document.querySelector("#library-toasts").children.length'),2);
  await evaluate('([...document.querySelectorAll("#library-toasts button")].find(b=>b.getAttribute("aria-label")==="Undo removal of first-session.g1t")).click()');
  assert.equal(await evaluate('[...document.querySelectorAll(".asset-name")].some(e=>e.textContent==="first-session.g1t")'),true);
  assert.equal(await evaluate('[...document.querySelectorAll(".asset-name")].some(e=>e.textContent==="second-session.g1t")'),false);
  assert.equal(await evaluate('document.querySelector("#search").value'),"session.g1t");
  await evaluate('document.querySelector("#library-toasts button").click()');
  assert.equal(await evaluate('[...document.querySelectorAll(".asset-name")].some(e=>e.textContent==="second-session.g1t")'),true);
  assert.deepEqual(await evaluate('[...document.querySelectorAll("#library-list .asset-name")].map(e=>e.textContent).filter(x=>x.endsWith("session.g1t"))'),["first-session.g1t","second-session.g1t"],"multiple Undo restores original session order");
  await evaluate('document.querySelector("#search").value="";document.querySelector("#search").dispatchEvent(new Event("input",{bubbles:true}))');
  await evaluate('document.querySelector("#collapse-library").click()');
  assert.equal(await evaluate('document.body.classList.contains("library-collapsed")&&getComputedStyle(document.querySelector("#expand-library")).display==="grid"'),true);
  await evaluate('document.querySelector("#expand-library").click()');
  assert.equal(await evaluate('!document.body.classList.contains("library-collapsed")'),true);
  // Keyboard activation uses the same accessible remove and Undo buttons.
  await evaluate(`(()=>{const row=[...document.querySelectorAll("#library-list .asset-row-wrap")].find(e=>e.querySelector(".asset-name")?.textContent==="second-session.g1t");const b=row.querySelector(".session-remove");if(b.getAttribute("aria-label")!=="Remove second-session.g1t from session")throw Error("missing accessible remove name");b.focus();return true;})()`);
  assert.equal(await evaluate('document.activeElement.getAttribute("aria-label")'),"Remove second-session.g1t from session");
  const enter={key:"Enter",code:"Enter",windowsVirtualKeyCode:13,nativeVirtualKeyCode:13};
  await send("Input.dispatchKeyEvent",{type:"keyDown",...enter,text:"\r"});
  await send("Input.dispatchKeyEvent",{type:"keyUp",...enter});
  await waitFor(()=>evaluate('document.querySelector("#library-toasts button")?.getAttribute("aria-label")==="Undo removal of second-session.g1t"'),"keyboard session removal");
  assert.equal(await evaluate('document.querySelector("#library-toasts button")?.getAttribute("aria-label")'),"Undo removal of second-session.g1t");
  assert.notEqual(await evaluate('document.activeElement.tagName'),"BODY","keyboard removal keeps focus in the list or Undo toast");
  await evaluate('([...document.querySelectorAll("#library-list .asset-row-wrap")].find(e=>e.querySelector(".asset-name")?.textContent==="first-session.g1t").querySelector(".asset-row")).click()');
  await evaluate('document.querySelector("#library-toasts button").click()');
  assert.equal(await evaluate('document.querySelector("#asset-title").textContent'),"first-session.g1t","Undo preserves an explicit active selection made after removal");
  assert.equal(await evaluate('document.activeElement.getAttribute("aria-label")'),"Remove second-session.g1t from session","Undo returns focus to the restored file action");
  assert.equal(await evaluate('document.querySelector("#type-filter").value'),"texture");
  const removeByName=name=>evaluate(`(()=>{const row=[...document.querySelectorAll("#library-list .asset-row-wrap")].find(e=>e.querySelector(".asset-name")?.textContent===${JSON.stringify(name)});row.querySelector(".session-remove").click();return true;})()`);
  const undoByName=name=>evaluate(`document.querySelector('[aria-label="Undo removal of ${name}"]').click();true`);
  await removeByName("first-session.g1t");await removeByName("second-session.g1t");
  await undoByName("second-session.g1t");await undoByName("first-session.g1t");
  assert.deepEqual(await evaluate('[...document.querySelectorAll("#library-list .asset-name")].map(e=>e.textContent).filter(x=>x.endsWith("session.g1t"))'),["first-session.g1t","second-session.g1t"],"reverse Undo order also preserves session order");
  await evaluate('(()=>{const native=window.setTimeout.bind(window);let undoTimer=0;window.setTimeout=(fn,ms,...args)=>native(fn,ms===8000?(++undoTimer===1?100:1000):ms,...args);return true;})()');
  await removeByName("first-session.g1t");await removeByName("second-session.g1t");
  await evaluate('document.querySelectorAll("#library-toasts button")[1]?.focus();true');
  await new Promise(resolve=>setTimeout(resolve,180));
  assert.equal(await evaluate('document.querySelector("#library-toasts button")?.getAttribute("aria-label")'),"Undo removal of second-session.g1t","the later Undo stays available after the first expires");
  assert.equal(await evaluate('document.activeElement.getAttribute("aria-label")'),"Undo removal of second-session.g1t","focus returns to the recreated Undo button");
  await new Promise(resolve=>setTimeout(resolve,900));
  assert.notEqual(await evaluate('document.activeElement.tagName'),"BODY","when the remaining Undo expires focus returns to the file list");
  await evaluate('document.querySelector("#clear").click()');
  await waitFor(()=>evaluate('![...document.querySelectorAll(".asset-name")].some(e=>e.textContent.includes("session.g1t"))'),"clear session files");
  assert.equal(await evaluate('document.querySelector("#library-toasts").children.length'),0);
  assert.equal(await evaluate('document.querySelector("#type-filter").value'),"texture");
  await evaluate('document.querySelector("#search").value="no-such-session-file";document.querySelector("#search").dispatchEvent(new Event("input",{bubbles:true}))');
  assert.equal(await evaluate('document.querySelector("#library-list .px-empty-message")?.textContent'),"No matching files.");
  assert.match(await evaluate('document.querySelector("#library-list .px-hint").textContent'),/Try a shorter name or ID/);
  await evaluate('document.querySelector("#library-list .empty-list button").click();true');
  assert.equal(await evaluate('document.querySelector("#type-filter").value'),"all");
  assert.equal(await evaluate('document.querySelector("#search").value'),"");
  await evaluate('document.querySelector("#search").value="session.g1t";document.querySelector("#search").dispatchEvent(new Event("input",{bubbles:true}))');
});
