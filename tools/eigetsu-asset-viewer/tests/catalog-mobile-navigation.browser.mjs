// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,readFile,realpath,rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {connectCDP,findChromium,launchChromium,waitFor} from "../tools/browser-harness.mjs";
import {browserAssets} from "../tools/modules.mjs";

test("catalog mobile list, keyboard detail return, search retention and desktop layout",{timeout:120000},async t=>{
  const executable=await findChromium(),profile=await mkdtemp(path.join(os.tmpdir(),"catalog-mobile-"));
  const server=createServer(async(req,res)=>{
    const name=new URL(req.url,"http://127.0.0.1").pathname.slice(1)||"index.html";
    if(req.method!=="GET"||!browserAssets.has(name)){res.writeHead(404).end();return;}
    try{
      let data;
      if(name.startsWith("fonts/")||name.startsWith("shared/")){
        try{data=await readFile(new URL("../"+name,import.meta.url));}
        catch(error){if(error.code!=="ENOENT")throw error;data=await readFile(new URL("../../../website/"+name,import.meta.url));}
      }else data=await readFile(new URL("../src/"+name,import.meta.url));
      res.writeHead(200,{"Content-Type":browserAssets.get(name),"Cache-Control":"no-store"}).end(data);
    }catch{res.writeHead(404).end();}
  });
  let launched,cdp;
  t.after(async()=>{
    if(cdp){try{await cdp.call("Browser.close");}catch{}cdp.close();}
    if(launched?.browser.exitCode===null&&launched.browser.signalCode===null)launched.browser.kill();
    if(launched)await Promise.race([launched.exited,new Promise(r=>setTimeout(r,3000))]);
    server.closeAllConnections();await new Promise(r=>server.close(r));
    const actual=await realpath(profile),parent=await realpath(os.tmpdir());
    if(path.dirname(actual)!==parent||!path.basename(actual).startsWith("catalog-mobile-"))throw Error("Unexpected browser profile path");
    await rm(actual,{recursive:true,force:true,maxRetries:6,retryDelay:200});
  });
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  launched=await launchChromium(executable,profile);cdp=await connectCDP(launched.endpoint);
  const {targetId}=await cdp.call("Target.createTarget",{url:"about:blank"});
  const {sessionId}=await cdp.call("Target.attachToTarget",{targetId,flatten:true});
  const send=(method,params={})=>cdp.call(method,params,sessionId);
  const evaluate=async expression=>{
    const result=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
    if(result.exceptionDetails)throw Error(result.exceptionDetails.text);return result.result.value;
  };
  await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await send("Page.enable");await send("Runtime.enable");
  await send("Page.navigate",{url:`http://127.0.0.1:${server.address().port}/index.html`});
  await waitFor(()=>evaluate('!!document.querySelector("#folder-remember")&&!document.querySelector("#folder-remember").disabled'),"viewer controls initialized");
  await evaluate('document.querySelector("#catalog-tab").click()');
  await waitFor(()=>evaluate('document.querySelector("#catalog-tab").getAttribute("aria-pressed")==="true"&&document.querySelectorAll("#library-list .asset-row").length>0'),"catalog entries listed");
  const initial=await evaluate(`(()=>{
    const w=document.querySelector(".workspace"),tab=document.querySelector("#catalog-tab").getBoundingClientRect(),search=document.querySelector("#search").getBoundingClientRect();
    return {tab:tab.top>=0&&tab.bottom<=innerHeight,search:search.top>=0&&search.bottom<=innerHeight,
      rows:document.querySelectorAll("#library-list .asset-row").length};
  })()`);
  assert.equal(initial.tab,true,"Catalog tab is reachable at 390px: "+JSON.stringify(initial));
  assert.equal(initial.search,true,"Catalog search is reachable at 390px: "+JSON.stringify(initial));
  assert.ok(initial.rows>10,"The real catalog presents a long list");
  await evaluate('document.querySelector(".workspace").scrollTop=700;document.querySelector("#files-tab").click()');
  await new Promise(r=>setTimeout(r,80));
  assert.equal(await evaluate('document.querySelector(".workspace").scrollTop'),0,"Switching library tabs returns to the controls");
  await evaluate('document.querySelector("#catalog-tab").click();document.querySelector("#search").value="Saber";document.querySelector("#search").dispatchEvent(new Event("input",{bubbles:true}))');
  await waitFor(()=>evaluate('document.querySelectorAll("#library-list .asset-row").length>0'),"filtered catalog entry");
  const rowText=await evaluate('document.querySelector("#library-list .asset-row").textContent');
  await evaluate('document.querySelector("#library-list .asset-row").focus()');
  await send("Input.dispatchKeyEvent",{type:"keyDown",key:"Enter",code:"Enter",windowsVirtualKeyCode:13,nativeVirtualKeyCode:13,text:"\r"});
  await send("Input.dispatchKeyEvent",{type:"keyUp",key:"Enter",code:"Enter",windowsVirtualKeyCode:13,nativeVirtualKeyCode:13});
  await waitFor(()=>evaluate('document.querySelector(".workspace").dataset.mobilePanel==="catalog-detail"'),"keyboard opened selected detail");
  await waitFor(()=>evaluate('document.activeElement.id==="catalog-back"'),"focus reached catalog return control");
  const detail=await evaluate(`(()=>({title:document.querySelector("#catalog-title").textContent,
    top:document.querySelector("#catalog-panel").getBoundingClientRect().top,
    back:document.activeElement.id,visible:!document.querySelector("#catalog-panel").hidden}))()`);
  assert.ok(rowText.trim().startsWith(detail.title),"Selected title corresponds to the focused catalog row");
  assert.ok(detail.top<844,"Selected details are in the first phone viewport: "+JSON.stringify(detail));
  assert.equal(detail.back,"catalog-back","Keyboard focus moves to the return control");
  await evaluate('document.querySelector("#catalog-back").click()');
  assert.equal(await evaluate('document.querySelector("#search").value'),"Saber","Back retains the search filter");
  assert.equal(await evaluate('document.querySelector(".workspace").dataset.mobilePanel'),"library");
  await send("Emulation.setDeviceMetricsOverride",{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  await evaluate('document.querySelector("#library-list .asset-row").click()');
  assert.equal(await evaluate('document.querySelector(".workspace").dataset.mobilePanel'),"library","Desktop selection stays in the desktop layout");
  assert.equal(await evaluate('document.querySelector("#catalog-back").hidden'),true,"Desktop has no mobile-only return button");
});
