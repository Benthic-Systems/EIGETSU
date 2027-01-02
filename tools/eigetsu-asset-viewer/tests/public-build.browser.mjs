// SPDX-License-Identifier: GPL-3.0-only
// Hosted public viewer: the source-only Studio workspace must fail closed in
// published and raw-source-public-profile variants, and normal viewer flows
// must keep working on desktop and phones.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,readFile,realpath,rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {connectCDP,findChromium,launchChromium,waitFor} from "../tools/browser-harness.mjs";
import {browserAssets,generatedOutputs,publicBuildProfile,viewerFiles} from "../tools/modules.mjs";
import {g1m} from "./fixtures.mjs";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const source=path.join(root,"src");
const website=path.resolve(root,"../../website");
const publishedViewer=path.join(website,"viewer");
const viewerAssetSet=new Set([...viewerFiles,...generatedOutputs.map(output=>output.file)]);

async function harness(t,{variant}){
  assert.ok(["published","source-public"].includes(variant));
  const executable=await findChromium(),profile=await mkdtemp(path.join(os.tmpdir(),"public-build-"));
  const server=createServer(async(req,res)=>{
    const raw=new URL(req.url,"http://127.0.0.1").pathname;
    let name=decodeURIComponent(raw).replace(/^\/+/,"");
    if(name===""||name==="viewer/"||name==="viewer"||name==="viewer/index.html")name="viewer/index.html";
    if(req.method!=="GET"){res.writeHead(404).end();return;}
    try{
      let bytes,mime;
      if(name.startsWith("shared/")||name.startsWith("fonts/")){
        if(!browserAssets.has(name)){res.writeHead(404).end();return;}
        bytes=await readFile(path.resolve(website,name));mime=browserAssets.get(name);
      }else if(name.startsWith("viewer/")){
        const file=name.slice("viewer/".length);
        if(!viewerAssetSet.has(file)||!browserAssets.has(file)){res.writeHead(404).end();return;}
        mime=browserAssets.get(file);
        if(variant==="published"){
          bytes=await readFile(path.join(publishedViewer,file));
        }else if(file==="build-profile.js"){
          bytes=Buffer.from(publicBuildProfile);
        }else{
          bytes=await readFile(path.join(source,file));
        }
      }else{res.writeHead(404).end();return;}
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
    if(path.dirname(actual)!==parent||!path.basename(actual).startsWith("public-build-"))throw Error("Unexpected browser profile path");
    await rm(actual,{recursive:true,force:true,maxRetries:6,retryDelay:200});
  });
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  launched=await launchChromium(executable,profile);cdp=await connectCDP(launched.endpoint);
  const {targetId}=await cdp.call("Target.createTarget",{url:"about:blank"});
  const {sessionId}=await cdp.call("Target.attachToTarget",{targetId,flatten:true});
  const send=(method,params={})=>cdp.call(method,params,sessionId);
  const evaluate=async expression=>{
    const r=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
    if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description??r.exceptionDetails.text);
    return r.result.value;
  };
  await send("Page.enable");await send("Runtime.enable");
  await send("Page.addScriptToEvaluateOnNewDocument",{source:`{
    window.__errors=[];
    addEventListener("error",event=>window.__errors.push(String(event.message||event.error)));
    addEventListener("unhandledrejection",event=>window.__errors.push(String(event.reason)));
  }`});
  let visit=0;
  const origin="http://127.0.0.1:"+server.address().port+"/viewer/";
  const navigate=async({width=1400,height=900,query="",hash=""}={})=>{
    await send("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:width<=600});
    await send("Page.navigate",{url:origin+"index.html?visit="+(++visit)+query+hash});
    await waitFor(()=>evaluate('document.readyState==="complete"&&!!document.querySelector("#viewer-start-choose")&&document.querySelector("#folder-remember")?.disabled===false'),"public viewer init",30000);
  };
  const click=selector=>evaluate(`document.querySelector(${JSON.stringify(selector)}).click();true`);
  const waitForState=async(predicate,label)=>waitFor(async()=>predicate(await evaluate(`(()=>{
    const q=s=>document.querySelector(s);
    const pressed=id=>q("#"+id)?.getAttribute("aria-pressed");
    return {title:q("#asset-title").textContent,canvas:!!q("#model-canvas")&&!q("#model-canvas").hidden,
      label:q("#viewer-workspace-label")?.textContent||"",view:q(".workspace")?.dataset.libraryView||"",
      folder:!!q("#folder-panel")&&!q("#folder-panel").hidden,catalog:!!q("#catalog-panel")&&!q("#catalog-panel").hidden,
      compare:window.__EIGETSU_COMPARE__?.active()||false,comparePanel:!!q("#compare-panel")&&!q("#compare-panel").hidden,
      studioMode:q(".workspace")?.dataset.studioMode||null,
      pressed:["folder-tab","catalog-tab","preview-shortcut","compare-toggle"].map(pressed),
      search:location.search,hash:location.hash,errors:window.__errors.slice()};
  })()`)),label);
  return {send,evaluate,navigate,click,waitForState};
}

function assertNoStudioMarkup(){
  return `(()=>{
    const ids=[...document.querySelectorAll('[id^="studio-"]')].map(el=>el.id);
    const studioUse=[...document.querySelectorAll("use")].filter(el=>el.getAttribute("href")==="#i-studio"||
      el.getAttributeNS("http://www.w3.org/1999/xlink","href")==="#i-studio").length;
    const studioText=/Iori Mounting Studio/i.test(document.body.textContent||"");
    const studioControls=document.querySelectorAll('#studio-toggle,#studio-panel,#studio-title,#studio-return,[aria-label="Iori Mounting Studio"],[data-studio-preset],#iori-native-panel,#native-iori-frame,[data-native-pose]').length;
    const workspace=document.querySelector(".workspace"),stage=document.querySelector(".stage");
    return {ids,studioUse,studioText,studioControls,
      workspaceStudio:workspace.dataset.studioMode||null,stageStudio:stage.dataset.studioMode||null,
      label:document.querySelector("#viewer-workspace-label")?.textContent||""};
  })()`;
}

test("published hosted viewer fails closed for Studio routes, history and injected controls",{timeout:180000},async t=>{
  const {send,evaluate,navigate,click,waitForState}=await harness(t,{variant:"published"});
  await navigate({query:"&keep=yes&studio=1",hash:"#mode=standard"});
  const initial=await evaluate(assertNoStudioMarkup());
  assert.deepEqual(initial.ids,["studio-preset-label"],"only the normal preview lighting label remains");
  assert.equal(initial.studioUse,0);assert.equal(initial.studioText,false);assert.equal(initial.studioControls,0);
  assert.equal(initial.workspaceStudio,null);assert.equal(initial.stageStudio,null);
  assert.doesNotMatch(initial.label,/studio/i);
  assert.deepEqual(await evaluate(`({studio:new URL(location.href).searchParams.get("studio"),keep:new URL(location.href).searchParams.get("keep"),hash:location.hash})`),
    {studio:null,keep:"yes",hash:"#mode=standard"},"?studio=1 is stripped while query siblings and the HTML hash survive");
  assert.equal(await evaluate('document.querySelector("#research-area").hidden'),true,"the standard HTML hash state is applied");
  assert.equal(await evaluate('document.querySelector("#preview-panel").hidden'),false,"#mode=standard keeps the normal preview workspace visible");
  assert.deepEqual(await evaluate('window.__errors'),[]);

  // A dynamically injected Studio control is inert: no public listener exists.
  await click("#preview-shortcut");
  await evaluate(`(()=>{
    const button=document.createElement("button");button.id="studio-toggle";button.type="button";
    button.setAttribute("aria-label","Iori Mounting Studio");button.textContent="Studio";
    document.querySelector(".viewer-toolbar").prepend(button);
    button.click();
    return true;
  })()`);
  await evaluate('new Promise(resolve=>setTimeout(resolve,50))');
  const injected=await evaluate(`({studioMode:document.querySelector(".workspace").dataset.studioMode||null,
    panel:!!document.querySelector("#studio-panel"),label:document.querySelector("#viewer-workspace-label").textContent,
    search:location.search,hash:location.hash})`);
  assert.equal(injected.studioMode,null);assert.equal(injected.panel,false);
  assert.equal(injected.label,"Preview");assert.equal(new URL("http://x"+injected.search).searchParams.get("studio"),null);
  assert.equal(injected.hash,"#mode=standard","hash behavior is untouched by the injected Studio control");
  await evaluate('document.querySelector("#studio-toggle").remove();true');

  // Keyboard shortcuts/tab traversal never reveal or activate Studio.
  for(const key of ["s","S","5"," "]){
    await send("Input.dispatchKeyEvent",{type:"keyDown",key,text:key.length===1?key:undefined});
    await send("Input.dispatchKeyEvent",{type:"keyUp",key});
  }
  await evaluate('document.body.focus()');
  for(let i=0;i<25;i++)await send("Input.dispatchKeyEvent",{type:"keyDown",key:"Tab",code:"Tab",windowsVirtualKeyCode:9});
  assert.equal(await evaluate(`[...document.querySelectorAll(":focus,[aria-label]")].some(el=>/studio/i.test(el.getAttribute?.("aria-label")||""))`),false);
  assert.equal(await evaluate('document.querySelector(".workspace").dataset.studioMode||null'),null);

  // Programmatic/history routes cannot enter Studio and are cleaned on route sync.
  await evaluate(`history.pushState({studioAttempt:true},"","?studio=1#mode=standard");window.dispatchEvent(new PopStateEvent("popstate"));true`);
  await waitFor(()=>evaluate('new URL(location.href).searchParams.get("studio")===null'),"programmatic studio query stripped on popstate");
  assert.equal(await evaluate('location.hash'),"#mode=standard");
  assert.equal(await evaluate('document.querySelector(".workspace").dataset.studioMode||null'),null);
  await evaluate(`location.href="?studio=1#mode=standard";true`);
  await waitFor(()=>evaluate('new URL(location.href).searchParams.get("studio")===null'),"direct query stripped on hash navigation");
  // Browser Back/Forward across a crafted entry never activates Studio.
  await evaluate(`history.pushState({studioAttempt:true},"","?studio=1#mode=standard");true`);
  await evaluate('history.back()');
  await waitFor(()=>evaluate('new URL(location.href).searchParams.get("studio")===null'),"Back leaves the crafted entry clean");
  await evaluate('history.forward()');
  await waitFor(()=>evaluate('new URL(location.href).searchParams.get("studio")===null'),"Forward restores the clean route");
  assert.equal(await evaluate('document.querySelector(".workspace").dataset.studioMode||null'),null);
  assert.equal(await evaluate('document.querySelector("#studio-panel")===null'),true);

  // Direct navigation to the crafted URL still fails closed on a fresh load.
  await send("Page.navigate",{url:"http://127.0.0.1:"+new URL(await evaluate("location.href")).port+"/viewer/index.html?studio=1#mode=standard"});
  await waitFor(()=>evaluate('document.readyState==="complete"&&!!document.querySelector("#viewer-start-choose")&&document.querySelector("#folder-remember")?.disabled===false'),"fresh studio URL init",30000);
  assert.deepEqual(await evaluate(assertNoStudioMarkup()),initial,"fresh crafted URL has no Studio UI");
  assert.equal(await evaluate('new URL(location.href).searchParams.get("studio")'),null);
  assert.equal(await evaluate('location.hash'),"#mode=standard");

  // Normal desktop and phone viewer flows in the public build.
  for(const [width,height] of [[1400,900],[390,844]]){
    const at=width+"px";
    await navigate({width,height,query:"&studio=1",hash:"#mode=standard"});
    assert.equal((await evaluate(assertNoStudioMarkup())).studioControls,0,"no Studio controls at "+at);
    assert.equal((await evaluate(assertNoStudioMarkup())).studioText,false,"no Studio copy at "+at);

    await click("#catalog-tab");
    await waitForState(s=>s.catalog&&s.label==="Catalog"&&s.pressed[1]==="true",`Catalog workspace ${at}`);
    await click("#preview-shortcut");
    await waitForState(s=>!s.catalog&&s.label==="Preview"&&s.pressed[2]==="true",`Preview from Catalog ${at}`);

    await click("#compare-toggle");
    await waitForState(s=>s.compare&&s.comparePanel&&s.label==="Compare"&&s.pressed[3]==="true",`Compare workspace ${at}`);
    await click("#preview-shortcut");
    await waitForState(s=>!s.compare&&s.label==="Preview",`Preview from Compare ${at}`);

    await click("#folder-tab");
    await waitForState(s=>s.folder&&s.label==="Game folder"&&s.pressed[0]==="true",`Game folder workspace ${at}`);
    assert.deepEqual(await evaluate('[...document.querySelectorAll(".viewer-start-tiles .viewer-entry-tile-title")].map(x=>x.textContent.trim())'),
      ["Open game folder","Open individual files"],"game-folder start remains available at "+at);

    await click("#preview-shortcut");
    await click('[data-empty-preview-action="demo"]');
    await waitForState(s=>s.title==="Procedural gate"&&s.canvas&&s.label==="Preview",`demo preview ${at}`);
    const demo=await evaluate(`({title:document.querySelector("#asset-title").textContent,rows:[...document.querySelectorAll("#library-list .asset-name")].map(x=>x.textContent),
      hash:location.hash,scroll:document.documentElement.scrollWidth,width:innerWidth,errors:window.__errors.slice(),
      presets:[...document.querySelectorAll("#lighting-popover [data-lighting-preset]")].map(x=>x.getAttribute("aria-pressed"))})`);
    assert.deepEqual(demo.rows,["Procedural gate","Wave pattern"],"session library preserved at "+at);
    assert.match(demo.hash,/asset=demo%3Ademo-model/);
    assert.ok(demo.scroll<=demo.width,"no horizontal overflow at "+at);
    assert.deepEqual(demo.errors,[]);
    assert.equal(demo.presets.length,10,"normal lighting presets stay available at "+at);
    assert.ok(demo.presets.includes("true"),"a lighting preset is active at "+at);

    await evaluate('document.querySelector(`#lighting-popover [data-lighting-preset="warm"]`).click();true');
    await waitFor(()=>evaluate(`document.querySelector('#lighting-popover [data-lighting-preset="warm"]').getAttribute("aria-pressed")==="true"`),"lighting preset at "+at);
    assert.equal(await evaluate('document.querySelector("#lighting-popover [data-lighting-preset=\\"neutral-studio\\"]").getAttribute("aria-pressed")'),"false");

    // Loose synthetic model file still opens from the existing file input.
    await evaluate(`(()=>{
      const bytes=Uint8Array.from(atob(${JSON.stringify(g1m().toString("base64"))}),c=>c.charCodeAt(0));
      const dt=new DataTransfer();dt.items.add(new File([bytes],"public-synthetic.g1m"));
      const input=document.querySelector("#file-input");input.files=dt.files;input.dispatchEvent(new Event("change",{bubbles:true}));
      return true;
    })()`);
    await waitForState(s=>s.title==="public-synthetic.g1m"&&s.canvas,`loose file preview ${at}`);
    assert.equal((await evaluate(assertNoStudioMarkup())).studioControls,0,"no Studio controls after normal use at "+at);
    assert.deepEqual(await evaluate("window.__errors"),[]);
  }
  await send("Emulation.setDeviceMetricsOverride",{width:1400,height:900,deviceScaleFactor:1,mobile:false});
});

test("public build guard defensively strips raw source Studio markup and routes",{timeout:120000},async t=>{
  const {evaluate,navigate,click,waitForState}=await harness(t,{variant:"source-public"});
  await navigate({query:"&keep=yes&studio=1",hash:"#mode=standard"});
  const state=await evaluate(assertNoStudioMarkup());
  assert.deepEqual(state.ids,["studio-preset-label"],"startup removes every source Studio id before use");
  assert.equal(state.studioUse,0);assert.equal(state.studioText,false);assert.equal(state.studioControls,0);
  assert.equal(state.workspaceStudio,null);assert.equal(state.stageStudio,null);
  assert.doesNotMatch(state.label,/studio/i);
  assert.deepEqual(await evaluate(`({studio:new URL(location.href).searchParams.get("studio"),keep:new URL(location.href).searchParams.get("keep"),hash:location.hash,errors:window.__errors.slice()})`),
    {studio:null,keep:"yes",hash:"#mode=standard",errors:[]});
  await click("#preview-shortcut");
  await evaluate(`(()=>{
    const button=document.createElement("button");button.id="studio-toggle";button.type="button";
    button.setAttribute("aria-label","Iori Mounting Studio");document.body.append(button);button.click();
    const panel=document.createElement("section");panel.id="studio-panel";panel.hidden=true;document.body.append(panel);
    return true;
  })()`);
  await evaluate('new Promise(resolve=>setTimeout(resolve,50))');
  assert.equal(await evaluate('document.querySelector(".workspace").dataset.studioMode||null'),null);
  assert.equal(await evaluate('document.querySelector("#studio-panel").hidden'),true);
  assert.equal(await evaluate('new URL(location.href).searchParams.get("studio")'),null);
  await click('[data-empty-preview-action="demo"]');
  await waitForState(s=>s.title==="Procedural gate"&&s.canvas&&s.label==="Preview","raw-source public demo");
  assert.deepEqual(await evaluate("window.__errors"),[]);
});
