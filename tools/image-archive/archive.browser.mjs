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



test("hosted gallery displays local site assets and filters source-only records", {timeout:60000},async t=>{
  const executable=await findChromium();
  const profile=await mkdtemp(path.join(os.tmpdir(),"eigetsu-archive-test-"));
  const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aXcAAAAASUVORK5CYII=","base64");
  const sha256=createHash("sha256").update(png).digest("hex");
  const catalog={version:1,title:"Fixture collection",sourcePage:"https://example.com/page",items:[
    {sha256,filename:"fixture.png",name:"Fixture",category:"Illustration",character:"",
      size:png.length,hostedPath:"media/fixture.png"},
    {sha256:"0".repeat(64),filename:"other.png",name:"Other",category:"Illustration",character:"",
      size:100}
  ]};
  const allowed=new Set(["index.html","archive.css","archive.js","archive-core.js"]);
  const requests=[];
  const server=createServer(async(req,res)=>{
    const name=new URL(req.url,"http://127.0.0.1").pathname;requests.push(name);
    if(name==="/archive/catalog.json"){res.writeHead(200,{"Content-Type":"application/json"}).end(JSON.stringify(catalog));return;}
    if(name==="/archive/media/fixture.png"){res.writeHead(200,{"Content-Type":"image/png"}).end(png);return;}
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
  browser=spawn(executable,["--headless=new","--no-first-run","--no-default-browser-check",
    "--disable-extensions","--disable-background-networking","--disable-component-update",
    "--remote-debugging-address=127.0.0.1","--remote-debugging-port=0","--user-data-dir="+profile,"about:blank"],
    {stdio:["ignore","ignore","pipe"],windowsHide:true});
  browser.stderr.on("data",b=>{stderr=(stderr+b.toString()).slice(-2000);});
  browser.on("error",e=>{spawnError=e;});
  exited=new Promise(resolve=>{browser.once("exit",resolve);browser.once("error",resolve);});
  const endpoint=await waitFor(async()=>{
    if(spawnError)throw spawnError;
    if(browser.exitCode!==null||browser.signalCode!==null)throw new Error("Browser exited: "+stderr);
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
  await waitFor(async()=>{try{return await evaluate('document.querySelectorAll(".card").length===2');}catch{return false;}},"catalog");
  await waitFor(async()=>await evaluate('document.querySelector(".card img")?.naturalWidth===1'),"hosted image");
  assert.equal(await evaluate('document.querySelectorAll(".card img").length'),1);
  assert.match(await evaluate('document.querySelector("#count").textContent'),/1 hosted images/);
  await evaluate('document.querySelector(".card button").click()');
  assert.equal(await evaluate('document.querySelector("#preview").open'),true);
  await evaluate('document.querySelector("#close-preview").click();document.querySelector("#hosted-only").click()');
  assert.equal(await evaluate('document.querySelectorAll(".card").length'),1);
  await evaluate('document.querySelector("#search").value="missing";document.querySelector("#search").dispatchEvent(new Event("input"))');
  assert.equal(await evaluate('document.querySelector("#empty").hidden'),false);
  assert.ok(requests.every(url=>url.startsWith("/archive/")||url.startsWith("/fonts/")||url==="/favicon.ico"),
    "Only same-site resources are requested.");
});
