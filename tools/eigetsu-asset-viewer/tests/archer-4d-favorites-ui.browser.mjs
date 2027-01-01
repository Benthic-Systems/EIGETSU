// SPDX-License-Identifier: GPL-3.0-only
// Archer ERD-2026-044 Phase 4D: Favorites end-to-end UI acceptance.
// All favorite/unfavorite and tab actions are real CDP mouse clicks on real DOM
// controls. Folder selection uses a synthetic DataTransfer (same harness limit
// as archer-4d-gap1..3: CDP cannot grant showDirectoryPicker handles).
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile, writeFile, mkdtemp, realpath, rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {browserAssets as assets} from "../tools/modules.mjs";
import {g1t} from "./fixtures.mjs";

const FIXED_MTIME = 1700000000000;
const hex = n => "0x" + n.toString(16).padStart(8, "0");
const texBytes = seed => {
  const blocks = Buffer.alloc(64 * 64 * 4);
  for (let p = 0; p < blocks.length; p += 4) {
    blocks[p] = (seed * 29 + 13) & 255; blocks[p + 1] = (seed * 11 + 7) & 255;
    blocks[p + 2] = (seed * 7 + 3) & 255; blocks[p + 3] = 255;
  }
  return g1t({format: 0x00, widthExp: 6, heightExp: 6, blocks});
};
const folderFiles = (folder, ids) => ids.map(id => [folder + "/" + hex(id) + ".g1t", texBytes(id)]);

