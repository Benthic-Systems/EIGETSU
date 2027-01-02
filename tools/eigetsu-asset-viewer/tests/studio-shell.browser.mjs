// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,readFile,realpath,rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {connectCDP,findChromium,launchChromium,waitFor} from "../tools/browser-harness.mjs";
import {browserAssets} from "../tools/modules.mjs";
import {g1m,g1t} from "./fixtures.mjs";

const source=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../src");
const website=path.resolve(source,"../../../website");

// The optional fixture replaces only the hash-gated importer at this test
// server. It uses invented unit-box geometry and fabricated hashes to exercise
// the real app/sidecar/host lifecycle without game or artist files.
const approvedFixtureModule = `
import {createSyntheticIoriScene} from "./iori-scene-groups.js";
export const APPROVED_INPUT_LIMIT = 10 * 1024 * 1024;
export const APPROVED_SOURCE_PROFILES=[{version:"v2",meshes:"a".repeat(64),transforms:"b".repeat(64)}];
export async function importApprovedIoriFiles(files){
  if(files.length!==2)return {ok:false,reason:"Fixture requires two files."};
  const poses=["pose-neutral","pose-np"].map(poseId=>{
    const source=createSyntheticIoriScene(poseId);
    const ids=["body","prop-a","prop-b","prop-c","prop-d","prop-unassigned"];
    const parts=ids.map((id,i)=>{
      const part=source.parts[i===5?4:i];
      return {...part,id,label:id,kind:i===0?"approved-body":i===5?"unassigned-prop":"approved-prop"};
    });
    return {kind:"approved-iori-scene/1",poseId,mode:"model",parts,
      attachmentSource:{meshSha256:"a".repeat(64),transformSha256:"b".repeat(64),
        swordParentBone:"fixture-bone",swordObjectId:"fixture-sword",charmMeshId:"fixture-charm"}};
  });
  return {ok:true,poses,profile:{version:"v2",neutralCredit:"Invented",npCredit:"Invented"},selectedFileCount:2};
}
`;
async function harness(t,{approvedFixture=false}={}){
  const executable=await findChromium(),profile=await mkdtemp(path.join(os.tmpdir(),"studio-shell-"));
  const server=createServer(async(req,res)=>{
    const name=decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname).replace(/^\/+/,"");
    if(req.method!=="GET"||(!browserAssets.has(name)&&!name.startsWith("shared/"))){res.writeHead(404).end();return;}
    try{
      const bytes=approvedFixture&&name==="iori-approved-import.js"?Buffer.from(approvedFixtureModule):name.startsWith("shared/")?await readFile(path.resolve(website,name)):await readFile(path.resolve(source,name));
      const mime=name.endsWith(".css")?"text/css; charset=utf-8":name.endsWith(".js")?"text/javascript; charset=utf-8":name.endsWith(".svg")?"image/svg+xml":browserAssets.get(name);
      res.writeHead(200,{"Content-Type":mime,"Cache-Control":"no-store"}).end(bytes);
    }catch{res.writeHead(404).end();}
  });
  let launched,cdp;
  t.after(async()=>{
    if(cdp){try{await cdp.call("Browser.close");}catch{}cdp.close();}
    if(launched?.browser.exitCode===null&&launched.browser.signalCode===null)launched.browser.kill();
    if(launched)await Promise.race([launched.exited,new Promise(r=>setTimeout(r,3000))]);
    server.closeAllConnections();await new Promise(r=>server.close(r));
    const actual=await realpath(profile),parent=await realpath(os.tmpdir());
    if(path.dirname(actual)!==parent||!path.basename(actual).startsWith("studio-shell-"))throw Error("Unexpected browser profile path");
    await rm(actual,{recursive:true,force:true,maxRetries:6,retryDelay:200});
  });
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  launched=await launchChromium(executable,profile);cdp=await connectCDP(launched.endpoint);
  const {targetId}=await cdp.call("Target.createTarget",{url:"about:blank"});
  const {sessionId}=await cdp.call("Target.attachToTarget",{targetId,flatten:true});
  const send=(method,params={})=>cdp.call(method,params,sessionId);
  const evaluate=async expression=>{const result=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);return result.result.value;};
  await send("Page.enable");await send("Runtime.enable");
  const base="http://127.0.0.1:"+server.address().port+"/index.html";
  await send("Page.navigate",{url:base});
  await waitFor(()=>evaluate('!!document.querySelector("#studio-toggle")&&!document.querySelector("#folder-remember")?.disabled'),"viewer controls initialized");
  return {evaluate,send,base};
}

