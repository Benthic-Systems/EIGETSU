// SPDX-License-Identifier: GPL-3.0-only
// Fresh-visit truthfulness and the Preview / Compare / Studio mode buttons.
// Synthetic fixtures only; no game or artist data.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdir,mkdtemp,realpath,rm,writeFile} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {connectCDP,findChromium,launchChromium,waitFor} from "../tools/browser-harness.mjs";
import {readBrowserAsset} from "../tools/browser-assets.mjs";
import {browserAssets} from "../tools/modules.mjs";
import {g1m} from "./fixtures.mjs";

const evidenceDir=process.env.WELCOME_EVIDENCE_DIR||null;
const MODES=["folder-tab","catalog-tab","preview-shortcut","compare-toggle","studio-toggle"];

async function harness(t){
  const executable=await findChromium(),profile=await mkdtemp(path.join(os.tmpdir(),"workspace-modes-"));
  const server=createServer(async(req,res)=>{
    const name=new URL(req.url,"http://127.0.0.1").pathname.slice(1)||"index.html";
    if(req.method!=="GET"||!browserAssets.has(name)){res.writeHead(404).end();return;}
    try{res.writeHead(200,{"Content-Type":browserAssets.get(name),"Cache-Control":"no-store"}).end(await readBrowserAsset(name,import.meta.url));}
    catch{res.writeHead(500).end();}
  });
  let launched,cdp;
  t.after(async()=>{
    if(cdp){try{await cdp.call("Browser.close");}catch{}cdp.close();}
    if(launched?.browser.exitCode===null&&launched.browser.signalCode===null)launched.browser.kill();
    if(launched)await Promise.race([launched.exited,new Promise(r=>setTimeout(r,3000))]);
    server.closeAllConnections();await new Promise(r=>server.close(r));
    const actual=await realpath(profile),parent=await realpath(os.tmpdir());
    if(path.dirname(actual)!==parent||!path.basename(actual).startsWith("workspace-modes-"))throw Error("Unexpected profile path");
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
  // Count WebGL contexts from the first script on, so "nothing was rendered"
  // is measured instead of inferred from a hidden canvas.
  await send("Page.enable");
  await send("Page.addScriptToEvaluateOnNewDocument",{source:`{
    window.__contexts=[];const get=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(type,...a){if(/webgl/.test(type))window.__contexts.push(this.id);return get.call(this,type,...a);};}`});
  let visit=0;
  const fresh=async({width=1400,height=900,query="",hash=""}={})=>{
    await send("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:width<=600});
    await send("Page.navigate",{url:"http://127.0.0.1:"+server.address().port+"/index.html?visit="+(++visit)+query+hash});
    await waitFor(()=>evaluate('document.readyState==="complete"&&!!document.querySelector("#viewer-start-choose")&&document.querySelector("#folder-remember")?.disabled===false'),"viewer init",30000);
  };
  const click=selector=>evaluate(`document.querySelector(${JSON.stringify(selector)}).click();true`);
  const theme=async value=>{
    await click(`[data-eigetsu-theme-value=${value}]`);
    await evaluate("document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))");
    // Tiles ease between theme colours; measure the settled ones.
    await evaluate("Promise.allSettled(document.getAnimations().filter(a=>a instanceof CSSTransition).map(a=>a.finished)).then(()=>true)");
  };
  const state=()=>evaluate(`(()=>{
    const q=s=>document.querySelector(s),shown=e=>{const r=e?.getBoundingClientRect();return !!r&&r.width>0&&r.height>0&&getComputedStyle(e).visibility!=="hidden";};
    const modes=${JSON.stringify(MODES)}.map(id=>q("#"+id));
    return {pressed:modes.filter(b=>b.getAttribute("aria-pressed")==="true").map(b=>b.id),
      current:modes.filter(b=>b.hasAttribute("aria-current")).map(b=>b.id),disabled:modes.filter(b=>b.disabled).map(b=>b.id),
      title:q("#asset-title").textContent,kind:shown(q("#kind-label")),view:q(".workspace").dataset.libraryView,
      preview:shown(q("#viewport")),empty:shown(q(".preview-empty")),canvas:shown(q("#model-canvas")),
      compare:shown(q("#compare-panel")),active:__EIGETSU_COMPARE__.active(),models:["A","B"].map(s=>__EIGETSU_COMPARE__.state().slots[s].modelId||""),
      studio:shown(q("#studio-panel")),light:q("#light-direction-number").value,contexts:[...window.__contexts],
      rows:[...document.querySelectorAll("#library-list .asset-name")].map(e=>e.textContent),
      chosen:document.querySelectorAll('#library-list .asset-row[aria-current="true"]').length,
      hash:location.hash,studioRoute:new URL(location.href).searchParams.get("studio")};})()`);
  const only=(s,id,label)=>{
    assert.deepEqual(s.pressed,[id],label+": exactly one pressed mode");
    assert.deepEqual(s.current,[id],label+": exactly one current mode");
    assert.deepEqual(s.disabled,[],label+": every mode stays available");
  };
  const open=files=>evaluate(`(()=>{const dt=new DataTransfer();
    for(const [name,b64] of ${JSON.stringify(files)})dt.items.add(new File([Uint8Array.from(atob(b64),c=>c.charCodeAt(0))],name));
    const input=document.querySelector("#file-input");input.files=dt.files;input.dispatchEvent(new Event("change",{bubbles:true}));return true;})()`);
  const shot=async name=>{
    if(!evidenceDir)return;
    await mkdir(evidenceDir,{recursive:true});
    const {data}=await send("Page.captureScreenshot",{format:"png"});
    await writeFile(path.join(evidenceDir,name+".png"),Buffer.from(data,"base64"));
  };
  return {send,evaluate,fresh,click,theme,state,only,open,shot};
}

const unselected=(s,label)=>{
  assert.equal(s.title,"No asset selected",label+": no synthetic title");
  assert.equal(s.kind,false,label+": no asset kind is claimed");
  assert.equal(s.chosen,0,label+": no session row is selected");
  assert.doesNotMatch(s.hash,/asset=/,label+": the link names no asset");
};

test("fresh Preview is a truthful no-selection state with saved lighting",{timeout:120000},async t=>{
  const {evaluate,fresh,click,state,only,open,shot}=await harness(t);
  await fresh();
  await evaluate('localStorage.setItem("eigetsu-preview-light",JSON.stringify({yawDeg:-30,intensity:1.5}));true');
  for(const [width,height] of [[1400,900],[720,800],[390,844]]){
    const at=width+"px";
    await fresh({width,height});
    only(await state(),"folder-tab","welcome "+at);
    await click("#preview-shortcut");
    const s=await state();
    only(s,"preview-shortcut","Preview "+at);
    unselected(s,at);
    assert.equal(s.preview&&s.empty,true,"empty state is visible at "+at);
    assert.equal(s.canvas,false,"no blank model canvas at "+at);
    assert.deepEqual(s.contexts,[],"nothing is staged or rendered at "+at);
    assert.deepEqual(s.rows,["Procedural gate","Wave pattern"],"session list is initialized at "+at);
    assert.equal(s.light,"-30","saved light direction is shown before any asset at "+at);
    assert.equal(await evaluate('document.querySelector("#light-intensity").value'),"150");
    const actions=await evaluate(`[...document.querySelectorAll("[data-empty-preview-action]")].map(b=>{const r=b.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {text:b.textContent.trim(),height:r.height,hit:hit===b};})`);
    assert.deepEqual(actions.map(a=>a.text),["Connect game folder","Open files","Try demo"]);
    assert.ok(actions.every(a=>a.hit&&a.height>=44),"start actions are reachable "+JSON.stringify(actions));
    assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth"),"no horizontal overflow at "+at);
    await shot("fresh-preview-"+width);
  }
  const picks=await evaluate(`(()=>{let n=0;const input=document.querySelector("#file-input"),real=input.click;input.click=()=>n++;document.querySelector('[data-empty-preview-action="open"]').click();input.click=real;return n;})()`);
  assert.equal(picks,1,"Open files opens the existing file picker once");
  await fresh();await click("#preview-shortcut");
  await click('[data-empty-preview-action="demo"]');
  await waitFor(async()=>{const s=await state();return s.title==="Procedural gate"&&s.canvas;},"explicit demo is staged");
  const demo=await state();
  assert.equal(demo.empty,false);assert.equal(demo.chosen,1);assert.equal(demo.light,"-30","demo keeps the saved light");
  assert.match(demo.hash,/asset=demo%3Ademo-model/);
  await evaluate("history.back()");
  await waitFor(async()=>(await state()).title==="No asset selected","Back returns to no selection");
  const back=await state();
  unselected(back,"Back");assert.equal(back.empty,true);assert.equal(back.canvas,false);
  await evaluate("history.forward()");
  await waitFor(async()=>{const s=await state();return s.title==="Procedural gate"&&s.canvas&&!s.empty;},"Forward restores the demo");

  // A loose file shares the no-asset hash. Back must not claim it was never open.
  await fresh();await click("#preview-shortcut");
  await open([["11111111.g1m",g1m().toString("base64")]]);
  await waitFor(async()=>(await state()).title==="11111111.g1m","loose file opened");
  await click('#library-list [data-session-id="demo-texture"] .asset-row');
  await waitFor(async()=>(await state()).title==="Wave pattern","second asset chosen");
  await evaluate("new Promise(r=>{addEventListener('popstate',()=>setTimeout(r,100),{once:true});history.back();})");
  assert.notEqual((await state()).title,"No asset selected","an opened file is not reported as no selection");
});

test("Compare and Studio open from every workspace and exactly one mode is active",{timeout:180000},async t=>{
  const {evaluate,fresh,click,state,only,open,shot}=await harness(t);
  for(const width of [1400,390])for(const from of ["#folder-tab","#catalog-tab","#preview-shortcut"]){
    const label=from+" at "+width+"px";
    await fresh({width,height:width<=600?844:900});await click(from);
    await click("#compare-toggle");
    let s=await state();
    only(s,"compare-toggle","Compare from "+label);
    assert.equal(s.view,"files","Compare routes to the preview workspace from "+label);
    assert.equal(s.compare&&s.active,true,"Compare is visible from "+label);
    assert.equal(s.empty,false,"the empty state does not cover Compare");
    assert.deepEqual(s.models,["",""],"Compare never adds the demo by itself");
    unselected(s,"Compare from "+label);
    if(from==="#folder-tab")await shot("fresh-compare-"+width);
    await click("#preview-shortcut");
    s=await state();
    only(s,"preview-shortcut","Preview exits Compare from "+label);
    assert.equal(s.active||s.compare,false,"Compare is closed");assert.equal(s.empty,true);
    unselected(s,"after Compare from "+label);
  }
  for(const from of ["#folder-tab","#catalog-tab","#preview-shortcut","#compare-toggle"]){
    await fresh();await click(from);await click("#studio-toggle");
    await waitFor(async()=>(await state()).studio,"Studio from "+from);
    let s=await state();
    only(s,"studio-toggle","Studio from "+from);
    assert.equal(s.active||s.compare,false,"Studio closes Compare");assert.equal(s.studioRoute,"1");
    await click("#compare-toggle");
    s=await state();
    only(s,"compare-toggle","Compare from Studio");
    assert.equal(s.studio,false);assert.equal(s.compare,true);assert.equal(s.studioRoute,null);
    await click("#studio-toggle");await waitFor(async()=>(await state()).studio,"Studio again");
    await click("#preview-shortcut");
    s=await state();
    only(s,"preview-shortcut","Preview from Studio");
    assert.equal(s.studio||s.compare,false);assert.equal(s.empty,true);unselected(s,"after Studio");
  }
  // History: Studio opened from a browse workspace returns to the preview.
  await fresh();await click("#catalog-tab");await click("#studio-toggle");
  await waitFor(async()=>(await state()).studio,"Studio from Catalog");
  await evaluate("history.back()");
  await waitFor(async()=>!(await state()).studio,"Back leaves Studio");
  only(await state(),"preview-shortcut","Back from Studio");

  // A working comparison survives a trip to a browse workspace, is shown again
  // by Compare, and is never reported active while another workspace is shown.
  await fresh();
  await open([["11111111.g1m",g1m().toString("base64")],["22222222.g1m",g1m({positions:[[0,0,0],[2,0,0],[2,3,0],[0,3,0]]}).toString("base64")]]);
  await waitFor(async()=>(await state()).title==="22222222.g1m","local models opened");
  await click("#compare-toggle");
  await waitFor(()=>evaluate('["A","B"].every(s=>__EIGETSU_COMPARE__.state().slots[s].status==="ready")'),"both panes ready");
  const models=(await state()).models;
  await click("#folder-tab");
  let s=await state();
  only(s,"folder-tab","Game folder with a kept comparison");assert.equal(s.compare,false);
  await click("#compare-toggle");
  s=await state();
  only(s,"compare-toggle","Compare shown again");assert.equal(s.compare,true);assert.deepEqual(s.models,models);
  await click("#compare-toggle");
  only(await state(),"preview-shortcut","Compare toggles off");
  await click("#compare-toggle");await click("#folder-tab");await click("#viewer-start-sample");
  await waitFor(async()=>{const x=await state();return x.title==="Procedural gate"&&x.canvas;},"explicit demo is not hidden behind Compare");
  only(await state(),"preview-shortcut","demo from welcome");
});

test("welcome contrast, headline and toolbar fit in both themes",{timeout:120000},async t=>{
  const {evaluate,send,fresh,click,theme,shot}=await harness(t);
  // Composite the real ancestor backgrounds through a canvas, so color-mix()
  // and translucent layers are measured as drawn.
  const contrast=(selector,property="color")=>evaluate(`(()=>{
    const el=document.querySelector(${JSON.stringify(selector)}),cs=getComputedStyle(el);
    const c=document.createElement("canvas");c.width=c.height=1;const x=c.getContext("2d",{willReadFrequently:true});
    const layers=[];for(let e=${property==="backgroundColor"}?el.parentElement:el;e;e=e.parentElement)layers.unshift(getComputedStyle(e).backgroundColor);
    x.fillStyle="#fff";x.fillRect(0,0,1,1);for(const l of layers){x.fillStyle=l;x.fillRect(0,0,1,1);}
    const under=[...x.getImageData(0,0,1,1).data];x.fillStyle=cs[${JSON.stringify(property)}];x.fillRect(0,0,1,1);const over=[...x.getImageData(0,0,1,1).data];
    const lum=p=>p.slice(0,3).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
    const a=lum(over),b=lum(under);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);})()`);
  for(const mode of ["dark","light"])for(const [width,height] of [[1400,900],[390,844]]){
    await fresh({width,height});await theme(mode);
    const at=mode+" "+width+"px";
    for(const selector of ["#viewer-start .viewer-entry-tile-action","#viewer-start .viewer-entry-tile-action-secondary"]){
      const ratio=await contrast(selector);assert.ok(ratio>=4.5,at+" "+selector+" text contrast "+ratio.toFixed(2));
    }
    for(const selector of ["#viewer-start-choose .viewer-entry-tile-kicker","#viewer-start-open .viewer-entry-tile-kicker"]){
      const ratio=await contrast(selector);assert.ok(ratio>=3,at+" "+selector+" icon contrast "+ratio.toFixed(2));
    }
    // The hero sits on a gradient, so compare its text with the pixels really drawn behind it.
    for(const selector of [".viewer-start-hero>h1",".viewer-start-hero>.subtitle",".viewer-start-hero>.viewer-start-local-note"]){
      const box=await evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,scale:1};})()`);
      const text=await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)}),color=getComputedStyle(e).color;e.style.color="transparent";return color;})()`);
      const png=(await send("Page.captureScreenshot",{format:"png",clip:box})).data;
      await evaluate(`document.querySelector(${JSON.stringify(selector)}).style.color="";true`);
      const ratio=await evaluate(`(async()=>{const img=new Image();img.src="data:image/png;base64,${png}";await img.decode();
        const c=document.createElement("canvas");c.width=img.width;c.height=img.height;const x=c.getContext("2d");x.drawImage(img,0,0);const d=x.getImageData(0,0,c.width,c.height).data;
        const lum=(r,g,b)=>[r,g,b].map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
        const text=lum(...${JSON.stringify(text)}.match(/[0-9.]+/g).slice(0,3).map(Number));
        // The glyphs are transparent in this capture, so every pixel is background.
        let worst=99;for(let i=0;i<d.length;i+=4){const under=lum(d[i],d[i+1],d[i+2]);worst=Math.min(worst,(Math.max(text,under)+.05)/(Math.min(text,under)+.05));}
        return worst;})()`);
      assert.ok(ratio>=4.5,at+" "+selector+" drawn contrast "+ratio.toFixed(2));
    }
    const fill=await contrast("#viewer-start-choose .viewer-entry-tile-action","backgroundColor");
    assert.ok(fill>=3,at+" primary action stands out from its card "+fill.toFixed(2));
    const headline=await evaluate(`(()=>{
      const h=document.querySelector("#viewer-start .viewer-start-hero>h1"),cs=getComputedStyle(h),r=h.getBoundingClientRect(),size=parseFloat(cs.fontSize);
      const probe=document.createElement("span");probe.style.cssText="display:inline-block;width:0;height:0";h.append(probe);const baseline=probe.getBoundingClientRect().bottom;probe.remove();
      const x=document.createElement("canvas").getContext("2d");x.font=cs.fontSize+" "+cs.fontFamily;const ink=x.measureText("Open your game assets.");
      return {family:cs.fontFamily,loaded:document.fonts.check("16px 'Cormorant Garamond'"),overflow:cs.overflow,line:parseFloat(cs.lineHeight)/size,
        below:r.bottom-(baseline+ink.actualBoundingBoxDescent),fits:h.scrollWidth<=h.clientWidth&&h.scrollHeight<=h.clientHeight,
        next:document.querySelector("#viewer-start .viewer-start-hero>.subtitle").getBoundingClientRect().top-(baseline+ink.actualBoundingBoxDescent)};})()`);
    assert.match(headline.family,/^"?Cormorant Garamond/,"headline uses the shared display font "+JSON.stringify(headline));
    assert.ok(headline.loaded&&headline.overflow==="visible"&&headline.line>=1.1&&headline.below>=0&&headline.fits&&headline.next>=0,at+" descenders are not clipped "+JSON.stringify(headline));
    await shot("welcome-"+mode+"-"+width);
    await click("#compare-toggle");
    const guidance=await contrast("#compare-state-a");assert.ok(guidance>=4.5,at+" empty Compare guidance contrast "+guidance.toFixed(2));
  }
  for(const width of [1400,1100,900,850,768,720]){
    await send("Emulation.setDeviceMetricsOverride",{width,height:800,deviceScaleFactor:1,mobile:false});
    const bar=await evaluate(`(()=>{const r=document.querySelector(".viewer-toolbar").getBoundingClientRect(),all=[...document.querySelectorAll(".header-actions>button,.viewer-tools>summary")].map(b=>b.getBoundingClientRect());return {width:r.width,lefts:new Set(all.map(b=>Math.round(b.left))).size,reachable:all.every(b=>b.height>=36&&b.top>=r.top&&b.bottom<=innerHeight),overflow:document.documentElement.scrollWidth>innerWidth};})()`);
    assert.ok(bar.width<=80&&bar.lefts===1&&bar.reachable&&!bar.overflow,"workspace rail stays one narrow column at "+width+"px "+JSON.stringify(bar));
  }
  await fresh({width:390,height:844});
  const phone=await evaluate(`({footer:document.querySelector(".workspace").getBoundingClientRect().bottom,demo:document.querySelector(".viewer-start-sample").getBoundingClientRect().bottom,
    targets:[...document.querySelectorAll(".header-actions>button,.header-actions summary,#viewer-start .viewer-entry-tile-action,#viewer-start-sample")].filter(e=>e.offsetParent).map(e=>({text:e.textContent.trim(),height:e.getBoundingClientRect().height})).filter(x=>x.height<44)})`);
  assert.deepEqual(phone.targets,[],"phone targets are at least 44px");
  assert.ok(phone.demo<=phone.footer,"both sources and the demo fit above the fold "+JSON.stringify(phone));
});