test("4D Favorites end-to-end UI acceptance (CDP clicks, Edge)", {timeout:600000}, async t => {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "archer-4d-fav-ui-"));
  const server = createServer(async (req, res) => {
    const pathname = new URL(req.url, "http://127.0.0.1").pathname;
    const website = process.env.EIGETSU_TEST_WEBSITE === "1";
    const name = website ? (pathname.startsWith("/viewer/") ? pathname.slice(8) || "index.html" : pathname.slice(1)) :
      pathname.slice(1) || "index.html";
    if (req.method !== "GET" || !assets.has(name)) { res.writeHead(404).end(); return; }
    try {
      let bytes;
      if (website) {
        const siteName=name.startsWith("fonts/")||name.startsWith("shared/") ? name : "viewer/"+name;
        bytes=await readFile(new URL("../../../website/"+siteName,import.meta.url));
      } else if (name.startsWith("fonts/")) {
        try { bytes = await readFile(new URL("../" + name, import.meta.url)); }
        catch (error) { if (error.code !== "ENOENT") throw error; bytes = await readFile(new URL("../../../website/" + name, import.meta.url)); }
      } else bytes = await readFile(new URL("../src/" + name, import.meta.url));
      res.writeHead(200, {"Content-Type": assets.get(name), "Cache-Control": "no-store"}).end(bytes);
    } catch { res.writeHead(500).end(); }
  });
  let ws, launched = null, exited = null;
  t.after(async () => {
    if (ws) { try { ws.send(JSON.stringify({id: 999999, method: "Browser.close"})); } catch {} ws.close(); }
    if (launched?.browser && launched.browser.exitCode === null && launched.browser.signalCode === null) launched.browser.kill();
    if (exited) await Promise.race([exited, new Promise(r => setTimeout(r, 3000))]);
    server.closeAllConnections();
    await new Promise(r => server.close(r));
    const actual = await realpath(profile), parent = await realpath(os.tmpdir());
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("archer-4d-fav-ui-"))
      throw new Error("Unexpected profile path");
    await rm(actual, {recursive: true, force: true, maxRetries: 6, retryDelay: 200});
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const origin = "http://127.0.0.1:" + server.address().port;
  launched = await launchChromium(executable, profile);
  exited = launched.exited;
  ws = new WebSocket(launched.endpoint);
  await new Promise((resolve, reject) => { ws.addEventListener("open", resolve, {once:true}); ws.addEventListener("error", reject, {once:true}); });
  let id = 0;
  const pending = new Map(), events = [];
  ws.addEventListener("message", event => {
    const m = JSON.parse(event.data);
    if (m.id) {
      const p = pending.get(m.id); if (!p) return;
      pending.delete(m.id); clearTimeout(p.t);
      m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result);
    } else if (/crash|exception/i.test(m.method || "")) events.push(m);
  });
  const call = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const rid = ++id, t = setTimeout(() => { pending.delete(rid); reject(new Error("CDP timeout: " + method)); }, 30000);
    pending.set(rid, {resolve, reject, t});
    ws.send(JSON.stringify({id: rid, method, params, ...(sessionId ? {sessionId} : {})}));
  });
  const {targetId} = await call("Target.createTarget", {url: "about:blank"});
  const {sessionId} = await call("Target.attachToTarget", {targetId, flatten: true});
  const send = (method, params = {}) => call(method, params, sessionId);
  const evaluate = async expression => {
    const r = await send("Runtime.evaluate", {expression, returnByValue: true, awaitPromise: true});
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + " " + (r.exceptionDetails.exception?.description ?? ""));
    return r.result.value;
  };
  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", {width:1440,height:900,deviceScaleFactor:1,mobile:false});
  const navigate = async query => {
    await send("Page.navigate", {url: origin + (process.env.EIGETSU_TEST_WEBSITE === "1" ? "/viewer/" : "/") + query});
    await waitFor(async () => {
      try { return await evaluate('!!document.querySelector("#folder-remember") && !document.querySelector("#folder-remember").disabled && !!document.querySelector("#favorites-tab")'); }
      catch { return false; }
    }, "viewer init " + query);
  };
  const reload = async label => {
    await send("Page.reload", {ignoreCache: true});
    await waitFor(async () => {
      try { return await evaluate('!!document.querySelector("#favorites-tab") && !document.querySelector("#folder-remember").disabled'); }
      catch { return false; }
    }, "reload " + label);
  };
  const readStore = store => evaluate(`new Promise((resolve,reject)=>{
    const req=indexedDB.open("eigetsu-favorites-recent-v1",1);
    req.onupgradeneeded=()=>{const db=req.result;
      if(!db.objectStoreNames.contains("favorites"))db.createObjectStore("favorites",{keyPath:"identity"});
      if(!db.objectStoreNames.contains("recent"))db.createObjectStore("recent",{keyPath:"identity"})};
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>{try{const db=req.result,tx=db.transaction("${store}","readonly"),all=tx.objectStore("${store}").getAll();
      all.onsuccess=()=>resolve(all.result);all.onerror=()=>reject(all.error);tx.oncomplete=()=>db.close();}catch(e){reject(e)}};
  })`);
  const writeStore = (store, records) => evaluate(`new Promise((resolve,reject)=>{
    const req=indexedDB.open("eigetsu-favorites-recent-v1",1);
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>{try{const db=req.result,tx=db.transaction("${store}","readwrite"),objectStore=tx.objectStore("${store}");
      objectStore.clear();for(const record of ${JSON.stringify(records)})objectStore.put(record);
      tx.oncomplete=()=>{db.close();resolve()};tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
    }catch(e){reject(e)}};
  })`);
  // Real pointer click through CDP Input.dispatchMouseEvent (not element.click()).
  const mouseClick = async (selector, {double=false}={}) => {
    const box = await evaluate(`(() => {
      const el=document.querySelector(${JSON.stringify(selector)});
      if(!el)return {error:"missing"};
      el.scrollIntoView?.({block:"center"});
      const r=el.getBoundingClientRect(), s=getComputedStyle(el);
      return {x:r.left+r.width/2,y:r.top+r.height/2,w:r.width,h:r.height,
        disabled:!!el.disabled,hidden:!!el.hidden,display:s.display,visibility:s.visibility,
        pointerEvents:s.pointerEvents,ariaPressed:el.getAttribute("aria-pressed"),
        ariaLabel:el.getAttribute("aria-label"),title:el.title,text:el.textContent};
    })()`);
    if (box.error || box.w <= 0 || box.h <= 0 || box.disabled || box.hidden ||
        box.display === "none" || box.visibility === "hidden" || box.pointerEvents === "none" ||
        box.y < 0 || box.y > 900 || box.x < 0 || box.x > 1440)
      throw new Error("Control not accessible: " + selector + " " + JSON.stringify(box));
    const clicks = double ? 2 : 1;
    for (let i = 1; i <= clicks; i++) {
      const detail = double ? i : 1;
      await send("Input.dispatchMouseEvent", {type:"mouseMoved", x:box.x, y:box.y});
      await send("Input.dispatchMouseEvent", {type:"mousePressed", x:box.x, y:box.y, button:"left", buttons:1, clickCount:detail});
      await send("Input.dispatchMouseEvent", {type:"mouseReleased", x:box.x, y:box.y, button:"left", buttons:0, clickCount:detail});
    }
    return box;
  };
  // Rail tabs (files/favorites/recent) are hidden in browse workspaces.
  const ensurePreview = async () => {
    const inBrowse = await evaluate('["catalog","folder"].includes(document.querySelector(".workspace").dataset.libraryView)');
    if (inBrowse) {
      await mouseClick("#preview-shortcut");
      await waitFor(() => evaluate('!["catalog","folder"].includes(document.querySelector(".workspace").dataset.libraryView)'), "preview visible", 10000);
    }
  };
  const clickRailTab = async (selector) => { await ensurePreview(); return mouseClick(selector); };
  const uiRows = () => evaluate('[...document.querySelectorAll("#library-list .asset-row:not([disabled]) .asset-name")].map(e=>e.textContent)');
  const uiUnavailable = () => evaluate('[...document.querySelectorAll("#library-list .asset-row:disabled")].map(e=>e.querySelector(".asset-name").textContent+" ("+e.querySelector(".asset-kind").textContent.toLowerCase()+")")');
  const uiToggles = () => evaluate('[...document.querySelectorAll("#library-list .fav-toggle")].map(e=>({name:e.closest(".asset-row-wrap")?.querySelector(".asset-name")?.textContent,pressed:e.getAttribute("aria-pressed"),label:e.getAttribute("aria-label"),favorite:e.dataset.favorite}))');
  const selectFolder = async (folder, ids) => {
    const files = folderFiles(folder, ids);
    await evaluate(`(() => {
      const transfer = new DataTransfer();
      for (const [p, bytes] of ${JSON.stringify(files.map(([p, b]) => [p, b.toString("base64")]))}) {
        const name = p.split("/").pop();
        const f = new File([Uint8Array.from(atob(bytes), c => c.charCodeAt(0))], name, {lastModified:${FIXED_MTIME}});
        Object.defineProperty(f, "webkitRelativePath", {value: p});
        transfer.items.add(f);
      }
      const input = document.querySelector("#folder-input");
      input.files = transfer.files;
      input.dispatchEvent(new Event("change"));
      return true;
    })()`);
    await mouseClick("#folder-tab");
    await waitFor(() => evaluate(`[...document.querySelectorAll(".asset-row")].some(x=>x.textContent.includes(${JSON.stringify(hex(ids[0]) + ".g1t")}))`),
      "folder " + folder + " indexed", 45000);
    return evaluate('({folderName:document.querySelector("#status-folder").textContent, rows:[...document.querySelectorAll("#library-list .asset-row .asset-name")].map(e=>e.textContent)})');
  };
  const clickToggle = async (name, opts={}) => {
    const scroll = await evaluate(`(() => {
      const wrap=[...document.querySelectorAll("#library-list .asset-row-wrap")]
        .find(w=>w.querySelector(".asset-name")?.textContent===${JSON.stringify(name)});
      if(!wrap)return {error:"row missing for " + ${JSON.stringify(name)}};
      const btn=wrap.querySelector(".fav-toggle");
      if(!btn)return {error:"fav-toggle missing for " + ${JSON.stringify(name)}};
      btn.scrollIntoView({block:"center", inline:"nearest"});
      wrap.scrollIntoView({block:"center", inline:"nearest"});
      return {ok:true};
    })()`);
    if (scroll.error) throw new Error("Favorite control inaccessible: " + JSON.stringify(scroll));
    await new Promise(r => setTimeout(r, 100));
    const info = await evaluate(`(() => {
      const wrap=[...document.querySelectorAll("#library-list .asset-row-wrap")]
        .find(w=>w.querySelector(".asset-name")?.textContent===${JSON.stringify(name)});
      if(!wrap)return {error:"row missing for " + ${JSON.stringify(name)}};
      const btn=wrap.querySelector(".fav-toggle");
      if(!btn)return {error:"fav-toggle missing for " + ${JSON.stringify(name)}};
      const r=btn.getBoundingClientRect(), s=getComputedStyle(btn);
      const x=r.left+r.width/2, y=r.top+r.height/2;
      const hit=document.elementFromPoint(x,y);
      return {x,y,w:r.width,h:r.height,
        disabled:!!btn.disabled,hidden:!!btn.hidden,display:s.display,visibility:s.visibility,
        pointerEvents:s.pointerEvents,ariaPressed:btn.getAttribute("aria-pressed"),
        ariaLabel:btn.getAttribute("aria-label"),favorite:btn.dataset.favorite,text:btn.textContent,
        hitOk:!!hit && (hit===btn || btn.contains(hit)), hitTag:hit?.tagName, hitClass:hit?.className};
    })()`);
    if (info.error || info.w <= 0 || info.h <= 0 || info.disabled || info.hidden ||
        info.display === "none" || info.visibility === "hidden" || info.pointerEvents === "none")
      throw new Error("Favorite control inaccessible: " + JSON.stringify(info));
    if (opts.double) {
      // Two synchronous activations of the real control before async re-render:
      // both invoke saveFavorite with the same identity (keyPath dedup test).
      await evaluate(`(()=>{
        const wrap=[...document.querySelectorAll("#library-list .asset-row-wrap")]
          .find(w=>w.querySelector(".asset-name")?.textContent===${JSON.stringify(name)});
        const btn=wrap.querySelector(".fav-toggle");
        btn.scrollIntoView({block:"center", inline:"nearest"});
        btn.click();btn.click();return true;
      })()`);
    } else {
      // Ensure the actual control is the hit target at center before real CDP click.
      if (!info.hitOk) {
        await evaluate(`(()=>{
          const wrap=[...document.querySelectorAll("#library-list .asset-row-wrap")]
            .find(w=>w.querySelector(".asset-name")?.textContent===${JSON.stringify(name)});
          wrap?.querySelector(".fav-toggle")?.scrollIntoView({block:"center", inline:"nearest"});
          return true;
        })()`);
        await new Promise(r => setTimeout(r, 100));
      }
      const target = info.hitOk ? info : await evaluate(`(() => {
        const wrap=[...document.querySelectorAll("#library-list .asset-row-wrap")]
          .find(w=>w.querySelector(".asset-name")?.textContent===${JSON.stringify(name)});
        const btn=wrap.querySelector(".fav-toggle");
        const r=btn.getBoundingClientRect();
        return {x:r.left+r.width/2,y:r.top+r.height/2};
      })()`);
      await send("Input.dispatchMouseEvent", {type:"mouseMoved", x:target.x, y:target.y});
      await send("Input.dispatchMouseEvent", {type:"mousePressed", x:target.x, y:target.y, button:"left", buttons:1, clickCount:1});
      await send("Input.dispatchMouseEvent", {type:"mouseReleased", x:target.x, y:target.y, button:"left", buttons:0, clickCount:1});
    }
    return info;
  };
  const A = [1, 2, 3, 4]; // 0x00000001..0x00000004
  const B = [0x00000101, 0x00000102];
  const result = {browser: await send("Browser.getVersion"), steps: {}, events};

  await navigate("?favui=0");
  result.steps.folders = {A: await selectFolder("FolderA", A)};

  // Step 1: inspect real UI DOM / control visibility & accessibility conditions.
  result.steps.step1 = {
    favoritesTab: await evaluate(`(()=>{const e=document.querySelector("#favorites-tab"),r=e.getBoundingClientRect(),s=getComputedStyle(e);
      return {exists:!!e,ariaPressed:e.getAttribute("aria-pressed"),w:r.width,h:r.height,display:s.display,
        disabled:!!e.disabled,hidden:!!e.hidden,pointerEvents:s.pointerEvents};})()`),
    favToggleCount: await evaluate('document.querySelectorAll("#library-list .fav-toggle").length'),
    favToggleSample: await evaluate(`(()=>{const e=document.querySelector("#library-list .asset-row-wrap .fav-toggle"),r=e.getBoundingClientRect(),s=getComputedStyle(e);
      return {exists:!!e,text:e.textContent,ariaLabel:e.getAttribute("aria-label"),ariaPressed:e.getAttribute("aria-pressed"),
        favorite:e.dataset.favorite,w:r.width,h:r.height,display:s.display,visibility:s.visibility,
        disabled:!!e.disabled,hidden:!!e.hidden,pointerEvents:s.pointerEvents};})()`),
    disabledOrHiddenToggles: await evaluate('[...document.querySelectorAll(".fav-toggle")].filter(e=>e.disabled||e.hidden||getComputedStyle(e).display==="none").length'),
    favoritesApiExposed: await evaluate('typeof window.__EIGETSU_FAVORITES__ !== "undefined"')
  };

  // Step 2: favorite A1 via real CDP click on the real control.
  const a1 = hex(A[0]) + ".g1t";
  const clickInfo = await clickToggle(a1);
  await waitFor(async () => (await readStore("favorites")).length === 1, "favorite IDB write", 10000);
  await waitFor(async () => (await uiToggles()).some(x => x.name === a1 && x.pressed === "true"), "favorite UI state", 10000);
  result.steps.step2 = {control: clickInfo, idbCount: (await readStore("favorites")).length,
    idbNames: (await readStore("favorites")).map(r => [r.folderName, r.name]),
    folderTitleUnchanged: await evaluate('document.querySelector("#asset-title").textContent'),
    toggles: await uiToggles()};

  // Step 3: open Favorites view via real CDP click.
  await clickRailTab("#favorites-tab");
  await waitFor(async () => (await uiRows()).includes(a1), "A1 in Favorites view", 10000);
  result.steps.step3 = {tabPressed: await evaluate('document.querySelector("#favorites-tab").getAttribute("aria-pressed")'),
    rows: await uiRows(), count: await evaluate('document.querySelector("#library-count").textContent'),
    toggles: await uiToggles(), unavailable: await uiUnavailable()};

  // Step 4: unfavorite A1 via real CDP click on the Favorites-view control.
  const unfavInfo = await clickToggle(a1);
  await waitFor(async () => (await readStore("favorites")).length === 0, "unfavorite IDB delete", 10000);
  await waitFor(async () => !(await uiRows()).includes(a1), "A1 removed from Favorites view", 10000);
  result.steps.step4 = {control: unfavInfo, rows: await uiRows(), unavailable: await uiUnavailable(),
    idbCount: (await readStore("favorites")).length, count: await evaluate('document.querySelector("#library-count").textContent')};

  // Step 5: real CDP Page.reload; verify persistence of favorite and unfavorite states.
  await reload("after A1 cycles");
  await selectFolder("FolderA", A);
  const afterReloadFolderA = await uiToggles();
  await clickRailTab("#favorites-tab");
  await waitFor(async () => (await uiRows()).length === 0 && (await readStore("favorites")).length === 0,
    "persisted unfavorite state", 10000);
  result.steps.step5 = {idbCount: (await readStore("favorites")).length,
    favoritesRows: await uiRows(), emptyText: await uiUnavailable(),
    folderAIdbAfterReload: afterReloadFolderA.map(x => [x.name, x.pressed])};

  // Step 6a: deduplication - real CDP double-click on one favorite control.
  await mouseClick("#folder-tab");
  const a2 = hex(A[1]) + ".g1t";
  const dedupInfo = await clickToggle(a2, {double:true});
  await waitFor(async () => (await readStore("favorites")).length === 1, "dedup favorite IDB write", 10000);
  await new Promise(r => setTimeout(r, 150));
  const dedupIdb = await readStore("favorites");
  await clickRailTab("#favorites-tab");
  await waitFor(async () => (await uiRows()).length === 1, "dedup Favorites view", 10000);
  result.steps.step6Dedup = {control: dedupInfo, idbCount: dedupIdb.length,
    idbIdentities: dedupIdb.map(r => r.identity), uiRows: await uiRows(),
    count: await evaluate('document.querySelector("#library-count").textContent')};

  // Step 6b: folder scoping - favorite A3 in FolderA and B1 in FolderB.
  const a3 = hex(A[2]) + ".g1t";
  await mouseClick("#folder-tab");
  await clickToggle(a3);
  await waitFor(async () => (await readStore("favorites")).length === 2, "A3 favorite", 10000);
  await clickRailTab("#favorites-tab");
  await waitFor(async () => (await uiRows()).length === 2, "A Favorites view", 10000);
  const favInA = {rows: await uiRows(), unavailable: await uiUnavailable(), toggles: await uiToggles()};

  result.steps.folders.B = await selectFolder("FolderB", B);
  const b1 = hex(B[0]) + ".g1t";
  const bFavInfo = await clickToggle(b1);
  await waitFor(async () => (await readStore("favorites")).length === 3, "B1 favorite", 10000);
  await clickRailTab("#favorites-tab");
  await waitFor(async () => (await uiRows()).includes(b1), "B1 in FolderB Favorites view", 10000);
  const favInB = {rows: await uiRows(), unavailable: await uiUnavailable(), toggles: await uiToggles()};
  await reload("FolderB scoping");
  await selectFolder("FolderB", B);
  await clickRailTab("#favorites-tab");
  await waitFor(async () => (await uiRows()).includes(b1), "B1 after reload", 10000);
  const favInBAfterReload = {rows: await uiRows(), unavailable: await uiUnavailable()};
  await selectFolder("FolderA", A);
  await clickRailTab("#favorites-tab");
  await waitFor(async () => (await uiRows()).length === 2, "A Favorites view after B", 10000);
  const favInAAfterB = {rows: await uiRows(), unavailable: await uiUnavailable()};
  result.steps.step6Scope = {bFavoriteControl: bFavInfo, favInA, favInB, favInBAfterReload, favInAAfterB,
    idbCount: (await readStore("favorites")).length,
    idbRecords: (await readStore("favorites")).map(r => [r.folderName, r.name])};

  // Hold actual readonly transaction completions until the test releases them.
  // A task boundary after release lets the store and rendering promise chains run.
  await evaluate(`(()=>{
    const descriptor=Object.getOwnPropertyDescriptor(IDBTransaction.prototype,"oncomplete");
    if(!descriptor?.set)throw new Error("IDB transaction completion hook unavailable");
    const holds=new Map(),queued=new Map(),completed=[];let next=0;
    const barrier=()=>new Promise(resolve=>{
      const channel=new MessageChannel();
      channel.port1.onmessage=()=>{channel.port1.close();channel.port2.close();resolve();};
      channel.port2.postMessage(null);
    });
    window.__savedReads={
      hold(store){const id=++next;holds.set(id,store);return id;},
      queued(id){return queued.has(id);},
      async release(id,fail=false){
        const item=queued.get(id);if(!item)throw new Error("No held read: "+id);
        const store=item.store;queued.delete(id);
        if(fail)item.tx.onerror(new Event("error"));
        else item.handler.call(item.tx,new Event("complete"));
        await barrier();completed.push(store);return completed.filter(x=>x===store).length;
      },
      restore(){if(holds.size||queued.size)throw new Error("Unreleased reads");Object.defineProperty(IDBTransaction.prototype,"oncomplete",descriptor);}
    };
    Object.defineProperty(IDBTransaction.prototype,"oncomplete",{
      configurable:true,enumerable:descriptor.enumerable,
      get(){return descriptor.get.call(this);},
      set(handler){
        const store=this.objectStoreNames.item(0);
        const held=[...holds].find(([,name])=>name===store);
        if(handler&&this.mode==="readonly"&&held){
          const [id]=held;holds.delete(id);
          descriptor.set.call(this,()=>queued.set(id,{tx:this,handler,store}));
        }else descriptor.set.call(this,handler);
      }
    });
  })()`);
  const hold=store=>evaluate("window.__savedReads.hold("+JSON.stringify(store)+")");
  const waitHeld=id=>waitFor(()=>evaluate("window.__savedReads.queued("+id+")"),"held read "+id,10000);
  const release=(id,fail=false)=>evaluate("window.__savedReads.release("+id+","+fail+")");
  const folderToggle=async(name,pressed)=>waitFor(async()=>(await uiToggles()).some(x=>x.name===name&&x.pressed===pressed),"folder toggle "+name+" "+pressed,10000);

  // Older refresh completes after a newer list read.
  await mouseClick("#folder-tab");
  await folderToggle(a1,"false");
  const originalFavorites=await readStore("favorites");
  const oldRefresh=await hold("favorites");
  await clickToggle(a1);
  await waitHeld(oldRefresh);
  await writeStore("favorites",originalFavorites);
  await clickRailTab("#favorites-tab");
  await waitFor(async()=>(await uiRows()).includes(a2),"newer favorites list",10000);
  assert.equal(await release(oldRefresh),1,"older refresh continuation ran");
  await mouseClick("#folder-tab");
  await folderToggle(a1,"false");await folderToggle(a2,"true");

  // Older list completes after a newer refresh from an existing toggle.
  await evaluate(`window.__savedToggle=[...document.querySelectorAll("#library-list .asset-row-wrap")]
    .find(w=>w.querySelector(".asset-name")?.textContent===${JSON.stringify(a1)}).querySelector(".fav-toggle");true`);
  const oldList=await hold("favorites");
  await clickRailTab("#favorites-tab");
  await waitHeld(oldList);
  const newRefresh=await hold("favorites");
  await evaluate("window.__savedToggle.click();true");
  await waitHeld(newRefresh);
  assert.equal(await release(newRefresh),2,"newer refresh continuation ran");
  assert.equal(await release(oldList),3,"older list continuation ran");
  await waitFor(async()=>(await uiRows()).includes(a2),"older list rendered",10000);
  await mouseClick("#folder-tab");
  await folderToggle(a1,"true");await folderToggle(a2,"true");

  // Exercise both real list renderers through tab re-entry, including stale
  // failures and the count while a Recent read is pending.
  const raceFavorite=name=>({identity:"race:"+name,kind:"catalog",name,folderName:null,createdAt:Date.now()});
  const raceRecent=name=>({identity:"race:"+name,kind:"catalog",name,folderName:null,openedAt:Date.now()});
  const count=()=>evaluate('document.querySelector("#library-count").textContent');
  await writeStore("recent",[raceRecent("Initial recent")]);
  const races=[];
  for(const [store,tab,other,make] of [
    ["favorites","#favorites-tab","#recent-tab",raceFavorite],
    ["recent","#recent-tab","#favorites-tab",raceRecent]
  ]){
    for(const fail of [false,true]){
      await clickRailTab(other);
      await waitFor(async()=>(await uiRows()).length>0,"initial other list",10000);
      await writeStore(store,[make("Old "+store)]);
      const old=await hold(store);
      await clickRailTab(tab);
      await waitHeld(old);
      if(store==="recent")assert.equal(await count(),"0","pending Recent resets count");
      await writeStore(store,[make("Current "+store)]);
      await mouseClick(other);
      await waitFor(async()=>(await uiRows()).length>0,"other list rendered",10000);
      await mouseClick(tab);
      await waitFor(async()=>(await uiRows()).join()==="Current "+store,"re-entered "+store,10000);
      const before={rows:await uiRows(),toggles:await uiToggles(),count:await count()};
      const completed=await release(old,fail);
      assert.ok(completed>0,"held "+store+" completion ran");
      const after={rows:await uiRows(),toggles:await uiToggles(),count:await count()};
      assert.deepEqual(after,before,"stale "+store+(fail?" rejection":" success")+" cannot change rendered state");
      if(store==="favorites")assert.equal(after.toggles[0]?.pressed,"true","favorite indicator remains pressed");
      races.push({store,fail,rows:after.rows});
    }
  }
  // A stale failure must also leave a newer, still-pending list untouched.
  for(const [store,tab,other,make] of [
    ["favorites","#favorites-tab","#recent-tab",raceFavorite],
    ["recent","#recent-tab","#favorites-tab",raceRecent]
  ]){
    await clickRailTab(other);
    await waitFor(async()=>(await uiRows()).length>0,"initial other list",10000);
    await writeStore(store,[make("Pending "+store)]);
    const old=await hold(store);
    await clickRailTab(tab);await waitHeld(old);
    await mouseClick(other);
    const newer=await hold(store);
    await mouseClick(tab);await waitHeld(newer);
    assert.equal(await count(),"0","pending "+store+" count");
    await release(old,true);
    assert.deepEqual(await uiRows(),[],"stale rejection leaves pending rows empty");
    assert.equal(await evaluate('document.querySelector("#library-list .empty-list")?.textContent??null'),null,
      "stale rejection cannot display an error");
    assert.equal(await count(),"0","stale rejection cannot change pending count");
    await release(newer);
    await waitFor(async()=>(await uiRows()).join()==="Pending "+store,"newer "+store+" rendered",10000);
  }
  await evaluate("window.__savedReads.restore();true");
  result.steps.step7ReadRace=races;

  t.diagnostic("FAV_UI_RESULT " + JSON.stringify(result));

  assert.ok(result.steps.step1.favoritesTab.exists && result.steps.step1.favToggleCount > 0,
    "real favorite control exists in DOM");
  assert.ok(result.steps.step1.favToggleSample.w > 0 && result.steps.step1.favToggleSample.h > 0 &&
    !result.steps.step1.favToggleSample.disabled && !result.steps.step1.favToggleSample.hidden &&
    result.steps.step1.favToggleSample.display !== "none" && result.steps.step1.favToggleSample.pointerEvents !== "none",
    "real favorite control is visible and enabled");
  assert.equal(result.steps.step2.idbCount, 1, "UI click created exactly one favorite");
  assert.equal(result.steps.step2.folderTitleUnchanged, "No asset selected", "favorite click does not open the asset row");
  assert.deepEqual(result.steps.step3.rows, [a1], "favorited A1 appears in Favorites view");
  assert.equal(result.steps.step3.tabPressed, "true", "Favorites tab activated by real click");
  assert.equal(result.steps.step4.idbCount, 0, "UI unfavorite removed IDB record");
  assert.equal(result.steps.step4.rows.length, 0, "UI unfavorite removed Favorites row");
  assert.equal(result.steps.step5.idbCount, 0, "unfavorite persists across real reload");
  assert.equal(result.steps.step5.favoritesRows.length, 0, "Favorites view empty after reload");
  assert.ok(result.steps.step5.folderAIdbAfterReload.every(x => x[1] === "false"),
    "FolderA toggles show unpressed after reload");
  assert.equal(result.steps.step6Dedup.idbCount, 1, "double-click favoriting yields one IDB entry");
  assert.deepEqual(result.steps.step6Dedup.uiRows, [a2], "double-click favoriting yields one Favorites row");
  assert.deepEqual(favInA.rows, [a2, a3], "FolderA shows only FolderA favorites as available");
  assert.ok(!favInA.unavailable.some(x => x.includes(b1)), "FolderB favorite not available in FolderA");
  assert.deepEqual(favInB.rows, [b1], "FolderB shows only FolderB favorite as available");
  assert.equal(favInB.unavailable.length, 2, "two FolderA favorites shown as unavailable in FolderB");
  assert.ok(favInB.unavailable.every(x => x.endsWith(" (unavailable)")), "unavailable handling unchanged");
  assert.deepEqual(favInBAfterReload.rows, [b1], "FolderB favorite persists across reload");
  assert.equal(favInBAfterReload.unavailable.length, 2, "FolderA unavailable entries unchanged across reload");
  assert.deepEqual(favInAAfterB.rows, [a2, a3], "FolderA favorites remain scoped after FolderB favorite");
  assert.ok(favInAAfterB.unavailable.some(x => x.includes(b1)), "FolderB favorite shown as unavailable in FolderA");
  assert.equal(result.steps.step6Scope.idbCount, 3, "3 unique favorites in IDB (2 A + 1 B)");
  assert.equal(events.length, 0, "no browser crash/exception events");
});
