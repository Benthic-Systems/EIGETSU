// SPDX-License-Identifier: GPL-3.0-only
// Session-restoration texture race (ERD-2026-042).
//
// Opening the saved model starts the automatic texture linking. A restore that
// runs beside it can read the same G1T again and push a second copy into the
// global, positional linked-textures list; every later stage index then
// resolves one entry early. A restore also has no selection guard, so a
// surface begun for one model can be applied to another. These checks prove
// the restore waits for the linking it races, reuses an already linked copy,
// and is abandoned when the selection changes.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp, readFile, realpath, rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {g1m,g1t} from "./fixtures.mjs";
import {CHAIN} from "../src/autolink.js";
import {browserAssets as assets} from "../tools/modules.mjs";

// Synthetic database and bind-table payloads (same layout as the autolink unit
// fixtures): no game data is embedded.
const VALUE_SIZES={0:1,1:1,2:2,3:2,4:4,5:4,6:8,7:8,8:4,10:16,12:8,13:12};
function dokValueBytes(props){
  const parts=[];
  for(const prop of props){
    const size=VALUE_SIZES[prop.type];
    for(const value of prop.values??[]){
      const b=Buffer.alloc(size);
      if(size===1)b.writeUInt8(value);
      else if(size===2)b.writeUInt16LE(value);
      else if(size===4)b.writeUInt32LE(value>>>0);
      parts.push(b);
    }
  }
  return Buffer.concat(parts);
}
function dokRecord(kind,{object,typeInfo=0,props=[]}){
  const head=kind==="IDOK"?24:28,values=dokValueBytes(props);
  const size=head+props.length*12+values.length;
  const bytes=Buffer.alloc(size+((4-size%4)%4));
  bytes.write(kind,0,"ascii");bytes.write("0100",4,"ascii");
  bytes.writeUInt32LE(size,8);bytes.writeUInt32LE(object>>>0,12);bytes.writeUInt32LE(typeInfo>>>0,16);
  bytes.writeUInt32LE(props.length,head-4);
  props.forEach((prop,i)=>{
    const at=head+i*12;
    bytes.writeUInt32LE(prop.type,at);bytes.writeUInt32LE(prop.values?.length??0,at+4);bytes.writeUInt32LE(prop.name>>>0,at+8);
  });
  values.copy(bytes,head+props.length*12);
  return bytes;
}
function dokDatabase(...records){
  const header=Buffer.alloc(28),body=Buffer.concat(records);
  header.write("_DOK0000",0,"ascii");header.writeUInt32LE(28,8);header.writeUInt32LE(10,12);
  header.writeUInt32LE(records.length,16);header.writeUInt32LE(28+body.length,24);
  return Buffer.concat([header,body]);
}
function ktidTable(...records){
  const bytes=Buffer.alloc(records.length*8);
  records.forEach((rec,i)=>{bytes.writeUInt32LE(rec.slot,i*8);bytes.writeUInt32LE(rec.object>>>0,i*8+4);});
  return bytes;
}

// Synthetic G1A camera clip: dataType 1, one opcode-102 block with nine
// two-key constant curves (eye 10,20,30 / at 40,50,60 / roll 0 / fov 45 deg).
function cameraMotionFixture(){
  const block=Buffer.alloc(80+9*48),values=[10,20,30,40,50,60,0,Math.PI/4,1];
  block.writeUInt32LE(102,0);
  values.forEach((value,channel)=>{
    const at=80+channel*48;
    block.writeUInt32LE(2,4+channel*8);
    block.writeUInt32LE(at/16,8+channel*8);
    for(let key=0;key<2;key++){
      block.writeFloatLE(0,at+key*16);block.writeFloatLE(0,at+key*16+4);
      block.writeFloatLE(0,at+key*16+8);block.writeFloatLE(value,at+key*16+12);
      block.writeFloatLE(key,at+32+key*4);
    }
  });
  const file=Buffer.alloc(0x40+block.length);
  file.write("_A1G",0);file.write("2400",4);file.writeUInt8(1,0x0C);
  file.writeFloatLE(1,0x10);file.writeUInt16LE(1,0x30);file.writeUInt32LE(1,0x38);
  block.copy(file,0x40);
  return file;
}

const MODEL_A=0x11111111,MODEL_B=0x66666666,KTID=0x22222222;
const G1T_A=0x33333333,G1T_B=0x44444444,G1T_C=0x55555555;
const H_MODEL=0xA0000001,H_TEXTURES=0xB0000002,H_TEX_A=0xC0000003,H_TEX_B=0xC0000004,H_TEX_C=0xC0000005;
const NAME_A="0x11111111.g1m",NAME_B="0x66666666.g1m",NAME_SAVED="0x44444444.g1t";
const folderName="Race game";

