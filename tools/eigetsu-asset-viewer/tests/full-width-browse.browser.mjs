// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,readFile,realpath,rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {connectCDP,findChromium,launchChromium,waitFor} from "../tools/browser-harness.mjs";

const website=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../../../website");
const mime={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".json":"application/json",".svg":"image/svg+xml",".ttf":"font/ttf",".woff2":"font/woff2"};

test("catalog and game folder use a full workspace and return to preview with browse state intact",{timeout:120000},async t=>{
  const executable=await findChromium(),profile=await mkdtemp(path.join(os.tmpdir(),"full-width-browse-"));
  const server=createServer(async(req,res)=>{
    const pathname=decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname);
    const file=path.resolve(website,"."+pathname);
    if(!file.startsWith(website+path.sep)){res.writeHead(403).end();return;}
    try{const data=await readFile(file);res.writeHead(200,{"Content-Type":mime[path.extname(file)]||"application/octet-stream","Cache-Control":"no-store"}).end(data);}
    catch{res.writeHead(404).end();}
  });
  let launched,cdp;
  t.after(async()=>{
    if(cdp){try{await cdp.call("Browser.close");}catch{}cdp.close();}
    if(launched?.browser.exitCode===null&&launched.browser.signalCode===null)launched.browser.kill();
    if(launched)await Promise.race([launched.exited,new Promise(r=>setTimeout(r,3000))]);
    server.closeAllConnections();await new Promise(r=>server.close(r));
    const actual=await realpath(profile),parent=await realpath(os.tmpdir());
    if(path.dirname(actual)!==parent||!path.basename(actual).startsWith("full-width-browse-"))throw Error("Unexpected browser profile path");
    await rm(actual,{recursive:true,force:true,maxRetries:6,retryDelay:200});
  });
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  launched=await launchChromium(executable,profile);cdp=await connectCDP(launched.endpoint);
  const {targetId}=await cdp.call("Target.createTarget",{url:"about:blank"});
  const {sessionId}=await cdp.call("Target.attachToTarget",{targetId,flatten:true});
  const send=(method,params={})=>cdp.call(method,params,sessionId);
  const evaluate=async expression=>{const result=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.text);return result.result.value;};
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await send("Page.enable");await send("Runtime.enable");
  await send("Page.navigate",{url:"http://127.0.0.1:"+server.address().port+"/viewer/index.html"});
  await waitFor(()=>evaluate('!!document.querySelector("#folder-remember")&&!document.querySelector("#folder-remember").disabled'),"viewer controls initialized");
  await evaluate('document.querySelector("#collapse-library").click();document.querySelector("#collapse-inspector").click();document.querySelector("#catalog-tab").click()');
  const browseLayout=await evaluate('(()=>{const w=document.querySelector(".workspace"),l=document.querySelector(".library"),s=document.querySelector(".stage"),b=document.querySelector("#preview-shortcut"),split=document.querySelector("#splitter-library"),folderTab=document.querySelector(".library #folder-tab"),catalogTab=document.querySelector(".library #catalog-tab");const lr=l.getBoundingClientRect();const sr=s.getBoundingClientRect();const br=b.getBoundingClientRect();return {view:w.dataset.libraryView,libraryVisible:getComputedStyle(l).display!=="none"&&lr.width>10,splitterVisible:getComputedStyle(split).display!=="none",sidebarFolderTab:!!folderTab,sidebarCatalogTab:!!catalogTab,stageWidth:sr.width,workspaceWidth:w.getBoundingClientRect().width,returnVisible:!b.hidden&&getComputedStyle(b).display!=="none"&&br.width>0&&br.height>0,collapsed:document.body.classList.contains("library-collapsed")}})()');
  assert.equal(browseLayout.view,"catalog");
  assert.equal(browseLayout.libraryVisible,false,"Catalog opens as an independent full-width workspace, not a widened sidebar: "+JSON.stringify(browseLayout));
  assert.equal(browseLayout.splitterVisible,false,"No sidebar splitter in full-width browse workspace: "+JSON.stringify(browseLayout));
  assert.equal(browseLayout.sidebarFolderTab,false,"Game Folder tab must not live inside the Asset Library sidebar");
  assert.equal(browseLayout.sidebarCatalogTab,false,"Catalog tab must not live inside the Asset Library sidebar");
  assert.ok(browseLayout.stageWidth>browseLayout.workspaceWidth*.85,"Catalog workspace uses full width: "+JSON.stringify(browseLayout));
  assert.equal(browseLayout.returnVisible,true,"Return to preview is visible in catalog browsing");
  await evaluate('document.querySelector("#preview-shortcut").click()');
  assert.equal(await evaluate('document.body.classList.contains("library-collapsed")'),true,"Returning to preview preserves the user's library collapse preference");
  assert.equal(await evaluate('document.body.classList.contains("inspector-collapsed")'),true,"Returning to preview preserves the user's inspector collapse preference");
  await evaluate('document.querySelector("#expand-library").click();document.querySelector("#expand-inspector").click();document.querySelector("#catalog-tab").click()');
  await waitFor(()=>evaluate('document.querySelectorAll("#library-list .asset-row").length>0 || (document.querySelector("#catalog-panel")&&!document.querySelector("#catalog-panel").hidden)'),"catalog workspace ready");
  await evaluate('document.querySelector("#search").value="Saber";document.querySelector("#search").dispatchEvent(new Event("input",{bubbles:true}))');
  await waitFor(()=>evaluate('document.querySelectorAll("#library-list .asset-row").length>0'),"filtered catalog results");
  const filtered=await evaluate('document.querySelector("#search").value');
  await evaluate('document.querySelector("#preview-shortcut").click()');
  assert.equal(await evaluate('document.querySelector(".workspace").dataset.libraryView'),"files","Return to preview restores the model/movie preview");
  await evaluate('document.querySelector("#catalog-tab").click()');
  assert.equal(await evaluate('document.querySelector("#search").value'),filtered,"Catalog filter is retained after returning to preview");
  await evaluate('document.querySelector("#folder-tab").click()');
  const folder=await evaluate('(()=>{const w=document.querySelector(".workspace"),l=document.querySelector(".library"),s=document.querySelector(".stage"),b=document.querySelector("#preview-shortcut");const lr=l.getBoundingClientRect();const sr=s.getBoundingClientRect();return {libraryVisible:getComputedStyle(l).display!=="none"&&lr.width>10,stage:sr.width,workspace:w.getBoundingClientRect().width,returnVisible:!b.hidden&&getComputedStyle(b).display!=="none",title:document.querySelector("#rail-title")?.textContent||""}})()');
  assert.equal(folder.libraryVisible,false,"Game Folder opens as an independent full-width workspace, not a widened sidebar: "+JSON.stringify(folder));
  assert.ok(folder.stage>folder.workspace*.85,"Game Folder workspace uses full width: "+JSON.stringify(folder));
  assert.equal(folder.returnVisible,true,"Return to preview is visible in Game Folder browsing");
  await evaluate('(()=>{document.querySelector("#search").value="models";document.querySelector("#search").dispatchEvent(new Event("input",{bubbles:true}));const w=document.querySelector(".workspace");w.scrollTop=180;window.__browseScrollBefore=w.scrollTop;})()');
  await evaluate('document.querySelector("#preview-shortcut").click()');
  await evaluate('document.querySelector("#folder-tab").click()');
  assert.equal(await evaluate('document.querySelector("#search").value'),"models","Game Folder query is retained after returning to preview");
  await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await evaluate('document.querySelector("#catalog-tab").click()');
  const mobile=await evaluate('(()=>{const b=document.querySelector("#preview-shortcut"),stage=document.querySelector(".stage").getBoundingClientRect(),lib=document.querySelector(".library");return {visible:!b.hidden&&getComputedStyle(b).display!=="none",width:stage.width,viewport:innerWidth,libraryVisible:getComputedStyle(lib).display!=="none"&&lib.getBoundingClientRect().width>10}})()');
  assert.equal(mobile.visible,true,"Mobile catalog has an obvious return action");
  assert.equal(mobile.libraryVisible,false,"Mobile catalog does not show the Asset Library sidebar");
  assert.ok(mobile.width>=mobile.viewport*.9,"Mobile catalog browser fills the viewport width: "+JSON.stringify(mobile));
  // Long unfiltered catalog list: use the real production scroll container (no artificial CSS override).
  await evaluate('document.querySelector("#search").value="";document.querySelector("#search").dispatchEvent(new Event("input",{bubbles:true}))');
  await waitFor(()=>evaluate('document.querySelectorAll("#library-list .asset-row").length>8'),"unfiltered catalog results");
  const catalogBefore=await evaluate(`(()=>{const w=document.querySelector(".workspace");w.scrollTop=0;w.scrollTop=260;return {top:w.scrollTop,max:w.scrollHeight-w.clientHeight};})()`);
  assert.ok(catalogBefore.top>0,"Mobile catalog long list is scrollable in the real workspace: "+JSON.stringify(catalogBefore));
  await evaluate('window.__browseScrollBefore=document.querySelector(".workspace").scrollTop;document.querySelector("#preview-shortcut").click()');
  assert.equal(await evaluate('document.querySelector(".workspace").dataset.mobilePanel'),"preview","Mobile return action reveals the current preview");
  assert.equal(await evaluate('document.activeElement.id'),"asset-title","Keyboard focus moves into the preview");
  await evaluate('document.querySelector("#preview-back").click();document.querySelector("#catalog-tab").click()');
  await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  const catalogScroll=await evaluate('document.querySelector(".workspace").scrollTop');
  assert.equal(catalogScroll,catalogBefore.top,"Mobile Catalog scroll position is restored: "+catalogScroll+" before="+catalogBefore.top);
  // Query retention is separate from scroll restoration; a short filtered list cannot scroll.
  await evaluate('const w=document.querySelector(".workspace");w.scrollTop=0;document.querySelector("#search").value="Saber";document.querySelector("#search").dispatchEvent(new Event("input",{bubbles:true}))');
  await waitFor(()=>evaluate('document.querySelectorAll("#library-list .asset-row").length>0'),"filtered catalog results");
  await evaluate('document.querySelector("#preview-shortcut").click()');
  await evaluate('document.querySelector("#preview-back").click();document.querySelector("#catalog-tab").click()');
  assert.equal(await evaluate('document.querySelector("#search").value'),"Saber","Mobile catalog filter survives return to preview and back");
  await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  const shortCatalogScroll=await evaluate('document.querySelector(".workspace").scrollTop');
  assert.equal(shortCatalogScroll,0,"Short filtered catalog list stays at zero scroll: "+shortCatalogScroll);

  // Folder browse: synthetic long list, production scroll container, no inline overflow override.
  await evaluate('document.querySelector("#folder-tab").click()');
  await evaluate(`(()=>{
    const panel=document.querySelector("#folder-panel");
    for(let i=0;i<80;i++){const row=document.createElement("p");row.textContent="Synthetic folder index row "+i;row.style.margin="0";row.style.padding="10px 0";panel.append(row);}
  })()`);
  const folderBefore=await evaluate(`(()=>{const w=document.querySelector(".workspace");w.scrollTop=0;w.scrollTop=180;return {top:w.scrollTop,max:w.scrollHeight-w.clientHeight};})()`);
  assert.ok(folderBefore.top>0,"Mobile folder long list is scrollable in the real workspace: "+JSON.stringify(folderBefore));
  await evaluate('window.__browseScrollBefore=document.querySelector(".workspace").scrollTop');
  await evaluate('document.querySelector("#preview-shortcut").click()');
  assert.equal(await evaluate('document.querySelector(".workspace").dataset.mobilePanel'),"preview","Mobile Game Folder returns to the current preview");
  await evaluate('document.querySelector("#preview-back").click();document.querySelector("#folder-tab").click()');
  assert.equal(await evaluate('document.querySelector("#search").value'),"models","Mobile Game Folder query survives preview navigation");
  await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  const folderScroll=await evaluate('document.querySelector(".workspace").scrollTop');
  assert.equal(folderScroll,folderBefore.top,"Mobile Game Folder scroll position is restored: "+folderScroll+" before="+folderBefore.top);
});
