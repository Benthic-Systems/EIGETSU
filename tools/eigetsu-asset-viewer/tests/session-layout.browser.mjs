// SPDX-License-Identifier: GPL-3.0-only
// Browser acceptance for session-row hover/focus and compact library controls.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,readFile,realpath,rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {connectCDP,findChromium,launchChromium,waitFor} from "../tools/browser-harness.mjs";
import {readBrowserAsset} from "../tools/browser-assets.mjs";
import {browserAssets} from "../tools/modules.mjs";

const mime=browserAssets;
test("session rows and library tabs behave at narrow widths",{timeout:90000},async t=>{
  const executable=await findChromium(),profile=await mkdtemp(path.join(os.tmpdir(),"eigetsu-session-layout-"));
  const server=createServer(async(req,res)=>{
    const name=new URL(req.url,"http://127.0.0.1").pathname.slice(1)||"index.html";
    if(req.method!=="GET"||!mime.has(name)){res.writeHead(404).end();return;}
    try{const bytes=name.startsWith("fonts/")?await readFile(new URL("../"+name,import.meta.url)):await readBrowserAsset(name,import.meta.url);res.writeHead(200,{"Content-Type":mime.get(name),"Cache-Control":"no-store"}).end(bytes);}
    catch{res.writeHead(500).end();}
  });
  let launched,cdp;
  t.after(async()=>{
    if(cdp){try{await cdp.call("Browser.close");}catch{}cdp.close();}
    if(launched?.browser.exitCode===null&&launched?.browser.signalCode===null)launched.browser.kill();
    if(launched)await Promise.race([launched.exited,new Promise(r=>setTimeout(r,3000))]);
    server.closeAllConnections();await new Promise(r=>server.close(r));
    const actual=await realpath(profile),parent=await realpath(os.tmpdir());
    if(path.dirname(actual)!==parent||!path.basename(actual).startsWith("eigetsu-session-layout-"))throw Error("Unexpected browser profile path");
    await rm(actual,{recursive:true,force:true,maxRetries:6,retryDelay:200});
  });
  await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
  launched=await launchChromium(executable,profile);cdp=await connectCDP(launched.endpoint);
  const {targetId}=await cdp.call("Target.createTarget",{url:"about:blank"});
  const {sessionId}=await cdp.call("Target.attachToTarget",{targetId,flatten:true});
  const send=(method,params={})=>cdp.call(method,params,sessionId);
  const evaluate=async expression=>{const r=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.text);return r.result.value;};
  await send("Page.enable");await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride",{width:1024,height:800,deviceScaleFactor:1,mobile:false});
  await send("Page.navigate",{url:"http://127.0.0.1:"+server.address().port+"/index.html"});
  await waitFor(()=>evaluate('!!document.querySelector("#folder-remember")&&!document.querySelector("#folder-remember").disabled'),"viewer initialization");
  await waitFor(()=>evaluate('[...document.styleSheets].some(s=>s.href?.endsWith("/style.css")&&s.cssRules.length>0)'),"viewer stylesheet");
  // Open Session files so the actual library rail is visible (initial state is a full-width folder workspace).
  await evaluate('document.querySelector("#files-tab").click()');
  await waitFor(()=>evaluate('document.querySelector(".workspace").dataset.libraryView==="files" && getComputedStyle(document.querySelector(".library")).display!=="none" && document.querySelector("#library-list").getBoundingClientRect().width>0'),"session files library visible");
  const tabs=await evaluate('(()=>["files-tab","favorites-tab","recent-tab"].map(id=>{const b=document.getElementById(id);return {id,label:b.getAttribute("aria-label"),title:b.title}}))()');
  assert.deepEqual(tabs.map(x=>x.label),["Session files","Favorites","Recent"]);
  for(const b of tabs)assert.equal(b.title,b.label);
  assert.equal(await evaluate('document.querySelector("#splitter-library").getAttribute("aria-valuemin")'),"260");
  await evaluate('document.documentElement.style.setProperty("--library-width","260px")');
  // At the narrowest dock every desktop tab still shows its full label.
  await send("Emulation.setDeviceMetricsOverride",{width:1280,height:800,deviceScaleFactor:1,mobile:false});
  const narrow=await evaluate('(()=>{const t=document.querySelector(".library-tabs"),box=t.parentElement.getBoundingClientRect();return {dock:document.querySelector(".library").getBoundingClientRect().width,overflow:t.scrollWidth-t.clientWidth,tabs:[...t.querySelectorAll("button")].map(b=>({text:[...b.children].filter(s=>getComputedStyle(s).display!=="none").map(s=>s.textContent).join(""),over:b.scrollWidth-b.clientWidth,right:box.right-b.getBoundingClientRect().right}))}})()');
  assert.equal(narrow.dock,260);assert.ok(narrow.overflow<=0,JSON.stringify(narrow));
  assert.deepEqual(narrow.tabs.map(tab=>tab.text),["Session files","Favorites","Recent"]);
  assert.ok(narrow.tabs.every(tab=>tab.over<=0&&tab.right>=0),JSON.stringify(narrow));

  // Render very long real-shaped session rows on the actual preview rail and move the browser pointer over X.
  const selected=await evaluate(`(()=>{const row=document.querySelector("#library-list");row.replaceChildren();const item=document.createElement("div");item.className="asset-row-wrap is-current";item.innerHTML='<button type="button" class="asset-row" aria-current="true"><span class="asset-icon"></span><span class="asset-text"><span class="asset-name">very-very-long-session-file-name-that-must-not-expand-the-sidebar.g1m</span><span class="asset-kind">G1 model</span></span></button><button type="button" class="session-remove" aria-label="Remove long session file" title="Remove from session">X</button>';row.append(item);return {fill:getComputedStyle(item).backgroundColor,libraryVisible:getComputedStyle(document.querySelector(".library")).display!=="none"}})()`);
  assert.equal(selected.libraryVisible,true,"session files library is visible");
  assert.doesNotMatch(selected.fill,/rgba\(0, 0, 0, 0\)|transparent/,"the selected row is filled");
  const rowData=await evaluate(`(()=>{const row=document.querySelector(".asset-row-wrap");row.classList.remove("is-current");row.querySelector(".asset-row").setAttribute("aria-current","false");return {row:(()=>{const r=row.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}})(),remove:(()=>{const r=row.querySelector(".session-remove").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()}})()`);
  await send("Input.dispatchMouseEvent",{type:"mouseMoved",x:rowData.remove.x,y:rowData.remove.y});
  const hover=await evaluate('(()=>{const r=document.querySelector(".asset-row-wrap"),x=r.querySelector(".session-remove"),b=r.getBoundingClientRect(),z=x.getBoundingClientRect();const name=r.querySelector(".asset-name");return {hover:r.matches(":hover"),opacity:getComputedStyle(x).opacity,bg:getComputedStyle(r).backgroundColor,xInside:z.left>=b.left&&z.right<=b.right&&z.top>=b.top&&z.bottom<=b.bottom,nameOverflow:name.scrollWidth>name.clientWidth+1,nameText:name.textContent,nameWrap:getComputedStyle(name).whiteSpace,rowWidth:b.width,nameRight:name.getBoundingClientRect().right,rowRight:b.right}})()');
  assert.equal(hover.hover,true,"moving the pointer onto X hovers the full row");assert.ok(Number(hover.opacity)>=1,"X is visible on pointer hover");assert.equal(hover.xInside,true,"X remains inside the row background");assert.equal(hover.nameOverflow,false,"long file name stays fully readable without overflowing its row: "+JSON.stringify(hover));
  await evaluate('document.querySelector(".session-remove").focus()');
  assert.equal(await evaluate('document.querySelector(".asset-row-wrap").matches(":focus-within")'),true);
  assert.ok(Number(await evaluate('getComputedStyle(document.querySelector(".session-remove")).opacity'))>=1);

  // Check tabs and document at minimum sidebar width and common tablet/mobile sizes.
  const layouts=[];
  for(const width of [280,601,768,850]){
    await send("Emulation.setDeviceMetricsOverride",{width,height:900,deviceScaleFactor:1,mobile:width<600});
    const v=await evaluate('(()=>{const t=document.querySelector(".library-tabs"),buttons=[...t.querySelectorAll("button")];return {viewport:innerWidth,doc:document.documentElement.scrollWidth,tabs:t.clientWidth,tabsScroll:t.scrollWidth,buttons:buttons.map(b=>({id:b.id,label:(b.getAttribute("aria-label")||b.textContent||"").trim(),over:b.scrollWidth-b.clientWidth,white:getComputedStyle(b).whiteSpace,ellipsis:getComputedStyle(b).textOverflow}))}})()');
    layouts.push(v);
  }
  for(const v of layouts){assert.ok(v.doc<=v.viewport+1,`document horizontal overflow at ${v.viewport}px: ${JSON.stringify(v)}`);assert.ok(v.tabsScroll<=v.tabs+1,`tab strip overflow at ${v.viewport}px`);for(const b of v.buttons){assert.ok(b.over<=2,`${b.id} overflows at ${v.viewport}px`);assert.notEqual(b.ellipsis,"ellipsis",`${b.id} should not truncate labels at ${v.viewport}px`);assert.ok((b.label||"").length>0,`${b.id} label readable at ${v.viewport}px`);}}
});
