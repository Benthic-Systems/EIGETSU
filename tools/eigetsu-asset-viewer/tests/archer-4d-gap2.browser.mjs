// SPDX-License-Identifier: GPL-3.0-only
// Archer ERD-2026-044 Phase 4D verification gap 2:
// natural thumbnail LRU eviction beyond 4 MiB via real browser row requests.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile, writeFile, mkdtemp, realpath, rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {browserAssets as assets} from "../tools/modules.mjs";
import {g1m, g1t} from "./fixtures.mjs";
import {CHAIN} from "../src/autolink.js";

const FIXED_MTIME = 1700000000000;
const MAX_BYTES = 4 * 1024 * 1024;
const COUNT = 320;
const MODEL1 = 0x11111111, MODEL2 = 0x11111112, KTID1 = 0x22222222, KTID2 = 0x22222223;
const G1T_BASE = 0x33333333;
const H_MODEL1 = 0xA0000001, H_MODEL2 = 0xA0000002, H_TEX1 = 0xB0000001, H_TEX2 = 0xB0000002, H_TEX_BASE = 0xC0000003;
const hex = n => "0x" + n.toString(16).padStart(8, "0");
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
const cat = (...parts) => Buffer.concat(parts.flat(Infinity));
const valueBytes = props => cat(...props.flatMap(prop => (prop.values ?? []).map(u32)));
const record = (kind, {object, typeInfo = 0, props = []}) => {
  const head = kind === "IDOK" ? 24 : 28, values = valueBytes(props);
  const size = head + props.length * 12 + values.length;
  const bytes = Buffer.alloc(size + ((4 - size % 4) % 4));
  bytes.write(kind, 0, "ascii"); bytes.write("0100", 4, "ascii");
  bytes.writeUInt32LE(size, 8); bytes.writeUInt32LE(object >>> 0, 12); bytes.writeUInt32LE(typeInfo >>> 0, 16);
  bytes.writeUInt32LE(props.length, head - 4);
  props.forEach((prop, i) => {
    const at = head + i * 12;
    bytes.writeUInt32LE(prop.type, at); bytes.writeUInt32LE(prop.values?.length ?? 0, at + 4); bytes.writeUInt32LE(prop.name >>> 0, at + 8);
  });
  values.copy(bytes, head + props.length * 12);
  return bytes;
};
const database = (...records) => {
  const header = Buffer.alloc(28), body = Buffer.concat(records);
  header.write("_DOK0000", 0, "ascii"); header.writeUInt32LE(28, 8); header.writeUInt32LE(10, 12);
  header.writeUInt32LE(records.length, 16); header.writeUInt32LE(28 + body.length, 24);
  return cat(header, body);
};
const noiseTexture = seed => {
  const blocks = Buffer.alloc(64 * 64 * 4);
  let x = (seed * 2654435761) >>> 0 || 1;
  for (let p = 0; p < blocks.length; p += 4) {
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
    blocks[p] = x & 255; blocks[p + 1] = (x >>> 8) & 255;
    blocks[p + 2] = (x >>> 16) & 255; blocks[p + 3] = 255;
  }
  return g1t({format: 0x00, widthExp: 6, heightExp: 6, blocks});
};
const corpus = new Map();
function buildCorpus() {
  if (corpus.size) return corpus;
  const ktid = (slots, base) => {
    const b = Buffer.alloc(slots * 8);
    for (let i = 0; i < slots; i++) { b.writeUInt32LE(i, i * 8); b.writeUInt32LE(base + i, i * 8 + 4); }
    return b;
  };
  const db = database(
    record("IDOK", {object: H_MODEL1, typeInfo: CHAIN.typeModel, props: [
      {type: 4, name: CHAIN.modelData, values: [MODEL1]}, {type: 4, name: CHAIN.texturesState, values: [H_TEX1]}]}),
    record("IDOK", {object: H_MODEL2, typeInfo: CHAIN.typeModel, props: [
      {type: 4, name: CHAIN.modelData, values: [MODEL2]}, {type: 4, name: CHAIN.texturesState, values: [H_TEX2]}]}),
    record("IDOK", {object: H_TEX1, typeInfo: CHAIN.typeTextures, props: [{type: 4, name: CHAIN.bindTable, values: [KTID1]}]}),
    record("IDOK", {object: H_TEX2, typeInfo: CHAIN.typeTextures, props: [{type: 4, name: CHAIN.bindTable, values: [KTID2]}]}),
    ...Array.from({length: COUNT}, (_, i) => record("IDOK", {object: H_TEX_BASE + i, typeInfo: CHAIN.typeTextureStatic, props: [
      {type: 4, name: CHAIN.texContext, values: [G1T_BASE + i]}]})));
  corpus.set(hex(MODEL1) + ".g1m", g1m());
  corpus.set(hex(MODEL2) + ".g1m", g1m());
  corpus.set(hex(KTID1) + ".ktid", ktid(COUNT, H_TEX_BASE));
  corpus.set(hex(KTID2) + ".ktid", ktid(8, H_TEX_BASE));
  corpus.set("objects.kidsobjdb", db);
  for (let i = 0; i < COUNT; i++) corpus.set(hex(G1T_BASE + i) + ".g1t", noiseTexture(i + 1));
  return corpus;
}