test("Iori Mounting Studio shell preserves preview state, route history and responsive bounds",{timeout:120000},async t=>{
  const {evaluate,send,base}=await harness(t);
  await evaluate('document.querySelector("#files-tab").click()');
  await waitFor(()=>evaluate('document.querySelector("#files-tab").getAttribute("aria-pressed")==="true"'),"Files view selected");
  // Direct Preview first: Studio borrows and returns the canvas with nothing selected.
  const direct=()=>evaluate('({title:document.querySelector("#asset-title").textContent,canvas:document.querySelector("#model-canvas").hidden,parent:document.querySelector("#model-canvas").parentElement.id,kind:document.querySelector("#viewport").dataset.assetKind,counts:document.querySelector("#status-counts").textContent,selected:document.querySelectorAll("#library-list .asset-row[aria-current=true]").length})');
  const empty=await direct();
  assert.deepEqual(empty,{title:"No asset selected",canvas:true,parent:"viewport",kind:"none",counts:"Vertices – · Triangles –",selected:0});
  await evaluate('document.querySelector("#studio-toggle").click()');
  await waitFor(()=>evaluate('document.querySelector("#studio-status").textContent.includes("box scene")'),"Studio from direct Preview");
  await evaluate('document.querySelector("#studio-return").click()');
  await waitFor(()=>evaluate('document.querySelector("#studio-panel").hidden===true'),"direct Preview restored");
  assert.deepEqual(await direct(),empty,"Studio leaves the no-selection state unchanged");
  // The staged-preview checks below need a model, chosen explicitly.
  await evaluate('document.querySelector("#library-list [data-session-id=demo-model] .asset-row").click()');
  await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="Procedural gate"&&!document.querySelector("#model-canvas").hidden'),"explicit demo row staged");
  await evaluate(`(async()=>{const {ModelViewport}=await import("./renderer.js");const stage=ModelViewport.prototype.stageStudioScene,dispose=ModelViewport.prototype.disposeStudioScene;window.__studioStageFail=false;window.__studioDisposeCount=0;ModelViewport.prototype.stageStudioScene=function(...args){window.__studioTestViewport=this;if(window.__studioStageFail)throw Error("synthetic stage failure fixture");return stage.apply(this,args)};ModelViewport.prototype.disposeStudioScene=function(...args){if(args[0]&&!args[0].disposed)window.__studioDisposeCount++;return dispose.apply(this,args)};return true})()`);
  const before=await evaluate(`(()=>{const c=document.querySelector("#model-canvas");return {canvas:c,width:c.width,height:c.height,windowWidth:innerWidth,windowHeight:innerHeight,title:document.querySelector("#asset-title").textContent,view:document.querySelector(".workspace").dataset.mobilePanel,counts:document.querySelector("#status-counts").textContent}})()`);
  await evaluate('document.querySelector("#studio-toggle").click()');
  await waitFor(()=>evaluate('document.querySelector("#studio-panel").hidden===false'),"Studio route entered");
  assert.deepEqual(await evaluate('[...document.querySelectorAll("#folder-tab,#catalog-tab,#preview-shortcut,#compare-toggle,#studio-toggle")].filter(x=>x.getAttribute("aria-pressed")==="true").map(x=>x.id)'),["studio-toggle"]);
  assert.equal(await evaluate('document.querySelector("#studio-panel").scrollTop'),0);
  assert.equal(await evaluate('document.querySelector("#motion-load-shortcut").hidden'),true);
  assert.equal(await evaluate('document.querySelector("#motion-load").disabled'),true);
  await waitFor(()=>evaluate('document.querySelector("#studio-status").textContent.includes("box scene")'),"synthetic scene presented");
  assert.equal(await evaluate('document.querySelector("#studio-charm-sidecar").disabled'),true);
  assert.equal(await evaluate('document.querySelector("#studio-charm-enabled").disabled'),true);
  assert.equal(await evaluate('document.activeElement.id'),"studio-title");
  assert.deepEqual(await evaluate('[...document.querySelectorAll("[aria-label=\\"Scene view modes\\"] button")].map(x=>({label:x.textContent.trim(),disabled:x.disabled}))'),[
    {label:"Model",disabled:false},{label:"Silhouette",disabled:true},{label:"X-ray",disabled:true}
  ]);
  const entered=await evaluate(`(()=>{const c=document.querySelector("#model-canvas"),r=c.getBoundingClientRect();return {url:location.href,canvas:c===window.__studioCanvas||(window.__studioCanvas=c),width:c.width,height:c.height,visible:getComputedStyle(c).display!=="none"&&r.width>0&&r.height>0,parent:c.parentElement.id,status:document.querySelector("#studio-status").textContent,route:new URL(location.href).searchParams.get("studio"),previewCount:window.__studioTestViewport.meshes.length,sceneCount:window.__studioTestViewport.studioSceneGroup.meshes.length,camera:[window.__studioTestViewport.yaw,window.__studioTestViewport.pitch,window.__studioTestViewport.distance,...window.__studioTestViewport.pan]}})()`);
  assert.equal(entered.route,"1");assert.equal(entered.visible,true);assert.equal(entered.parent,"studio-viewport");
  assert.match(entered.status,/Synthetic Neutral box scene/);assert.equal(entered.sceneCount,5);assert.ok(entered.previewCount>0);
  assert.equal(await evaluate('document.querySelector("#studio-pose-source").textContent'),"Synthetic pose example");
  assert.equal(await evaluate('document.querySelector("#studio-loaded-state").textContent'),"Synthetic example · Current pose: Neutral");
  assert.match(await evaluate('document.querySelector("#status-counts").textContent'),/Studio total: .*visible:/);
  const sceneBefore=await evaluate('window.__studioTestViewport.studioSceneGroup.poseId');
  await evaluate('document.querySelector(`[data-studio-preset="pose-np"]`).click()');
  await waitFor(()=>evaluate('window.__studioTestViewport.studioSceneGroup?.poseId==="pose-np"'),"NP synthetic scene presented");
  const sceneAfter=await evaluate('({pose:window.__studioTestViewport.studioSceneGroup.poseId,ids:[...window.__studioTestViewport.studioSceneGroup.partMeshes.keys()],camera:[window.__studioTestViewport.yaw,window.__studioTestViewport.pitch,window.__studioTestViewport.distance,...window.__studioTestViewport.pan],previewCount:window.__studioTestViewport.meshes.length})');
  assert.equal(sceneBefore,"pose-neutral");assert.equal(sceneAfter.pose,"pose-np");assert.equal(new Set(sceneAfter.ids).size,5);assert.ok(sceneAfter.ids.every(id=>id.startsWith("scene-np-")));assert.deepEqual(sceneAfter.camera,entered.camera);assert.equal(sceneAfter.previewCount,entered.previewCount);
  await evaluate('document.querySelector(`[data-studio-part="scene-np-prop-a"]`).click()');
  assert.equal(await evaluate('window.__studioTestViewport.studioVisiblePartIds.has("scene-np-prop-a")'),false);
  const sizes=[];
  for(const theme of ["light","dark"]){
    await evaluate(`document.querySelector('[data-eigetsu-theme-value="${theme}"]').click()`);
    await waitFor(()=>evaluate(`document.querySelector('[data-eigetsu-theme-value="${theme}"]').getAttribute("aria-pressed")==="true"`),`${theme} theme selected`);
    for(const width of [1440,850,600,390]){
      await send("Emulation.setDeviceMetricsOverride",{width,height:900,deviceScaleFactor:1,mobile:width<=600});
      await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
      sizes.push(await evaluate(`(()=>{const shell=document.querySelector("#studio-panel").getBoundingClientRect(),scene=document.querySelector(".studio-scene").getBoundingClientRect(),inspector=document.querySelector(".studio-inspector").getBoundingClientRect();return {theme:"${theme}",width:innerWidth,scroll:document.documentElement.scrollWidth,shellRight:shell.right,sceneWidth:scene.width,inspectorWidth:inspector.width,visible:shell.width>0}})()`));
    }
  }
  assert.ok(sizes.every(x=>x.visible&&x.scroll<=x.width&&x.shellRight<=x.width),JSON.stringify(sizes));
  assert.equal(await evaluate('document.querySelector(".studio-inspector").contains(document.querySelector("#studio-evidence"))'),true);
  await send("Emulation.setDeviceMetricsOverride",{width:before.windowWidth,height:before.windowHeight,deviceScaleFactor:1,mobile:false});
  await evaluate('document.querySelector("#studio-panel").scrollTop=120;document.querySelector("#studio-return").click()');
  await waitFor(()=>evaluate('document.querySelector("#studio-panel").hidden===true'),"preview restored");
  assert.equal(await evaluate('document.activeElement.id'),"asset-title");
  const after=await evaluate(`(()=>{const c=document.querySelector("#model-canvas");return {width:c.width,height:c.height,title:document.querySelector("#asset-title").textContent,route:new URL(location.href).searchParams.get("studio"),canvas:c===window.__studioCanvas}})()`);
  assert.equal(after.route,null);assert.equal(after.canvas,true);assert.equal(after.width,before.width);assert.equal(after.height,before.height);assert.equal(after.title,before.title);
  assert.deepEqual(await evaluate('[...document.querySelectorAll("#folder-tab,#catalog-tab,#preview-shortcut,#compare-toggle,#studio-toggle")].filter(x=>x.getAttribute("aria-pressed")==="true").map(x=>x.id)'),["preview-shortcut"]);
  assert.equal(await evaluate('document.querySelector("#status-counts").textContent'),before.counts);
  assert.equal(await evaluate('document.querySelector("#motion-load-shortcut").hidden'),false);
  assert.equal(await evaluate('document.querySelector("#motion-load").disabled'),false);
  assert.equal(await evaluate('window.__studioTestViewport.studioSceneGroup===null'),true);
  assert.ok(await evaluate('window.__studioDisposeCount')>=2,"replaced and dismissed scene groups are disposed");
  await evaluate('window.__studioStageFail=true;document.querySelector("#studio-toggle").click()');
  await waitFor(()=>evaluate('document.querySelector("#studio-status").textContent.includes("synthetic stage failure fixture")'),"failed stage reported");
  await evaluate('document.querySelector("#studio-return").click()');
  await waitFor(()=>evaluate('document.querySelector("#studio-panel").hidden===true'),"failed scene exit restored preview");
  assert.equal(await evaluate('window.__studioTestViewport.studioSceneGroup===null'),true);
  await evaluate('window.__studioStageFail=false');
  await send("Page.navigate",{url:base+"?keep=yes&studio=1#mode=standard"});
  await waitFor(()=>evaluate('document.readyState==="complete"&&!!document.querySelector("#studio-toggle")&&!document.querySelector("#folder-remember")?.disabled'),"direct Studio route init");
  await waitFor(()=>evaluate('document.querySelector("#studio-panel")?.hidden===false'),"direct Studio route restored");
  assert.deepEqual(await evaluate(`({keep:new URL(location.href).searchParams.get("keep"),studio:new URL(location.href).searchParams.get("studio"),hash:location.hash})`),{keep:"yes",studio:"1",hash:"#mode=standard"});
  await evaluate('document.querySelector(`[data-studio-preset="pose-np"]`).click()');
  await waitFor(()=>evaluate('document.querySelector("#studio-pose-title").textContent==="NP"'),"NP pose before route history");
  await evaluate('document.querySelector("#studio-return").click()');
  await evaluate('history.back()');
  await waitFor(()=>evaluate('document.querySelector("#studio-panel").hidden===false'),"Back restores Studio route");
  assert.equal(await evaluate('document.querySelector("#studio-pose-title").textContent'),"NP");
  assert.deepEqual(await evaluate('[...document.querySelectorAll("#folder-tab,#catalog-tab,#preview-shortcut,#compare-toggle,#studio-toggle")].filter(x=>x.getAttribute("aria-pressed")==="true").map(x=>x.id)'),["studio-toggle"]);
  await evaluate('history.forward()');
  await waitFor(()=>evaluate('document.querySelector("#studio-panel").hidden===true'),"Forward restores preview route");
  await evaluate('document.querySelector("#compare-toggle").click()');
  const compare=await evaluate('({active:document.querySelector("#compare-toggle").getAttribute("aria-pressed"),disabled:document.querySelector("#studio-toggle").disabled})');
  assert.equal(compare.active,"true");assert.equal(compare.disabled,false,"Studio can be opened straight from Compare");
  await evaluate('document.querySelector("#studio-toggle").click()');
  await waitFor(()=>evaluate('document.querySelector("#studio-panel").hidden===false'),"Studio opened from Compare");
  assert.deepEqual(await evaluate('[...document.querySelectorAll("#folder-tab,#catalog-tab,#preview-shortcut,#compare-toggle,#studio-toggle")].filter(x=>x.getAttribute("aria-pressed")==="true").map(x=>x.id)'),["studio-toggle"]);
  assert.equal(await evaluate('window.__EIGETSU_COMPARE__.active()'),false);
});