test("the canvas owns the space: docks, motion strip, fullscreen and saved sizes",{timeout:120000},async t=>{
  const {evaluate,fresh,click}=await harness(t);
  const settle=()=>evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))");
  const layout=()=>evaluate(`(()=>{const q=s=>document.querySelector(s),w=s=>q(s).getBoundingClientRect();
    return {canvas:w("#model-canvas").width,canvasBottom:w("#model-canvas").bottom,stage:w(".stage").width,stageBottom:w(".stage").bottom,library:w(".library").width,
      inspector:w(".inspector").width,strip:getComputedStyle(q("#timeline")).display,focus:document.activeElement.id,label:q("#viewer-workspace-label").textContent,
      chrome:w(".eigetsu-viewer-bar").height+w(".viewer-toolbar").height,view:innerWidth};})()`);
  await fresh();await click("#viewer-start-sample");
  await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="Procedural gate"'),"demo model");await settle();
  const docked=await layout();
  assert.equal(docked.label,"Preview","the header names the workspace");
  assert.ok(docked.canvas>=docked.view*.5,"the canvas is the largest area with both docks open "+JSON.stringify(docked));
  assert.ok(docked.stageBottom-docked.canvasBottom<=1,"a model without motion gives the strip no row "+JSON.stringify(docked));
  await click("#collapse-library");await click("#collapse-inspector");await settle();
  const open=await layout();
  assert.equal(open.library+open.inspector,0);assert.ok(Math.abs(open.canvas-docked.canvas-docked.library-docked.inspector)<=1,"collapsed docks return all of their width "+JSON.stringify({docked,open}));
  await click("#expand-library");await click("#expand-inspector");
  // Size the library with the keyboard, then reload: the size is remembered.
  await evaluate('(()=>{const s=document.querySelector("#splitter-library");s.focus();s.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowRight",bubbles:true}));return true;})()');await settle();
  const sized=await layout();assert.ok(sized.library>docked.library,"arrow keys resize the library");
  await click("#stage-fullscreen");
  await waitFor(async()=>(await layout()).focus==="exit-fullscreen","focus moves to the way out");
  const full=await layout();assert.equal(full.chrome,0,"only the canvas remains "+JSON.stringify(full));assert.equal(full.canvas,full.view);
  await click("#exit-fullscreen");
  await waitFor(async()=>(await layout()).focus==="stage-fullscreen","focus returns to the button that was used");
  await click('[data-session-id="demo-texture"] .asset-row');await settle();
  assert.equal((await layout()).strip,"none","textures have no motion strip");
  await fresh();await click("#viewer-start-sample");await settle();
  assert.equal((await layout()).library,sized.library,"the library size survives a reload");
  await evaluate('localStorage.setItem("eigetsu.workspace-layout.v1",JSON.stringify({preset:"balanced",inspector:420}));true');
  await fresh();await click("#viewer-start-sample");await settle();
  assert.equal((await layout()).inspector,420,"migration preserves a saved size that differs from the selected preset's old default");
});
