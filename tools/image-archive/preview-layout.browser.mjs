// SPDX-License-Identifier: GPL-3.0-only
// Optional Chromium layout regression. Run with Node 22+ and set CHROMIUM_PATH
// to a Chrome, Edge, or Chromium executable if it is not in a standard location.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createHash} from "node:crypto";
import {access,mkdtemp,readFile,realpath,rm} from "node:fs/promises";
import {createServer} from "node:http";
import os from "node:os";
import path from "node:path";
import {deflateSync} from "node:zlib";

if(typeof WebSocket!=="function")throw new Error("Node 22+ is required for this browser test.");
const candidates=[process.env.CHROMIUM_PATH,
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "/usr/bin/chromium","/usr/bin/google-chrome"].filter(Boolean);
let browserPath;
for(const candidate of candidates){try{await access(candidate);browserPath=candidate;break;}catch{}}
if(!browserPath)throw new Error("Set CHROMIUM_PATH to a Chromium-based browser executable.");

// Small synthetic PNGs with different aspect ratios, created entirely in memory.
function crc32(bytes){
  let crc=0xffffffff;
  for(const b of bytes){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
  return (crc^0xffffffff)>>>0;
}
function chunk(type,data){
  const tag=Buffer.from(type),body=Buffer.concat([tag,data]),out=Buffer.alloc(data.length+12);
  out.writeUInt32BE(data.length);body.copy(out,4);out.writeUInt32BE(crc32(body),out.length-4);return out;
}
function png(width,height,color){
  const header=Buffer.alloc(13);header.writeUInt32BE(width,0);header.writeUInt32BE(height,4);
  header[8]=8;header[9]=2;
  const rows=Buffer.alloc(height*(1+width*3));
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const p=y*(1+width*3)+1+x*3;rows[p]=color;rows[p+1]=x%256;rows[p+2]=y%256;
  }
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk("IHDR",header),
    chunk("IDAT",deflateSync(rows)),chunk("IEND",Buffer.alloc(0))]);
}
const fixtures=[png(1400,1000,80),png(240,800,140),png(500,500,200)];
const items=fixtures.map((bytes,i)=>({name:["Wide","Tall","Square"][i],filename:i+".png",
  category:"Art",character:"",size:bytes.length,sha256:createHash("sha256").update(bytes).digest("hex"),
  hostedPath:"media/"+i+".png"}));
// The synthetic square stands in for a reviewed panel identity in this UI fixture.
items[2].sha256="5f25c185a173ddfaff8cbc8c425fce5319c8d47d15484108bfd57650c1b89d70";
items.push({name:"Unavailable",filename:"3.png",category:"Art",character:"",size:1,
  sha256:"a".repeat(64),hostedPath:"media/3.png"});
