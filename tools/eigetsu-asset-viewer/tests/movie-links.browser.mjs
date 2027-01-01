// SPDX-License-Identifier: GPL-3.0-only
// Uses only a generated silent video in a temporary browser profile.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile,mkdtemp,realpath,rm,mkdir,writeFile} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {connectCDP,findChromium,launchChromium,waitFor} from "../tools/browser-harness.mjs";
import {browserAssets} from "../tools/modules.mjs";

// One synthetic gray second, encoded as VP8. A fixed fixture keeps this
// persistence test independent of the headless recorder's frame timing.
// ffmpeg -f lavfi -i color=c=gray:s=64x48:r=4:d=1 -an -c:v libvpx
//        -map_metadata -1 -fflags +bitexact -flags:v +bitexact fixture.webm
const SILENT_WEBM=[
  "GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAIFEU2bdLpNu4tTq4QVSalmU6yBoU27i1Or",
  "hBZUrmtTrIHGTbuMU6uEElTDZ1OsggEiTbuMU6uEHFO7a1OsggHv7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
  "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmoCrX",
  "sYMPQkBNgIRMYXZmV0GETGF2ZkSJiECPQAAAAAAAFlSua9euAQAAAAAAAE7XgQFzxYgAAAAAAAAAAZyBACK1nIN1bmSIgQCG",
  "hVZfVlA4g4EBI+ODhA7msoDgkLCBQLqBMJqBAlWwhFW5gQFV7oEA7AEAAAAAAAACAAASVMNn0HNzzWPAi2PFiAAAAAAAAAAB",
  "Z8iYRaOHRU5DT0RFUkSHi0xhdmMgbGlidnB4Z8ihRaOIRFVSQVRJT05Eh5MwMDowMDowMS4wMDAwMDAwMDAAH0O2dfPngQCj",
  "poEAAICwAgCdASpAADAAAEcIhYWIhYSIAgIABo5iE2eZjy8A/mgAo5aBAPoA0QEABRCsABgAGFgv9AAIjAAAo5aBAfQA0QEA",
  "BRCsABgAGFgv9AAIjAAAo5aBAu4A0QEABRCsABgAGFgv9AAIjAAAHFO7a5G7j7OBALeK94EB8YIBd/CBAw=="
].join("");

