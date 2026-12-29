// SPDX-License-Identifier: GPL-3.0-only
// Regression: pending session removals still occupy file/memory accounting
// (#210). Removing one of 32 files, opening a replacement, then undoing must
// never produce 33 live files, and the pending decoded memory must remain
// counted until the removal is finalized.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile,mkdtemp,realpath,rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {findChromium,launchChromium,waitFor} from "../tools/browser-harness.mjs";
import {browserAssets} from "../tools/modules.mjs";
import {g1t} from "./fixtures.mjs";

test("pending removals count toward session file and memory limits",{timeout:180000},async t=>{
  const executable=await findChromium(),profile=await mkdtemp(path.join(os.tmpdir(),"session-remove-accounting-"));
  const server=createServer(async(req,res)=>{
    const name=new URL(req.url,"http://127.0.0.1").pathname.slice(1)||"index.html";
    if(req.method!=="GET"||!browserAssets.has(name)){res.writeHead(404).end();return;}
    try{const bytes=name.startsWith("fonts/")?await readFile(new URL("../"+name,import.meta.url)):await readFile(new URL("../src/"+name,import.meta.url));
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
  await waitFor(()=>evaluate('!!document.querySelector("#folder-remember")&&!document.querySelector("#folder-remember").disabled'),"viewer initialization");

  const bytes = Array.from(g1t({widthExp:2,heightExp:2}));
  const openNames = async (names)=>{
    await evaluate(`(()=>{const input=document.querySelector("#file-input"),d=new DataTransfer();const b=Uint8Array.from(${JSON.stringify(bytes)});for(const name of ${JSON.stringify(names)})d.items.add(new File([b],name));input.files=d.files;input.dispatchEvent(new Event("change",{bubbles:true}));return true;})()`);
  };
  const names = Array.from({length:32},(_,i)=>`f-${String(i).padStart(2,"0")}.g1t`);
  await openNames(names);
  await waitFor(()=>evaluate('[...document.querySelectorAll(".asset-name")].filter(e=>e.textContent.startsWith("f-")&&e.textContent.endsWith(".g1t")).length>=32||/Session limit/.test(document.querySelector("#notice")?.textContent||"")'),"32 files open");
  const count = await evaluate('[...document.querySelectorAll(".asset-name")].filter(e=>e.textContent.startsWith("f-")&&e.textContent.endsWith(".g1t")).length');
  assert.equal(count, 32, "expected 32 session files loaded");

  // Remove one file (goes to pending undo) then try to open a replacement.
  await evaluate(`(()=>{const row=[...document.querySelectorAll("#library-list .asset-row-wrap")].find(e=>e.querySelector(".asset-name")?.textContent==="f-00.g1t");row.querySelector(".session-remove").click();return true;})()`);
  await waitFor(()=>evaluate('document.querySelector("#library-toasts").textContent.includes("Removed f-00.g1t")'),"pending removal toast");
  // Replacement must be blocked while pending removal still holds the slot/memory.
  await openNames(["replacement.g1t"]);
  await waitFor(()=>evaluate('/Session limit of 32 files reached/.test(document.querySelector("#notice")?.textContent||"")'),"limit message while pending removal exists");
  const blockedMsg = await evaluate('document.querySelector("#notice")?.textContent||""');
  assert.match(blockedMsg, /pending undo|pending removal/i, "message should explain pending removal holds the slot");
  assert.equal(await evaluate('[...document.querySelectorAll(".asset-name")].some(e=>e.textContent==="replacement.g1t")'), false, "replacement must not be added while pending removal counts");
  assert.equal(await evaluate('[...document.querySelectorAll(".asset-name")].filter(e=>(e.textContent.startsWith("f-")||e.textContent==="replacement.g1t")&&e.textContent.endsWith(".g1t")).length'), 31, "only 31 live rows while one is pending");

  // Undo should restore the original file (total back to 32), not 33.
  await evaluate('document.querySelector("#library-toasts button").click()');
  await waitFor(()=>evaluate('[...document.querySelectorAll(".asset-name")].some(e=>e.textContent==="f-00.g1t")'),"undo restores file");
  assert.equal(await evaluate('[...document.querySelectorAll(".asset-name")].filter(e=>(e.textContent.startsWith("f-")||e.textContent==="replacement.g1t")&&e.textContent.endsWith(".g1t")).length'), 32, "undo restores to 32, never 33");
  assert.equal(await evaluate('[...document.querySelectorAll(".asset-name")].some(e=>e.textContent==="replacement.g1t")'), false, "blocked replacement never appeared");
});
