// SPDX-License-Identifier: GPL-3.0-only
// #211: delayed folder A->B discovered motion AND restored-session variant.
// Asserts no stale motion state and no stale saved path.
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

test("#211 delayed folder A->B discovery and restored-session variant keep no stale state/path",{timeout:300000},async t=>{
  const executable=await findChromium(),profile=await mkdtemp(path.join(os.tmpdir(),"eigetsu-211-"));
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
  const navigate=async()=>{
    await send("Page.navigate",{url:"http://127.0.0.1:"+server.address().port+"/"});
    await waitFor(()=>evaluate('!!document.querySelector("#motion-discover")&&!document.querySelector("#folder-remember").disabled'),"viewer initialization");
  };
  await send("Page.enable");await send("Runtime.enable");
  await navigate();

  async function loadModel(){
    await evaluate(`(()=>{const input=document.querySelector("#file-input"),d=new DataTransfer();const b=Uint8Array.from(atob(${JSON.stringify(MODEL_B64)}),c=>c.charCodeAt(0));d.items.add(new File([b],"rig.g1m"));input.files=d.files;input.dispatchEvent(new Event("change",{bubbles:true}));return true;})()`);
    await waitFor(()=>evaluate('[...document.querySelectorAll(".asset-name")].some(e=>e.textContent.includes("rig.g1m"))'),"model loaded");
    await evaluate('(()=>{const row=[...document.querySelectorAll(".asset-row")].find(r=>r.textContent.includes("rig.g1m")); if(row) row.click(); return true;})()');
    await waitFor(()=>evaluate('document.querySelector("#asset-title")?.textContent.includes("rig.g1m")'),"model selected");
  }

  await t.test("delayed folder A->B discovered motion load keeps no stale state or saved path", async()=>{
    await loadModel();
    // Folder A: delayed discovered motion read.
    await evaluate(`(()=>{
      const motionBytes=Uint8Array.from(atob(${JSON.stringify(MOTION_B64)}),c=>c.charCodeAt(0));
      window.__delayMotionRead=false; window.__releaseMotionRead=null; window.__motionReadStarted=0;
      const motionFile=new File([motionBytes],"walk_a.g1a");
      const real=motionFile.arrayBuffer.bind(motionFile);
      motionFile.arrayBuffer=async()=>{ if(window.__delayMotionRead){ window.__motionReadStarted++; window.__delayMotionRead=false; await new Promise(resolve=>{window.__releaseMotionRead=resolve;}); } return real(); };
      window.showDirectoryPicker=async()=>({name:"FolderA",kind:"directory", async *entries(){ yield ["walk_a.g1a",{kind:"file",async getFile(){return motionFile;}}]; }});
      document.querySelector("#folder-choose").click();
      return true;
    })()`);
    await waitFor(()=>evaluate('document.querySelector("#folder-status")?.textContent.includes("Found 1 loose")'),"folder A opened");
    await evaluate('document.querySelector("#motion-discover").click();true');
    await waitFor(()=>evaluate('!![...document.querySelectorAll("#motion-discovery-list button")].find(b=>b.textContent==="Load")'),"discovery result A");
    await evaluate(`(()=>{window.__delayMotionRead=true; window.__motionReadStarted=0; window.__releaseMotionRead=null; const btn=[...document.querySelectorAll("#motion-discovery-list button")].find(b=>b.textContent==="Load"); btn.click(); return true;})()`);
    await waitFor(()=>evaluate('window.__motionReadStarted>=1'),"delayed motion read started for A");

    // Switch to Folder B while A's discovered motion read is delayed.
    await evaluate(`(()=>{
      const motionBytes=Uint8Array.from(atob(${JSON.stringify(MOTION_B64)}),c=>c.charCodeAt(0));
      const motionFile=new File([motionBytes],"walk_b.g1a");
      window.showDirectoryPicker=async()=>({name:"FolderB",kind:"directory", async *entries(){ yield ["walk_b.g1a",{kind:"file",async getFile(){return motionFile;}}]; }});
      document.querySelector("#folder-choose").click();
      return true;
    })()`);
    await waitFor(()=>evaluate('document.querySelector("#status-folder")?.textContent.includes("FolderB") || document.querySelector("#folder-status")?.textContent.includes("FolderB")'),"folder B opened");
    // Release stale A read after folder B is active.
    await evaluate('(()=>{const r=window.__releaseMotionRead; window.__releaseMotionRead=null; if(r)r(); return true;})()');
    await waitFor(()=>evaluate('!document.querySelector("#motion-discover").disabled'),"discovery settled");

    const state = await evaluate(`(()=>({
      motionCount:document.querySelector("#motion-select")?.options.length||0,
      status:document.querySelector("#motion-status")?.textContent||"",
      folder:document.querySelector("#status-folder")?.textContent||"",
      notice:document.querySelector("#notice")?.textContent||"",
    }))()`);
    assert.equal(state.motionCount, 1, "stale delayed A motion load must not add motion option after B switch");
    assert.ok(!/walk_a\.g1a/i.test(state.status), "status must not claim stale A motion loaded: "+state.status);
    assert.ok(state.folder.includes("FolderB") || state.folder === "FolderB", "active folder is B: "+state.folder);

    // No stale saved path: session (if any) must not point at FolderA motion.
    const saved = await evaluate(`(async()=>{try{const m=await import("./folder-store.js"); const s=await m.createFolderStore().loadSession(); return s?.motion??null;}catch{return null;}})()`);
    if (saved && saved.path) {
      assert.ok(!String(saved.path).includes("FolderA"), "saved motion path must not keep stale FolderA path: "+saved.path);
      assert.ok(!String(saved.path).includes("walk_a"), "saved motion path must not keep stale A clip: "+saved.path);
    }
  });

  await t.test("restored-session variant: B save after A record keeps no stale A motion identity/path", async()=>{
    // Reset page state for a clean variant.
    await navigate();
    // Enable remember + session restore so a supported interaction can actually save.
    await evaluate(`(()=>{
      localStorage.setItem("eigetsu.session-restore.v1","on");
      const remember=document.querySelector("#folder-remember");
      if(remember && !remember.checked) remember.click();
      const restore=document.querySelector("#session-restore");
      if(restore && !restore.checked) restore.checked=true;
      return true;
    })()`);
    await waitFor(()=>evaluate('document.querySelector("#session-restore")?.checked===true'),"session restore enabled");

    // Connect Folder A and open a model so the session has a real asset.
    await evaluate(`(()=>{
      window.showDirectoryPicker=async()=>({name:"FolderA",kind:"directory", async *entries(){
        yield ["rig.g1m",{kind:"file",async getFile(){return new File([Uint8Array.from(atob(${JSON.stringify(MODEL_B64)}),c=>c.charCodeAt(0))],"rig.g1m");}}];
      }});
      document.querySelector("#folder-choose").click();
      return true;
    })()`);
    await waitFor(()=>evaluate('(document.querySelector("#status-folder")?.textContent||"").includes("FolderA") || (document.querySelector("#folder-status")?.textContent||"").includes("FolderA")'),"folder A connected");
    // Open the model from folder.
    await evaluate('(()=>{document.querySelector("#folder-tab")?.click?.(); return true;})()');
    await waitFor(()=>evaluate('[...document.querySelectorAll(".asset-row")].some(r=>r.textContent.includes("rig.g1m"))'),"rig row visible");
    await evaluate(`(()=>{
      const row=[...document.querySelectorAll(".asset-row")].find(r=>r.textContent.includes("rig.g1m"));
      if(row) row.click();
      document.querySelector("#folder-selection-open")?.click?.();
      return true;
    })()`);
    await waitFor(()=>evaluate('document.querySelector("#asset-title")?.textContent.includes("rig.g1m")'),"model opened from FolderA");

    // Seed a stored A session record (intentionally remains for A until an actual B save happens).
    const seeded = await evaluate(`(async()=>{
      const store=(await import("./folder-store.js")).createFolderStore();
      const session={version:1,folderName:"FolderA",asset:{path:"FolderA/rig.g1m",name:"rig.g1m",ext:"g1m",fileId:null},
        camera:null,
        motion:{clip:"walk_a.g1a",source:"folder",path:"FolderA/walk_a.g1a",blend:null,blendWeight:0,frame:0,loop:true,camera:true},
        texture:{index:0,slice:0,surface:null},panel:null,workspace:null,restoreEnabled:true,savedAt:Date.now()};
      return await store.saveSession(session);
    })()`);
    // The A record is stored (this is the intentionally-kept A record the review references).
    const beforeSwitch = await evaluate(`(async()=>{try{const m=await import("./folder-store.js"); return await m.createFolderStore().loadSession();}catch{return null;}})()`);
    assert.equal(beforeSwitch?.folderName, "FolderA", "precondition: stored record remains for A before B save");
    assert.equal(beforeSwitch?.motion?.path, "FolderA/walk_a.g1a", "precondition: stored A motion path remains before B save");

    // Switch to Folder B.
    await evaluate(`(()=>{
      window.showDirectoryPicker=async()=>({name:"FolderB",kind:"directory", async *entries(){ yield ["walk_b.g1a",{kind:"file",async getFile(){return new File([Uint8Array.from(atob(${JSON.stringify(MOTION_B64)}),c=>c.charCodeAt(0))],"walk_b.g1a");}}]; }});
      document.querySelector("#folder-choose").click();
      return true;
    })()`);
    await waitFor(()=>evaluate('(document.querySelector("#status-folder")?.textContent||"").includes("FolderB") || (document.querySelector("#folder-status")?.textContent||"").includes("FolderB")'),"folder B opened");
    await waitFor(()=>evaluate('!document.querySelector("#motion-discover").disabled'),"folder B settled");

    // Live motion state must be cleared after folder switch (no stale A motion).
    const live = await evaluate(`(()=>({
      motionCount:document.querySelector("#motion-select")?.options.length||0,
      status:document.querySelector("#motion-status")?.textContent||"",
      folder:document.querySelector("#status-folder")?.textContent||""
    }))()`);
    assert.equal(live.motionCount, 1, "folder switch clears live motion options (no stale A)");
    assert.ok(!/walk_a\.g1a/i.test(live.status), "no stale A motion status after B switch: "+live.status);

    // Trigger actual B session save via supported interaction (wheel on model canvas).
    const beforeSaveAt = await evaluate(`(async()=>{try{const m=await import("./folder-store.js"); return (await m.createFolderStore().loadSession())?.savedAt ?? 0;}catch{return 0;}})()`);
    await evaluate('(()=>{document.querySelector("#model-canvas").dispatchEvent(new WheelEvent("wheel",{deltaY:120,cancelable:true})); return true;})()');
    await waitFor(async()=>{
      const s = await evaluate(`(async()=>{try{const m=await import("./folder-store.js"); return await m.createFolderStore().loadSession();}catch{return null;}})()`);
      return !!s && s.folderName === "FolderB" && (s.savedAt ?? 0) !== beforeSaveAt;
    }, "actual B session save via supported interaction");

    const saved = await evaluate(`(async()=>{try{const m=await import("./folder-store.js"); return await m.createFolderStore().loadSession();}catch{return null;}})()`);
    assert.equal(saved?.folderName, "FolderB", "saved session folderName must be B after actual B save");
    // No stale A motion identity/path in the resulting B save.
    const motionPath = String(saved?.motion?.path ?? "");
    const motionClip = String(saved?.motion?.clip ?? "");
    assert.ok(!motionPath.includes("FolderA/walk_a.g1a"), "B save must not keep stale A motion path: "+motionPath);
    assert.ok(!motionClip.includes("walk_a"), "B save must not keep stale A motion clip identity: "+motionClip);
    // Also no stale A motion lingering live.
    const after = await evaluate(`(()=>({
      motionCount:document.querySelector("#motion-select")?.options.length||0,
      status:document.querySelector("#motion-status")?.textContent||""
    }))()`);
    assert.equal(after.motionCount, 1, "no stale A motion option after B save");
    assert.ok(!/walk_a\.g1a/i.test(after.status), "no stale A motion status after B save: "+after.status);
  });
});
