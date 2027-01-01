// SPDX-License-Identifier: GPL-3.0-only
// Browser navigation regressions using procedural previews and synthetic files.
import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createServer} from "node:http";
import {mkdtemp, realpath, rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {readBrowserAsset} from "../tools/browser-assets.mjs";
import {browserAssets as assets} from "../tools/modules.mjs";
import {g1m,syntheticG1A} from "./fixtures.mjs";

const digest = value => createHash("sha256").update(value).digest("hex");

test("Navigation regressions with synthetic assets", {timeout:600000}, async t => {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "navigation-regression-"));
  const server = createServer(async (req, res) => {
    const name = new URL(req.url, "http://127.0.0.1").pathname.slice(1) || "index.html";
    if (req.method !== "GET" || !assets.has(name)) { res.writeHead(404).end(); return; }
    try {
      const bytes = await readBrowserAsset(name, import.meta.url);
      res.writeHead(200, {"Content-Type": assets.get(name), "Cache-Control": "no-store"}).end(bytes);
    } catch { res.writeHead(500).end(); }
  });
  let cdp = null, launched = null, exited = null;
  t.after(async () => {
    if (cdp) { try { await cdp.call("Browser.close"); } catch {} cdp.close(); }
    if (launched?.browser && launched.browser.exitCode === null && launched.browser.signalCode === null) launched.browser.kill();
    if (exited) await Promise.race([exited, new Promise(r => setTimeout(r, 3000))]);
    server.closeAllConnections();
    await new Promise(r => server.close(r));
    const actual = await realpath(profile), parent = await realpath(os.tmpdir());
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("navigation-regression-"))
      throw new Error("Unexpected profile path");
    await rm(actual, {recursive: true, force: true, maxRetries: 6, retryDelay: 200});
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const origin = "http://127.0.0.1:" + server.address().port + "/";
  launched = await launchChromium(executable, profile);
  exited = launched.exited;
  cdp = await connectCDP(launched.endpoint);
  const {targetId} = await cdp.call("Target.createTarget", {url: "about:blank"});
  const {sessionId} = await cdp.call("Target.attachToTarget", {targetId, flatten: true});
  const send = (method, params = {}) => cdp.call(method, params, sessionId);
  const evaluate = async expression => {
    const r = await send("Runtime.evaluate", {expression, returnByValue: true, awaitPromise: true});
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + " " + (r.exceptionDetails.exception?.description ?? ""));
    return r.result.value;
  };
  const events = [];
  await send("Page.enable"); await send("Runtime.enable");
  cdp.socket?.addEventListener?.("message", e => { const m = JSON.parse(e.data); if (!m.id && /exception|error|crash/i.test(m.method||"")) events.push(m); });
  await send("Emulation.setDeviceMetricsOverride", {width:1440,height:900,deviceScaleFactor:1,mobile:false});
  const ready = () => waitFor(async () => {
    try { return await evaluate('!!document.querySelector("#mode-research") && !document.querySelector("#folder-remember").disabled'); }
    catch (error) { ready.lastError = error.message; return false; }
  }, "viewer init").catch(async error => {
    let state = null;
    try { state = await evaluate('({href:location.href,mode:!document.querySelector("#research-area")?.hidden,remember:document.querySelector("#folder-remember")?.disabled,readyState:document.readyState})'); } catch {}
    throw new Error(error.message + " lastError=" + (ready.lastError||"") + " state=" + JSON.stringify(state) + " events=" + JSON.stringify(events));
  });
  const navigate = async (hash="") => {
    await send("Page.navigate", {url: origin + hash});
    await ready();
  };
  // Real pointer click through CDP Input.dispatchMouseEvent (not element.click()).
  const mouseClick = async selector => {
    const box = await evaluate(`(() => {
      const el=document.querySelector(${JSON.stringify(selector)});
      if(!el)return {error:"missing"};
      const r0=el.getBoundingClientRect();
      const inView = r0.width>0 && r0.height>0 && r0.top>=0 && r0.bottom<=innerHeight && r0.left>=0 && r0.right<=innerWidth;
      if(!inView) el.scrollIntoView?.({block:"center"});
      const r=el.getBoundingClientRect(), s=getComputedStyle(el);
      return {x:r.left+r.width/2,y:r.top+r.height/2,w:r.width,h:r.height,iw:innerWidth,ih:innerHeight,
        disabled:!!el.disabled,hidden:!!el.hidden,display:s.display,visibility:s.visibility,
        pointerEvents:s.pointerEvents,text:el.textContent.slice(0,80)};
    })()`);
    if (box.error || box.w <= 0 || box.h <= 0 || box.disabled || box.hidden ||
        box.display === "none" || box.visibility === "hidden" || box.pointerEvents === "none" ||
        box.y < 0 || box.y > box.ih || box.x < 0 || box.x > box.iw)
      throw new Error("Control not accessible: " + selector + " " + JSON.stringify(box));
    await send("Input.dispatchMouseEvent", {type:"mouseMoved", x:box.x, y:box.y});
    await send("Input.dispatchMouseEvent", {type:"mousePressed", x:box.x, y:box.y, button:"left", buttons:1, clickCount:1});
    await send("Input.dispatchMouseEvent", {type:"mouseReleased", x:box.x, y:box.y, button:"left", buttons:0, clickCount:1});
    return box;
  };
  // Rail tabs (files/favorites/recent) are only visible in preview; the
  // browse workspaces expose a real "Return to preview" control.
  const ensurePreview = async () => {
    const inBrowse = await evaluate('["catalog","folder"].includes(document.querySelector(".workspace").dataset.libraryView)');
    if (inBrowse) {
      await mouseClick("#preview-shortcut");
      await waitFor(()=>evaluate('!["catalog","folder"].includes(document.querySelector(".workspace").dataset.libraryView)'),"preview visible");
    }
  };
  const row = async name => {
    const found = await evaluate(`(() => {
      const el=[...document.querySelectorAll("#library-list .asset-row")].find(x=>x.textContent.includes(${JSON.stringify(name)}));
      if(!el)return false;
      el.dataset.testRow="target";return true;
    })()`);
    assert.ok(found,"row exists: "+name);
    await mouseClick('[data-test-row="target"]');
    if(await evaluate('document.querySelector(".workspace").dataset.libraryView==="folder"'))
      await mouseClick("#folder-selection-open");
    await evaluate('document.querySelectorAll("[data-test-row]").forEach(x=>delete x.dataset.testRow);true');
  };
  const title = name => waitFor(()=>evaluate(`document.querySelector("#asset-title").textContent===${JSON.stringify(name)}`),"title "+name);
  const hashHas = value => waitFor(()=>evaluate(`new URLSearchParams(location.hash.slice(1)).get("asset")===${JSON.stringify(value)}`),"hash "+value);
  await t.test("first-time sample workflow on desktop and phone",async()=>{
    for(const [width,height] of [[1920,1080],[390,844]]){
      await send("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:false});
      await navigate("?case=first-use-"+width);
      assert.equal(await evaluate('!document.querySelector("#folder-panel").hidden'),true);
      assert.deepEqual(await evaluate('[...document.querySelectorAll(".viewer-start-tiles button .viewer-entry-tile-title")].map(x=>x.textContent.trim())'),["Open game folder","Open individual files"]);
      assert.equal(await evaluate('document.querySelector("#folder-management").open'),false,"advanced folder settings begin collapsed");
      await evaluate('(()=>{const files=document.querySelector("#file-input"),oldPicker=window.showDirectoryPicker;let fileCalls=0;const oc=files.click.bind(files);files.click=()=>fileCalls++;window.__directoryPickerCalls=0;window.showDirectoryPicker=()=>{window.__directoryPickerCalls++;return Promise.reject(new DOMException("User cancelled","AbortError"));};document.querySelector("#viewer-start-choose").click();document.querySelector("#viewer-start-open").click();files.click=oc;window.showDirectoryPicker=oldPicker;window.__filePickerCalls=fileCalls;return true;})()');
      await waitFor(()=>evaluate('window.__directoryPickerCalls===1'),"primary folder action uses the remembered-handle picker");
      assert.equal(await evaluate('window.__filePickerCalls'),1,"primary individual-file action reaches its native picker");
      assert.equal(await evaluate('document.querySelector("#connected-browser").hidden'),true,"cancelling the directory picker leaves the folder disconnected");
      await mouseClick("#viewer-start-sample");
      // Title is the default before click; wait for the real browse->preview transition.
      await waitFor(()=>evaluate('document.querySelector(".workspace").dataset.libraryView==="files" && !document.querySelector("#preview-inspector").hidden'),"preview visible after sample");
      await title("Procedural gate");
      if(width<600){
        await waitFor(()=>evaluate('document.querySelector(".workspace").dataset.mobilePanel==="preview"'),"phone preview");
        await send("Emulation.setTouchEmulationEnabled",{enabled:true,maxTouchPoints:1});
        const point=await evaluate(`(()=>{
          const b=document.querySelector("#mobile-appearance");b.scrollIntoView({block:"center"});
          const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};
        })()`);
        await send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[point]});
        await send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
        await send("Emulation.setTouchEmulationEnabled",{enabled:false});
        await waitFor(()=>evaluate('document.querySelector("#inspector-tab-model").getAttribute("aria-selected")==="true"'),"touch appearance");
      }
      await mouseClick("#inspector-tab-model");
      assert.equal(await evaluate('document.querySelector("#inspector-tab-model").getAttribute("aria-selected")'),"true");
      await mouseClick("#mode-research");
      assert.equal(await evaluate('!document.querySelector("#research-area").hidden'),true);
      await mouseClick("#mode-research");
    }
    await send("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  });
  await t.test("synthetic motion can be loaded, played and cleared",async()=>{
    await navigate("?case=motion");
    const upload=async (selector,name,bytes)=>evaluate(`(()=>{
      const input=document.querySelector(${JSON.stringify(selector)}),dt=new DataTransfer();
      const bytes=Uint8Array.from(atob(${JSON.stringify(bytes.toString("base64"))}),c=>c.charCodeAt(0));
      dt.items.add(new File([bytes],${JSON.stringify(name)}));input.files=dt.files;
      input.dispatchEvent(new Event("change"));return true;
    })()`);
    await upload("#file-input","synthetic.g1m",g1m({skeleton:1,blend:true,palettes:[[0]]}));
    await title("synthetic.g1m");
    assert.equal(await evaluate('getComputedStyle(document.querySelector("#motion-empty")).display!=="none"'),true);
    await upload("#motion-input","bad.g1a",Buffer.from("invalid"));
    await waitFor(()=>evaluate('!document.querySelector("#notice").hidden'),"bad motion notice");
    await upload("#motion-input","synthetic.g1a",syntheticG1A());
    await waitFor(()=>evaluate('!document.querySelector("#motion-play").disabled'),"motion playable");
    await mouseClick("#motion-play");
    await waitFor(()=>evaluate('document.querySelector("#motion-play").getAttribute("aria-pressed")==="true"'),"playing");
    await waitFor(()=>evaluate('Number(document.querySelector("#motion-time").value)>0'),"motion advances");
    await mouseClick("#motion-play");
    assert.equal(await evaluate('document.querySelector("#motion-play").getAttribute("aria-pressed")'),"false");
    await evaluate('document.querySelector("#motion-clear").click();true');
    await waitFor(()=>evaluate('document.querySelector("#timeline").dataset.motionAvailable==="false"'),"motion cleared");
  });
  await t.test("global header, themes, keyboard and source order",async()=>{
    await navigate("?case=header");
    const contrast=async (foreground,background)=>evaluate(`(()=>{
      const rgb=s=>s.match(/[\\d.]+/g).slice(0,3).map(Number).map(v=>{
        v/=255;return v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4;
      });
      const lum=s=>rgb(s).reduce((n,v,i)=>n+v*[0.2126,0.7152,0.0722][i],0);
      const a=lum(getComputedStyle(document.querySelector(${JSON.stringify(foreground)})).color);
      const b=lum(getComputedStyle(document.querySelector(${JSON.stringify(background)})).backgroundColor);
      return (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05);
    })()`);
    for(const theme of ["light","dark"]){
      await evaluate(`document.querySelector('[data-eigetsu-theme-value="${theme}"]').click();true`);
      const brandContrast=await contrast(".eigetsu-brand",".eigetsu-site-header");
      assert.ok(brandContrast>=4.5,"brand contrast "+theme+" "+brandContrast);
      assert.ok(await contrast("#folder-tab",".viewer-toolbar")>=4.5,"toolbar contrast "+theme);
    }
    for(const [width,height] of [[1920,1080],[390,844]]){
      await send("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:false});
      // The app reorders stage and library on the media change event, after the resize returns.
      await waitFor(()=>evaluate('!!(document.querySelector(".stage").compareDocumentPosition(document.querySelector(".library"))&Node.DOCUMENT_POSITION_FOLLOWING)===' + (width<600)),"source order at "+width);
      const positions=await evaluate(`(()=>{
        const r=s=>{const b=document.querySelector(s).getBoundingClientRect();return {x:b.x,y:b.y,w:b.width}};
        return {brand:r(".eigetsu-brand"),tools:r(".viewer-toolbar"),
          order:!!(document.querySelector(".stage").compareDocumentPosition(document.querySelector(".library"))&Node.DOCUMENT_POSITION_FOLLOWING)};
      })()`);
      assert.ok(positions.brand.x<30&&positions.brand.w>0,"brand at left");
      assert.equal(positions.order,width<600,"source DOM follows visual order");
      assert.ok(positions.tools.y>positions.brand.y,"workspace toolbar below brand");
      await evaluate('document.querySelector(".eigetsu-brand").focus();true');
      const tab=async()=>{
        await send("Input.dispatchKeyEvent",{type:"keyDown",key:"Tab",code:"Tab",windowsVirtualKeyCode:9});
        await send("Input.dispatchKeyEvent",{type:"keyUp",key:"Tab",code:"Tab",windowsVirtualKeyCode:9});
        assert.equal(await evaluate('document.activeElement.matches(":focus-visible")'),true);
      };
      const focused=selector=>evaluate(`document.activeElement.matches(${JSON.stringify(selector)})`);
      await tab();
      if(width<600){
        assert.equal(await focused("[data-eigetsu-theme-toggle]"),true,"phone: theme follows brand");
        await tab();
        assert.equal(await focused("[data-eigetsu-menu-toggle]"),true,"phone: menu follows theme");
      }else{
        assert.equal(await focused("#eigetsu-primary-nav a,#eigetsu-primary-nav [data-eigetsu-nav-trigger]"),true,"desktop: navigation follows brand");
        assert.equal(await evaluate('!!(document.querySelector("#eigetsu-primary-nav").compareDocumentPosition(document.querySelector(".eigetsu-theme-slot"))&Node.DOCUMENT_POSITION_FOLLOWING)'),true,"desktop: theme follows navigation");
      }
      if(width<600){
        await mouseClick("#viewer-tools summary");
        assert.equal(await evaluate('document.querySelector("#viewer-tools").open'),true);
        await mouseClick("[data-eigetsu-menu-toggle]");
        assert.equal(await evaluate('document.querySelector("[data-eigetsu-menu-toggle]").getAttribute("aria-expanded")'),"true");
      }
    }
    await send("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  });
  await t.test("orbit survives a folder and session tab round trip",async()=>{
    await navigate("?case=camera");
    await ensurePreview();
    await mouseClick("#files-tab");await row("Procedural gate");await title("Procedural gate");
    const rect=await evaluate('(()=>{const r=document.querySelector("#model-canvas").getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,scale:1};})()');
    await new Promise(r=>setTimeout(r,200));
    const initial=(await send("Page.captureScreenshot",{format:"png",clip:rect})).data;
    const x=rect.x+rect.width/2,y=rect.y+rect.height/2;
    await send("Input.dispatchMouseEvent",{type:"mousePressed",x,y,button:"left",clickCount:1});
    await send("Input.dispatchMouseEvent",{type:"mouseMoved",x:x+65,y:y+25,button:"left",buttons:1});
    await send("Input.dispatchMouseEvent",{type:"mouseReleased",x:x+65,y:y+25,button:"left",clickCount:1});
    await new Promise(r=>setTimeout(r,200));
    const before=(await send("Page.captureScreenshot",{format:"png",clip:rect})).data;
    assert.notEqual(digest(before),digest(initial),"orbit changes the rendered view");
    await mouseClick("#folder-tab");
    await ensurePreview();
    await mouseClick("#files-tab");await title("Procedural gate");
    await new Promise(r=>setTimeout(r,200));
    const after=(await send("Page.captureScreenshot",{format:"png",clip:rect})).data;
    assert.equal(digest(after),digest(before),"same camera after returning to session");
  });
  await t.test("plain visit, direct demo link and history",async()=>{
    await navigate("?case=plain");
    assert.equal(await evaluate('document.querySelector("#preview-panel").hidden'),true,"plain visit does not preview the sample automatically");
    await ensurePreview();
    await title("No asset selected");
    assert.equal(await evaluate('document.querySelectorAll("#library-list .asset-row[aria-current=true]").length'),0,"direct Preview selects nothing");
    await mouseClick("#files-tab");await row("Wave pattern");await title("Wave pattern");
    await hashHas("demo:demo-texture");
    const back=await send("Page.getNavigationHistory");
    await send("Page.navigateToHistoryEntry",{entryId:back.entries[back.currentIndex-1].id});
    await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="No asset selected"&&document.querySelector("#texture-wrap").hidden'),"back to no selection");
    await send("Page.navigateToHistoryEntry",{entryId:back.entries[back.currentIndex].id});
    await title("Wave pattern");
  });
  await t.test("direct demo links work without a folder",async()=>{
    await navigate("?case=direct#asset=demo:demo-texture");await title("Wave pattern");
    assert.equal(await evaluate('document.querySelector("#notice").textContent.startsWith("Deep link:")'),false);
    await navigate("?case=direct-model#asset=demo:demo-model");
    await waitFor(()=>evaluate('document.querySelector("#files-tab").getAttribute("aria-pressed")==="true"'),"direct model session");
  });
  await t.test("demo Recent entries reopen",async()=>{
    await navigate("?case=recent");
    await ensurePreview();
    await mouseClick("#files-tab");await row("Procedural gate");await title("Procedural gate");
    await row("Wave pattern");await title("Wave pattern");
    await mouseClick("#recent-tab");
    await waitFor(()=>evaluate('[...document.querySelectorAll("#library-list .asset-row")].some(x=>x.textContent.includes("Procedural gate"))'),"recent gate");
    await row("Procedural gate");await title("Procedural gate");await hashHas("demo:demo-model");
  });
  await t.test("personal labels preserve folder Recent identity and reopening",async()=>{
    await navigate("?case=label");
    const bytes=g1m().toString("base64");
    await evaluate(`(() => {
      const file=new File([Uint8Array.from(atob(${JSON.stringify(bytes)}),c=>c.charCodeAt(0))],"12345678.g1m",{lastModified:1700000000000});
      Object.defineProperty(file,"webkitRelativePath",{value:"Synthetic/12345678.g1m"});
      const dt=new DataTransfer();dt.items.add(file);
      const input=document.querySelector("#folder-input");input.files=dt.files;input.dispatchEvent(new Event("change"));return true;
    })()`);
    await mouseClick("#folder-tab");
    await waitFor(()=>evaluate('[...document.querySelectorAll("#library-list .asset-row")].some(x=>x.textContent.includes("12345678.g1m"))'),"synthetic folder indexed");
    await row("12345678.g1m");await title("12345678.g1m");
    await waitFor(()=>evaluate('!document.querySelector("#label-model").disabled'),"label enabled");
    await mouseClick("#inspector-tab-model");
    await evaluate('document.querySelector("#label-model").click();true');
    await evaluate('document.querySelector("#label-name").value="Named fixture";document.querySelector("#label-evidence").value="Synthetic test";document.querySelector("#label-form").requestSubmit();true');
    await mouseClick("#folder-tab");
    await row("12345678.g1m");await title("12345678.g1m");
    await mouseClick("#recent-tab");
    await waitFor(()=>evaluate('[...document.querySelectorAll("#library-list .asset-row")].some(x=>x.textContent.includes("12345678.g1m"))'),"labeled recent");
    await row("12345678.g1m");
    await waitFor(()=>evaluate('document.querySelector("#files-tab").getAttribute("aria-pressed")==="true"'),"reopened labeled file");
    await mouseClick("#recent-tab");
    await waitFor(()=>evaluate('[...document.querySelectorAll("#library-list .asset-row")].some(x=>x.textContent.includes("12345678.g1m"))'),"recent after reopen");
  });
});