test("Studio entered from a texture keeps the canvas visible through a texture drop and restores the texture",{timeout:120000},async t=>{
  const {evaluate,send}=await harness(t);
  const model=g1m().toString("base64");
  const first=g1t({format:0,widthExp:2,heightExp:2,blocks:Buffer.from(Array(16).fill([255,0,0,255]).flat())}).toString("base64");
  const second=g1t({format:0,widthExp:2,heightExp:2,blocks:Buffer.from(Array(16).fill([0,255,0,255]).flat())}).toString("base64");
  const open=async(name,data,drop=false)=>evaluate(`(()=>{
    const bytes=Uint8Array.from(atob(${JSON.stringify(data)}),c=>c.charCodeAt(0));
    const dt=new DataTransfer();dt.items.add(new File([bytes],${JSON.stringify(name)}));
    if(${drop})window.dispatchEvent(new DragEvent("drop",{dataTransfer:dt,bubbles:true,cancelable:true}));
    else{const input=document.querySelector("#file-input");input.files=dt.files;input.dispatchEvent(new Event("change",{bubbles:true}));}
    return true;})()`);
  await open("first-model.g1m",model);
  await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="first-model.g1m"&&!document.querySelector("#model-canvas").hidden'),"synthetic model opened");
  await evaluate(`(async()=>{const {ModelViewport}=await import("./renderer.js");const request=ModelViewport.prototype.request,dispose=ModelViewport.prototype.disposeStudioScene;window.__studioDisposeCount=0;ModelViewport.prototype.request=function(...args){window.__studioTestViewport=this;return request.apply(this,args)};ModelViewport.prototype.disposeStudioScene=function(...args){if(args[0]&&!args[0].disposed)window.__studioDisposeCount++;return dispose.apply(this,args)};document.querySelector("#grid-button").click();document.querySelector("#grid-button").click();return true})()`);
  await open("first-texture.g1t",first);
  await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="first-texture.g1t"&&!document.querySelector("#texture-wrap").hidden'),"synthetic texture opened");
  const before=await evaluate(`(()=>{const c=document.querySelector("#model-canvas"),v=window.__studioTestViewport;return {hidden:c.hidden,parent:c.parentElement.id,title:document.querySelector("#asset-title").textContent,counts:document.querySelector("#status-counts").textContent,camera:[v.yaw,v.pitch,v.distance,...v.pan],previewMeshes:v.meshes.length}})()`);
  assert.equal(before.hidden,true,"texture preview hides the 3D canvas");
  assert.equal(before.parent,"viewport");
  assert.ok(before.previewMeshes>0,"preview meshes survive the texture switch");
  await evaluate('document.querySelector("#studio-toggle").click()');
  await waitFor(()=>evaluate('document.querySelector("#studio-panel").hidden===false&&document.querySelector("#studio-status").textContent.includes("box scene")'),"Studio entered from texture");
  const entered=await evaluate(`(()=>{const c=document.querySelector("#model-canvas"),r=c.getBoundingClientRect(),v=window.__studioTestViewport;return {hidden:c.hidden,parent:c.parentElement.id,visible:r.width>0&&r.height>0,studioVisible:v.studioSceneVisible,camera:[v.yaw,v.pitch,v.distance,...v.pan],previewMeshes:v.meshes.length}})()`);
  assert.equal(entered.hidden,false,"Studio clears the inherited hidden state");
  assert.equal(entered.parent,"studio-viewport");assert.equal(entered.visible,true);assert.equal(entered.studioVisible,true);
  assert.deepEqual(entered.camera,before.camera);assert.equal(entered.previewMeshes,before.previewMeshes);
  await open("dropped-texture.g1t",second,true);
  await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="dropped-texture.g1t"&&!document.querySelector("#texture-wrap").hidden'),"texture drop in Studio opened");
  const dropped=await evaluate(`(()=>{const c=document.querySelector("#model-canvas"),r=c.getBoundingClientRect(),v=window.__studioTestViewport;return {hidden:c.hidden,parent:c.parentElement.id,visible:r.width>0&&r.height>0,studioPanel:!document.querySelector("#studio-panel").hidden,studioVisible:v.studioSceneVisible,camera:[v.yaw,v.pitch,v.distance,...v.pan],previewMeshes:v.meshes.length}})()`);
  assert.equal(dropped.studioPanel,true);assert.equal(dropped.studioVisible,true);
  assert.equal(dropped.hidden,false,"texture drop/show does not hide the Studio canvas");
  assert.equal(dropped.parent,"studio-viewport");assert.equal(dropped.visible,true);
  assert.deepEqual(dropped.camera,before.camera);assert.equal(dropped.previewMeshes,before.previewMeshes);
  await evaluate('document.querySelector("#studio-return").click()');
  await waitFor(()=>evaluate('document.querySelector("#studio-panel").hidden===true'),"Studio exited");
  const after=await evaluate(`(()=>{const c=document.querySelector("#model-canvas"),v=window.__studioTestViewport;return {hidden:c.hidden,parent:c.parentElement.id,title:document.querySelector("#asset-title").textContent,texture:!document.querySelector("#texture-wrap").hidden,route:new URL(location.href).searchParams.get("studio"),counts:document.querySelector("#status-counts").textContent,camera:[v.yaw,v.pitch,v.distance,...v.pan],previewMeshes:v.meshes.length,scene:v.studioSceneGroup}})()`);
  assert.equal(after.hidden,true,"texture preview hidden state restored on Studio exit");
  assert.equal(after.parent,"viewport");assert.equal(after.title,"dropped-texture.g1t");assert.equal(after.texture,true);
  assert.equal(after.route,null);assert.equal(after.counts,before.counts);
  assert.deepEqual(after.camera,before.camera);assert.equal(after.previewMeshes,before.previewMeshes);
  assert.equal(after.scene,null);assert.ok(await evaluate('window.__studioDisposeCount')>=1,"Studio scene group disposed on exit");
});

