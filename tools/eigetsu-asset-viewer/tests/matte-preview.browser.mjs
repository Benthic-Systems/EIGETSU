// SPDX-License-Identifier: GPL-3.0-only
// Deterministic real-browser proof for optional matte preview (#274) and the
// lighting hierarchy audit (#261). Synthetic G1M/G1T fixtures only.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp, mkdir, readFile, writeFile, rm, realpath} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {readBrowserAsset} from "../tools/browser-assets.mjs";
import {browserAssets} from "../tools/modules.mjs";
import {g1m, g1t, g1tCollection} from "./fixtures.mjs";

const solid = (r, g, b, a = 255) => Buffer.from(Array(64 * 64).fill([r, g, b, a]).flat());
const checker = () => {
  const rgba = Buffer.alloc(64 * 64 * 4);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const at = (y * 64 + x) * 4;
    const cell = (x < 32) === (y < 32);
    rgba[at] = cell ? 210 : 60; rgba[at + 1] = cell ? 90 : 170;
    rgba[at + 2] = cell ? 45 : 220; rgba[at + 3] = 255;
  }
  return rgba;
};
const alphaCutout = () => {
  const rgba = Buffer.alloc(64 * 64 * 4);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const at = (y * 64 + x) * 4;
    rgba[at] = 200; rgba[at + 1] = 110; rgba[at + 2] = 70;
    rgba[at + 3] = x < 32 ? 0 : 255;
  }
  return rgba;
};
const alphaBlend = () => solid(200, 110, 70, 128);
const tex = rgba => g1tCollection(g1t({format: 0, widthExp: 6, heightExp: 6, blocks: rgba}));

// Synthetic quad whose normal faces the default key/view half vector so the
// generic viewer specular highlight is deterministic and visible.
const specularG1M = () => {
  const file = Buffer.from(g1m({textureStages: 1, materials: [[0]]}));
  const stride = 32, vertexStart = 100, normalOffset = 12;
  const n = [0.487, 0.529, 0.629];
  for (let i = 0; i < 4; i++) {
    const at = vertexStart + i * stride + normalOffset;
    assert.equal(file.readFloatLE(at + 8), 1, "fixture normal layout");
    n.forEach((v, k) => file.writeFloatLE(v, at + k * 4));
  }
  return file;
};