const chainDatabase=dokDatabase(
  dokRecord("IDOK",{object:H_MODEL,typeInfo:CHAIN.typeModel,props:[
    {type:4,name:CHAIN.modelData,values:[MODEL_A]},
    {type:4,name:CHAIN.texturesState,values:[H_TEXTURES]}]}),
  dokRecord("IDOK",{object:H_TEXTURES,typeInfo:CHAIN.typeTextures,props:[
    {type:4,name:CHAIN.bindTable,values:[KTID]}]}),
  dokRecord("IDOK",{object:H_TEX_A,typeInfo:CHAIN.typeTextureStatic,props:[
    {type:4,name:CHAIN.texContext,values:[G1T_A]}]}),
  dokRecord("IDOK",{object:H_TEX_B,typeInfo:CHAIN.typeTextureStatic,props:[
    {type:4,name:CHAIN.texContext,values:[G1T_B]}]}),
  dokRecord("IDOK",{object:H_TEX_C,typeInfo:CHAIN.typeTextureStatic,props:[
    {type:4,name:CHAIN.texContext,values:[G1T_C]}]})
);
const bindTable=ktidTable({slot:0,object:H_TEX_A},{slot:1,object:H_TEX_B},{slot:2,object:H_TEX_C});
const solid=(r,g,b)=>Buffer.from(Array(16).fill([r,g,b,255]).flat());
const modelA=g1m({textureStages:3});
const modelB=g1m({textureStages:2});
const textures={
  "0x33333333.g1t":g1t({format:0,blocks:solid(255,0,0)}),
  "0x44444444.g1t":g1t({format:0,blocks:solid(0,255,0)}),
  "0x55555555.g1t":g1t({format:0,blocks:solid(0,0,255)})
};

