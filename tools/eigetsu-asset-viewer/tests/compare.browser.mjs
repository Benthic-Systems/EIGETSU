// SPDX-License-Identifier: GPL-3.0-only
// Deterministic real-browser proof for optional static two-model comparison
// (#269). Synthetic G1M fixtures of different sizes only; no game files or art.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp, readFile, rm, realpath} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {browserAssets} from "../tools/modules.mjs";
import {g1m,g1t} from "./fixtures.mjs";

const quad = coords => Buffer.from(g1m({positions:coords,textureStages:1,materials:[[0]],submeshes:[
  {paletteIndex:0,materialIndex:0,primitives:[{indexStart:0,indexCount:3,vertexStart:0,vertexCount:4}]},
  {paletteIndex:0,materialIndex:0,primitives:[{indexStart:3,indexCount:3,vertexStart:0,vertexCount:4}]}
],meshGroups:[{name:"Body",indices:[0,1]}]}));
const smallG1M = () => quad([[0,0,0],[1,0,0],[1,1,0],[0,1,0]]);
const tallG1M = () => quad([[0,0,0],[2,0,0],[2,40,0],[0,40,0]]);
// Six static submeshes of the same synthetic quad: 840 estimated bytes vs 280
// for the two-submesh fixtures, so it exceeds a 560-byte exact two-pane cap.
const wideG1M = () => Buffer.from(g1m({
  positions: [[0,0,0],[1,0,0],[1,1,0],[0,1,0]], textureStages: 1, materials: [[0]],
  submeshes: Array.from({length: 6}, (_, i) => ({
    paletteIndex: 0, materialIndex: 0,
    primitives: [{indexStart: (i % 2) * 3, indexCount: 3, vertexStart: 0, vertexCount: 4}]
  }))
}));