test("matte preview: exact default/reset pixels, visible specular reduction, alpha and state parity", {timeout: 240000}, async t => {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "matte-preview-"));
  const fixtures = {
    "11111111.g1m": specularG1M(),
    "22222222.g1t": tex(checker()),
    "33333333.g1t": tex(alphaCutout()),
    "44444444.g1t": tex(alphaBlend()),
  };
  const server = createServer(async (req, res) => {
    const name = new URL(req.url, "http://127.0.0.1").pathname.slice(1) || "index.html";
    if (req.method !== "GET" || !browserAssets.has(name)) { res.writeHead(404).end(); return; }
    try {
      const bytes = await readBrowserAsset(name, import.meta.url);
      res.writeHead(200, {"Content-Type": browserAssets.get(name), "Cache-Control": "no-store"}).end(bytes);
    } catch { res.writeHead(500).end(); }
  });
  let launched, cdp;
  t.after(async () => {
    if (cdp) { try { await cdp.call("Browser.close"); } catch {} cdp.close(); }
    if (launched?.browser.exitCode === null && launched.browser.signalCode === null) launched.browser.kill();
    if (launched) await Promise.race([launched.exited, new Promise(r => setTimeout(r, 3000))]);
    server.closeAllConnections(); await new Promise(r => server.close(r));
    const actual = await realpath(profile), parent = await realpath(os.tmpdir());
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("matte-preview-")) throw Error("Unexpected profile path");
    await rm(actual, {recursive: true, force: true, maxRetries: 6, retryDelay: 200});
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  launched = await launchChromium(executable, profile);
  cdp = await connectCDP(launched.endpoint);
  const {targetId} = await cdp.call("Target.createTarget", {url: "about:blank"});
  const {sessionId} = await cdp.call("Target.attachToTarget", {targetId, flatten: true});
  const send = (method, params = {}) => cdp.call(method, params, sessionId);
  const evaluate = async expression => {
    const r = await send("Runtime.evaluate", {expression, returnByValue: true, awaitPromise: true});
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const wait = (expression, label) => waitFor(() => evaluate(expression), label, 30000);
  const shot = async name => {
    const {data} = await send("Page.captureScreenshot", {format: "png"});
    assert.ok(data, "browser returned screenshot bytes");
    if (process.env.MATTE_EVIDENCE_DIR) {
      await mkdir(process.env.MATTE_EVIDENCE_DIR, {recursive: true});
      await writeFile(path.join(process.env.MATTE_EVIDENCE_DIR, name + ".png"), Buffer.from(data, "base64"));
    }
    return data;
  };
  // Decode the real browser screenshot inside the page and sample the model
  // canvas. Zero dependency on WebGL preserveDrawingBuffer.
  const sample = async data => evaluate(`(async () => {
    const image = new Image(); image.src = "data:image/png;base64,${data}"; await image.decode();
    const c = document.createElement("canvas"); c.width = image.width; c.height = image.height;
    const ctx = c.getContext("2d"); ctx.drawImage(image, 0, 0);
    const r = document.querySelector("#model-canvas").getBoundingClientRect();
    const px = (x, y) => [...ctx.getImageData(Math.round(r.x + r.width * x), Math.round(r.y + r.height * y), 1, 1).data].slice(0, 3);
    let total = 0, count = 0;
    for (let y = 0.34; y <= 0.66; y += 0.04) for (let x = 0.34; x <= 0.66; x += 0.04) {
      const p = px(x, y); total += (p[0] + p[1] + p[2]) / 3; count++;
    }
    return {mean: Math.round(total / count * 100) / 100, p42: px(.42, .35), p58: px(.58, .35),
      p50: px(.5, .5), p40: px(.40, .50), p58m: px(.58, .50), p25: px(.25, .5), bg: px(.05, .5)};
  })()`);
  const setPopover = async open => evaluate(`(() => {
    const p=document.querySelector("#lighting-popover");
    if (p.hidden === ${open}) document.querySelector("#lighting-popover-toggle").click();
    if (${open}) p.scrollTop = p.scrollHeight;
    return !p.hidden;
  })()`);
  const capture = async name => {
    await setPopover(false);
    await new Promise(r => setTimeout(r, 220));
    return sample(await shot(name));
  };
  const assignSurface = async name => {
    const value = await evaluate(`(() => {
      const s=document.querySelector("#surface");
      const opt=[...s.options].find(o=>o.textContent.includes(${JSON.stringify(name)}));
      if(!opt)return "missing:"+[...s.options].map(o=>o.textContent).join("|");
      s.value=opt.value;s.dispatchEvent(new Event("change"));return s.value;
    })()`);
    assert.ok(!String(value).startsWith("missing:"), "surface option for " + name + ": " + value);
    return value;
  };
  const upload = async entries => evaluate(`(() => {
    const dt = new DataTransfer();
    for (const [name, b64] of ${JSON.stringify(Object.entries(entries).map(([n, b]) => [n, b.toString("base64")]))}) {
      const f = new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], name, {lastModified: 1700000000000});
      dt.items.add(f);
    }
    const input = document.querySelector("#file-input"); input.files = dt.files;
    input.dispatchEvent(new Event("change")); return true;
  })()`);

  await send("Emulation.setDeviceMetricsOverride", {width: 1440, height: 900, deviceScaleFactor: 1, mobile: false});
  await send("Page.navigate", {url: "http://127.0.0.1:" + server.address().port + "/"});
  await wait('!!document.querySelector("#matte-preview") && !document.querySelector("#folder-remember")?.disabled', "viewer ready");
  await evaluate('document.querySelector("#lighting-popover-toggle").click();true');
  const hierarchy = await evaluate(`(() => ({
    duplicateSelect: !!document.querySelector("#lighting-preset"),
    gloss: document.querySelector("#gloss-intensity").value,
    matte: document.querySelector("#matte-preview").getAttribute("aria-pressed"),
    quick: document.querySelectorAll(".intensity-steps button").length,
    presets: document.querySelectorAll(".lighting-presets button[aria-pressed]").length,
    labels: [document.querySelector("#quick-intensity-label").textContent, document.querySelector("#studio-preset-label").textContent]
  }))()`);
  assert.equal(hierarchy.duplicateSelect, false, "duplicate studio preset select consolidated");
  assert.equal(hierarchy.gloss, "100"); assert.equal(hierarchy.matte, "false");
  assert.equal(hierarchy.quick, 3); assert.equal(hierarchy.presets, 5);
  assert.match(hierarchy.labels[0], /key intensity/i);
  // Round-2 approved copy: the preset label is simply "Preset" (blueprint lighting()).
  assert.equal(hierarchy.labels[1], "Preset");

  // Exact demo default/reset parity.
  await evaluate('document.querySelector("#try-sample").click();true');
  await wait('document.querySelector("#asset-title")?.textContent === "Procedural gate"', "demo model");
  const demoDefault = await capture("01-demo-default");
  await evaluate('(() => { document.querySelector("[data-lighting-preset=\\"warm\\"]").click(); document.querySelector("#matte-preview").click(); document.querySelector("#light-reset").click(); return true; })()');
  const demoReset = await capture("02-demo-reset");
  assert.deepEqual(demoReset, demoDefault, "exact demo default/reset pixels");

  // Lighting hierarchy: quick intensity and studio preset are distinct state;
  // layout preset cards cannot hijack lighting state.
  await evaluate('(() => { document.querySelector("[data-light-intensity=\\"1.5\\"]").click(); return true; })()');
  const bright = await evaluate('(() => ({intensity:document.querySelector("#light-intensity").value, preset:document.querySelector(".lighting-presets button[aria-pressed=\\"true\\"]").dataset.lightingPreset}))()');
  assert.equal(bright.intensity, "150"); assert.equal(bright.preset, "neutral-studio");
  await evaluate('(() => { document.querySelector("[data-lighting-preset=\\"warm\\"]").click(); return true; })()');
  const warm = await evaluate('(() => ({intensity:document.querySelector("#light-intensity").value, preset:document.querySelector(".lighting-presets button[aria-pressed=\\"true\\"]").dataset.lightingPreset, fill:document.querySelector("#light-fill").value, rim:document.querySelector("#light-rim").value, ambient:document.querySelector("#light-ambient").value, light:JSON.parse(localStorage.getItem("eigetsu-preview-light"))}))()');
  assert.equal(warm.intensity, "150", "studio preset does not change key intensity");
  assert.equal(warm.preset, "warm"); assert.equal(warm.fill, "30"); assert.equal(warm.rim, "20"); assert.equal(warm.ambient, "110");
  assert.equal(warm.light.preset, "warm");
  await capture("03-warm-bright");
  await evaluate('(() => { const card=document.querySelector(\'label.preset-card[data-preset="balanced"] input\'); card.click(); return true; })()');
  assert.equal(await evaluate('document.querySelector(".lighting-presets button[aria-pressed=\\"true\\"]").dataset.lightingPreset'), "warm", "layout preset does not reset lighting");
  await evaluate('document.querySelector("#light-reset").click();true');
  assert.equal(await evaluate('JSON.parse(localStorage.getItem("eigetsu-preview-light")||"null")'), null);
  assert.equal(await evaluate('localStorage.getItem("eigetsu-preview-gloss")'), null);

  // Synthetic textured non-demo model through the real folder-input path.
  await upload(fixtures);
  await wait('document.querySelectorAll("#library-list .asset-row").length===6', "synthetic session files");
  await evaluate('[...document.querySelectorAll("#library-list .asset-row")].find(b=>b.textContent.includes("11111111.g1m")).click();true');
  await wait('document.querySelector("#asset-title")?.textContent==="11111111.g1m"', "textured G1M");
  await assignSurface("22222222.g1t");
  const modelDefault = await capture("04-gloss-checker");
  await evaluate('document.querySelector("#light-reset").click();true');
  const modelReset = await capture("05-reset-checker");
  assert.deepEqual(modelReset, modelDefault, "exact non-demo textured default/reset pixels");

  await evaluate('document.querySelector("#matte-preview").click();true');
  const modelMatte = await capture("06-matte-checker");
  assert.ok(modelDefault.mean - modelMatte.mean > 5, "matte visibly reduces generic specular " + JSON.stringify({modelDefault, modelMatte}));
  assert.deepEqual(modelMatte.bg, modelDefault.bg, "background unchanged");
  const channelDelta = Math.max(...[0,1,2].map(i => Math.abs(modelMatte.p50[i] - modelDefault.p50[i])));
  assert.ok(channelDelta > 5, "model center pixel reduced " + channelDelta);
  // Distinct texture colors remain visible under matte.
  assert.ok(Math.max(...[0,1,2].map(i => Math.abs(modelMatte.p42[i] - modelMatte.p58[i]))) > 20,
    "distinct texture colors preserved under matte " + JSON.stringify(modelMatte));

  await evaluate('(() => { const g=document.querySelector("#gloss-intensity"); g.value="50"; g.dispatchEvent(new Event("input")); return true; })()');
  const modelHalf = await capture("07-gloss-50");
  assert.equal(await evaluate('document.querySelector("#matte-preview").getAttribute("aria-pressed")'), "false");
  assert.ok(modelMatte.mean < modelHalf.mean && modelHalf.mean < modelDefault.mean,
    "gloss slider is monotonic " + JSON.stringify({modelMatte:modelMatte.mean, modelHalf:modelHalf.mean, modelDefault:modelDefault.mean}));

  // Unlit behavior and texture preview are independent of matte.
  await evaluate('document.querySelector("[data-lighting-preset=\\"unlit\\"]").click();true');
  const unlitGloss = await capture("08-unlit-gloss");
  await evaluate('document.querySelector("#matte-preview").click();true');
  const unlitMatte = await capture("09-unlit-matte");
  assert.deepEqual(unlitMatte, unlitGloss, "matte does not alter unlit/texture inspection");
  await evaluate('document.querySelector("#light-reset").click();true');

  // Alpha cutout and blend semantics stay intact with matte enabled.
  await assignSurface("33333333.g1t");
  const cutoutGloss = await capture("10-cutout-gloss");
  await evaluate('document.querySelector("#matte-preview").click();true');
  const cutoutMatte = await capture("11-cutout-matte");
  assert.deepEqual(cutoutMatte.bg, cutoutGloss.bg, "alpha cutout background unchanged");
  assert.ok(cutoutGloss.p40.every((v, i) => Math.abs(v - cutoutGloss.bg[i]) < 6), "alpha=0 cutout region shows background " + JSON.stringify(cutoutGloss));
  assert.ok(cutoutGloss.p58m.some((v, i) => Math.abs(v - cutoutGloss.bg[i]) > 10), "opaque cutout region shows texture " + JSON.stringify(cutoutGloss));
  assert.ok(cutoutMatte.p40.every((v, i) => Math.abs(v - cutoutMatte.bg[i]) < 6), "cutout preserved under matte");
  await assignSurface("44444444.g1t");
  const blendMatte = await capture("12-blend-matte");
  assert.ok(blendMatte.p50.some((v, i) => Math.abs(v - blendMatte.bg[i]) > 5), "semi-transparent blend still composites over background");
  t.diagnostic("Matte pixel proof " + JSON.stringify({demoDefault:demoDefault.mean, demoReset:demoReset.mean,
    modelDefault:modelDefault.mean, modelReset:modelReset.mean, modelMatte:modelMatte.mean,
    modelHalf:modelHalf.mean, glossCenter:modelDefault.p50, matteCenter:modelMatte.p50,
    matteQuadrants:[modelMatte.p42, modelMatte.p58], unlitGloss:unlitGloss.mean, unlitMatte:unlitMatte.mean,
    cutoutGloss:cutoutGloss.mean, cutoutMatte:cutoutMatte.mean, blendMatte:blendMatte.mean}));
  await evaluate('document.querySelector("#light-reset").click();true');

  // Persistence and reversible saved settings across reload.
  await evaluate(`(() => {
    const n=document.querySelector("#light-direction-number"); n.value="-30"; n.dispatchEvent(new Event("input",{bubbles:true}));
    document.querySelector('[data-lighting-preset="cool"]').click();
    const g=document.querySelector("#gloss-intensity"); g.value="35"; g.dispatchEvent(new Event("input"));
    return true;
  })()`);
  await send("Page.reload");
  await wait('!!document.querySelector("#matte-preview") && !document.querySelector("#folder-remember")?.disabled', "reloaded viewer");
  await evaluate('document.querySelector("#lighting-popover-toggle").click();true');
  const restored = await evaluate('(() => ({dir:document.querySelector("#light-direction-number").value, preset:document.querySelector(".lighting-presets button[aria-pressed=\\"true\\"]").dataset.lightingPreset, gloss:document.querySelector("#gloss-intensity").value, fill:document.querySelector("#light-fill").value, savedGloss:localStorage.getItem("eigetsu-preview-gloss")}))()');
  assert.equal(restored.dir, "-30"); assert.equal(restored.preset, "cool");
  assert.equal(restored.gloss, "35"); assert.equal(restored.fill, "35"); assert.equal(restored.savedGloss, "0.35");
  await evaluate('document.querySelector("#light-reset").click();true');
  assert.equal(await evaluate('document.querySelector("#gloss-intensity").value'), "100");
  assert.equal(await evaluate('document.querySelector("#matte-preview").getAttribute("aria-pressed")'), "false");
  assert.equal(await evaluate('localStorage.getItem("eigetsu-preview-gloss")'), null);

  // Keyboard operation and narrow viewport fit.
  await evaluate('(() => { const d=document.querySelector("#light-dial"); d.focus(); d.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowRight",bubbles:true})); return true; })()');
  assert.equal(await evaluate('document.querySelector("#light-direction-number").value'), "55.7");
  await evaluate('(() => { const m=document.querySelector("#matte-preview"); m.focus(); m.click(); return true; })()');
  assert.equal(await evaluate('document.querySelector("#matte-preview").getAttribute("aria-pressed")'), "true");
  await setPopover(true);
  await shot("13-desktop-matte-controls");
  await send("Emulation.setDeviceMetricsOverride", {width: 390, height: 844, deviceScaleFactor: 1, mobile: true});
  await evaluate('[...document.querySelectorAll("#library-list .asset-row")].find(b=>b.textContent.includes("Procedural gate")).click();true');
  await wait('document.querySelector(".workspace").dataset.mobilePanel==="preview"', "narrow preview panel");
  await setPopover(true);
  const narrow = await evaluate(`(() => {
    const p=document.querySelector("#lighting-popover").getBoundingClientRect();
    const m=document.querySelector("#matte-preview").getBoundingClientRect();
    const g=document.querySelector("#gloss-intensity").getBoundingClientRect();
    return {overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth,
      popoverWidth:p.width, matteWidth:m.width, glossWidth:g.width,
      matteInside:m.left>=p.left&&m.right<=p.right&&m.top>=p.top&&m.bottom<=p.bottom,
      glossInside:g.left>=p.left&&g.right<=p.right};
  })()`);
  assert.equal(narrow.overflow, false, JSON.stringify(narrow));
  assert.ok(narrow.popoverWidth>100 && narrow.matteWidth>100 && narrow.glossWidth>100, JSON.stringify(narrow));
  assert.equal(narrow.matteInside, true, JSON.stringify(narrow));
  assert.equal(narrow.glossInside, true, JSON.stringify(narrow));
  await shot("14-narrow-matte");
});
// Served published website entry point: landing page -> /viewer/ generated copy.
test("published viewer entry point preserves default/reset and matte reduction", {timeout: 180000}, async t => {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "matte-entry-"));
  const siteRoot = fileURLToPath(new URL("../../../website/", import.meta.url));
  const mime = {".html":"text/html; charset=utf-8", ".js":"text/javascript; charset=utf-8",
    ".css":"text/css; charset=utf-8", ".zip":"application/zip", ".txt":"text/plain; charset=utf-8",
    ".ttf":"font/ttf", ".svg":"image/svg+xml"};
  const server = createServer(async (req, res) => {
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname); }
    catch { res.writeHead(400).end(); return; }
    if (req.method !== "GET") { res.writeHead(405).end(); return; }
    const rel = pathname.replace(/^\/+/, "") || "index.html";
    const resolved = path.resolve(siteRoot, rel);
    const file = rel.endsWith("/") ? path.join(resolved, "index.html") : resolved;
    if (!file.startsWith(path.resolve(siteRoot) + path.sep)) { res.writeHead(403).end(); return; }
    try {
      const data = await readFile(file);
      res.writeHead(200, {"Content-Type": mime[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store"}).end(data);
    } catch { res.writeHead(404).end(); }
  });
  let launched, cdp;
  t.after(async () => {
    if (cdp) { try { await cdp.call("Browser.close"); } catch {} cdp.close(); }
    if (launched?.browser.exitCode === null && launched.browser.signalCode === null) launched.browser.kill();
    if (launched) await Promise.race([launched.exited, new Promise(r => setTimeout(r, 3000))]);
    server.closeAllConnections(); await new Promise(r => server.close(r));
    const actual = await realpath(profile), parent = await realpath(os.tmpdir());
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("matte-entry-")) throw Error("Unexpected profile path");
    await rm(actual, {recursive: true, force: true, maxRetries: 6, retryDelay: 200});
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  launched = await launchChromium(executable, profile);
  cdp = await connectCDP(launched.endpoint);
  const {targetId} = await cdp.call("Target.createTarget", {url: "about:blank"});
  const {sessionId} = await cdp.call("Target.attachToTarget", {targetId, flatten: true});
  const send = (method, params = {}) => cdp.call(method, params, sessionId);
  const evaluate = async expression => {
    const r = await send("Runtime.evaluate", {expression, returnByValue: true, awaitPromise: true});
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const wait = (expression, label) => waitFor(() => evaluate(expression), label, 30000);
  await send("Emulation.setDeviceMetricsOverride", {width: 1440, height: 900, deviceScaleFactor: 1, mobile: false});
  await send("Page.navigate", {url: "http://127.0.0.1:" + server.address().port + "/"});
  await wait(`!!document.querySelector('a[href="./viewer/"]')`, "landing page");
  await evaluate(`document.querySelector('a[href="./viewer/"]').click();true`);
  try {
    await   await wait('!!document.querySelector("#matte-preview") && !document.querySelector("#folder-remember")?.disabled', "published viewer");
  } catch (error) {
    throw Error("published viewer failed: " + JSON.stringify(await evaluate(`({url:location.href,ready:document.readyState,matte:!!document.querySelector("#matte-preview"),rememberDisabled:document.querySelector("#folder-remember")?.disabled,body:document.body.textContent.slice(0,160)})`)) + " " + error.message);
  }
  assert.match(await evaluate("location.pathname"), /\/viewer\/?$/);
  const entries = [["11111111.g1m", specularG1M().toString("base64")], ["22222222.g1t", tex(checker()).toString("base64")]];
  await evaluate(`(() => {
    const dt = new DataTransfer();
    for (const [name, b64] of ${JSON.stringify(entries)}) {
      dt.items.add(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], name, {lastModified: 1700000000000}));
    }
    const input = document.querySelector("#file-input"); input.files = dt.files;
    input.dispatchEvent(new Event("change")); return true;
  })()`);
  await wait('document.querySelectorAll("#library-list .asset-row").length===4', "published synthetic files");
  await evaluate('[...document.querySelectorAll("#library-list .asset-row")].find(b=>b.textContent.includes("11111111.g1m")).click();true');
  await wait('document.querySelector("#asset-title")?.textContent==="11111111.g1m"', "published model");
  const assigned = await evaluate(`(() => {
    const s=document.querySelector("#surface"),opt=[...s.options].find(o=>o.textContent.includes("22222222.g1t"));
    s.value=opt.value;s.dispatchEvent(new Event("change"));return s.value;
  })()`);
  assert.ok(assigned, "surface assigned on published viewer");
  const mean = async () => {
    await new Promise(r => setTimeout(r, 220));
    const {data} = await send("Page.captureScreenshot", {format: "png"});
    if (process.env.MATTE_EVIDENCE_DIR) {
      await mkdir(process.env.MATTE_EVIDENCE_DIR, {recursive: true});
      await writeFile(path.join(process.env.MATTE_EVIDENCE_DIR, "15-entry-" + (await evaluate('document.querySelector("#gloss-intensity").value')) + ".png"), Buffer.from(data, "base64"));
    }
    return evaluate(`(async () => {
      const image=new Image();image.src="data:image/png;base64,${data}";await image.decode();
      const c=document.createElement("canvas");c.width=image.width;c.height=image.height;
      const ctx=c.getContext("2d");ctx.drawImage(image,0,0);
      const r=document.querySelector("#model-canvas").getBoundingClientRect();
      let total=0,count=0;
      for(let y=.34;y<=.66;y+=.04)for(let x=.34;x<=.66;x+=.04){
        const p=[...ctx.getImageData(Math.round(r.x+r.width*x),Math.round(r.y+r.height*y),1,1).data];
        total+=(p[0]+p[1]+p[2])/3;count++;
      }
      return Math.round(total/count*100)/100;
    })()`);
  };
  const glossMean = await mean();
  await evaluate('document.querySelector("#lighting-popover-toggle").click();document.querySelector("#matte-preview").click();document.querySelector("#lighting-popover .popover-close").click();true');
  const matteMean = await mean();
  assert.ok(glossMean - matteMean > 5, "published matte reduction " + JSON.stringify({glossMean, matteMean}));
  await evaluate('document.querySelector("#lighting-popover-toggle").click();document.querySelector("#light-reset").click();document.querySelector("#lighting-popover .popover-close").click();true');
  const resetMean = await mean();
  assert.equal(resetMean, glossMean, "published default/reset pixel parity");
});
