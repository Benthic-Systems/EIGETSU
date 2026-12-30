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
const mime={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".json":"application/json",".svg":"image/svg+xml",".ttf":"font/ttf",".woff2":"font/woff2",".txt":"text/plain; charset=utf-8",".zip":"application/zip"};

test("movie contact sheet survives favorite rerender and opens the local movie in the same tab", {timeout:120000}, async t => {
  const profile=await mkdtemp(path.join(os.tmpdir(),"eigetsu-mcs-open-"));
  const server=createServer(async(req,res)=>{
    const pathname=decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname);
    const file=path.resolve(website,"."+pathname);
    if(!file.startsWith(website+path.sep)){res.writeHead(403).end();return;}
    try{const data=await readFile(file);res.writeHead(200,{"Content-Type":mime[path.extname(file)]||"application/octet-stream","Cache-Control":"no-store"}).end(data);}
    catch{res.writeHead(404).end();}
  });
  let cdp,launched;
  t.after(async()=>{
    if(cdp){try{await cdp.call("Browser.close");}catch{}cdp.close();}
    if(launched?.browser&&launched.browser.exitCode===null&&launched.browser.signalCode===null)launched.browser.kill();
    if(launched)await Promise.race([launched.exited,new Promise(r=>setTimeout(r,3000))]);
    server.closeAllConnections();await new Promise(r=>server.close(r));
    const actual=await realpath(profile),parent=await realpath(os.tmpdir());
    if(path.dirname(actual)!==parent||!path.basename(actual).startsWith("eigetsu-mcs-open-"))throw Error("Unexpected profile");
    await rm(actual,{recursive:true,force:true,maxRetries:6,retryDelay:200});
  });
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  launched=await launchChromium(await findChromium(),profile);
  cdp=await connectCDP(launched.endpoint);
  const targetsBefore=(await cdp.call("Target.getTargets")).targetInfos.filter(i=>i.type==="page").length;
  const {targetId}=await cdp.call("Target.createTarget",{url:"about:blank"});
  const {sessionId}=await cdp.call("Target.attachToTarget",{targetId,flatten:true});
  const send=(method,params={})=>cdp.call(method,params,sessionId);
  const evaluate=async expression=>{const r=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true,userGesture:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
  await send("Page.enable");await send("Runtime.enable");
  await send("Page.navigate",{url:"http://127.0.0.1:"+server.address().port+"/viewer/index.html"});
  await waitFor(async()=>{try{return await evaluate('!!document.querySelector("#folder-choose")&&document.querySelector("#folder-remember")&&!document.querySelector("#folder-remember").disabled');}catch{return false;}},"viewer ready");

  // Synthetic local movie fixtures (no real game media). Generated in-browser.
  await evaluate(`(async()=>{
    const make=async(name)=>{
      const c=document.createElement("canvas");c.width=64;c.height=48;
      const ctx=c.getContext("2d"),stream=c.captureStream(15);
      const rec=new MediaRecorder(stream,{mimeType:"video/webm"}),chunks=[];
      rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
      const done=new Promise(r=>rec.onstop=r);
      rec.start();
      const start=performance.now();
      while(performance.now()-start<700){ctx.fillStyle=((performance.now()-start)%200<100)?"#445":"#223";ctx.fillRect(0,0,64,48);await new Promise(r=>setTimeout(r,16));}
      rec.stop();await done;stream.getTracks().forEach(t=>t.stop());
      return new File(chunks,name,{type:"video/webm"});
    };
    const dt=new DataTransfer();
    // Synthetic local recordings warm up the browser recorder before the target fixture; no game media is used.
    dt.items.add(await make("warmup.bin"));
    dt.items.add(await make("abcd9999.bin"));
    const input=document.querySelector("#folder-input");input.files=dt.files;input.dispatchEvent(new Event("change",{bubbles:true}));
  })()`);
  try{await waitFor(()=>evaluate('document.querySelector("#folder-panel")?.dataset.connected==="true"&&document.querySelectorAll("#library-list .asset-row-wrap").length>=1'),"synthetic movie indexed and listed");}catch(error){const state=await evaluate('JSON.stringify({panel:document.querySelector("#folder-panel")?.dataset.connected,status:document.querySelector("#folder-status")?.textContent,view:document.querySelector(".workspace")?.dataset.libraryView,rows:[...document.querySelectorAll("#library-list .asset-row-wrap")].map(x=>x.textContent.slice(0,120)),all:[...document.querySelectorAll("#library-list>*")].map(x=>x.className+":"+(x.textContent||"").slice(0,80)),movies:document.querySelector("#folder-category-movie-count")?.textContent})');throw Error(error.message+"; state="+state);}

  // Serialize Generate/Open while the exact-identity pool includes an unreadable same-name candidate.
  const serialized = await evaluate(`(async()=>{
    const {createMovieContactSheets}=await import("./movie-contact-sheets.js");
    const root=document.createElement("div");document.body.append(root);
    const entry={fileId:"0abc1234",name:"0abc1234.bin"};
    const unreadable={fileId:"other",name:"0abc1234.bin",path:"nested/0abc1234.bin"};
    const identity={fileId:entry.fileId,filename:entry.name,sha256:"a".repeat(64)};
    let reads=0,active=0,maxActive=0;
    const widget=createMovieContactSheets({root,entries:[entry],identityEntries:[entry,unreadable],identityFor:()=>identity,
      read:async candidate=>{reads++;active++;maxActive=Math.max(maxActive,active);await new Promise(resolve=>setTimeout(resolve,35));active--;if(candidate===unreadable)throw Error("synthetic unreadable candidate");return new Uint8Array([1,2,3]);},
      hash:async()=>identity.sha256,getFile:async()=>new File([new Uint8Array([1])],entry.name,{type:"video/webm"})});
    const actions=root.querySelectorAll(".movie-contact-actions button"),generate=actions[0],open=actions[1];
    generate.click();await new Promise(resolve=>setTimeout(resolve,0));const busyDuringGenerate={generate:generate.disabled,open:open.disabled};open.click();open.click();
    await new Promise(resolve=>setTimeout(resolve,100));const afterGenerate={generate:generate.disabled,open:open.disabled,status:root.querySelector(".movie-contact-row-status").textContent};
    open.click();await new Promise(resolve=>setTimeout(resolve,0));const busyDuringOpen={generate:generate.disabled,open:open.disabled};open.click();
    await new Promise(resolve=>setTimeout(resolve,100));const afterOpen={generate:generate.disabled,open:open.disabled,status:root.querySelector(".movie-contact-row-status").textContent};
    widget.destroy();root.remove();return {reads,maxActive,busyDuringGenerate,afterGenerate,busyDuringOpen,afterOpen};
  })()`);
  assert.equal(serialized.maxActive,1,"same-card identity reads never overlap");
  assert.equal(serialized.reads,4,"second click during each active operation does not start a duplicate read");
  assert.deepEqual(serialized.busyDuringGenerate,{generate:true,open:true});
  assert.deepEqual(serialized.busyDuringOpen,{generate:true,open:true});
  assert.equal(serialized.afterGenerate.generate,false);assert.equal(serialized.afterGenerate.open,false);
  assert.equal(serialized.afterOpen.generate,false);assert.equal(serialized.afterOpen.open,false);
  assert.match(serialized.afterGenerate.status,/Exact identity was not verified/);
  assert.match(serialized.afterOpen.status,/Exact identity was not verified/);

  // Ensure folder tab is active; movie previews start from a movie's own card.
  await evaluate('document.querySelector("#folder-tab").click();true');
  await waitFor(()=>evaluate('document.querySelector(".workspace").dataset.libraryView==="folder"'),"folder tab active");
  assert.equal(await evaluate('document.querySelectorAll("#movie-contact-disclosure").length'),0,"movie inventory is not separate from the browser");
  assert.equal(await evaluate('document.querySelectorAll("#library-list .movie-contact-row").length'),0,"movie frames are not generated eagerly");
  await evaluate(`(()=>{const wrap=[...document.querySelectorAll("#library-list .asset-row-wrap")].find(x=>/abcd9999/i.test(x.querySelector(".asset-row")?.textContent||""));wrap?.querySelector(".movie-inline-show")?.click();return !!wrap;})()`);
  await waitFor(()=>evaluate('document.querySelectorAll("#library-list .movie-contact-row").length>=1'),"inline movie card mounted");

  // A synthetic local movie can be sampled, survive a favorite rerender,
  // and then open in the actual movie preview in this same tab.
  await evaluate(`(()=>{const wrap=[...document.querySelectorAll("#library-list .asset-row-wrap")].find(x=>/abcd9999/i.test(x.querySelector(".asset-row")?.textContent||""));wrap?.querySelector(".movie-inline-show")?.click();return !!wrap;})()`);
  await waitFor(()=>evaluate('([...document.querySelectorAll("#library-list .movie-contact-row")].some(r=>/abcd9999/i.test(r.textContent)&&/Local preview ready/.test(r.textContent)))'),"generic local movie frames ready");
  const ready=await evaluate(`(()=>{const row=[...document.querySelectorAll('#library-list .movie-contact-row')].find(r=>/abcd9999/i.test(r.textContent));return {src:row.querySelector('.movie-contact-sheet')?.getAttribute('src'),hidden:row.querySelector('.movie-contact-sheet')?.hidden};})()`);
  assert.ok(ready.src);assert.equal(ready.hidden,false);
  await evaluate(`(()=>{document.querySelector('#library-list .asset-row-wrap[data-favorite-row] .fav-toggle').click();return true;})()`);
  await waitFor(()=>evaluate('([...document.querySelectorAll("#library-list .movie-contact-row")].some(r=>/abcd9999/i.test(r.textContent)&&r.querySelector(".movie-contact-sheet")?.getAttribute("src")))'),"ready movie card survives favorite rerender");
  const retained=await evaluate(`(()=>{const row=[...document.querySelectorAll('#library-list .movie-contact-row')].find(r=>/abcd9999/i.test(r.textContent));return {src:row.querySelector('.movie-contact-sheet')?.getAttribute('src'),hidden:row.querySelector('.movie-contact-sheet')?.hidden};})()`);
  assert.deepEqual(retained,ready,"same-identity favorites rerender preserves the ready sheet URL and image");
  await evaluate(`(()=>{const row=[...document.querySelectorAll('#library-list .movie-contact-row')].find(r=>/abcd9999/i.test(r.textContent));row.querySelectorAll('button')[1].click();return true;})()`);
  await waitFor(()=>evaluate('document.querySelector(".workspace").dataset.libraryView==="files"&&document.querySelector("#asset-title").textContent==="abcd9999.bin"'),"Open in viewer opens the local movie preview");
  assert.equal(await evaluate('document.querySelector("#files-tab").getAttribute("aria-pressed")'),"true");
  const targetsAfter=(await cdp.call("Target.getTargets")).targetInfos.filter(i=>i.type==="page").length;
  assert.equal(targetsAfter, targetsBefore + 1, "Open in viewer must keep the same browser tab");
});