test("Invented approved-structure import exercises charm opt-in, motion isolation and stale sidecar cancellation",{timeout:120000},async t=>{
  const {evaluate}=await harness(t,{approvedFixture:true});
  await evaluate('document.querySelector("#files-tab").click()');
  await waitFor(()=>evaluate('document.querySelector("#files-tab").getAttribute("aria-pressed")==="true"'),"Files view selected");
  await evaluate(`(async()=>{
    const {ModelViewport}=await import("./renderer.js");
    const stage=ModelViewport.prototype.stageStudioScene;
    ModelViewport.prototype.stageStudioScene=function(...args){window.__charmTestView=this;return stage.apply(this,args)};
    window.__selectFiles=(selector,files)=>{
      const transfer=new DataTransfer();
      for(const file of files)transfer.items.add(file);
      const input=document.querySelector(selector);input.files=transfer.files;input.dispatchEvent(new Event("change"));
    };
    window.__fixtureSidecar=poseId=>new File([JSON.stringify({
      schema:"iori-charm-sidecar/1",meshSha256:"a".repeat(64),transformSha256:"b".repeat(64),
      poseId,swordId:"prop-c",charmId:"prop-unassigned",charmMeshId:"fixture-charm",
      swordParentConfirmed:true,swordParentBone:"fixture-bone",pivotMethod:"estimated",
      pivot:[0,0,0],length:.2,gravity:9.81
    })],"fixture.json",{type:"application/json"});
    window.__charmSnapshot=()=>{
      const view=window.__charmTestView,gl=view.gl,previous=gl.getParameter(gl.ARRAY_BUFFER_BINDING);
      const result=new Map();
      try{for(const [id,mesh] of view.studioSceneGroup.partMeshes){
        const buffers=mesh.bufs.slice(0,2).map(buf=>{
          gl.bindBuffer(gl.ARRAY_BUFFER,buf);
          const arr=new Float32Array(gl.getBufferParameter(gl.ARRAY_BUFFER,gl.BUFFER_SIZE)/4);
          gl.getBufferSubData(gl.ARRAY_BUFFER,0,arr);return arr;
        });result.set(id,buffers);
      }}finally{gl.bindBuffer(gl.ARRAY_BUFFER,previous)}
      return result;
    };
    window.__charmChanged=()=>[...window.__charmSnapshot()].filter(([id,buffers])=>
      buffers.some((buffer,i)=>buffer.some((n,j)=>n!==window.__charmRest.get(id)[i][j]))).map(([id])=>id);
    return true;
  })()`);
  await evaluate('document.querySelector("#studio-toggle").click()');
  await waitFor(()=>evaluate('document.querySelector("#studio-status").textContent.includes("box scene")'),"Synthetic default");
  assert.equal(await evaluate('document.querySelector("#studio-charm-enabled").disabled'),true);
  await evaluate(`window.__selectFiles("#studio-approved-files",[new File(["a"],"fixture-a.json"),new File(["b"],"fixture-b.json")])`);
  await waitFor(()=>evaluate('document.querySelector("#studio-loaded-state").textContent.includes("Approved profile v2")'),"Invented approved fixture");
  assert.equal(await evaluate('document.querySelector("#studio-charm-sidecar").disabled'),false);
  await evaluate('window.__selectFiles("#studio-charm-sidecar",[window.__fixtureSidecar("pose-neutral")])');
  await waitFor(()=>evaluate('!document.querySelector("#studio-charm-enabled").disabled'),"Matching fixture sidecar");
  assert.equal(await evaluate('document.querySelector("#studio-charm-enabled").checked'),false);
  await evaluate('window.__charmRest=window.__charmSnapshot();document.querySelector("#studio-charm-enabled").click();document.querySelector("#studio-charm-kick-x").click()');
  await waitFor(()=>evaluate('window.__charmChanged().length===1'),"Only charm moved");
  assert.deepEqual(await evaluate('window.__charmChanged()'),["prop-unassigned"]);
  await evaluate('document.querySelector("#studio-charm-pause").click();document.querySelector("#studio-charm-reset").click()');
  assert.deepEqual(await evaluate('window.__charmChanged()'),[]);
  await evaluate('document.querySelector(`[data-studio-preset="pose-np"]`).click()');
  await waitFor(()=>evaluate('document.querySelector("#studio-pose-title").textContent==="NP"'),"NP replaced");
  assert.equal(await evaluate('document.querySelector("#studio-charm-enabled").checked'),false);
  assert.equal(await evaluate('document.querySelector("#studio-charm-enabled").disabled'),true);
  // A sidecar started immediately before pose replacement must never activate the
  // other pose, even though the import itself remains available.
  await evaluate('window.__selectFiles("#studio-charm-sidecar",[window.__fixtureSidecar("pose-np")]);document.querySelector(`[data-studio-preset="pose-neutral"]`).click()');
  await waitFor(()=>evaluate('document.querySelector("#studio-pose-title").textContent==="Neutral"'),"Neutral replaced");
  await evaluate('document.querySelector(`[data-studio-preset="pose-np"]`).click()');
  await waitFor(()=>evaluate('document.querySelector("#studio-pose-title").textContent==="NP"'),"NP revisited");
  assert.equal(await evaluate('document.querySelector("#studio-charm-enabled").disabled'),true);
  await evaluate('document.querySelector("#studio-use-synthetic").click()');
  await waitFor(()=>evaluate('document.querySelector("#studio-status").textContent.includes("box scene")'),"Synthetic fallback");
  assert.equal(await evaluate('document.querySelector("#studio-charm-sidecar").disabled'),true);
  assert.equal(await evaluate('document.querySelector("#studio-charm-enabled").disabled'),true);
  await evaluate('document.querySelector("#studio-return").click()');
  await waitFor(()=>evaluate('window.__charmTestView.studioSceneGroup===null'),"Studio group disposed");
});


