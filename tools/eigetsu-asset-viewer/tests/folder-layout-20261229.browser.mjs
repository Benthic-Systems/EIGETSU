import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,readFile,realpath,rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {connectCDP,findChromium,launchChromium,waitFor} from "../tools/browser-harness.mjs";
import {browserAssets} from "../tools/modules.mjs";
import {g1m,g1t} from "./fixtures.mjs";

function ebmlElement(hex,payload){return Buffer.concat([Buffer.from(hex,"hex"),Buffer.from([0x80|payload.length]),payload]);}
function wishMovie(){
  const text=s=>Buffer.from(s,"latin1"),u8=n=>Buffer.from([n]);
  const ebml=ebmlElement("1a45dfa3",Buffer.concat([ebmlElement("4282",text("webm")),ebmlElement("4287",u8(4))]));
  const segment=Buffer.concat([Buffer.from("18538067ff","hex"),ebmlElement("1549a966",Buffer.alloc(0)),Buffer.from("1f43b67580","hex")]);
  return Buffer.concat([ebml,segment]);
}

const source=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../src");
const website=path.resolve(source,"../../../website");
const filePayloads=[
  ["Synthetic/asset_284ce16d.g1m",g1m({})],
  ["Synthetic/texture-alpha.g1t",g1t({})],
  ["Synthetic/texture-beta.g1t",g1t({format:0x59,blocks:Buffer.from([0,0,0,0,0,0,0,0])})],
  ["Synthetic/da4428a1.bin",wishMovie()]
];

