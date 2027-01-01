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
  // Wait for the script, not just the static markup, before using its handlers.
  await waitFor(async()=>{try{return await evaluate('!!document.querySelector("#catalog-tab") && !document.querySelector("#open").disabled && document.querySelector("#folder-remember")?.disabled===false');}catch{return false;}},"viewer");
  await evaluate('document.querySelector("#try-sample").click();true');
  await waitFor(async()=>await evaluate('document.querySelector("#asset-title").textContent==="Procedural gate"'),"model preview");
  await waitFor(()=>evaluate('document.querySelector("#viewport").dataset.background==="mid"'),"background controls initialized");
  await evaluate('document.querySelector("#background-popover-toggle").click();document.querySelector("#viewport-custom-hex").value="#005EFF";document.querySelector("#viewport-custom-hex").dispatchEvent(new Event("change"));true');
  assert.equal(await evaluate('getComputedStyle(document.querySelector("#viewport")).backgroundColor'),"rgb(0, 94, 255)");
  await evaluate(`(async()=>{
    const c=document.createElement("canvas");c.width=64;c.height=48;
    const ctx=c.getContext("2d"),stream=c.captureStream(15);
    const rec=new MediaRecorder(stream,{mimeType:"video/webm"}), chunks=[];
    rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
    const done=new Promise(r=>rec.onstop=r);
    rec.start();
    const start=performance.now();
    while(performance.now()-start<6000){
      ctx.fillStyle=(performance.now()-start)%1000<60?"#fff":"#333";
      ctx.fillRect(0,0,64,48);await new Promise(r=>setTimeout(r,16));
    }
    rec.stop();await done;stream.getTracks().forEach(t=>t.stop());
    const dt=new DataTransfer();dt.items.add(new File(chunks,"11111111.bin",{type:"video/webm"}));
    window.fixtureCheck=(await import("./movie.js")).classifyMovieHeader(new Uint8Array(await dt.files[0].arrayBuffer())); const input=document.querySelector("#folder-input");input.files=dt.files;input.dispatchEvent(new Event("change",{bubbles:true}));
  })()`);
  await waitFor(async()=>await evaluate('[...document.querySelectorAll("#library-list .asset-row")].some(e=>e.textContent.includes("11111111"))'),"movie row",5000).catch(async e=>{throw Error(e.message+" "+JSON.stringify(await evaluate(`({list:document.querySelector("#library-list").textContent,status:document.querySelector("#folder-status").textContent,search:document.querySelector("#search").value,check:window.fixtureCheck})`)));});
  await evaluate('[...document.querySelectorAll("#library-list .asset-row")].find(e=>e.textContent.includes("11111111")).click();document.querySelector("#folder-selection-open").click();true');
  await waitFor(async()=>await evaluate('!document.querySelector("#local-cinema-dock").hidden && document.querySelector("#movie-video").readyState>=1'),"cinematic dock");
  assert.equal(await evaluate('document.querySelector("#movie-video").controls'),false);
  assert.equal(await evaluate('document.querySelector("#background-popover-toggle").hidden&&document.querySelector("#lighting-popover-toggle").hidden'),true);
  assert.equal(await evaluate('document.querySelector("#background-popover").hidden&&document.querySelector("#lighting-popover").hidden'),true);
  assert.notEqual(await evaluate('getComputedStyle(document.querySelector("#viewport")).backgroundColor'),"rgb(0, 94, 255)");
  assert.equal(await evaluate('getComputedStyle(document.querySelector("#timeline")).display'),"none");
  assert.equal(await evaluate('localStorage.getItem("eigetsu-viewport-background")'),"#005EFF");

  await evaluate('document.querySelector("#local-cinema-mode").value="classic";document.querySelector("#local-cinema-mode").dispatchEvent(new Event("change"));true');
  assert.equal(await evaluate('document.querySelector("#movie-video").controls'),true);
  await evaluate('document.querySelector("#local-cinema-mode").value="unified";document.querySelector("#local-cinema-mode").dispatchEvent(new Event("change"));document.querySelector("#local-cinema-settings-button").click();true');
  assert.equal(await evaluate('document.querySelector("#local-cinema-settings").hidden'),false);
  await evaluate(`(()=>{
    const dt=new DataTransfer();dt.items.add(new File(["synthetic archive fixture"],"synthetic.bin",{type:"application/octet-stream"}));
    const input=document.querySelector("#local-cinema-caption-file");input.files=dt.files;input.dispatchEvent(new Event("change",{bubbles:true}));return true;
  })()`);
  await waitFor(async()=>await evaluate('document.querySelector("#local-cinema-caption-status").textContent.includes("Movie identity did not match")'),"wrong movie caption gate");
  assert.equal(await evaluate('document.querySelector("#local-cinema-caption-toggle").disabled'),true);
  assert.equal(await evaluate('document.querySelector("#local-cinema-caption").textContent'),"");
  await evaluate(`(()=>{
    const OriginalAudio=window.Audio;
    window.testAudio=[];
    window.Audio=function(...args){const a=new OriginalAudio(...args);a.muted=true;window.testAudio.push(a);return a;};
    const n=64000, b=new ArrayBuffer(44+n*2), v=new DataView(b);
    const str=(at,s)=>{for(let i=0;i<s.length;i++)v.setUint8(at+i,s.charCodeAt(i));};
    str(0,"RIFF");v.setUint32(4,36+n*2,true);str(8,"WAVEfmt ");v.setUint32(16,16,true);
    v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,8000,true);
    v.setUint32(28,16000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);
    str(36,"data");v.setUint32(40,n*2,true);
    for(let i=0;i<n;i++) if(i%8000<40)v.setInt16(44+i*2,800,true);
    const dt=new DataTransfer();dt.items.add(new File([b],"neutral.wav",{type:"audio/wav"}));
    for(const input of document.querySelectorAll("[data-cinema-track]")){
      input.files=dt.files;input.dispatchEvent(new Event("change"));
    } return true;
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
  const samples=[];
  for(let i=0;i<3;i++){
    await new Promise(r=>setTimeout(r,150));
    const pair=await evaluate('({video:document.querySelector("#movie-video").currentTime,audio:window.testAudio.map(a=>a.currentTime)})');
    samples.push(...pair.audio.map(t=>Math.abs(t-pair.video)));
  }
  t.diagnostic("1x maximum sampled clock difference: "+Math.max(...samples).toFixed(3)+" s");
  assert.ok(Math.max(...samples)<0.25,JSON.stringify(samples));
  await evaluate('document.querySelector("#movie-video").playbackRate=1.5;true');
  await new Promise(r=>setTimeout(r,700));
  const clocks=await evaluate('({video:document.querySelector("#movie-video").currentTime, audio:window.testAudio[0].currentTime, rate:window.testAudio[0].playbackRate})');
  assert.equal(clocks.rate,1.5,"audio follows video playback rate");
  assert.ok(Math.abs(clocks.video-clocks.audio)<0.25,JSON.stringify(clocks));
  t.diagnostic("1.5x sampled media clocks: "+JSON.stringify(clocks));
  assert.equal(await evaluate("window.testAudio.length"),3);
  await evaluate('document.querySelector("#local-cinema-play").click();true');
  await waitFor(async()=>await evaluate('window.testAudio.every(a=>a.paused) && document.querySelector("#movie-video").paused'),"pause all");
  await evaluate('document.querySelector("#local-cinema-seek").value="2.5";document.querySelector("#local-cinema-seek").dispatchEvent(new Event("input"));true');
  await waitFor(async()=>await evaluate('window.testAudio.every(a=>Math.abs(a.currentTime-2.5)<0.25)'),"seek all");
  await evaluate('document.querySelector("#local-cinema-play").click();true');
  await waitFor(async()=>await evaluate('window.testAudio.every(a=>!a.paused)'),"resume all");
  const toggle='document.querySelector("[data-cinema-row=Effects] input[type=checkbox]").click();true';
  await evaluate(toggle);
  assert.ok(await evaluate('window.testAudio[1].paused'));
  await evaluate(toggle);
  await waitFor(async()=>await evaluate('!window.testAudio[1].paused'),"enable effects");
  await evaluate('(()=>{const g=document.querySelector("[data-cinema-row=Music] input[type=range]");g.value="25";g.dispatchEvent(new Event("input"));return true;})()');
  assert.equal(await evaluate('window.testAudio[2].volume'),0.25);
  await evaluate('document.querySelector("#movie-video").playbackRate=0.5;true');
  await waitFor(async()=>await evaluate('window.testAudio.every(a=>a.playbackRate===0.5)'),"half speed");
  await evaluate('document.querySelector("#local-cinema-mode").value="classic";document.querySelector("#local-cinema-mode").dispatchEvent(new Event("change"));true');
  assert.ok(await evaluate('window.testAudio.every(a=>a.paused) && document.querySelector("#movie-video").controls'));
  await evaluate('document.querySelector("#local-cinema-mode").value="unified";document.querySelector("#local-cinema-mode").dispatchEvent(new Event("change"));document.querySelector("#movie-video").playbackRate=1;true');
  await waitFor(async()=>await evaluate('window.testAudio.every(a=>!a.paused && a.playbackRate===1)'),"return to cinematic");
  await evaluate('document.querySelector("#movie-video").currentTime=document.querySelector("#movie-video").duration-0.15;true');
  await waitFor(async()=>await evaluate('document.querySelector("#movie-video").ended && window.testAudio.every(a=>a.paused)'),"end stops tracks");

  // Replace Effects with a one-second silent pulse file and seek back from
  // beyond its end into its final 40 ms while the video is paused.
  await evaluate(`(()=>{
    const b=new ArrayBuffer(16044),v=new DataView(b);
    const str=(at,s)=>{for(let i=0;i<s.length;i++)v.setUint8(at+i,s.charCodeAt(i));};
    str(0,"RIFF");v.setUint32(4,16036,true);str(8,"WAVEfmt ");v.setUint32(16,16,true);
    v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,8000,true);
    v.setUint32(28,16000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);
    str(36,"data");v.setUint32(40,16000,true);v.setInt16(44,800,true);
    const dt=new DataTransfer();dt.items.add(new File([b],"short.wav",{type:"audio/wav"}));
    const input=document.querySelector("[data-cinema-track=Effects]");
    input.files=dt.files;input.dispatchEvent(new Event("change"));
  })()`);
  await waitFor(async()=>await evaluate('window.testAudio[3].readyState>=1'),"short track metadata");
  await evaluate('document.querySelector("#movie-video").currentTime=2;true');
  await evaluate('document.querySelector("#local-cinema-play").click();true');
  await waitFor(async()=>await evaluate('!document.querySelector("#movie-video").paused && document.querySelector("#movie-video").currentTime>2.1 && window.testAudio[3].paused'),"short track out of range");
  await evaluate('document.querySelector("#local-cinema-play").click();true');
  // Simulate the browser reporting the audio at its end before a nearby seek.
  await evaluate('window.testAudio[3].currentTime=1;document.querySelector("#local-cinema-seek").value="0.96";document.querySelector("#local-cinema-seek").dispatchEvent(new Event("input"));true');
  await waitFor(async()=>await evaluate('Math.abs(window.testAudio[3].currentTime-0.96)<0.015'),"seek into short tail");
  await evaluate('document.querySelector("#movie-video").playbackRate=0.5;document.querySelector("#local-cinema-play").click();true');
  await waitFor(async()=>await evaluate('!window.testAudio[3].paused'),"short tail resumes");
  await evaluate('document.querySelector("#local-cinema-play").click();true');
  await evaluate('document.querySelector("#local-cinema-seek").value="0.25";document.querySelector("#local-cinema-seek").dispatchEvent(new Event("input"));true');
  await waitFor(async()=>await evaluate('Math.abs(window.testAudio[3].currentTime-0.25)<0.05'),"return into short track");
  await evaluate('document.querySelector("#local-cinema-mute").click();true');
  assert.equal(await evaluate('document.querySelector("#movie-video").muted'),true);
  assert.ok(await evaluate("[0,2,3].every(i=>window.testAudio[i].muted)"));
  await evaluate('document.querySelector("#catalog-tab").click();true');
  await waitFor(async()=>await evaluate('document.querySelector("#movie-wrap").hidden'),"cleanup");
  await evaluate('document.querySelector("#search").value="A Wish";document.querySelector("#search").dispatchEvent(new Event("input"));true');
  assert.ok(await evaluate('document.querySelector("#library-list").textContent.includes("A Wish")'));
  await evaluate('[...document.querySelectorAll("#library-list .asset-row")].find(e=>e.textContent.includes("A Wish")).click();true');
  assert.equal(await evaluate('document.querySelector("#catalog-open").textContent'),"Verify and open local movie");
  assert.equal(await evaluate('document.querySelector("#catalog-folder").hidden'),false);
  assert.equal(await evaluate('document.querySelector("#catalog-folder").textContent'),"Browse folder movies");
  assert.ok(await evaluate('document.querySelector("#catalog-instructions").textContent.includes("SHA-256")'));
  await evaluate('document.querySelector("#catalog-open").click();true');
  await waitFor(()=>evaluate('document.querySelector("#catalog-open").textContent==="Choose local file manually"'),"A Wish exact-hash miss offers a separate manual fallback");
  assert.equal(await evaluate('document.querySelector("#movie-link-dialog").open'),false,"failed exact verification does not silently open a different movie");
  await evaluate('document.querySelector("#catalog-open").click();true');
  assert.equal(await evaluate('document.querySelector("#movie-link-dialog").open'),true);
  await evaluate('document.querySelector("#movie-link-close").click();true');
  await send("Page.reload");
  await waitFor(async()=>{try{return await evaluate('!!document.querySelector("#catalog-tab") && !document.querySelector("#open").disabled');}catch{return false;}},"reload");
  assert.equal(await evaluate('JSON.parse(localStorage.getItem("eigetsu.local-cinema.v1")).muted'),true);
  assert.equal(await evaluate('document.querySelector("#local-cinema-tracks").children.length'),0);
});
