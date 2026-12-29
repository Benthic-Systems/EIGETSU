// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createServer} from "node:http";
import {createHash} from "node:crypto";
import {access,mkdtemp,readFile,realpath,rm,writeFile} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {deflateSync} from "node:zlib";
async function findChromium() {
  if (process.env.CHROMIUM_PATH) {
    await access(process.env.CHROMIUM_PATH);
    return process.env.CHROMIUM_PATH;
  }
  const roots = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
  const candidates = roots.flatMap(root => [
    path.join(root, "Microsoft", "Edge", "Application", "msedge.exe"),
    path.join(root, "Google", "Chrome", "Application", "chrome.exe"),
    path.join(root, "BraveSoftware", "Brave-Browser", "Application", "brave.exe")
  ]);
  candidates.push("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge");
  for (const dir of (process.env.PATH || "").split(path.delimiter).filter(Boolean)) {
    for (const name of ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable", "microsoft-edge"]) {
      candidates.push(path.join(dir, name));
    }
  }
  for (const candidate of candidates) {
    try { await access(candidate); return candidate; } catch {}
  }
  throw new Error("Install Edge, Chrome or Chromium, or set CHROMIUM_PATH to its executable.");
}

async function waitFor(check, label, timeout = 15000) {
  const end = Date.now() + timeout;
  do {
    const value = await check();
    if (value) return value;
    await delay(50);
  } while (Date.now() < end);
  throw new Error("Timed out waiting for " + label + ".");
}

async function connectCDP(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, {once:true});
    socket.addEventListener("error", () => reject(new Error("Cannot connect to Chromium.")), {once:true});
  });
  let id = 0;
  const pending = new Map();
  socket.addEventListener("message", event => {
    const message = JSON.parse(event.data);
    const item = pending.get(message.id);
    if (!item) return;
    pending.delete(message.id);
    clearTimeout(item.timer);
    if (message.error) item.reject(new Error(message.error.message));
    else item.resolve(message.result);
  });
  socket.addEventListener("close", () => {
    for (const item of pending.values()) {
      clearTimeout(item.timer);
      item.reject(new Error("Chromium disconnected."));
    }
    pending.clear();
  });
  return {
    call(method, params = {}, sessionId) {
      return new Promise((resolve, reject) => {
        const requestId = ++id;
        const timer = setTimeout(() => {
          pending.delete(requestId);
          reject(new Error("CDP timeout: " + method));
        }, 10000);
        pending.set(requestId, {resolve, reject, timer});
        socket.send(JSON.stringify({id:requestId, method, params, ...(sessionId ? {sessionId} : {})}));
      });
    },
    close() { socket.close(); }
  };
}



