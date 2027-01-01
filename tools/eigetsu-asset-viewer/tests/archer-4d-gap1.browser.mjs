// SPDX-License-Identifier: GPL-3.0-only
// Archer ERD-2026-044 Phase 4D verification gap 1:
// Real-browser (Edge/CDP) Favorites + Recent persistence across actual reloads.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile, writeFile, mkdtemp, realpath, rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {browserAssets as assets} from "../tools/modules.mjs";
import {g1t} from "./fixtures.mjs";
import {readFavorite} from "../src/favorites-recent.js";

const FIXED_MTIME = 1700000000000;
const hex = n => "0x" + n.toString(16).padStart(8, "0");
// 64x64 uncompressed BC1-format G1T fixture: fast to open, real folder asset.
const texBytes = seed => {
  const blocks = Buffer.alloc(64 * 64 * 4);
  for (let p = 0; p < blocks.length; p += 4) {
    blocks[p] = (seed * 29 + 13) & 255; blocks[p + 1] = (seed * 11 + 7) & 255;
    blocks[p + 2] = (seed * 7 + 3) & 255; blocks[p + 3] = 255;
  }
  return g1t({format: 0x00, widthExp: 6, heightExp: 6, blocks});
};
const folderFiles = (folder, ids) => ids.map(id => [folder + "/" + hex(id) + ".g1t", texBytes(id)]);

