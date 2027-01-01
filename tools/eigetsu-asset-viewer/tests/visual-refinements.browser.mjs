// SPDX-License-Identifier: GPL-3.0-only
// Synthetic-only visual and navigation checks for the viewer workspace.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp, mkdir, writeFile, rm, realpath} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {readBrowserAsset} from "../tools/browser-assets.mjs";
import {browserAssets} from "../tools/modules.mjs";
import {g1m,syntheticG1A} from "./fixtures.mjs";

test("Viewer visual refinements with synthetic assets", {timeout:180000}, async t => {
  const profile=await mkdtemp(path.join(os.tmpdir(),"eigetsu-visual-"));
  let darkFixture=false;
  const server=createServer(async (req,res)=>{
    const name=new URL(req.url,"http://127.0.0.1").pathname.slice(1)||"index.html";
    if(!browserAssets.has(name)){res.writeHead(404).end();return;}
    try{
      let bytes=await readBrowserAsset(name,import.meta.url);
      // Only the test server substitutes a dark fallback for the synthetic model.
      if(darkFixture&&name==="renderer.js")bytes=bytes.toString().replaceAll("m.color||[.72,.78,.82,1]","m.color||[.08,.08,.08,1]");
      res.writeHead(200,{"Content-Type":browserAssets.get(name),"Cache-Control":"no-store"}).end(bytes);
    }
    catch{res.writeHead(500).end();}
  });
  let browser,cdp,exited;
  t.after(async()=>{
    if(cdp){try{await cdp.call("Browser.close");}catch{} cdp.close();}
    if(browser&&browser.exitCode===null&&browser.signalCode===null)browser.kill();
    if(exited)await Promise.race([exited,new Promise(r=>setTimeout(r,3000))]);
    server.closeAllConnections();await new Promise(r=>server.close(r));
    const actual=await realpath(profile);
    if(path.dirname(actual)!==await realpath(os.tmpdir())||!path.basename(actual).startsWith("eigetsu-visual-"))throw Error("Unexpected profile path");
    await rm(actual,{recursive:true,force:true,maxRetries:6,retryDelay:200});
  });
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  const origin="http://127.0.0.1:"+server.address().port+"/";
  const launched=await launchChromium(await findChromium(),profile);
  browser=launched.browser;exited=launched.exited;cdp=await connectCDP(launched.endpoint);
  let sessionId;
  const send=(method,params={})=>cdp.call(method,params,sessionId);
  const evaluate=async expression=>{
    const result=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
    if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);
    return result.result.value;
  };
  const click=selector=>evaluate(`document.querySelector(${JSON.stringify(selector)}).click();true`);
  const until=(expression,label)=>waitFor(()=>evaluate(expression),label);
  const shot=async name=>{
    if(!process.env.VISUAL_EVIDENCE_DIR)return;
    await mkdir(process.env.VISUAL_EVIDENCE_DIR,{recursive:true});
    const {data}=await send("Page.captureScreenshot",{format:"png"});
    await writeFile(path.join(process.env.VISUAL_EVIDENCE_DIR,name+".png"),Buffer.from(data,"base64"));
  };
  const bytes=g1m({skeleton:1,blend:true,palettes:[[0]]}).toString("base64");
  for(const [width,height] of [[390,844],[1366,900],[1920,1080],[1440,900]]){
    for(const theme of ["light","dark"]){
      const {browserContextId}=await cdp.call("Target.createBrowserContext");
      const {targetId}=await cdp.call("Target.createTarget",{url:"about:blank",browserContextId});
      ({sessionId}=await cdp.call("Target.attachToTarget",{targetId,flatten:true}));
      await send("Page.enable");await send("Runtime.enable");
      await send("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:false});
      await send("Page.navigate",{url:origin+"?visual="+width+theme});
      await until(`location.search===${JSON.stringify("?visual="+width+theme)}&&document.readyState==="complete"`,"new document");
      await until('!!document.querySelector("#folder-remember")&&!document.querySelector("#folder-remember").disabled',"viewer ready");
      await evaluate(`document.querySelector('[data-eigetsu-theme-value="${theme}"]').click();true`);
      // Supply a local synthetic folder through the real file-input path.
      await evaluate(`(()=>{
        const dt=new DataTransfer();
        for(const name of ["11111111.g1m","22222222.g1m"]){
          const f=new File([Uint8Array.from(atob(${JSON.stringify(bytes)}),c=>c.charCodeAt(0))],name,{lastModified:1700000000000});
          Object.defineProperty(f,"webkitRelativePath",{value:"Synthetic/"+name});dt.items.add(f);
        }
        const motion=new File([Uint8Array.from(atob(${JSON.stringify(syntheticG1A().toString("base64"))}),c=>c.charCodeAt(0))],"33333333.g1a");
        Object.defineProperty(motion,"webkitRelativePath",{value:"Synthetic/33333333.g1a"});dt.items.add(motion);
        const input=document.querySelector("#folder-input");input.files=dt.files;input.dispatchEvent(new Event("change"));return true;
      })()`);
      try{await waitFor(()=>evaluate('document.querySelectorAll("#library-list .asset-row").length===2'),"synthetic folder",5000);}
      catch(error){throw Error(width+" "+theme+" "+await evaluate('JSON.stringify({status:document.querySelector("#folder-status").textContent,list:document.querySelector("#library-list").textContent,view:document.querySelector(".workspace").dataset.libraryView})')+" "+error.message);}
      await shot(`${width}-${theme}-folder`);
      // Folder cards keep names identifiable at every width, without page overflow.
      const cards=await evaluate(`[...document.querySelectorAll("#library-list .asset-row-wrap")].map(wrap=>{
        const name=wrap.querySelector(".asset-name"),fav=wrap.querySelector(".fav-toggle").getBoundingClientRect();
        return {card:wrap.getBoundingClientRect().width,name:name.getBoundingClientRect().width,
          lines:Math.round(name.getBoundingClientRect().height/parseFloat(getComputedStyle(name).lineHeight||20)),fav:[fav.width,fav.height]};
      })`);
      for(const card of cards){
        assert.ok(card.name>=120,width+" filename width "+JSON.stringify(card));
        assert.ok(card.lines<=1,width+" filename wraps "+JSON.stringify(card));
        assert.ok(card.fav[0]>=44&&card.fav[1]>=44,width+" favorite target "+JSON.stringify(card));
      }
      assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true,width+" page overflow");
      const hidden=await evaluate(`["#search","#type-filter",'[data-folder-layout="grid"]','[data-folder-layout="list"]','[data-folder-category="all"]',"#folder-connected-identity"]
        .filter(selector=>{const r=document.querySelector(selector).getBoundingClientRect();return r.width<2||r.height<2;})`);
      assert.deepEqual(hidden,[],width+" folder controls visible");
      await evaluate('document.querySelector("#library-list .asset-row").click();true');
      await evaluate('document.querySelector("#folder-selection-open").click();true');
      await until('document.querySelector("#asset-title").textContent==="11111111.g1m"',"model preview");
      await shot(`${width}-${theme}-library`);
      await click("#folder-tab");
      await until('!!document.querySelector("#folder-recent-list button")',"recent folder asset");
      assert.equal(await evaluate('document.querySelector("#folder-management").open'),false);
      assert.match(await evaluate('document.querySelector("#status-cache").textContent'),/2 browsable files/);
      if(width<=600){
        assert.equal(await evaluate('getComputedStyle(document.querySelector("#status-cache-details")).display!=="none"'),true);
        await click("#status-cache-details summary");
        assert.match(await evaluate('document.querySelector("#status-cache-scope").textContent'),/2 browsable files.*before current search and filters/);
        await click("#status-cache-details summary");
      }
      await shot(`${width}-${theme}-returning`);
      await click("#folder-tab");
      await until('document.querySelector(".workspace").dataset.libraryView==="folder"',"return to connected folder");
      // Folder filtering remains covered through the search input even when narrow layout moves focus controls.
      await evaluate('document.querySelector("#search").focus();true');
      await evaluate('document.querySelector("#search").value="22222222";document.querySelector("#search").dispatchEvent(new Event("input"));true');
      assert.equal(await evaluate('document.querySelector("#library-count").textContent'),"1");
      await evaluate('document.querySelector("#search").value="";document.querySelector("#search").dispatchEvent(new Event("input"));true');
      await click("#folder-recent-list button");
      await until('!document.querySelector("#preview-panel").hidden',"recent reopened");
      if(width<=600){await click("#mobile-appearance");}
      await click("#inspector-tab-model");
      await until('document.querySelector("#inspector-tab-model").getAttribute("aria-selected")==="true"',"Appearance");
      await shot(`${width}-${theme}-appearance`);
      // The approved default folds heuristic presets. Open them before measuring their targets.
      assert.equal(await evaluate('document.querySelector(".px-show details").open'),false);
      await click(".px-show details > summary");
      assert.equal(await evaluate('document.querySelector(".px-show details").open'),true);
      // All three control groups are labelled and visible; long help is collapsed.
      const controls=await evaluate(`(()=>{
        const ids=["mesh-group-actions","mesh-group-states","mesh-group-advanced"];
        const buttons=ids.flatMap(id=>[...document.getElementById(id).querySelectorAll("button")]);
        return {labels:ids.map(id=>document.getElementById(document.getElementById(id).getAttribute("aria-labelledby")).textContent),
          buttons:buttons.length,invisible:buttons.filter(b=>{const r=b.getBoundingClientRect();return r.width<2||r.height<2;}).map(b=>b.textContent),
          small:buttons.filter(b=>b.getBoundingClientRect().height<${width<=600?44:32}).map(b=>b.textContent),
          status:document.querySelector("#mesh-state-status").getBoundingClientRect().height,
          statusText:document.querySelector("#mesh-state-status").textContent,
          brief:document.querySelector(".mesh-state-brief").textContent,
          helpOpen:document.querySelector("#mesh-groups .inspector-disclosure").open};
      })()`);
      assert.deepEqual(controls.labels,["Visibility presets","Model state","Advanced inferred"]);
      assert.equal(controls.buttons,9);
      assert.deepEqual(controls.invisible,[]);
      assert.deepEqual(controls.small,[],width+" control height");
      assert.ok(controls.status<=2,"static hint is not repeated visually");
      assert.match(controls.statusText,/Inferred.*Verified.*Unknown/);
      assert.match(controls.brief,/Inferred.*Unknown/);
      assert.equal(controls.helpOpen,false);
      if(width<=600){
        const chrome=await evaluate(`({tabsTop:document.querySelector(".inspector-tabs").getBoundingClientRect().top,
          back:document.querySelector("#tablet-inspector-back").getBoundingClientRect().height,
          research:document.querySelector("#mode-research").getBoundingClientRect().height})`);
        assert.ok(chrome.tabsTop<=130&&chrome.back>=44&&chrome.research>=44,"phone Inspector chrome "+JSON.stringify(chrome));
      }
      await evaluate(`(()=>{const el=document.querySelector("#mesh-groups");el.scrollIntoView({block:"start"});return true})()`);
      await shot(`${width}-${theme}-scrolled`);
      const countInset=await evaluate(`(()=>{
        const count=document.querySelector(".mesh-group-counter").getBoundingClientRect();
        return count.left-document.querySelector(".px-show .px-group-title").getBoundingClientRect().left;
      })()`);
      assert.ok(countInset>=0&&countInset<=2,"visibility count stays aligned with the Show heading");
      {
        const state=await evaluate(`(()=>{
          const tab=document.querySelector(".inspector-tabs"),r=tab.getBoundingClientRect();
          return {background:getComputedStyle(tab.closest(".inspector")).backgroundColor,tabWidth:r.width,scrollWidth:tab.scrollWidth,
            labels:[...tab.querySelectorAll("button")].map(b=>b.textContent),backgroundChoice:document.querySelector("#viewport").dataset.background};
        })()`);
        assert.deepEqual(state.labels,["Overview","Appearance","Textures","More"]);
        assert.notEqual(state.background,"rgba(0, 0, 0, 0)");
        assert.ok(state.scrollWidth<=state.tabWidth+1,"tabs fit");
        assert.equal(state.backgroundChoice,"mid");
        await evaluate('document.querySelector("#inspector-tab-model").focus();true');
        await send("Input.dispatchKeyEvent",{type:"keyDown",key:"ArrowRight"});
        await send("Input.dispatchKeyEvent",{type:"keyUp",key:"ArrowRight"});
        assert.equal(await evaluate('document.activeElement.id'),"inspector-tab-textures");
        const contrast=await evaluate(`(()=>{
          const rgb=s=>(s.match(/[\\d.]+/g)||[]).map(Number);
          const lum=c=>c.slice(0,3).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4}).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0);
          return ["#inspector-tab-model","#submesh-note","#stage-note"].map(sel=>{
            const el=document.querySelector(sel);let bg=el;
            while(bg&&(!rgb(getComputedStyle(bg).backgroundColor).length||rgb(getComputedStyle(bg).backgroundColor)[3]===0))bg=bg.parentElement;
            const a=lum(rgb(getComputedStyle(el).color)),b=lum(rgb(getComputedStyle(bg).backgroundColor));
            return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
          });
        })()`);
        for(const ratio of contrast)assert.ok(ratio>=4.5,"text contrast "+ratio);
        await evaluate('document.querySelector("[data-background-choice=dark]").click();true');
        assert.equal(await evaluate('localStorage.getItem("eigetsu-viewport-background")'),"dark");
        assert.equal(await evaluate('document.querySelector("#viewport").dataset.background'),"dark");
        await send("Page.reload");
        await until('document.readyState==="complete"&&document.querySelector("#viewport")?.dataset.background==="dark"',"background preference restored");
        assert.equal(await evaluate('document.querySelector("#viewport").dataset.background'),"dark");
      }
      await cdp.call("Target.disposeBrowserContext",{browserContextId});
    }
  }
  darkFixture=true;
  const {browserContextId}=await cdp.call("Target.createBrowserContext");
  const {targetId}=await cdp.call("Target.createTarget",{url:"about:blank",browserContextId});
  ({sessionId}=await cdp.call("Target.attachToTarget",{targetId,flatten:true}));
  await send("Page.enable");await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await send("Page.navigate",{url:origin+"?dark-fixture"});
  await until('location.search==="?dark-fixture"&&!!document.querySelector("#folder-remember")&&!document.querySelector("#folder-remember").disabled',"dark fixture ready");
  await evaluate(`(()=>{
    const dt=new DataTransfer();
    dt.items.add(new File([Uint8Array.from(atob(${JSON.stringify(bytes)}),c=>c.charCodeAt(0))],"dark-synthetic.g1m"));
    const input=document.querySelector("#file-input");input.files=dt.files;input.dispatchEvent(new Event("change"));return true;
  })()`);
  await until('document.querySelector("#asset-title").textContent==="dark-synthetic.g1m"',"dark synthetic preview");
  await until('!document.querySelector("#model-canvas").hidden',"dark canvas");
  await new Promise(r=>setTimeout(r,500));
  const {data}=await send("Page.captureScreenshot",{format:"png"});
  const pixels=await evaluate(`(async()=>{
    const image=new Image();image.src="data:image/png;base64,${data}";await image.decode();
    const canvas=document.createElement("canvas");canvas.width=image.width;canvas.height=image.height;
    const ctx=canvas.getContext("2d");ctx.drawImage(image,0,0);
    const r=document.querySelector("#model-canvas").getBoundingClientRect();
    const sample=(x,y)=>[...ctx.getImageData(Math.round(r.x+r.width*x),Math.round(r.y+r.height*y),1,1).data].slice(0,3);
    return [sample(.5,.5),sample(.1,.5)];
  })()`);
  const luminance=c=>c.map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;})
    .reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0);
  const [a,b]=pixels.map(luminance);
  assert.ok((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=3,"dark model contrast "+JSON.stringify(pixels));
  t.diagnostic("Synthetic dark model and background RGB: "+JSON.stringify(pixels));
  await shot("1440-dark-synthetic-model");
  const invalid=()=>evaluate(`(()=>{
    const dt=new DataTransfer();dt.items.add(new File([new Uint8Array([0,1,2])],"invalid.g1m"));
    const input=document.querySelector("#file-input");input.files=dt.files;input.dispatchEvent(new Event("change"));return true;
  })()`);
  await invalid();
  await until('!document.querySelector("#notice").hidden',"first invalid file diagnostic");
  await invalid();
  await until('document.querySelector("#diagnostics-list").textContent.includes("×2")',"repeated diagnostic");
  await click("#diagnostics-button-2");
  assert.equal(await evaluate('document.querySelector("#diagnostics-popover").hidden'),false);
  assert.equal(await evaluate('[...document.querySelectorAll("#diagnostics-list li")].filter(x=>x.textContent.includes("×2")).length'),1);
  const uniqueWarnings=await evaluate('document.querySelectorAll(\x27#diagnostics-list .severity[data-severity="warning"],#diagnostics-list .severity[data-severity="error"]\x27).length');
  assert.equal(await evaluate('document.querySelector("#diagnostics-count").textContent'),String(uniqueWarnings));
  await cdp.call("Target.disposeBrowserContext",{browserContextId});
});
