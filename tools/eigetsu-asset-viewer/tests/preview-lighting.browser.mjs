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
  await wait("!!document.querySelector('#light-direction') && !document.querySelector('#folder-remember')?.disabled", "viewer ready");

  // Load the synthetic sample so the model preview/controls are active.
  await evaluate("document.querySelector('#try-sample')?.click();true");
  await wait("document.querySelector('#asset-title')?.textContent === 'Procedural gate'", "sample model loaded");

  // Default look.
  const defaults = await evaluate(`(() => ({
    dir: document.querySelector('#light-direction').value,
    intensity: document.querySelector('#light-intensity').value,
    dirText: document.querySelector('#light-direction-value').textContent,
    intensityText: document.querySelector('#light-intensity-value').textContent,
    resetText: document.querySelector('#light-reset').textContent,
    resetLabel: document.querySelector('#light-reset').getAttribute('aria-label'),
    dirLabel: document.querySelector('label[for="light-direction"]')?.textContent.trim(),
    intensityLabel: document.querySelector('label[for="light-intensity"]')?.textContent.trim(),
    controlsVisible: getComputedStyle(document.querySelector('#preview-lighting-controls')).display !== 'none',
    modelControlsVisible: getComputedStyle(document.querySelector('#model-controls')).display !== 'none',
  }))()`);
  assert.equal(defaults.dir, "50.7");
  assert.equal(defaults.intensity, "100");
  assert.equal(defaults.dirText, "50.7°");
  assert.equal(defaults.intensityText, "100%");
  assert.match(defaults.resetText, /Reset lighting/);
  assert.match(defaults.resetLabel, /Reset preview lighting to default/);
  assert.match(defaults.dirLabel, /Direction/);
  assert.match(defaults.intensityLabel, /Intensity/);
  assert.equal(defaults.controlsVisible, true);
  assert.equal(defaults.modelControlsVisible, true);

  // Model-only scope: controls live in #model-controls, not in stage-placement.
  const scope = await evaluate(`(() => {
    const dir = document.querySelector('#light-direction');
    const stage = document.querySelector('#stage-placement');
    const modelControls = document.querySelector('#model-controls');
    return {
      inModelControls: !!modelControls?.contains(dir),
      inStage: !!stage?.contains(dir),
      modelControlsId: dir.closest('#model-controls')?.id ?? null,
    };
  })()`);
  assert.equal(scope.inModelControls, true);
  assert.equal(scope.inStage, false);
  assert.equal(scope.modelControlsId, "model-controls");

  // Change: update direction and intensity via real input events.
  const changed = await evaluate(`(() => {
    const dir = document.querySelector('#light-direction');
    const intensity = document.querySelector('#light-intensity');
    dir.value = '-45';
    dir.dispatchEvent(new Event('input', {bubbles:true}));
    intensity.value = '25';
    intensity.dispatchEvent(new Event('input', {bubbles:true}));
    return {
      dir: dir.value,
      intensity: intensity.value,
      dirText: document.querySelector('#light-direction-value').textContent,
      intensityText: document.querySelector('#light-intensity-value').textContent,
    };
  })()`);
  assert.equal(changed.dir, "-45");
  assert.equal(changed.intensity, "25");
  assert.equal(changed.dirText, "-45°");
  assert.equal(changed.intensityText, "25%");

  // Change again to confirm not stale.
  const changed2 = await evaluate(`(() => {
    const dir = document.querySelector('#light-direction');
    dir.value = '120';
    dir.dispatchEvent(new Event('input', {bubbles:true}));
    return {
      dir: dir.value,
      dirText: document.querySelector('#light-direction-value').textContent,
      intensity: document.querySelector('#light-intensity').value,
      intensityText: document.querySelector('#light-intensity-value').textContent,
    };
  })()`);
  assert.equal(changed2.dir, "120");
  assert.equal(changed2.dirText, "120°");
  assert.equal(changed2.intensity, "25", "intensity unchanged by direction-only edit");
  assert.equal(changed2.intensityText, "25%");

  // Reset restores defaults.
  await evaluate(`(() => { document.querySelector('#light-reset').click(); return true; })()`);
  const reset = await evaluate(`(() => ({
    dir: document.querySelector('#light-direction').value,
    intensity: document.querySelector('#light-intensity').value,
    dirText: document.querySelector('#light-direction-value').textContent,
    intensityText: document.querySelector('#light-intensity-value').textContent,
  }))()`);
  assert.equal(reset.dir, "50.7");
  assert.equal(reset.intensity, "100");
  assert.equal(reset.dirText, "50.7°");
  assert.equal(reset.intensityText, "100%");

  // Narrow layout: controls fit without horizontal overflow.
  // Use a narrow desktop width where the inspector remains visible.
  await send("Emulation.setDeviceMetricsOverride", {width: 980, height: 900, deviceScaleFactor: 1, mobile: false});
  await evaluate(`(() => { window.dispatchEvent(new Event('resize')); return true; })()`);
  await evaluate(`(() => {
    const tab = document.querySelector('#inspector-tab-model');
    if (tab) tab.click();
    document.querySelector('#preview-lighting-controls')?.scrollIntoView({block:'center'});
    return true;
  })()`);
  await wait("(() => { const r = document.querySelector('#light-direction').getBoundingClientRect(); return r.width > 30; })()", "narrow layout controls visible");
  const layout = await evaluate(`(() => {
    const controls = document.querySelector('#preview-lighting-controls');
    const dir = document.querySelector('#light-direction');
    const intensity = document.querySelector('#light-intensity');
    const resetBtn = document.querySelector('#light-reset');
    const panel = document.querySelector('#model-controls') || controls.parentElement;
    const cRect = controls.getBoundingClientRect();
    const pRect = panel.getBoundingClientRect();
    const dirRect = dir.getBoundingClientRect();
    const intRect = intensity.getBoundingClientRect();
    const resetRect = resetBtn.getBoundingClientRect();
    const viewportWidth = document.documentElement.clientWidth;
    return {
      viewportWidth,
      controlsWidth: cRect.width,
      controlsRight: cRect.right,
      panelRight: pRect.right,
      dirWidth: dirRect.width,
      intWidth: intRect.width,
      dirHeight: dirRect.height,
      resetVisible: resetRect.width > 0 && resetRect.height > 0,
      noPageOverflow: document.documentElement.scrollWidth <= viewportWidth + 2,
      withinPanel: cRect.right <= pRect.right + 2,
      controlsVisible: getComputedStyle(controls).display !== 'none',
    };
  })()`);
  assert.equal(layout.viewportWidth, 980);
  assert.equal(layout.controlsVisible, true);
  assert.ok(layout.dirWidth > 30, "direction slider has usable width at narrow layout: " + JSON.stringify(layout));
  assert.ok(layout.intWidth > 30, "intensity slider has usable width at narrow layout: " + JSON.stringify(layout));
  assert.ok(layout.dirHeight > 0, "direction slider visible");
  assert.equal(layout.resetVisible, true);
  assert.equal(layout.noPageOverflow, true, "no horizontal page overflow at 980px: " + JSON.stringify(layout));
  assert.equal(layout.withinPanel, true, "lighting controls stay within model-controls panel: " + JSON.stringify(layout));
});
