// SPDX-License-Identifier: GPL-3.0-only
// Regression #211: a delayed discovered-motion load must not apply after a newer
// motion-discovery generation invalidates it. Synthetic G1M/G1A only.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile,mkdtemp,realpath,rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {findChromium,launchChromium,waitFor} from "../tools/browser-harness.mjs";
import {browserAssets} from "../tools/modules.mjs";

const MODEL_B64 = "X00xRzkzMDCYAgAAGAAAAAAAAAACAAAAU00xRzIzMDCAAAAAIAAAAAAAAAACAAIAAAAAAAAAAQAAAIA/AACAPwAAgD//////AAAAAAAAAAAAAAAAAACAPwAAAAAAAAAAAAAAAAAAAAAAAIA/AACAPwAAgD8AAAAAAAAAAAAAAAAAAAAAAACAPwAAAAAAAAAAAAAAAAAAAABHTTFHNTQwMAACAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAUAAAAEAAEA/AAAAAIAAAAAAAAAMAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIA/AAAAAAAAAAAAAIA/AAAAAAAAAAAAAAAAAACAPwAAAAAAAAAAAAAAAAAAAAAAAIA/AACAPwAAAAAAAIA/AAAAAAAAAAAAAAAAAACAPwAAgD8AAAAAAAAAAAAAAAAAAIA/AACAPwAAgD8AAIA/AAAAAAAAAAAAAAAAAAAAAAAAgD8AAAAAAAAAAAAAAAAAAIA/AAAAAAAAgD8AAIA/AAAAAAAAAAAAAAAAAAAAAAQAAAAEAAAAAAAAAAMAAAADAAAAAwAAAAMAAAAFAAEARAAAAAEAAAACAAAAAAAAAAEAAAAFAAAAAAAAAAIAAAAAAAwAAgADAAAAGAABAAUAAAAgAAMAAQABAAAABQACAAcAAQAkAAAAAQAAAAYAAAAQAAAAAAAAAAAAAQACAAAAAgADAAgAAQBEAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAAAAMAAAAAAAAABAAAAAAAAAAGAAAABgABACgAAAABAAAAAgAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAQAAAA==";
const MOTION_B64 = "X0ExRzI0MDAAAAAAAAAAAAAAgD8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAABAAAAAAAAAAYAAAACAAAABgAAAAIAAAAJAAAAAgAAAAwAAAACAAAADwAAAAIAAAASAAAAAgAAABUAAAACAAAAGAAAAAIAAAAbAAAAAgAAAB4AAAACAAAAIQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgD8AAAAAAAAAAAAAAAAAAIA/AAAAAAAAgD8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAgD8AAAAAAAAAAAAAAAAAAIA/AAAAAAAAgD8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAgD8AAAAAAAAAAAAAAAAAAIA/AAAAAAAAgD8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgD8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgD8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgD8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAgD8AAAAAAAAAAAAAAAAAAIA/AAAAAAAAgD8AAAAAAAAAAAAAAAAAAAAAAAAAAM3MTD4AAAAAAAAAAAAAAADNzEw+AAAAAAAAgD8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgD8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgD8AAAAAAAAAAA==";

test("stale discovered motion load is ignored after discovery generation changes",{timeout:180000},async t=>{
  const executable=await findChromium(),profile=await mkdtemp(path.join(os.tmpdir(),"motion-authority-"));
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
  const evaluate=async expression=>{const result=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.text+" "+(result.exceptionDetails.exception?.description||""));return result.result.value;};
  await send("Page.enable");await send("Runtime.enable");
  await waitFor(()=>evaluate('!!document.querySelector("#motion-discover")&&!document.querySelector("#folder-remember").disabled'),"viewer initialization");

  // Load a skeleton-bearing model so motion discovery is enabled.
  await evaluate(`(()=>{
    const input=document.querySelector("#file-input"),d=new DataTransfer();
    const b=Uint8Array.from(atob(${JSON.stringify(MODEL_B64)}),c=>c.charCodeAt(0));
    d.items.add(new File([b],"rig.g1m"));input.files=d.files;input.dispatchEvent(new Event("change",{bubbles:true}));
    return true;
  })()`);
  await waitFor(()=>evaluate('[...document.querySelectorAll(".asset-name")].some(e=>e.textContent.includes("rig.g1m"))'),"model loaded");
  await evaluate(`(()=>{
    const row=[...document.querySelectorAll("#library-list .asset-row")].find(r=>r.textContent.includes("rig.g1m"));
    if(row)row.click();
    return true;
  })()`);

  // Mock folder containing the motion file. arrayBuffer() is delayed only when
  // window.__delayMotionRead is set (used for the stale Load path).
  await evaluate(`(()=>{
    const motionBytes=Uint8Array.from(atob(${JSON.stringify(MOTION_B64)}),c=>c.charCodeAt(0));
    window.__delayMotionRead=false; window.__releaseMotionRead=null; window.__motionReadStarted=0;
    const motionFile=new File([motionBytes],"walk.g1a");
    const real=motionFile.arrayBuffer.bind(motionFile);
    motionFile.arrayBuffer=async()=>{
      if(window.__delayMotionRead){
        window.__motionReadStarted++;
        window.__delayMotionRead=false; // only delay once
        await new Promise(resolve=>{window.__releaseMotionRead=resolve;});
      }
      return real();
    };
    window.showDirectoryPicker=async()=>({
      name:"Game",kind:"directory",
      async *entries(){ yield ["walk.g1a",{kind:"file",async getFile(){return motionFile;}}]; }
    });
    document.querySelector("#folder-choose").click();
    return true;
  })()`);
  await waitFor(()=>evaluate('document.querySelector("#folder-status")?.textContent.includes("Found 1 loose")'),"folder opened");

  // Run discovery and wait for a Load button.
  await evaluate('document.querySelector("#motion-discover").click();true');
  await waitFor(()=>evaluate('!![...document.querySelectorAll("#motion-discovery-list button")].find(b=>b.textContent==="Load")'),"discovery result with Load");

  // Start loading discovered motion; its file read is delayed.
  await evaluate(`(()=>{
    window.__delayMotionRead=true; window.__motionReadStarted=0; window.__releaseMotionRead=null;
    const btn=[...document.querySelectorAll("#motion-discovery-list button")].find(b=>b.textContent==="Load");
    btn.click();
    return true;
  })()`);
  await waitFor(()=>evaluate('window.__motionReadStarted>=1'),"delayed motion read started");

  // Invalidate by starting a new discovery generation while read is pending.
  await evaluate('document.querySelector("#motion-discover").click();true');
  await new Promise(r=>setTimeout(r,200));

  // Release the stale read.
  await evaluate('(()=>{const r=window.__releaseMotionRead; window.__releaseMotionRead=null; if(r)r(); return true;})()');
  await waitFor(()=>evaluate('!document.querySelector("#motion-discover").disabled'),"discovery settled");

  // The stale load must NOT have applied a motion.
  const motionCount = await evaluate('document.querySelector("#motion-select")?.options.length||0');
  const status = await evaluate('document.querySelector("#motion-status")?.textContent||""');
  assert.equal(motionCount, 1, "stale delayed motion load must not add a motion option");
  assert.ok(!/^Motion loaded|^Camera motion loaded/i.test(status), "stale delayed motion load must not report loaded (status=" + status + ")");
});
