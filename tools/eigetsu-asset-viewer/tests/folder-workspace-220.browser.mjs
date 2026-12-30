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

const source=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../src");
const website=path.resolve(source,"../../../website");

test("#220 game-folder scan layout stays readable at desktop, tablet and phone widths",{timeout:120000},async t=>{
  const executable=await findChromium(),profile=await mkdtemp(path.join(os.tmpdir(),"folder-workspace-220-"));
  const server=createServer(async(req,res)=>{
    const name=decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname).replace(/^\/+/,"");
    if(req.method!=="GET"||(!browserAssets.has(name)&&!name.startsWith("shared/"))){res.writeHead(404).end();return;}
    try{
      let bytes;
      if(name.startsWith("shared/"))bytes=await readFile(path.resolve(website,name));
      else bytes=await readFile(path.resolve(source,name));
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
    if(path.dirname(actual)!==parent||!path.basename(actual).startsWith("folder-workspace-220-"))throw Error("Unexpected browser profile path");
    await rm(actual,{recursive:true,force:true,maxRetries:6,retryDelay:200});
  });
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  launched=await launchChromium(executable,profile);cdp=await connectCDP(launched.endpoint);
  const {targetId}=await cdp.call("Target.createTarget",{url:"about:blank"});
  const {sessionId}=await cdp.call("Target.attachToTarget",{targetId,flatten:true});
  const send=(method,params={})=>cdp.call(method,params,sessionId);
  const evaluate=async expression=>{const result=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.text);return result.result.value;};
  await send("Page.enable");await send("Runtime.enable");
  for(const width of [1440,768,390,320]){
    await send("Emulation.setDeviceMetricsOverride",{width,height:900,deviceScaleFactor:1,mobile:width<600});
    await send("Page.navigate",{url:"http://127.0.0.1:"+server.address().port+"/index.html"});
    await waitFor(()=>evaluate('!!document.querySelector("#try-sample")&&!document.querySelector("#folder-remember")?.disabled'),"viewer controls initialized");
    await evaluate(`(()=>{document.querySelector("#folder-tab").click();const panel=document.querySelector("#folder-panel");panel.dataset.connected="true";document.querySelector("#connected-browser").hidden=false;document.querySelector("#folder-management").open=true;const recentSection=document.querySelector("#folder-recent-section");if(recentSection)recentSection.hidden=false;const recent=document.querySelector("#folder-recent-list");recent.replaceChildren(...Array.from({length:3},(_,i)=>{const b=document.createElement("button");b.className="folder-recent-row";b.textContent="Synthetic recent "+i;return b}));const library=document.querySelector(".library");if(library){library.hidden=false;library.style.display="";}const rows=document.querySelector("#library-list");rows.replaceChildren(...Array.from({length:12},(_,i)=>{const b=document.createElement("button");b.className="asset-row";b.innerHTML='<span class="asset-text"><span class="asset-name">Synthetic asset '+i+'</span><span class="asset-kind">G1M · 12.0 MiB</span></span>';return b}));return true})()`);
    const layout=await evaluate(`(()=>{const panel=document.querySelector("#folder-panel"),settings=document.querySelector("#folder-management"),recent=document.querySelector("#folder-recent-list"),list=document.querySelector("#library-list"),r=list.getBoundingClientRect(),s=settings.getBoundingClientRect(),q=recent.getBoundingClientRect();return {width:innerWidth,columns:getComputedStyle(list).gridTemplateColumns.split(" ").length,listLeft:r.left,listRight:r.right,viewport:innerWidth,settingsVisible:s.width>0&&s.top>=0&&s.bottom<=panel.getBoundingClientRect().bottom,recentVisible:q.width>0&&q.top>=0&&q.bottom<=panel.getBoundingClientRect().bottom,guide:!!document.querySelector("#folder-guide-disclosure"),metadataSize:getComputedStyle(list.querySelector(".asset-kind")).fontSize}})()`);
    assert.ok(layout.columns>=1,"Folder results form a responsive grid at "+width+"px: "+JSON.stringify(layout));
    assert.ok(layout.listLeft>=0&&layout.listRight<=width,"Folder grid stays inside viewport at "+width+"px: "+JSON.stringify(layout));
    assert.equal(layout.settingsVisible,true,"Folder settings remain in the visible folder workspace at "+width+"px: "+JSON.stringify(layout));
    assert.equal(layout.recentVisible,true,"Recent items remain visible at "+width+"px: "+JSON.stringify(layout));
    assert.equal(layout.guide,false,"Folder guide dropdown is removed");
    assert.equal(layout.metadataSize,"12px","Result metadata remains scan-readable at "+width+"px");
  }
});
