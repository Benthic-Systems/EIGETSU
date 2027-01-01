// SPDX-License-Identifier: GPL-3.0-only
// Archer ERD-2026-127 Phase 4E: real-browser CDP deep-link, history and
// graceful-failure acceptance. All navigation changes come from real CDP
// pointer clicks on existing UI controls or real browser history navigation;
// folder input uses the synthetic DataTransfer harness limit (CDP cannot grant
// showDirectoryPicker handles). No direct IDB writes substitute UI behavior.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile, mkdtemp, realpath, rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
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

test("4E deep links, history and graceful failures (CDP clicks)", {timeout:600000}, async t => {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "archer-4e-deep-"));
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
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("archer-4e-deep-"))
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
    try { state = await evaluate('({href:location.href,mode:!!document.querySelector("#mode-research"),remember:document.querySelector("#folder-remember")?.disabled,readyState:document.readyState})'); } catch {}
    throw new Error(error.message + " lastError=" + (ready.lastError||"") + " state=" + JSON.stringify(state) + " events=" + JSON.stringify(events));
  });
  const navigate = async (hash="") => {
    await send("Page.navigate", {url: origin + hash});
    await ready();
  };
  const reload = async () => {
    await send("Page.reload", {ignoreCache: true});
    await ready();
  };
  // Real pointer click through CDP Input.dispatchMouseEvent (not element.click()).
  const mouseClick = async selector => {
    const box = await evaluate(`(() => {
      const el=document.querySelector(${JSON.stringify(selector)});
      if(!el)return {error:"missing"};
      el.scrollIntoView?.({block:"center"});
      const r=el.getBoundingClientRect(), s=getComputedStyle(el);
      return {x:r.left+r.width/2,y:r.top+r.height/2,w:r.width,h:r.height,
        disabled:!!el.disabled,hidden:!!el.hidden,display:s.display,visibility:s.visibility,
        pointerEvents:s.pointerEvents,text:el.textContent.slice(0,80)};
    })()`);
    if (box.error || box.w <= 0 || box.h <= 0 || box.disabled || box.hidden ||
        box.display === "none" || box.visibility === "hidden" || box.pointerEvents === "none" ||
        box.y < 0 || box.y > 900 || box.x < 0 || box.x > 1440)
      throw new Error("Control not accessible: " + selector + " " + JSON.stringify(box));
    await send("Input.dispatchMouseEvent", {type:"mouseMoved", x:box.x, y:box.y});
    await send("Input.dispatchMouseEvent", {type:"mousePressed", x:box.x, y:box.y, button:"left", buttons:1, clickCount:1});
    await send("Input.dispatchMouseEvent", {type:"mouseReleased", x:box.x, y:box.y, button:"left", buttons:0, clickCount:1});
    return box;
  };
  const clickRow = async name => {
    const selector = `[data-deep-row="${name}"]`;
    const ok = await evaluate(`(() => {
      const row=[...document.querySelectorAll(".asset-row")].find(x=>x.textContent.includes(${JSON.stringify(name)}));
      if(!row)return false;
      row.setAttribute("data-deep-row",${JSON.stringify(name)});
      return true;
    })()`);
    assert.ok(ok, "folder row present: " + name);
    await mouseClick(selector);
    await mouseClick("#folder-selection-open");
    await waitFor(() => evaluate(`document.querySelector("#asset-title").textContent === ${JSON.stringify(name)} &&
      !document.querySelector("#folder-status").textContent.startsWith("Opening ")`), "open " + name, 15000);
    await new Promise(r => setTimeout(r, 100));
  };
  const selectFolder = async (folder, ids, {reconnectDeepLink=false}={}) => {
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
    // Folder selection already activates the folder view. During deep-link reconnect, an extra user click can cancel the pending navigation.
    if(reconnectDeepLink)return;
    await mouseClick("#folder-tab");
    await waitFor(() => evaluate(`[...document.querySelectorAll(".asset-row")].some(x=>x.textContent.includes(${JSON.stringify(hex(ids[0]) + ".g1t")}))`),
      "folder " + folder + " indexed", 45000);
  };
  const uiState = () => evaluate(`({
    hash:location.hash, search:location.search,
    mode:document.querySelector("#research-area").hidden?"standard":"research",
    researchHidden:document.querySelector("#research-area").hidden,
    tab:[...document.querySelectorAll('[role="tab"]')].find(t=>t.getAttribute("aria-selected")==="true")?.dataset.inspectorTab,
    title:document.querySelector("#asset-title").textContent,
    domains:[...document.querySelectorAll(".research-domain")].filter(d=>d.open).map(d=>d.id),
    notice:document.querySelector("#notice").textContent,
    noticeHidden:document.querySelector("#notice").hidden,
    folderName:document.querySelector("#status-folder").textContent,
    modePref:localStorage.getItem("eigetsu.inspector-mode.v1"),
    layoutPref:localStorage.getItem("eigetsu.workspace-layout.v1")
  })`);
  const historyEntry = async offset => {
    const {currentIndex, entries} = await send("Page.getNavigationHistory");
    const target = entries[currentIndex + offset];
    assert.ok(target, "history entry at offset " + offset);
    await send("Page.navigateToHistoryEntry", {entryId: target.id});
    await ready();
    await new Promise(r => setTimeout(r, 120));
    return uiState();
  };
  const hashNavigate = async hash => {
    const before = await evaluate('location.href');
    await send("Page.navigate", {url: origin + hash});
    await waitFor(() => evaluate(`location.hash === ${JSON.stringify(hash)}`), "hash navigate " + hash)
      .catch(async error => { throw new Error(error.message + " actual=" + JSON.stringify(await evaluate('location.href')) + " debug=" + JSON.stringify(await evaluate('window.__DEEP_DEBUG__'))); });
    await ready();
    await new Promise(r => setTimeout(r, 250));
    return uiState();
  };

  await navigate("#mode=standard");
  await evaluate('localStorage.removeItem("eigetsu.inspector-mode.v1");localStorage.removeItem("eigetsu.workspace-layout.v1");true');
  await navigate("#mode=standard");
  await selectFolder("FolderA", [1, 2]);

  // ---- 1/2/6: UI-driven deep links encode mode, asset and family context; history back/forward ----
  await clickRow(hex(1) + ".g1t");
  const s1 = await uiState();
  assert.equal(s1.title, hex(1) + ".g1t");
  assert.match(s1.hash, /mode=standard/);
  assert.match(s1.hash, /asset=FolderA%2F0x00000001.g1t/);
  await mouseClick("#mode-research");
  const s2 = await uiState();
  assert.equal(s2.mode, "research");
  assert.equal(s2.researchHidden, false);
  assert.equal(s2.modePref, "research", "explicit mode click still saves preference");
  assert.match(s2.hash, /mode=research/);
  assert.match(s2.hash, /asset=FolderA%2F0x00000001.g1t/, "asset context preserved on mode navigation");
  await mouseClick('.research-domain-list [data-research-domain="research-shaders"]');
  await new Promise(r => setTimeout(r, 150));
  const s3 = await uiState();
  assert.ok(s3.domains.includes("research-shaders"));
  assert.match(s3.hash, /domain=shaders/);
  const histLen = (await send("Page.getNavigationHistory")).entries.length;
  assert.ok(histLen >= 3, "history recorded UI navigations: " + histLen);
  const back1 = await historyEntry(-1);
  assert.equal(back1.mode, "research");
  assert.deepEqual(back1.domains, [], "back closes domain");
  assert.equal(back1.title, hex(1) + ".g1t");
  const back2 = await historyEntry(-1);
  assert.equal(back2.mode, "standard");
  assert.equal(back2.researchHidden, true);
  assert.match(back2.hash, /asset=FolderA%2F0x00000001.g1t/);
  const fwd1 = await historyEntry(1);
  assert.equal(fwd1.mode, "research");
  const fwd2 = await historyEntry(1);
  assert.equal(fwd2.mode, "research");
  assert.ok(fwd2.domains.includes("research-shaders"));
  await mouseClick('.research-domain-list [data-research-domain="research-physics"]');
  const switched=await uiState();
  assert.deepEqual(switched.domains,["research-physics"]);
  assert.match(switched.hash,/domain=physics(?:&|$)/);
  assert.deepEqual((await historyEntry(-1)).domains,["research-shaders"],"one Back returns to the previous domain");

  // ---- 2/3: direct links to research domains, families and Standard disclosures ----
  const directDomain = await hashNavigate("#mode=research&domain=physics");
  assert.equal(directDomain.mode, "research");
  assert.deepEqual(directDomain.domains, ["research-physics"]);
  const directFamily = await hashNavigate("#mode=research&family=ktsr");
  assert.equal(directFamily.mode, "research");
  assert.ok(directFamily.domains.includes("research-sound"), "family implies its research domain");
  assert.equal(await evaluate('document.activeElement.id'), "research-ktsr-head");
  const directDisclosure = await hashNavigate("#mode=standard&tab=textures&disclosure=standard-raw-mtl");
  assert.equal(directDisclosure.mode, "standard");
  assert.equal(directDisclosure.tab, "textures");
  assert.equal(await evaluate('document.querySelector("#standard-raw-mtl").open'), true);
  assert.equal(await evaluate('document.querySelector("#standard-raw-mtl").getClientRects().length > 0'), true);
  const directResearchDisclosure = await hashNavigate("#mode=research&disclosure=research-disclosure");
  assert.equal(await evaluate('document.querySelector("#research-disclosure").open'), true);
  assert.equal(directResearchDisclosure.tab, "more","direct links select the panel that owns Technical evidence");
  const directAsset = await hashNavigate("#mode=research&domain=shaders&family=g1s&folder=FolderA&asset=FolderA/0x00000002.g1t");
  assert.equal(directAsset.title, hex(2) + ".g1t", "direct link preserves selected folder asset");
  assert.equal(await evaluate('document.querySelector("#research-g1s-head").closest(".research-domain").open'), true);

  // ---- 4: graceful failures (malformed, invalid, unavailable, out-of-scope, stale) ----
  const malformed = await hashNavigate("#mode=invalid&tab=bogus&family=nope&domain=nope&disclosure=nope&junk=1");
  assert.equal(malformed.mode, "research", "invalid mode falls back to stored preference without crash");
  assert.equal(malformed.noticeHidden, false);
  assert.match(malformed.notice, /Deep link:.*invalid mode/);
  assert.match(malformed.notice, /malformed URL parameter/);
  assert.equal(await evaluate('document.querySelector("#view-error").textContent'), "");
  const missingAsset = await hashNavigate("#folder=FolderA&asset=FolderA/0xdeadbeef.g1t");
  assert.equal(missingAsset.title, hex(2) + ".g1t", "missing asset leaves selection intact");
  assert.match(missingAsset.notice, /Deep link:.*unavailable/);
  const otherFolder = await hashNavigate("#folder=OtherGame&asset=OtherGame/0x00000001.g1t");
  assert.match(otherFolder.notice, /not the opened folder.*unavailable/);
  assert.equal(otherFolder.title, hex(2) + ".g1t");
  const staleDomain = await hashNavigate("#mode=research&domain=shaders&family=ktsr");
  assert.match(staleDomain.notice, /stale domain/);
  assert.ok(staleDomain.domains.includes("research-sound"), "family still resolves to its real domain");
  const badDemo = await hashNavigate("#asset=demo:demo-nope");
  assert.match(badDemo.notice, /invalid or unavailable/);
  const goodDemo = await hashNavigate("#asset=demo:demo-model");
  assert.equal(goodDemo.title, "Procedural gate");
  // Viewer remains interactive after malformed/stale links.
  if((await uiState()).mode!=="research")await mouseClick("#mode-research");
  assert.equal((await uiState()).mode, "research");

  // ---- 4E notice-clear correction: stale deep-link error cleared on successful navigation ----
  const noticeTrace = [];
  const trace = async label => {
    const s = await uiState();
    noticeTrace.push({label, hash: s.hash, notice: s.notice, noticeHidden: s.noticeHidden});
    return s;
  };
  const invalidFirst = await hashNavigate("#mode=invalid&junk=1");
  await trace("invalid-first");
  assert.match(invalidFirst.notice, /^Deep link:.*invalid mode/);
  assert.match(invalidFirst.notice, /malformed URL parameter/);
  assert.equal(invalidFirst.noticeHidden, false);
  const validAfterError = await hashNavigate("#mode=standard&domain=bindings");
  await trace("valid-after-error");
  assert.equal(validAfterError.notice, "", "stale deep-link error cleared on successful deep link");
  assert.equal(validAfterError.noticeHidden, true);
  const valid2 = await hashNavigate("#mode=research&domain=physics");
  await trace("valid-2");
  assert.equal(valid2.notice, "", "valid-to-valid navigation leaves notice empty");
  const valid3 = await hashNavigate("#mode=standard&tab=textures&disclosure=standard-raw-mtl");
  await trace("valid-3");
  assert.equal(valid3.notice, "");
  const valid4 = await hashNavigate("#asset=demo:demo-model");
  await trace("valid-4");
  assert.equal(valid4.notice, "");
  // Invalid, unavailable and stale destinations still produce errors.
  const invalidAgain = await hashNavigate("#mode=bogus&tab=nope");
  await trace("invalid-again");
  assert.match(invalidAgain.notice, /^Deep link:.*invalid mode/);
  const unavailableAsset = await hashNavigate("#folder=FolderA&asset=FolderA/0xdeadbeef.g1t");
  await trace("unavailable-asset");
  assert.match(unavailableAsset.notice, /^Deep link:.*unavailable/);
  const wrongFolder = await hashNavigate("#folder=OtherGame&asset=OtherGame/0x00000001.g1t");
  await trace("wrong-folder");
  assert.match(wrongFolder.notice, /^Deep link:.*not the opened folder.*unavailable/);
  const stalePair = await hashNavigate("#mode=research&domain=shaders&family=ktsr");
  await trace("stale-pair");
  assert.match(stalePair.notice, /^Deep link:.*stale domain/);
  const badDemoAgain = await hashNavigate("#asset=demo:demo-nope");
  await trace("bad-demo");
  assert.match(badDemoAgain.notice, /^Deep link:.*invalid or unavailable/);
  const validClearsAgain = await hashNavigate("#mode=standard&domain=sound");
  await trace("valid-clears-again");
  assert.equal(validClearsAgain.notice, "", "stale error cleared again after repeated failures");
  // Unrelated (non-deep-link) error notice must be preserved on valid navigation.
  await evaluate(`(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array([1])], "unrelated.bogus"));
    const input = document.querySelector("#file-input");
    input.files = transfer.files;
    input.dispatchEvent(new Event("change"));
    return true;
  })()`);
  await waitFor(() => evaluate('document.querySelector("#notice").textContent === "unrelated.bogus: unsupported file type."'),
    "unrelated notice", 10000);
  const unrelatedBefore = await trace("unrelated-before-valid");
  assert.equal(unrelatedBefore.notice, "unrelated.bogus: unsupported file type.");
  const unrelatedAfter = await hashNavigate("#mode=research&domain=shaders");
  await trace("unrelated-after-valid");
  assert.equal(unrelatedAfter.notice, unrelatedBefore.notice, "unrelated notice untouched by valid deep link");

  // ---- 5: unique IDs and mode preference/layout preserved on plain reload ----
  const html = await readFile(new URL("../src/index.html", import.meta.url), "utf8");
  const ids = [...html.matchAll(/id="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  await evaluate('localStorage.setItem("eigetsu.workspace-layout.v1", JSON.stringify({preset:"technical",timelineCollapsed:true}));true');
  await navigate();
  const plain = await uiState();
  assert.equal(plain.mode, "research", "stored mode preference survives plain entry");
  assert.equal(plain.hash, "", "plain entry has no hash");
  assert.equal(plain.modePref, "research");
  assert.match(plain.layoutPref ?? "", /technical/);
  // A standard-mode deep link does not overwrite the stored preference.
  await hashNavigate("#mode=standard&domain=bindings");
  assert.equal(await evaluate('localStorage.getItem("eigetsu.inspector-mode.v1")'), "research");
  // Reload with an unresolved asset (synthetic folder handle cannot reconnect):
  // graceful notice, no crash, then re-selecting the folder resolves the link.
  const reloadDeep = await hashNavigate("#mode=research&domain=shaders&folder=FolderA&asset=FolderA/0x00000001.g1t");
  assert.equal(reloadDeep.title, "No asset selected", "fresh entry with no folder connected stays on safe default");
  assert.match(reloadDeep.notice, /folder is not connected.*unavailable/);
  await reload();
  const afterReload = await uiState();
  assert.equal(afterReload.mode, "research", "deep-link mode applied after reload");
  assert.ok(afterReload.domains.includes("research-shaders"));
  await selectFolder("FolderA", [1, 2], {reconnectDeepLink:true});
  await waitFor(() => evaluate(`document.querySelector("#asset-title").textContent === ${JSON.stringify(hex(1) + ".g1t")}`),
    "deep-link asset resolved after folder re-selection", 15000);
  assert.equal((await uiState()).folderName, "Folder connected: FolderA");

  t.diagnostic("ARCHER_4E_RESULT " + JSON.stringify({browser: await send("Browser.getVersion"),
    ids: ids.length, historyEntries: histLen, noticeTrace, events}));
});