test("4D gap 1: Favorites + Recent real-browser reload persistence", {timeout:600000}, async t => {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "archer-4d-gap1-"));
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
  let ws, launched = null, exited = null;
  t.after(async () => {
    if (ws) { try { ws.send(JSON.stringify({id: 999999, method: "Browser.close"})); } catch {} ws.close(); }
    if (launched?.browser && launched.browser.exitCode === null && launched.browser.signalCode === null) launched.browser.kill();
    if (exited) await Promise.race([exited, new Promise(r => setTimeout(r, 3000))]);
    server.closeAllConnections();
    await new Promise(r => server.close(r));
    const actual = await realpath(profile), parent = await realpath(os.tmpdir());
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("archer-4d-gap1-"))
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
    await send("Page.navigate", {url: origin + "/" + query});
    await waitFor(async () => {
      try { return await evaluate('!!document.querySelector("#folder-remember") && !document.querySelector("#folder-remember").disabled && !!document.querySelector("#recent-tab")'); }
      catch { return false; }
    }, "viewer init " + query);
  };
  const reload = async label => {
    await send("Page.reload", {ignoreCache: true});
    await waitFor(async () => {
      try { return await evaluate('!!document.querySelector("#recent-tab") && !document.querySelector("#folder-remember").disabled'); } catch { return false; }
    }, "reload " + label);
  };
  await navigate("?gap1=0");

  const readStore = store => evaluate(`new Promise((resolve,reject)=>{
    const req=indexedDB.open("eigetsu-favorites-recent-v1",1);
    req.onupgradeneeded=()=>{const db=req.result;
      if(!db.objectStoreNames.contains("favorites"))db.createObjectStore("favorites",{keyPath:"identity"});
      if(!db.objectStoreNames.contains("recent"))db.createObjectStore("recent",{keyPath:"identity"});};
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>{try{const db=req.result,tx=db.transaction("${store}","readonly"),all=tx.objectStore("${store}").getAll();
      all.onsuccess=()=>resolve(all.result);all.onerror=()=>reject(all.error);tx.oncomplete=()=>db.close();}catch(e){reject(e)}};
  })`);
  const putFavorites = records => evaluate(`new Promise((resolve,reject)=>{
    const req=indexedDB.open("eigetsu-favorites-recent-v1",1);
    req.onupgradeneeded=()=>{const db=req.result;
      if(!db.objectStoreNames.contains("favorites"))db.createObjectStore("favorites",{keyPath:"identity"});
      if(!db.objectStoreNames.contains("recent"))db.createObjectStore("recent",{keyPath:"identity"});};
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>{try{const db=req.result,tx=db.transaction("favorites","readwrite"),s=tx.objectStore("favorites");
      for(const rec of ${JSON.stringify(records)}) s.put(rec);
      tx.oncomplete=()=>{db.close();resolve(true);};tx.onerror=()=>reject(tx.error);}catch(e){reject(e)}};
  })`);
  const uiRows = () => evaluate('[...document.querySelectorAll("#library-list .asset-row:not([disabled]) .asset-name")].map(e=>e.textContent)');
  // Expected Recent UI order: openedAt descending with deterministic identity tie-break.
  const recentOrder = records => records.slice()
    .sort((a, b) => b.openedAt - a.openedAt || (a.identity < b.identity ? -1 : a.identity > b.identity ? 1 : 0))
    .map(r => r.name);
  const uiUnavailable = () => evaluate('[...document.querySelectorAll("#library-list .asset-row:disabled")].map(e=>e.querySelector(".asset-name").textContent+" ("+e.querySelector(".asset-kind").textContent.toLowerCase()+")")');
  const clickTab = tab => evaluate(`document.querySelector("#${tab}-tab").click();true`);
  const waitRows = async (tab, n) => {
    try {
      return await waitFor(async () => { await clickTab(tab); return (await uiRows()).length === n; }, tab + " UI rows " + n, 10000);
    } catch (error) {
      throw new Error(error.message + " DIAG ui=" + JSON.stringify(await uiRows()) +
        " unavailable=" + JSON.stringify(await uiUnavailable()) +
        " idb=" + JSON.stringify((await readStore(tab)).map(r => [r.identity, r.folderName, r.name])));
    }
  };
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
    await evaluate('document.querySelector("#folder-tab").click();true');
    await waitFor(() => evaluate(`[...document.querySelectorAll(".asset-row")].some(x=>x.textContent.includes(${JSON.stringify(hex(ids[0]) + ".g1t")}))`),
      "folder " + folder + " indexed", 45000);
    return evaluate('({folderName:document.querySelector("#status-folder").textContent, rows:[...document.querySelectorAll("#library-list .asset-row .asset-name")].map(e=>e.textContent)})');
  };
  const clickRecord = async (name, expectedIdentityFragment) => {
    await clickAsset(name);
    await waitFor(async () => (await readStore("recent")).some(r => r.identity.includes(expectedIdentityFragment)),
      "recent IDB write " + expectedIdentityFragment, 10000);
    const rr = await readStore("recent");
    await new Promise(r => setTimeout(r, 200)); // pace clicks: app recordRecent is an unsynchronized read-modify-write
  };
  const clickAsset = async name => {
    await evaluate('document.querySelector("#folder-tab").click();true');
    await evaluate(`[...document.querySelectorAll(".asset-row")].find(x=>x.textContent.includes(${JSON.stringify(name)})).click();true`);
    await evaluate('document.querySelector("#folder-selection-open").click();true');
    await waitFor(() => evaluate(`document.querySelector("#asset-title").textContent === ${JSON.stringify(name)} &&
      !document.querySelector("#folder-status").textContent.startsWith("Opening ")`),
      "open " + name, 15000);
  };

  // 21 distinct assets -> exceeds MAX_RECENT_ENTRIES=20; all in library (MAX_FILES=32).
  const A = Array.from({length:21}, (_, i) => 0x00000001 + i);
  const B = [0x00000101, 0x00000102, 0x00000103, 0x00000104, 0x00000105];
  const result = {browser: await send("Browser.getVersion"), folders: {}, reloads: [],
    favoritesApiInApp: await evaluate('typeof window.__EIGETSU_FAVORITES__ !== "undefined" || !!document.querySelector("[data-favorite]")')};

  // ---- Folder A ----
  result.folders.A = await selectFolder("FolderA", A);
  for (const id of A) await clickAsset(hex(id) + ".g1t");
  await waitFor(async () => (await readStore("recent")).length === 20, "recent IDB after first-open loop", 10000);
  await new Promise(r => setTimeout(r, 300));
  const recentAfterFirstOpen = await readStore("recent");
  await clickTab("recent");
  await new Promise(r => setTimeout(r, 250));
  const recentFirstOpenUI = await uiRows();
  // Re-open all 21 through real UI clicks to test reopen-to-top,
  // waiting for each IndexedDB commit so overlapping read-modify-writes do not race.
  for (const id of A) await clickRecord(hex(id) + ".g1t", "FolderA/" + hex(id) + ".g1t");
  await waitRows("recent", 20);
  const recentABefore = await readStore("recent"), recentABeforeUI = await uiRows();
  // Reopen the oldest recorded asset: dedup + move to top.
  await clickAsset(hex(A[0]) + ".g1t");
  await waitRows("recent", 20);
  const recentADedup = await readStore("recent"), recentADedupUI = await uiRows();

  // No favorite-creation UI exists in app.js; write to the app's real IndexedDB
  // favorites store with records validated by readFavorite().
  const favRec = (folder, id) => readFavorite({
    identity: "folder:" + folder + "|" + [folder + "/" + hex(id) + ".g1t", hex(id) + ".g1t", FIXED_MTIME + ":" + FIXED_MTIME].join("|"),
    kind: "folder", name: hex(id) + ".g1t", folderName: folder,
    path: folder + "/" + hex(id) + ".g1t", ext: "g1t", size: texBytes(id).length,
    lastModified: FIXED_MTIME, createdAt: FIXED_MTIME + id
  });
  const favA = [A[0], A[3], A[7]].map(id => favRec("FolderA", id));
  const favB = [B[0], B[2]].map(id => favRec("FolderB", id));
  await putFavorites([...favA, ...favB, favA[0]]); // duplicate put -> dedup by identity
  await waitRows("favorites", 3);
  const favABeforeUI = await uiRows(), favStoreBefore = await readStore("favorites");

  // ---- Actual reload ----
  await reload("A");
  await waitRows("recent", 20);
  const recentAAfterUI = await uiRows(), recentAAfterIDB = await readStore("recent");
  await waitRows("favorites", 3);
  const favAAfterUI = await uiRows();
  result.reloads.push({
    recentIDBCountAfterFirstOpenOnly: recentAfterFirstOpen.length,
    recentFirstOpenIDBOrder: recentOrder(recentAfterFirstOpen),
    recentFirstOpenUI,
    recentBeforeCount: recentABeforeUI.length, recentBeforeOrder: recentABeforeUI,
    recentBeforeExpectedOrder: recentOrder(recentABefore),
    recentDedupOrder: recentADedupUI,
    recentDedupExpectedOrder: recentOrder(recentADedup),
    recentAfterCount: recentAAfterUI.length, recentAfterOrder: recentAAfterUI,
    recentAfterExpectedOrder: recentOrder(recentAAfterIDB),
    recentIDBOpenedAtBefore: recentABefore.map(r => [r.name, r.openedAt]),
    recentIDBOpenedAtDedup: recentADedup.map(r => [r.name, r.openedAt]),
    favoritesBeforeCount: favABeforeUI.length, favoritesBeforeOrder: favABeforeUI,
    favoritesAfterCount: favAAfterUI.length, favoritesAfterOrder: favAAfterUI,
    favoritesIDBCount: favStoreBefore.length
  });

  // ---- Folder B: scoping and no cross-folder bleed ----
  result.folders.B = await selectFolder("FolderB", B);
  for (const id of B) await clickAsset(hex(id) + ".g1t");
  for (const id of B) await clickRecord(hex(id) + ".g1t", "FolderB/" + hex(id) + ".g1t");
  await waitRows("favorites", 2);
  const favBUI = await uiRows(), favBUnavailable = await uiUnavailable();
  await clickTab("recent");
  await new Promise(r => setTimeout(r, 500));
  const recentBUI = await uiRows();
  const recentBIDBBefore = await readStore("recent");
  result.folders.B.beforeReloadIDBRecent = recentBIDBBefore.map(r => [r.folderName, r.name, r.openedAt]);
  await reload("B");
  const recentBIDBAfter = await readStore("recent");
  result.folders.B.afterReloadBeforeSelectIDBRecent = recentBIDBAfter.map(r => [r.folderName, r.name, r.openedAt]);
  await selectFolder("FolderB", B); // synthetic DataTransfer does not persist a real folder handle
  // The reloaded link names the folder view, so the remembered asset must be
  // restored behind it instead of switching the reader to Preview.
  await waitFor(() => evaluate(`document.querySelector("#asset-title").textContent===${JSON.stringify(hex(B.at(-1)) + ".g1t")}`),
    "FolderB session restored", 15000);
  await new Promise(r => setTimeout(r, 200));
  result.folders.B.viewAfterRestore = await evaluate('document.querySelector(".workspace").dataset.libraryView');
  assert.equal(result.folders.B.viewAfterRestore, "folder", "session restore keeps the linked folder view");
  await waitRows("favorites", 2);
  const favBAfterUI = await uiRows(), favBAfterUnavailable = await uiUnavailable();
  await clickTab("recent");
  await new Promise(r => setTimeout(r, 500));
  const recentBAfterUI = await uiRows();
  result.folders.B.scope = {
    favoritesBefore: favBUI, favoritesBeforeUnavailable: favBUnavailable,
    favoritesAfterReload: favBAfterUI, favoritesAfterReloadUnavailable: favBAfterUnavailable,
    recentBefore: recentBUI, recentAfterReload: recentBAfterUI,
    idbFavorites: (await readStore("favorites")).map(r => [r.folderName, r.name]),
    idbRecent: (await readStore("recent")).map(r => [r.folderName, r.name]),
    idbRecentCountBefore: recentBIDBBefore.length,
    idbRecentBCountBefore: recentBIDBBefore.filter(r => r.folderName === "FolderB").length,
    idbRecentCountAfter: recentBIDBAfter.length,
    idbRecentBCountAfter: recentBIDBAfter.filter(r => r.folderName === "FolderB").length,
    recentBExpectedBefore: recentOrder(recentBIDBBefore.filter(r => r.folderName === "FolderB")),
    recentBExpectedAfter: recentOrder(recentBIDBAfter.filter(r => r.folderName === "FolderB"))
  };
  result.events = events;
  t.diagnostic("GAP1_RESULT " + JSON.stringify(result));
  assert.equal(result.reloads[0].recentAfterCount, 20, "20 recent entries survive reload");
  assert.equal(new Set(result.reloads[0].recentIDBOpenedAtDedup.map(x => x[0])).size, 20, "recent is deduplicated");
  assert.equal(result.reloads[0].favoritesAfterCount, 3, "3 FolderA favorites survive reload");
  assert.equal(result.reloads[0].recentIDBCountAfterFirstOpenOnly, 20, "first folder-asset opens record Recent");
  assert.deepEqual(result.reloads[0].recentFirstOpenUI, result.reloads[0].recentFirstOpenIDBOrder, "first-open Recent is newest-first before reload");
  assert.deepEqual(result.reloads[0].recentBeforeOrder, result.reloads[0].recentBeforeExpectedOrder, "Recent is newest-first before reload");
  assert.deepEqual(result.reloads[0].recentDedupOrder, result.reloads[0].recentDedupExpectedOrder, "reopen-to-top Recent is newest-first before reload");
  assert.deepEqual(result.reloads[0].recentAfterOrder, result.reloads[0].recentAfterExpectedOrder, "Recent is newest-first after reload");
  assert.deepEqual(result.reloads[0].recentAfterOrder, result.reloads[0].recentDedupOrder, "Recent order survives real reload");
  assert.deepEqual(result.reloads[0].favoritesAfterOrder, result.reloads[0].favoritesBeforeOrder, "Favorites order survives real reload");
  assert.equal(result.folders.B.scope.idbRecentCountBefore, 20, "Recent capped at 20 with cross-folder accumulation before reload");
  assert.equal(result.folders.B.scope.idbRecentBCountBefore, 5, "all 5 FolderB reopens accumulate before reload");
  assert.deepEqual(recentBUI, result.folders.B.scope.recentBExpectedBefore, "FolderB Recent is newest-first before reload");
  assert.equal(result.folders.B.scope.idbRecentCountAfter, 20, "Recent capped at 20 after reload");
  assert.equal(result.folders.B.scope.idbRecentBCountAfter, 5, "all 5 FolderB reopens survive real reload");
  assert.deepEqual(result.folders.B.scope.recentAfterReload, result.folders.B.scope.recentBExpectedAfter, "FolderB Recent is newest-first after reload");
  assert.deepEqual(result.folders.B.scope.favoritesAfterReload, favBUI, "FolderB favorites stay scoped after reload");
  assert.deepEqual(result.folders.B.scope.recentAfterReload, recentBUI, "FolderB recent stays scoped after reload");
  t.diagnostic("GAP1_RESULT " + JSON.stringify(result));
});
