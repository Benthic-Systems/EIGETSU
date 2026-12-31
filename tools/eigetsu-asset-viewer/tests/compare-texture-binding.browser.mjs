// SPDX-License-Identifier: GPL-3.0-only
// Deterministic real-browser acceptance for Compare per-pane G1M/G1T texture
// binding. Uses only explicit synthetic fixtures: two 2-material G1M models and
// three 4x4 solid-color BC1 G1T textures. No game files, no real VRAM claims.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp, readFile, rm, realpath} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {browserAssets} from "../tools/modules.mjs";
import {g1m, g1t} from "./fixtures.mjs";

// RGB565 endpoints equal -> every BC1 texel is that exact solid color.
const solidBC1 = rgb565 => Buffer.from([rgb565 & 255, rgb565 >> 8, rgb565 & 255, rgb565 >> 8, 0, 0, 0, 0]);
const redG1T = () => g1t({blocks: solidBC1(0xf800)});
const greenG1T = () => g1t({blocks: solidBC1(0x07e0)});
const blueG1T = () => g1t({blocks: solidBC1(0x001f)});

// Two visible quads with different material indices (0 and 1), each with a
// diffuse stage (type 1) pointing at the same-order loaded G1T entry.
const twoMaterialModel = (rightX, height) => Buffer.from(g1m({
  positions: [
    [0, 0, 0], [1, 0, 0], [1, height, 0], [0, height, 0],
    [rightX, 0, 0], [rightX + 1, 0, 0], [rightX + 1, height, 0], [rightX, height, 0]
  ],
  indices: [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7],
  textureStages: 2, materials: [[0], [1]],
  submeshes: [
    {paletteIndex: 0, materialIndex: 0, primitives: [{indexStart: 0, indexCount: 6, vertexStart: 0, vertexCount: 4}]},
    {paletteIndex: 0, materialIndex: 1, primitives: [{indexStart: 6, indexCount: 6, vertexStart: 4, vertexCount: 4}]}
  ],
  meshGroups: [{name: "Panels", indices: [0, 1]}]
}));
const smallModel = () => twoMaterialModel(2, 1);
const tallModel = () => twoMaterialModel(2, 2);

