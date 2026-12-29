// SPDX-License-Identifier: GPL-3.0-only
// Synthetic browser test for model-preview lighting controls: change/reset,
// default look, model-only scope, and narrow-layout fit.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp, readFile, realpath, rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {browserAssets} from "../tools/modules.mjs";

test("preview lighting controls change/reset and fit narrow layout", {timeout:180000}, async t => {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "preview-lighting-"));
  const server = createServer(async (req, res) => {
    const name = new URL(req.url, "http://127.0.0.1").pathname.slice(1) || "index.html";
    if (req.method !== "GET" || !browserAssets.has(name)) { res.writeHead(404).end(); return; }
    try {
      let bytes;
      if (name.startsWith("fonts/") || name.startsWith("shared/")) {
        try { bytes = await readFile(new URL("../" + name, import.meta.url)); }
        catch (error) { if (error.code !== "ENOENT") throw error; bytes = await readFile(new URL("../../../website/" + name, import.meta.url)); }
      } else bytes = await readFile(new URL("../src/" + name, import.meta.url));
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
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("preview-lighting-")) throw Error("Unexpected profile path");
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

  await send("Page.navigate", {url: "http://127.0.0.1:" + server.address().port + "/"});
  await wait("!!document.querySelector('#light-dial') && !document.querySelector('#folder-remember')?.disabled", "viewer ready");
  await evaluate("document.querySelector('#try-sample')?.click();true");
  await wait("document.querySelector('#asset-title')?.textContent === 'Procedural gate'", "sample model loaded");

  const popup = await evaluate(`(() => { document.querySelector('#background-popover-toggle').click(); document.querySelector('#lighting-popover-toggle').click(); return {backgroundClosed:document.querySelector('#background-popover').hidden,lightOpen:!document.querySelector('#lighting-popover').hidden,expanded:document.querySelector('#lighting-popover-toggle').getAttribute('aria-expanded'),controlsVisible:document.querySelector('#light-dial').getBoundingClientRect().width>0}; })()`);
  assert.equal(popup.backgroundClosed, true); assert.equal(popup.lightOpen, true); assert.equal(popup.expanded, "true"); assert.equal(popup.controlsVisible, true);

  await evaluate(`(() => { const n=document.querySelector('#light-direction-number'); n.value='-45'; n.dispatchEvent(new Event('input',{bubbles:true})); document.querySelector('[data-light-intensity="1.5"]').click(); return true; })()`);
  const changed = await evaluate(`(() => ({dir:document.querySelector('#light-direction-number').value,intensity:document.querySelector('#light-intensity').value,light:JSON.parse(localStorage.getItem('eigetsu-preview-light'))}))()`);
  assert.equal(changed.dir, "-45"); assert.equal(changed.intensity, "150"); assert.equal(changed.light.yawDeg, -45); assert.equal(changed.light.intensity, 1.5);

  await evaluate(`(() => { const d=document.querySelector('#light-dial'); d.focus(); d.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true})); document.querySelector('[data-background-choice="dark"]').click(); return true; })()`);
  const keyboardAndPreset = await evaluate(`(() => ({dir:document.querySelector('#light-direction-number').value,bg:document.querySelector('#viewport').dataset.background,preset:document.querySelector('[data-background-choice="dark"]').getAttribute('aria-pressed')}))()`);
  assert.equal(keyboardAndPreset.dir, "-40"); assert.equal(keyboardAndPreset.bg, "dark"); assert.equal(keyboardAndPreset.preset, "true");
  await evaluate(`document.querySelector('[data-background-choice="light"]').click()`);
  assert.equal(await evaluate("document.querySelector('#viewport').dataset.background"), "light");
  for(const mode of ["dark","mid","light"]){
    const preset=await evaluate(`(()=>{const button=document.querySelector('[data-background-choice="${mode}"]');button.click();const bg=getComputedStyle(document.querySelector("#viewport")).backgroundColor, swatch=getComputedStyle(button.querySelector("span")).backgroundColor, hex=document.querySelector("#viewport-custom-hex").value;return {bg,swatch,hex};})()`);
    assert.equal(preset.swatch,preset.bg,mode+" swatch matches viewport");
    assert.equal(preset.hex,"#"+preset.bg.match(/\d+/g).slice(0,3).map(n=>Number(n).toString(16).padStart(2,"0")).join("").toUpperCase(),mode+" HEX matches viewport");
  }

  await evaluate(`(() => { document.querySelector('#viewport-custom-hex').value='#123456'; document.querySelector('#viewport-custom-hex').dispatchEvent(new Event('change',{bubbles:true})); return true; })()`);
  const custom = await evaluate(`(() => ({bg:document.querySelector('#viewport').dataset.background,css:document.querySelector('#viewport').style.getPropertyValue('--viewport-custom-background'),rendered:getComputedStyle(document.querySelector('#viewport')).backgroundColor,hex:document.querySelector('#viewport-custom-hex').value,red:document.querySelector('#viewport-custom-r').value}))()`);
  assert.equal(custom.bg, "custom"); assert.equal(custom.css, "#123456"); assert.equal(custom.rendered, "rgb(18, 52, 86)"); assert.equal(custom.hex, "#123456"); assert.equal(custom.red, "18");

  await evaluate(`(() => { const hex=document.querySelector('#viewport-custom-hex');hex.value='nope';hex.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('#viewport-background-reset').click();document.querySelector('#light-reset').click();return true; })()`);
  const reset = await evaluate(`(() => ({bg:document.querySelector('#viewport').dataset.background,dir:document.querySelector('#light-direction-number').value,intensity:document.querySelector('#light-intensity').value,invalid:document.querySelector('#viewport-custom-hex').getAttribute('aria-invalid')}))()`);
  assert.equal(reset.bg, "mid"); assert.equal(reset.dir, "50.7"); assert.equal(reset.intensity, "100");assert.equal(reset.invalid,null);

  await evaluate(`(() => { if(document.querySelector('#lighting-popover').hidden)document.querySelector('#lighting-popover-toggle').click(); document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); return true; })()`);
  const escape = await evaluate(`(() => ({closed:document.querySelector('#lighting-popover').hidden,focused:document.activeElement.id}))()`);
  assert.equal(escape.closed, true); assert.equal(escape.focused, "lighting-popover-toggle");

  await send("Emulation.setDeviceMetricsOverride", {width: 390, height: 844, deviceScaleFactor: 1, mobile: true});
  const narrow = await evaluate(`(() => { const v=document.querySelector('#viewport').getBoundingClientRect(); const b=document.querySelector('#background-popover-toggle').getBoundingClientRect(); return {viewportWidth:document.documentElement.clientWidth,viewportRight:v.right,buttonRight:b.right,overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth}; })()`);
  assert.equal(narrow.viewportWidth, 390); assert.equal(narrow.overflow, false, JSON.stringify(narrow)); assert.ok(narrow.buttonRight<=narrow.viewportRight+1,JSON.stringify(narrow));
});
