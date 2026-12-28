// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile,mkdtemp,realpath,rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {connectCDP,findChromium,launchChromium,waitFor} from "../tools/browser-harness.mjs";
import {browserAssets} from "../tools/modules.mjs";

test("Local cinema in the viewer with generated neutral video", {timeout:120000}, async t => {
  const profile=await mkdtemp(path.join(os.tmpdir(),"eigetsu-local-cinema-"));
  const server=createServer(async(req,res)=>{
    const name=new URL(req.url,"http://localhost").pathname.slice(1)||"index.html";
    if(req.method!=="GET"||!browserAssets.has(name)){res.writeHead(404).end();return;}
    try {
      let bytes;
      if(name.startsWith("fonts/")){
        try{bytes=await readFile(new URL("../"+name,import.meta.url));}
        catch{bytes=await readFile(new URL("../../../website/"+name,import.meta.url));}
      }else bytes=await readFile(new URL("../src/"+name,import.meta.url));
      res.writeHead(200,{"Content-Type":browserAssets.get(name)}).end(bytes);
    }catch{res.writeHead(500).end();}
  });
  let cdp,launched;
  t.after(async()=>{
    if(cdp){try{await cdp.call("Browser.close");}catch{}cdp.close();}
    if(launched?.browser && launched.browser.exitCode===null) launched.browser.kill();
    if(launched)await Promise.race([launched.exited,new Promise(r=>setTimeout(r,3000))]);
    server.closeAllConnections();await new Promise(r=>server.close(r));
    const actual=await realpath(profile);
    if(path.dirname(actual)!==await realpath(os.tmpdir())||!path.basename(actual).startsWith("eigetsu-local-cinema-")) throw Error("Unexpected profile");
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
  await send("Page.enable");await send("Runtime.enable");
  await send("Page.navigate",{url:"http://127.0.0.1:"+server.address().port+"/"});
  await waitFor(async()=>{try{return await evaluate('!!document.querySelector("#catalog-tab") && !document.querySelector("#open").disabled');}catch{return false;}},"viewer");
  await evaluate(`(async()=>{
    const c=document.createElement("canvas");c.width=64;c.height=48;
    const ctx=c.getContext("2d"),stream=c.captureStream(15);
    const rec=new MediaRecorder(stream,{mimeType:"video/webm"}), chunks=[];
    rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
    const done=new Promise(r=>rec.onstop=r);
    rec.start();
    for(let i=0;i<15;i++){ctx.fillStyle=i%2?"#555":"#777";ctx.fillRect(0,0,64,48);await new Promise(r=>setTimeout(r,80));}
    rec.stop();await done;stream.getTracks().forEach(t=>t.stop());
    const dt=new DataTransfer();dt.items.add(new File(chunks,"11111111.bin",{type:"video/webm"}));
    window.fixtureCheck=(await import("./movie.js")).classifyMovieHeader(new Uint8Array(await dt.files[0].arrayBuffer())); const input=document.querySelector("#folder-input");input.files=dt.files;input.dispatchEvent(new Event("change",{bubbles:true}));
  })()`);
  await waitFor(async()=>await evaluate('[...document.querySelectorAll("#library-list .asset-row")].some(e=>e.textContent.includes("11111111"))'),"movie row",5000).catch(async e=>{throw Error(e.message+" "+JSON.stringify(await evaluate(`({list:document.querySelector("#library-list").textContent,status:document.querySelector("#folder-status").textContent,search:document.querySelector("#search").value,check:window.fixtureCheck})`)));});
  await evaluate('[...document.querySelectorAll("#library-list .asset-row")].find(e=>e.textContent.includes("11111111")).click();true');
  await waitFor(async()=>await evaluate('!document.querySelector("#local-cinema-dock").hidden && document.querySelector("#movie-video").readyState>=1'),"cinematic dock");
  assert.equal(await evaluate('document.querySelector("#movie-video").controls'),false);
  await evaluate('document.querySelector("#local-cinema-mode").value="classic";document.querySelector("#local-cinema-mode").dispatchEvent(new Event("change"));true');
  assert.equal(await evaluate('document.querySelector("#movie-video").controls'),true);
  await evaluate('document.querySelector("#local-cinema-mode").value="unified";document.querySelector("#local-cinema-mode").dispatchEvent(new Event("change"));document.querySelector("#local-cinema-settings-button").click();true');
  assert.equal(await evaluate('document.querySelector("#local-cinema-settings").hidden'),false);
  await evaluate(`(()=>{
    const n=8000, b=new ArrayBuffer(44+n*2), v=new DataView(b);
    const str=(at,s)=>{for(let i=0;i<s.length;i++)v.setUint8(at+i,s.charCodeAt(i));};
    str(0,"RIFF");v.setUint32(4,36+n*2,true);str(8,"WAVEfmt ");v.setUint32(16,16,true);
    v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,8000,true);
    v.setUint32(28,16000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);
    str(36,"data");v.setUint32(40,n*2,true);
    const dt=new DataTransfer();dt.items.add(new File([b],"neutral.wav",{type:"audio/wav"}));
    const input=document.querySelector('[data-cinema-track="Effects"]');
    input.files=dt.files;input.dispatchEvent(new Event("change"));return true;
  })()`);
  assert.ok(await evaluate('document.querySelector("#local-cinema-tracks").textContent.includes("neutral.wav")'));
  await evaluate('document.querySelector("#local-cinema-settings-button").click();true');
  await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:false});
  await evaluate('document.querySelector("#preview-shortcut").click();true');
  assert.ok(await evaluate('document.querySelector(".local-cinema-stage").getBoundingClientRect().height>0'));
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await evaluate('document.querySelector("#local-cinema-fullscreen").click();true');
  await waitFor(async()=>await evaluate('document.fullscreenElement === document.querySelector("#movie-wrap")'),"actual movie fullscreen",5000);
  await evaluate('document.fullscreenElement ? document.exitFullscreen() : true');
  await evaluate('document.querySelector("#local-cinema-play").click();true');
  await waitFor(async()=>await evaluate('!document.querySelector("#movie-video").paused'),"play",5000).catch(async e=>{throw Error(e.message+" "+JSON.stringify(await evaluate(`({status:document.querySelector("#local-cinema-status").textContent,paused:document.querySelector("#movie-video").paused,error:document.querySelector("#movie-video").error?.message,ready:document.querySelector("#movie-video").readyState})`)));});
  await evaluate('document.querySelector("#local-cinema-mute").click();true');
  assert.equal(await evaluate('document.querySelector("#movie-video").muted'),true);
  await evaluate('document.querySelector("#catalog-tab").click();true');
  await waitFor(async()=>await evaluate('document.querySelector("#movie-wrap").hidden'),"cleanup");
  await evaluate('document.querySelector("#search").value="A Wish";document.querySelector("#search").dispatchEvent(new Event("input"));true');
  assert.ok(await evaluate('document.querySelector("#library-list").textContent.includes("A Wish")'));
  await evaluate('[...document.querySelectorAll("#library-list .asset-row")].find(e=>e.textContent.includes("A Wish")).click();true');
  assert.equal(await evaluate('document.querySelector("#catalog-open").textContent'),"Browse local movies");
  assert.equal(await evaluate('document.querySelector("#catalog-folder").hidden'),true);
  assert.ok(await evaluate('document.querySelector("#catalog-instructions").textContent.includes("local movies")'));
  await evaluate('document.querySelector("#catalog-open").click();true');
  await waitFor(async()=>await evaluate('[...document.querySelectorAll("#library-list .asset-row")].some(e=>e.textContent.includes("11111111"))'),"local movie browse");
  await evaluate('[...document.querySelectorAll("#library-list .asset-row")].find(e=>e.textContent.includes("11111111")).click();true');
  await waitFor(async()=>await evaluate('!document.querySelector("#local-cinema-dock").hidden'),"reopened movie");
});
