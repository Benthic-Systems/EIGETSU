// SPDX-License-Identifier: GPL-3.0-only
// Archer ERD-2026-044 Phase 4D verification gap 3:
// rendering contention: thumbnail generation while opening models and loading
// BC7 textures, rapid model switching, and session-restoration path.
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
import bc7Oracle from "./bc7-decode-oracle.mjs";

const FIXED_MTIME = 1700000000000;
const MODELS = [0x11111111, 0x11111112, 0x11111113, 0x11111114, 0x11111115, 0x11111116];
const KTID_BASE = 0x22222222, G1T_BASE = 0x33333333, H_MODEL_BASE = 0xA0000001, H_TEX_BASE = 0xC0000003;
const TEX_PER_MODEL = 16;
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
// Genuine BC7 mode blocks captured in tests/bc7-decode-oracle.mjs, tiled into
// 64x64 BC7 G1T textures. Each decoded texel block is real GPU BPTC output.
const BC7_BLOCKS = bc7Oracle.cases.filter(c => c.width === 4 && c.height === 4).map(c => Buffer.from(c.compressed, "base64"));
const bc7Texture = seed => {
  const blocks = Buffer.alloc(256 * 16);
  let x = (seed * 2654435761) >>> 0 || 1;
  for (let i = 0; i < 256; i++) {
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
    BC7_BLOCKS[x % BC7_BLOCKS.length].copy(blocks, i * 16);
  }
  return g1t({format: 0x5f, widthExp: 6, heightExp: 6, blocks});
};
const corpus = new Map();
function buildCorpus() {
  if (corpus.size) return corpus;
  const ktid = slots => {
    const b = Buffer.alloc(slots * 8);
    for (let i = 0; i < slots; i++) {
      b.writeUInt32LE(i, i * 8);
      b.writeUInt32LE(H_TEX_BASE + (slots === TEX_PER_MODEL ? 0 : (MODELS.indexOf(0x11111111) * 0)) + i, i * 8 + 4);
    }
    return b;
  };
  const dbRecords = [];
  for (let m = 0; m < MODELS.length; m++) {
    const hModel = H_MODEL_BASE + m, hTex = 0xB0000001 + m;
    const ktidId = KTID_BASE + m, texBase = H_TEX_BASE + m * TEX_PER_MODEL;
    dbRecords.push(record("IDOK", {object: hModel, typeInfo: CHAIN.typeModel, props: [
      {type: 4, name: CHAIN.modelData, values: [MODELS[m]]}, {type: 4, name: CHAIN.texturesState, values: [hTex]}]}));
    dbRecords.push(record("IDOK", {object: hTex, typeInfo: CHAIN.typeTextures, props: [
      {type: 4, name: CHAIN.bindTable, values: [ktidId]}]}));
    const ktid = Buffer.alloc(TEX_PER_MODEL * 8);
    for (let i = 0; i < TEX_PER_MODEL; i++) { ktid.writeUInt32LE(i, i * 8); ktid.writeUInt32LE(texBase + i, i * 8 + 4); }
    corpus.set(hex(ktidId) + ".ktid", ktid);
    for (let i = 0; i < TEX_PER_MODEL; i++) {
      dbRecords.push(record("IDOK", {object: texBase + i, typeInfo: CHAIN.typeTextureStatic, props: [
        {type: 4, name: CHAIN.texContext, values: [G1T_BASE + m * TEX_PER_MODEL + i]}]}));
      corpus.set(hex(G1T_BASE + m * TEX_PER_MODEL + i) + ".g1t", bc7Texture(m * TEX_PER_MODEL + i + 1));
    }
    corpus.set(hex(MODELS[m]) + ".g1m", g1m());
  }
  corpus.set("objects.kidsobjdb", database(...dbRecords));
  return corpus;
}

