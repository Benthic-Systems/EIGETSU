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

test("movie contact sheet Open in viewer keeps same tab and sets folder search + movie type; identity fails closed", {timeout:120000}, async t => {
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
    // Name matches the known cinematic label identity (A Wish / da4428a1) to exercise fail-closed identity.
    dt.items.add(await make("da4428a1.bin"));
    // A second unrelated movie entry (no known identity mapping).
    dt.items.add(await make("abcd9999.bin"));
    const input=document.querySelector("#folder-input");input.files=dt.files;input.dispatchEvent(new Event("change",{bubbles:true}));
  })()`);
  await waitFor(()=>evaluate('(document.querySelector("#folder-status")?.textContent||"").toLowerCase().includes("indexed") || (document.querySelectorAll("#library-list .asset-row").length>0 && document.querySelector(".workspace")?.dataset.libraryView==="folder")'),"folder indexed");

  // Ensure folder tab is active and movie contact sheets are available.
  await evaluate('document.querySelector("#folder-tab").click();true');
  await waitFor(()=>evaluate('document.querySelector(".workspace").dataset.libraryView==="folder"'),"folder tab active");
  await evaluate('const d=document.querySelector("#movie-contact-disclosure"); d.open=true; document.querySelector("#movie-sheets-refresh").click(); true');
  await waitFor(()=>evaluate('document.querySelectorAll("#movie-sheet-root .movie-contact-row").length>=1'),"movie contact rows listed");

  const before = await evaluate(`(()=>({href:location.href,view:document.querySelector('.workspace').dataset.libraryView,search:document.querySelector('#search').value,type:document.querySelector('#type-filter').value,rows:[...document.querySelectorAll('#movie-sheet-root .movie-contact-row')].map(r=>r.textContent.replace(/\s+/g,' ').trim())}))()`);
  assert.equal(before.view, "folder");

  // Fail-closed identity (meaningful): known-label row has identity but synthetic bytes do not match
  // the canonical hash, so Generate local frames must NOT auto-select; it must fail closed.
  await evaluate(`(()=>{const rows=[...document.querySelectorAll('#movie-sheet-root .movie-contact-row')]; const row=rows.find(r=>/da4428a1/i.test(r.textContent)); if(!row) throw Error('known row missing: '+rows.map(r=>r.textContent).join(' | ')); const btn=[...row.querySelectorAll('button')].find(b=>b.textContent.trim()==='Generate local frames'); btn.click(); return true;})()`);
  await waitFor(()=>evaluate(`(()=>{const s=document.querySelector('#movie-sheet-root .movie-contact-status')?.textContent||''; return /Exact identity was not verified|cancelled|failed|unavailable/i.test(s);})()`),"fail-closed identity message");
  const failClosed = await evaluate(`(()=>{const root=document.querySelector('#movie-sheet-root'); const status=root.querySelector('.movie-contact-status')?.textContent||''; const manual=[...root.querySelectorAll('button')].find(b=>b.textContent.trim()==='Choose local file manually'); const sheet=root.querySelector('.movie-contact-sheet'); return {status, manualHidden: manual?manual.hidden:null, manualExists: !!manual, sheetHidden: sheet?sheet.hidden:null};})()`);
  assert.match(failClosed.status, /Exact identity was not verified/);
  assert.equal(failClosed.manualHidden, true, "manual chooser is not wired in app; fail-closed must not auto-open a picker");
  assert.notEqual(failClosed.sheetHidden, false, "no preview sheet should be shown on identity mismatch");

  // Click-through: Open in viewer (same browser tab) for the known row.
  await evaluate(`(()=>{const rows=[...document.querySelectorAll('#movie-sheet-root .movie-contact-row')]; const row=rows.find(r=>/da4428a1/i.test(r.textContent)); const btn=[...row.querySelectorAll('button')].find(b=>b.textContent.trim()==='Open in viewer'); if(!btn) throw Error('Open in viewer button missing'); btn.click(); return true;})()`);

  const after = await evaluate(`(()=>({href:location.href,view:document.querySelector('.workspace').dataset.libraryView,search:document.querySelector('#search').value,type:document.querySelector('#type-filter').value,visibleRows:[...document.querySelectorAll('#library-list .asset-row')].map(r=>r.textContent.replace(/\s+/g,' ').trim())}))()`);

  // Same tab: URL unchanged and no extra page target created by the click.
  assert.equal(after.href, before.href, "Open in viewer must not navigate to a different URL");
  const targetsAfter=(await cdp.call("Target.getTargets")).targetInfos.filter(i=>i.type==="page").length;
  assert.equal(targetsAfter, targetsBefore + 1, "Open in viewer must not open a new browser tab");

  // Correct folder search + movie type.
  assert.equal(after.view, "folder");
  assert.equal(after.type, "movie", "type filter must be set to movie");
  assert.match(after.search.toLowerCase(), /da4428a1/, "search must be set to the selected movie identifier");
  assert.ok(after.visibleRows.length >= 1, "filtered folder list should show the movie row");
  assert.ok(after.visibleRows.some(r => /da4428a1/i.test(r)), "visible row should correspond to the selected movie: " + JSON.stringify(after.visibleRows));
});
