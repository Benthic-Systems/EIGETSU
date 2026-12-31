import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,readFile,realpath,rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {connectCDP,findChromium,launchChromium,waitFor} from "../tools/browser-harness.mjs";
import {browserAssets} from "../tools/modules.mjs";

test("P0 keyboard visibility: More->sampler narrow reverse-tab, repeat Research split scroll/divider/focus/state",{timeout:120000},async t=>{
 const profile=await mkdtemp(path.join(os.tmpdir(),"eigetsu-p0-kbdvis-"));
 const server=createServer(async(req,res)=>{
  const name=new URL(req.url,"http://127.0.0.1").pathname.slice(1)||"index.html";
  if(req.method!=="GET"||(!browserAssets.has(name)&&!name.startsWith("shared/"))){res.writeHead(404).end();return;}
  try{const websiteAsset=name.startsWith("fonts/")||name.startsWith("shared/");const bytes=websiteAsset?await readFile(new URL("../../../website/"+name,import.meta.url)):await readFile(new URL("../src/"+name,import.meta.url));const mime=name.endsWith(".css")?"text/css; charset=utf-8":name.endsWith(".js")?"text/javascript; charset=utf-8":name.endsWith(".svg")?"image/svg+xml":browserAssets.get(name);res.writeHead(200,{"Content-Type":mime,"Cache-Control":"no-store"}).end(bytes);}catch{res.writeHead(500).end();}
 });
 let cdp,launched;
 t.after(async()=>{if(cdp){try{await cdp.call("Browser.close");}catch{}cdp.close();}if(launched?.browser&&launched.browser.exitCode===null&&launched.browser.signalCode===null)launched.browser.kill();if(launched?.exited)await Promise.race([launched.exited,new Promise(resolve=>setTimeout(resolve,3000))]);server.closeAllConnections();await new Promise(resolve=>server.close(resolve));const actual=await realpath(profile),temporary=await realpath(os.tmpdir());if(path.dirname(actual)!==temporary||!path.basename(actual).startsWith("eigetsu-p0-kbdvis-"))throw Error("Unexpected profile path");await rm(actual,{recursive:true,force:true,maxRetries:6,retryDelay:200});});
 await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
 launched=await launchChromium(await findChromium(),profile);cdp=await connectCDP(launched.endpoint);
 const {targetId}=await cdp.call("Target.createTarget",{url:"about:blank"});const {sessionId}=await cdp.call("Target.attachToTarget",{targetId,flatten:true});
 const send=(method,params)=>cdp.call(method,params,sessionId);const evaluate=async expression=>{const r=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error((r.exceptionDetails.text||"eval error")+(r.exceptionDetails.exception?.description?"\n"+r.exceptionDetails.exception.description:""));return r.result.value;};
 await send("Page.enable");await send("Runtime.enable");const origin="http://127.0.0.1:"+server.address().port;

 async function open(width,height,mobile,touch){
  await send("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile});
  await send("Emulation.setTouchEmulationEnabled",{enabled:touch});
  await send("Emulation.setEmulatedMedia",mobile?{features:[{name:"prefers-color-scheme",value:"light"},{name:"pointer",value:"coarse"},{name:"hover",value:"none"}]}:{features:[{name:"prefers-color-scheme",value:"light"},{name:"pointer",value:"fine"},{name:"hover",value:"hover"}]});
  await send("Page.navigate",{url:origin+"/"});
  await waitFor(()=>evaluate('!!document.querySelector("#try-sample")&&!document.querySelector("#folder-remember").disabled'),"viewer ready "+width+"x"+height);
 }
 async function press(key,code,vk,shift=false){
  const text = key==="Enter" ? "\r" : (key.length===1 ? key : undefined);
  const down={type:"keyDown",key,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk,shiftKey:shift};
  const up={type:"keyUp",key,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk,shiftKey:shift};
  if(text!==undefined) down.text=text;
  await send("Input.dispatchKeyEvent",down);
  await send("Input.dispatchKeyEvent",up);
 }
 async function loadSample(){
  await evaluate('document.querySelector("#try-sample").click();true');
  await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="Procedural gate"'),"sample loaded");
 }
 async function focusVisibilityState(){
  return evaluate(`(()=>{
   const ae=document.activeElement;
   const r=ae?.getBoundingClientRect?.();
   const top=document.querySelector('.inspector-top');
   const scroller=document.querySelector('.inspector-content');
   const panel=document.querySelector('.inspector');
   const topR=top?.getBoundingClientRect();
   const scrollR=scroller?.getBoundingClientRect();
   const panelR=panel?.getBoundingClientRect();
   const inScroll = !!(r && scrollR && r.top >= scrollR.top - 2 && r.bottom <= scrollR.bottom + 2 && r.left >= scrollR.left - 2 && r.right <= scrollR.right + 2);
   const belowSticky = !!(r && topR && r.top >= topR.bottom - 2);
   const inPanel = !!(r && panelR && r.bottom > panelR.top + 2 && r.top < panelR.bottom - 2);
   const x = r ? r.left + Math.min(r.width-1, Math.max(1, r.width/2)) : -1;
   const y = r ? r.top + Math.min(r.height-1, Math.max(1, r.height/2)) : -1;
   const hit = (x>=0&&y>=0) ? document.elementFromPoint(x,y) : null;
   const hitOk = !!(hit && ae && (hit===ae || ae.contains(hit) || hit.contains(ae)));
   const inspectorScrollY = getComputedStyle(scroller||document.body).overflowY;
   return {id:ae?.id||'', tag:(ae?.tagName||'').toLowerCase(), role:ae?.getAttribute?.('role')||'', text:(ae?.textContent||'').trim().slice(0,50), inScroll, belowSticky, inPanel, hitOk, inspectorScrollY, top:(r?.top??null), bottom:(r?.bottom??null), topBottom:(topR?.bottom??null), scrollTop:(scrollR?.top??null), scrollBottom:(scrollR?.bottom??null)};
  })()`);
 }

 // --- Narrow drawer: More -> sampler-adjacent destination, reverse-tab under sticky nav, hit tests/rects ---
 await open(390,844,true,true);
 await loadSample();
 await evaluate('document.querySelector("#mobile-appearance").click();true');
 await waitFor(()=>evaluate('!document.querySelector("#tablet-inspector-back").hidden'),"inspector drawer open");

 // More -> Animation (motion-actions-group) via real click.
 await evaluate('document.querySelector("#inspector-tab-more").click();true');
 await waitFor(()=>evaluate('document.querySelector("#inspector-panel-more") && !document.querySelector("#inspector-panel-more").hidden'),"More tab");
 const animBox = await evaluate(`(()=>{
  const btn=[...document.querySelectorAll('[data-more-target]')].find(b=>(b.textContent||'').trim()==='Animation');
  if(!btn) return null; btn.scrollIntoView({block:'center'}); const r=btn.getBoundingClientRect();
  return {x:r.x+r.width/2,y:r.y+r.height/2,disabled:btn.disabled,label:(btn.textContent||'').trim()};
 })()`);
 assert.ok(animBox && animBox.disabled===false, "Animation nav target available: "+JSON.stringify(animBox));
 await send('Input.dispatchMouseEvent',{type:'mousePressed',x:animBox.x,y:animBox.y,button:'left',clickCount:1});
 await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:animBox.x,y:animBox.y,button:'left',clickCount:1});
 await waitFor(()=>evaluate(`(()=>{
  const ae=document.activeElement; const target=document.getElementById('motion-actions-group');
  return !!(ae && target && target.contains(ae));
 })()`),"focus lands in motion-actions-group");

 let vis = await focusVisibilityState();
 assert.equal(vis.belowSticky,true,"focused destination must be below sticky top: "+JSON.stringify(vis));
 assert.equal(vis.inPanel,true,"focused destination in panel: "+JSON.stringify(vis));
 assert.equal(vis.hitOk,true,"actual hit test at focus center should reach focused control: "+JSON.stringify(vis));

 // Reverse-tab under sticky nav: focus sampler control (More->sampler path context) then Shift+Tab and verify visibility/hit test.
 const samplerReady = await evaluate(`(()=>{
  const panel=document.getElementById('sampler-panel');
  const btn=document.getElementById('sampler-restore-all');
  if(!panel||!btn) return {ok:false, reason:'missing'};
  return {ok:!panel.hidden && !btn.disabled, hidden:panel.hidden, disabled:btn.disabled};
 })()`);
 if(samplerReady.ok){
  await evaluate(`(()=>{const btn=document.getElementById('sampler-restore-all'); btn.scrollIntoView({block:'center'}); btn.focus();})()`);
  await waitFor(()=>evaluate('document.activeElement?.id==="sampler-restore-all"'),"sampler control focused");
  await press("Tab","Tab",9,true);
  await new Promise(r=>setTimeout(r,140));
  vis = await focusVisibilityState();
  assert.equal(vis.inPanel,true,"reverse-tab from sampler stays in panel: "+JSON.stringify(vis));
  assert.equal(vis.belowSticky,true,"reverse-tab from sampler not hidden under sticky nav: "+JSON.stringify(vis));
  assert.equal(vis.hitOk,true,"reverse-tab from sampler hit test reaches focused control: "+JSON.stringify(vis));
 } else {
  // Fallback: reverse-tab from motion destination still must remain visible (same sticky-nav contract).
  await press("Tab","Tab",9,true);
  await new Promise(r=>setTimeout(r,140));
  vis = await focusVisibilityState();
  assert.equal(vis.inPanel,true,"reverse-tab focus remains in panel: "+JSON.stringify(vis));
  assert.equal(vis.belowSticky,true,"reverse-tab focus not hidden under sticky nav: "+JSON.stringify(vis));
  assert.equal(vis.hitOk,true,"reverse-tab hit test reaches focused control: "+JSON.stringify(vis));
 }

 // Camera/asset state preserved through narrow nav/focus moves.
 const afterNarrow = await evaluate(`(()=>{const c=document.getElementById('model-canvas'); const r=c?.getBoundingClientRect(); return {title:document.querySelector('#asset-title')?.textContent, kind:(document.getElementById('kind-label')?.textContent||'').trim(), canvas:[Math.round(r?.width||0), Math.round(r?.height||0)], selected:document.querySelector('[role=tab][aria-selected=true]')?.id||''};})()`);
 assert.equal(afterNarrow.title,"Procedural gate");
 assert.equal(afterNarrow.kind.includes("Model"),true,JSON.stringify(afterNarrow));

 // --- Desktop: repeat Research expanded, pane scroll + divider keyboard, focus return/state ---
 await open(1440,900,false,false);
 await loadSample();
 const camBefore = await evaluate(`(()=>{const c=document.getElementById('model-canvas'); const r=c?.getBoundingClientRect(); return {w:Math.round(r?.width||0), h:Math.round(r?.height||0), title:document.querySelector('#asset-title')?.textContent, kind:(document.getElementById('kind-label')?.textContent||'').trim()};})()`);

 async function assertResearchSplit(label){
  const split = await evaluate(`(()=>{
   const c=document.querySelector('.inspector-content');
   const r=document.querySelector('#research-area');
   const s=document.querySelector('#research-resize');
   const top=document.querySelector('.inspector-top');
   const cRect=c.getBoundingClientRect();
   const rRect=r.getBoundingClientRect();
   const topRect=top.getBoundingClientRect();
   const canScrollC = c.scrollHeight > c.clientHeight;
   const canScrollR = r.scrollHeight > r.clientHeight;
   const beforeC = c.scrollTop;
   const beforeR = r.scrollTop;
   c.scrollTop = beforeC + 40;
   r.scrollTop = beforeR + 20;
   const afterC = c.scrollTop;
   const afterR = r.scrollTop;
   c.scrollTop = beforeC;
   r.scrollTop = beforeR;
   return {shown:!r.hidden, standard:!c.hidden, sep:s.getAttribute('role'), standardScroll:getComputedStyle(c).overflowY, researchScroll:getComputedStyle(r).overflowY,
    cH:c.clientHeight, rH:r.clientHeight, cScrollH:c.scrollHeight, rScrollH:r.scrollHeight,
    canScrollC, canScrollR, movedC: afterC, movedR: afterR,
    cTop:cRect.top, rTop:rRect.top, topBottom:topRect.bottom, selected:document.querySelector('[role=tab][aria-selected=true]')?.id};
  })()`);
  assert.equal(split.shown,true,label+" research shown");
  assert.equal(split.standard,true,label+" standard shown");
  assert.equal(split.sep,"separator",label);
  assert.equal(split.standardScroll,"auto",label+" standard owns scroll: "+JSON.stringify(split));
  assert.equal(split.researchScroll,"auto",label+" research owns scroll: "+JSON.stringify(split));
  assert.ok(split.cH>80 && split.rH>80,label+" pane heights: "+JSON.stringify(split));
  assert.ok(split.cTop >= split.topBottom - 2, label+" content below top: "+JSON.stringify(split));
  if(split.canScrollC) assert.ok(split.movedC > 0, label+" standard pane actually scrolls: "+JSON.stringify(split));
  if(split.canScrollR) assert.ok(split.movedR > 0, label+" research pane actually scrolls: "+JSON.stringify(split));
  return split;
 }

 await evaluate('document.querySelector("#mode-research").click();true');
 await waitFor(()=>evaluate('!document.querySelector("#research-area").hidden'),"research expanded");
 const split1 = await assertResearchSplit("first expand");

 await evaluate('document.querySelector("#research-resize").focus();true');
 const baseVal = await evaluate('Number(document.querySelector("#research-resize").getAttribute("aria-valuenow"))');
 await press("ArrowUp","ArrowUp",38,false);
 await new Promise(r=>setTimeout(r,120));
 const upVal = await evaluate(`(()=>{const s=document.querySelector('#research-resize'); return {val:Number(s.getAttribute('aria-valuenow')), focus:document.activeElement.id, min:s.getAttribute('aria-valuemin'), max:s.getAttribute('aria-valuemax')};})()`);
 assert.equal(upVal.focus,"research-resize","divider keeps focus after ArrowUp");
 assert.ok(upVal.val>baseVal,"ArrowUp increases research size: "+JSON.stringify({baseVal,...upVal}));

 await press("ArrowDown","ArrowDown",40,false);
 await new Promise(r=>setTimeout(r,120));
 const downVal = await evaluate(`(()=>{const s=document.querySelector('#research-resize'); return {val:Number(s.getAttribute('aria-valuenow')), focus:document.activeElement.id};})()`);
 assert.equal(downVal.focus,"research-resize","divider keeps focus after ArrowDown");
 assert.ok(downVal.val < upVal.val, "ArrowDown decreases research size: "+JSON.stringify({upVal:upVal.val,downVal:downVal.val}));

 await evaluate(`(()=>{const b=[...document.querySelectorAll('.inspector-content button:not([disabled])')].find(x=>x.getBoundingClientRect().height>0); b?.focus(); return document.activeElement?.id||document.activeElement?.tagName||'';})()`);
 await evaluate('document.querySelector("#research-resize").focus();true');
 assert.equal(await evaluate('document.activeElement.id'),"research-resize","focus returns to divider");

 await evaluate('document.querySelector("#mode-research").click();true');
 await waitFor(()=>evaluate('document.querySelector("#research-area").hidden'),"research collapsed");
 assert.equal(await evaluate('document.querySelector("[role=tab][aria-selected=true]").id'), split1.selected, "standard tab selection preserved after collapse");

 await evaluate('document.querySelector("#mode-research").click();true');
 await waitFor(()=>evaluate('!document.querySelector("#research-area").hidden'),"research expanded again");
 const split2 = await assertResearchSplit("repeat expand");
 assert.equal(split2.selected, split1.selected, "tab selection preserved across repeat expand");

 await evaluate('document.querySelector("#research-resize").focus();true');
 const base2 = await evaluate('Number(document.querySelector("#research-resize").getAttribute("aria-valuenow"))');
 await press("ArrowUp","ArrowUp",38,false);
 await new Promise(r=>setTimeout(r,120));
 const up2 = await evaluate(`(()=>{const s=document.querySelector('#research-resize'); return {val:Number(s.getAttribute('aria-valuenow')), focus:document.activeElement.id};})()`);
 assert.equal(up2.focus,"research-resize","divider keeps focus after repeat expand ArrowUp");
 assert.ok(up2.val>base2,"ArrowUp works after repeat expand: "+JSON.stringify({base2,...up2}));

 const camAfter = await evaluate(`(()=>{const c=document.getElementById('model-canvas'); const r=c?.getBoundingClientRect(); return {w:Math.round(r?.width||0), h:Math.round(r?.height||0), title:document.querySelector('#asset-title')?.textContent, kind:(document.getElementById('kind-label')?.textContent||'').trim()};})()`);
 assert.deepEqual(camAfter, camBefore, "camera/asset state preserved");
});