test("4D gap 3: rendering contention with BC7 textures and model switching", {timeout:600000}, async t => {
  const files = buildCorpus();
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "archer-4d-gap3-"));
  const server = createServer(async (req, res) => {
    const name = new URL(req.url, "http://127.0.0.1").pathname.slice(1) || "index.html";
    if (name === "corpus/bundle.js") {
      const payload = JSON.stringify([...files].map(([n, b]) => [n, b.toString("base64")]));
      res.writeHead(200, {"Content-Type": "application/javascript", "Cache-Control": "no-store"})
        .end("window.__ARCHER_CORPUS__=" + payload + ";");
      return;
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
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("archer-4d-gap3-"))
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
  await send("Page.navigate", {url: origin + "/?gap3=0"});
  await waitFor(async () => {
    try { return await evaluate('!!document.querySelector("#folder-remember") && !document.querySelector("#folder-remember").disabled'); }
    catch { return false; }
  }, "viewer init", 20000);
  const installProbes = () => evaluate(`(() => {
    window.__LONGTASKS__=[];
    try{new PerformanceObserver(list=>{for(const e of list.getEntries())window.__LONGTASKS__.push(Math.round(e.duration*100)/100);}).observe({entryTypes:["longtask"]});}catch{}
    return true;
  })()`);
  await installProbes();
  const webgl = await evaluate(`(() => {
    const gl=document.createElement("canvas").getContext("webgl2");
    const dbg=gl?.getExtension("WEBGL_debug_renderer_info");
    return {webgl2:!!gl, bptc:!!gl?.getExtension("EXT_texture_compression_bptc"),
      renderer:gl?(dbg?gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)):null};
  })()`);
  await evaluate(`new Promise((resolve, reject) => {
    const script = document.createElement("script"); script.src = "/corpus/bundle.js";
    script.onload = () => resolve(!!window.__ARCHER_CORPUS__); script.onerror = () => reject(new Error("bundle failed"));
    document.head.append(script);
  })`);
  await evaluate(`(() => {
    const transfer = new DataTransfer();
    for (const [name, base64] of window.__ARCHER_CORPUS__) {
      const f = new File([Uint8Array.from(atob(base64), c => c.charCodeAt(0))], name, {lastModified:${FIXED_MTIME}});
      Object.defineProperty(f, "webkitRelativePath", {value: "Contention/" + name});
      transfer.items.add(f);
    }
    const input = document.querySelector("#folder-input");
    input.files = transfer.files; input.dispatchEvent(new Event("change")); return true;
  })()`);
  await waitFor(() => evaluate(`[...document.querySelectorAll(".asset-row")].some(x=>x.textContent.includes(${JSON.stringify(hex(MODELS[0]) + ".g1m")}))`),
    "corpus indexed", 60000);

  const stats = () => evaluate('window.__EIGETSU_THUMBNAILS__.stats()');
  const longTasks = async () => evaluate('window.__LONGTASKS__');
  const resetLongTasks = () => evaluate('window.__LONGTASKS__=[];true');
  const openModel = async name => evaluate(`(() => {
    const t0=performance.now();
    document.querySelector("#folder-tab").click();
    [...document.querySelectorAll(".asset-row")].find(x=>x.textContent.includes(${JSON.stringify(name)})).click();
    document.querySelector("#folder-selection-open").click();
    return new Promise(resolve=>{
      const check=()=>{
        const ready=document.querySelector("#asset-title").textContent===${JSON.stringify(name)} &&
          Number(document.querySelector("#linked-textures-count").textContent)===${TEX_PER_MODEL} &&
          !document.querySelector("#folder-status").textContent.startsWith("Opening ");
        if(ready)return resolve(Math.round((performance.now()-t0)*100)/100);
        if(performance.now()-t0>30000)return resolve(null);
        setTimeout(check,10);};check();});
  })()`);
  const openDisclosure = () => evaluate('document.querySelector("#inspector-tab-textures").click();document.querySelector("#linked-textures-disclosure").open=true;true');
  const requestAll = () => evaluate(`(() => {
    const t0=performance.now(), before=window.__LONGTASKS__.length;
    document.querySelectorAll(".texture-thumb-request").forEach(b=>b.click());
    return new Promise(resolve=>{
      const check=()=>{
        const imgs=[...document.querySelectorAll("#linked-textures-list img.texture-thumb")];
        const ready=imgs.length===${TEX_PER_MODEL} && imgs.every(i=>i.hasAttribute("src")&&!i.hidden) &&
          window.__EIGETSU_THUMBNAILS__.stats().active===0;
        if(ready)return resolve({ms:Math.round((performance.now()-t0)*100)/100,
          longTasks:window.__LONGTASKS__.slice(before)});
        if(performance.now()-t0>20000)return resolve(null);
        setTimeout(check,10);};check();});
  })()`);

  const result = {webgl, corpusFiles: files.size, bc7Blocks: BC7_BLOCKS.length, browser: await send("Browser.getVersion")};

  // Phase A: model open + BC7 texture loading alone (baseline).
  await resetLongTasks();
  result.phaseA_modelOpenMs = await openModel(hex(MODELS[0]) + ".g1m");
  result.phaseA_bc7Surface = await evaluate(`(() => {
    const sel=document.querySelector("#texture-entry");
    const opts=[...sel.options].map(o=>o.textContent);
    if(opts.length){sel.selectedIndex=0;sel.dispatchEvent(new Event("change"));}
    return new Promise(resolve=>setTimeout(()=>resolve({
      textureEntryCount:opts.length, firstEntry:opts[0]??null,
      canvasBytes: document.querySelector("#texture-canvas").toDataURL().length,
      wrapHidden: document.querySelector("#texture-wrap").hidden
    }),250));
  })()`);
  result.phaseA_longTasks = await longTasks();
  await openDisclosure();
  result.phaseA_thumbnailsAlone = await requestAll();
  result.phaseA_longTasksWithThumbs = await longTasks();
  result.phaseA_stats = await stats();

  // Phase B: thumbnail generation concurrent with rapid model switching.
  await resetLongTasks();
  const switches = [];
  for (let m = 1; m < MODELS.length; m++) {
    const entry = await evaluate(`(() => {
      const t0=performance.now(), before=window.__LONGTASKS__.length;
      const buttons=[...document.querySelectorAll(".texture-thumb-request")];
      buttons.forEach(b=>b.click()); // start thumbnail generation for current model
      document.querySelector("#folder-tab").click();
      let target=[...document.querySelectorAll(".asset-row")].find(x=>x.textContent.includes(${JSON.stringify(hex(MODELS[m]) + ".g1m")}));
      if(!target&&!document.querySelector("#folder-more").hidden){document.querySelector("#folder-more").click();
        target=[...document.querySelectorAll(".asset-row")].find(x=>x.textContent.includes(${JSON.stringify(hex(MODELS[m]) + ".g1m")}));}
      if(!target)return {model:${JSON.stringify(hex(MODELS[m]) + ".g1m")},error:"row missing",rows:document.querySelectorAll(".asset-row").length};
      target.click();
      return new Promise(resolve=>{
        const check=()=>{
          const ready=document.querySelector("#asset-title").textContent===${JSON.stringify(hex(MODELS[m]) + ".g1m")} &&
            Number(document.querySelector("#linked-textures-count").textContent)===${TEX_PER_MODEL} &&
            !document.querySelector("#folder-status").textContent.startsWith("Opening ");
          if(ready)return resolve({model:${JSON.stringify(hex(MODELS[m]) + ".g1m")},ms:Math.round((performance.now()-t0)*100)/100,
            longTasks:window.__LONGTASKS__.slice(before),cache:window.__EIGETSU_THUMBNAILS__.stats().cache});
          if(performance.now()-t0>30000)return resolve({model:${JSON.stringify(hex(MODELS[m]) + ".g1m")},ms:null});
          setTimeout(check,10);};check();});
    })()`);
    switches.push(entry);
  }
  result.phaseB_rapidSwitches = switches;
  result.phaseB_longTasks = await longTasks();
  result.phaseB_stats = await stats();
  // Generate thumbnails for the final model after the rapid-switch storm.
  result.phaseB_thumbsAfterStorm = await requestAll();

  // Phase C: BC7 texture load while thumbnails are actively generating.
  await resetLongTasks();
  const contention = await evaluate(`(() => {
    const t0=performance.now(), before=window.__LONGTASKS__.length;
    // Start 16 BC7 thumbnail decodes, then immediately open another BC7 model.
    document.querySelectorAll(".texture-thumb-request").forEach(b=>b.click());
    document.querySelector("#folder-tab").click();
    [...document.querySelectorAll(".asset-row")].find(x=>x.textContent.includes(${JSON.stringify(hex(MODELS[0]) + ".g1m")})).click();
    document.querySelector("#folder-selection-open").click();
    return new Promise(resolve=>{
      const check=()=>{
        const ready=document.querySelector("#asset-title").textContent===${JSON.stringify(hex(MODELS[0]) + ".g1m")} &&
          Number(document.querySelector("#linked-textures-count").textContent)===${TEX_PER_MODEL} &&
          !document.querySelector("#folder-status").textContent.startsWith("Opening ") &&
          window.__EIGETSU_THUMBNAILS__.stats().active===0;
        if(ready)return resolve({ms:Math.round((performance.now()-t0)*100)/100,
          longTasks:window.__LONGTASKS__.slice(before),
          cancelled:window.__EIGETSU_THUMBNAILS__.stats().cancelled});
        if(performance.now()-t0>30000)return resolve(null);
        setTimeout(check,10);};check();});
  })()`);
  result.phaseC_contention = contention;
  result.phaseC_longTasks = await longTasks();
  const gen = result.phaseA_stats.generationMs;
  result.generationMsBefore = gen;

  // Phase D: session-restoration code path via saved IDB session record + reload
  // + re-selection of the synthetic folder (NOT a real FileSystemDirectoryHandle).
  const sessionAsset = {path: "Contention/" + hex(MODELS[2]) + ".g1m", name: hex(MODELS[2]) + ".g1m", ext: "g1m", fileId: "11111113"};
  // A selection can create a deep link. This phase tests session restore
  // without a competing URL selection, which intentionally takes precedence.
  await evaluate('history.replaceState(null,"",location.pathname+location.search)');
  // End the active viewer's writes before injecting the fixture. Otherwise a
  // pending selection save can overwrite the seeded record before the reload.
  await send("Page.reload", {ignoreCache: true});
  await waitFor(async () => {
    try { return await evaluate('!!document.querySelector("#folder-remember") && !document.querySelector("#folder-remember").disabled'); } catch { return false; }
  }, "idle viewer before seeding session", 20000);
  await evaluate(`new Promise((resolve,reject)=>{
    const req=indexedDB.open("eigetsu-folder-v1",3);
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>{const db=req.result,tx=db.transaction("folder","readwrite");
      tx.objectStore("folder").put({version:1,folderName:"Contention",asset:${JSON.stringify(sessionAsset)},
        camera:null,motion:null,texture:null,panel:null,workspace:null,restoreEnabled:true,savedAt:Date.now()},"session");
      tx.oncomplete=()=>{db.close();resolve(true);};tx.onerror=()=>reject(tx.error);};
  })`);
  await send("Page.reload", {ignoreCache: true});
  await waitFor(async () => {
    try { return await evaluate('!!document.querySelector("#folder-remember") && !document.querySelector("#folder-remember").disabled'); } catch { return false; }
  }, "reload for session restore", 20000);
  await installProbes();
  await evaluate(`new Promise((resolve, reject) => {
    const script = document.createElement("script"); script.src = "/corpus/bundle.js";
    script.onload = () => resolve(!!window.__ARCHER_CORPUS__); script.onerror = () => reject(new Error("bundle failed"));
    document.head.append(script);
  })`);
  await evaluate(`(() => {
    const transfer = new DataTransfer();
    for (const [name, base64] of window.__ARCHER_CORPUS__) {
      const f = new File([Uint8Array.from(atob(base64), c => c.charCodeAt(0))], name, {lastModified:${FIXED_MTIME}});
      Object.defineProperty(f, "webkitRelativePath", {value: "Contention/" + name});
      transfer.items.add(f);
    }
    const input = document.querySelector("#folder-input");
    input.files = transfer.files; input.dispatchEvent(new Event("change")); return true;
  })()`);
  const restore = await evaluate(`(() => {
    const t0=performance.now(), before=window.__LONGTASKS__.length;
    return new Promise(resolve=>{
      const check=()=>{
        const ready=document.querySelector("#asset-title").textContent===${JSON.stringify(sessionAsset.name)} &&
          Number(document.querySelector("#linked-textures-count").textContent)===${TEX_PER_MODEL};
        if(ready)return resolve({ms:Math.round((performance.now()-t0)*100)/100,
          longTasks:window.__LONGTASKS__.slice(before),title:document.querySelector("#asset-title").textContent});
        if(performance.now()-t0>30000)return resolve({ms:null,title:document.querySelector("#asset-title").textContent});
        setTimeout(check,10);};check();});
  })()`);
  await openDisclosure();
  result.phaseD_restore = restore;
  result.phaseD_thumbnailsDuringRestore = await requestAll();
  result.phaseD_longTasks = await longTasks();
  // Phase E: open a standalone BC7 G1T into the main texture preview canvas
  // while generating thumbnails for the currently linked model.
  await resetLongTasks();
  result.phaseE_bc7Preview = await evaluate(`(() => {
    const t0=performance.now(), before=window.__LONGTASKS__.length;
    document.querySelectorAll(".texture-thumb-request").forEach(b=>b.click());
    document.querySelector("#folder-tab").click();
    const target=[...document.querySelectorAll(".asset-row")].find(x=>x.textContent.includes(${JSON.stringify(hex(G1T_BASE) + ".g1t")}));
    target.click();
    return new Promise(resolve=>{
      const check=()=>{
        const wrap=document.querySelector("#texture-wrap");
        const canvas=document.querySelector("#texture-canvas");
        const ready=document.querySelector("#asset-title").textContent===${JSON.stringify(hex(G1T_BASE) + ".g1t")} &&
          !wrap.hidden && canvas.toDataURL().length>3000 &&
          window.__EIGETSU_THUMBNAILS__.stats().active===0;
        if(ready)return resolve({ms:Math.round((performance.now()-t0)*100)/100,
          canvasBytes:canvas.toDataURL().length, longTasks:window.__LONGTASKS__.slice(before),
          textureEntries:document.querySelectorAll("#texture-entry option").length});
        if(performance.now()-t0>30000)return resolve({ms:null,title:document.querySelector("#asset-title").textContent,
          wrapHidden:wrap.hidden,canvasBytes:canvas.toDataURL().length,
          longTasks:window.__LONGTASKS__.slice(before)});
        setTimeout(check,20);};check();});
  })()`);
  result.phaseE_longTasks = await longTasks();
  result.events = events;
  t.diagnostic("GAP3_RESULT " + JSON.stringify(result));
  assert.ok(result.phaseA_stats.generated >= TEX_PER_MODEL, "16 BC7 thumbnails generated via decodeBC7");
  assert.ok(result.phaseA_thumbnailsAlone, "baseline 16 BC7 thumbnail requests complete");
  assert.ok(result.phaseB_thumbsAfterStorm, "thumbnails complete after rapid model switching");
  assert.ok(result.phaseC_contention, "concurrent BC7 model open + thumbnail generation completes");
  assert.equal(result.phaseD_restore.title, sessionAsset.name, "saved session asset restored");
});
