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
import {readBrowserAsset} from "../tools/browser-assets.mjs";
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

// Minimal FData archive with uncompressed entries: [{payload,id,type}].
const fdataArchive=entries=>{
  const parts=[];let offset=16;
  for(const {payload,id,type} of entries){
    const header=Buffer.alloc(48);
    header.write("IDRK",0);header.write("0000",4);
    header.writeBigUInt64LE(BigInt(48+payload.length),8);
    header.writeBigUInt64LE(BigInt(payload.length),16);
    header.writeBigUInt64LE(BigInt(payload.length),24);
    header.writeUInt32LE(1,32);header.writeUInt32LE(id,36);
    header.writeUInt32LE(type,40);header.writeUInt32LE(0,44);
    parts.push(header,payload);
    offset+=48+payload.length;
    const pad=(16-offset%16)%16;
    if(pad)parts.push(Buffer.alloc(pad));
    offset+=pad;
  }
  return Buffer.concat([Buffer.alloc(16),...parts]);
};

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
// Slots 0 and 2 reference the same G1T: a real chain may repeat a texture,
// and the positional list still needs one entry per slot.
const bindTable=ktidTable({slot:0,object:H_TEX_A},{slot:1,object:H_TEX_B},{slot:2,object:H_TEX_A});
const solid=(r,g,b)=>Buffer.from(Array(16).fill([r,g,b,255]).flat());
const modelA=g1m({materials:[[0],[1],[2]],submeshes:[0,1,2].map(materialIndex=>({
  materialIndex,primitives:[{primitive:3,vertexStart:0,vertexCount:4,indexStart:0,indexCount:6}]
}))});
const modelB=g1m({textureStages:2});
const textures={
  "0x33333333.g1t":g1t({format:0,blocks:solid(255,0,0)}),
  "0x44444444.g1t":g1t({format:0,blocks:solid(0,255,0)}),
  "0x55555555.g1t":g1t({format:0,blocks:solid(0,0,255)})
};
// The object database lives in an archive, like a real installation; the
// second archive holds no database so a change there must not invalidate the
// object index.
const databaseArchive=fdataArchive([{payload:chainDatabase,id:0x44444444,type:0x20a6a0bb}]);
const extraArchive=fdataArchive([{payload:g1t({format:0,blocks:solid(255,255,0)}),id:0x88888888,type:0xafbec60c}]);