test("Folder type rail, filtering, selection, open action and responsive inspector",{timeout:180000},async t=>{
  const executable=await findChromium(),profile=await mkdtemp(path.join(os.tmpdir(),"folder-layout-20261229-"));
  const server=createServer(async(req,res)=>{
    const name=decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname).replace(/^\/+/,"");
    if(req.method!=="GET"||(!browserAssets.has(name)&&!name.startsWith("shared/"))){res.writeHead(404).end();return;}
    try{
      const bytes=name.startsWith("shared/")?await readFile(path.resolve(website,name)):await readFile(path.resolve(source,name));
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
    if(path.dirname(actual)!==parent||!path.basename(actual).startsWith("folder-layout-20261229-"))throw Error("Unexpected browser profile path");
    await rm(actual,{recursive:true,force:true,maxRetries:6,retryDelay:200});
  });
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  launched=await launchChromium(executable,profile);cdp=await connectCDP(launched.endpoint);
  const {targetId}=await cdp.call("Target.createTarget",{url:"about:blank"});
  const {sessionId}=await cdp.call("Target.attachToTarget",{targetId,flatten:true});
  const send=(method,params={})=>cdp.call(method,params,sessionId);
  const evaluate=async expression=>{const result=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description??result.exceptionDetails.text);return result.result.value;};
  await send("Page.enable");await send("Runtime.enable");
  await send("Page.navigate",{url:"http://127.0.0.1:"+server.address().port+"/index.html#mode=standard"});
  await waitFor(()=>evaluate('!!document.querySelector("#folder-view-toggle")&&!document.querySelector("#folder-remember")?.disabled'),"Folder layout controls ready");
  const start=await evaluate('({visible:!document.querySelector("#viewer-start").hidden,inventoryHidden:document.querySelector("#folder-browser-layout").hidden,advancedOpen:document.querySelector("#folder-management").open,actions:[...document.querySelectorAll(".viewer-start-tiles .viewer-entry-tile-title")].map(title=>title.textContent.trim()),demo:!document.querySelector("#viewer-start-sample").hidden})');
  assert.equal(start.visible,true);assert.equal(start.inventoryHidden,true);assert.equal(start.advancedOpen,false);assert.deepEqual(start.actions,["Open game folder","Open individual files"]);assert.equal(start.demo,true);
  await evaluate(`(()=>{const transfer=new DataTransfer();for(const [path,bytes] of ${JSON.stringify(filePayloads.map(([p,b])=>[p,b.toString("base64")]))}){const file=new File([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))],path.split("/").pop(),{lastModified:1700000000000});Object.defineProperty(file,"webkitRelativePath",{value:path});transfer.items.add(file)}const input=document.querySelector("#folder-input");input.files=transfer.files;input.dispatchEvent(new Event("change",{bubbles:true}));document.querySelector("#folder-tab").click();return true})()`);
  await waitFor(()=>evaluate('document.querySelectorAll("#library-list .asset-row").length>=3'),"synthetic folder indexed",45000);
  const initial=await evaluate('({all:document.querySelector("#folder-category-all-count").textContent,models:document.querySelector("#folder-category-model-count").textContent,textures:document.querySelector("#folder-category-texture-count").textContent,route:location.href})');
  assert.equal(initial.all,"4");assert.equal(initial.models,"1");assert.equal(initial.textures,"2");assert.equal(await evaluate('document.querySelector("#folder-category-movie-count").textContent'),"1");
  assert.equal(await evaluate('!document.querySelector("#viewer-start").hidden'),false,"connected browsing replaces onboarding");
  assert.equal(await evaluate('!document.querySelector("#folder-browser-layout").hidden'),true,"connected browsing reveals the results browser");
  assert.equal(await evaluate('(()=>{const row=document.querySelector("#library-list .asset-row");return !!row?.parentElement?.querySelector(".fav-toggle")&&row.parentElement.classList.contains("asset-row-wrap")})()'),true,"favorite action is inside the shared asset card");
  await evaluate('document.querySelector("[data-folder-category=model]").click();true');
  assert.equal(await evaluate('document.querySelectorAll("#library-list .asset-row").length'),1,"Models category filters the results");
  await evaluate('document.querySelector("[data-folder-category=texture]").click();true');
  assert.equal(await evaluate('document.querySelectorAll("#library-list .asset-row").length'),2,"Textures category filters the results");
  for(const width of [390,768]){
    await send("Emulation.setDeviceMetricsOverride",{width,height:844,deviceScaleFactor:1,mobile:width<600});
    await evaluate('document.querySelector("[data-folder-category=model]").click();document.querySelector("#library-list .asset-row").click();true');
    await waitFor(()=>evaluate('document.activeElement.matches("#library-list .asset-row[aria-current=true]")'),"selected Folder row retains focus at "+width);
    assert.equal(await evaluate('document.activeElement.textContent.includes("284ce16d.g1m")'),true,"focus stays on selected model at "+width);
  }
  await evaluate('document.querySelector("[data-folder-category=movie]").click();true');
  assert.equal(await evaluate('document.querySelectorAll("#library-list .asset-row").length'),1,"Movies category selects the movie result");
  assert.equal(await evaluate('document.querySelector("#folder-selection-open").disabled'),true,"filtering out a selected model clears stale Open in Preview state");
  await evaluate('document.querySelector("#catalog-tab").click();document.querySelector("#search").value="A Wish";document.querySelector("#search").dispatchEvent(new Event("input",{bubbles:true}));true');
  await waitFor(()=>evaluate('document.querySelector("#library-list .asset-row")?.textContent.includes("A Wish")'),"A Wish catalog result");
  await evaluate('document.querySelector("#library-list .asset-row").click();document.querySelector("#catalog-folder").click();true');
  await waitFor(()=>evaluate('document.querySelector(".workspace").dataset.libraryView==="folder"'),"Browse folder movies opens Folder");
  assert.equal(await evaluate('document.querySelector("[data-folder-category=movie]").getAttribute("aria-pressed")'),"true","Browse folder movies activates the Movies category");
  assert.equal(await evaluate('document.querySelectorAll("#library-list .asset-row").length'),1,"Browse folder movies shows indexed movie results");
  await evaluate('document.querySelector("#catalog-tab").click();document.querySelector("#mode-research").click();document.querySelector("#search").value="Saber scene reference";document.querySelector("#search").dispatchEvent(new Event("input",{bubbles:true}));true');
  await waitFor(()=>evaluate('document.querySelector("#library-list .asset-row")?.textContent.includes("Saber scene reference")'),"Catalog research model result");
  await evaluate('document.querySelector("#library-list .asset-row").click();document.querySelector("#catalog-folder").click();true');
  await waitFor(()=>evaluate('document.querySelector(".workspace").dataset.libraryView==="folder"&&document.querySelector("[data-folder-category=model]").getAttribute("aria-pressed")==="true"'),"Find in game folder switches from Movies to Models");
  assert.equal(await evaluate('document.querySelectorAll("#library-list .asset-row").length'),1,"Find in game folder reveals the matching model");
  assert.equal(await evaluate('document.querySelector("#library-list .asset-row").textContent.includes("284ce16d.g1m")'),true,"the requested model remains visible after Movies browsing");
  assert.equal(await evaluate('document.querySelector("#folder-selection-open").disabled'),true,"model shortcut clears stale movie/model selection");
  await evaluate('document.querySelector("#library-list .asset-row").click();true');
  await waitFor(()=>evaluate('document.activeElement.matches("#library-list .asset-row")'),"focused model row before Folder refresh");
  await evaluate(`(()=>{const transfer=new DataTransfer();for(const [path,bytes] of ${JSON.stringify(filePayloads.map(([p,b])=>[p,b.toString("base64")]))}){const file=new File([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))],path.split("/").pop(),{lastModified:1700000000000});Object.defineProperty(file,"webkitRelativePath",{value:path});transfer.items.add(file)}const input=document.querySelector("#folder-input");input.files=transfer.files;input.dispatchEvent(new Event("change",{bubbles:true}));return true})()`);
  await waitFor(()=>evaluate('document.querySelector("#folder-status").textContent.includes("Found 4 loose")'),"Folder index refreshed while a result had focus",45000);
  await waitFor(()=>evaluate('document.activeElement!==document.body&& (document.querySelector("#folder-category-rail").contains(document.activeElement)||document.querySelector("#library-list").contains(document.activeElement))'),"Folder refresh keeps focus in its owned browse area");
  await evaluate('document.querySelector("#search").value="";document.querySelector("#search").dispatchEvent(new Event("input",{bubbles:true}));document.querySelector("#type-filter").value="all";document.querySelector("#type-filter").dispatchEvent(new Event("change",{bubbles:true}));document.querySelector("[data-folder-category=texture]").click();true');
  await evaluate('document.querySelector("[data-folder-layout=list]").click();true');
  assert.equal(await evaluate('document.querySelector("#library-list").dataset.folderLayout'),"list");
  await evaluate('const search=document.querySelector("#search");search.value="alpha";search.dispatchEvent(new Event("input",{bubbles:true}));search.dispatchEvent(new Event("change",{bubbles:true}));true');
  await waitFor(()=>evaluate('document.querySelectorAll("#library-list .asset-row").length===1'),"search applies within selected category");
  await evaluate('document.querySelector("#library-list .asset-row").click();true');
  const selection=await evaluate('({title:document.querySelector("#folder-selection-title").textContent,path:document.querySelector("#folder-selection-path").textContent,enabled:!document.querySelector("#folder-selection-open").disabled,selected:document.querySelector("#library-list .asset-row").getAttribute("aria-current")})');
  assert.match(selection.title,/texture-alpha/i);assert.match(selection.path,/texture-alpha/i);assert.equal(selection.enabled,true);assert.equal(selection.selected,"true");
  const routeBeforeOpen=await evaluate("location.href");
  await evaluate('document.querySelector("#folder-selection-open").click();true');
  await waitFor(()=>evaluate('document.querySelector(".workspace").dataset.libraryView==="files"'),"Open in Preview follows existing local file open path",45000);
  const routeAfterOpen=await evaluate("location.href");
  assert.equal(new URL(routeAfterOpen).pathname,new URL(routeBeforeOpen).pathname,"Folder open stays on the same viewer route");
  assert.match(routeAfterOpen,/asset=.*texture-alpha/i,"Folder open records the selected local asset in the existing deep link");
  await evaluate('document.querySelector("#folder-tab").click();document.querySelector("#search").value="";document.querySelector("#search").dispatchEvent(new Event("input",{bubbles:true}));true');
  for(const width of [1440,768,390,320]){
    await send("Emulation.setDeviceMetricsOverride",{width,height:900,deviceScaleFactor:1,mobile:width<600});
    await evaluate('document.querySelector("[data-eigetsu-theme-value=light]")?.click();true');
    const light=await evaluate('(()=>{const shell=document.querySelector("#folder-browser-layout"),r=shell.getBoundingClientRect(),rail=document.querySelector("#folder-category-rail").getBoundingClientRect(),ins=document.querySelector("#folder-selection-inspector").getBoundingClientRect();return {width:innerWidth,left:r.left,right:r.right,railWidth:rail.width,inspectorWidth:ins.width,overflow:document.documentElement.scrollWidth>innerWidth}})()');
    assert.ok(light.left>=0&&light.right<=width,"light layout fits at "+width+": "+JSON.stringify(light));assert.equal(light.overflow,false,"light page has no horizontal overflow at "+width);
    await evaluate('document.querySelector("[data-eigetsu-theme-value=dark]")?.click();true');
    const dark=await evaluate('(()=>{const shell=document.querySelector("#folder-browser-layout"),r=shell.getBoundingClientRect();return {width:innerWidth,left:r.left,right:r.right,overflow:document.documentElement.scrollWidth>innerWidth}})()');
    assert.ok(dark.left>=0&&dark.right<=width,"dark layout fits at "+width+": "+JSON.stringify(dark));assert.equal(dark.overflow,false,"dark page has no horizontal overflow at "+width);
  }
});