test("A session restore never races the automatic texture link", {timeout:900000}, async t => {
  const executable=await findChromium();
  const profile=await mkdtemp(path.join(os.tmpdir(),"eigetsu-restore-race-"));
  const server=createServer(async (req,res)=>{
    const pathname=new URL(req.url,"http://127.0.0.1").pathname;
    const name=pathname.slice(1)||"index.html";
    if(req.method!=="GET"||!assets.has(name)){res.writeHead(404).end();return;}
    try{
      let bytes;
      if(name.startsWith("fonts/")){
        try{bytes=await readFile(new URL("../"+name,import.meta.url));}
        catch(error){if(error.code!=="ENOENT")throw error;bytes=await readFile(new URL("../../../website/"+name,import.meta.url));}
      }else bytes=await readFile(new URL("../src/"+name,import.meta.url));
      res.writeHead(200,{"Content-Type":assets.get(name),"Cache-Control":"no-store"}).end(bytes);
    }catch{res.writeHead(500).end();}
  });
  let cdp,exited,launched=null;
  t.after(async()=>{
    if(cdp){try{await cdp.call("Browser.close");}catch{}cdp.close();}
    if(launched?.browser&&launched.browser.exitCode===null&&launched.browser.signalCode===null)launched.browser.kill();
    if(exited)await Promise.race([exited,delay(3000,undefined,{ref:false})]);
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    const actual=await realpath(profile),parent=await realpath(os.tmpdir());
    if(path.dirname(actual)!==parent||!path.basename(actual).startsWith("eigetsu-restore-race-"))
      throw new Error("Refusing to remove an unexpected browser profile path.");
    await rm(actual,{recursive:true,force:true,maxRetries:6,retryDelay:200});
  });
  await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
  const origin="http://127.0.0.1:"+server.address().port;
  launched=await launchChromium(executable,profile);
  const {endpoint}=launched;
  exited=launched.exited;
  cdp=await connectCDP(endpoint);
  const {targetId}=await cdp.call("Target.createTarget",{url:"about:blank"});
  const {sessionId}=await cdp.call("Target.attachToTarget",{targetId,flatten:true});
  const send=(method,params)=>cdp.call(method,params,sessionId);
  const evaluate=async expression=>{
    const response=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
    if(response.exceptionDetails)throw new Error(response.exceptionDetails.text+" "+(response.exceptionDetails.exception?.description??""));
    return response.result.value;
  };
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Page.getFrameTree");
  // Hold reads by file name until released. The names come from the page URL
  // so the hold is active before the viewer's own scripts run.
  await send("Page.addScriptToEvaluateOnNewDocument",{source:`
    const nativeArrayBuffer=Blob.prototype.arrayBuffer;
    const heldNames=(new URLSearchParams(location.search).get("hold")||"").split(",").filter(Boolean);
    window.heldReads=[];
    window.releaseHeldReads=()=>{heldNames.length=0;for(const resolve of window.heldReads.splice(0))resolve();};
    Blob.prototype.arrayBuffer=async function(...args){
      if(heldNames.includes(this.name))await new Promise(resolve=>window.heldReads.push(resolve));
      return nativeArrayBuffer.apply(this,args);
    };
  `});

  const navigate=async query=>{
    await send("Page.navigate",{url:origin+"/"+query});
    await waitFor(async()=>{try{return await evaluate(`location.search===${JSON.stringify(query)} && !document.querySelector("#folder-remember").disabled`);}catch{return false;}},"viewer "+query);
  };
  const folderSettled=()=>evaluate('document.querySelector("#folder-cancel").hidden && /(models and textures|loose asset)/.test(document.querySelector("#folder-status").textContent)');
  const openRow=async name=>{
    // Rows of the game folder live in the folder tab; the session files list
    // only shows what was already opened.
    await evaluate('document.querySelector("#folder-tab").click();true');
    await waitFor(()=>evaluate('document.querySelectorAll(".asset-row").length>0'),"folder rows");
    await evaluate(`[...document.querySelectorAll(".asset-row")].find(x=>x.textContent.includes(${JSON.stringify(name)}))?.click();true`);
    await waitFor(()=>evaluate(`document.querySelector("#asset-title").textContent===${JSON.stringify(name)}`),name+" opened");
  };
  const capture=()=>evaluate(`({
    surfaces:[...document.querySelectorAll("#surface option")].map(o=>o.textContent),
    selected:document.querySelector("#surface").selectedOptions[0]?.textContent??null,
    stages:[...document.querySelectorAll("#stage-list > li")].map(li=>li.textContent)
  })`);
  const captureMotion=()=>evaluate(`({
    blendSelect:document.querySelector("#motion-blend-select").value,
    blend:document.querySelector("#motion-blend").value,
    frame:document.querySelector("#motion-time").value,
    loop:document.querySelector("#motion-loop").checked,
    camera:document.querySelector("#motion-camera").checked
  })`);
  const readSession=()=>evaluate('(async()=>{const m=await import("./folder-store.js");return await m.createFolderStore().loadSession();})()');
  const savedSurface={path:folderName+"/"+NAME_SAVED,name:NAME_SAVED,fileId:"44444444",index:0,slice:0};
  const savedMotion={clip:"clip.g1a",source:"folder",path:folderName+"/clip.g1a",
    blend:{clip:"blend.g1a",source:"folder",path:folderName+"/blend.g1a"},
    blendWeight:.6,frame:5,loop:false,camera:false};
  const seedSession=(motion=null)=>evaluate(`(async()=>{
    const m=await import("./folder-store.js"),store=m.createFolderStore();
    const result=await store.saveSession({version:1,folderName:${JSON.stringify(folderName)},
      asset:{path:${JSON.stringify(folderName+"/"+NAME_A)},name:${JSON.stringify(NAME_A)},ext:"g1m",fileId:"11111111"},
      camera:null,motion:${JSON.stringify(motion)},
      texture:{index:0,slice:0,surface:${JSON.stringify(savedSurface)}},
      panel:null,workspace:null,restoreEnabled:true,savedAt:Date.now()});
    if(result?.saved===false)throw Error("session seed refused: "+result.reason);
    return true;
  })()`);
  // Each scenario seeds while restoring is off, so the previous page's state is
  // neither restored nor re-saved over the seed, then reloads with it on.
  const startRace=async(name,hold,seed=seedSession)=>{
    // The setup page must not restore (or re-save) the previous scenario.
    await evaluate('localStorage.setItem("eigetsu.session-restore.v1","off");true');
    await navigate("?race="+name+"-setup");
    await seed();
    await evaluate('localStorage.setItem("eigetsu.session-restore.v1","on");true');
    await navigate("?race="+name+(hold?"&hold="+hold:""));
  };
  const release=()=>evaluate("window.releaseHeldReads();true");
  const duplicateCount=state=>state.surfaces.filter(name=>name===NAME_SAVED).length;

  // Connect the synthetic folder once; later navigations reconnect from storage.
  await navigate("");
  await waitFor(()=>evaluate('!document.querySelector("#folder-remember").disabled'),"folder storage ready");
  if(!await evaluate('document.querySelector("#folder-remember").checked'))
    await evaluate('document.querySelector("#folder-remember").click();true');
  const textureBase64=Object.fromEntries(Object.entries(textures).map(([name,bytes])=>[name,bytes.toString("base64")]));
  await evaluate(`(async()=>{
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle(${JSON.stringify(folderName)},{create:true});
    const put=async(name,bytes)=>{
      const file=await dir.getFileHandle(name,{create:true});
      const writer=await file.createWritable();
      await writer.write(bytes);await writer.close();
    };
    await put(${JSON.stringify(NAME_A)},Uint8Array.from(atob(${JSON.stringify(modelA.toString("base64"))}),c=>c.charCodeAt(0)));
    await put(${JSON.stringify(NAME_B)},Uint8Array.from(atob(${JSON.stringify(modelB.toString("base64"))}),c=>c.charCodeAt(0)));
    await put("data.kidsobjdb",Uint8Array.from(atob(${JSON.stringify(chainDatabase.toString("base64"))}),c=>c.charCodeAt(0)));
    await put("0x22222222.ktid",Uint8Array.from(atob(${JSON.stringify(bindTable.toString("base64"))}),c=>c.charCodeAt(0)));
    for(const name of ["clip.g1a","blend.g1a"])
      await put(name,Uint8Array.from(atob(${JSON.stringify(cameraMotionFixture().toString("base64"))}),c=>c.charCodeAt(0)));
    for(const [name,base64] of Object.entries(${JSON.stringify(textureBase64)}))
      await put(name,Uint8Array.from(atob(base64),c=>c.charCodeAt(0)));
    window.raceDir=dir;
    window.showDirectoryPicker=async()=>dir;
    document.querySelector("#folder-choose").click();return true;
  })()`);
  await waitFor(folderSettled,"race folder indexed");

  // Clean baselines: model A with its three linked textures, model B without a chain.
  await openRow(NAME_A);
  await waitFor(()=>evaluate('document.querySelector("#autolink-status").textContent.includes("Linked 3 textures")'),"model A linked");
  const baselineA=await capture();
  assert.equal(baselineA.stages.length,3,"Model A has three stage rows");
  assert.ok(baselineA.stages.every(row=>!row.includes("Unresolved")),"Model A stages resolve against its chain");
  await openRow(NAME_B);
  await waitFor(()=>evaluate('document.querySelector("#autolink-status").textContent.includes("Linked 0 textures")'),"model B linked");
  const baselineB=await capture();
  assert.equal(baselineB.surfaces.includes(NAME_SAVED),false,"Model B has no linked chain textures");
  assert.ok(baselineB.stages.length>=2&&baselineB.stages.every(row=>row.includes("Unresolved")),"Model B stages stay unresolved");
  const baselineBMotion=await captureMotion();

  // 1. A mid-chain saved surface. The first chain read is held so the restore
  //    lands while the chain is still loading: the duplicate occupies an early
  //    slot and shifts every later stage index.
  await t.test("a mid-chain saved surface restores after the chain without a duplicate",async()=>{
    await startRace("mid-chain","0x33333333.g1t");
    await delay(900);
    await release();
    await waitFor(()=>evaluate('document.querySelector("#autolink-status").textContent.includes(", 0 missing.")'),"chain finished");
    await waitFor(()=>evaluate('document.querySelector("#session-status").textContent.includes("Restored the last session")'),"session restored");
    const state=await capture();
    assert.equal(duplicateCount(state),1,"The saved surface is listed exactly once: "+state.surfaces.join(","));
    assert.deepEqual(state.stages,baselineA.stages,"Stage rows match a clean open of model A");
    assert.equal(state.selected,NAME_SAVED,"The saved surface is the final selection");
  });

  // 2. The saved surface read is held, then another model is selected. The
  //    restore must not apply its surface to that selection.
  await t.test("a restore cannot apply its surface to another selection",async()=>{
    await startRace("selection",NAME_SAVED);
    await waitFor(()=>evaluate("window.heldReads.length>0"),"held texture read");
    await openRow(NAME_B);
    await waitFor(()=>evaluate('document.querySelector("#autolink-status").textContent.includes("Linked 0 textures")'),"model B linked");
    await release();
    await delay(700);
    const state=await capture();
    assert.deepEqual(state.surfaces,baselineB.surfaces,"Model B lists only its own textures");
    assert.deepEqual(state.stages,baselineB.stages,"Model B stage rows equal its clean baseline");
  });

  // 3. The saved surface read is delayed past the automatic link. Positional
  //    timing changes where the duplicate lands, never whether it exists.
  await t.test("a delayed restore read does not duplicate the chain",async()=>{
    await startRace("delayed",NAME_SAVED);
    await waitFor(()=>evaluate("window.heldReads.length>0"),"held texture read");
    await delay(1200);
    await release();
    await waitFor(()=>evaluate('document.querySelector("#autolink-status").textContent.includes(", 0 missing.")'),"chain finished");
    await waitFor(()=>evaluate('document.querySelector("#session-status").textContent.includes("Restored the last session")'),"session restored");
    const state=await capture();
    assert.equal(duplicateCount(state),1,"The saved surface is listed exactly once: "+state.surfaces.join(","));
    assert.equal(state.selected,NAME_SAVED,"The saved surface is the final selection");
  });

  // 4. Rapid A-B-A while a restore is in flight: the first restore must be
  //    abandoned, and the final A chain must be the clean one.
  await t.test("rapid A-B-A during a restore converges to the clean chain",async()=>{
    await startRace("aba",NAME_SAVED);
    await waitFor(()=>evaluate("window.heldReads.length>0"),"held texture read");
    await openRow(NAME_B);
    await openRow(NAME_A);
    await release();
    await waitFor(()=>evaluate('document.querySelector("#autolink-status").textContent.includes(", 0 missing.")'),"chain finished after A-B-A");
    await delay(300);
    const state=await capture();
    assert.equal(duplicateCount(state),1,"The chain has no second copy: "+state.surfaces.join(","));
    assert.deepEqual(state.stages,baselineA.stages,"Stage rows match a clean open of model A");
  });

  // 5. Re-selecting the same model does not change the token, so the restore
  //    still runs - after the chain, reusing its copy, and applies last.
  await t.test("re-selecting the same model during a restore keeps one chain copy",async()=>{
    await startRace("reselect",NAME_SAVED);
    await waitFor(()=>evaluate("window.heldReads.length>0"),"held texture read");
    await openRow(NAME_A);
    await delay(200);
    await release();
    await waitFor(()=>evaluate('document.querySelector("#autolink-status").textContent.includes(", 0 missing.")'),"chain finished after re-selection");
    await waitFor(()=>evaluate('document.querySelector("#session-status").textContent.includes("Restored the last session")'),"session restored");
    const state=await capture();
    assert.equal(duplicateCount(state),1,"The chain has no second copy: "+state.surfaces.join(","));
    assert.deepEqual(state.stages,baselineA.stages,"Stage rows match a clean open of model A");
    assert.equal(state.selected,NAME_SAVED,"The saved surface is applied after the automatic assignment");
  });

  // 6. The saved motion and blend are reloaded with an awaited folder read.
  //    Another selection during that read owns the motion UI: the saved blend,
  //    weight, frame, loop and camera settings must not be applied to it nor
  //    re-saved under it. (Loading the clip itself through the normal motion
  //    path may still select it - the restore-specific settings are the ones
  //    asserted.)
  await t.test("a restore cannot apply its saved motion to another selection",async()=>{
    await startRace("motion-selection","clip.g1a",()=>seedSession(savedMotion));
    await waitFor(()=>evaluate("window.heldReads.length>0"),"held motion read");
    await openRow(NAME_B);
    await delay(300);
    await release();
    await delay(900);
    const state=await captureMotion();
    assert.deepEqual(state,baselineBMotion,"The saved motion settings are not applied to model B");
    const before=(await readSession())?.savedAt??0;
    await evaluate('document.querySelector("#model-canvas").dispatchEvent(new WheelEvent("wheel",{deltaY:120,cancelable:true}));true');
    await waitFor(async()=>{try{const saved=await readSession();return saved&&saved.savedAt!==before;}catch{return false;}},"model B session saved");
    const motion=(await readSession()).motion;
    assert.equal(motion?.blend,null,"The saved blend target does not leak into model B");
    assert.equal(motion?.blendWeight,0,"The saved blend weight does not leak into model B");
    assert.equal(motion?.frame,0,"The saved frame does not leak into model B");
    assert.equal(motion?.loop,true,"The saved loop setting does not leak into model B");
    assert.equal(motion?.camera,true,"The saved camera setting does not leak into model B");
  });
});