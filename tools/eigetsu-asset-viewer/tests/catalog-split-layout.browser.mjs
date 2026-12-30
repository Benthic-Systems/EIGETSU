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
const mime={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".svg":"image/svg+xml",".ttf":"font/ttf",".woff2":"font/woff2"};

test("catalog keeps compact results left and selected details right, with mobile Back",{timeout:120000},async t=>{
  const executable=await findChromium(),profile=await mkdtemp(path.join(os.tmpdir(),"catalog-split-"));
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
    if(path.dirname(actual)!==parent||!path.basename(actual).startsWith("catalog-split-"))throw Error("Unexpected browser profile path");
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
  // Global nav breakpoint: current links inside a closed disclosure cannot
  // receive focus. Return to the visible current dropdown trigger instead.
  await send("Emulation.setDeviceMetricsOverride",{width:721,height:900,deviceScaleFactor:1,mobile:false});
  await evaluate('document.querySelector("[aria-controls=eigetsu-nav-explore]").focus()');
  await send("Emulation.setDeviceMetricsOverride",{width:720,height:900,deviceScaleFactor:1,mobile:false});
  await waitFor(()=>evaluate('document.activeElement.hasAttribute("data-eigetsu-menu-toggle")'),"navigation focus transfers to mobile toggle");
  await send("Emulation.setDeviceMetricsOverride",{width:721,height:900,deviceScaleFactor:1,mobile:false});
  await waitFor(()=>evaluate('document.activeElement.getAttribute("aria-controls")==="eigetsu-nav-explore"&&document.activeElement.getClientRects().length>0'),"navigation focus returns to visible current disclosure trigger");
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  // Real pointer hover with focus outside the global header: Escape must close
  // even while the pointer remains over the group and hidden links must not focus.
  await evaluate('document.querySelector("main").focus({preventScroll:true})');
  const hover=await evaluate('(()=>{const r=document.querySelector("[aria-controls=eigetsu-nav-explore]").getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};})()');
  await send("Input.dispatchMouseEvent",{type:"mouseMoved",x:hover.x,y:hover.y});
  await waitFor(()=>evaluate('document.querySelector("[aria-controls=eigetsu-nav-explore]").getAttribute("aria-expanded")==="true"'),"desktop hover opens global disclosure");
  const menuVisible=()=>evaluate('(()=>{const b=document.querySelector("[aria-controls=eigetsu-nav-explore]"),p=document.getElementById(b.getAttribute("aria-controls"));return getComputedStyle(p).display!=="none";})()');
  assert.equal(await menuVisible(),true);
  await send("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
  await send("Input.dispatchKeyEvent",{type:"keyUp",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
  assert.equal(await menuVisible(),false,"Escape hides hovered disclosure");
  assert.equal(await evaluate('document.activeElement.id'),"main","Pointer-only menu dismissal preserves unrelated focus");
  assert.equal(await evaluate('document.querySelector("[aria-controls=eigetsu-nav-explore]").getAttribute("aria-expanded")'),"false");
  assert.equal(await evaluate('(()=>{const b=document.querySelector("[aria-controls=eigetsu-nav-explore]"),p=document.getElementById(b.getAttribute("aria-controls"));p.querySelector("a").focus();return p.contains(document.activeElement);})()'),false,"Hidden dropdown links cannot acquire focus");
  await send("Input.dispatchMouseEvent",{type:"mouseMoved",x:1,y:1});
  await send("Input.dispatchMouseEvent",{type:"mouseMoved",x:hover.x,y:hover.y});
  await waitFor(menuVisible,"pointer reentry reopens disclosure");
  await evaluate('document.querySelector("#eigetsu-nav-explore a").focus()');
  await send("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
  await send("Input.dispatchKeyEvent",{type:"keyUp",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
  assert.equal(await menuVisible(),false,"Escape closes from focused dropdown link");
  assert.equal(await evaluate('document.activeElement.getAttribute("aria-controls")'),"eigetsu-nav-explore","Keyboard dismissal returns focus to trigger");
  await send("Input.dispatchMouseEvent",{type:"mouseMoved",x:1,y:1});
  await evaluate('document.querySelector("#catalog-tab").click()');
  await waitFor(()=>evaluate('document.querySelectorAll("#library-list .asset-row").length>0'),"catalog results listed");
  await evaluate(`(()=>{
    const root=document.querySelector("#library-list");root.replaceChildren();
    for(const name of ["Aster (synthetic)","Mica (synthetic)"]){
      const row=document.createElement("button");row.type="button";row.className="asset-row";
      const thumb=document.createElement("span");thumb.className="asset-icon";thumb.setAttribute("aria-hidden","true");
      const icon=document.createElementNS("http://www.w3.org/2000/svg","svg");icon.classList.add("icon");icon.setAttribute("aria-hidden","true");
      const use=document.createElementNS("http://www.w3.org/2000/svg","use");use.setAttribute("href","#i-cube");icon.append(use);thumb.append(icon);
      const label=document.createElement("span");label.className="asset-text";
      const title=document.createElement("span");title.className="asset-name";title.textContent=name;
      const meta=document.createElement("span");meta.className="asset-kind";meta.textContent="Model";
      label.append(title,meta);row.append(thumb,label);root.append(row);
    }
  })()`);
  await evaluate('document.querySelector("#catalog-grid-view").click()');
  const grid=await evaluate('(()=>{const root=document.querySelector(".catalog-browser-layout"),row=document.querySelector("#library-list .asset-row");return {view:root.dataset.catalogView,pressed:document.querySelector("#catalog-grid-view").getAttribute("aria-pressed"),columns:getComputedStyle(document.querySelector("#library-list")).gridTemplateColumns,thumb:row.querySelector(".asset-icon").getBoundingClientRect().width}})()');
  assert.equal(grid.view,"grid","Catalog grid toggle selects grid layout");
  assert.equal(grid.pressed,"true","Grid selection is announced accessibly");
  assert.ok(grid.columns.split(" ").length>=1&&grid.thumb>=100,"Grid cards use the available width: "+JSON.stringify(grid));
  await evaluate('document.querySelector("#catalog-list-view").click()');
  assert.equal(await evaluate('document.querySelector(".catalog-browser-layout").dataset.catalogView'),"list","Catalog can return to compact list");
  const layout=await evaluate(`(()=>{
    const results=document.querySelector(".catalog-results-pane").getBoundingClientRect();
    const detail=document.querySelector(".catalog-detail-pane").getBoundingClientRect();
    const row=document.querySelector("#library-list .asset-row"),thumb=row.querySelector(".asset-icon").getBoundingClientRect();
    return {left:results.left,right:results.right,detailLeft:detail.left,detailRight:detail.right,
      title:document.querySelector("#catalog-title").textContent,thumbWidth:thumb.width,thumbHeight:thumb.height,
      rows:[...document.querySelectorAll("#library-list .asset-name")].map(n=>n.textContent)};
  })()`);
  assert.ok(layout.right<=layout.detailLeft,"results and details occupy separate columns: "+JSON.stringify(layout));
  assert.ok(layout.detailRight>layout.detailLeft&&layout.thumbWidth>=40&&layout.thumbHeight>=40,"selected details and neutral thumbnail are visible: "+JSON.stringify(layout));
  assert.deepEqual(layout.rows,["Aster (synthetic)","Mica (synthetic)"],"synthetic placeholder rows remain compact and ordered");
  await send("Page.navigate",{url:"http://127.0.0.1:"+server.address().port+"/viewer/index.html"});
  await waitFor(()=>evaluate('!!document.querySelector("#folder-remember")&&!document.querySelector("#folder-remember").disabled'),"viewer reloaded");
  await evaluate('document.querySelector("#catalog-tab").click()');
  await waitFor(()=>evaluate('document.querySelectorAll("#library-list .asset-row").length>0'),"built-in catalog restored");
  // Selection made on desktop must become a navigable details pane on mobile.
  const desktopName=await evaluate('(()=>{const row=document.querySelector("#library-list .asset-row");row.focus();row.click();return row.querySelector(".asset-name").textContent;})()');
  await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await waitFor(()=>evaluate('document.querySelector(".workspace").dataset.mobilePanel==="catalog-detail"&&!document.querySelector("#catalog-back").hidden'),"desktop selection retains mobile Back");
  assert.equal(await evaluate('document.querySelector("#catalog-title").textContent'),desktopName);
  assert.ok(await evaluate('document.querySelector("#catalog-back").getBoundingClientRect().height>0'),"Back is actually visible after resize");
  await evaluate('document.querySelector("#catalog-back").click()');
  assert.equal(await evaluate('document.querySelector(".catalog-browser-layout").dataset.catalogPanel'),"list");
  await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  await evaluate(`(()=>{
    const root=document.querySelector("#library-list");
    for(let i=0;i<60;i++){
      const row=document.createElement("div");row.className="asset-row";
      const thumb=document.createElement("span");thumb.className="asset-icon";
      const text=document.createElement("span");text.className="asset-text";
      const name=document.createElement("span");name.className="asset-name";name.textContent="Scroll fixture "+i;
      text.append(name);row.append(thumb,text);root.append(row);
    }
    const workspace=document.querySelector(".workspace");
    workspace.scrollTop=0;workspace.scrollTop=260;
  })()`);
  const scrollBefore=await evaluate('document.querySelector(".workspace").scrollTop');
  assert.ok(scrollBefore>0,"synthetic list has a restorable scroll position in the real workspace: "+scrollBefore);
  await evaluate('document.querySelector("#library-list .asset-row").click()');
  await waitFor(()=>evaluate('document.querySelector(".workspace").dataset.mobilePanel==="catalog-detail"'),"mobile selected details");
  assert.equal(await evaluate('document.querySelector(".catalog-browser-layout").dataset.catalogPanel'),"detail");
  assert.equal(await evaluate('document.querySelector("#catalog-back").hidden'),false,"mobile Back is available");
  await evaluate('document.querySelector("#catalog-back").click()');
  assert.equal(await evaluate('document.querySelector(".catalog-browser-layout").dataset.catalogPanel'),"list");
  assert.equal(await evaluate('document.querySelector(".workspace").dataset.mobilePanel'),"library");
  await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  assert.equal(await evaluate('document.querySelector(".workspace").scrollTop'),scrollBefore,"mobile Back restores the synthetic list scroll position");
});
