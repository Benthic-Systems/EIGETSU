// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile,mkdtemp,realpath,rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {connectCDP,findChromium,launchChromium,waitFor} from "../tools/browser-harness.mjs";
import {browserAssets} from "../tools/modules.mjs";

function makeManifest({movieSha256, archiveSha256, durationSeconds, cues}) {
  return `export const manifest=Object.freeze(${JSON.stringify({
    movieId:"synthetic",
    movieSha256,
    archiveSha256,
    captionGroup:0,
    language:"en",
    durationSeconds,
    timingEvidence:"Synthetic browser harness fixture; not production metadata",
    uncertaintySeconds:0.06,
    cues
  })});\n`;
}

test("A Wish caption worker resolves synthetic fixtures in browser", {timeout:180000}, async t => {
  const profile=await mkdtemp(path.join(os.tmpdir(),"eigetsu-caption-worker-"));
  let manifestJs = makeManifest({movieSha256:"0".repeat(64), archiveSha256:"0".repeat(64), durationSeconds:1, cues:[]});
  const server=createServer(async(req,res)=>{
    const name=new URL(req.url,"http://localhost").pathname.slice(1)||"index.html";
    if(req.method!=="GET"||!browserAssets.has(name)){res.writeHead(404).end();return;}
    try {
      if(name==="wish-caption-manifest.js"){res.writeHead(200,{"Content-Type":browserAssets.get(name),"Cache-Control":"no-store"}).end(manifestJs);return;}
      let bytes;
      if(name.startsWith("fonts/")){
        try{bytes=await readFile(new URL("../"+name,import.meta.url));}
        catch{bytes=await readFile(new URL("../../../website/"+name,import.meta.url));}
      } else bytes=await readFile(new URL("../src/"+name,import.meta.url));
      res.writeHead(200,{"Content-Type":browserAssets.get(name),"Cache-Control":"no-store"}).end(bytes);
    }catch{res.writeHead(500).end();}
  });
  let cdp,launched;
  t.after(async()=>{
    if(cdp){try{await cdp.call("Browser.close");}catch{}cdp.close();}
    if(launched?.browser && launched.browser.exitCode===null) launched.browser.kill();
    if(launched)await Promise.race([launched.exited,new Promise(r=>setTimeout(r,3000))]);
    server.closeAllConnections();await new Promise(r=>server.close(r));
    const actual=await realpath(profile);
    if(path.dirname(actual)!==await realpath(os.tmpdir())||!path.basename(actual).startsWith("eigetsu-caption-worker-")) throw Error("Unexpected profile");
    await rm(actual,{recursive:true,force:true,maxRetries:6,retryDelay:200});
  });
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  const origin="http://127.0.0.1:"+server.address().port+"/";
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
  await send("Page.enable");await send("Runtime.enable");
  await send("Page.addScriptToEvaluateOnNewDocument",{source:`
    window.__workerCount=0; window.__workerUrls=[];
    const W=window.Worker;
    window.Worker=class extends W{constructor(url,...args){window.__workerCount++;window.__workerUrls.push(String(url));super(url,...args);}}
    window.Worker.prototype=W.prototype;
  `});
  await send("Page.navigate",{url:origin});
  await waitFor(async()=>{try{return await evaluate('document.querySelector("#folder-tab")?.getAttribute("aria-pressed")==="true" && !document.querySelector("#folder-remember")?.disabled');}catch{return false;}},"viewer");

  // Generate synthetic silent WebM + synthetic ARCH in browser, then compute hashes.
  const fixture = await evaluate(`(async()=>{
    function hex(buf){return [...new Uint8Array(buf)].map(x=>x.toString(16).padStart(2,"0")).join("");}
    async function sha256(bytes){return hex(await crypto.subtle.digest("SHA-256", bytes));}
    function b64(bytes){let s=""; const b=new Uint8Array(bytes); for(let i=0;i<b.length;i++) s+=String.fromCharCode(b[i]); return btoa(s);}
    function makeTextTable(strings){
      const enc=new TextEncoder(); const encoded=strings.map(s=>enc.encode(s));
      const count=strings.length; const stringBytes=encoded.reduce((n,b)=>n+b.length+1,0);
      const recordSize=4; const tableBytes=count*recordSize; const total=16+tableBytes+stringBytes;
      const out=new Uint8Array(total); const view=new DataView(out.buffer);
      view.setUint32(0,count,true); view.setUint32(4,stringBytes,true); view.setUint32(8,0,true); view.setUint32(12,0,true);
      let strAt=16+tableBytes;
      for(let i=0;i<count;i++){ const recAt=16+i*recordSize; view.setUint32(recAt,(strAt-recAt)>>>0,true); out.set(encoded[i],strAt); out[strAt+encoded[i].length]=0; strAt+=encoded[i].length+1; }
      return out;
    }
    function makeArch(entries){
      const maxIndex=entries.reduce((m,e)=>Math.max(m,e.index),-1); const count=maxIndex+1;
      const headerSize=0x20; const indexOffset=headerSize+entries.reduce((n,e)=>n+e.bytes.length,0);
      const total=indexOffset+count*32; const out=new Uint8Array(total); const view=new DataView(out.buffer);
      out.set([0x41,0x52,0x43,0x48],0); view.setUint32(4,1,true); view.setUint32(0x14,count,true); view.setUint32(0x18,indexOffset,true);
      let payloadAt=headerSize; const placed=new Map();
      for(const e of entries){ out.set(e.bytes,payloadAt); placed.set(e.index,{offset:payloadAt,size:e.bytes.length}); payloadAt+=e.bytes.length; }
      for(let i=0;i<count;i++){ const at=indexOffset+i*32; const info=placed.get(i)||{offset:headerSize,size:0}; view.setUint32(at,i>>>0,true); view.setUint32(at+16,info.size>>>0,true); view.setUint32(at+24,info.offset>>>0,true); }
      return out;
    }
    // Silent synthetic WebM
    const c=document.createElement("canvas"); c.width=64; c.height=48;
    const ctx=c.getContext("2d"), stream=c.captureStream(15);
    const rec=new MediaRecorder(stream,{mimeType:"video/webm"}), chunks=[];
    rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
    const done=new Promise(r=>rec.onstop=r);
    rec.start();
    const start=performance.now();
    while(performance.now()-start<4000){ ctx.fillStyle="#222"; ctx.fillRect(0,0,64,48); ctx.fillStyle="#444"; ctx.fillRect(10,10,10,10); await new Promise(r=>setTimeout(r,40)); }
    rec.stop(); await done; stream.getTracks().forEach(t=>t.stop());
    const movieBlob=new Blob(chunks,{type:"video/webm"});
    const movieBytes=new Uint8Array(await movieBlob.arrayBuffer());
    const movieSha256=await sha256(movieBytes);

    // Tiny synthetic ARCH with 2 cues
    const cues=[
      {row:10,id:"SYN_000",start:1.0,end:2.0},
      {row:11,id:"SYN_001",start:3.0,end:4.0},
    ];
    const ja=Array.from({length:40},(_,i)=>"JA_"+i);
    const en=Array.from({length:40},(_,i)=>"EN_"+i);
    en[10]="Synthetic caption SYN_000";
    en[11]="Synthetic caption SYN_001";
    const archBytes=makeArch([{index:0,bytes:makeTextTable(ja)},{index:1,bytes:makeTextTable(en)}]);
    const archiveSha256=await sha256(archBytes);

    return {
      movieB64: b64(movieBytes),
      archB64: b64(archBytes),
      movieSha256, archiveSha256, cues,
      durationSeconds: 6.0
    };
  })()`);
  assert.equal(fixture.movieSha256.length, 64);
  assert.equal(fixture.archiveSha256.length, 64);

  // Inject dynamic manifest for this synthetic fixture (no production metadata change).
  manifestJs = makeManifest({
    movieSha256: fixture.movieSha256,
    archiveSha256: fixture.archiveSha256,
    durationSeconds: fixture.durationSeconds,
    cues: fixture.cues
  });

  // Reload so the page imports the injected manifest.
  await send("Page.reload");
  await waitFor(async()=>{try{return await evaluate('document.querySelector("#folder-tab")?.getAttribute("aria-pressed")==="true" && !document.querySelector("#folder-remember")?.disabled');}catch{return false;}},"viewer reload");

  // Re-inject fixture bytes after reload (reload cleared page context).
  await evaluate(`(()=>{
    function unb64(s){const bin=atob(s); const out=new Uint8Array(bin.length); for(let i=0;i<bin.length;i++) out[i]=bin.charCodeAt(i); return out;}
    window.__captionFixture = {
      movieBytes: Array.from(unb64(${JSON.stringify(fixture.movieB64)})),
      archBytes: Array.from(unb64(${JSON.stringify(fixture.archB64)})),
      movieSha256: ${JSON.stringify(fixture.movieSha256)},
      archiveSha256: ${JSON.stringify(fixture.archiveSha256)},
      cues: ${JSON.stringify(fixture.cues)},
      durationSeconds: ${JSON.stringify(fixture.durationSeconds)}
    };
    return true;
  })()`);

  // Prime the app like the existing browser test does, then open synthetic movie.
  await evaluate('document.querySelector("#try-sample").click();true');
  await waitFor(async()=>await evaluate('document.querySelector("#asset-title").textContent==="Procedural gate"'),"model preview");

  // Open the synthetic movie via folder-input.
  const diag = await evaluate(`(async()=>{
    const fx = window.__captionFixture;
    const movieFile = new File([new Uint8Array(fx.movieBytes)], "11111111.bin", {type:"video/webm"});
    const bytes = new Uint8Array(await movieFile.arrayBuffer());
    let cls = null;
    try { cls = (await import("./movie.js")).classifyMovieHeader(bytes); } catch(e) { cls = {err:String(e)}; }
    const dt=new DataTransfer(); dt.items.add(movieFile);
    const input=document.querySelector("#folder-input"); input.files=dt.files; input.dispatchEvent(new Event("change",{bubbles:true}));
    // Folder indexing is asynchronous; wait for the exact movie row below.
    return {cls, name:movieFile.name, size:movieFile.size, type:movieFile.type, rows:document.querySelectorAll("#library-list .asset-row").length, status:(document.querySelector("#folder-status")?.textContent||"").slice(0,200), list:(document.querySelector("#library-list")?.textContent||"").slice(0,200)};
  })()`);
  assert.equal(diag.cls?.playable, true, "synthetic movie header is playable");
  await waitFor(async()=>await evaluate('[...document.querySelectorAll("#library-list .asset-row")].some(e=>e.textContent.includes("11111111"))'),"movie row",10000).catch(async e=>{throw Error(e.message+" "+JSON.stringify(await evaluate(`({list:(document.querySelector("#library-list")?.textContent||"").slice(0,200),status:(document.querySelector("#folder-status")?.textContent||"").slice(0,200),count:document.querySelectorAll("#library-list .asset-row").length,fixture:!!window.__captionFixture,fxLen:window.__captionFixture?.movieBytes?.length})`)));});
  await evaluate('[...document.querySelectorAll("#library-list .asset-row")].find(e=>e.textContent.includes("11111111")).click();true');
  await evaluate('document.querySelector("#folder-selection-open").click();true');
  await waitFor(async()=>await evaluate('!document.querySelector("#local-cinema-dock").hidden && document.querySelector("#movie-video").readyState>=1'),"cinematic dock");

  // Wrong-identity fail-closed: wrong archive hash (different bytes) must be rejected by real worker.
  await evaluate(`(()=>{
    const dt=new DataTransfer();
    dt.items.add(new File([new Uint8Array([1,2,3,4,5])], "wrong.bin", {type:"application/octet-stream"}));
    const input=document.querySelector("#local-cinema-caption-file"); input.files=dt.files; input.dispatchEvent(new Event("change",{bubbles:true}));
    return true;
  })()`);
  await waitFor(async()=>await evaluate('document.querySelector("#local-cinema-caption-status").textContent.includes("identity did not match") || document.querySelector("#local-cinema-caption-status").textContent.includes("captions are off")'),"wrong archive gate");
  assert.equal(await evaluate('document.querySelector("#local-cinema-caption-toggle").disabled'), true);
  assert.equal(await evaluate('document.querySelector("#local-cinema-caption").textContent'), "");

  // Correct synthetic archive -> worker resolves.
  await evaluate(`(()=>{
    const fx=window.__captionFixture;
    const dt=new DataTransfer();
    dt.items.add(new File([new Uint8Array(fx.archBytes)], "synthetic-arch.bin", {type:"application/octet-stream"}));
    const input=document.querySelector("#local-cinema-caption-file"); input.files=dt.files; input.dispatchEvent(new Event("change",{bubbles:true}));
    return true;
  })()`);
  await waitFor(async()=>await evaluate('document.querySelector("#local-cinema-caption-status").textContent.includes("English timed captions ready")'),"caption ready",15000);
  assert.equal(await evaluate('document.querySelector("#local-cinema-caption-toggle").disabled'), false);
  assert.equal(await evaluate('document.querySelector("#local-cinema-caption-toggle").checked'), true);

  // Real worker path was used.
  const workerCount = await evaluate('window.__workerCount');
  const workerUrls = await evaluate('JSON.stringify(window.__workerUrls)');
  assert.ok(workerCount >= 1, "expected worker to be constructed, got " + workerCount);
  assert.ok(workerUrls.includes("wish-caption-worker.js") || workerUrls.includes("/wish-caption-worker.js") || workerUrls.indexOf("wish-caption-worker.js") !== -1, workerUrls);

  // Visible/cleared gaps/seek.
  await evaluate(`(()=>{
    const v=document.querySelector("#movie-video");
    v.pause();
    v.currentTime = 1.5;
    v.dispatchEvent(new Event("seeked"));
    v.dispatchEvent(new Event("timeupdate"));
    return true;
  })()`);
  await waitFor(async()=>await evaluate('document.querySelector("#local-cinema-caption").textContent==="Synthetic caption SYN_000"'),"caption visible at cue 1");
  assert.equal(await evaluate('document.querySelector("#local-cinema-caption").hidden'), false);

  // Gap
  await evaluate(`(()=>{
    const v=document.querySelector("#movie-video");
    v.currentTime = 2.5;
    v.dispatchEvent(new Event("seeked"));
    v.dispatchEvent(new Event("timeupdate"));
    return true;
  })()`);
  await waitFor(async()=>await evaluate('document.querySelector("#local-cinema-caption").textContent===""'),"caption cleared in gap");
  assert.equal(await evaluate('document.querySelector("#local-cinema-caption").hidden'), true);

  // Cue 2
  await evaluate(`(()=>{
    const v=document.querySelector("#movie-video");
    v.currentTime = 3.5;
    v.dispatchEvent(new Event("seeking"));
    v.dispatchEvent(new Event("seeked"));
    v.dispatchEvent(new Event("timeupdate"));
    return true;
  })()`);
  await waitFor(async()=>await evaluate('document.querySelector("#local-cinema-caption").textContent==="Synthetic caption SYN_001"'),"caption visible at cue 2");

  // Seek to gap (before first cue) - cleared
  await evaluate(`(()=>{
    const v=document.querySelector("#movie-video");
    v.pause();
    v.currentTime = 0.5;
    v.dispatchEvent(new Event("seeked"));
    v.dispatchEvent(new Event("timeupdate"));
    return true;
  })()`);
  await waitFor(async()=>await evaluate('document.querySelector("#local-cinema-caption").textContent===""'),"caption cleared after seek to gap");

  // Cancellation/stale behavior in real browser: start a load then cancel via controller API.
  const stale = await evaluate(`(async()=>{
    const mod = await import("./wish-captions.js");
    const fx = window.__captionFixture;
    const movieFile = new File([new Uint8Array(fx.movieBytes)], "m.bin", {type:"video/webm"});
    const archFile = new File([new Uint8Array(fx.archBytes)], "a.bin", {type:"application/octet-stream"});
    const video = {currentTime:0, addEventListener(){}};
    const output = {textContent:"", hidden:true};
    const status = {textContent:""};
    const ctrl = mod.createWishCaptionController({video,output,status});
    const p1 = ctrl.load(movieFile, archFile);
    // cancel immediately (stale/cancel)
    ctrl.cancel("cancelled-by-test");
    const r1 = await p1;
    const afterCancel = {statusText:status.textContent, output:output.textContent, hidden:output.hidden, r1Status:r1.status};
    // load again should work
    const r2 = await ctrl.load(movieFile, archFile);
    return {afterCancel, r2Status:r2.status, ready:status.textContent, cues:r2.cues?.length||0, outputAfter:output.textContent};
  })()`);
  assert.equal(stale.afterCancel.statusText, "cancelled-by-test");
  assert.equal(stale.afterCancel.output, "");
  assert.equal(stale.afterCancel.hidden, true);
  assert.ok(stale.afterCancel.r1Status === "stale" || stale.afterCancel.r1Status === "cancelled");
  assert.equal(stale.r2Status, "observed");
  assert.equal(stale.cues, 2);
  assert.ok(String(stale.ready).includes("English timed captions ready"));

  // Wrong identity fail-closed via worker resolver directly (movie hash mismatch).
  const mismatch = await evaluate(`(async()=>{
    const mod = await import("./wish-captions.js");
    const fx = window.__captionFixture;
    const badMovie = new File([new Uint8Array([9,9,9])], "bad.bin", {type:"video/webm"});
    const archFile = new File([new Uint8Array(fx.archBytes)], "a.bin", {type:"application/octet-stream"});
    const resolver = mod.createWishCaptionWorkerResolver();
    const r = await resolver.resolve(badMovie, archFile);
    resolver.cancel();
    return r;
  })()`);
  assert.equal(mismatch.status, "movie-mismatch");
  assert.deepEqual(mismatch.cues, []);
});
