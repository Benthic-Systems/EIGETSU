// SPDX-License-Identifier: GPL-3.0-only
// Browser regression: the first real-geometry stage view (s011 boss room).
//
// Part A always runs: the honesty labels are in the viewer page and a six-part
// synthetic cluster assembles and renders (6 draw calls, pixel readback > 0).
// Part B runs only when the FateSR extraction is present on this machine: the
// real six models load through the verified KTID chain and render. Payloads
// are read in place and never committed or copied.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp, readFile, realpath, rm} from "node:fs/promises";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {readBrowserAsset} from "../tools/browser-assets.mjs";
import {browserAssets as assets} from "../tools/modules.mjs";

const EXTRACTION = process.env.FATESR_EXTRACTION ?? "E:\\FateSR-Private-Extraction-f2daff3\\payloads";
const extractionPresent = fs.existsSync(EXTRACTION);
const EXTRACTED_EXTENSIONS = ["g1m", "g1t", "ktid", "kidsobjdb"];
const DOCUMENTED_G1T_FILES = 90;

// Metadata only: extension -> file id -> path, read in place.
function extractionIndex(root) {
  const index = Object.fromEntries(EXTRACTED_EXTENSIONS.map(ext => [ext, new Map()]));
  const walk = dir => {
    for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { walk(full); continue; }
      const match = /_([0-9a-f]{8})\.([a-z0-9]+)$/i.exec(entry.name);
      if (!match) continue;
      const ext = match[2].toLowerCase();
      if (index[ext]) index[ext].set(parseInt(match[1], 16) >>> 0, full);
    }
  };
  walk(root);
  return index;
}

function syntheticStageDatabase() {
  const name=Buffer.from("obj-s901-fixture","ascii");
  const record=Buffer.alloc(36+name.length);
  record.write("IDOK0000");
  record.writeUInt32LE(record.length,8);
  record.writeUInt32LE(1,12);
  record.writeUInt32LE(0xc4b9b28d,16);
  record.writeUInt32LE(1,20);
  record.writeUInt32LE(1,24);
  record.writeUInt32LE(name.length,28);
  record.writeUInt32LE(0xc69eb271,32);
  name.copy(record,36);
  const header=Buffer.alloc(28);
  header.write("_DOK0000");
  header.writeUInt32LE(28,8);
  header.writeUInt32LE(10,12);
  header.writeUInt32LE(1,16);
  header.writeUInt32LE(header.length+record.length,24);
  return Buffer.concat([header,record]);
}