async function setup(t) {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "eigetsu-compare-texture-"));
  const server = createServer(async (req, res) => {
    const name = new URL(req.url, "http://127.0.0.1").pathname.slice(1) || "index.html";
    if (req.method !== "GET" || !browserAssets.has(name)) { res.writeHead(404).end(); return; }
    try {
      let bytes;
      if (name.startsWith("fonts/") || name.startsWith("shared/")) {
        try { bytes = await readFile(new URL("../" + name, import.meta.url)); }
        catch { bytes = await readFile(new URL("../../../website/" + name, import.meta.url)); }
      } else bytes = await readFile(new URL("../src/" + name, import.meta.url));
      if (name === "app.js") bytes = Buffer.concat([bytes, Buffer.from(
        "\n;window.__TEST_COMPARE_HOOKS__={assignmentRecord:((...a)=>{assignmentRecord(...a);refreshCompareSources();}),compareTextureSelections};")]);
      res.writeHead(200, {"Content-Type": browserAssets.get(name), "Cache-Control": "no-store"}).end(bytes);
    } catch (error) { res.writeHead(500).end(String(error)); }
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const launched = await launchChromium(executable, profile);
  const cdp = await connectCDP(launched.endpoint);
  const {targetId} = await cdp.call("Target.createTarget", {url: "about:blank"});
  const {sessionId} = await cdp.call("Target.attachToTarget", {targetId, flatten: true});
  const send = (method, params = {}) => cdp.call(method, params, sessionId);
  const evaluate = async expression => {
    const r = await send("Runtime.evaluate", {expression, returnByValue: true, awaitPromise: true});
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const wait = (expression, label, timeout = 30000) => waitFor(() => evaluate(expression), label, timeout);
  const key = async (name, code, vk, text = null) => {
    const common = {key: name, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk};
    await send("Input.dispatchKeyEvent", {type: "keyDown", ...common, ...(text ? {text, unmodifiedText: text} : {})});
    await send("Input.dispatchKeyEvent", {type: "keyUp", ...common});
  };
  const canvasShot = async selector => {
    const rect = await evaluate(`(() => { const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return {x:r.x,y:r.y,width:r.width,height:r.height}; })()`);
    assert.ok(rect.width > 10 && rect.height > 10, "visible canvas rect for " + selector + ": " + JSON.stringify(rect));
    return (await send("Page.captureScreenshot", {format: "png", clip: {...rect, scale: 1}})).data;
  };
  await send("Page.enable");
  await send("Page.addScriptToEvaluateOnNewDocument", {source: `(() => {
    const stats = {create:{}, delete:{}, live:{bufferBytes:0}};
    const uploads = [];
    const proto = WebGL2RenderingContext.prototype;
    const sizes = new WeakMap(), bound = {};
    const bb = proto.bindBuffer;
    if (bb) proto.bindBuffer = function(target, buffer) {
      const result = bb.apply(this, arguments);
      bound[target] = buffer;
      return result;
    };
    const bd = proto.bufferData;
    if (bd) proto.bufferData = function(target, data, ...rest) {
      const result = bd.apply(this, arguments);
      const bytes = typeof data === "number" ? data : (data?.byteLength ?? 0);
      const buffer = bound[target];
      if (buffer) {
        const previous = sizes.get(buffer) ?? 0;
        sizes.set(buffer, bytes);
        stats.live.bufferBytes += bytes - previous;
      }
      return result;
    };
    const ti = proto.texImage2D;
    if (ti) proto.texImage2D = function(...args) {
      const data = args[args.length - 1];
      const canvas = this.canvas?.id;
      if (canvas && args[3] === 4 && args[4] === 4 && data && data.length >= 4) {
        uploads.push({canvas, width:args[3], height:args[4], rgba:[data[0],data[1],data[2],data[3]]});
        if (uploads.length > 200) uploads.shift();
      }
      return ti.apply(this, args);
    };
    for (const kind of ["Program","Buffer","VertexArray","Texture","Sampler"]) {
      const c = "create"+kind, d = "delete"+kind;
      const oc = proto[c], od = proto[d];
      stats.create[kind]=0; stats.delete[kind]=0; stats.live[kind]=0;
      if (oc) proto[c] = function(...args){ const obj=oc.apply(this,args); if(obj){stats.create[kind]++;stats.live[kind]++;} return obj; };
      if (od) proto[d] = function(obj){ if(obj){stats.live[kind]--; if(kind==="Buffer"){stats.live.bufferBytes -= sizes.get(obj)??0; sizes.delete(obj);}} stats.delete[kind]++; return od.apply(this,arguments); };
    }
    window.__GL_STATS__ = () => ({create:{...stats.create}, delete:{...stats.delete}, live:{...stats.live}});
    window.__GL_UPLOADS__ = () => uploads.slice();
    window.__GL_UPLOADS_RESET__ = () => { uploads.length = 0; };
  })();`});
  t.after(async () => {
    if (cdp) { try { await cdp.call("Browser.close"); } catch {} cdp.close(); }
    if (launched?.browser.exitCode === null && launched.browser.signalCode === null) launched.browser.kill();
    if (launched) await Promise.race([launched.exited, new Promise(r => setTimeout(r, 3000))]);
    server.closeAllConnections(); await new Promise(r => server.close(r));
    const actual = await realpath(profile), parent = await realpath(os.tmpdir());
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("eigetsu-compare-texture-")) throw Error("Unexpected profile path");
    await rm(actual, {recursive: true, force: true, maxRetries: 6, retryDelay: 200});
  });
  return {send, evaluate, wait, key, canvasShot, port: server.address().port};
}

// Count dominant-channel pixels in a canvas screenshot. The synthetic quad
// colors survive lighting with their dominant channel intact; background is
// dark neutral and stays below the brightness floor.
const colorCounts = (evaluate, shot) => evaluate(`(async () => {
  const img = new Image(); img.src = "data:image/png;base64," + ${JSON.stringify(shot)}; await img.decode();
  const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
  const ctx = c.getContext("2d"); ctx.drawImage(img, 0, 0);
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  let red = 0, green = 0, blue = 0, bright = 0;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i+1], b = d[i+2];
    if (r + g + b < 150) continue;
    bright++;
    if (r > 90 && r > g * 1.5 + 20 && r > b * 1.5 + 20) red++;
    else if (g > 90 && g > r * 1.5 + 20 && g > b * 1.5 + 20) green++;
    else if (b > 90 && b > r * 1.5 + 20 && b > g * 1.5 + 20) blue++;
  }
  return {red, green, blue, bright};
})()`);

const pixelDiff = (evaluate, a, b) => evaluate(`(async () => {
  const load = async src => { const img=new Image(); img.src="data:image/png;base64,"+src; await img.decode(); const c=document.createElement("canvas"); c.width=img.width; c.height=img.height; const ctx=c.getContext("2d"); ctx.drawImage(img,0,0); return ctx.getImageData(0,0,img.width,img.height).data; };
  const A=await load(${JSON.stringify(a)}), B=await load(${JSON.stringify(b)});
  let sum=0,n=0,changed=0;
  for(let i=0;i<A.length;i+=4){let pixelMax=0;
    for(let k=0;k<3;k++){const d=Math.abs(A[i+k]-B[i+k]); sum+=d; if(d>pixelMax)pixelMax=d; n++;}
    if(pixelMax>8)changed++;}
  return {mean:Math.round(sum/n*1000)/1000, ratio:Math.round(changed/(n/3)*100000)/100000};
})()`);

const setSelect = (evaluate, selector, value) => evaluate(`(() => {
  const el = document.querySelector(${JSON.stringify(selector)});
  const option = [...el.options].find(o => o.value === ${JSON.stringify(value)});
  if (!option) throw Error("Missing option " + ${JSON.stringify(value)} + " in " + ${JSON.stringify(selector)});
  el.value = option.value; el.dispatchEvent(new Event("change")); return option.value;
})()`);
const optionByLabel = (evaluate, selector, prefix) => evaluate(`(() => {
  const el = document.querySelector(${JSON.stringify(selector)});
  const option = [...el.options].find(o => o.value.startsWith(${JSON.stringify(prefix)}) || o.textContent.startsWith(${JSON.stringify(prefix)}));
  if (!option) throw Error("Missing option starting with " + ${JSON.stringify(prefix)});
  return option.value;
})()`);
const orbit = async (send, evaluate, slot) => {
  const rect = await evaluate(`(() => { const r=document.querySelector("#compare-canvas-${slot.toLowerCase()}").getBoundingClientRect(); return {x:r.x+r.width/2, y:r.y+r.height/2}; })()`);
  const {x, y} = rect;
  await send("Input.dispatchMouseEvent", {type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1});
  await send("Input.dispatchMouseEvent", {type: "mouseMoved", x: x + 50, y: y - 25, button: "left", buttons: 1});
  await send("Input.dispatchMouseEvent", {type: "mouseReleased", x: x + 50, y: y - 25, button: "left", buttons: 0, clickCount: 1});
  await new Promise(r => setTimeout(r, 150));
};

// Require expected solid-channel colors to dominate while allowing a small
// number of lighting/antialiasing false positives in unused channels.
const assertColors = (counts, expected, label) => {
  const floor = Math.min(...expected.map(c => counts[c]));
  assert.ok(floor > 100, label + ": " + JSON.stringify(counts));
  for (const channel of ["red", "green", "blue"]) {
    if (!expected.includes(channel)) {
      assert.ok(counts[channel] < floor * 0.12 + 20,
        label + " should not have " + channel + ": " + JSON.stringify(counts));
    }
  }
};

test("compare per-pane submesh texture binding: visible/readback, rejection, replacement, independent camera/selection, cleanup and reset", {timeout: 300000}, async t => {
  const {send, evaluate, wait, key, canvasShot, port} = await setup(t);
  await send("Emulation.setDeviceMetricsOverride", {width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false});
  await send("Page.navigate", {url: "http://127.0.0.1:" + port});
  await wait('!!window.__EIGETSU_COMPARE__ && !!document.querySelector("#compare-toggle")', "viewer ready");

  const files = [
    ["M0000001.g1m", smallModel().toString("base64")],
    ["M0000002.g1m", tallModel().toString("base64")],
    ["T0000001.g1t", redG1T().toString("base64")],
    ["T0000002.g1t", greenG1T().toString("base64")],
    ["T0000003.g1t", blueG1T().toString("base64")]
  ];
  await evaluate(`(() => {
    const dt = new DataTransfer();
    for (const [name, b64] of ${JSON.stringify(files)}) dt.items.add(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], name, {lastModified: 1700000000000}));
    const input = document.querySelector("#file-input"); input.files = dt.files;
    input.dispatchEvent(new Event("change")); return true;
  })()`);
  await wait('["M0000001.g1m","M0000002.g1m","T0000001.g1t","T0000002.g1t","T0000003.g1t"].every(name => [...document.querySelectorAll("#library-list .asset-row")].some(b => b.textContent.includes(name)))', "synthetic G1M and G1T fixtures");
  // Restore the 3D single preview; importing the last G1T shows its 2D preview.
  await evaluate('(() => { [...document.querySelectorAll("#library-list .asset-row")].find(b => b.textContent.includes("M0000001.g1m")).click(); return true; })()');
  await wait('document.querySelector("#model-canvas").hidden === false && document.querySelector("#asset-title").textContent === "M0000001.g1m"', "single 3D preview restored");
  await new Promise(r => setTimeout(r, 300));
  const beforeSingle = await canvasShot("#model-canvas");
  const glBeforeOpen = await evaluate("__GL_STATS__()");

  await evaluate('document.querySelector("#compare-toggle").focus(); true');
  await key("Enter", "Enter", 13, "\r");
  await wait('window.__EIGETSU_COMPARE__.active() && __EIGETSU_COMPARE__.state().slots.A.status === "ready" && __EIGETSU_COMPARE__.state().slots.B.status === "ready"', "both compare panes ready");
  assert.equal(await evaluate('__EIGETSU_COMPARE__.textureBudget()'), 64 * 1024 * 1024, "64 MiB estimate budget (not VRAM)");

  const modelOpts = await evaluate('[...document.querySelector("#compare-model-a").options].map(o=>[o.value,o.textContent])');
  assert.equal(modelOpts.length, 3);
  const optModel = await optionByLabel(evaluate, "#compare-texture-source-a", "@model");
  const optRed = await optionByLabel(evaluate, "#compare-texture-source-a", "T0000001.g1t");
  const optGreen = await optionByLabel(evaluate, "#compare-texture-source-a", "T0000002.g1t");
  const optBlue = await optionByLabel(evaluate, "#compare-texture-source-a", "T0000003.g1t");
  assert.ok(optModel && optRed && optGreen && optBlue, "both panes offer resolved stages and three local G1T entries");

  // A: per-submesh resolved stages (material 0 -> red, material 1 -> green).
  // B: manual single G1T (blue fallback across that pane's submeshes).
  await setSelect(evaluate, "#compare-texture-source-a", optModel);
  await setSelect(evaluate, "#compare-texture-source-b", optBlue);
  await wait('__EIGETSU_COMPARE__.textureState("A").status === "complete" && __EIGETSU_COMPARE__.textureState("B").status === "complete"', "per-pane texture assignments complete");
  const initial = await evaluate('({A:__EIGETSU_COMPARE__.textureState("A"),B:__EIGETSU_COMPARE__.textureState("B"),gl:__GL_STATS__(),uploads:__GL_UPLOADS__()})');
  assert.match(initial.A.detail, /2 material texture\(s\)/, "A resolved two model stage materials");
  assert.match(initial.B.detail, /T0000003\.g1t/, "B uses the chosen local G1T");
  assert.notEqual(initial.A.identity, initial.B.identity, "per-pane texture identities are distinct");
  assert.equal(initial.A.retained, true);
  assert.equal(initial.B.retained, true);
  assert.equal(initial.gl.live.Texture, glBeforeOpen.live.Texture + 3, "A uploaded 2 material textures and B uploaded 1 fallback texture");
  const uploadsA = initial.uploads.filter(u => u.canvas === "compare-canvas-a").map(u => u.rgba.join(","));
  const uploadsB = initial.uploads.filter(u => u.canvas === "compare-canvas-b").map(u => u.rgba.join(","));
  assert.ok(uploadsA.includes("255,0,0,255") && uploadsA.includes("0,255,0,255"), "A GL upload readback: red + green per submesh: " + JSON.stringify(uploadsA));
  assert.ok(uploadsB.includes("0,0,255,255"), "B GL upload readback: blue fallback: " + JSON.stringify(uploadsB));
  assert.match(await evaluate('document.querySelector("#compare-texture-status-a").textContent'), /2 material texture\(s\)/);
  assert.match(await evaluate('document.querySelector("#compare-texture-status-b").textContent'), /T0000003\.g1t/);

  const shotA = await canvasShot("#compare-canvas-a"), shotB = await canvasShot("#compare-canvas-b");
  const countsA = await colorCounts(evaluate, shotA), countsB = await colorCounts(evaluate, shotB);
  assertColors(countsA, ["red", "green"], "A visibly shows both red and green submeshes");
  assertColors(countsB, ["blue"], "B visibly shows blue on both submeshes");

  // Capacity rejection keeps the previous committed texture, visible and live,
  // and refuses the plan from parsed dimensions before any BC7 decompression.
  const decodesBeforeReject = await evaluate('__EIGETSU_COMPARE__.decodes()');
  await evaluate('__EIGETSU_COMPARE__.setTextureBudget(1); window.__GL_UPLOADS_RESET__(); true');
  await setSelect(evaluate, "#compare-texture-source-b", optGreen);
  await wait('__EIGETSU_COMPARE__.textureState("B").status === "retained" && /capacity budget/i.test(__EIGETSU_COMPARE__.textureState("B").detail)', "B capacity rejection reported");
  const rejected = await evaluate('({B:__EIGETSU_COMPARE__.textureState("B"),gl:__GL_STATS__(),uploads:__GL_UPLOADS__(),status:document.querySelector("#compare-texture-status-b").textContent,decodes:__EIGETSU_COMPARE__.decodes()})');
  assert.equal(rejected.B.currentStatus, "complete", "B's previous texture remains committed");
  assert.match(rejected.status, /^Previous texture remains:/, "visible rejection notice on B");
  assert.equal(rejected.gl.live.Texture, initial.gl.live.Texture, "rejection uploaded no texture");
  assert.equal(rejected.uploads.length, 0, "no GL upload on rejected selection");
  assert.equal(rejected.decodes, decodesBeforeReject, "zero decodes on rejected manual plan");
  assertColors(await colorCounts(evaluate, await canvasShot("#compare-canvas-b")), ["blue"], "B still visibly blue after rejection");
  assert.equal(await evaluate('document.querySelector("#compare-texture-source-b").value'), optBlue, "B selector stays at the retained option");
  // Model-stage aggregate is also rejected before decompression.
  await setSelect(evaluate, "#compare-texture-source-a", optModel);
  await wait('__EIGETSU_COMPARE__.textureState("A").status === "retained" && /capacity budget/i.test(__EIGETSU_COMPARE__.textureState("A").detail)', "A aggregate rejection reported");
  assert.equal(await evaluate('__EIGETSU_COMPARE__.decodes()'), decodesBeforeReject, "zero decodes on rejected model-stage aggregate");
  // Clearing a selection discards its committed identity so a later failed
  // selection cannot resurrect the cleared option in the dropdown.
  await setSelect(evaluate, "#compare-texture-source-b", "");
  await setSelect(evaluate, "#compare-texture-source-b", optGreen);
  await wait('__EIGETSU_COMPARE__.textureState("B").status === "unresolved"', "failed selection after clear stays unresolved");
  assert.equal(await evaluate('document.querySelector("#compare-texture-source-b").value'), "", "cleared selection was not resurrected");
  await evaluate('__EIGETSU_COMPARE__.setTextureBudget(64*1024*1024); true');
  await setSelect(evaluate, "#compare-texture-source-b", optBlue);
  await wait('__EIGETSU_COMPARE__.textureState("B").status === "complete"', "B restored before replacement checks");

  // Replacement: B switches to green, A switches from per-submesh to blue.
  await setSelect(evaluate, "#compare-texture-source-b", optGreen);
  await wait('__EIGETSU_COMPARE__.textureState("B").status === "complete" && /T0000002\\.g1t/.test(__EIGETSU_COMPARE__.textureState("B").detail)', "B replaced with green");
  const afterB = await colorCounts(evaluate, await canvasShot("#compare-canvas-b"));
  assertColors(afterB, ["green"], "B replacement visibly green");
  assertColors(await colorCounts(evaluate, await canvasShot("#compare-canvas-a")), ["red", "green"], "A unaffected by B replacement");
  await setSelect(evaluate, "#compare-texture-source-a", optBlue);
  await wait('__EIGETSU_COMPARE__.textureState("A").status === "complete" && /T0000003\\.g1t/.test(__EIGETSU_COMPARE__.textureState("A").detail)', "A replaced with blue fallback");
  const repl = await evaluate('({gl:__GL_STATS__(),uploads:__GL_UPLOADS__()})');
  assert.equal(repl.gl.live.Texture, glBeforeOpen.live.Texture + 2, "one live texture per pane after replacement");
  assert.ok(repl.uploads.some(u => u.canvas === "compare-canvas-a" && u.rgba.join(",") === "0,0,255,255"), "A GL readback shows blue");
  assert.ok(repl.uploads.some(u => u.canvas === "compare-canvas-b" && u.rgba.join(",") === "0,255,0,255"), "B GL readback shows green");
  const countsReplA = await colorCounts(evaluate, await canvasShot("#compare-canvas-a"));
  assertColors(countsReplA, ["blue"], "A visibly replaced with blue");

  // Restore A's per-submesh binding for independent submesh visibility checks.
  await setSelect(evaluate, "#compare-texture-source-a", optModel);
  await wait('__EIGETSU_COMPARE__.textureState("A").status === "complete" && /2 material texture\\(s\\)/.test(__EIGETSU_COMPARE__.textureState("A").detail)', "A per-submesh binding restored");

  // Adding and removing a G1T while Compare is open refreshes pane dropdowns;
  // removing the selected source releases that pane's texture and resets it.
  const beforeAdd = await evaluate('document.querySelector("#compare-texture-source-b").options.length');
  await evaluate(`(() => {
    const dt = new DataTransfer();
    dt.items.add(new File([Uint8Array.from(atob(${JSON.stringify(redG1T().toString("base64"))}), c => c.charCodeAt(0))], "T0000004.g1t", {lastModified: 1700000000000}));
    const input = document.querySelector("#file-input"); input.files = dt.files;
    input.dispatchEvent(new Event("change")); return true;
  })()`);
  await wait('document.querySelector("#compare-texture-source-b").options.length === ' + (beforeAdd + 1), "new G1T offered while Compare is open");
  const optAdded = await optionByLabel(evaluate, "#compare-texture-source-b", "T0000004.g1t");
  await setSelect(evaluate, "#compare-texture-source-b", optAdded);
  await wait('__EIGETSU_COMPARE__.textureState("B").status === "complete" && /T0000004\\.g1t/.test(__EIGETSU_COMPARE__.textureState("B").detail)', "B uses added G1T");
  await evaluate('(() => { [...document.querySelectorAll("#library-list .asset-row-wrap")].find(b => b.textContent.includes("T0000004.g1t")).querySelector(".session-remove").click(); return true; })()');
  await wait('document.querySelector("#compare-texture-source-b").options.length === ' + beforeAdd, "removed G1T dropped from dropdown");
  assert.equal(await evaluate('document.querySelector("#compare-texture-source-b").value'), "", "removed source selection reset");
  assert.equal(await evaluate('__EIGETSU_COMPARE__.textureState("B").retained'), false, "removed source released pane texture");
  // Importing the extra G1T switched the single preview to 2D; restore the 3D
  // model so the post-compare single-preview isolation check stays comparable.
  await evaluate('(() => { [...document.querySelectorAll("#library-list .asset-row")].find(b => b.textContent.includes("M0000001.g1m")).click(); return true; })()');
  await wait('document.querySelector("#model-canvas").hidden === false', "single 3D preview restored");
  await setSelect(evaluate, "#compare-texture-source-b", optGreen);
  await wait('__EIGETSU_COMPARE__.textureState("B").status === "complete"', "B restored to green");

  // Auto-link Complete refreshes the @model stage binding while Compare is open.
  const beforeCompleteDecodes = await evaluate('__EIGETSU_COMPARE__.decodes()');
  await evaluate('window.__TEST_COMPARE_HOOKS__.compareTextureSelections.A.sourceKey="stale"; window.__TEST_COMPARE_HOOKS__.assignmentRecord("Complete"); true');
  await wait('__EIGETSU_COMPARE__.decodes() > ' + beforeCompleteDecodes + ' && /Linked session-order G1T stages/.test(__EIGETSU_COMPARE__.textureState("A").detail)',
    "auto-link Complete re-resolved A's model-stage binding");

  // Independent camera and submesh/group selection with sync off.
  await evaluate('document.querySelector("#compare-sync").focus(); true');
  await key(" ", "Space", 32, " ");
  assert.equal(await evaluate('document.querySelector("#compare-sync").checked'), false);
  await orbit(send, evaluate, "A");
  const apart = await evaluate("__EIGETSU_COMPARE__.cameras()");
  assert.notEqual(apart.A.yaw, apart.B.yaw, "sync-off orbit moves only A");
  await setSelect(evaluate, "#compare-mesh-a", "1");
  const hidden = await evaluate("__EIGETSU_COMPARE__.cameras()");
  assert.equal(hidden.A.hidden.length, 1, "A hides one submesh");
  assert.equal(hidden.B.hidden.length, 0, "B keeps all submeshes");
  const countsHiddenA = await colorCounts(evaluate, await canvasShot("#compare-canvas-a"));
  assertColors(countsHiddenA, ["green"], "hiding submesh 0 removes A's red material only");
  assertColors(await colorCounts(evaluate, await canvasShot("#compare-canvas-b")), ["green"], "B still shows its own green texture");
  await setSelect(evaluate, "#compare-mesh-a", "");

  await evaluate('document.querySelector("#compare-appearance-a").open = true; true');
  await wait('document.querySelector("#compare-group-list-a input[type=checkbox]")', "group checkbox");
  const groupKey = await evaluate(`(() => {const box=document.querySelector("#compare-group-list-a input[type=checkbox]");box.focus();return box.dataset.groupKey;})()`);
  await key(" ", "Space", 32, " ");
  const groupState = await evaluate(`(() => {const box=document.querySelector("#compare-group-list-a input[type=checkbox]");return {focused:document.activeElement===box,key:box.dataset.groupKey,checked:box.checked};})()`);
  assert.equal(groupState.focused, true, "group checkbox keeps keyboard focus after visibility update");
  assert.equal(groupState.key, groupKey);
  assert.equal(groupState.checked, false);
  await key(" ", "Space", 32, " ");

  await evaluate('document.querySelector("#compare-reset").click(); true');
  const reset = await evaluate("__EIGETSU_COMPARE__.cameras()");
  assert.equal(reset.A.zoom, 1);
  assert.equal(reset.B.zoom, 1);
  assert.equal(reset.A.yaw, .65);
  assert.equal(reset.B.yaw, .65);
  await orbit(send, evaluate, "A");
  assert.notEqual((await evaluate("__EIGETSU_COMPARE__.cameras()")).A.yaw, (await evaluate("__EIGETSU_COMPARE__.cameras()")).B.yaw, "reset does not relink sync-off cameras");
  await evaluate('document.querySelector("#compare-sync").focus(); true');
  await key(" ", "Space", 32, " ");
  assert.equal((await evaluate("__EIGETSU_COMPARE__.cameras()")).A.yaw, (await evaluate("__EIGETSU_COMPARE__.cameras()")).B.yaw, "re-enabling sync realigns cameras");

  // Model replacement clears only that pane's texture and releases its GPU set.
  const beforeModelSwap = await evaluate("__GL_STATS__()");
  await setSelect(evaluate, "#compare-model-a", modelOpts[2][0]);
  await wait('__EIGETSU_COMPARE__.state().slots.A.modelId === "' + modelOpts[2][0] + '" && __EIGETSU_COMPARE__.state().slots.A.status === "ready" && __EIGETSU_COMPARE__.textureState("A").status === "unresolved"', "A model swap clears A's texture");
  const afterModelSwap = await evaluate('({A:__EIGETSU_COMPARE__.textureState("A"),B:__EIGETSU_COMPARE__.textureState("B"),gl:__GL_STATS__()})');
  assert.match(afterModelSwap.A.detail, /Model changed/, "A texture cleared on model change");
  assert.equal(afterModelSwap.A.retained, false);
  assert.equal(afterModelSwap.B.status, "complete", "B keeps its own texture");
  assert.equal(afterModelSwap.gl.live.Texture, beforeModelSwap.live.Texture - 2, "A's two material textures released");

  // Closing Compare clears both selections and releases all compare GL state.
  await evaluate('document.querySelector("#compare-model-a").focus(); true');
  await key("Escape", "Escape", 27);
  await wait('!window.__EIGETSU_COMPARE__.active() && document.querySelector("#compare-panel").hidden', "compare closed");
  const closed = await evaluate('({A:__EIGETSU_COMPARE__.textureState("A"),B:__EIGETSU_COMPARE__.textureState("B"),gl:__GL_STATS__(),cams:__EIGETSU_COMPARE__.cameras(),canvasHidden:document.querySelector("#model-canvas").hidden})');
  assert.equal(closed.A.retained, false);
  assert.equal(closed.B.retained, false);
  assert.equal(closed.cams.A, null);
  assert.equal(closed.cams.B, null);
  assert.equal(closed.gl.live.Texture, glBeforeOpen.live.Texture, "all compare textures released");
  assert.equal(closed.gl.live.Buffer, glBeforeOpen.live.Buffer, "all compare buffers released");
  assert.equal(closed.gl.live.VertexArray, glBeforeOpen.live.VertexArray, "all compare VAOs released");
  assert.equal(closed.gl.live.Sampler, glBeforeOpen.live.Sampler, "all compare samplers released");
  assert.equal(closed.gl.live.Program, glBeforeOpen.live.Program, "all compare programs released");
  assert.equal(closed.canvasHidden, false, "single preview restored");
  await new Promise(r => setTimeout(r, 250));
  const delta = await pixelDiff(evaluate, beforeSingle, await canvasShot("#model-canvas"));
  assert.ok(delta.mean < 0.5 && delta.ratio < 0.005, "single preview pixels unchanged after compare: " + JSON.stringify(delta));

  // Reopen starts with clean, reset texture selections on both panes.
  await evaluate('document.querySelector("#compare-toggle").click(); true');
  await wait('window.__EIGETSU_COMPARE__.active() && __EIGETSU_COMPARE__.state().slots.A.status === "ready" && __EIGETSU_COMPARE__.state().slots.B.status === "ready"', "compare reopened");
  const reopened = await evaluate('({A:document.querySelector("#compare-texture-source-a").value,B:document.querySelector("#compare-texture-source-b").value,tA:__EIGETSU_COMPARE__.textureState("A"),tB:__EIGETSU_COMPARE__.textureState("B"),statusA:document.querySelector("#compare-texture-status-a").textContent,gl:__GL_STATS__()})');
  assert.equal(reopened.A, "");
  assert.equal(reopened.B, "");
  assert.equal(reopened.tA.retained, false);
  assert.equal(reopened.tB.retained, false);
  assert.match(reopened.statusA, /No texture assigned/);
  assert.equal(reopened.gl.live.Texture, glBeforeOpen.live.Texture, "no textures uploaded after reopen reset");
});

test("compare cleanup failure ledger records quarantined GL texture deletion", {timeout: 240000}, async t => {
  const {send, evaluate, wait, key, port} = await setup(t);
  await send("Emulation.setDeviceMetricsOverride", {width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false});
  await send("Page.navigate", {url: "http://127.0.0.1:" + port});
  await wait('!!window.__EIGETSU_COMPARE__ && !!document.querySelector("#compare-toggle")', "viewer ready");
  const files = [["M0000001.g1m", smallModel().toString("base64")], ["T0000001.g1t", redG1T().toString("base64")]];
  await evaluate(`(() => {
    const dt = new DataTransfer();
    for (const [name, b64] of ${JSON.stringify(files)}) dt.items.add(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], name, {lastModified: 1700000000000}));
    const input = document.querySelector("#file-input"); input.files = dt.files;
    input.dispatchEvent(new Event("change")); return true;
  })()`);
  await wait('["M0000001.g1m","T0000001.g1t"].every(name => [...document.querySelectorAll("#library-list .asset-row")].some(b => b.textContent.includes(name)))', "synthetic fixtures");
  await evaluate('(() => { [...document.querySelectorAll("#library-list .asset-row")].find(b => b.textContent.includes("M0000001.g1m")).click(); return true; })()');
  await new Promise(r => setTimeout(r, 200));
  await evaluate('document.querySelector("#compare-toggle").focus(); true');
  await key("Enter", "Enter", 13, "\r");
  await wait('window.__EIGETSU_COMPARE__.active() && __EIGETSU_COMPARE__.state().slots.A.status === "ready"', "pane ready");
  const optRed = await optionByLabel(evaluate, "#compare-texture-source-a", "T0000001.g1t");
  await setSelect(evaluate, "#compare-texture-source-a", optRed);
  await wait('__EIGETSU_COMPARE__.textureState("A").status === "complete"', "texture committed");
  // Fail exactly one GL delete during the pane clear; the renderer quarantine
  // and app cleanup ledger must both retain the failure honestly.
  await evaluate(`(() => {
    const proto = WebGL2RenderingContext.prototype;
    const original = proto.deleteTexture;
    proto.deleteTexture = function(texture) {
      proto.deleteTexture = original;
      throw new Error("synthetic delete failure");
    };
    return true;
  })()`);
  await setSelect(evaluate, "#compare-texture-source-a", "");
  await wait('__EIGETSU_COMPARE__.cleanupFailures().length === 1', "cleanup failure recorded");
  const ledger = await evaluate('({failures:__EIGETSU_COMPARE__.cleanupFailures(),status:document.querySelector("#compare-texture-status-a").textContent})');
  assert.equal(ledger.failures[0].slot, "A");
  assert.match(ledger.failures[0].message, /synthetic delete failure/);
  assert.match(ledger.status, /cleanup failure\(s\) quarantined/);
});