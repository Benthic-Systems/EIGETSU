// SPDX-License-Identifier: GPL-3.0-only
// Browser navigation regressions using procedural previews and synthetic files.
import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createServer} from "node:http";
import {readFile, mkdtemp, realpath, rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {browserAssets as assets} from "../tools/modules.mjs";
import {g1m} from "./fixtures.mjs";

const digest = value => createHash("sha256").update(value).digest("hex");

test("Navigation regressions with synthetic assets", {timeout:600000}, async t => {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "navigation-regression-"));
  const server = createServer(async (req, res) => {
    const name = new URL(req.url, "http://127.0.0.1").pathname.slice(1) || "index.html";
    if (req.method !== "GET" || !assets.has(name)) { res.writeHead(404).end(); return; }
    try {
      let bytes;
      if (name.startsWith("fonts/")) {
        try { bytes = await readFile(new URL("../" + name, import.meta.url)); }
        catch (error) { if (error.code !== "ENOENT") throw error; bytes = await readFile(new URL("../../../website/" + name, import.meta.url)); }
      } else bytes = await readFile(new URL("../src/" + name, import.meta.url));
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
    try { return await evaluate('!!document.querySelector("#mode-standard") && !document.querySelector("#folder-remember").disabled'); }
    catch (error) { ready.lastError = error.message; return false; }
  }, "viewer init").catch(async error => {
    let state = null;
    try { state = await evaluate('({href:location.href,mode:!!document.querySelector("#mode-standard"),remember:document.querySelector("#folder-remember")?.disabled,readyState:document.readyState})'); } catch {}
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
      el.scrollIntoView?.({block:"center"});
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
  const row = async name => {
    const found = await evaluate(`(() => {
      const el=[...document.querySelectorAll("#library-list .asset-row")].find(x=>x.textContent.includes(${JSON.stringify(name)}));
      if(!el)return false;
      el.dataset.testRow="target";return true;
    })()`);
    assert.ok(found,"row exists: "+name);
    await mouseClick('[data-test-row="target"]');
    await evaluate('document.querySelectorAll("[data-test-row]").forEach(x=>delete x.dataset.testRow);true');
  };
  const title = name => waitFor(()=>evaluate(`document.querySelector("#asset-title").textContent===${JSON.stringify(name)}`),"title "+name);
  const hashHas = value => waitFor(()=>evaluate(`new URLSearchParams(location.hash.slice(1)).get("asset")===${JSON.stringify(value)}`),"hash "+value);
  await t.test("first-time sample workflow on desktop and phone",async()=>{
    for(const [width,height] of [[1920,1080],[390,844]]){
      await send("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:false});
      await navigate("?case=first-use-"+width);
      assert.equal(await evaluate('!document.querySelector("#folder-panel").hidden'),true);
      assert.deepEqual(await evaluate('[...document.querySelectorAll(".viewer-steps strong")].map(x=>x.textContent)'),["Open","Browse","Preview"]);
      await mouseClick("#try-sample");
      await title("Procedural gate");
      if(width<600){
        await waitFor(()=>evaluate('document.querySelector(".workspace").dataset.mobilePanel==="preview"'),"phone preview");
        await mouseClick("#mobile-inspector-toggle");
      }
      await mouseClick("#inspector-tab-model");
      assert.equal(await evaluate('document.querySelector("#inspector-tab-model").getAttribute("aria-selected")'),"true");
      await mouseClick("#mode-research");
      assert.equal(await evaluate('!document.querySelector("#research-area").hidden'),true);
      await mouseClick("#mode-standard");
    }
    await send("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  });
  await t.test("orbit survives a folder and session tab round trip",async()=>{
    await navigate("?case=camera");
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
    await mouseClick("#folder-tab");await mouseClick("#files-tab");await title("Procedural gate");
    await new Promise(r=>setTimeout(r,200));
    const after=(await send("Page.captureScreenshot",{format:"png",clip:rect})).data;
    assert.equal(digest(after),digest(before),"same camera after returning to session");
  });
  await t.test("plain visit, direct demo link and history",async()=>{
    await navigate("?case=plain");
    await mouseClick("#files-tab");await row("Wave pattern");await title("Wave pattern");
    await hashHas("demo:demo-texture");
    const back=await send("Page.getNavigationHistory");
    await send("Page.navigateToHistoryEntry",{entryId:back.entries[back.currentIndex-1].id});
    await waitFor(()=>evaluate('document.querySelector("#asset-title").textContent==="Procedural gate"'),"back to gate");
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