test("4D gap 2: natural thumbnail LRU eviction beyond 4 MiB", {timeout:600000}, async t => {
  const files = buildCorpus();
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "archer-4d-gap2-"));
  const server = createServer(async (req, res) => {
    const name = new URL(req.url, "http://127.0.0.1").pathname.slice(1) || "index.html";
    if (name === "corpus/bundle.js") {
      const payload = JSON.stringify([...files].map(([n, b]) => [n, b.toString("base64")]));
      res.writeHead(200, {"Content-Type": "application/javascript", "Cache-Control": "no-store"})
        .end("window.__ARCHER_CORPUS__=" + payload + ";");
      return;
    }
    if (name.startsWith("corpus/")) {
      try {
      const bytes = files.get(name.slice(7));
      if (!bytes) { res.writeHead(404).end(); return; }
      res.writeHead(200, {"Content-Type": "application/octet-stream", "Cache-Control": "no-store"}).end(bytes);
      return; } catch (error) { console.error("CORPUS_ERR", name, error.message); res.writeHead(500).end(); return; }
    }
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
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("archer-4d-gap2-"))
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
  const pending = new Map();
  ws.addEventListener("message", event => {
    const m = JSON.parse(event.data);
    const p = pending.get(m.id); if (!p) return;
    pending.delete(m.id); clearTimeout(p.t);
    m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result);
  });
  const call = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const rid = ++id, t = setTimeout(() => { pending.delete(rid); reject(new Error("CDP timeout: " + method)); }, 60000);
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
  await send("Page.navigate", {url: origin + "/?gap2=0"});
  await waitFor(async () => {
    try { return await evaluate('!!document.querySelector("#folder-remember") && !document.querySelector("#folder-remember").disabled'); }
    catch { return false; }
  }, "viewer init", 20000);

  // Serve corpus through real browser fetch -> File -> #folder-input (same path as a real folder pick).
  const names = [...files.keys()];
  await evaluate(`(() => {
    window.__LONGTASKS__=[];
    try{new PerformanceObserver(list=>{for(const e of list.getEntries())window.__LONGTASKS__.push(Math.round(e.duration*100)/100);}).observe({entryTypes:["longtask"]});}catch{}
    return true;
  })()`);
  // CSP connect-src 'none' blocks fetch; script-src 'self' permits a local script bundle.
  await evaluate(`new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "/corpus/bundle.js";
    script.onload = () => resolve(!!window.__ARCHER_CORPUS__);
    script.onerror = () => reject(new Error("corpus bundle failed"));
    document.head.append(script);
  })`);
  await evaluate(`(() => {
    const transfer = new DataTransfer();
    for (const [name, base64] of window.__ARCHER_CORPUS__) {
      const f = new File([Uint8Array.from(atob(base64), c => c.charCodeAt(0))], name, {lastModified:${FIXED_MTIME}});
      Object.defineProperty(f, "webkitRelativePath", {value: "ThumbCorpus/" + name});
      transfer.items.add(f);
    }
    const input = document.querySelector("#folder-input");
    input.files = transfer.files;
    input.dispatchEvent(new Event("change"));
    return true;
  })()`);
  await waitFor(() => evaluate(`[...document.querySelectorAll(".asset-row")].some(x=>x.textContent.includes(${JSON.stringify(hex(MODEL1) + ".g1m")}))`),
    "corpus indexed", 60000);

  const stats = () => evaluate('window.__EIGETSU_THUMBNAILS__.stats()');
  const dom = () => evaluate(`({
    rows: document.querySelectorAll("#linked-textures-list li[data-thumbnail-key]").length,
    src: document.querySelectorAll("#linked-textures-list img.texture-thumb[src]").length,
    pngSrc: document.querySelectorAll('#linked-textures-list img.texture-thumb[src^="data:image/png"]').length,
    noSrc: document.querySelectorAll("#linked-textures-list img.texture-thumb:not([src])").length,
    hidden: document.querySelectorAll("#linked-textures-list img.texture-thumb[hidden]").length
  })`);
  const openModel = async name => {
    await evaluate('document.querySelector("#folder-tab").click();true');
    await evaluate(`[...document.querySelectorAll(".asset-row")].find(x=>x.textContent.includes(${JSON.stringify(name)})).click();true`);
    await evaluate('document.querySelector("#folder-selection-open").click();true');
    await waitFor(() => evaluate(`document.querySelector("#asset-title").textContent === ${JSON.stringify(name)} &&
      document.querySelector("#linked-textures-count").textContent !== "0" &&
      !document.querySelector("#folder-status").textContent.startsWith("Opening ")`), "model " + name, 60000);
  };
  const openDisclosure = () => evaluate('document.querySelector("#inspector-tab-textures").click();document.querySelector("#linked-textures-disclosure").open=true;true');
  const requestBatch = async (start, end) => evaluate(`(() => {
    const buttons = [...document.querySelectorAll(".texture-thumb-request")];
    for (let i = ${start}; i < Math.min(${end}, buttons.length); i++) buttons[i].click();
    return new Promise(resolve => {
      const t0 = performance.now();
      const check = () => performance.now() - t0 > 20000 ? resolve(false)
        : buttons.slice(${start}, ${end}).every((b,i) => {
            const img=b.querySelector("img"); return img && img.hasAttribute("src") && img.hidden===false;
          }) && window.__EIGETSU_THUMBNAILS__.stats().active===0 ? resolve(true) : setTimeout(check, 10);
      check();});
  })()`);

  const result = {budget: MAX_BYTES, corpusFiles: names.length, browser: await send("Browser.getVersion")};
  await openModel(hex(MODEL1) + ".g1m");
  result.linkedCount = await evaluate('Number(document.querySelector("#linked-textures-count").textContent)');
  await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
  result.beforeView = {stats: await stats(), dom: await dom()};
  await openDisclosure();
  await evaluate('new Promise(r=>setTimeout(r,400))');
  result.inViewOnly = {stats: await stats(), dom: await dom()};

  // Drive all 320 rows through real DOM button clicks (requestRowThumbnail -> thumbnailManager.request).
  const peaks = [];
  const t0 = Date.now();
  for (let i = 0; i < COUNT; i += 40) {
    const ok = await requestBatch(i, i + 40);
    const s = await stats();
    peaks.push({batchEnd: i + 40, ok, entries: s.cache.entries, bytes: s.cache.bytes, evictions: s.cache.evictions});
    if (!ok) throw new Error("Batch " + i + " did not complete");
  }
  result.requestWallMs = Date.now() - t0;
  result.peaks = peaks;
  const peak = await stats(), peakDom = await dom();
  result.peak = {stats: peak, dom: peakDom};
  result.peakBytesObserved = Math.max(...peaks.map(p => p.bytes));
  result.avgDataUrlBytes = Math.round((peaks.reduce((a, p) => a + 0, 0) + peak.cache.bytes + peak.cache.evictions * Math.round(peak.cache.bytes / Math.max(1, peak.cache.entries))) / Math.max(1, peak.cache.entries));

  // Cancel (app-exposed probe clears cache + in-flight), then re-request via real clicks.
  await evaluate('window.__EIGETSU_THUMBNAILS__.cancelWork();true');
  result.afterCancel = {stats: await stats(), dom: await dom()};
  const reOk = await requestBatch(0, 10);
  result.reRequestBatchOk = reOk;
  result.afterReRequest = {stats: await stats(), dom: await dom()};
  // In-flight cancel: request 40 evicted rows and cancel in the same task.
  await evaluate(`(() => {
    const buttons = [...document.querySelectorAll(".texture-thumb-request")];
    for (let i = 40; i < 80; i++) buttons[i].click();
    window.__EIGETSU_THUMBNAILS__.cancelWork();
    return true;
  })()`);
  await evaluate('new Promise(r=>setTimeout(r,300))');
  result.afterInflightCancel = {stats: await stats(), dom: await dom()};
  // Full app cancel (model switch path) + subsequent re-request via real clicks.
  await openModel(hex(MODEL2) + ".g1m");
  await openDisclosure();
  await evaluate('new Promise(r=>setTimeout(r,200))');
  result.afterModelSwitch = {stats: await stats(), dom: await dom()};
  const ok8 = await requestBatch(0, 8);
  result.model2BatchOk = ok8;
  result.afterModel2Request = {stats: await stats(), dom: await dom()};
  result.longTasks = await evaluate('window.__LONGTASKS__');

  t.diagnostic("GAP2_RESULT " + JSON.stringify(result));
  assert.equal(result.linkedCount, COUNT, "all 320 textures linked");
  assert.ok(peak.cache.bytes <= MAX_BYTES && peak.cache.bytes > 0.9 * MAX_BYTES, "cache saturated at 4 MiB bound");
  assert.ok(peak.cache.evictions > 0, "natural LRU eviction occurred");
  assert.equal(peakDom.pngSrc, peak.cache.entries, "evicted LIVE DOM rows release their data:image/png src");
  assert.equal(peakDom.rows - peakDom.noSrc, peakDom.pngSrc, "every non-evicted row has src");
  assert.equal(result.afterCancel.stats.cache.entries, 0, "cancel clears cache");
  assert.equal(result.afterCancel.dom.src, 0, "cancel clears DOM src");
  assert.ok(result.afterReRequest.stats.cache.entries > 0, "re-request regenerates thumbnails after cancel");
  assert.equal(result.afterReRequest.dom.pngSrc, result.afterReRequest.stats.cache.entries, "re-request DOM src matches cache entries");
  assert.equal(result.afterModel2Request.stats.cache.entries, 8, "after full cancel, 8 model-2 thumbnails regenerate");
  assert.equal(result.afterModel2Request.dom.pngSrc, 8, "8 model-2 DOM src strings present");
});