test("the boss-room real-mesh view renders and keeps its honesty labels", {timeout: 300000}, async t => {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "eigetsu-bossroom-"));
  const extraction = extractionPresent ? extractionIndex(EXTRACTION) : null;
  const server = createServer(async (req, res) => {
    const pathname = new URL(req.url, "http://127.0.0.1").pathname;
    if (req.method !== "GET") { res.writeHead(405).end(); return; }
    try {
      if (extraction && pathname === "/extraction/index.json") {
        const listing = Object.fromEntries(Object.entries(extraction).map(([ext, map]) => [ext, [...map.keys()]]));
        res.writeHead(200, {"Content-Type": "application/json", "Cache-Control": "no-store"}).end(JSON.stringify(listing));
        return;
      }
      const extracted = extraction && /^\/extraction\/([a-z0-9]+)\/([0-9a-f]{8})$/.exec(pathname);
      if (extracted && extraction[extracted[1]]?.has(parseInt(extracted[2], 16) >>> 0)) {
        const bytes = await readFile(extraction[extracted[1]].get(parseInt(extracted[2], 16) >>> 0));
        res.writeHead(200, {"Content-Type": "application/octet-stream", "Cache-Control": "no-store"}).end(bytes);
        return;
      }
      if (pathname === "/render.html") {
        res.writeHead(200, {"Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store"})
          .end("<!doctype html><meta charset=utf-8><title>boss-room render</title><body></body>");
        return;
      }
      const name = pathname.slice(1) || "index.html";
      if (!assets.has(name)) { res.writeHead(404).end(); return; }
      let bytes;
      if (name.startsWith("fonts/")) {
        try { bytes = await readFile(new URL("../" + name, import.meta.url)); }
        catch (error) {
          if (error.code !== "ENOENT") throw error;
          bytes = await readFile(new URL("../../../website/" + name, import.meta.url));
        }
      } else bytes = await readBrowserAsset(name, import.meta.url);
      res.writeHead(200, {"Content-Type": assets.get(name), "Cache-Control": "no-store"}).end(bytes);
    } catch { res.writeHead(500).end(); }
  });
  let launched = null, cdp = null;
  t.after(async () => {
    if (cdp) { try { await cdp.call("Browser.close"); } catch {} cdp.close(); }
    if (launched?.browser && launched.browser.exitCode === null && launched.browser.signalCode === null) launched.browser.kill();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    const actual = await realpath(profile), parent = await realpath(os.tmpdir());
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("eigetsu-bossroom-"))
      throw new Error("Refusing to remove an unexpected browser profile path.");
    await rm(actual, {recursive: true, force: true, maxRetries: 6, retryDelay: 200});
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  launched = await launchChromium(executable, profile);
  cdp = await connectCDP(launched.endpoint);
  const {targetId} = await cdp.call("Target.createTarget", {url: "about:blank"});
  const {sessionId} = await cdp.call("Target.attachToTarget", {targetId, flatten: true});
  const send = (method, params) => cdp.call(method, params, sessionId);
  const evaluate = async expression => {
    const response = await send("Runtime.evaluate", {expression, returnByValue: true, awaitPromise: true});
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text);
    return response.result.value;
  };
  await send("Page.enable");
  await send("Runtime.enable");
  const navigation = await send("Page.navigate", {url: "http://127.0.0.1:" + server.address().port + "/"});
  if (navigation.errorText) throw new Error(navigation.errorText);
  await waitFor(async () => {
    try { return await evaluate('document.querySelector("#folder-tab")?.getAttribute("aria-pressed") === "true"'); }
    catch { return false; }
  }, "viewer initialization");

  const entryLayout=await evaluate(`(() => {
    const q=selector=>document.querySelector(selector);
    return {
      studioParts:q("#studio-parts").closest("section").querySelector("h3").textContent,
      studioFiles:q("#studio-approved-files").closest("section").querySelector("h3").textContent,
      sound:q("#local-cinema-volume").closest("section").querySelector("h3").textContent,
      captions:q("#local-cinema-caption-file").closest("section").querySelector("h3").textContent
    };
  })()`);
  assert.deepEqual(entryLayout,{studioParts:"Parts",studioFiles:"Local files",sound:"Sound",captions:"Captions"});
  await evaluate(`(() => {
    const dt=new DataTransfer();
    dt.items.add(new File([Uint8Array.from(atob(${JSON.stringify(syntheticStageDatabase().toString("base64"))}),c=>c.charCodeAt(0))],"fixture.kidsobjdb"));
    const input=document.querySelector("#file-input");
    input.files=dt.files;
    input.dispatchEvent(new Event("change",{bubbles:true}));
    return true;
  })()`);
  await waitFor(()=>evaluate('!document.querySelector("#objdb-wrap").hidden'),"synthetic object database opens");
  const panels=()=>evaluate(`(() => ({
    active:document.querySelector("#objdb-wrap .px-tabs [aria-pressed=true]").textContent,
    displayed:["#objdb-scroll","#stage-block","#stage-placement"].map(s=>document.querySelector(s).getClientRects().length>0)
  }))()`);
  assert.deepEqual(await panels(),{active:"Records",displayed:[true,false,false]});
  await evaluate('document.querySelector("#objdb-wrap .px-tabs button:nth-child(2)").click();true');
  assert.deepEqual(await panels(),{active:"Stages",displayed:[false,true,false]});
  await evaluate('document.querySelector("#stage-rows tr[data-stage=s901]").click();true');
  await evaluate('document.querySelector("#stage-object-rows tr[data-index]").click();true');
  await waitFor(()=>evaluate('document.querySelector("#stage-detail .px-go").getClientRects().length>0'),"stage view action");
  await evaluate('document.querySelector("#stage-detail .px-go").click();true');
  assert.deepEqual(await panels(),{active:"Stage view",displayed:[false,false,true]});
  assert.equal(await evaluate('document.activeElement.textContent'),"Stage view");
  assert.equal(await evaluate('document.querySelector("#stage-placement-evidence").closest("details").open'),false);

  const labels = await evaluate('document.querySelector("#stage-real-mesh-evidence")?.textContent ?? ""');
  // The app page's CSP is connect-src 'none', so the render probe runs on a
  // minimal test page from the same server that can fetch the extraction.
  const {targetId: renderTarget} = await cdp.call("Target.createTarget", {url: "about:blank"});
  const {sessionId: renderSession} = await cdp.call("Target.attachToTarget", {targetId: renderTarget, flatten: true});
  const renderSend = (method, params) => cdp.call(method, params, renderSession);
  const renderEvaluate = async expression => {
    const response = await renderSend("Runtime.evaluate", {expression, returnByValue: true, awaitPromise: true});
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text);
    return response.result.value;
  };
  await renderSend("Page.enable");
  await renderSend("Runtime.enable");
  const renderNavigation = await renderSend("Page.navigate", {url: "http://127.0.0.1:" + server.address().port + "/render.html"});
  if (renderNavigation.errorText) throw new Error(renderNavigation.errorText);
  await waitFor(() => renderEvaluate("document.readyState === \"complete\""), "render page");

  const expression = `(async () => {
    const {loadBossRoom, mergeBossRoomModels, BOSS_ROOM_DOCUMENTED} = await import("./stage-bossroom.js");
    const {parseG1T, parseKTID, parseKidsobjdb, decodeTexture} = await import("./formats.js");
    const {ModelViewport, decodeBC7} = await import("./renderer.js");
    const {createObjectIndex} = await import("./autolink.js");
    const out = {};
    const canvas = document.createElement("canvas");
    canvas.style.width = "640px"; canvas.style.height = "480px";
    document.body.append(canvas);
    const view = new ModelViewport(canvas);
    const gl = view.gl;
    let draws = 0;
    const drawElements = gl.drawElements.bind(gl);
    gl.drawElements = (...args) => { draws++; return drawElements(...args); };
    const readback = () => {
      const w = canvas.width, h = canvas.height, px = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      let nonZero = 0;
      for (let i = 3; i < px.length; i += 4) if (px[i]) nonZero++;
      return nonZero;
    };
    const quad = x => ({submeshes: [{positions: new Float32Array([x, 0, 0, x + 1, 0, 0, x, 1, 0]),
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), uvs: new Float32Array([0, 0, 1, 0, 0, 1]),
      indices: new Uint32Array([0, 1, 2]), material: 0, hasUV: true}], materials: [{}]});
    const texture = {width: 2, height: 2, rgba: new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255,
      0, 0, 255, 255, 255, 255, 255, 255])};
    const parts = [];
    for (let i = 0; i < 6; i++) parts.push({model: quad(i * 2),
      instance: {position: [i, 0, 0], quaternion: [0, 0, 0, 1], scale: [1, 1, 1]},
      textures: new Map([[0, texture]])});
    const merged = mergeBossRoomModels(parts);
    view.setModel(merged.meshes);
    view.setMaterialTextures(merged.materialImages);
    draws = 0; view.draw();
    out.synthetic = {draws, nonZero: readback(), meshes: merged.meshes.length};
    const real = __REAL__;
    if (real) {
      const listing = await (await fetch("/extraction/index.json")).json();
      const byExt = new Map(Object.entries(listing).map(([ext, ids]) => [ext, new Set(ids)]));
      const assetFor = id => { for (const [ext, ids] of byExt) if (ids.has(id >>> 0)) return {ext}; return null; };
      const readAsset = async id => {
        const asset = assetFor(id);
        if (!asset) return null;
        const response = await fetch("/extraction/" + asset.ext + "/" + (id >>> 0).toString(16).padStart(8, "0"));
        return new Uint8Array(await response.arrayBuffer());
      };
      const ktid = async id => assetFor(id) ? parseKTID(await readAsset(id)) : null;
      const g1tCache = new Map();
      const g1t = async id => { if (!g1tCache.has(id)) g1tCache.set(id, parseG1T(await readAsset(id))); return g1tCache.get(id); };
      const decode = (data, index) => { let image = decodeTexture(data, index, 0); if (image.compressed) image = decodeBC7(image); return image; };
      const databaseHash = parseInt(BOSS_ROOM_DOCUMENTED.databaseFiles[0].split("_")[1].split(".")[0], 16);
      const index = createObjectIndex();
      index.addPayload(parseKidsobjdb(await readAsset(databaseHash)));
      const result = await loadBossRoom({assetFor, readAsset, objectIndex: index.finish(), ktid, g1t, decode, decodeBC7});
      if (result.ok) {
        view.setModel(result.merged.meshes);
        view.setMaterialTextures(result.merged.materialImages);
        draws = 0; view.draw();
        out.real = {draws, nonZero: readback(), models: result.stats.models,
          meshes: result.merged.meshes.length, g1tFiles: result.stats.g1tFiles, textures: result.stats.textures};
      } else out.real = {error: result.reason};
    }
    return out;
  })()`;
  const result = await renderEvaluate(expression.replace("__REAL__", extractionPresent ? "true" : "false"));

  // The labels are the honest part of the view and are always present.
  assert.match(labels, /Verified/);
  assert.match(labels, /Hypothesis/);
  assert.match(labels, /Unknown/);
  assert.match(labels, /0x4fc531d3/);
  // Six assembled parts -> six draw calls, and the readback sees lit texels.
  assert.equal(result.synthetic.meshes, 6);
  assert.equal(result.synthetic.draws, 6);
  assert.ok(result.synthetic.nonZero > 0, "synthetic readback was empty");

  if (!extractionPresent) { t.diagnostic("FateSR extraction absent - the real six-model render was skipped."); return; }
  assert.ok(result.real, "the real cluster render did not run");
  assert.equal(result.real.error, undefined, result.real.error);
  assert.equal(result.real.models, 6);
  assert.equal(result.real.g1tFiles, DOCUMENTED_G1T_FILES);
  assert.equal(result.real.draws, result.real.meshes);
  assert.ok(result.real.meshes > 0);
  assert.ok(result.real.nonZero > 0, "real readback was empty");
  t.diagnostic("real cluster: " + result.real.models + " models, " + result.real.meshes + " draw calls, " +
    result.real.textures + " textured materials, " + result.real.nonZero + " lit pixels");
});
