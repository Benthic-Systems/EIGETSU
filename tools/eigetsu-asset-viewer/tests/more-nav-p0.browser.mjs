import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,readFile,realpath,rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {connectCDP,findChromium,launchChromium,waitFor} from "../tools/browser-harness.mjs";
import {browserAssets} from "../tools/modules.mjs";

test("P0 More navigation: available destinations focus/scroll, unavailable disabled, keyboard + state preserved",{timeout:120000},async t=>{
 const profile=await mkdtemp(path.join(os.tmpdir(),"eigetsu-p0-more-nav-"));
 const server=createServer(async(req,res)=>{
  const name=new URL(req.url,"http://127.0.0.1").pathname.slice(1)||"index.html";
  if(req.method!=="GET"||(!browserAssets.has(name)&&!name.startsWith("shared/"))){res.writeHead(404).end();return;}
  try{const websiteAsset=name.startsWith("fonts/")||name.startsWith("shared/");const bytes=websiteAsset?await readFile(new URL("../../../website/"+name,import.meta.url)):await readFile(new URL("../src/"+name,import.meta.url));const mime=name.endsWith(".css")?"text/css; charset=utf-8":name.endsWith(".js")?"text/javascript; charset=utf-8":name.endsWith(".svg")?"image/svg+xml":browserAssets.get(name);res.writeHead(200,{"Content-Type":mime,"Cache-Control":"no-store"}).end(bytes);}catch{res.writeHead(500).end();}
 });
 let cdp,launched;
 t.after(async()=>{if(cdp){try{await cdp.call("Browser.close");}catch{}cdp.close();}if(launched?.browser&&launched.browser.exitCode===null&&launched.browser.signalCode===null)launched.browser.kill();if(launched?.exited)await Promise.race([launched.exited,new Promise(resolve=>setTimeout(resolve,3000))]);server.closeAllConnections();await new Promise(resolve=>server.close(resolve));const actual=await realpath(profile),temporary=await realpath(os.tmpdir());if(path.dirname(actual)!==temporary||!path.basename(actual).startsWith("eigetsu-p0-more-nav-"))throw Error("Unexpected profile path");await rm(actual,{recursive:true,force:true,maxRetries:6,retryDelay:200});});
 await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
 launched=await launchChromium(await findChromium(),profile);cdp=await connectCDP(launched.endpoint);
 const {targetId}=await cdp.call("Target.createTarget",{url:"about:blank"});const {sessionId}=await cdp.call("Target.attachToTarget",{targetId,flatten:true});
 const send=(method,params)=>cdp.call(method,params,sessionId);const evaluate=async expression=>{const r=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error((r.exceptionDetails.text||"eval error")+(r.exceptionDetails.exception?.description?"\n"+r.exceptionDetails.exception.description:""));return r.result.value;};
 await send("Page.enable");await send("Runtime.enable");const origin="http://127.0.0.1:"+server.address().port;
 await send("Emulation.setDeviceMetricsOverride",{width:1400,height:900,deviceScaleFactor:1,mobile:false});
 await send("Page.navigate",{url:origin+"/"});
 await waitFor(()=>evaluate('!!document.querySelector("#try-sample")&&!document.querySelector("#folder-remember").disabled'),"viewer ready");

 // Procedural sample (demo model)
 await evaluate("document.querySelector('#try-sample').click(); true");
 await waitFor(()=>evaluate("(()=>{const k=document.getElementById('kind-label'); return (k?.textContent||'').includes('Model');})()"),"demo model selected");

 const camBefore = await evaluate("(()=>{const c=document.getElementById('model-canvas'); const r=c?.getBoundingClientRect(); return {w:Math.round(r?.width||0), h:Math.round(r?.height||0), kind:(document.getElementById('kind-label')?.textContent||'').trim()};})()");

 await evaluate("document.getElementById('inspector-tab-more').click(); true");
 await new Promise(r=>setTimeout(r,120));

 const navState = await evaluate(`(()=>{
  const host=document.getElementById('inspector-panel-more');
  const buttons=[...host.querySelectorAll('[data-more-target]')].map(btn=>{
    const target=document.getElementById(btn.dataset.moreTarget);
    return {label:(btn.textContent||'').trim(), target:btn.dataset.moreTarget, tab:btn.dataset.moreTab, disabled:btn.disabled, aria:btn.getAttribute('aria-disabled'), targetExists:!!target, targetHidden:!!target?.hidden};
  });
  const note=(host.querySelector('.more-nav-note')?.textContent||'').trim();
  return {buttons,note};
 })()`);
 const byLabel = Object.fromEntries(navState.buttons.map(b=>[b.label,b]));
 for(const name of ['Materials','Animation','Export / model labels','Technical evidence']){
  assert.ok(byLabel[name], 'nav link exists: '+name);
  assert.equal(byLabel[name].disabled,false,name+' should be available');
 }
 for(const name of ['Cloth / physics','Skeleton','Material parameters']){
  assert.ok(byLabel[name], 'nav link exists: '+name);
  assert.equal(byLabel[name].disabled,true,name+' should be unavailable for procedural sample');
  assert.ok(navState.note.includes(name), 'note should mention unavailable: '+name+' / '+navState.note);
 }

 async function clickMoreLink(label){
  await evaluate("document.getElementById('inspector-tab-more').click(); true");
  await new Promise(r=>setTimeout(r,100));
  const box = await evaluate(`(()=>{
    const btn=[...document.querySelectorAll('[data-more-target]')].find(b=>(b.textContent||'').trim()===${JSON.stringify(label)});
    if(!btn) return null; btn.scrollIntoView({block:'center'}); const r=btn.getBoundingClientRect();
    return {x:r.x+r.width/2,y:r.y+r.height/2, disabled:btn.disabled};
  })()`);
  assert.ok(box, 'box for '+label);
  assert.equal(box.disabled,false,label+' should be enabled before click');
  await send('Input.dispatchMouseEvent',{type:'mousePressed',x:box.x,y:box.y,button:'left',clickCount:1});
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:box.x,y:box.y,button:'left',clickCount:1});
  await new Promise(r=>setTimeout(r,260));
 }

 async function focusState(){
  return evaluate(`(()=>{
    const ae=document.activeElement;
    const r=ae?.getBoundingClientRect?.();
    const scroller=document.querySelector('.inspector');
    const top=scroller?.querySelector('.inspector-top');
    const topRect=top?.getBoundingClientRect();
    const sRect=scroller?.getBoundingClientRect();
    const inInspector = !!(ae && scroller && scroller.contains(ae));
    const inView = !!(r && sRect && r.bottom > (topRect?.bottom||sRect.top) - 2 && r.top < sRect.bottom - 2 && r.height > 0 && r.width > 0);
    const activePanel = [...document.querySelectorAll('[role="tabpanel"]')].find(p=>!p.hidden)?.id || null;
    return {id:ae?.id||'', tag:(ae?.tagName||'').toLowerCase(), text:(ae?.textContent||'').trim().slice(0,60), inInspector, inView, activePanel, onNav: !!ae?.closest?.('.more-nav')};
  })()`);
 }

 // Materials -> Textures tab, focus lands in stage-assignment-panel and is visible.
 await clickMoreLink('Materials');
 let fs = await focusState();
 assert.equal(fs.activePanel,'inspector-panel-textures','Materials should switch to Textures tab');
 assert.equal(fs.inInspector,true,'focus should move into inspector destination');
 assert.equal(fs.inView,true,'focused destination should be in view: '+JSON.stringify(fs));
 const matFocus = await evaluate("(()=>{const ae=document.activeElement; const target=document.getElementById('stage-assignment-panel'); return {inside: !!(ae && target && target.contains(ae)), onNav: !!ae?.closest?.('.more-nav')};})()");
 assert.equal(matFocus.inside,true,'Materials focus should land inside stage-assignment-panel');
 assert.equal(matFocus.onNav,false,'focus must not remain on More nav');

 // Animation -> Appearance/model tab via real keyboard Enter.
 await evaluate("document.getElementById('inspector-tab-more').click(); true");
 await new Promise(r=>setTimeout(r,100));
 const focused = await evaluate(`(()=>{
   const btn=[...document.querySelectorAll('[data-more-target]')].find(b=>(b.textContent||'').trim()==='Animation');
   btn.scrollIntoView({block:'center'}); btn.focus(); return btn===document.activeElement;
 })()`);
 assert.equal(focused,true,'Animation link should be focusable');
 await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,nativeVirtualKeyCode:13,text:'\r'});
 await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,nativeVirtualKeyCode:13});
 await new Promise(r=>setTimeout(r,260));
 fs = await focusState();
 assert.equal(fs.activePanel,'inspector-panel-model','Animation should switch to Appearance/model tab');
 const animFocus = await evaluate("(()=>{const ae=document.activeElement; const target=document.getElementById('motion-actions-group'); return {inside: !!(ae && target && target.contains(ae)), onNav: !!ae?.closest?.('.more-nav')};})()");
 assert.equal(animFocus.inside,true,'Animation focus should land inside motion-actions-group');
 assert.equal(animFocus.onNav,false,'focus must not remain on More nav');
 assert.equal(fs.inView,true,'Animation destination should be in view: '+JSON.stringify(fs));

 // Export / model labels (same More tab)
 await clickMoreLink('Export / model labels');
 fs = await focusState();
 assert.equal(fs.activePanel,'inspector-panel-more','Export should stay on More tab');
 const exportFocus = await evaluate("(()=>{const ae=document.activeElement; const target=document.getElementById('export-controls'); return {inside: !!(ae && target && target.contains(ae)), onNav: !!ae?.closest?.('.more-nav')};})()");
 assert.equal(exportFocus.inside,true,'Export focus should land inside export-controls');
 assert.equal(fs.inView,true,'Export destination should be in view: '+JSON.stringify(fs));

 // Technical evidence (details/summary)
 await clickMoreLink('Technical evidence');
 fs = await focusState();
 assert.equal(fs.activePanel,'inspector-panel-more','Technical evidence should stay on More tab');
 const researchFocus = await evaluate("(()=>{const ae=document.activeElement; const target=document.getElementById('research-disclosure'); return {inside: !!(ae && target && target.contains(ae)), onNav: !!ae?.closest?.('.more-nav')};})()");
 assert.equal(researchFocus.inside,true,'Technical evidence focus should land inside research-disclosure');
 assert.equal(researchFocus.onNav,false,'focus must not remain on More nav');

 // Return path: focus moved to destination and is not trapped.
 await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9,nativeVirtualKeyCode:9,shiftKey:true});
 await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9,nativeVirtualKeyCode:9,shiftKey:true});
 await new Promise(r=>setTimeout(r,100));
 const afterShiftTab = await evaluate("(()=>{const ae=document.activeElement; return {id:ae?.id||'', tag:(ae?.tagName||'').toLowerCase(), trapped: !!ae?.closest?.('#research-disclosure > summary')};})()");
 assert.equal(afterShiftTab.trapped,false,'Shift+Tab should move focus (return path not trapped)');

 // Camera/view state preserved (same asset still shown, canvas still present).
 const camAfter = await evaluate("(()=>{const c=document.getElementById('model-canvas'); const r=c?.getBoundingClientRect(); return {w:Math.round(r?.width||0), h:Math.round(r?.height||0), kind:(document.getElementById('kind-label')?.textContent||'').trim()};})()");
 assert.deepEqual(camAfter, camBefore, 'camera/view state preserved (same asset/canvas)');

 // Refresh state when changing asset/model: switch to demo texture.
 await evaluate(`(()=>{
   const row=[...document.querySelectorAll('.asset-row')].find(r=>(r.textContent||'').includes('Wave pattern'));
   if(row) row.click();
   return !!row;
 })()`);
 await waitFor(()=>evaluate("(()=>{const k=document.getElementById('kind-label'); return (k?.textContent||'').toLowerCase().includes('texture');})()"),"texture selected");
 await evaluate("document.getElementById('inspector-tab-more').click(); true");
 await new Promise(r=>setTimeout(r,180));
 const navAfterTexture = await evaluate(`(()=>{
  const host=document.getElementById('inspector-panel-more');
  const buttons=[...document.querySelectorAll('[data-more-target]')].map(btn=>({label:(btn.textContent||'').trim(), disabled:btn.disabled}));
  const note=(host.querySelector('.more-nav-note')?.textContent||'').trim();
  return {buttons,note};
 })()`);
 const byLabel2 = Object.fromEntries(navAfterTexture.buttons.map(b=>[b.label,b]));
 for(const name of ['Materials','Cloth / physics','Skeleton','Material parameters']){
  assert.equal(byLabel2[name].disabled,true,name+' should be unavailable for texture asset');
 }
 assert.equal(byLabel2['Export / model labels'].disabled,false,'Export remains available');
 assert.equal(byLabel2['Technical evidence'].disabled,false,'Technical evidence remains available');
 assert.ok(navAfterTexture.note.includes('Unavailable for this asset'), 'note explains unavailable destinations');
});