const files=new Map([
  ["/archive/",["text/html","index.html"]],
  ["/archive/archive.css",["text/css","archive.css"]],
  ["/archive/archive.js",["text/javascript","archive.js"]],
  ["/archive/archive-core.js",["text/javascript","archive-core.js"]]
]);
const server=createServer(async(req,res)=>{
  try{
    const pathname=new URL(req.url,"http://localhost").pathname;
    if(pathname==="/archive/collections.json"){
      res.setHeader("Content-Type","application/json");
      return res.end(JSON.stringify({version:1,collections:[{id:"fixture",title:"Fixture",catalog:"catalog.json"}]}));
    }
    if(pathname==="/archive/catalog.json"){
      res.setHeader("Content-Type","application/json");
      return res.end(JSON.stringify({version:1,title:"Fixture",sourcePage:"https://example.com/",items}));
    }
    const match=pathname.match(/^\/archive\/media\/(\d+)\.png$/);
    if(match&&fixtures[Number(match[1])]){
      if(match[1]==="1")await new Promise(resolve=>setTimeout(resolve,350));
      res.setHeader("Content-Type","image/png");return res.end(fixtures[Number(match[1])]);
    }
    const entry=files.get(pathname);
    if(!entry){res.writeHead(404);return res.end();}
    res.setHeader("Content-Type",entry[0]);
    res.end(await readFile(new URL("../../website/archive/"+entry[1],import.meta.url)));
  }catch{res.writeHead(500);res.end();}
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const base="http://127.0.0.1:"+server.address().port+"/archive/";
const profile=await mkdtemp(path.join(os.tmpdir(),"eigetsu-preview-browser-"));
let browser,ws;
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function waitFor(fn,description){
  const end=Date.now()+15000;
  while(Date.now()<end){try{const value=await fn();if(value)return value;}catch{}await delay(80);}
  throw new Error("Timed out waiting for "+description);
}
try{
  browser=spawn(browserPath,["--headless=new","--disable-gpu","--no-first-run","--no-default-browser-check",
    "--disable-extensions","--disable-background-networking","--remote-debugging-port=0","--user-data-dir="+profile,"about:blank"],
    {windowsHide:true,stdio:"ignore"});
  let spawnError;
  browser.on("error",e=>{spawnError=e;});
  const port=await waitFor(async()=>{
    if(spawnError)throw spawnError;
    const portFile=await readFile(path.join(profile,"DevToolsActivePort"),"utf8");
    return Number(portFile.split("\n")[0]);
  },"browser debugging port");
  const target=await (await fetch("http://127.0.0.1:"+port+"/json/new?about:blank",{method:"PUT"})).json();
  ws=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{ws.addEventListener("open",resolve,{once:true});ws.addEventListener("error",reject,{once:true});});
  let id=0;const pending=new Map();
  ws.addEventListener("message",event=>{
    const m=JSON.parse(event.data);if(!m.id)return;
    const p=pending.get(m.id);if(!p)return;pending.delete(m.id);
    if(m.error)p.reject(new Error(m.error.message));else p.resolve(m.result);
  });
  function call(method,params={}){
    const n=++id;
    return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{pending.delete(n);reject(new Error("CDP timeout: "+method));},5000);pending.set(n,{resolve:v=>{clearTimeout(timer);resolve(v);},reject:e=>{clearTimeout(timer);reject(e);}});ws.send(JSON.stringify({id:n,method,params}));});
  }
  async function evaluate(expression){
    const r=await call("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
    if(r.exceptionDetails)throw new Error(r.exceptionDetails.text);
    return r.result.value;
  }
  async function key(key,code){
    const windowsVirtualKeyCode={Escape:27,ArrowLeft:37,ArrowRight:39}[key];
    await call("Input.dispatchKeyEvent",{type:"keyDown",key,code,windowsVirtualKeyCode});
    await call("Input.dispatchKeyEvent",{type:"keyUp",key,code,windowsVirtualKeyCode});
  }
  const rects=()=>evaluate(`Object.fromEntries(["previous","next","close-preview"].map(id=>{
    const r=document.getElementById(id).getBoundingClientRect();return [id,[r.x,r.y,r.width,r.height].map(v=>Math.round(v*10)/10)];
  }))`);
  const loaded=()=>waitFor(()=>evaluate('!document.getElementById("preview-viewport").hidden'),"image load");
  await call("Page.enable");await call("Runtime.enable");
  for(const [width,height] of [[256,360],[320,400],[390,844],[768,1024],[1440,900]]){
    await call("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:false});
    await call("Page.navigate",{url:base});
    await waitFor(()=>evaluate('document.querySelectorAll(".tile").length===4'),"gallery");
    assert.equal(await evaluate('document.getElementById("portrait-previews").checked'),false);
    await evaluate('document.querySelector(".filter-details").open=true;document.getElementById("portrait-previews").click()');
    assert.equal(await evaluate(`(()=>{const media=document.querySelector(".portrait-candidate .tile-media").getBoundingClientRect();
      return media.height>media.width&&document.querySelectorAll(".portrait-candidate").length===1;})()`),true,"curated crop");
    await evaluate('document.querySelector(".portrait-candidate").click()');await loaded();
    assert.equal(await evaluate('document.getElementById("preview-image").naturalWidth'),500,"full original in preview");
    await key("Escape","Escape");
    await waitFor(()=>evaluate('!document.getElementById("preview").open'),"close crop preview");
    await evaluate('document.getElementById("portrait-previews").click();document.querySelector(".filter-details").open=false');
    await evaluate('document.querySelector(".tile").focus();document.querySelector(".tile").click()');
    await loaded();
    const first=await rects();
    assert.equal(first.previous[2],first.next[2],width+" navigation widths differ");
    assert.ok(first.previous[3]>=44&&first.next[3]>=44&&first["close-preview"][2]>=44&&first["close-preview"][3]>=44,width+" hit targets");
    assert.ok(first.previous[0]>=0&&first["close-preview"][0]+first["close-preview"][2]<=width,width+" controls fit");
    assert.equal(await evaluate('document.querySelector(".preview-actions").contains(document.getElementById("copy-preview"))'),true);
    await evaluate('document.getElementById("zoom-preview").click()');
    assert.equal(await evaluate('document.activeElement.id'),"preview-viewport");
    assert.equal(await evaluate(`(()=>{const v=document.getElementById("preview-viewport"),d=document.getElementById("preview");return v.scrollWidth>v.clientWidth&&v.scrollHeight>v.clientHeight&&getComputedStyle(d).overflowY==="hidden";})()`),true,"one scroll surface");
    await evaluate('document.getElementById("preview-viewport").scrollLeft=0;document.getElementById("preview-viewport").scrollTop=0');
    await key("ArrowRight","ArrowRight");
    await waitFor(()=>evaluate('document.getElementById("preview-viewport").scrollLeft>0'),"keyboard pan");
    await evaluate('document.getElementById("fit-preview").focus();document.getElementById("fit-preview").click()');
    assert.equal(await evaluate('document.activeElement.id'),"zoom-preview");
    assert.deepEqual(await rects(),first,width+" controls moved after fit");
    await evaluate('document.getElementById("next").focus();document.getElementById("next").click()');
    await waitFor(()=>evaluate('!document.getElementById("preview-state").hidden'),"loading state");
    assert.deepEqual(await rects(),first,width+" controls moved while loading");
    await loaded();
    assert.deepEqual(await rects(),first,width+" controls moved for portrait");
    await key("ArrowRight","ArrowRight");await loaded();
    assert.deepEqual(await rects(),first,width+" controls moved for square");
    assert.equal(await evaluate('document.activeElement.id'),"next");
    await key("ArrowRight","ArrowRight");
    await waitFor(()=>evaluate('!document.getElementById("retry-preview").hidden'),"error state");
    assert.deepEqual(await rects(),first,width+" controls moved on error");
    await key("Escape","Escape");
    await waitFor(()=>evaluate('!document.getElementById("preview").open'),"dialog close");
    assert.equal(await evaluate('document.activeElement.className'),"tile");
    console.log(width+"x"+height+": stable controls, zoom pan/fit, load/error, keyboard and focus passed");
  }
}finally{
  if(ws?.readyState===1){ws.send(JSON.stringify({id:999999,method:"Browser.close"}));await delay(300);}
  ws?.close();browser?.kill();server.close();server.closeAllConnections();
  if(browser&&browser.exitCode===null)await Promise.race([new Promise(resolve=>browser.once("exit",resolve)),delay(1500)]);
  const resolved=await realpath(profile),temp=await realpath(os.tmpdir());
  if(path.dirname(resolved)!==temp||!path.basename(resolved).startsWith("eigetsu-preview-browser-"))
    throw new Error("Refusing to remove unexpected browser profile.");
  await rm(resolved,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(()=>{});
}