// The regression here is the workspace shell and reachable controls, not a
// change in the renderer/material/attachment semantics. All assets are invented.
test("phone workspace bar is one row and compact Studio evidence does not obscure its model",{timeout:120000},async t=>{
  const {evaluate,send}=await harness(t);
  await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  const tools=await evaluate('(()=>{const a=document.querySelector(".header-actions"),r=a.getBoundingClientRect(),es=[...a.children].filter(x=>x.getBoundingClientRect().height>0),b=document.querySelector("#studio-toggle"),s=document.querySelector(".studio-toggle-short");const q=s?.getBoundingClientRect();return {height:r.height,rows:[...new Set(es.map(x=>Math.round(x.getBoundingClientRect().top)))],touch:es.map(x=>x.getBoundingClientRect().height),label:q&&[q.left,q.right,b.getBoundingClientRect().left,b.getBoundingClientRect().right],name:b.getAttribute("aria-label")}})()');
  assert.ok(tools.height<=64&&tools.rows.length===1&&tools.touch.length===7,"every workspace control fits one phone row "+JSON.stringify(tools));
  assert.ok(tools.touch.every(h=>h>=44),"every phone toolbar target is at least 44px high");
  assert.ok(tools.label&&tools.label[0]>=tools.label[2]&&tools.label[1]<=tools.label[3],"visible Studio text fits its button");
  assert.equal(tools.name,"Iori Mounting Studio");
  await evaluate('document.querySelector("#files-tab").click()');
  await evaluate('document.querySelector("#studio-toggle").click()');
  await waitFor(()=>evaluate('document.querySelector("#studio-status").textContent.includes("box scene")'),"Studio synthetic scene presented");
  for(const [width,height] of [[390,844],[1366,600]]){
    await send("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:width<=600});
    await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    const sizes=await evaluate('(()=>{const r=s=>document.querySelector(s).getBoundingClientRect(),v=r("#studio-viewport"),note=r("#studio-status"),p=r("#studio-panel"),scene=r(".studio-scene");return {viewport:[v.top,v.bottom,v.width,v.height],note:[note.top,note.bottom],scene:[scene.top,scene.bottom],panel:[p.top,p.bottom],timeline:getComputedStyle(document.querySelector("#timeline")).display,bodyScroll:scrollY,visible:getComputedStyle(document.querySelector("#studio-status")).display}})()');
    assert.ok((sizes.viewport[0]>=sizes.note[1]-.5||sizes.note[0]>=sizes.viewport[1]-.5)&&sizes.viewport[2]>100&&sizes.viewport[3]>100,"Studio note occupies space outside the canvas "+JSON.stringify(sizes));
    assert.equal(sizes.timeline,"none","unrelated motion row is hidden in Studio");
    assert.notEqual(sizes.visible,"none");
  }
  await evaluate('document.querySelector("#studio-return").click()');
  await waitFor(()=>evaluate('document.querySelector("#studio-panel").hidden'),"preview restored");
  const strip=()=>evaluate('getComputedStyle(document.querySelector("#timeline")).display');
  assert.equal(await strip(),"none","with nothing selected the motion strip takes no space");
  await evaluate('document.querySelector("[data-session-id=demo-model] .asset-row").click()');
  await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="Procedural gate"'),"model selected after Studio");
  assert.notEqual(await strip(),"none","normal preview restores its motion row");
});

test("compare scroll owner exposes both panes and text contrast is independent from display fill",{timeout:120000},async t=>{
  const {evaluate,send}=await harness(t);
  await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await evaluate('document.querySelector("#files-tab").click()');
  const files=[["11111111.g1m",g1m().toString("base64")],["22222222.g1m",g1m({positions:[[0,0,0],[2,0,0],[2,3,0],[0,3,0]]}).toString("base64")],["33333333.g1t",g1t().toString("base64")]];
  await evaluate('(()=>{const dt=new DataTransfer();for(const [name,b64] of '+JSON.stringify(files)+'){dt.items.add(new File([Uint8Array.from(atob(b64),c=>c.charCodeAt(0))],name));}const input=document.querySelector("#file-input");input.files=dt.files;input.dispatchEvent(new Event("change"));return true;})()');
  await waitFor(()=>evaluate('[...document.querySelectorAll("#library-list .asset-row")].some(x=>x.textContent.includes("11111111.g1m"))'),"invented models loaded");
  await evaluate('[...document.querySelectorAll("#library-list .asset-row")].find(x=>x.textContent.includes("11111111.g1m")).click()');
  await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="11111111.g1m"'),"local model selected");
  await evaluate('document.querySelector("#compare-toggle").click()');
  await waitFor(()=>evaluate('window.__EIGETSU_COMPARE__.active()&&window.__EIGETSU_COMPARE__.state().slots.A.status==="ready"&&window.__EIGETSU_COMPARE__.state().slots.B.status==="ready"'),"both panes ready");

  for(const [w,h] of [[390,844],[1366,600]]){
    await send("Emulation.setDeviceMetricsOverride",{width:w,height:h,deviceScaleFactor:1,mobile:w<=600});
    await evaluate('document.querySelector(".viewport.comparing").scrollTop=0;new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    const owner=await evaluate('(()=>{const p=document.querySelector(".viewport.comparing"),r=p.getBoundingClientRect(),c=document.querySelector("#compare-canvas-wrap-a").getBoundingClientRect();return {scroll:p.scrollHeight,height:p.clientHeight,overflow:getComputedStyle(p).overflowY,first:c.top,visibleBottom:r.bottom,rect:[r.left,r.top,r.width,r.height],root:scrollY}})()');
    assert.ok(/auto|scroll/.test(owner.overflow)&&owner.scroll>owner.height,"Compare has one user-scrollable panel "+JSON.stringify(owner));
    assert.ok(owner.first<owner.visibleBottom,"initial fold includes some of first model "+JSON.stringify(owner));
    // Real wheel input outside the canvas must move the preview panel.
    await send("Input.dispatchMouseEvent",{type:"mouseWheel",x:owner.rect[0]+5,y:owner.rect[1]+10,deltaX:0,deltaY:900});
    await waitFor(()=>evaluate('document.querySelector(".viewport.comparing").scrollTop>0'),"real wheel scrolls Compare panel");
    await evaluate('document.querySelector("#compare-texture-source-b").focus();true');
    const reachable=await evaluate('(()=>{const e=document.activeElement,r=e.getBoundingClientRect(),p=document.querySelector(".viewport.comparing").getBoundingClientRect(),target=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return {id:e.id,visible:r.top>=p.top-1&&r.bottom<=p.bottom+1&&r.bottom<=innerHeight&&r.top>=0,hit:target===e||e.contains(target),height:r.height,root:scrollY}})()');
    assert.equal(reachable.id,"compare-texture-source-b");
    assert.ok(reachable.visible&&reachable.hit,"pane B texture source genuinely visible and hit-testable "+JSON.stringify(reachable));
    assert.equal(reachable.root,owner.root,"focus does not move the entire document");
    if(w<=600)assert.ok(reachable.height>=44,"phone texture select has a 44px interaction target");
  }
  await evaluate('document.querySelector(".compare-limits").open=true;true');
  assert.match(await evaluate('document.querySelector(".compare-note").textContent'),/128 MiB.*64 MiB.*not VRAM usage/);
  const checkContrast=(sel)=>evaluate('(()=>{const el=document.querySelector('+JSON.stringify(sel)+'),rgb=value=>(value.match(/[0-9.]+/g)||[]).map(Number),lum=c=>c.slice(0,3).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4}).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);let bg=el;while(bg){const c=rgb(getComputedStyle(bg).backgroundColor);if(c.length===3||c.length===4&&c[3]===1)break;bg=bg.parentElement}const a=lum(rgb(getComputedStyle(el).color)),b=lum(rgb(getComputedStyle(bg).backgroundColor));return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)})()');
  for(const theme of ["light","dark"]){
    await evaluate('document.querySelector("[data-eigetsu-theme-value='+theme+']").click()');
    const fills=[];
    for(const choice of ["dark","mid","light"]){
      await evaluate('document.querySelector("[data-background-choice='+choice+']").click()');
      await waitFor(()=>evaluate('document.querySelector("#viewport").dataset.background==="'+choice+'"'),choice+" background state");
      fills.push(await evaluate('getComputedStyle(document.querySelector("#compare-canvas-wrap-a")).backgroundColor'));
      for(const sel of [".compare-note","#compare-scale-note",".compare-sync","#compare-texture-status-a"]){
        const contrast=await checkContrast(sel);
        assert.ok(contrast>=4.5,theme+" "+choice+" "+sel+" contrast "+contrast);
      }
    }
    assert.equal(new Set(fills).size,3,"all three view background choices affect the canvas");
  }
});

test("short desktop and landscape Studio windows keep drawing and late controls reachable",{timeout:120000},async t=>{
  const {evaluate,send}=await harness(t);
  await evaluate('document.querySelector("#files-tab").click()');
  await evaluate('document.querySelector("#studio-toggle").click()');
  await waitFor(()=>evaluate('document.querySelector("#studio-status").textContent.includes("box scene")'),"Studio synthetic scene presented");
  for(const [width,height] of [[1366,384],[683,384],[844,390]]){
    await send("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:false});
    await evaluate('document.querySelector(".studio-inspector").scrollTop=0;new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    // The controls scroll beside the canvas, so the model stays in view.
    const metrics=await evaluate('(()=>{const p=document.querySelector(".studio-inspector"),r=p.getBoundingClientRect(),c=document.querySelector("#studio-viewport canvas").getBoundingClientRect();return {height:c.height,width:c.width,scrollHeight:p.scrollHeight,clientHeight:p.clientHeight,overflow:getComputedStyle(p).overflowY,rect:[r.left,r.top,r.width,r.height],root:scrollY}})()');
    assert.ok(metrics.height>=219&&metrics.width>100,"usable canvas at "+width+"x"+height+": "+JSON.stringify(metrics));
    assert.ok(/auto|scroll/.test(metrics.overflow)&&metrics.scrollHeight>metrics.clientHeight,"Studio has an actual scroll owner "+JSON.stringify(metrics));
    const delta=await evaluate('(()=>{const r=document.querySelector("[data-studio-view=model]").getBoundingClientRect(),p=document.querySelector(".studio-inspector").getBoundingClientRect();return r.top+r.height/2-p.top-p.height/2})()');
    await send("Input.dispatchMouseEvent",{type:"mouseWheel",x:metrics.rect[0]+3,y:metrics.rect[1]+10,deltaX:0,deltaY:delta});
    await waitFor(()=>evaluate('document.querySelector(".studio-inspector").scrollTop>0'),"real wheel scrolls short Studio");
    const hit=await evaluate('(()=>{const e=document.querySelector("[data-studio-view=model]"),r=e.getBoundingClientRect(),p=document.querySelector(".studio-inspector").getBoundingClientRect(),target=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return {visible:r.top>=p.top-1&&r.bottom<=p.bottom+1&&r.bottom<=innerHeight&&r.top>=0,hit:target===e||e.contains(target),root:scrollY,rect:[r.left,r.top,r.width,r.height]}})()');
    assert.ok(hit.visible&&hit.hit,"late Model control is actually visible/hit-testable at "+width+"x"+height+": "+JSON.stringify(hit));
    assert.equal(hit.root,metrics.root,"Studio scroll does not move the document");
  }
});