test("collection gallery supports previews, filters and history", {timeout:60000},async t=>{
  const executable=await findChromium();
  const profile=await mkdtemp(path.join(os.tmpdir(),"eigetsu-archive-test-"));
  // A generated raster large enough to require scrolling at actual size.
  const width=1024,height=768,raw=Buffer.alloc((width*4+1)*height);
  for(let y=0;y<height;y++)raw.fill(Buffer.from([y%256,90,180,255]),y*(width*4+1)+1,(y+1)*(width*4+1));
  const crc32=bytes=>{
    let crc=0xffffffff;
    for(const byte of bytes){crc^=byte;for(let n=0;n<8;n++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
    return (crc^0xffffffff)>>>0;
  };
  const chunk=(type,data)=>{
    const name=Buffer.from(type),length=Buffer.alloc(4),crc=Buffer.alloc(4);
    length.writeUInt32BE(data.length);crc.writeUInt32BE(crc32(Buffer.concat([name,data])));
    return Buffer.concat([length,name,data,crc]);
  };
  const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(width,0);ihdr.writeUInt32BE(height,4);ihdr[8]=8;ihdr[9]=6;
  const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk("IHDR",ihdr),
    chunk("IDAT",deflateSync(raw)),chunk("IEND",Buffer.alloc(0))]);
  const sha256=createHash("sha256").update(png).digest("hex");
  const png2=Buffer.concat([png,Buffer.from([0])]);
  const sha256b=createHash("sha256").update(png2).digest("hex");
  const registry={version:1,collections:[
    {id:"first",title:"First collection",catalog:"catalog.json"},
    {id:"second",title:"Second collection",catalog:"collections/second/catalog.json"}
  ]};
  const catalog={version:1,title:"Fixture collection",sourcePage:"https://example.com/page",items:[
    {sha256,filename:"fixture.png",name:"Fixture",category:"Illustration",character:"",
      size:png.length,hostedPath:"media/fixture.png"},
    {sha256:sha256b,filename:"second.png",name:"Second",category:"Illustration",character:"",
      size:png2.length,hostedPath:"media/second.png"},
    {sha256:"0".repeat(64),filename:"other.png",name:"Other",category:"Illustration",character:"",
      size:100}
  ]};
  const allowed=new Set(["index.html","archive.css","archive.js","archive-core.js","archive-media-api.js"]);
  const requests=[];
  let singleCollection=false;
  let holdSecond=false,failSecond=false,pendingSecond=false,retryRequests=0,releaseSecond=()=>{};
  const server=createServer(async(req,res)=>{
    const name=new URL(req.url,"http://127.0.0.1").pathname;requests.push(name);
    if(name==="/archive/collections.json"){res.writeHead(200,{"Content-Type":"application/json"}).end(JSON.stringify(singleCollection?{...registry,collections:registry.collections.slice(0,1)}:registry));return;}
    if(name==="/archive/collections/second/catalog.json"){res.writeHead(200,{"Content-Type":"application/json"}).end(JSON.stringify({...catalog,title:"Second collection",items:[]}));return;}
    if(name==="/archive/media/second.png"){
      if(new URL(req.url,"http://127.0.0.1").searchParams.has("retry"))retryRequests++;
      if(holdSecond){pendingSecond=true;await new Promise(resolve=>{releaseSecond=resolve;});}
      if(failSecond){res.writeHead(503).end();return;}
      res.writeHead(200,{"Content-Type":"image/png","Cache-Control":"no-store"}).end(png2);return;
    }
    if(name==="/archive/catalog.json"){res.writeHead(200,{"Content-Type":"application/json"}).end(JSON.stringify(catalog));return;}
    if(name==="/archive/media/fixture.png"){res.writeHead(200,{"Content-Type":"image/png","Cache-Control":"no-store"}).end(png);return;}
    if(name.startsWith("/shared/")){
      try{
        const body=await readFile(new URL("../../website"+name,import.meta.url));
        const type=name.endsWith(".js")?"text/javascript":name.endsWith(".css")?"text/css":
          name.endsWith(".svg")?"image/svg+xml":"application/octet-stream";
        res.writeHead(200,{"Content-Type":type,"Cache-Control":"no-store"}).end(body);
      }catch{res.writeHead(404).end();}
      return;
    }
    const file=name==="/archive/"?"index.html":name.replace(/^\/archive\//,"");
    if(!allowed.has(file)){res.writeHead(404).end();return;}
    try{
      const body=await readFile(new URL("../../website/archive/"+file,import.meta.url));
      const type=file.endsWith(".js")?"text/javascript":file.endsWith(".css")?"text/css":"text/html";
      res.writeHead(200,{"Content-Type":type,"Cache-Control":"no-store"}).end(body);
    }catch{res.writeHead(500).end();}
  });
  let browser,cdp,exited,spawnError,stderr="";
  t.after(async()=>{
    holdSecond=false;releaseSecond();
    if(cdp){try{await cdp.call("Browser.close");}catch{}cdp.close();}
    if(browser&&browser.exitCode===null&&browser.signalCode===null)browser.kill();
    if(exited)await Promise.race([exited,delay(3000,undefined,{ref:false})]);
    server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
    const actual=await realpath(profile),parent=await realpath(os.tmpdir());
    if(path.dirname(actual)!==parent||!path.basename(actual).startsWith("eigetsu-archive-test-"))
      throw new Error("Refusing to remove an unexpected profile path.");
    await rm(actual,{recursive:true,force:true,maxRetries:6,retryDelay:200});
  });
  await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
  browser=spawn(executable,["--headless=new","--disable-gpu","--no-first-run","--no-default-browser-check",
    "--disable-extensions","--disable-background-networking","--disable-component-update",
    "--remote-debugging-address=127.0.0.1","--remote-debugging-port=0","--user-data-dir="+profile,"about:blank"],
    {stdio:["ignore","ignore","pipe"],windowsHide:true});
  browser.stderr.on("data",b=>{stderr=(stderr+b.toString()).slice(-2000);});
  browser.on("error",e=>{spawnError=e;});
  exited=new Promise(resolve=>{browser.once("exit",resolve);browser.once("error",resolve);});
  const endpoint=await waitFor(async()=>{
    if(spawnError)throw spawnError;
    if((browser.exitCode!==null&&browser.exitCode!==0)||browser.signalCode!==null)throw new Error("Browser exited: "+stderr);
    try{
      const [port,route]=(await readFile(path.join(profile,"DevToolsActivePort"),"utf8")).trim().split(/\r?\n/);
      return /^\d+$/.test(port)&&route?.startsWith("/devtools/browser/")?"ws://127.0.0.1:"+port+route:false;
    }catch{return false;}
  },"browser endpoint",20000);
  cdp=await connectCDP(endpoint);
  const {targetId}=await cdp.call("Target.createTarget",{url:"about:blank"});
  const {sessionId}=await cdp.call("Target.attachToTarget",{targetId,flatten:true});
  const send=(method,params)=>cdp.call(method,params,sessionId);
  const evaluate=async expression=>{
    const r=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
    if(r.exceptionDetails)throw new Error(r.exceptionDetails.text);return r.result.value;
  };
  await send("Page.enable");await send("Runtime.enable");

  await send("Page.navigate",{url:"http://127.0.0.1:"+server.address().port+"/archive/"});
  await waitFor(async()=>{try{return await evaluate('document.querySelectorAll(".tile").length===2');}catch{return false;}}, "catalog");
  await waitFor(async()=>await evaluate('[...document.querySelectorAll(".tile img")].every(x=>x.complete&&x.naturalWidth===1024)'),"hosted images");
  await send("Emulation.setFocusEmulationEnabled",{enabled:true});
  await send("Network.enable");await send("Network.setCacheDisabled",{cacheDisabled:true});
  assert.equal(await evaluate('document.querySelector("#collection").options.length'),2);
  assert.equal(await evaluate('document.querySelector("#collection-picker").hidden'),false);
  assert.equal(await evaluate('document.querySelector("#collection-info").open'),false);
  assert.equal(await evaluate('document.querySelector(".filter-details").open'),false);
  await evaluate('document.querySelector(".tile").focus()');
  await send("Input.dispatchKeyEvent",{type:"keyDown",key:"Enter",code:"Enter",text:String.fromCharCode(13),unmodifiedText:String.fromCharCode(13),windowsVirtualKeyCode:13});
  await send("Input.dispatchKeyEvent",{type:"keyUp",key:"Enter",code:"Enter",windowsVirtualKeyCode:13});
  await waitFor(async()=>await evaluate('document.querySelector("#preview").open'),"keyboard preview");
  assert.equal(await evaluate('document.querySelector("#preview").open'),true);
  assert.equal(await evaluate('document.querySelector("#preview-details").open'),false);
  assert.equal(await evaluate('document.querySelector("#preview-title").textContent'),"Fixture");
  assert.match(await evaluate('location.search'),new RegExp("image="+sha256));
  assert.equal(await evaluate('new URL(document.querySelector("#share-url").value).searchParams.get("collection")'),"first");
  await evaluate('Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async()=>{throw Error("denied")}}});document.querySelector("#copy-preview").click()');
  await waitFor(async()=>await evaluate('!document.querySelector("#share-fallback").hidden'),"clipboard fallback");
  assert.equal(await evaluate('document.activeElement.id'),"share-url");
  await evaluate('Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async value=>{window.copiedLink=value}}});document.querySelector("#copy-preview").click()');
  await waitFor(async()=>await evaluate('document.querySelector("#share-status").textContent==="Image link copied."'),"clipboard copy");
  assert.equal(await evaluate('new URL(window.copiedLink).searchParams.get("image")'),sha256);
  await waitFor(async()=>await evaluate('!document.querySelector("#preview-image").hidden && document.querySelector("#preview-image").naturalWidth===1024'),"first preview");
  await evaluate('document.querySelector("#zoom-preview").focus();document.querySelector("#zoom-preview").click()');
  assert.equal(await evaluate('document.activeElement.id'),"preview-viewport");
  assert.equal(await evaluate('document.querySelector("#preview-viewport").scrollWidth>document.querySelector("#preview-viewport").clientWidth'),true);
  await evaluate("new Promise(resolve=>{const v=document.querySelector('#preview-viewport');v.scrollLeft=0;requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)));})");
  const initialScroll=await evaluate('document.querySelector("#preview-viewport").scrollLeft');
  await send("Input.dispatchKeyEvent",{type:"keyDown",key:"ArrowRight",code:"ArrowRight",windowsVirtualKeyCode:39});
  await send("Input.dispatchKeyEvent",{type:"keyUp",key:"ArrowRight",code:"ArrowRight",windowsVirtualKeyCode:39});
  await waitFor(async()=>await evaluate('document.querySelector("#preview-viewport").scrollLeft')>initialScroll,"keyboard image scrolling");
  assert.equal(await evaluate('document.querySelector("#preview-title").textContent'),"Fixture");
  await evaluate('document.querySelector("#zoom-preview").focus();document.querySelector("#zoom-preview").click()');
  assert.equal(await evaluate('document.querySelector("#zoom-preview").textContent'),"Zoom to actual size");
  await evaluate('document.querySelector("#zoom-preview").click()');
  holdSecond=true;
  await evaluate('document.querySelector("#preview-details").open=true;document.querySelector("#next").click()');
  await waitFor(async()=>pendingSecond,"delayed second image");
  assert.equal(await evaluate('document.querySelector("#preview-title").textContent'),"Second");
  assert.equal(await evaluate('document.querySelector("#zoom-preview").textContent'),"Zoom to actual size");
  assert.equal(await evaluate('document.querySelector("#zoom-preview").disabled'),true);
  assert.match(await evaluate('location.search'),new RegExp("image="+sha256b));
  assert.equal(await evaluate('document.querySelector("#share-fallback").hidden'),true);
  assert.equal(await evaluate('document.querySelector("#preview-image").hidden'),true);
  assert.equal(await evaluate('document.querySelector("#preview-image-status").textContent'),"Loading image…");
  assert.equal(await evaluate('document.querySelector("#preview-details").open'),false);
  assert.equal(await evaluate('document.querySelector("#preview-announcement").textContent'),"Second, Image 2 of 3");
  await evaluate('window.stalePreview=document.querySelector("#preview-image")');
  await evaluate('document.querySelector("#preview").dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowLeft",bubbles:true}))');
  await waitFor(async()=>await evaluate('!document.querySelector("#preview-image").hidden && document.querySelector("#preview-title").textContent==="Fixture"'),"previous preview");
  holdSecond=false;releaseSecond();await delay(150);
  await evaluate('window.stalePreview.dispatchEvent(new Event("load"));window.stalePreview.dispatchEvent(new Event("error"));delete window.stalePreview');
  assert.equal(await evaluate('document.querySelector("#preview-state").hidden'),true);
  assert.equal(await evaluate('document.querySelector("#preview-title").textContent'),"Fixture");
  assert.match(await evaluate('document.querySelector("#preview-image").getAttribute("src")'),/fixture\.png$/);
  failSecond=true;await evaluate('document.querySelector("#next").click()');
  await waitFor(async()=>await evaluate('!document.querySelector("#retry-preview").hidden'),"failed preview");
  assert.equal(await evaluate('document.querySelector("#preview-image").hidden'),true);
  assert.equal(await evaluate('document.querySelector("#preview-image-status").textContent'),"Image could not be loaded.");
  failSecond=false;await evaluate('document.querySelector("#retry-preview").click()');
  await waitFor(async()=>await evaluate('!document.querySelector("#preview-image").hidden && document.querySelector("#preview-image").naturalWidth===1024'),"retried preview");
  assert.equal(await evaluate('document.querySelector("#preview-title").textContent'),"Second");
  assert.equal(retryRequests,1);
  // Navigate across hosted -> metadata-only -> hosted to prove mixed preview navigation.
  const requestsBeforeMeta=requests.length;
  await evaluate('document.querySelector("#next").click()');
  await waitFor(async()=>await evaluate('document.querySelector("#preview-title").textContent==="Other" && document.querySelector("#preview-position").textContent==="Image 3 of 3"'),"metadata-only preview");
  assert.equal(await evaluate('document.querySelector("#preview-announcement").textContent'),"Other, Image 3 of 3");
  assert.match(await evaluate('document.querySelector("#preview-image-status").textContent'),/Image details/);
  assert.equal(await evaluate('document.querySelector("#zoom-preview").disabled'),true);
  assert.equal(await evaluate('document.querySelector("#retry-preview").hidden'),true);
  assert.equal(await evaluate('document.querySelector("#preview-details").open'),true);
  assert.equal(await evaluate('document.querySelector("#preview-image").hidden'),true);
  assert.equal(await evaluate('document.querySelector("#preview-image").getAttribute("src")'),null);
  assert.equal(await evaluate('document.querySelector("#preview-state").hidden'),false);
  assert.ok(!requests.slice(requestsBeforeMeta).some(url=>url.includes("other.png")),"Metadata-only record must not request an image");
  await evaluate('document.querySelector("#next").click()');
  await waitFor(async()=>await evaluate('!document.querySelector("#preview-image").hidden && document.querySelector("#preview-title").textContent==="Fixture" && document.querySelector("#preview-position").textContent==="Image 1 of 3"'),"wrap to hosted");
  assert.equal(await evaluate('document.querySelector("#preview-details").open'),false);
  await evaluate('document.querySelector("#previous").click()');
  await waitFor(async()=>await evaluate('document.querySelector("#preview-title").textContent==="Other" && document.querySelector("#preview-position").textContent==="Image 3 of 3"'),"previous to metadata-only");
  assert.match(await evaluate('document.querySelector("#preview-image-status").textContent'),/Image details/);
  assert.equal(await evaluate('document.querySelector("#zoom-preview").disabled'),true);
  await evaluate('document.querySelector("#previous").click()');
  await waitFor(async()=>await evaluate('!document.querySelector("#preview-image").hidden && document.querySelector("#preview-title").textContent==="Second" && document.querySelector("#preview-position").textContent==="Image 2 of 3"'),"back to hosted second");
  assert.equal(await evaluate('document.querySelector("#preview-details").open'),false);
  await send("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
  await send("Input.dispatchKeyEvent",{type:"keyUp",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
  await waitFor(async()=>await evaluate('!document.querySelector("#preview").open && document.activeElement===document.querySelector(".tile") && !new URL(location.href).searchParams.has("image")'),"focus restoration");
  await evaluate('history.forward()');
  await waitFor(async()=>await evaluate('document.querySelector("#preview").open && document.querySelector("#preview-title").textContent==="Second"'),"forward preview");
  await evaluate('history.back()');
  await waitFor(async()=>await evaluate('!document.querySelector("#preview").open && !new URL(location.href).searchParams.has("image")'),"back closes preview");
  await evaluate('document.querySelector("#sort").value="name-desc";document.querySelector("#sort").dispatchEvent(new Event("change"))');
  assert.equal(await evaluate('document.querySelector(".tile").getAttribute("aria-label")'),"Open preview for Second");
  await evaluate('document.querySelector(".tile").click()');
  await waitFor(async()=>await evaluate('document.querySelector("#preview").open && document.querySelector("#preview-title").textContent==="Second"'),"sorted preview opens");
  await evaluate('document.querySelector("#next").click()');
  await waitFor(async()=>await evaluate('document.querySelector("#preview-title").textContent==="Other" && document.querySelector("#preview-position").textContent==="Image 2 of 3"'),"sorted metadata-only navigation");
  assert.match(await evaluate('document.querySelector("#preview-image-status").textContent'),/Image details/);
  assert.equal(await evaluate('document.querySelector("#preview-details").open'),true);
  assert.equal(await evaluate('document.querySelector("#preview-image").getAttribute("src")'),null);
  await evaluate('document.querySelector("#next").click()');
  await waitFor(async()=>await evaluate('document.querySelector("#preview-title").textContent==="Fixture" && document.querySelector("#preview-position").textContent==="Image 3 of 3"'),"sorted hosted navigation");
  assert.equal(await evaluate('document.querySelector("#preview-details").open'),false);
  await evaluate('document.querySelector("#close-preview").click()');
  await waitFor(async()=>await evaluate('!document.querySelector("#preview").open && !new URL(location.href).searchParams.has("image")'),"sorted preview closed");
  await evaluate('document.querySelector("#sort").value="original";document.querySelector("#sort").dispatchEvent(new Event("change"))');

  await evaluate('document.querySelector(".filter-details").open=true;document.querySelector("#hosted-only").click()');
  assert.equal(await evaluate('document.querySelectorAll("#gallery > *").length'),2);
  await evaluate('document.querySelector(".tile").click()');
  await waitFor(async()=>await evaluate('document.querySelector("#preview").open && document.querySelector("#preview-title").textContent==="Fixture"'),"hosted-only preview");
  assert.equal(await evaluate('document.querySelector("#preview-position").textContent'),"Image 1 of 2");
  await evaluate('document.querySelector("#next").click()');
  await waitFor(async()=>await evaluate('document.querySelector("#preview-title").textContent==="Second" && document.querySelector("#preview-position").textContent==="Image 2 of 2"'),"hosted-only next");
  await evaluate('document.querySelector("#next").click()');
  await waitFor(async()=>await evaluate('document.querySelector("#preview-title").textContent==="Fixture" && document.querySelector("#preview-position").textContent==="Image 1 of 2"'),"hosted-only wrap excludes metadata");
  await evaluate('document.querySelector("#close-preview").click()');
  await waitFor(async()=>await evaluate('!document.querySelector("#preview").open'),"hosted-only preview closed");
  await evaluate('document.querySelector("#search").value="missing";document.querySelector("#search").dispatchEvent(new Event("input"));document.querySelector(".filter-details").open=false');
  assert.equal(await evaluate('document.querySelector("#empty").hidden'),false);
  assert.equal(await evaluate('document.querySelector("#filter-badge").textContent'),"2 active");
  assert.equal(await evaluate('document.querySelector("#filter-badge").hidden'),false);
  await evaluate('document.querySelector(".filter-details").open=true;document.querySelector("#clear-filters").click()');
  assert.equal(await evaluate('document.querySelector("#filter-badge").hidden'),true);
  assert.equal(await evaluate('document.querySelectorAll("#gallery > *").length'),3);
  assert.equal(await evaluate('document.activeElement.id'),"search");
  await evaluate('document.querySelector("#collection").value="second";document.querySelector("#collection").dispatchEvent(new Event("change"))');
  await waitFor(async()=>await evaluate('document.querySelector("#catalog-title").textContent==="Second collection" && document.querySelector("#status").hidden'),"second collection");
  assert.match(await evaluate('location.search'),/collection=second/);
  await evaluate('history.back()');
  await waitFor(async()=>await evaluate('document.querySelector("#collection").value==="first" && document.querySelectorAll(".tile").length===2'),"history navigation");
  const base="http://127.0.0.1:"+server.address().port+"/archive/";
  await send("Page.navigate",{url:base+"?collection=first&image="+sha256b});
  await waitFor(async()=>{try{return await evaluate('document.querySelector("#preview")?.open && document.querySelector("#preview-title").textContent==="Second"');}catch{return false;}}, "direct image link");
  await evaluate('document.querySelector("#close-preview").click()');
  await waitFor(async()=>await evaluate('!document.querySelector("#preview").open && !new URL(location.href).searchParams.has("image")'),"close direct link");
  // Direct link to a metadata-only record should show details without loading an image and restore focus.
  await send("Page.navigate",{url:base+"?collection=first&image="+"0".repeat(64)});
  await waitFor(async()=>{try{return await evaluate('document.querySelector("#preview")?.open && document.querySelector("#preview-title").textContent==="Other"');}catch{return false;}}, "direct metadata image link");
  assert.match(await evaluate('document.querySelector("#preview-image-status").textContent'),/Image details/);
  assert.equal(await evaluate('document.querySelector("#preview-details").open'),true);
  assert.equal(await evaluate('document.querySelector("#zoom-preview").disabled'),true);
  assert.equal(await evaluate('document.querySelector("#preview-image").getAttribute("src")'),null);
  await evaluate('document.querySelector("#close-preview").click()');
  await waitFor(async()=>await evaluate('!document.querySelector("#preview").open && document.activeElement?.classList?.contains("record-open") && !new URL(location.href).searchParams.has("image")'),"metadata direct link focus restored");
  await send("Page.navigate",{url:base+"?collection=first&image=invalid"});
  await waitFor(async()=>{try{return await evaluate('document.querySelector("#status")?.textContent.includes("unavailable")');}catch{return false;}}, "invalid image link");
  assert.equal(await evaluate('document.querySelector("#preview").open'),false);
  await send("Page.navigate",{url:base+"?collection=unknown&image="+sha256});
  await waitFor(async()=>{try{return await evaluate('!new URL(location.href).searchParams.has("collection") && document.querySelectorAll(".tile").length===2');}catch{return false;}}, "unknown collection link");
  assert.equal(await evaluate('document.querySelector("#preview").open'),false);
  assert.equal(await evaluate('new URL(location.href).searchParams.has("image")'),false);
  await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:true});
  assert.equal(await evaluate('document.documentElement.scrollWidth<=window.innerWidth'),true);
  assert.equal(await evaluate('getComputedStyle(document.querySelector("#gallery")).gridTemplateColumns.split(" ").length'),2);
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".tile img")).objectFit'),"contain");
  // Narrow windows retain visible titles even with a fine pointer.
  await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:false});
  await send("Emulation.setTouchEmulationEnabled",{enabled:false});
  const narrow=await evaluate('(()=>{const c=getComputedStyle(document.querySelector(".tile-caption"));return {opacity:c.opacity,position:c.position}})()');
  assert.deepEqual(narrow,{opacity:"1",position:"static"});
  await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await send("Emulation.setTouchEmulationEnabled",{enabled:true,maxTouchPoints:1});
  await waitFor(async()=>await evaluate('matchMedia("(hover: none), (pointer: coarse)").matches'),"touch media");
  const touchTile=await evaluate('(()=>{const c=getComputedStyle(document.querySelector(".tile-caption")),m=document.querySelector(".tile-media").getBoundingClientRect();return {opacity:c.opacity,position:c.position,width:m.width,height:m.height};})()');
  assert.equal(touchTile.opacity,"1");assert.equal(touchTile.position,"static");
  assert.ok(Math.abs(touchTile.width-touchTile.height)<2,"Thumbnail frame remains square");
  for(const theme of ["light","dark"]){
    await evaluate(`document.documentElement.dataset.theme=${JSON.stringify(theme)}`);
    const multi=await evaluate('(()=>{const bar=document.querySelector(".collection-bar"),picker=document.querySelector("#collection-picker"),sort=document.querySelector(".sort-picker");return {pickerHidden:picker.hidden,bar:getComputedStyle(bar).display,pickerWidth:picker.getBoundingClientRect().width,sortWidth:sort.getBoundingClientRect().width,stacked:picker.getBoundingClientRect().top<sort.getBoundingClientRect().top,overflow:document.documentElement.scrollWidth>innerWidth};})()');
    assert.equal(multi.pickerHidden,false,theme+" multiple collections show picker");
    assert.equal(multi.bar,"grid",theme+" multiple collections stack controls");
    assert.equal(multi.stacked,true,theme+" picker is above sort");
    assert.equal(multi.pickerWidth,multi.sortWidth,theme+" stacked controls use equal width");
    assert.equal(multi.overflow,false,theme+" multiple collections do not overflow");
  }
  // A single collection needs no selector, while sorting and filters stay available.
  singleCollection=true;
  await send("Emulation.setTouchEmulationEnabled",{enabled:false});
  await send("Page.navigate",{url:base});
  await waitFor(async()=>{try{return await evaluate('document.querySelector("#collection-picker")?.hidden && document.querySelectorAll(".tile").length===2');}catch{return false;}},"single collection");
  for(const width of [390,768,1440]){
    await send("Emulation.setDeviceMetricsOverride",{width,height:844,deviceScaleFactor:1,mobile:false});
    const layout=await evaluate(`(()=>{const picker=document.querySelector("#collection-picker"),
      tile=document.querySelector(".tile"),sort=document.querySelector("#sort"),filter=document.querySelector(".filter-details summary");
      return {pickerHidden:picker.hidden,pickerDisplay:getComputedStyle(picker).display,
        tileTop:tile.getBoundingClientRect().top,sortVisible:sort.getBoundingClientRect().height>0,
        filterVisible:filter.getBoundingClientRect().height>0,overflow:document.documentElement.scrollWidth>innerWidth};})()`);
    assert.equal(layout.pickerHidden,true);assert.equal(layout.pickerDisplay,"none");
    assert.equal(layout.sortVisible,true);assert.equal(layout.filterVisible,true);assert.equal(layout.overflow,false);
    if(width===390){
      assert.notEqual(await evaluate('getComputedStyle(document.querySelector(".collection-bar")).display'),"grid","Single collection keeps the compact control row");
      for(const theme of ["light","dark"]){
        await evaluate(`document.documentElement.dataset.theme=${JSON.stringify(theme)}`);
        const single=await evaluate('(()=>({tileTop:document.querySelector(".tile").getBoundingClientRect().top,overflow:document.documentElement.scrollWidth>innerWidth,bar:getComputedStyle(document.querySelector(".collection-bar")).display}))()');
        assert.equal(single.bar,"flex",theme+" single collection keeps compact controls");
        assert.equal(single.overflow,false,theme+" single collection does not overflow");
        assert.ok(single.tileTop<400,theme+" first thumbnail remains above 400px: "+single.tileTop);
      }
      t.diagnostic("First thumbnail top at 390px: "+layout.tileTop+"px");
      // The shared header (brand/theme/menu row) plus breadcrumbs add ~33px
      // above the old compact header; 400px still keeps the first thumbnail
      // well within the first 844px mobile viewport without scrolling.
      assert.ok(layout.tileTop<400,"First thumbnail should appear early on mobile: "+layout.tileTop);
    }
  }
  assert.ok(requests.every(url=>url.startsWith("/archive/")||url.startsWith("/fonts/")||url.startsWith("/shared/")||url==="/favicon.ico"),
    "Only same-site resources are requested: " + requests.filter(url=>!(url.startsWith("/archive/")||url.startsWith("/fonts/")||url.startsWith("/shared/")||url==="/favicon.ico")).join(", "));
});