async function setup(t) {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "eigetsu-compare-"));
  const server = createServer(async (req, res) => {
    const name = new URL(req.url, "http://127.0.0.1").pathname.slice(1) || "index.html";
    if (req.method !== "GET" || !browserAssets.has(name)) { res.writeHead(404).end(); return; }
    try {
      let bytes;
      if (name.startsWith("fonts/") || name.startsWith("shared/")) {
        try { bytes = await readFile(new URL("../" + name, import.meta.url)); }
        catch { bytes = await readFile(new URL("../../../website/" + name, import.meta.url)); }
      } else bytes = await readFile(new URL("../src/" + name, import.meta.url));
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
  const shot = async () => (await send("Page.captureScreenshot", {format: "png"})).data;
  const canvasShot = async () => {
    const r = await evaluate('(() => { const r=document.querySelector("#model-canvas").getBoundingClientRect(); return {x:r.x,y:r.y,width:r.width,height:r.height}; })()');
    return (await send("Page.captureScreenshot", {format: "png", clip: {...r, scale: 1}})).data;
  };
  await send("Page.enable");
  await send("Page.addScriptToEvaluateOnNewDocument", {source: `(() => {
    const stats = {create:{}, delete:{}, live:{bufferBytes:0}};
    const proto = WebGL2RenderingContext.prototype;
    // Record live GL buffer capacity (bytes passed to bufferData) alongside
    // object counts so exact-cap wire-buffer regressions can inspect both.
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
    for (const kind of ["Program","Buffer","VertexArray","Texture","Sampler"]) {
      const c = "create"+kind, d = "delete"+kind;
      const oc = proto[c], od = proto[d];
      stats.create[kind]=0; stats.delete[kind]=0; stats.live[kind]=0;
      if (oc) proto[c] = function(...args){ const obj=oc.apply(this,args); if(obj){stats.create[kind]++;stats.live[kind]++;} return obj; };
      if (od) proto[d] = function(obj){ if(obj){stats.live[kind]--; if(kind==="Buffer"){stats.live.bufferBytes -= sizes.get(obj)??0; sizes.delete(obj);}} stats.delete[kind]++; return od.apply(this,arguments); };
    }
    window.__GL_STATS__ = () => ({create:{...stats.create}, delete:{...stats.delete}, live:{...stats.live}});
  })();`});
  t.after(async () => {
    if (cdp) { try { await cdp.call("Browser.close"); } catch {} cdp.close(); }
    if (launched?.browser.exitCode === null && launched.browser.signalCode === null) launched.browser.kill();
    if (launched) await Promise.race([launched.exited, new Promise(r => setTimeout(r, 3000))]);
    server.closeAllConnections(); await new Promise(r => server.close(r));
    const actual = await realpath(profile), parent = await realpath(os.tmpdir());
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("eigetsu-compare-")) throw Error("Unexpected profile path");
    await rm(actual, {recursive: true, force: true, maxRetries: 6, retryDelay: 200});
  });
  return {send, evaluate, wait, key, shot, canvasShot, port: server.address().port};
}

const orbitA = async (send, evaluate) => {
  const rect = await evaluate('(() => { const r=document.querySelector("#compare-canvas-a").getBoundingClientRect(); return {x:r.x+r.width/2, y:r.y+r.height/2}; })()');
  const {x, y} = rect;
  await send("Input.dispatchMouseEvent", {type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1});
  await send("Input.dispatchMouseEvent", {type: "mouseMoved", x: x + 55, y: y - 28, button: "left", buttons: 1});
  await send("Input.dispatchMouseEvent", {type: "mouseReleased", x: x + 55, y: y - 28, button: "left", buttons: 0, clickCount: 1});
  await send("Input.dispatchMouseEvent", {type: "mouseWheel", x, y, deltaX: 0, deltaY: -120});
  await new Promise(r => setTimeout(r, 120));
};

const pixelDiff = (evaluate, a, b) => evaluate(`(async () => {
  const load = async src => { const img=new Image(); img.src="data:image/png;base64,"+src; await img.decode(); const c=document.createElement("canvas"); c.width=img.width; c.height=img.height; const ctx=c.getContext("2d"); ctx.drawImage(img,0,0); return ctx.getImageData(0,0,img.width,img.height).data; };
  const A=await load(${JSON.stringify(a)}), B=await load(${JSON.stringify(b)});
  let sum=0,max=0,n=0,changed=0;
  for(let i=0;i<A.length;i+=4){let pixelMax=0;
    for(let k=0;k<3;k++){const d=Math.abs(A[i+k]-B[i+k]); sum+=d; if(d>max)max=d; if(d>pixelMax)pixelMax=d; n++;}
    if(pixelMax>8)changed++;}
  return {mean:Math.round(sum/n*1000)/1000, max, ratio:Math.round(changed/(n/3)*100000)/100000};
})()`);
test("static two-model compare: independent selection, normalized sync, sync-off reset, cleanup and baseline", {timeout: 240000}, async t => {
  const {send, evaluate, wait, key, canvasShot, port} = await setup(t);
  await send("Emulation.setDeviceMetricsOverride", {width: 1440, height: 900, deviceScaleFactor: 1, mobile: false});
  await send("Page.navigate", {url: "http://127.0.0.1:" + port});
  await wait('!!window.__EIGETSU_COMPARE__ && !!document.querySelector("#compare-toggle")', "viewer ready");

  // Baseline single preview: procedural gate with no compare canvases.
  await evaluate('document.querySelector("#try-sample").click(); true');
  await wait('document.querySelector("#asset-title")?.textContent === "Procedural gate"', "demo model");
  await new Promise(r => setTimeout(r, 300));
  const baseline = await canvasShot();
  const glBaseline = await evaluate("__GL_STATS__()");
  assert.equal(await evaluate('document.querySelector("#compare-panel").hidden'), true);

  // Two synthetic local models of very different bounds, via the real file input.
  const files = [["11111111.g1m", smallG1M().toString("base64")], ["22222222.g1m", tallG1M().toString("base64")],
    ["33333333.g1t", g1t().toString("base64")], ["44444444.g1t", g1t({blocks:Buffer.from([0x1f,0x00,0xe0,0x07,0,0,0,0])}).toString("base64")]];
  await evaluate(`(() => {
    const dt = new DataTransfer();
    for (const [name, b64] of ${JSON.stringify(files)}) dt.items.add(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], name, {lastModified: 1700000000000}));
    const input = document.querySelector("#file-input"); input.files = dt.files;
    input.dispatchEvent(new Event("change")); return true;
  })()`);
  await wait('["11111111.g1m","22222222.g1m"].every(name => [...document.querySelectorAll("#library-list .asset-row")].some(b => b.textContent.includes(name)))', "both synthetic models");
  await wait('["33333333.g1t","44444444.g1t"].every(name => [...document.querySelectorAll("#library-list .asset-row")].some(b => b.textContent.includes(name)))', "two synthetic local textures");
  // Importing G1T files shows the last texture in the single preview, which
  // hides #model-canvas. Restore a synthetic model so baseline and post-compare
  // single-preview canvas screenshots compare the same 3D view.
  await evaluate('(() => { const row=[...document.querySelectorAll("#library-list .asset-row")].find(b => b.textContent.includes("11111111.g1m")); row.click(); return true; })()');
  await wait('document.querySelector("#model-canvas").hidden === false && document.querySelector("#asset-title").textContent === "11111111.g1m"', "synthetic model restored in single preview");

  // Keyboard activation of the Compare button.
  await new Promise(r => setTimeout(r, 400));
  const beforeCompareShot = await canvasShot();
  const glBeforeOpen = await evaluate("__GL_STATS__()");
  await evaluate('document.querySelector("#compare-toggle").focus(); true');
  await key("Enter", "Enter", 13, "\r");
  await wait('window.__EIGETSU_COMPARE__.active() && window.__EIGETSU_COMPARE__.state().slots.A.status === "ready" && window.__EIGETSU_COMPARE__.state().slots.B.status === "ready"', "both compare panes ready");
  await wait('document.querySelector("#compare-texture-source-a").options.length >= 3', "pane texture controls show loaded local sources");
  await evaluate('(() => { const a=document.querySelector("#compare-texture-source-a"),b=document.querySelector("#compare-texture-source-b"); a.value=a.options[2].value; b.value=b.options[3].value; a.dispatchEvent(new Event("change")); b.dispatchEvent(new Event("change")); return true; })()');
  await wait('__EIGETSU_COMPARE__.textureState("A").status === "complete" && __EIGETSU_COMPARE__.textureState("B").status === "complete"', "independent local texture uploads");
  const textureStates=await evaluate('({A:__EIGETSU_COMPARE__.textureState("A"),B:__EIGETSU_COMPARE__.textureState("B"),gl:__GL_STATS__()})');
  assert.notEqual(textureStates.A.identity,textureStates.B.identity,"panes own different local texture identities");
  assert.equal(textureStates.A.retained,true);assert.equal(textureStates.B.retained,true);
  assert.equal(textureStates.gl.live.Texture,glBeforeOpen.live.Texture+2,"one pane-owned texture is uploaded for each slot");
  const textureLiveBeforeReject=textureStates.gl.live.Texture;
  await evaluate('__EIGETSU_COMPARE__.setTextureBudget(1); document.querySelector("#compare-texture-source-a").value=document.querySelector("#compare-texture-source-a").options[3].value; document.querySelector("#compare-texture-source-a").dispatchEvent(new Event("change")); true');
  await wait('__EIGETSU_COMPARE__.textureState("A").status === "retained" && /capacity budget/i.test(__EIGETSU_COMPARE__.textureState("A").detail)', "low texture budget rejected before upload");
  assert.equal((await evaluate("__GL_STATS__()")).live.Texture,textureLiveBeforeReject,"budget rejection keeps the previous live texture");
  assert.equal(await evaluate('__EIGETSU_COMPARE__.textureState("A").currentStatus'),"complete","old pane texture remains committed after rejection");
  await evaluate('__EIGETSU_COMPARE__.setTextureBudget(64*1024*1024); true');
  const opened = await evaluate(`(() => {
    const q = s => document.querySelector(s), s = __EIGETSU_COMPARE__.state();
    return {
      pressed: q("#compare-toggle").getAttribute("aria-pressed"),
      names: [q("#compare-name-a").textContent, q("#compare-name-b").textContent],
      models: s.models.map(m => m.name),
      slotIds: [s.slots.A.modelId, s.slots.B.modelId],
      identity: [q("#compare-identity-a").textContent, q("#compare-identity-b").textContent],
      meshOptions: [q("#compare-mesh-a").options.length, q("#compare-mesh-b").options.length],
      canvases: [!!q("#compare-canvas-a"), !!q("#compare-canvas-b")],
      cameras: __EIGETSU_COMPARE__.cameras()
    };
  })()`);
  assert.equal(opened.pressed, "true");
  assert.deepEqual(opened.slotIds, ["file-1", "file-2"]);
  assert.deepEqual(opened.names, ["11111111.g1m", "22222222.g1m"]);
  assert.deepEqual(opened.models, ["11111111.g1m", "22222222.g1m"]);
  assert.ok(opened.identity.every(text => text.includes("Unknown identity")), "synthetic files stay unknown identity");
  assert.deepEqual(opened.meshOptions, [3, 3], "All meshes plus two labelled submeshes");
  assert.deepEqual(opened.canvases, [true, true]);
  assert.ok(opened.cameras.A.fit > 0 && Math.abs(opened.cameras.A.fit - opened.cameras.B.fit) > 0.2, "normalized fit distances reflect different model proportions");
  assert.ok(opened.cameras.A.disposed === false && opened.cameras.B.disposed === false);
  const glOpened = await evaluate("__GL_STATS__()");
  assert.ok(glOpened.live.VertexArray >= glBeforeOpen.live.VertexArray + 2, "compare viewports own separate GL resources: " + JSON.stringify({before:glBeforeOpen,opened:glOpened}));
  assert.ok(glOpened.live.Program >= glBeforeOpen.live.Program + 2, "two additional GL programs");
  assert.ok(glOpened.live.Sampler >= glBeforeOpen.live.Sampler + 2, "two additional GL sampler caches");

  // Linked orbit and zoom across different model bounds.
  await orbitA(send, evaluate);
  const linked = await evaluate("__EIGETSU_COMPARE__.cameras()");
  assert.equal(linked.A.yaw, linked.B.yaw);
  assert.equal(linked.A.pitch, linked.B.pitch);
  assert.ok(Math.abs(linked.A.zoom - linked.B.zoom) < 1e-6, "zoom is normalized per model fit distance");
  assert.ok(linked.A.yaw !== opened.cameras.A.yaw, "the orbit actually moved");
  assert.ok(Math.abs(linked.A.zoom - 1) > 0.01, "the wheel actually zoomed");

  // Independent mesh visibility per pane.
  await evaluate('(() => { const m=document.querySelector("#compare-mesh-a"); m.value="1"; m.dispatchEvent(new Event("change")); return true; })()');
  const hidden = await evaluate("__EIGETSU_COMPARE__.cameras()");
  assert.equal(hidden.A.hidden.length, 1);
  assert.equal(hidden.B.hidden.length, 0);

  // Group checkbox updates retain the active keyed control for real keyboard
  // Space use; rendering a visibility change must not steal focus.
  await evaluate('document.querySelector("#compare-appearance-a").open = true; true');
  await wait('document.querySelector("#compare-group-list-a input[type=checkbox]")', "comparison group checkbox");
  const groupKey = await evaluate(`(() => {const box=document.querySelector("#compare-group-list-a input[type=checkbox]");box.focus();return box.dataset.groupKey;})()`);
  await key(" ", "Space", 32, " ");
  const groupKeyboard = await evaluate(`(() => {const box=document.querySelector("#compare-group-list-a input[type=checkbox]");return {focused:document.activeElement===box,key:box.dataset.groupKey,checked:box.checked};})()`);
  assert.equal(groupKeyboard.focused,true,"the active group checkbox remains focused after its state update");
  assert.equal(groupKeyboard.key,groupKey,"focus remains on the same group in pane A");
  assert.equal(groupKeyboard.checked,false,"Space toggles group visibility");

  // Keyboard toggles sync off; orbit A and Reset views must not touch B's state.
  await evaluate('document.querySelector("#compare-sync").focus(); true');
  await key(" ", "Space", 32, " ");
  assert.equal(await evaluate('document.querySelector("#compare-sync").checked'), false);
  await orbitA(send, evaluate);
  const apart = await evaluate("__EIGETSU_COMPARE__.cameras()");
  assert.notEqual(apart.A.yaw, apart.B.yaw);
  await evaluate('document.querySelector("#compare-reset").click(); true');
  const reset = await evaluate("__EIGETSU_COMPARE__.cameras()");
  assert.equal(reset.A.zoom, 1, "A resets to its own fit distance");
  assert.equal(reset.B.zoom, 1, "B resets to its own fit distance");
  assert.ok(Math.abs(reset.A.fit - reset.B.fit) > 0.2, "different model bounds have different fit distances");
  assert.equal(reset.A.yaw, .65);
  assert.equal(reset.B.yaw, .65);
  await orbitA(send, evaluate);
  const stillApart = await evaluate("__EIGETSU_COMPARE__.cameras()");
  assert.notEqual(stillApart.A.yaw, stillApart.B.yaw, "Reset views with sync off does not apply shared state");

  // Re-enable sync and verify B aligns with A.
  await evaluate('document.querySelector("#compare-sync").focus(); true');
  await key(" ", "Space", 32, " ");
  const resynced = await evaluate("__EIGETSU_COMPARE__.cameras()");
  assert.equal(resynced.A.yaw, resynced.B.yaw);
  assert.ok(Math.abs(resynced.A.zoom - resynced.B.zoom) < 1e-6);

  // Escape from the compare panel disposes both contexts and restores single preview.
  await evaluate('document.querySelector("#compare-model-a").focus(); true');
  await key("Escape", "Escape", 27);
  await wait('!window.__EIGETSU_COMPARE__.active() && document.querySelector("#compare-panel").hidden', "compare closed");
  const closed = await evaluate(`(() => ({
    pressed: document.querySelector("#compare-toggle").getAttribute("aria-pressed"),
    canvases: document.querySelectorAll(".compare-canvas").length,
    comparing: document.querySelector("#viewport").classList.contains("comparing"),
    gl: __GL_STATS__(),
    cameraMap: __EIGETSU_COMPARE__.cameras()
  }))()`);
  assert.equal(closed.pressed, "false");
  assert.equal(closed.canvases, 0);
  assert.equal(closed.comparing, false);
  assert.equal(closed.cameraMap.A, null);
  assert.equal(closed.cameraMap.B, null);
  assert.equal(closed.gl.live.VertexArray, glBeforeOpen.live.VertexArray, "all compare VAOs released");
  assert.equal(closed.gl.live.Buffer, glBeforeOpen.live.Buffer, "all compare buffers released");
  assert.equal(closed.gl.live.Texture, glBeforeOpen.live.Texture, "all compare textures released");
  assert.equal(closed.gl.live.Sampler, glBeforeOpen.live.Sampler, "all compare samplers released");
  assert.equal(closed.gl.live.Program, glBeforeOpen.live.Program, "all compare programs released");
  await new Promise(r => setTimeout(r, 250));
  const afterCompareShot = await canvasShot();
  const delta = await pixelDiff(evaluate, beforeCompareShot, afterCompareShot);
  assert.ok(delta.mean < 0.5 && delta.ratio < 0.005, "single preview canvas pixels unchanged after exit: " + JSON.stringify(delta));
});

test("compare dropdown follows controller state on A selection, close/reopen and clear", {timeout: 180000}, async t => {
  const {send, evaluate, wait, port} = await setup(t);
  await send("Emulation.setDeviceMetricsOverride", {width: 1440, height: 900, deviceScaleFactor: 1, mobile: false});
  await send("Page.navigate", {url: "http://127.0.0.1:" + port + "/"});
  await wait('!!window.__EIGETSU_COMPARE__ && !!document.querySelector("#compare-toggle")', "viewer ready");
  const files = [["11111111.g1m", smallG1M().toString("base64")], ["22222222.g1m", tallG1M().toString("base64")]];
  await evaluate(`(() => {
    const dt = new DataTransfer();
    for (const [name, b64] of ${JSON.stringify(files)}) dt.items.add(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], name, {lastModified: 1700000000000}));
    const input = document.querySelector("#file-input"); input.files = dt.files;
    input.dispatchEvent(new Event("change")); return true;
  })()`);
  await wait('["11111111.g1m","22222222.g1m"].every(name => [...document.querySelectorAll("#library-list .asset-row")].some(b => b.textContent.includes(name)))', "both synthetic models");
  const readUI = `(() => {
    const q = s => document.querySelector(s), state = __EIGETSU_COMPARE__.state(), cams = __EIGETSU_COMPARE__.cameras();
    return {
      state,
      domA: q("#compare-model-a").value, domB: q("#compare-model-b").value,
      nameA: q("#compare-name-a").textContent, nameB: q("#compare-name-b").textContent,
      stateA: {text: q("#compare-state-a").textContent, hidden: q("#compare-state-a").hidden},
      meshDisabledA: q("#compare-mesh-a").disabled,
      identityHiddenA: q("#compare-identity-a").hidden,
      cams
    };
  })()`;

  await evaluate('document.querySelector("#compare-toggle").click(); true');
  await wait('window.__EIGETSU_COMPARE__.active() && __EIGETSU_COMPARE__.state().slots.A.status === "ready" && __EIGETSU_COMPARE__.state().slots.B.status === "ready"', "compare ready");

  // Choose file-2 specifically in pane A; DOM and rendered model must agree.
  await evaluate('(() => { const s=document.querySelector("#compare-model-a"); s.value="file-2"; s.dispatchEvent(new Event("change")); return true; })()');
  await wait('__EIGETSU_COMPARE__.state().slots.A.modelId === "file-2" && __EIGETSU_COMPARE__.state().slots.A.status === "ready"', "A selects file-2");
  const chosen = await evaluate(readUI);
  assert.equal(chosen.domA, "file-2");
  assert.equal(chosen.domB, "file-2");
  assert.equal(chosen.nameA, "22222222.g1m");
  assert.equal(chosen.nameB, "22222222.g1m");
  assert.equal(chosen.cams.A.fit, chosen.cams.B.fit, "A really renders the tall file-2 geometry");
  assert.equal(chosen.cams.A.geometryBytes, chosen.cams.B.geometryBytes, "A's uploaded estimate matches B's tall model");

  // Exit and reopen: dropdowns must reflect the controller's fresh state,
  // never a stale value from the previous session.
  await evaluate('document.querySelector("#compare-exit").click(); true');
  await wait('!window.__EIGETSU_COMPARE__.active() && document.querySelector("#compare-panel").hidden', "compare closed");
  await evaluate('document.querySelector("#compare-toggle").click(); true');
  await wait('window.__EIGETSU_COMPARE__.active() && __EIGETSU_COMPARE__.state().slots.A.status === "ready" && __EIGETSU_COMPARE__.state().slots.B.status === "ready"', "compare reopened");
  const reopened = await evaluate(readUI);
  assert.equal(reopened.domA, reopened.state.slots.A.modelId);
  assert.equal(reopened.domB, reopened.state.slots.B.modelId);
  assert.equal(reopened.nameA, reopened.state.slots.A.name);
  assert.equal(reopened.nameB, reopened.state.slots.B.name);
  assert.equal(reopened.domA, "file-1", "A is not stuck on the previous file-2 selection");
  assert.equal(reopened.nameA, "11111111.g1m");
  assert.equal(reopened.domB, "file-2");
  assert.equal(reopened.nameB, "22222222.g1m");
  assert.ok(Math.abs(reopened.cams.A.fit - reopened.cams.B.fit) > 0.2, "reopened panes render different real bounds");

  // Clearing A's selection updates every dependent control honestly.
  await evaluate('(() => { const s=document.querySelector("#compare-model-a"); s.value=""; s.dispatchEvent(new Event("change")); return true; })()');
  await wait('__EIGETSU_COMPARE__.state().slots.A.modelId === "" && __EIGETSU_COMPARE__.state().slots.A.status === "missing"', "A cleared");
  const cleared = await evaluate(readUI);
  assert.equal(cleared.domA, "");
  assert.equal(cleared.nameA, "No local model selected");
  assert.equal(cleared.stateA.hidden, false);
  assert.match(cleared.stateA.text, /No local model selected/);
  assert.equal(cleared.meshDisabledA, true);
  assert.equal(cleared.identityHiddenA, true);
  assert.equal(cleared.cams.A.geometryBytes, 0);
  assert.equal(cleared.domB, "file-2", "B remains independently selected");
  assert.equal(cleared.nameB, "22222222.g1m");
});

test("compare layout adapts to narrow viewports without horizontal overflow", {timeout: 180000}, async t => {
  const {send, evaluate, wait, port} = await setup(t);
  await send("Emulation.setDeviceMetricsOverride", {width: 390, height: 844, deviceScaleFactor: 1, mobile: true});
  await send("Page.navigate", {url: "http://127.0.0.1:" + port});
  await wait('!!window.__EIGETSU_COMPARE__ && !!document.querySelector("#compare-toggle")', "viewer ready");
  await evaluate(`(() => {
    window.openFileClicks=0;
    document.querySelector("#file-input").addEventListener("click",event=>{
      event.preventDefault();
      window.openFileClicks++;
    },{once:true});
    document.querySelector("#compare-toggle").click();
    return true;
  })()`);
  await wait('window.__EIGETSU_COMPARE__.active()&&!!document.querySelector("#compare-state-a button")&&!!document.querySelector("#compare-state-b button")',"both empty panes offer Open files");
  const choice=await evaluate(`(() => {
    const button=document.querySelector("#compare-state-a button");
    button.scrollIntoView({block:"center"});
    const rect=button.getBoundingClientRect();
    const x=rect.left+rect.width/2,y=rect.top+rect.height/2;
    const hit=document.elementFromPoint(x,y);
    return {x,y,hit:button.contains(hit),target:hit?.id||hit?.className,height:rect.height};
  })()`);
  assert.ok(choice.hit&&choice.height>=44,"empty Compare action is touchable: "+JSON.stringify(choice));
  await send("Input.dispatchMouseEvent",{type:"mousePressed",x:choice.x,y:choice.y,button:"left",clickCount:1});
  await send("Input.dispatchMouseEvent",{type:"mouseReleased",x:choice.x,y:choice.y,button:"left",clickCount:1});
  await wait('window.openFileClicks===1',"Open files activates the shared picker");
  await evaluate('document.querySelector("#compare-exit").click();true');
  const files = [["11111111.g1m", smallG1M().toString("base64")], ["22222222.g1m", tallG1M().toString("base64")]];
  await evaluate(`(() => {
    const dt = new DataTransfer();
    for (const [name, b64] of ${JSON.stringify(files)}) dt.items.add(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], name, {lastModified: 1700000000000}));
    const input = document.querySelector("#file-input"); input.files = dt.files;
    input.dispatchEvent(new Event("change")); return true;
  })()`);
  await wait('["11111111.g1m","22222222.g1m"].every(name => [...document.querySelectorAll("#library-list .asset-row")].some(b => b.textContent.includes(name)))', "both synthetic models");
  await evaluate('document.querySelector("#compare-toggle").click(); true');
  await wait('window.__EIGETSU_COMPARE__.active() && window.__EIGETSU_COMPARE__.state().slots.A.status === "ready" && window.__EIGETSU_COMPARE__.state().slots.B.status === "ready"', "compare ready on phone");
  const layout = await evaluate(`(() => {
    const grid = document.querySelector(".compare-grid");
    return {
      columns: getComputedStyle(grid).gridTemplateColumns.split(" ").length,
      widths: ["a","b"].map(s => document.querySelector("#compare-canvas-"+s).clientWidth),
      heights: ["a","b"].map(s => document.querySelector("#compare-canvas-"+s).clientHeight),
      overflow: document.documentElement.scrollWidth - window.innerWidth
    };
  })()`);
  assert.equal(layout.columns, 1, "panes stack on narrow screens");
  assert.ok(layout.widths.every(w => w > 100), "both canvases have usable width");
  assert.ok(layout.heights.every(h => h > 100), "both canvases have usable height");
  assert.ok(layout.overflow <= 2, "no horizontal page overflow: " + layout.overflow);
});

test("over-budget select rolls back DOM selector, reports visible rejection and survives stale async and reopen", {timeout: 240000}, async t => {
  const {send, evaluate, wait, key, shot, canvasShot, port} = await setup(t);
  await send("Emulation.setDeviceMetricsOverride", {width: 1440, height: 900, deviceScaleFactor: 1, mobile: false});
  await send("Page.navigate", {url: "http://127.0.0.1:" + port});
  await wait('!!window.__EIGETSU_COMPARE__ && !!document.querySelector("#compare-toggle")', "viewer ready");
  assert.equal(await evaluate("__EIGETSU_COMPARE__.budget()"), 128 * 1024 * 1024, "default 128 MiB estimate cap");

  const files = [
    ["11111111.g1m", smallG1M().toString("base64")],
    ["22222222.g1m", tallG1M().toString("base64")],
    ["33333333.g1m", wideG1M().toString("base64")]
  ];
  await evaluate(`(() => {
    const dt = new DataTransfer();
    for (const [name, b64] of ${JSON.stringify(files)}) dt.items.add(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], name, {lastModified: 1700000000000}));
    const input = document.querySelector("#file-input"); input.files = dt.files;
    input.dispatchEvent(new Event("change")); return true;
  })()`);
  await wait('["11111111.g1m","22222222.g1m","33333333.g1m"].every(name => [...document.querySelectorAll("#library-list .asset-row")].some(b => b.textContent.includes(name)))', "three synthetic models");
  await new Promise(r => setTimeout(r, 300));
  const beforeCompareShot = await canvasShot();
  const glBeforeOpen = await evaluate("__GL_STATS__()");

  await evaluate('document.querySelector("#compare-toggle").click(); true');
  await wait('window.__EIGETSU_COMPARE__.active() && __EIGETSU_COMPARE__.state().slots.A.status === "ready" && __EIGETSU_COMPARE__.state().slots.B.status === "ready"', "compare ready");
  const base = await evaluate('(() => ({A:__EIGETSU_COMPARE__.cameras().A, B:__EIGETSU_COMPARE__.cameras().B}))()');
  assert.equal(base.A.geometryBytes, 280, "exact estimated GL bytes for two synthetic submeshes");
  assert.equal(base.B.geometryBytes, 280);
  // Exact-at-cap: 280 + 280 = 560; one byte under rejects B on admission.
  const exactCap = base.A.geometryBytes + base.B.geometryBytes;
  assert.equal(await evaluate('__EIGETSU_COMPARE__.setBudget(' + exactCap + ')'), exactCap);
  await evaluate('document.querySelector("#compare-exit").click(); true');
  await wait('!window.__EIGETSU_COMPARE__.active() && document.querySelector("#compare-panel").hidden', "compare closed");
  await evaluate('__EIGETSU_COMPARE__.setBudget(' + (exactCap - 1) + '); document.querySelector("#compare-toggle").click(); true');
  await wait('window.__EIGETSU_COMPARE__.active() && __EIGETSU_COMPARE__.state().slots.A.status === "ready"', "A ready at one byte under cap");
  const under = await evaluate(`(() => {
    const q = s => document.querySelector(s), s = __EIGETSU_COMPARE__.state();
    return {A:s.slots.A.status, B:s.slots.B.status, domA:q("#compare-model-a").value, domB:q("#compare-model-b").value,
      stateB:q("#compare-state-b").textContent, hiddenB:q("#compare-state-b").hidden};
  })()`);
  assert.equal(under.A, "ready");
  assert.equal(under.B, "missing");
  assert.equal(under.domA, "file-1");
  assert.equal(under.domB, "");
  assert.equal(under.hiddenB, false, "visible honest rejection on B");
  assert.match(under.stateB, /comparison allocation budget/i);
  assert.match(under.stateB, /estimate, not actual VRAM/i);

  // Restore exact cap and reopen: both panes fit exactly, no stale rejection.
  await evaluate('document.querySelector("#compare-exit").click(); true');
  await wait('!window.__EIGETSU_COMPARE__.active() && document.querySelector("#compare-panel").hidden', "compare closed");
  await evaluate('__EIGETSU_COMPARE__.setBudget(' + exactCap + '); document.querySelector("#compare-toggle").click(); true');
  await wait('window.__EIGETSU_COMPARE__.active() && __EIGETSU_COMPARE__.state().slots.A.status === "ready" && __EIGETSU_COMPARE__.state().slots.B.status === "ready"', "exact cap reopen");
  const reopened = await evaluate(`(() => {
    const q = s => document.querySelector(s);
    return {domA:q("#compare-model-a").value, domB:q("#compare-model-b").value,
      hiddenA:q("#compare-state-a").hidden, hiddenB:q("#compare-state-b").hidden, cams:__EIGETSU_COMPARE__.cameras()};
  })()`);
  assert.equal(reopened.domA, "file-1");
  assert.equal(reopened.domB, "file-2");
  assert.equal(reopened.hiddenA, true);
  assert.equal(reopened.hiddenB, true);
  assert.equal(reopened.cams.A.geometryBytes, 280);
  assert.equal(reopened.cams.B.geometryBytes, 280);

  // Keyboard selection of the over-budget file-3 must roll the DOM selector
  // back to the retained file-1 and show the honest rejection in pane A.
  const glBeforeReject = await evaluate("__GL_STATS__()");
  // Keyboard selection in the real <select>: first move to valid file-2,
  // then to over-budget file-3, which must roll back to the retained file-2.
  await evaluate('document.querySelector("#compare-model-a").focus(); true');
  await key("ArrowDown", "ArrowDown", 40);
  await wait('__EIGETSU_COMPARE__.state().slots.A.modelId === "file-2" && __EIGETSU_COMPARE__.state().slots.A.status === "ready"', "keyboard selected file-2");
  await key("ArrowDown", "ArrowDown", 40);
  await wait('document.querySelector("#compare-state-a").hidden === false', "visible rejection shown", 5000);
  const rejected = await evaluate(`(() => {
    const q = s => document.querySelector(s), s = __EIGETSU_COMPARE__.state();
    return {domA:q("#compare-model-a").value, domB:q("#compare-model-b").value,
      stateA:q("#compare-state-a").textContent, hiddenA:q("#compare-state-a").hidden,
      nameA:q("#compare-name-a").textContent, nameB:q("#compare-name-b").textContent,
      stateAFromController:s.slots.A.message, modelIdA:s.slots.A.modelId, statusA:s.slots.A.status,
      meshDisabledA:q("#compare-mesh-a").disabled, cams:__EIGETSU_COMPARE__.cameras(), gl:__GL_STATS__()};
  })()`);
  assert.equal(rejected.domA, "file-2", "DOM selector rolled back to retained identity: " + JSON.stringify(rejected));
  assert.equal(rejected.domB, "file-2");
  assert.equal(rejected.modelIdA, "file-2");
  assert.equal(rejected.statusA, "ready");
  assert.equal(rejected.nameA, "22222222.g1m", "retained pane identity is unchanged");
  assert.equal(rejected.nameB, "22222222.g1m");
  assert.equal(rejected.hiddenA, false);
  assert.match(rejected.stateA, /comparison allocation budget/i);
  assert.match(rejected.stateA, /estimate, not actual VRAM/i);
  assert.match(rejected.stateA, /existing comparison view was kept/i);
  assert.equal(rejected.stateA, rejected.stateAFromController);
  assert.equal(rejected.meshDisabledA, false, "retained pane remains interactive");
  assert.equal(rejected.cams.A.geometryBytes, 280);
  assert.equal(rejected.cams.A.fit, base.B.fit, "retained viewport camera is unchanged");
  assert.equal(rejected.cams.A.appearance.wire, false);
  assert.equal(rejected.cams.B.geometryBytes, 280);
  assert.equal(rejected.gl.live.Buffer, glBeforeReject.live.Buffer, "no geometry uploaded for rejected model");
  assert.equal(rejected.gl.live.VertexArray, glBeforeReject.live.VertexArray);

  // Stale async: start from file-1 so file-2 is a real in-flight selection,
  // then fire an over-budget rejection before its frame yield completes.
  await evaluate('(() => { const a=document.querySelector("#compare-model-a"); a.value="file-1"; a.dispatchEvent(new Event("change")); return true; })()');
  await wait('__EIGETSU_COMPARE__.state().slots.A.modelId === "file-1" && __EIGETSU_COMPARE__.state().slots.A.status === "ready" && document.querySelector("#compare-state-a").hidden', "A restored to file-1");
  await evaluate(`(() => {
    const a = document.querySelector("#compare-model-a");
    a.value = "file-2"; a.dispatchEvent(new Event("change"));
    a.value = "file-3"; a.dispatchEvent(new Event("change"));
    return true;
  })()`);
  await wait('__EIGETSU_COMPARE__.state().slots.A.modelId === "file-2" && __EIGETSU_COMPARE__.state().slots.A.status === "ready"', "valid in-flight selection completed");
  const stale = await evaluate(`(() => {
    const q = s => document.querySelector(s), s = __EIGETSU_COMPARE__.state();
    return {domA:q("#compare-model-a").value, modelIdA:s.slots.A.modelId, messageA:s.slots.A.message,
      hiddenA:q("#compare-state-a").hidden, fits:[__EIGETSU_COMPARE__.cameras().A.fit,__EIGETSU_COMPARE__.cameras().B.fit]};
  })()`);
  assert.equal(stale.domA, "file-2");
  assert.equal(stale.modelIdA, "file-2");
  assert.equal(stale.messageA, "", "stale rejection did not leave a misleading notice");
  assert.equal(stale.hiddenA, true);
  assert.equal(stale.fits[0], stale.fits[1], "A really renders file-2's tall geometry");

  // Close and reopen drop the rejection state; a fresh attempt still rejects honestly.
  await evaluate('document.querySelector("#compare-exit").click(); true');
  await wait('!window.__EIGETSU_COMPARE__.active() && document.querySelector("#compare-panel").hidden', "compare closed");
  await evaluate('document.querySelector("#compare-toggle").click(); true');
  await wait('window.__EIGETSU_COMPARE__.active() && __EIGETSU_COMPARE__.state().slots.A.status === "ready" && __EIGETSU_COMPARE__.state().slots.B.status === "ready"', "compare reopened");
  const fresh = await evaluate('(() => ({domA:document.querySelector("#compare-model-a").value, domB:document.querySelector("#compare-model-b").value, hiddenA:document.querySelector("#compare-state-a").hidden, hiddenB:document.querySelector("#compare-state-b").hidden}))()');
  assert.equal(fresh.domA, "file-1");
  assert.equal(fresh.domB, "file-2");
  assert.equal(fresh.hiddenA, true);
  assert.equal(fresh.hiddenB, true);
  await evaluate('(() => { const b=document.querySelector("#compare-model-b"); b.value="file-3"; b.dispatchEvent(new Event("change")); return true; })()');
  await wait('document.querySelector("#compare-state-b").hidden === false', "B rejection visible after reopen");
  const rejectedB = await evaluate(`(() => {
    const q = s => document.querySelector(s), s = __EIGETSU_COMPARE__.state();
    return {domB:q("#compare-model-b").value, modelIdB:s.slots.B.modelId, nameB:q("#compare-name-b").textContent,
      hiddenA:q("#compare-state-a").hidden, stateB:q("#compare-state-b").textContent, cams:__EIGETSU_COMPARE__.cameras()};
  })()`);
  assert.equal(rejectedB.domB, "file-2");
  assert.equal(rejectedB.modelIdB, "file-2");
  assert.equal(rejectedB.nameB, "22222222.g1m");
  assert.equal(rejectedB.hiddenA, true, "A stays clean");
  assert.match(rejectedB.stateB, /comparison allocation budget/i);
  assert.equal(rejectedB.cams.B.geometryBytes, 280);

  // Exit leaves the single preview and all compare GL resources cleaned up.
  await evaluate('document.querySelector("#compare-exit").click(); true');
  await wait('!window.__EIGETSU_COMPARE__.active() && document.querySelector("#compare-panel").hidden', "compare closed");
  const closed = await evaluate('(() => ({pressed:document.querySelector("#compare-toggle").getAttribute("aria-pressed"), canvases:document.querySelectorAll(".compare-canvas").length, comparing:document.querySelector("#viewport").classList.contains("comparing"), gl:__GL_STATS__(), cams:__EIGETSU_COMPARE__.cameras()}))()');
  assert.equal(closed.pressed, "false");
  assert.equal(closed.canvases, 0);
  assert.equal(closed.comparing, false);
  assert.equal(closed.cams.A, null);
  assert.equal(closed.cams.B, null);
  assert.equal(closed.gl.live.VertexArray, glBeforeOpen.live.VertexArray);
  assert.equal(closed.gl.live.Buffer, glBeforeOpen.live.Buffer);
  assert.equal(closed.gl.live.Texture, glBeforeOpen.live.Texture);
  assert.equal(closed.gl.live.Sampler, glBeforeOpen.live.Sampler);
  assert.equal(closed.gl.live.Program, glBeforeOpen.live.Program);
  await new Promise(r => setTimeout(r, 250));
  const delta = await pixelDiff(evaluate, beforeCompareShot, await canvasShot());
  assert.ok(delta.mean < 0.5 && delta.ratio < 0.005, "single preview canvas pixels unchanged: " + JSON.stringify(delta));
});

test("late wireframe toggle enforces comparison cap, rolls back and restores exact accounting", {timeout: 240000}, async t => {
  const {send, evaluate, wait, key, shot, canvasShot, port} = await setup(t);
  await send("Emulation.setDeviceMetricsOverride", {width: 1440, height: 900, deviceScaleFactor: 1, mobile: false});
  await send("Page.navigate", {url: "http://127.0.0.1:" + port});
  await wait('!!window.__EIGETSU_COMPARE__ && !!document.querySelector("#wire")', "viewer ready");
  const files = [["11111111.g1m", smallG1M().toString("base64")], ["22222222.g1m", tallG1M().toString("base64")]];
  await evaluate(`(() => {
    const dt = new DataTransfer();
    for (const [name, b64] of ${JSON.stringify(files)}) dt.items.add(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], name, {lastModified: 1700000000000}));
    const input = document.querySelector("#file-input"); input.files = dt.files;
    input.dispatchEvent(new Event("change")); return true;
  })()`);
  await wait('["11111111.g1m","22222222.g1m"].every(name => [...document.querySelectorAll("#library-list .asset-row")].some(b => b.textContent.includes(name)))', "two synthetic models");
  await new Promise(r => setTimeout(r, 300));
  const beforeCompareShot = await canvasShot();
  const glBeforeOpen = await evaluate("__GL_STATS__()");
  await evaluate('document.querySelector("#compare-toggle").click(); true');
  await wait('window.__EIGETSU_COMPARE__.active() && __EIGETSU_COMPARE__.state().slots.A.status === "ready" && __EIGETSU_COMPARE__.state().slots.B.status === "ready"', "compare ready");
  const base = await evaluate('__EIGETSU_COMPARE__.cameras()');
  assert.equal(base.A.geometryBytes, 280);
  assert.equal(base.B.geometryBytes, 280);
  // Exact cap without wire: 560. Wireframe adds 3*8 = 24 bytes per submesh,
  // two submeshes per model: 48 per pane, 656 across both panes.
  assert.equal(await evaluate('__EIGETSU_COMPARE__.setBudget(560)'), 560);

  // Reveal the real Wireframe control in the Appearance tab and toggle via keyboard.
  await evaluate('document.querySelector("#inspector-tab-model").click(); true');
  await wait('document.querySelector("#wire").getClientRects().length > 0', "wireframe control visible");
  const glBeforeWire = await evaluate("__GL_STATS__()");
  await evaluate('document.querySelector("#wire").focus(); true');
  await key(" ", "Space", 32, " ");
  await wait('document.querySelector("#compare-state-a").hidden === false', "wireframe rejection visible");
  const rejected = await evaluate(`(() => {
    const q = s => document.querySelector(s);
    return {wire:q("#wire").checked, stateA:q("#compare-state-a").textContent, stateB:q("#compare-state-b").textContent,
      cams:__EIGETSU_COMPARE__.cameras(), gl:__GL_STATS__(), diag:q("#diagnostics-list").textContent};
  })()`);
  assert.equal(rejected.wire, false, "wireframe checkbox rolled back");
  assert.equal(rejected.cams.A.appearance.wire, false);
  assert.equal(rejected.cams.B.appearance.wire, false);
  assert.equal(rejected.cams.A.geometryBytes, 280, "estimate excludes wire after rollback");
  assert.equal(rejected.cams.B.geometryBytes, 280);
  assert.match(rejected.stateA, /wireframe/i);
  assert.match(rejected.stateA, /comparison allocation budget/i);
  assert.match(rejected.stateA, /estimate, not actual VRAM/i);
  assert.match(rejected.stateB, /wireframe/i);
  assert.match(rejected.diag, /wireframe/i, "warning recorded in diagnostics");
  await new Promise(r => setTimeout(r, 180));
  const glAfterReject = await evaluate("__GL_STATS__()");
  assert.equal(glAfterReject.live.Buffer, glBeforeWire.live.Buffer, "no wireframe buffers allocated above cap");

  // One byte under the wire-inclusive cap still rejects; exact cap accepts.
  assert.equal(await evaluate('__EIGETSU_COMPARE__.setBudget(655)'), 655);
  await evaluate('document.querySelector("#wire").focus(); true');
  await key(" ", "Space", 32, " ");
  await wait('!document.querySelector("#wire").checked && /wireframe/i.test(document.querySelector("#compare-state-a").textContent)', "wire still rejected at 655");
  assert.equal(await evaluate('__EIGETSU_COMPARE__.setBudget(656)'), 656);
  await evaluate('document.querySelector("#wire").focus(); true');
  await key(" ", "Space", 32, " ");
  await wait('document.querySelector("#wire").checked && __EIGETSU_COMPARE__.cameras().A.geometryBytes === 328', "wire accepted at exact 656-byte cap");
  const accepted = await evaluate('(() => ({wire:document.querySelector("#wire").checked, hiddenA:document.querySelector("#compare-state-a").hidden, hiddenB:document.querySelector("#compare-state-b").hidden, cams:__EIGETSU_COMPARE__.cameras()}))()');
  assert.equal(accepted.wire, true);
  assert.equal(accepted.hiddenA, true, "rejection notice cleared");
  assert.equal(accepted.hiddenB, true);
  assert.equal(accepted.cams.A.geometryBytes, 328, "exact wire-inclusive estimate for A");
  assert.equal(accepted.cams.B.geometryBytes, 328, "exact wire-inclusive estimate for B");
  assert.equal(accepted.cams.A.appearance.wire, true);
  assert.equal(accepted.cams.B.appearance.wire, true);
  await new Promise(r => setTimeout(r, 180));
  assert.ok((await evaluate("__GL_STATS__()")).live.Buffer >= glBeforeWire.live.Buffer + 2, "wireframe buffers allocated only after admission");

  // Turning wire off does NOT free the cached line buffers; the wire-inclusive
  // reservation stays accounted until model replacement/clear/dispose.
  await evaluate('document.querySelector("#wire").focus(); true');
  await key(" ", "Space", 32, " ");
  await wait('!document.querySelector("#wire").checked && __EIGETSU_COMPARE__.cameras().A.geometryBytes === 328', "wire off retains cached-buffer reservation");
  assert.equal(await evaluate('__EIGETSU_COMPARE__.cameras().B.geometryBytes'), 328);
  // Exit cleans up both contexts including the cached line buffers.
  const beforeExit = await evaluate('(() => ({cams:__EIGETSU_COMPARE__.cameras(), gl:__GL_STATS__()}))()');
  assert.equal(beforeExit.cams.A.wireBufferBytes, 48, "A's cached line buffers still live before exit");
  assert.equal(beforeExit.cams.B.wireBufferBytes, 48, "B's cached line buffers still live before exit");
  await evaluate('document.querySelector("#compare-exit").click(); true');
  await wait('!window.__EIGETSU_COMPARE__.active() && document.querySelector("#compare-panel").hidden', "compare closed");
  const closed = await evaluate('(() => ({canvases:document.querySelectorAll(".compare-canvas").length, gl:__GL_STATS__(), cams:__EIGETSU_COMPARE__.cameras()}))()');
  assert.equal(closed.canvases, 0);
  assert.equal(closed.cams.A, null);
  assert.equal(closed.cams.B, null);
  assert.equal(closed.gl.live.VertexArray, glBeforeOpen.live.VertexArray);
  assert.equal(closed.gl.live.Buffer, glBeforeOpen.live.Buffer);
  assert.equal(closed.gl.live.Texture, glBeforeOpen.live.Texture);
  assert.equal(closed.gl.live.Sampler, glBeforeOpen.live.Sampler);
  assert.equal(closed.gl.live.Program, glBeforeOpen.live.Program);
  assert.equal(closed.gl.live.bufferBytes, glBeforeOpen.live.bufferBytes, "all compare GL buffer capacity released, including cached line buffers");
  await new Promise(r => setTimeout(r, 250));
  const delta = await pixelDiff(evaluate, beforeCompareShot, await canvasShot());
  assert.ok(delta.mean < 0.5 && delta.ratio < 0.005, "single preview canvas pixels unchanged: " + JSON.stringify(delta));
});


// One 3-vertex triangle: 36 positions + 36 normals + 24 UVs + 12 indices =
// 108 base bytes; the actual ModelViewport.wireBuffer adds 3*8 = 24 bytes.
const oneTriG1M = () => Buffer.from(g1m({
  positions: [[0,0,0],[1,0,0],[0,1,0]], textureStages: 1, materials: [[0]],
  submeshes: [{paletteIndex: 0, materialIndex: 0,
    primitives: [{indexStart: 0, indexCount: 3, vertexStart: 0, vertexCount: 3}]}]
}));
const tallTriG1M = () => Buffer.from(g1m({
  positions: [[0,0,0],[2,0,0],[0,40,0]], textureStages: 1, materials: [[0]],
  submeshes: [{paletteIndex: 0, materialIndex: 0,
    primitives: [{indexStart: 0, indexCount: 3, vertexStart: 0, vertexCount: 3}]}]
}));
const twoTriG1M = () => Buffer.from(g1m({
  positions: [[0,0,0],[1,0,0],[0,1,0]], textureStages: 1, materials: [[0]],
  submeshes: [0, 1].map(i => ({paletteIndex: 0, materialIndex: 0,
    primitives: [{indexStart: 0, indexCount: 3, vertexStart: 0, vertexCount: 3}]}))
}));

test("wire on -> off -> exact-cap replacement keeps cached line buffers accounted (GL count and capacity)", {timeout: 240000}, async t => {
  const {send, evaluate, wait, key, port} = await setup(t);
  await send("Emulation.setDeviceMetricsOverride", {width: 1440, height: 900, deviceScaleFactor: 1, mobile: false});
  await send("Page.navigate", {url: "http://127.0.0.1:" + port});
  await wait('!!window.__EIGETSU_COMPARE__ && !!document.querySelector("#wire")', "viewer ready");
  const files = [
    ["11111111.g1m", oneTriG1M().toString("base64")],
    ["22222222.g1m", tallTriG1M().toString("base64")],
    ["33333333.g1m", twoTriG1M().toString("base64")]
  ];
  await evaluate(`(() => {
    const dt = new DataTransfer();
    for (const [name, b64] of ${JSON.stringify(files)}) dt.items.add(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], name, {lastModified: 1700000000000}));
    const input = document.querySelector("#file-input"); input.files = dt.files;
    input.dispatchEvent(new Event("change")); return true;
  })()`);
  await wait('["11111111.g1m","22222222.g1m","33333333.g1m"].every(name => [...document.querySelectorAll("#library-list .asset-row")].some(b => b.textContent.includes(name)))', "three synthetic models");
  const glBeforeOpen = await evaluate("__GL_STATS__()");
  await evaluate('document.querySelector("#compare-toggle").click(); true');
  await wait('window.__EIGETSU_COMPARE__.active() && __EIGETSU_COMPARE__.state().slots.A.status === "ready" && __EIGETSU_COMPARE__.state().slots.B.status === "ready"', "compare ready");
  const opened = await evaluate('__EIGETSU_COMPARE__.cameras()');
  assert.equal(opened.A.geometryBytes, 108);
  assert.equal(opened.B.geometryBytes, 108);
  assert.equal(opened.A.wireBuffers, 0);
  assert.equal(opened.B.wireBuffers, 0);
  const glOpened = await evaluate("__GL_STATS__()");
  // Two viewport grids (2 * 2688 bytes, outside the comparison cap) plus
  // 108 base bytes per comparison pane.
  assert.equal(glOpened.live.Buffer, glBeforeOpen.live.Buffer + 14);
  assert.equal(glOpened.live.bufferBytes - glBeforeOpen.live.bufferBytes, 2 * 2688 + 216, "exact base buffer capacity including viewport grids");

  // Exact cap with retained wire buffers: 132 + 132 = 264 <= 324.
  assert.equal(await evaluate('__EIGETSU_COMPARE__.setBudget(324)'), 324);
  await evaluate('document.querySelector("#inspector-tab-model").click(); true');
  await wait('document.querySelector("#wire").getClientRects().length > 0', "wireframe control visible");
  await evaluate('document.querySelector("#wire").focus(); true');
  await key(" ", "Space", 32, " ");
  await wait('document.querySelector("#wire").checked && __EIGETSU_COMPARE__.cameras().A.geometryBytes === 132 && __EIGETSU_COMPARE__.cameras().A.wireBuffers === 1', "wire admitted with cached m.lb buffers");
  await new Promise(r => setTimeout(r, 180));
  const wireOn = await evaluate('(() => ({cams:__EIGETSU_COMPARE__.cameras(), gl:__GL_STATS__()}))()');
  assert.equal(wireOn.cams.A.wireBufferBytes, 24);
  assert.equal(wireOn.cams.B.wireBufferBytes, 24);
  assert.equal(wireOn.gl.live.Buffer, glOpened.live.Buffer + 2, "two 24-byte wire buffers allocated");
  assert.equal(wireOn.gl.live.bufferBytes, glOpened.live.bufferBytes + 48, "exact wire buffer capacity allocated");

  // Wire off: actual renderer keeps both 24-byte cached line buffers, so the
  // accounted estimate keeps the 132-byte reservation per pane.
  await evaluate('document.querySelector("#wire").focus(); true');
  await key(" ", "Space", 32, " ");
  await wait('!document.querySelector("#wire").checked && __EIGETSU_COMPARE__.cameras().A.appearance.wire === false', "wire off");
  await new Promise(r => setTimeout(r, 180));
  const wireOff = await evaluate('(() => ({cams:__EIGETSU_COMPARE__.cameras(), gl:__GL_STATS__()}))()');
  assert.equal(wireOff.cams.A.geometryBytes, 132, "honest retained wire reservation");
  assert.equal(wireOff.cams.B.geometryBytes, 132);
  assert.equal(wireOff.cams.A.wireBuffers, 1, "cached line buffer still live");
  assert.equal(wireOff.cams.B.wireBuffers, 1);
  assert.equal(wireOff.gl.live.Buffer, wireOn.gl.live.Buffer, "wire-off frees no GL buffers");
  assert.equal(wireOff.gl.live.bufferBytes, wireOn.gl.live.bufferBytes, "wire-off frees no buffer capacity");

  // The 216-byte replacement would fit the naive 216+108=324 estimate but
  // exceeds the retained 216+24=348; rejection prevents actual over-capacity.
  await evaluate('(() => { const a=document.querySelector("#compare-model-a"); a.value="file-3"; a.dispatchEvent(new Event("change")); return true; })()');
  await wait('document.querySelector("#compare-state-a").hidden === false', "216-byte replacement rejected");
  const rejected = await evaluate('(() => ({domA:document.querySelector("#compare-model-a").value, stateA:document.querySelector("#compare-state-a").textContent, cams:__EIGETSU_COMPARE__.cameras(), gl:__GL_STATS__()}))()');
  assert.equal(rejected.domA, "file-1", "DOM selector rolled back");
  assert.match(rejected.stateA, /comparison allocation budget/i);
  assert.equal(rejected.cams.A.geometryBytes, 132);
  assert.equal(rejected.cams.B.geometryBytes, 132);
  assert.equal(rejected.gl.live.Buffer, wireOff.gl.live.Buffer, "rejected model allocated no buffers");
  assert.equal(rejected.gl.live.bufferBytes, wireOff.gl.live.bufferBytes);

  // Replacing A with file-2 calls setModel -> clearMeshes, releasing A's
  // cached 24-byte wire buffer while B's remains resident.
  await evaluate('(() => { const a=document.querySelector("#compare-model-a"); a.value="file-2"; a.dispatchEvent(new Event("change")); return true; })()');
  await wait('__EIGETSU_COMPARE__.state().slots.A.modelId === "file-2" && __EIGETSU_COMPARE__.state().slots.A.status === "ready"', "valid replacement admitted");
  const replaced = await evaluate('(() => ({cams:__EIGETSU_COMPARE__.cameras(), gl:__GL_STATS__()}))()');
  assert.equal(replaced.cams.A.geometryBytes, 108);
  assert.equal(replaced.cams.A.wireBuffers, 0, "replacement cleared A's cached line buffer");
  assert.equal(replaced.cams.B.geometryBytes, 132);
  assert.equal(replaced.cams.B.wireBuffers, 1, "B's cached line buffer is still resident");
  assert.equal(replaced.gl.live.Buffer, wireOff.gl.live.Buffer - 1, "A's line buffer released");
  assert.equal(replaced.gl.live.bufferBytes, wireOff.gl.live.bufferBytes - 24, "exact 24-byte capacity released");

  // Exit disposes both contexts and releases B's cached line buffer too.
  await evaluate('document.querySelector("#compare-exit").click(); true');
  await wait('!window.__EIGETSU_COMPARE__.active() && document.querySelector("#compare-panel").hidden', "compare closed");
  const closed = await evaluate('(() => ({canvases:document.querySelectorAll(".compare-canvas").length, cams:__EIGETSU_COMPARE__.cameras(), gl:__GL_STATS__()}))()');
  assert.equal(closed.canvases, 0);
  assert.equal(closed.cams.A, null);
  assert.equal(closed.cams.B, null);
  assert.equal(closed.gl.live.Buffer, glBeforeOpen.live.Buffer, "all compare GL buffers released");
  assert.equal(closed.gl.live.bufferBytes, glBeforeOpen.live.bufferBytes, "all compare buffer capacity released");
});

test("pending replacement wire-on with retained old geometry respects exact cap", {timeout: 240000}, async t => {
  const {send, evaluate, wait, key, canvasShot, port} = await setup(t);
  await send("Emulation.setDeviceMetricsOverride", {width: 1440, height: 900, deviceScaleFactor: 1, mobile: false});
  await send("Page.navigate", {url: "http://127.0.0.1:" + port});
  await wait('!!window.__EIGETSU_COMPARE__ && !!document.querySelector("#wire")', "viewer ready");
  // file-1 = 216 base bytes (two 108-byte triangles, 48 wire bytes);
  // file-2 and file-3 = 108 base bytes (one triangle, 24 wire bytes).
  const files = [
    ["11111111.g1m", twoTriG1M().toString("base64")],
    ["22222222.g1m", tallTriG1M().toString("base64")],
    ["33333333.g1m", oneTriG1M().toString("base64")]
  ];
  await evaluate(`(() => {
    const dt = new DataTransfer();
    for (const [name, b64] of ${JSON.stringify(files)}) dt.items.add(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], name, {lastModified: 1700000000000}));
    const input = document.querySelector("#file-input"); input.files = dt.files;
    input.dispatchEvent(new Event("change")); return true;
  })()`);
  await wait('["11111111.g1m","22222222.g1m","33333333.g1m"].every(name => [...document.querySelectorAll("#library-list .asset-row")].some(b => b.textContent.includes(name)))', "three synthetic models");
  await new Promise(r => setTimeout(r, 300));
  const beforeCompareShot = await canvasShot();
  const glBeforeOpen = await evaluate("__GL_STATS__()");
  await evaluate('document.querySelector("#compare-toggle").click(); true');
  await wait('window.__EIGETSU_COMPARE__.active() && __EIGETSU_COMPARE__.state().slots.A.status === "ready" && __EIGETSU_COMPARE__.state().slots.B.status === "ready"', "compare ready");
  const opened = await evaluate("__EIGETSU_COMPARE__.cameras()");
  assert.equal(opened.A.geometryBytes, 216);
  assert.equal(opened.B.geometryBytes, 108);
  const glOpened = await evaluate("__GL_STATS__()");
  const gridBytes = 2 * 2688;
  assert.equal(glOpened.live.bufferBytes - glBeforeOpen.live.bufferBytes, gridBytes + 324, "exact base geometry capacity");

  // Exact cap 324: A216 + B108. Replace A with smaller 108 while old A216 is
  // still displayed, and toggle wire ON synchronously before the frame yield.
  assert.equal(await evaluate("__EIGETSU_COMPARE__.setBudget(324)"), 324);
  await evaluate('document.querySelector("#inspector-tab-model").click(); true');
  await wait('document.querySelector("#wire").getClientRects().length > 0', "wireframe control visible");
  const rejected = await evaluate(`(() => {
    const a = document.querySelector("#compare-model-a");
    a.value = "file-3"; a.dispatchEvent(new Event("change"));
    const loading = __EIGETSU_COMPARE__.state().slots.A.status;
    const wire = document.querySelector("#wire");
    wire.checked = true; wire.dispatchEvent(new Event("change"));
    return {loading, wire:wire.checked, cams:__EIGETSU_COMPARE__.cameras(),
      stateA:document.querySelector("#compare-state-a").textContent,
      hiddenA:document.querySelector("#compare-state-a").hidden,
      diag:document.querySelector("#diagnostics-list").textContent,
      gl:__GL_STATS__()};
  })()`);
  assert.equal(rejected.loading, "loading", "old A is still displayed while pending replacement loads");
  assert.equal(rejected.cams.A.geometryBytes, 216, "retained old A estimate is not replaced by pending 108");
  assert.equal(rejected.wire, false, "wire checkbox rolled back before queued old draw");
  assert.equal(rejected.hiddenA, false);
  assert.match(rejected.stateA, /wireframe/i);
  assert.match(rejected.stateA, /comparison allocation budget/i);
  assert.match(rejected.diag, /wireframe/i);
  assert.equal(rejected.gl.live.bufferBytes, glOpened.live.bufferBytes, "no wire buffers allocated above cap");

  // Let the queued old draw and the replacement finish: old A216 is released
  // by setModel before A108 uploads, so total stays within the 324-byte cap.
  await wait('__EIGETSU_COMPARE__.state().slots.A.modelId === "file-3" && __EIGETSU_COMPARE__.state().slots.A.status === "ready"', "smaller replacement ready");
  await new Promise(r => setTimeout(r, 180));
  const admitted = await evaluate('(() => ({wire:document.querySelector("#wire").checked, hiddenA:document.querySelector("#compare-state-a").hidden, cams:__EIGETSU_COMPARE__.cameras(), gl:__GL_STATS__()}))()');
  assert.equal(admitted.wire, false);
  assert.equal(admitted.hiddenA, true, "stale wire rejection notice cleared after successful replacement");
  assert.equal(admitted.cams.A.geometryBytes, 108);
  assert.equal(admitted.cams.B.geometryBytes, 108);
  assert.equal(admitted.cams.A.wireBuffers, 0);
  assert.equal(admitted.cams.B.wireBuffers, 0);
  assert.equal(admitted.gl.live.bufferBytes - glBeforeOpen.live.bufferBytes, gridBytes + 216, "live GL capacity never exceeded the 324-byte cap");

  // Raising the exact cap to 396 admits wire on the live geometry, and wire-off
  // retains both cached line buffers until replacement/disposal.
  assert.equal(await evaluate("__EIGETSU_COMPARE__.setBudget(396)"), 396);
  await evaluate('document.querySelector("#wire").focus(); true');
  await key(" ", "Space", 32, " ");
  await wait('document.querySelector("#wire").checked && __EIGETSU_COMPARE__.cameras().A.wireBuffers === 1', "wire admitted at exact cap");
  await new Promise(r => setTimeout(r, 180));
  const wireOn = await evaluate('__GL_STATS__()');
  assert.equal(wireOn.live.bufferBytes - glBeforeOpen.live.bufferBytes, gridBytes + 264, "216 base plus 48 exact wire bytes");
  await evaluate('document.querySelector("#wire").focus(); true');
  await key(" ", "Space", 32, " ");
  await wait('!document.querySelector("#wire").checked && __EIGETSU_COMPARE__.cameras().A.geometryBytes === 132', "wire off retains cached-buffer reservation");
  const wireOff = await evaluate('(() => ({cams:__EIGETSU_COMPARE__.cameras(), gl:__GL_STATS__()}))()');
  assert.equal(wireOff.cams.A.wireBufferBytes, 24);
  assert.equal(wireOff.cams.B.wireBufferBytes, 24);
  assert.equal(wireOff.gl.live.bufferBytes, wireOn.live.bufferBytes, "wire-off frees no line buffers");

  // Replacing A with the 216-byte model stays inside 396 (216 + 132 = 348)
  // and releases only A's cached line buffer; B's remains resident.
  await evaluate('(() => { const a=document.querySelector("#compare-model-a"); a.value="file-1"; a.dispatchEvent(new Event("change")); return true; })()');
  await wait('__EIGETSU_COMPARE__.state().slots.A.modelId === "file-1" && __EIGETSU_COMPARE__.state().slots.A.status === "ready"', "216-byte replacement admitted");
  await new Promise(r => setTimeout(r, 180));
  const replaced = await evaluate('(() => ({cams:__EIGETSU_COMPARE__.cameras(), gl:__GL_STATS__()}))()');
  assert.equal(replaced.cams.A.geometryBytes, 216);
  assert.equal(replaced.cams.A.wireBuffers, 0);
  assert.equal(replaced.cams.B.geometryBytes, 132);
  assert.equal(replaced.cams.B.wireBuffers, 1);
  assert.equal(replaced.gl.live.bufferBytes - glBeforeOpen.live.bufferBytes, gridBytes + 348);

  await evaluate('document.querySelector("#compare-exit").click(); true');
  await wait('!window.__EIGETSU_COMPARE__.active() && document.querySelector("#compare-panel").hidden', "compare closed");
  const closed = await evaluate('(() => ({canvases:document.querySelectorAll(".compare-canvas").length, gl:__GL_STATS__(), cams:__EIGETSU_COMPARE__.cameras()}))()');
  assert.equal(closed.canvases, 0);
  assert.equal(closed.cams.A, null);
  assert.equal(closed.cams.B, null);
  assert.equal(closed.gl.live.bufferBytes, glBeforeOpen.live.bufferBytes, "all compare GL buffer capacity released");
  assert.equal(closed.gl.live.Buffer, glBeforeOpen.live.Buffer);
  await new Promise(r => setTimeout(r, 250));
  const delta = await pixelDiff(evaluate, beforeCompareShot, await canvasShot());
  assert.ok(delta.mean < 0.5 && delta.ratio < 0.005, "single preview canvas pixels unchanged: " + JSON.stringify(delta));
});

test("compare dropdown refreshes immediately on live model additions, nonmodel imports and removal/Undo", {timeout: 240000}, async t => {
  const {send, evaluate, wait, port} = await setup(t);
  await send("Emulation.setDeviceMetricsOverride", {width: 1440, height: 900, deviceScaleFactor: 1, mobile: false});
  await send("Page.navigate", {url: "http://127.0.0.1:" + port + "/"});
  await wait('!!window.__EIGETSU_COMPARE__ && !!document.querySelector("#compare-toggle")', "viewer ready");

  const addFiles = async files => {
    await evaluate(`(() => {
      const dt = new DataTransfer();
      for (const [name, b64] of ${JSON.stringify(files)}) dt.items.add(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], name, {lastModified: 1700000000000}));
      const input = document.querySelector("#file-input"); input.files = dt.files;
      input.dispatchEvent(new Event("change")); return true;
    })()`);
  };
  const readCompare = `(() => {
    const q = s => document.querySelector(s), state = __EIGETSU_COMPARE__.state();
    return {
      active: state.active, models: state.models.map(m => m.id),
      optionsA: [...q("#compare-model-a").options].map(o => o.value),
      optionsB: [...q("#compare-model-b").options].map(o => o.value),
      domA: q("#compare-model-a").value, domB: q("#compare-model-b").value,
      slots: state.slots,
      cameras: __EIGETSU_COMPARE__.cameras(),
      messageB: {text: q("#compare-state-b").textContent, hidden: q("#compare-state-b").hidden},
      canvases: document.querySelectorAll(".compare-canvas").length,
      gl: __GL_STATS__()
    };
  })()`;

  await addFiles([["11111111.g1m", smallG1M().toString("base64")]]);
  await wait('[...document.querySelectorAll("#library-list .asset-name")].some(e => e.textContent === "11111111.g1m")', "first synthetic model");
  await evaluate('document.querySelector("#compare-toggle").click(); true');
  await wait('window.__EIGETSU_COMPARE__.active() && __EIGETSU_COMPARE__.state().slots.A.status === "ready" && __EIGETSU_COMPARE__.state().slots.B.status === "missing"', "compare open with one model");
  const before = await evaluate(readCompare);
  assert.deepEqual(before.optionsA, ["", "file-1"]);
  assert.deepEqual(before.optionsB, ["", "file-1"]);
  assert.equal(before.domA, "file-1");
  assert.equal(before.domB, "");
  assert.match(before.messageB.text, /Open a second local model/);

  await orbitA(send, evaluate);
  const orbited = await evaluate(readCompare);
  assert.notEqual(orbited.cameras.A.yaw, before.cameras.A.yaw, "A camera was moved");

  // Successful local-model addition while Compare is active.
  await addFiles([["22222222.g1m", tallG1M().toString("base64")]]);
  await wait('[...document.querySelector("#compare-model-b").options].some(o => o.value === "file-2")', "second option immediately present");
  const added = await evaluate(readCompare);
  assert.deepEqual(added.models, ["file-1", "file-2"]);
  assert.deepEqual(added.optionsA, ["", "file-1", "file-2"]);
  assert.deepEqual(added.optionsB, ["", "file-1", "file-2"]);
  assert.equal(added.domA, "file-1");
  assert.equal(added.domB, "", "B selection is not silently changed");
  assert.match(added.messageB.text, /Open a second local model/);
  assert.equal(added.slots.A.status, "ready");
  assert.equal(added.cameras.A.yaw, orbited.cameras.A.yaw, "A camera untouched");
  assert.equal(added.cameras.A.zoom, orbited.cameras.A.zoom);
  assert.equal(added.cameras.A.geometryBytes, orbited.cameras.A.geometryBytes, "A reserved geometry untouched");
  assert.equal(added.canvases, 2, "no renderer recreated");
  assert.equal(added.gl.live.Program, orbited.gl.live.Program, "no GL programs recreated");

  // Selecting the newly added model in B works immediately.
  await evaluate('(() => { const s=document.querySelector("#compare-model-b"); s.value="file-2"; s.dispatchEvent(new Event("change")); return true; })()');
  await wait('__EIGETSU_COMPARE__.state().slots.B.modelId === "file-2" && __EIGETSU_COMPARE__.state().slots.B.status === "ready"', "B selects new model");
  const selected = await evaluate(readCompare);
  assert.equal(selected.domB, "file-2");
  assert.equal(selected.slots.A.modelId, "file-1");
  assert.equal(selected.cameras.A.yaw, orbited.cameras.A.yaw);
  assert.equal(selected.cameras.A.geometryBytes, orbited.cameras.A.geometryBytes);
  assert.equal(selected.cameras.B.yaw, selected.cameras.A.yaw, "normalized sync applied to newly selected B");
  assert.equal(selected.gl.live.Program, orbited.gl.live.Program);

  // Non-model file and failed import are safe no-ops for compare options/state.
  await addFiles([["33333333.g1t", Buffer.from(g1t({widthExp:2,heightExp:2})).toString("base64")], ["bad.g1m", Buffer.from("not a g1m").toString("base64")]]);
  await wait('[...document.querySelectorAll("#library-list .asset-name")].some(e => e.textContent === "33333333.g1t") && /bad\\.g1m/i.test(document.querySelector("#notice")?.textContent || "")', "nonmodel added and failed import reported");
  const afterNoops = await evaluate(readCompare);
  assert.deepEqual(afterNoops.optionsB, ["", "file-1", "file-2"], "nonmodel and failed import add no option");
  assert.deepEqual(afterNoops.slots, selected.slots, "compare panes unchanged");
  // The import notice takes a line of height, so the fit may follow the canvas. The view itself must not move.
  const assertSameView = (actual, expected) => {
    const {distance, fit, zoom, ...state}=actual;
    const {distance:beforeDistance, fit:beforeFit, zoom:beforeZoom, ...before}=expected;
    assert.deepEqual(state,before);
    assert.ok(Math.abs(zoom-beforeZoom)<1e-9,"normalized camera zoom stays fixed across resize");
    assert.ok(Math.abs(distance/fit-beforeDistance/beforeFit)<1e-9,"painted framing stays fixed across resize");
  };
  assertSameView(afterNoops.cameras.A,selected.cameras.A);
  assertSameView(afterNoops.cameras.B,selected.cameras.B);
  assert.equal(afterNoops.gl.live.Program, selected.gl.live.Program);

  // Removal clears only A's pane; Undo restores the option without auto-select.
  await evaluate(`(() => {
    const row = [...document.querySelectorAll("#library-list .asset-row-wrap")].find(e => e.querySelector(".asset-name")?.textContent === "11111111.g1m");
    row.querySelector(".session-remove").click(); return true;
  })()`);
  await wait('window.__EIGETSU_COMPARE__.state().slots.A.status === "missing" && ![...document.querySelector("#compare-model-b").options].some(o => o.value === "file-1")', "removal clears A and option");
  const removed = await evaluate(readCompare);
  assert.equal(removed.domA, "");
  assert.equal(removed.domB, "file-2");
  assert.equal(removed.slots.B.status, "ready");
  assertSameView(removed.cameras.B,selected.cameras.B);
  assert.equal(removed.gl.live.Program, selected.gl.live.Program);

  await evaluate('document.querySelector("#library-toasts button").click(); true');
  await wait('[...document.querySelector("#compare-model-a").options].some(o => o.value === "file-1")', "Undo restores compare option");
  const undone = await evaluate(readCompare);
  assert.deepEqual(undone.optionsA, ["", "file-1", "file-2"]);
  assert.equal(undone.slots.A.status, "missing", "restored option is available but not auto-selected");
  assert.equal(undone.domB, "file-2");
  assertSameView(undone.cameras.B,selected.cameras.B);
  assert.equal(undone.gl.live.Program, selected.gl.live.Program);

  await evaluate('(() => { const s=document.querySelector("#compare-model-a"); s.value="file-1"; s.dispatchEvent(new Event("change")); return true; })()');
  await wait('__EIGETSU_COMPARE__.state().slots.A.status === "ready" && __EIGETSU_COMPARE__.state().slots.A.modelId === "file-1"', "A selects restored model");
  const final = await evaluate(readCompare);
  assert.equal(final.cameras.A.geometryBytes, orbited.cameras.A.geometryBytes);
  assert.equal(final.canvases, 2);
  assert.equal(final.gl.live.Program, orbited.gl.live.Program);
});

test("compare camera painted bounds and manual zoom survive reset, landscape, narrow, portrait and landscape", {timeout: 300000}, async t => {
  const {send, evaluate, wait, port} = await setup(t);
  await send("Emulation.setDeviceMetricsOverride", {width: 1440, height: 900, deviceScaleFactor: 1, mobile: false});
  await send("Page.navigate", {url: "http://127.0.0.1:" + port});
  await wait('!!window.__EIGETSU_COMPARE__ && !!document.querySelector("#compare-toggle")', "viewer ready");
  // Deterministic solid canvas background so painted model pixels can be
  // measured from actual browser screenshots, not inferred from camera numbers.
  const paintExpr = png => "(async () => {" +
    "const img = new Image(); img.src = \"data:image/png;base64," + png + "\"; await img.decode();" +
    "const c = document.createElement(\"canvas\"); c.width = img.width; c.height = img.height;" +
    "const ctx = c.getContext(\"2d\"); ctx.drawImage(img, 0, 0);" +
    "const d = ctx.getImageData(0, 0, c.width, c.height).data;" +
    "let minX = 1e9, minY = 1e9, maxX = -1, maxY = -1, count = 0, edge = 0;" +
    "for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {" +
    "const i = (y * c.width + x) * 4;" +
    "if (Math.max(d[i], d[i+1], d[i+2]) > 25) {" +
    "count++; if (x < minX) minX = x; if (y < minY) minY = y;" +
    "if (x > maxX) maxX = x; if (y > maxY) maxY = y;" +
    "if (x <= 1 || y <= 1 || x >= c.width - 2 || y >= c.height - 2) edge++;}}" +
    "return {w: c.width, h: c.height, minX, minY, maxX, maxY, count, edge};" +
    "})()";
  const paint = async slot => {
    const rect = await evaluate('(() => { const c=document.querySelector("#compare-canvas-' + slot + '"); c.scrollIntoView({block:"center"}); const r=c.getBoundingClientRect(); return {x:r.x,y:r.y,width:r.width,height:r.height}; })()');
    const png = (await send("Page.captureScreenshot", {format: "png", clip: {...rect, scale: 1}})).data;
    return evaluate(paintExpr(png));
  };
  const assertInside = (bounds, label) => {
    assert.ok(bounds.count > 100, label + " painted geometry: " + JSON.stringify(bounds));
    assert.equal(bounds.edge, 0, label + " has no clipped edge pixels: " + JSON.stringify(bounds));
    assert.ok(bounds.minX > 2 && bounds.minY > 2 && bounds.maxX < bounds.w - 3 && bounds.maxY < bounds.h - 3,
      label + " painted bounds are inset: " + JSON.stringify(bounds));
  };
  const setAspect = async (height, width = 1440, viewHeight = 900) => {
    // Read __EIGETSU_COMPARE__.cameras() immediately after the style change:
    // this forces layout and runs pure fitDistance() queries BEFORE the real
    // ResizeObserver callback, reproducing the query-before-observer race.
    await evaluate('(() => { let st=document.getElementById("compare-aspect");' +
      ' if(!st){st=document.createElement("style");st.id="compare-aspect";document.head.append(st);}' +
      ' st.textContent=".compare-canvas-wrap{height:' + height + 'px !important;min-height:0 !important;flex:none !important}";' +
      ' return !!window.__EIGETSU_COMPARE__.cameras(); })()');
    await send("Emulation.setDeviceMetricsOverride", {width, height: viewHeight, deviceScaleFactor: 1, mobile: width < 850});
    await new Promise(r => setTimeout(r, 350));
  };
  await evaluate('(() => { const st=document.createElement("style"); st.id="compare-measure-bg"; st.textContent=".compare-canvas-wrap{background:#000 !important}.viewport{scrollbar-width:none}"; document.head.append(st); return true; })()');
  const files = [["11111111.g1m", smallG1M().toString("base64")], ["22222222.g1m", tallG1M().toString("base64")]];
  await evaluate("(() => {" +
    "const dt = new DataTransfer();" +
    "for (const [name, b64] of " + JSON.stringify(files) + ") dt.items.add(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], name, {lastModified: 1700000000000}));" +
    "const input = document.querySelector(\"#file-input\"); input.files = dt.files;" +
    "input.dispatchEvent(new Event(\"change\")); return true; })()");
  await wait('["11111111.g1m","22222222.g1m"].every(name => [...document.querySelectorAll("#library-list .asset-row")].some(b => b.textContent.includes(name)))', "both synthetic models");
  await evaluate('document.querySelector("#compare-toggle").click(); true');
  await wait('__EIGETSU_COMPARE__.state().slots.A.status === "ready" && __EIGETSU_COMPARE__.state().slots.B.status === "ready"', "compare ready");
  await new Promise(r => setTimeout(r, 250));
  const assertFullFit = async label => {
    const cams = await evaluate("__EIGETSU_COMPARE__.cameras()");
    assert.equal(cams.A.zoom, 1, label + " A full fit");
    assert.equal(cams.B.zoom, 1, label + " B full fit");
    assertInside(await paint("a"), label + " A");
    assertInside(await paint("b"), label + " B");
    return cams;
  };
  // Initial layout, then reset, then landscape -> narrow -> portrait -> landscape.
  const initial = await assertFullFit("initial");
  await evaluate('document.querySelector("#compare-reset").click(); true');
  await new Promise(r => setTimeout(r, 200));
  const reset = await assertFullFit("reset");
  assert.equal(reset.A.yaw, initial.A.yaw);
  assert.equal(reset.B.pitch, initial.B.pitch);
  await setAspect(200);
  const landscape = await assertFullFit("landscape");
  assert.equal(landscape.A.yaw, reset.A.yaw);
  assert.deepEqual(landscape.B.pan, reset.B.pan);
  await setAspect(400, 700, 1200);
  const narrow = await assertFullFit("narrow");
  assert.equal(narrow.A.fit, landscape.A.fit, "narrow stacked panes stay at full fit");
  assert.ok(narrow.A.zoom === 1 && narrow.B.zoom === 1);
  assert.equal(narrow.A.yaw, landscape.A.yaw);
  assert.equal(narrow.B.zoom, 1);
  await setAspect(820, 1440, 1200);
  const portrait = await assertFullFit("portrait");
  assert.ok(portrait.A.fit > landscape.A.fit && portrait.B.fit > landscape.B.fit, "portrait fit distances grow");
  assert.equal(portrait.A.yaw, narrow.A.yaw);
  assert.equal(portrait.B.pitch, narrow.B.pitch);
  await setAspect(200, 1440, 900);
  const back = await assertFullFit("landscape return");
  assert.ok(Math.abs(back.A.fit - landscape.A.fit) < 1e-6, "fit distance returns to landscape");

  // Manual zoom with sync on survives pure queries before the observer across
  // aspect changes (both directions).
  const center = await evaluate('(() => { const r=document.querySelector("#compare-canvas-a").getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()');
  await send("Input.dispatchMouseEvent", {type: "mouseWheel", x: center.x, y: center.y, deltaX: 0, deltaY: -120});
  await new Promise(r => setTimeout(r, 200));
  const zoomed = await evaluate("__EIGETSU_COMPARE__.cameras()");
  assert.ok(zoomed.A.zoom < 1 && Math.abs(zoomed.A.zoom - zoomed.B.zoom) < 1e-6, "manual zoom synced in landscape");
  await setAspect(820, 1440, 1200);
  const zoomedPortrait = await evaluate("__EIGETSU_COMPARE__.cameras()");
  assert.ok(Math.abs(zoomedPortrait.A.zoom - zoomed.A.zoom) < 1e-6, "A zoom ratio survives landscape->portrait");
  assert.ok(Math.abs(zoomedPortrait.B.zoom - zoomed.B.zoom) < 1e-6, "B zoom ratio survives landscape->portrait");
  assert.ok((await paint("a")).count > 100 && (await paint("b")).count > 100, "both panes still painted in portrait");

  // With sync off each pane keeps its own manual zoom ratio across a further
  // aspect change, then re-enabling sync aligns them again.
  await evaluate('(() => { const cb=document.querySelector("#compare-sync"); cb.checked=false; cb.dispatchEvent(new Event("change")); return true; })()');
  const bCenter = await evaluate('(() => { const r=document.querySelector("#compare-canvas-b").getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()');
  await send("Input.dispatchMouseEvent", {type: "mouseWheel", x: bCenter.x, y: bCenter.y, deltaX: 0, deltaY: 120});
  await new Promise(r => setTimeout(r, 200));
  const apart = await evaluate("__EIGETSU_COMPARE__.cameras()");
  assert.ok(apart.B.zoom > apart.A.zoom, "sync off lets B zoom independently");
  await setAspect(200, 1440, 900);
  const apartBack = await evaluate("__EIGETSU_COMPARE__.cameras()");
  assert.ok(Math.abs(apartBack.A.zoom - apart.A.zoom) < 1e-6, "A keeps its own ratio with sync off");
  assert.ok(Math.abs(apartBack.B.zoom - apart.B.zoom) < 1e-6, "B keeps its own ratio with sync off");
  await evaluate('(() => { const cb=document.querySelector("#compare-sync"); cb.checked=true; cb.dispatchEvent(new Event("change")); return true; })()');
  const resynced = await evaluate("__EIGETSU_COMPARE__.cameras()");
  assert.ok(Math.abs(resynced.A.zoom - resynced.B.zoom) < 1e-6, "re-enabling sync aligns normalized zoom");
  await evaluate('document.querySelector("#compare-reset").click(); true');
  await new Promise(r => setTimeout(r, 250));
  await assertFullFit("final reset");
  await evaluate('document.querySelector("#compare-exit").click(); true');
  await wait('!window.__EIGETSU_COMPARE__.active()', "compare closed");
  assert.equal(await evaluate('document.querySelectorAll(".compare-canvas").length'), 0);
});

test("shared scale option: one model-space projection aligns equal model-unit lengths and restores fit-each", {timeout: 240000}, async t => {
  const {send, evaluate, wait, key, port} = await setup(t);
  await send("Emulation.setDeviceMetricsOverride", {width: 1440, height: 900, deviceScaleFactor: 1, mobile: false});
  await send("Page.navigate", {url: "http://127.0.0.1:" + port});
  await wait('!!window.__EIGETSU_COMPARE__ && !!document.querySelector("#compare-toggle")', "viewer ready");
  await evaluate('(() => { const st=document.createElement("style"); st.textContent=".compare-canvas-wrap{background:#000 !important}.viewport{scrollbar-width:none}"; document.head.append(st); return true; })()');

  // Identical 1x1 base geometry in both synthetic files; B also carries a tall
  // 1x10 accessory so its raw model-space bounds are larger than A's.
  const baseCoords = [[0,0,0],[1,0,0],[1,1,0],[0,1,0]];
  const tallCoords = [...baseCoords, [0,5,0],[1,5,0],[1,10,0],[0,10,0]];
  const part = coords => Buffer.from(g1m({positions: coords, indices: [0,1,2,0,2,3,4,5,6,4,6,7],
    textureStages: 1, materials: [[0]],
    submeshes: Array.from({length: coords.length/4}, (_, i) => ({
      paletteIndex: 0, materialIndex: 0,
      primitives: [{indexStart: i*6, indexCount: 3, vertexStart: i*4, vertexCount: 4}]
    }))
  }));
  const aFile = part(baseCoords), bFile = part(tallCoords);
  await evaluate("(() => {" +
    "const dt = new DataTransfer();" +
    "for (const [name, b64] of " + JSON.stringify([["11111111.g1m", aFile.toString("base64")], ["22222222.g1m", bFile.toString("base64")]]) + ")" +
    " dt.items.add(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], name, {lastModified: 1700000000000}));" +
    "const input = document.querySelector('#file-input'); input.files = dt.files;" +
    "input.dispatchEvent(new Event('change')); return true; })()");
  await wait('["11111111.g1m","22222222.g1m"].every(name => [...document.querySelectorAll("#library-list .asset-row")].some(b => b.textContent.includes(name)))', "both synthetic models");
  await evaluate('document.querySelector("#compare-toggle").click(); true');
  await wait('__EIGETSU_COMPARE__.state().slots.A.status === "ready" && __EIGETSU_COMPARE__.state().slots.B.status === "ready"', "compare ready");
  await new Promise(r => setTimeout(r, 250));

  const paintExpr = png => "(async () => {" +
    "const img=new Image(); img.src='data:image/png;base64,' + " + JSON.stringify(png) + "; await img.decode();" +
    "const c=document.createElement('canvas'); c.width=img.width; c.height=img.height;" +
    "const ctx=c.getContext('2d'); ctx.drawImage(img,0,0);" +
    "const d=ctx.getImageData(0,0,c.width,c.height).data;" +
    "let minX=1e9,minY=1e9,maxX=-1,maxY=-1,count=0;" +
    "for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){const i=(y*c.width+x)*4;" +
    "if(Math.max(d[i],d[i+1],d[i+2])>25){count++;if(x<minX)minX=x;if(y<minY)minY=y;if(x>maxX)maxX=x;if(y>maxY)maxY=y;}}" +
    "return {w:c.width,h:c.height,minX,minY,maxX,maxY,count};})()";
  const paint = async (slot, bottomFraction = 1) => {
    const rect = await evaluate('(() => { const c=document.querySelector("#compare-canvas-' + slot + '"); c.scrollIntoView({block:"center"}); const r=c.getBoundingClientRect(); return {x:r.x,y:r.y,width:r.width,height:r.height}; })()');
    const clip = bottomFraction < 1
      ? {x: rect.x, y: rect.y + rect.height * (1 - bottomFraction), width: rect.width, height: rect.height * bottomFraction, scale: 1}
      : {x: rect.x, y: rect.y, width: rect.width, height: rect.height, scale: 1};
    const png = (await send("Page.captureScreenshot", {format: "png", clip})).data;
    return evaluate(paintExpr(png));
  };
  const near = (a, b, tol = 2) => Math.abs(a - b) <= tol;

  // Default fit-each is unchanged: each pane normalizes its own bounds.
  const fitEach = await evaluate("__EIGETSU_COMPARE__.cameras()");
  assert.equal(await evaluate("__EIGETSU_COMPARE__.state().sharedScale"), false);
  assert.notEqual(fitEach.A.box.scale, fitEach.B.box.scale);
  assert.notEqual(fitEach.A.distance, fitEach.B.distance);
  assert.equal(fitEach.A.frame, null);
  const bottomFitEach = {A: await paint("a", .35), B: await paint("b", .35)};
  assert.ok(bottomFitEach.A.count > 100 && bottomFitEach.B.count > 100, "both base quads paint under fit-each: " + JSON.stringify(bottomFitEach));
  assert.ok(bottomFitEach.A.maxX - bottomFitEach.A.minX > 4 * (bottomFitEach.B.maxX - bottomFitEach.B.minX),
    "fit-each makes equal model-unit base lengths differ in size: " + JSON.stringify(bottomFitEach));

  // Keyboard activation of the optional shared-scale checkbox.
  await evaluate('document.querySelector("#compare-shared-scale").focus(); true');
  await send("Input.dispatchKeyEvent", {type: "rawKeyDown", key: " ", code: "Space", windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32});
  await send("Input.dispatchKeyEvent", {type: "keyUp", key: " ", code: "Space", windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32});
  await wait('__EIGETSU_COMPARE__.state().sharedScale === true', "shared scale enabled by keyboard");
  await new Promise(r => setTimeout(r, 250));
  const shared = await evaluate("({state:__EIGETSU_COMPARE__.state(), cams:__EIGETSU_COMPARE__.cameras(), note:document.querySelector('#compare-scale-note').textContent})");
  assert.equal(shared.state.frame.groundY, 0);
  assert.equal(shared.state.frame.fov, Math.PI / 4);
  assert.deepEqual(shared.cams.A.box, shared.cams.B.box, "one common model-space box");
  assert.deepEqual(shared.cams.A.frame, shared.cams.B.frame);
  assert.equal(shared.cams.A.distance, shared.cams.B.distance, "one bounded distance");
  assert.equal(shared.cams.A.zoom, shared.cams.B.zoom);
  assert.match(shared.note, /not proof of in-game physical scale, orientation or ground verification/);
  assert.match(shared.note, /no hidden per-model normalization/);

  // Equal 1-unit base triangles (submesh 0 in both models) must paint at the
  // same pixel size while B's 10-unit accessory is still part of the shared bound.
  await evaluate('(() => { for (const s of ["a","b"]) { const m=document.querySelector("#compare-mesh-"+s); m.value="0"; m.dispatchEvent(new Event("change")); } return true; })()');
  await new Promise(r => setTimeout(r, 250));
  const triA = await paint("a"), triB = await paint("b");
  assert.ok(triA.count > 100 && triB.count > 100 && triA.maxX-triA.minX>=10 && triA.maxY-triA.minY>=10 && triB.maxX-triB.minX>=10 && triB.maxY-triB.minY>=10, "both base triangles paint: " + JSON.stringify({triA, triB}));
  assert.ok(near(triA.minX, triB.minX) && near(triA.maxX, triB.maxX)
    && near(triA.minY, triB.minY) && near(triA.maxY, triB.maxY),
    "equal model-unit lengths paint equally sized under shared scale: " + JSON.stringify({triA, triB}));

  t.diagnostic(JSON.stringify({fitEach:bottomFitEach, sharedScale:{A:triA,B:triB}, frame:shared.state.frame}));

  // Mesh visibility does not alter the shared bound; restoring all meshes shows B's accessory.
  await evaluate('(() => { for (const s of ["a","b"]) { const m=document.querySelector("#compare-mesh-"+s); m.value=""; m.dispatchEvent(new Event("change")); } return true; })()');
  await new Promise(r => setTimeout(r, 250));
  const fullA = await paint("a"), fullB = await paint("b");
  assert.ok(fullB.minY < fullA.minY - 30, "B accessory remains visible in the shared frame");
  assert.deepEqual((await evaluate("__EIGETSU_COMPARE__.cameras()")).A.box,
    (await evaluate("__EIGETSU_COMPARE__.cameras()")).B.box, "shared box survives mesh changes");

  // Sync off keeps independent orbit angles but the same projection; reset and
  // narrow responsive layout preserve the shared frame.
  await evaluate('(() => { const cb=document.querySelector("#compare-sync"); cb.checked=false; cb.dispatchEvent(new Event("change")); return true; })()');
  const centerA = await evaluate('(() => { const r=document.querySelector("#compare-canvas-a").getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()');
  await send("Input.dispatchMouseEvent", {type: "mousePressed", x: centerA.x, y: centerA.y, button: "left", buttons: 1, clickCount: 1});
  await send("Input.dispatchMouseEvent", {type: "mouseMoved", x: centerA.x + 60, y: centerA.y, button: "left", buttons: 1});
  await send("Input.dispatchMouseEvent", {type: "mouseReleased", x: centerA.x + 60, y: centerA.y, button: "left", buttons: 0, clickCount: 1});
  await new Promise(r => setTimeout(r, 150));
  const apart = await evaluate("__EIGETSU_COMPARE__.cameras()");
  assert.notEqual(apart.A.yaw, apart.B.yaw, "sync off allows independent orbit");
  assert.deepEqual(apart.A.box, apart.B.box, "shared projection remains common with sync off");
  await evaluate('(() => { const cb=document.querySelector("#compare-sync"); cb.checked=true; cb.dispatchEvent(new Event("change")); document.querySelector("#compare-reset").click(); return true; })()');
  await new Promise(r => setTimeout(r, 200));
  const resynced = await evaluate("__EIGETSU_COMPARE__.cameras()");
  assert.equal(resynced.A.yaw, resynced.B.yaw);
  assert.equal(resynced.A.distance, resynced.B.distance);
  await send("Emulation.setDeviceMetricsOverride", {width: 700, height: 900, deviceScaleFactor: 1, mobile: true});
  await new Promise(r => setTimeout(r, 350));
  const narrow = await evaluate("({cams:__EIGETSU_COMPARE__.cameras(), sizes:[document.querySelector('#compare-canvas-a').getBoundingClientRect().width, document.querySelector('#compare-canvas-b').getBoundingClientRect().width]})");
  assert.equal(narrow.sizes[0], narrow.sizes[1], "narrow stacked panes keep equal canvas width");
  assert.deepEqual(narrow.cams.A.box, narrow.cams.B.box);
  assert.equal(narrow.cams.A.distance, narrow.cams.B.distance);

  const narrowRects = await evaluate('(() => ["a","b"].map(s => { const r=document.querySelector("#compare-canvas-"+s).getBoundingClientRect(); return {w:r.width,h:r.height}; }))()');
  assert.deepEqual(narrowRects[0],narrowRects[1],"stacked panes use equal pixel dimensions");
  assert.equal(narrow.cams.A.frame.groundY,0,"ground reference survives resize");
  assert.equal(narrow.cams.B.frame.groundY,0);
  await evaluate('(() => { for (const s of ["a","b"]) { const m=document.querySelector("#compare-mesh-"+s); m.value="0"; m.dispatchEvent(new Event("change")); } return true; })()');
  await new Promise(r => setTimeout(r, 250));
  const narrowA=await paint("a"), narrowB=await paint("b");
  assert.ok(narrowA.count>100 && narrowB.count>100 && narrowA.maxX-narrowA.minX>=10 && narrowA.maxY-narrowA.minY>=10 && narrowB.maxX-narrowB.minX>=10 && narrowB.maxY-narrowB.minY>=10, "stacked base markers paint meaningfully: "+JSON.stringify({narrowA,narrowB}));
  assert.ok(near(narrowA.minX,narrowB.minX) && near(narrowA.maxX,narrowB.maxX) && near(narrowA.minY,narrowB.minY) && near(narrowA.maxY,narrowB.maxY),"stacked shared-scale projected bounds align: "+JSON.stringify({narrowA,narrowB}));
  t.diagnostic(JSON.stringify({narrowSharedScale:{A:narrowA,B:narrowB}, rects:narrowRects}));

  // Force genuinely unequal pane dimensions: the narrowest aspect sets
  // the shared distance, even when the other viewport does not resize.
  await evaluate('(() => {const c=document.querySelector("#compare-canvas-b");c.style.width="160px";c.style.height="200px";return true;})()');
  await new Promise(r=>setTimeout(r,350));
  const unequal=await evaluate("({cams:__EIGETSU_COMPARE__.cameras(),frame:__EIGETSU_COMPARE__.state().frame, sizes:['a','b'].map(s=>{const c=document.querySelector('#compare-canvas-'+s);return [c.clientWidth,c.clientHeight]})})");
  assert.notDeepEqual(unequal.sizes[0],unequal.sizes[1]);
  assert.equal(unequal.cams.A.fit,unequal.cams.B.fit);
  assert.equal(unequal.cams.A.distance,unequal.cams.B.distance);
  assert.equal(unequal.cams.A.fit,unequal.frame.distance);
  const unequalA=await paint("a"),unequalB=await paint("b");
  assert.ok(unequalA.count>25 && unequalB.count>25,"both unequal panes still paint");
  assert.ok(Math.abs((unequalA.maxX-unequalA.minX)/unequalA.h-(unequalB.maxX-unequalB.minX)/unequalB.h)<.012,
    "equal normalized projected width: "+JSON.stringify({unequalA,unequalB}));
  await evaluate('(() => {const c=document.querySelector("#compare-canvas-b");c.style.width="";c.style.height="";return true;})()');
  const previousB=await evaluate('document.querySelector("#compare-model-b").value');
  await evaluate('(() => {const s=document.querySelector("#compare-model-b");s.value="";s.dispatchEvent(new Event("change"));return true;})()');
  await wait('__EIGETSU_COMPARE__.state().slots.B.status==="missing" && __EIGETSU_COMPARE__.state().frame===null',"manual deselect suspends scale");
  assert.match(await evaluate('document.querySelector("#compare-scale-note").textContent'),/waiting for two ready models/);
  assert.equal((await evaluate("__EIGETSU_COMPARE__.cameras()")).A.frame,null);
  await evaluate('(() => {const s=document.querySelector("#compare-model-b");s.value='+JSON.stringify(previousB)+';s.dispatchEvent(new Event("change"));return true;})()');
  await wait('__EIGETSU_COMPARE__.state().slots.B.status==="ready" && !!__EIGETSU_COMPARE__.state().frame',"shared scale restored");

  // Toggling shared scale off restores the original fit-each behavior.
  await evaluate('document.querySelector("#compare-shared-scale").click(); true');
  await new Promise(r => setTimeout(r, 200));
  const restored = await evaluate("__EIGETSU_COMPARE__.cameras()");
  assert.equal(await evaluate("__EIGETSU_COMPARE__.state().sharedScale"), false);
  assert.notEqual(restored.A.box.scale, restored.B.box.scale);
  assert.notEqual(restored.A.distance, restored.B.distance);
  await evaluate('document.querySelector("#compare-exit").click(); true');
  await wait('!window.__EIGETSU_COMPARE__.active()', "compare closed");
});

test("compare group visibility handles ordinary, kind-1 cloth, skipped, empty and unnamed groups", {timeout: 240000}, async t => {
  const {send, evaluate, wait, key, port} = await setup(t);
  await send("Emulation.setDeviceMetricsOverride", {width: 1440, height: 900, deviceScaleFactor: 1, mobile: false});
  await send("Page.navigate", {url: "http://127.0.0.1:" + port});
  await wait('!!window.__EIGETSU_COMPARE__ && !!document.querySelector("#compare-toggle")', "viewer ready");
  const quad={materialIndex:0,primitives:[{primitive:3,vertexStart:0,vertexCount:4,indexStart:0,indexCount:3}]};
  const mixed=Buffer.from(g1m({
    indices:[0,1,2],positions:[[0,0,0],[1,0,0],[1,1,0],[0,1,0]],materials:[[0]],
    submeshes:[quad,
      {materialIndex:0,primitives:[{primitive:0,vertexStart:0,vertexCount:4,indexStart:0,indexCount:3}]},
      quad,quad,quad,quad],
    meshGroups:[
      {name:"Body",kind:0x20000,indices:[0]},
      {name:"Empty",kind:0,indices:[1]},
      {name:"Cloth",kind:1,indices:[2]},
      {name:"",kind:0x20000,indices:[3]},
      {name:"@ungrouped",kind:0,indices:[5]}
    ]
  }));
  await evaluate(`(() => {
    const dt = new DataTransfer();
    dt.items.add(new File([Uint8Array.from(atob(${JSON.stringify(mixed.toString("base64"))}), c => c.charCodeAt(0))], "mixed-groups.g1m", {lastModified: 1700000000000}));
    const input = document.querySelector("#file-input"); input.files = dt.files;
    input.dispatchEvent(new Event("change")); return true;
  })()`);
  await wait('[...document.querySelectorAll("#library-list .asset-row")].some(b => b.textContent.includes("mixed-groups.g1m"))', "mixed synthetic model");
  await new Promise(r => setTimeout(r, 300));
  await evaluate('document.querySelector("#compare-toggle").focus(); true');
  await key("Enter", "Enter", 13, "\r");
  await wait('window.__EIGETSU_COMPARE__.active() && __EIGETSU_COMPARE__.state().slots.A.status === "ready"', "pane ready");
  await evaluate('document.querySelector("#compare-appearance-a").open = true; true');
  const groups = await evaluate('__EIGETSU_COMPARE__.state().slots.A.groups');
  const keys = groups.map(group => group.key);
  assert.equal(keys.length, 4, "cloth, skipped and empty rows dropped; four safe rows remain: " + JSON.stringify(keys));
  assert.equal(groups.find(group => group.label === "Unnamed group").key.startsWith("\uE000unnamed:"), true, "unnamed group has internal key");
  assert.equal(groups.some(group => group.key === "@ungrouped"), false, "literal @ungrouped does not collide with internal keys");
  await wait('document.querySelectorAll("#compare-group-list-a input[type=checkbox]").length === 4', "four group checkboxes");
  await evaluate(`(() => {
    const box=[...document.querySelectorAll("#compare-group-list-a input[type=checkbox]")].find(b => b.getAttribute("aria-label").startsWith("Unnamed group"));
    box.focus(); box.click(); return true;
  })()`);
  const hidden = await evaluate('__EIGETSU_COMPARE__.cameras().A.hidden');
  assert.deepEqual(hidden, [3], "unnamed group toggles only its drawable submesh");
  await evaluate('document.querySelector(\'[data-visibility-preset="main"][data-slot="A"]\').click(); true');
  const afterMain = await evaluate('__EIGETSU_COMPARE__.cameras().A.hidden');
  assert.deepEqual(afterMain, [4, 5], "Main preset hides ungrouped and non-main literal @ungrouped");
  await evaluate('document.querySelector("#compare-exit").click(); true');
  await wait('!window.__EIGETSU_COMPARE__.active()', "compare closed");
});
