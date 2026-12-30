// SPDX-License-Identifier: GPL-3.0-only
// Exercises file and catalog opens and visibility controls with synthetic cloth.
import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createServer} from "node:http";
import {mkdtemp, readFile, realpath, rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {browserAssets} from "../tools/modules.mjs";
import {g1m,clothNunoFixture,wideClothIndices} from "./fixtures.mjs";

const model=g1m({clothStreams:true,clothDeform:true,clothIndexTypes:[7,7,7,7],clothIndexValues:wideClothIndices,
  nuno:clothNunoFixture(),skeleton:1,
  submeshes:[{primitives:[{}]},{primitives:[{}]}],
  meshGroups:[{name:"body",kind:0,indices:[0]},{name:"cloth",kind:1,externalID:0,indices:[1]}]});
const localModel=Buffer.from(model);localModel.writeUInt32LE(1,16);
const hash=createHash("sha256").update(model).digest("hex");
const entries=[{id:"wide",name:"Wide cloth",aliases:[],variant:"Synthetic",status:"reference",
  evidence:"Synthetic fixture",fileId:"12345678",sha256:hash}];
test("wide cloth opens from files and catalog and survives preset changes", {timeout:180000}, async t=>{
  const executable=await findChromium();
  const profile=await mkdtemp(path.join(os.tmpdir(),"cloth-indices-"));
  const server=createServer(async(req,res)=>{
    const name=new URL(req.url,"http://127.0.0.1").pathname.slice(1)||"index.html";
    if(req.method!=="GET"||!browserAssets.has(name)){res.writeHead(404).end();return;}
    try{
      let data;
      if(name.startsWith("fonts/")||name.startsWith("shared/")){
        try{data=await readFile(new URL("../"+name,import.meta.url));}
        catch(error){if(error.code!=="ENOENT")throw error;data=await readFile(new URL("../../../website/"+name,import.meta.url));}
      }else data=await readFile(new URL((process.env.EIGETSU_TEST_BUILT_VIEWER==="1"
        ?"../../../website/viewer/":"../src/")+name,import.meta.url));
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
    if(path.dirname(actual)!==parent||!path.basename(actual).startsWith("cloth-indices-"))throw Error("Unexpected profile path");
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
      document.querySelector("#status-folder").textContent.includes(${JSON.stringify(name)})`,"folder indexed "+name);
  };
  const selectCatalog=async name=>{
    await click("#catalog-tab");
    const selector=`.asset-row[data-fixture="${name}"]`;
    const found=await evaluate(`(()=>{const e=[...document.querySelectorAll(".asset-row")].find(x=>x.querySelector(".asset-name")?.textContent===${JSON.stringify(name)});
      if(!e)return false;e.dataset.fixture=${JSON.stringify(name)};return true;})()`);
    assert.ok(found,"catalog row "+name);await click(selector);await click("#catalog-open");
  };
  await send("Page.enable");await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await send("Page.navigate",{url:"http://127.0.0.1:"+server.address().port+"/"});
  try{await wait('!!document.querySelector("#folder-remember") && !document.querySelector("#folder-remember").disabled',"viewer ready");}
  catch(error){throw Error(error.message+" "+JSON.stringify(await evaluate('({url:location.href,state:document.readyState,title:document.title,body:document.body?.innerText.slice(0,250),resources:performance.getEntriesByType("resource").filter(x=>x.responseStatus>=400).map(x=>x.name)})')));}


  // Explicit local file open uses the same browser decoder as a catalog open.
  await evaluate(`(()=>{const dt=new DataTransfer();
    dt.items.add(new File([Uint8Array.from(atob(${JSON.stringify(localModel.toString("base64"))}),c=>c.charCodeAt(0))],"local.g1m"));
    const el=document.querySelector("#file-input");el.files=dt.files;el.dispatchEvent(new Event("change"));return true;})()`);
  await wait('document.querySelector("#asset-title").textContent==="local.g1m"',"explicit open");
  // Check the browser decoder on the same bytes opened through the viewer UI.
  const geometry=await evaluate(`(async()=>{
    const {parseG1M}=await import("./formats.js");
    const {clothControlPointEntries,reconstructClothMesh}=await import("./cloth-reconstruct.js");
    const bytes=Uint8Array.from(atob(${JSON.stringify(localModel.toString("base64"))}),c=>c.charCodeAt(0));
    const model=parseG1M(bytes.buffer);
    const entry=clothControlPointEntries(model.nuno).entries[0];
    const mesh=model.clothSubmeshes[0];
    return {positions:[...reconstructClothMesh(mesh,entry).positions],indices:[0,1,2,3].map(i=>mesh.cloth.indexLayers[0][i*4])};
  })()`);
  assert.deepEqual(geometry.indices,[398,397,396,395]);
  assert.deepEqual(geometry.positions,[0,0,0,1,0,0,1,1,0,0,1,0]);
  for(const [a,b,c] of [[0,1,2],[0,2,3]]){
    const p=i=>geometry.positions.slice(i*3,i*3+3);
    const [x,y,z]=[p(a),p(b),p(c)];
    assert.ok(Math.abs((y[0]-x[0])*(z[1]-x[1])-(y[1]-x[1])*(z[0]-x[0]))>0);
  }
  const surface=()=>evaluate('({enabled:!document.querySelector("#cloth-reconstruct-overlay").disabled,checked:document.querySelector("#cloth-reconstruct-overlay").checked,options:[...document.querySelector("#submesh").options].map(x=>x.textContent),summary:document.querySelector("#cloth-mesh-summary").textContent})');
  const checkSurface=async()=>{
    const s=await surface();
    assert.equal(s.enabled,true);assert.equal(s.checked,true);
    assert.ok(s.options.some(x=>x.includes("Cloth")&&x.includes("reconstructed")),JSON.stringify(s));
    assert.match(s.summary,/reconstruct/i);
  };
  await checkSurface();
  await selectFolder("WideFolder",[["model_12345678.g1m",model]]);
  await selectCatalog("Wide cloth");
  try{await wait('document.querySelector("#asset-title").textContent==="model_12345678.g1m"',"catalog open");}
  catch(error){throw Error(error.message+" "+JSON.stringify(await evaluate('({title:document.querySelector("#asset-title").textContent,message:document.querySelector("#catalog-message").textContent,folder:document.querySelector("#folder-status").textContent})')));}
  await checkSurface();
  const press=async name=>evaluate(`document.querySelector("#mesh-state-${name}").click()`);
  const pressed=async name=>evaluate(`document.querySelector("#mesh-state-${name}").getAttribute("aria-pressed")`);
  await press("all");assert.equal(await pressed("all"),"true");await checkSurface();
  await evaluate('[...document.querySelectorAll(".mesh-group-tree")].forEach(t=>t.open=true)');
  await wait('document.querySelectorAll(".mesh-submesh-row").length>0',"manual controls");
  await evaluate('document.querySelector(".mesh-submesh-row input").click()');
  assert.equal(await pressed("custom"),"true");await checkSurface();
  await press("all");await press("custom");assert.equal(await pressed("custom"),"true");await checkSurface();
  await press("default");
  await wait('!document.querySelector("#mesh-state-default").disabled',"default resolved");
  assert.equal(await pressed("all"),"true");
  assert.match(await evaluate('document.querySelector("#mesh-state-status").textContent'),/Default unavailable/);
  await checkSurface();
  await press("reset");
  await wait('!document.querySelector("#mesh-state-reset").disabled',"reset resolved");
  assert.equal(await pressed("all"),"true");
  assert.match(await evaluate('document.querySelector("#mesh-state-status").textContent'),/Reset unavailable/);
  await checkSurface();
  await evaluate('document.querySelector("#cloth-reconstruct-overlay").click()');
  assert.equal((await surface()).options.some(x=>x.includes("reconstructed")),false);
  await evaluate('document.querySelector("#cloth-reconstruct-overlay").click()');await checkSurface();
});