test("A session restore never races the automatic texture link", {timeout:900000}, async t => {
  const executable=await findChromium();
  const profile=await mkdtemp(path.join(os.tmpdir(),"eigetsu-restore-race-"));
  const server=createServer(async (req,res)=>{
    const pathname=new URL(req.url,"http://127.0.0.1").pathname;
    const name=pathname.slice(1)||"index.html";
    if(req.method!=="GET"||!assets.has(name)){res.writeHead(404).end();return;}
    try{
      const bytes=await readBrowserAsset(name, import.meta.url);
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
    // Observe the actual texture bound for each synthetic mesh draw.
    const proto=WebGL2RenderingContext.prototype, upload=proto.texImage2D, draw=proto.drawElements;
    const colors=new WeakMap();
    window.__drawColors=[];
    proto.texImage2D=function(...args){
      if(ArrayBuffer.isView(args[8]) && args[8].length>=4)
        colors.set(this.getParameter(this.TEXTURE_BINDING_2D),Array.from(args[8].slice(0,3)).join(","));
      return upload.apply(this,args);
    };
    proto.drawElements=function(...args){
      if(args[0]===this.TRIANGLES){
        const color=colors.get(this.getParameter(this.TEXTURE_BINDING_2D));
        if(color)window.__drawColors.push(color);
      }
      return draw.apply(this,args);
    };
  `});
  await send("Page.addScriptToEvaluateOnNewDocument",{source:`
    const nativeArrayBuffer=Blob.prototype.arrayBuffer,nativeSlice=Blob.prototype.slice;
    // Archive payloads are read from sliced blobs, which have no name: keep
    // the source file name so a hold can target the archive.
    Blob.prototype.slice=function(...args){
      const result=nativeSlice.apply(this,args);
      try{result.__sourceName=this.name??this.__sourceName;}catch{}
      return result;
    };
    const query=new URLSearchParams(location.search);
    const heldNames=(query.get("hold")||"").split(",").filter(Boolean);
    let failedName=query.get("fail");
    window.allowFailedReads=()=>{failedName=null;};
    window.heldReads=[];
    window.__readCounts={};
    window.releaseHeldReads=()=>{heldNames.length=0;for(const resolve of window.heldReads.splice(0))resolve();};
    Blob.prototype.arrayBuffer=async function(...args){
      const source=this.name??this.__sourceName;
      if(source&&source===failedName)throw new Error("Synthetic read failure");
      if(source)window.__readCounts[source]=(window.__readCounts[source]||0)+1;
      if(heldNames.includes(source))await new Promise(resolve=>window.heldReads.push(resolve));
      return nativeArrayBuffer.apply(this,args);
    };
  `});
  // Records every distinct texture indicator state with its title, detail and
  // percent visibility, so the test can prove which phase claimed the panel.
  await send("Page.addScriptToEvaluateOnNewDocument",{source:`
    window.__panelStates=[];
    const snap=()=>{
      const panel=document.querySelector("#texture-progress");
      if(!panel||panel.hidden)return;
      const entry={state:panel.dataset.state??"",
        title:document.querySelector("#texture-progress-title")?.textContent??"",
        detail:document.querySelector("#texture-progress-detail")?.textContent??"",
        percentHidden:document.querySelector("#texture-progress-percent")?.hidden??true,
        percent:document.querySelector("#texture-progress-percent")?.textContent??""};
      const last=window.__panelStates[window.__panelStates.length-1];
      if(!last||JSON.stringify(last)!==JSON.stringify(entry))window.__panelStates.push(entry);
    };
    document.addEventListener("DOMContentLoaded",()=>{
      const panel=document.querySelector("#texture-progress");
      if(!panel)return;
      snap();
      new MutationObserver(snap).observe(panel,{subtree:true,childList:true,characterData:true,attributes:true});
    });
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
    await evaluate('document.querySelector("#folder-selection-open").click();true');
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
  const readObjectIndex=()=>evaluate('(async()=>{const m=await import("./folder-store.js");return await m.createFolderStore().loadObjectIndex();})()');
  const panelStates=()=>evaluate("window.__panelStates");
  // Rewrite one file of the race folder in place, keeping its content.
  const rewriteRaceFile=(name,base64)=>evaluate(`(async()=>{
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle(${JSON.stringify(folderName)});
    const file=await dir.getFileHandle(${JSON.stringify(name)});
    const writer=await file.createWritable();
    await writer.write(Uint8Array.from(atob(${JSON.stringify(base64)}),c=>c.charCodeAt(0)));
    await writer.close();return true;})()`);
  const reconnectFolder=async()=>evaluate(`(async()=>{
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle(${JSON.stringify(folderName)});
    window.showDirectoryPicker=async()=>dir;
    document.querySelector("#folder-choose").click();return true;})()`);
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
    await put("data.fdata",Uint8Array.from(atob(${JSON.stringify(databaseArchive.toString("base64"))}),c=>c.charCodeAt(0)));
    await put("extra.fdata",Uint8Array.from(atob(${JSON.stringify(extraArchive.toString("base64"))}),c=>c.charCodeAt(0)));
    // A .bin payload is movie-classified on every selection.
    await put("trailer.bin",Uint8Array.from({length:64},(_,i)=>i));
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

  await t.test("refresh and reopen preserve automatic per-material texture bindings",async()=>{
    await openRow(NAME_A);
    await waitFor(()=>evaluate('document.querySelector("#autolink-status").textContent.includes(", 0 missing.")'),"synthetic chain linked");
    const drawColors=async()=>{
      await evaluate('window.__drawColors=[];document.querySelector("#model-canvas").dispatchEvent(new WheelEvent("wheel",{deltaY:1,cancelable:true}));true');
      await waitFor(()=>evaluate('window.__drawColors.length>=3'),"three textured mesh draws");
      return [...new Set(await evaluate('window.__drawColors'))].sort();
    };
    const expected=await drawColors();
    assert.deepEqual(expected,["0,255,0","255,0,0"],"clean model uses both synthetic colors");
    await waitFor(async()=>{const s=await readSession();return s?.asset?.name===NAME_A&&!!s?.texture?.surface;},"automatic session saved");
    for(let i=0;i<3;i++){
      await navigate("?race=automatic-refresh-"+i+(i===0?"&hold=0x33333333.g1t":""));
      if(i===0){
        await waitFor(()=>evaluate("window.heldReads.length>0"),"held automatic texture read");
        await release();
      }
      await waitFor(()=>evaluate('document.querySelector("#session-status").textContent.includes("Restored the last session")'),"automatic session restored");
      assert.deepEqual(await drawColors(),expected,"refresh keeps the same material bindings");
    }
    await reconnectFolder();
    await waitFor(()=>evaluate('document.querySelector("#folder-status").textContent.includes("Reused")'),"reopened folder reused");
    await waitFor(folderSettled,"reopened folder settled");
    await waitFor(()=>evaluate('document.querySelector("#autolink-status").textContent.includes(", 0 missing.")'),"relinked after reopen");
    await evaluate('document.querySelector("#files-tab").click();true');
    assert.deepEqual(await drawColors(),expected,"folder reopen keeps the same material bindings");
    // Records saved before the mode field existed must also retain automatic
    // assignment when their saved preview matches the last automatic target.
    await startRace("legacy-automatic",null,()=>evaluate(`(async()=>{
      const store=(await import("./folder-store.js")).createFolderStore();
      const result=await store.saveSession({version:1,folderName:${JSON.stringify(folderName)},
        asset:{path:${JSON.stringify(folderName+"/"+NAME_A)},name:${JSON.stringify(NAME_A)},ext:"g1m",fileId:"11111111"},
        camera:null,motion:null,texture:{index:0,slice:0,surface:{path:null,name:"0x33333333.g1t",fileId:"33333333",index:0,slice:0}},
        panel:null,workspace:null,restoreEnabled:true,savedAt:Date.now()});
      if(!result.saved)throw Error("legacy seed refused");return true;
    })()`));
    await waitFor(()=>evaluate('document.querySelector("#session-status").textContent.includes("Restored the last session")'),"legacy session restored");
    assert.deepEqual(await drawColors(),expected,"legacy automatic session keeps material bindings");
    // Let the earlier camera-triggered save finish before testing a click alone.
    await delay(800);
    // A deliberate single-texture preview remains manual.
    await evaluate('[...document.querySelectorAll("button.stage-row[data-index]")][1].click();true');
    // No wheel or camera event between the click and refresh.
    await navigate("?race=manual-preview");
    await waitFor(()=>evaluate('document.querySelector("#session-status").textContent.includes("Restored the last session")'),"manual session restored");
    assert.deepEqual(await drawColors(),["0,255,0"],"manual stage preview remains a single texture");
    await waitFor(async()=>{const s=await readSession();return s?.texture?.mode==="manual"&&s.texture.surface.name===NAME_SAVED;},"manual stage session saved");
    await delay(800);
    await evaluate('document.querySelector("#auto-assign").click();true');
    await navigate("?race=auto-after-manual");
    await waitFor(()=>evaluate('document.querySelector("#session-status").textContent.includes("Restored the last session")'),"auto session restored");
    assert.deepEqual(await drawColors(),expected,"auto-assign restores per-material bindings");
    await waitFor(async()=>{const s=await readSession();return s?.texture?.mode==="auto";},"auto-assign session saved without camera input");
  });

  await t.test("a failed synthetic texture read cannot shift stages or claim an automatic restore",async()=>{
    await evaluate('localStorage.setItem("eigetsu.session-restore.v1","off");true');
    await navigate("?race=failed-read-setup");
    await seedSession();
    await evaluate(`(async()=>{
      const store=(await import("./folder-store.js")).createFolderStore();
      const saved=await store.loadSession();
      saved.texture.mode="auto";
      const result=await store.saveSession(saved);
      if(!result.saved)throw Error("seed refused");
      localStorage.setItem("eigetsu.session-restore.v1","on");return true;
    })()`);
    await navigate("?race=failed-read&fail=0x33333333.g1t");
    await waitFor(()=>evaluate('document.querySelector("#autolink-status").textContent.includes("missing")'),"failed chain finished");
    const state=await capture();
    assert.ok(state.stages.every(row=>row.includes("Unresolved")),"Unknown slot width prevents later stage resolution");
    await waitFor(()=>evaluate('document.querySelector("#session-status").textContent.includes("could not be restored")'),"incomplete automatic restore reported");
    assert.equal((await readSession()).texture.mode,"auto","The saved automatic session remains available for retry");
    await evaluate("window.allowFailedReads();true");
    await reconnectFolder();
    await waitFor(()=>evaluate('document.querySelector("#autolink-status").textContent.includes(", 0 missing.")'),"retry completes");
    assert.deepEqual((await capture()).stages,baselineA.stages,"Retry restores the original stage ordering");
  });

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

  // 7. The object-database scan is the long phase: it must name itself and show
  //    the real file count, never "Resolving texture dependencies".
  await t.test("the object database phase has its own title and real counts",async()=>{
    const objectRecordBefore=(await readObjectIndex())?.savedAt??0;
    // A rewritten database archive invalidates the saved object index, so the
    // next open really scans the database.
    await rewriteRaceFile("data.fdata",databaseArchive.toString("base64"));
    await startRace("object-scan","data.fdata");
    await waitFor(()=>evaluate("window.heldReads.length>0"),"held object database read");
    const held=await evaluate(`({
      state:document.querySelector("#texture-progress").dataset.state,
      title:document.querySelector("#texture-progress-title").textContent,
      detail:document.querySelector("#texture-progress-detail").textContent,
      percentHidden:document.querySelector("#texture-progress-percent").hidden,
      percent:document.querySelector("#texture-progress-percent").textContent
    })`);
    assert.equal(held.state,"object-index","The scan has its own state");
    assert.equal(held.title,"Indexing the object database…","The scan is not labelled as texture resolution");
    assert.equal(held.detail,"Object database 0 / 1","The real count is shown");
    assert.equal(held.percentHidden,false,"A known total shows a real percent");
    assert.equal(held.percent,"0%");
    await release();
    await waitFor(()=>evaluate('document.querySelector("#autolink-status").textContent.includes(", 0 missing.")'),"chain finished after the scan");
    const states=await panelStates();
    const firstScan=states.findIndex(s=>s.state==="object-index");
    const firstResolve=states.findIndex(s=>s.state==="resolving");
    assert.ok(firstScan>=0&&firstResolve>firstScan,"The scan is reported before dependency resolution: "+states.map(s=>s.state).join(","));
    const resolving=states.find(s=>s.state==="resolving");
    assert.equal(resolving.title,"Resolving texture dependencies…");
    assert.equal(resolving.percentHidden,true,"The unknown chain total stays indeterminate");
    const last=states.at(-1);
    assert.equal(last.state,"complete","The run ends in the completion state");
    assert.equal(last.title,"Textures applied");
    await waitFor(async()=>{try{return ((await readObjectIndex())?.savedAt??0)!==objectRecordBefore;}catch{return false;}},"object index saved after the scan");
  });

  // 8. Re-selecting the same unchanged folder relinks the open model; the
  //    surface the session restored must survive that retry and stay saved.
  await t.test("an unchanged folder re-selection keeps the chosen surface",async()=>{
    await startRace("reuse-surface");
    await waitFor(()=>evaluate('document.querySelector("#session-status").textContent.includes("Restored the last session")'),"session restored before re-selection");
    assert.equal((await capture()).selected,NAME_SAVED,"The saved surface is restored first");
    await evaluate('document.querySelector("#autolink-status").textContent="";true');
    await reconnectFolder();
    await waitFor(()=>evaluate('document.querySelector("#folder-status").textContent.includes("no archives changed")'),"folder reused");
    await waitFor(()=>evaluate('document.querySelector("#autolink-status").textContent.includes(", 0 missing.")'),"relink finished");
    await delay(250);
    const after=await capture();
    assert.equal(after.selected,NAME_SAVED,"The re-selection does not replace the chosen surface");
    assert.deepEqual(after.stages,baselineA.stages,"Stage rows stay correct after the re-selection");
    const savedAt=(await readSession())?.savedAt??0;
    await evaluate('document.querySelector("#model-canvas").dispatchEvent(new WheelEvent("wheel",{deltaY:120,cancelable:true}));true');
    await waitFor(async()=>{try{const s=await readSession();return s&&s.savedAt!==savedAt;}catch{return false;}},"session saved after re-selection");
    assert.equal((await readSession()).texture.surface.name,NAME_SAVED,"The saved session keeps the chosen surface");
    const states=await panelStates();
    const restored=states.find(s=>s.state==="object-restored");
    assert.ok(restored,"The cached object database is reported as restored");
    assert.equal(restored.title,"Object database index restored");
    assert.equal(restored.percentHidden,true,"A restored index has no fabricated percent");
    assert.equal(states.find(s=>s.state==="resolving").percentHidden,true);
    assert.ok(states.some(s=>s.state==="loading"&&!s.percentHidden&&/^\d+%$/.test(s.percent)),
      "Texture loading shows a real percent");
  });

  // 9. The loose-file header pass is counted while it runs, not left invisible.
  await t.test("the loose-file pass reports real counts",async()=>{
    await startRace("loose-files","trailer.bin");
    await waitFor(()=>evaluate("window.heldReads.length>0"),"held loose-file read");
    const held=await evaluate(`({status:document.querySelector("#folder-status").textContent,
      indexing:document.querySelector("#status-indexing").textContent})`);
    // The intermediate folder status may already name a later real phase (the
    // reuse branch starts the session restore beside the .bin/.file pass), so
    // only the counted pass and the settled result are asserted: the footer
    // reports the pass with its real counts, and the folder status ends on the
    // real index result instead of any intermediate string.
    assert.match(held.indexing,/^Preparing 0 \/ 1$/,"the counted loose pass is visible while it runs");
    await release();
    await waitFor(folderSettled,"folder settled after the loose pass");
    assert.match(await evaluate('document.querySelector("#folder-status").textContent'),
      /Reused 2 archives; no archives changed|Found [\d,]+ models and textures/,"the folder status settles on the real index result");
  });

  // 10. The object index only depends on database archives: changing another
  //    archive must keep it instead of forcing a full database rescan.
  await t.test("a changed archive outside the database keeps the object index",async()=>{
    const objectRecordBefore=(await readObjectIndex())?.savedAt??0;
    await rewriteRaceFile("extra.fdata",extraArchive.toString("base64"));
    // A fresh page reconnects the folder, indexes the one changed archive and
    // restores the session, which opens the model and needs the object index.
    await navigate("?race=object-key");
    await waitFor(folderSettled,"folder settled after the extra archive change");
    await waitFor(()=>evaluate('document.querySelector("#autolink-status").dataset.objectIndex!==undefined'),"object index outcome");
    assert.equal(await evaluate('document.querySelector("#autolink-status").dataset.objectIndex'),"restored",
      "A changed archive without a database entry does not force a rescan");
    assert.equal((await readObjectIndex())?.savedAt??0,objectRecordBefore,"The restored index is not rewritten");
  });

  // 11. A run that no longer owns the token must not update the indicator,
  //     and a non-model selection hides it.
  await t.test("a superseded run or non-model selection hides the indicator",async()=>{
    await startRace("superseded","0x44444444.g1t");
    await waitFor(()=>evaluate("window.heldReads.length>0"),"held texture read");
    assert.equal(await evaluate('document.querySelector("#texture-progress").hidden'),false,"The running link is visible");
    await openRow("0x33333333.g1t");
    assert.equal(await evaluate('document.querySelector("#texture-progress").hidden'),true,"A non-model selection hides the indicator");
    await release();
    await delay(500);
    assert.equal(await evaluate('document.querySelector("#texture-progress").hidden'),true,"The superseded run does not update it again");
  });

  // 12. Re-opening a model hits the decoded cache: a linked texture's key is
  //     its folder entry identity, not the transient library item.
  await t.test("re-opening a model reuses decoded textures",async()=>{
    await startRace("cache-reuse");
    await waitFor(()=>evaluate('document.querySelector("#session-status").textContent.includes("Restored the last session")'),"session restored before cache reuse");
    const stats=()=>evaluate('(async()=>{const m=await import("./texture-cache.js");return m.textureCache.stats();})()');
    const before=await stats();
    await openRow(NAME_B);
    await waitFor(()=>evaluate('document.querySelector("#autolink-status").textContent.includes("Linked 0 textures")'),"model B linked");
    await openRow(NAME_A);
    await waitFor(()=>evaluate('document.querySelector("#autolink-status").textContent.includes(", 0 missing.")'),"model A relinked");
    const after=await stats();
    assert.equal(after.misses-before.misses,0,"Every texture of the re-opened model is a cache hit");
    assert.ok(after.hits-before.hits>0,"The chain's textures were served from the cache");
  });

  // 13. Two chain slots that reference the same G1T share one read.
  await t.test("a repeated chain slot reads its texture once",async()=>{
    await startRace("shared-reads");
    await waitFor(()=>evaluate('document.querySelector("#session-status").textContent.includes("Restored the last session")'),"session restored before shared reads");
    const counts=await evaluate("window.__readCounts||{}");
    assert.equal(counts["0x33333333.g1t"],1,"A texture referenced by two chain slots is read once: "+JSON.stringify(counts));
  });

  // 14. A read-ahead that finishes after another model was selected must not
  //     commit into that model's state.
  await t.test("a superseded object-database read-ahead cannot update another model",async()=>{
    await rewriteRaceFile("data.fdata",databaseArchive.toString("base64"));
    await startRace("superseded-readahead","data.fdata");
    await waitFor(()=>evaluate("window.heldReads.length>0"),"held object database read");
    await openRow(NAME_B);
    await delay(200);
    await release();
    await delay(700);
    const state=await capture();
    assert.deepEqual(state.surfaces,baselineB.surfaces,"Model B lists only its own textures");
    assert.deepEqual(state.stages,baselineB.stages,"Model B stage rows equal its clean baseline");
  });

  // 15. After the folder reconnects, the persisted object index is warmed into
  //     memory at idle even when no model is opened, so the first open skips
  //     even the IndexedDB read. A cold database is never scanned here.
  await t.test("the object index is warmed after the folder reconnects",async()=>{
    await evaluate('localStorage.setItem("eigetsu.session-restore.v1","off");true');
    // First page: open the model once so a fresh object index is persisted.
    await navigate("?race=warm-index-build");
    await reconnectFolder();
    await waitFor(folderSettled,"folder settled to build the object index");
    await openRow(NAME_A);
    await waitFor(()=>evaluate('document.querySelector("#autolink-status").dataset.objectIndex!==undefined'),"object index built");
    // Second page: no model is opened; only the idle warm-up can restore it.
    await navigate("?race=warm-index-restore");
    await reconnectFolder();
    await waitFor(folderSettled,"folder settled for the warm-up");
    await waitFor(()=>evaluate('document.querySelector("#autolink-status").dataset.objectIndex==="restored"'),"object index warmed");
    assert.match(await evaluate('document.querySelector("#autolink-status").textContent'),/Restored the object database index from this device/);
  });
});