test("local movie bookmark: choose, link, reload, open, reject stale and clear",{timeout:120000},async t=>{
  const profile=await mkdtemp(path.join(os.tmpdir(),"eigetsu-movie-link-"));
  const server=createServer(async(req,res)=>{
    const name=new URL(req.url,"http://localhost").pathname.slice(1)||"index.html";
    if(req.method!=="GET"||!browserAssets.has(name)){res.writeHead(404).end();return;}
    try{
      let bytes;
      if(name.startsWith("fonts/")){
        try{bytes=await readFile(new URL("../"+name,import.meta.url));}
        catch{bytes=await readFile(new URL("../../../website/"+name,import.meta.url));}
      }else if(name.startsWith("shared/"))bytes=await readFile(new URL("../../../website/"+name,import.meta.url));
      else bytes=await readFile(new URL("../src/"+name,import.meta.url));
      res.writeHead(200,{"Content-Type":browserAssets.get(name)}).end(bytes);
    }catch{res.writeHead(500).end();}
  });
  let cdp,launched;
  t.after(async()=>{
    if(cdp){try{await cdp.call("Browser.close");}catch{}cdp.close();}
    if(launched?.browser&&launched.browser.exitCode===null)launched.browser.kill();
    if(launched)await Promise.race([launched.exited,new Promise(r=>setTimeout(r,3000))]);
    server.closeAllConnections();await new Promise(r=>server.close(r));
    const actual=await realpath(profile);
    if(path.dirname(actual)!==await realpath(os.tmpdir())||!path.basename(actual).startsWith("eigetsu-movie-link-"))
      throw Error("Unexpected profile");
    await rm(actual,{recursive:true,force:true,maxRetries:6,retryDelay:200});
  });
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  launched=await launchChromium(await findChromium(),profile);
  cdp=await connectCDP(launched.endpoint);
  const {targetId}=await cdp.call("Target.createTarget",{url:"about:blank"});
  const {sessionId}=await cdp.call("Target.attachToTarget",{targetId,flatten:true});
  const send=(method,params={})=>cdp.call(method,params,sessionId);
  const evaluate=async expression=>{
    const r=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true,userGesture:true});
    if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);
    return r.result.value;
  };
  const wait=async(expression,label)=>waitFor(async()=>{try{return await evaluate(expression);}catch{return false;}},label)
    .catch(async error=>{throw Error(error.message+" Browser state: "+JSON.stringify(await evaluate(
      `(() => {
        const v=document.querySelector("#movie-video");
        return {errors:window.testErrors,message:document.querySelector("#catalog-message")?.textContent,
          button:document.querySelector("#catalog-open")?.textContent,workspace:document.querySelector(".workspace")?.dataset.libraryView,
          title:document.querySelector("#asset-title")?.textContent,note:document.querySelector("#movie-note")?.textContent,
          video:v&&{hidden:v.hidden,hasSource:!!v.getAttribute("src"),ready:v.readyState,network:v.networkState,error:v.error?.code}};
      })()`)));});
  const click=async id=>evaluate("document.getElementById("+JSON.stringify(id)+").click();true");
  const catalog=async()=>{
    await click("catalog-tab");
    await wait('[...document.querySelectorAll("#library-list button")].some(b=>b.textContent.includes("A Wish"))',"catalog row")
      .catch(async error=>{throw Error(error.message+" "+JSON.stringify(await evaluate('({list:document.querySelector("#library-list").textContent.slice(0,1000), search:document.querySelector("#search").value, status:document.querySelector("#catalog-tab").getAttribute("aria-pressed")})')));});
    await evaluate('[...document.querySelectorAll("#library-list button")].find(b=>b.textContent.includes("A Wish")).click();true');
  };
  const screenshot=async name=>{
    if(!process.env.EIGETSU_MOVIE_EVIDENCE_DIR)return;
    await evaluate(`(async()=>{
      document.querySelector("#catalog-open").scrollIntoView({block:"center"});
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return true;
    })()`);
    const dir=process.env.EIGETSU_MOVIE_EVIDENCE_DIR;
    await mkdir(dir,{recursive:true});
    const {data}=await send("Page.captureScreenshot",{format:"png"});
    await writeFile(path.join(dir,name+".png"),Buffer.from(data,"base64"));
  };
  await send("Page.enable");await send("Runtime.enable");
  await send("Page.addScriptToEvaluateOnNewDocument",{source:`
    window.testErrors=[];
    window.addEventListener("error",e=>window.testErrors.push(e.message||String(e.target?.src)));
    window.addEventListener("unhandledrejection",e=>window.testErrors.push(String(e.reason)));
  `});
  await send("Emulation.setDeviceMetricsOverride",{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  const url="http://127.0.0.1:"+server.address().port+"/";
  await send("Page.navigate",{url});
  await wait('!!document.querySelector("#catalog-tab") && !document.querySelector("#open").disabled',"viewer");
  await wait('document.querySelector("#library-list").textContent.length>0',"initialized viewer");
  await evaluate(`(async()=>{
    const bytes=Uint8Array.from(atob(${JSON.stringify(SILENT_WEBM)}),c=>c.charCodeAt(0));
    const root=await navigator.storage.getDirectory();
    const handle=await root.getFileHandle("synthetic.webm",{create:true});
    const writer=await handle.createWritable();await writer.write(bytes);await writer.close();
    window.showOpenFilePicker=async()=>[handle];return true;
  })()`);
  await catalog();
  assert.equal(await evaluate('document.querySelector("#catalog-open-title").textContent'),"Open a local movie");
  await click("catalog-open");await wait('document.querySelector("#movie-link-dialog").open',"link dialog");
  await click("movie-link-choose");
  await wait('!document.querySelector("#movie-link-save").disabled',"selected synthetic file");
  await evaluate('document.querySelector("#movie-link-name").value="Synthetic bookmark";true');
  await click("movie-link-save");
  await wait('!document.querySelector("#movie-link-dialog").open && document.querySelector("#catalog-open").textContent==="Open linked movie"',"linked");
  assert.match(await evaluate('document.querySelector("#catalog-status").textContent'),/User-selected.*unverified/);
  await screenshot("linked");
  await evaluate(`(async()=>{
    const root=await navigator.storage.getDirectory();
    const original=await (await root.getFileHandle("synthetic.webm")).getFile();
    const other=await root.getDirectoryHandle("other",{create:true});
    const handle=await other.getFileHandle("synthetic.webm",{create:true});
    const writer=await handle.createWritable();await writer.write(original);await writer.close();
    window.showOpenFilePicker=async()=>[handle];return true;
  })()`);
  await click("catalog-movie-relink");await click("movie-link-choose");
  await wait('document.querySelector("#movie-link-file").textContent.includes("Different file or folder")',"folder mismatch warning");
  assert.equal(await evaluate('document.querySelector("#movie-link-file").classList.contains("px-warn")'),true);
  await click("movie-link-cancel");
  await wait('!document.querySelector("#movie-link-dialog").open',"cancel returns to the existing bookmark");
  await evaluate("window.testNavigationMarker=true");
  await send("Page.navigate",{url});
  await wait('!window.testNavigationMarker && !!window.__EIGETSU_THUMBNAILS__',"reloaded viewer");
  await catalog();
  await wait('document.querySelector("#catalog-open").textContent==="Open linked movie"',"restored bookmark");
  await click("catalog-open");
  await wait('!document.querySelector("#movie-video").hidden && document.querySelector("#movie-video").readyState>=1',"linked video");
  assert.match(await evaluate('document.querySelector("#movie-note").textContent'),/unverified/);
  await catalog();
  await evaluate(`(async()=>{
    const root=await navigator.storage.getDirectory(),handle=await root.getFileHandle("synthetic.webm");
    const file=await handle.getFile(),writer=await handle.createWritable({keepExistingData:true});
    await writer.seek(file.size);await writer.write(new Uint8Array([1,2,3]));await writer.close();return true;
  })()`);
  await click("catalog-open");
  await wait('document.querySelector("#catalog-message").textContent.includes("changed")',"stale identity rejected");
  await screenshot("stale");
  await click("catalog-movie-clear");
  await wait('document.querySelector("#catalog-open").textContent==="Open in viewer"',"cleared");
  await evaluate("window.testNavigationMarker=true");
  await send("Page.navigate",{url});
  await wait('!window.testNavigationMarker && !!window.__EIGETSU_THUMBNAILS__',"second reload");
  await catalog();
  await wait('!document.querySelector("#catalog-open").disabled',"storage ready");
  assert.equal(await evaluate('document.querySelector("#catalog-open").textContent'),"Open in viewer");
  // Exercise the standard input fallback when a browser cannot retain handles.
  await evaluate("window.showOpenFilePicker=undefined;true");
  await send("Page.setInterceptFileChooserDialog",{enabled:true});
  await click("catalog-open");await click("movie-link-choose");
  await evaluate(`(async()=>{
    const root=await navigator.storage.getDirectory(),other=await root.getDirectoryHandle("other");
    const file=await (await other.getFileHandle("synthetic.webm")).getFile();
    const input=document.querySelector("#movie-link-input"),dt=new DataTransfer();
    dt.items.add(file);input.files=dt.files;input.dispatchEvent(new Event("change"));return true;
  })()`);
  await wait('!document.querySelector("#movie-link-save").disabled',"fallback selection");
  await click("movie-link-save");
  await wait('document.querySelector("#catalog-open").textContent==="Open linked movie"',"fallback linked");
  await click("catalog-open");
  await evaluate(`(async()=>{
    const root=await navigator.storage.getDirectory(),other=await root.getDirectoryHandle("other");
    const file=await (await other.getFileHandle("synthetic.webm")).getFile();
    const input=document.querySelector("#movie-link-reopen-input"),dt=new DataTransfer();
    dt.items.add(file);input.files=dt.files;input.dispatchEvent(new Event("change"));return true;
  })()`);
  await wait('!document.querySelector("#movie-video").hidden && document.querySelector("#movie-video").readyState>=1',"fallback reopened");
  await catalog();await click("catalog-movie-clear");
  await wait('document.querySelector("#catalog-open").textContent==="Open in viewer"',"fallback cleared");
  t.diagnostic("Verified selection, approval, persisted reopen, stale rejection and persistent clear using silent synthetic WebM.");
});
