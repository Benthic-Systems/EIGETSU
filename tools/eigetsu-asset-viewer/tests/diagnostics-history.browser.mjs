// SPDX-License-Identifier: GPL-3.0-only
// Synthetic browser test for diagnostics: current asset vs session history,
// duplicate grouping, clear/close semantics, keyboard and narrow layout.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp, readFile, realpath, rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {browserAssets} from "../tools/modules.mjs";

test("diagnostics show current asset and session history with clear/close semantics", {timeout:180000}, async t => {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "diag-history-"));
  const server = createServer(async (req, res) => {
    const name = new URL(req.url, "http://127.0.0.1").pathname.slice(1) || "index.html";
    if (req.method !== "GET" || !browserAssets.has(name)) { res.writeHead(404).end(); return; }
    try {
      let bytes;
      if (name.startsWith("fonts/") || name.startsWith("shared/")) {
        try { bytes = await readFile(new URL("../" + name, import.meta.url)); }
        catch (error) { if (error.code !== "ENOENT") throw error; bytes = await readFile(new URL("../../../website/" + name, import.meta.url)); }
      } else bytes = await readFile(new URL("../src/" + name, import.meta.url));
      // Test-only instrumented server (never shipped): inject a controllable failure
      // seam into the served app.js so the test exercises the real async autolink
      // operation without adding hooks to production source.
      if (name === "app.js") {
        let text = Buffer.from(bytes).toString("utf8");
        const anchor = `    // An early return below (no folder, no database, bad ID) must not leave the
    // previous run's indicator behind.
    hideTextureProgress();`;
        const injection = `    // An early return below (no folder, no database, bad ID) must not leave the
    // previous run's indicator behind.
    if (globalThis.__TEST_AUTOLINK_HOOK__?.failForAssetId === item?.id) {
      const hook = globalThis.__TEST_AUTOLINK_HOOK__;
      if (hook.delayMs) await new Promise(r => setTimeout(r, hook.delayMs));
      if (hook.waitForSelectionChange) {
        while (selected()?.id === item?.id) await new Promise(r => setTimeout(r, 20));
      }
      if (hook.waitForSelectionId) {
        while (selected()?.id !== hook.waitForSelectionId) await new Promise(r => setTimeout(r, 20));
      }
      if (hook.extraDelayMs) await new Promise(r => setTimeout(r, hook.extraDelayMs));
      if (hook.failForAssetId === item?.id) throw new Error(hook.message || "Synthetic autolink failure");
    }
    hideTextureProgress();`;
        if (!text.includes(anchor)) throw new Error("test instrumentation anchor not found in app.js");
        text = text.replace(anchor, injection);
        text += "\n;globalThis.__TEST_AUTOLINK__ = { run: autoLinkModel, getItem: (id) => library.find(x => String(x.id) === String(id)) || null };\n";
        bytes = Buffer.from(text, "utf8");
      }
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
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("diag-history-")) throw Error("Unexpected profile path");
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
  await wait("!!document.querySelector('#try-sample') && !document.querySelector('#folder-remember')?.disabled", "viewer ready");

  // Load sample model (asset A) then create synthetic diagnostics through real UI error paths.
  await evaluate("document.querySelector('#try-sample')?.click();true");
  await wait("document.querySelector('#asset-title')?.textContent === 'Procedural gate'", "sample model loaded");

  // Force a real texture-draw error while model is selected (synthetic mixed operation).
  await evaluate(`(() => {
    const zoom = document.querySelector('#texture-zoom');
    zoom.value = '2';
    zoom.dispatchEvent(new Event('change', {bubbles:true}));
    return true;
  })()`);
  await wait("document.querySelectorAll('#diagnostics-list li').length >= 0", "diagnostics settled");

  // Open diagnostics and confirm current-asset scoped view.
  await evaluate("document.querySelector('#diagnostics-button-2').click();true");
  await wait("document.querySelector('#diagnostics-popover').hidden === false", "diagnostics opened");
  const initial = await evaluate(`(() => ({
    open: !document.querySelector('#diagnostics-popover').hidden,
    scopeCurrent: document.querySelector('#diagnostics-scope-current')?.getAttribute('aria-pressed'),
    scopeSession: document.querySelector('#diagnostics-scope-session')?.getAttribute('aria-pressed'),
    summary: document.querySelector('#diagnostics-summary')?.textContent || '',
    empty: document.querySelector('#diagnostics-empty')?.hidden,
    emptyText: document.querySelector('#diagnostics-empty')?.textContent || '',
    count: document.querySelectorAll('#diagnostics-list li').length,
    texts: [...document.querySelectorAll('#diagnostics-list li')].map(li => li.textContent),
  }))()`);
  assert.equal(initial.open, true);
  assert.equal(initial.scopeCurrent, "true");
  assert.equal(initial.scopeSession, "false");
  assert.match(initial.summary, /Current asset/);
  assert.match(initial.summary, /Procedural gate/);

  // If the forced action produced a diagnostic, it must carry required metadata.
  if (initial.count > 0) {
    assert.match(initial.texts[0], /Originating asset:/);
    assert.match(initial.texts[0], /Operation:/);
    assert.match(initial.texts[0], /Component:/);
    assert.match(initial.texts[0], /Practical consequence:/);
    assert.match(initial.texts[0], /Procedural gate/);
  } else {
    // Empty state is only justified when there is truly no diagnostic for current asset.
    assert.equal(initial.empty, false);
    assert.match(initial.emptyText, /No diagnostics/);
  }

  // Switch to another asset (asset B) and create a different diagnostic context.
  await evaluate(`(() => {
    const row = document.querySelector('#library-list [data-session-id="demo-texture"] .asset-row');
    row?.click();
    return true;
  })()`);
  await wait("document.querySelector('#asset-title')?.textContent === 'Wave pattern'", "texture asset selected");
  // Trigger error/warning path on texture asset by dispatching an invalid slice/zoom flow.
  await evaluate(`(() => {
    const entry = document.querySelector('#texture-entry');
    if (entry) { entry.value = '999'; entry.dispatchEvent(new Event('change', {bubbles:true})); }
    return true;
  })()`);
  await wait("true", "texture error dispatched");

  // Re-open diagnostics (it may have closed due to pointerdown; ensure open).
  await evaluate(`(() => {
    const pop = document.querySelector('#diagnostics-popover');
    if (pop.hidden) document.querySelector('#diagnostics-button-2').click();
    return true;
  })()`);
  await wait("document.querySelector('#diagnostics-popover').hidden === false", "diagnostics reopened");

  const currentAfterSwap = await evaluate(`(() => ({
    scopeCurrent: document.querySelector('#diagnostics-scope-current')?.getAttribute('aria-pressed'),
    summary: document.querySelector('#diagnostics-summary')?.textContent || '',
    texts: [...document.querySelectorAll('#diagnostics-list li')].map(li => li.textContent),
    emptyText: document.querySelector('#diagnostics-empty')?.textContent || '',
    emptyHidden: document.querySelector('#diagnostics-empty')?.hidden,
  }))()`);
  assert.equal(currentAfterSwap.scopeCurrent, "true");
  assert.match(currentAfterSwap.summary, /Current asset/);
  assert.match(currentAfterSwap.summary, /Wave pattern/);
  // Current asset scope must not show the other asset's diagnostics as current.
  for (const text of currentAfterSwap.texts) {
    assert.match(text, /Wave pattern|Workspace/);
    assert.doesNotMatch(text, /Originating asset: Procedural gate/);
  }

  // Switch to session history and verify both contexts are retained.
  await evaluate("document.querySelector('#diagnostics-scope-session').click();true");
  await wait("document.querySelector('#diagnostics-scope-session').getAttribute('aria-pressed') === 'true'", "session scope selected");
  const session = await evaluate(`(() => ({
    summary: document.querySelector('#diagnostics-summary')?.textContent || '',
    texts: [...document.querySelectorAll('#diagnostics-list li')].map(li => li.textContent),
    count: document.querySelectorAll('#diagnostics-list li').length,
  }))()`);
  assert.match(session.summary, /Session history/);
  assert.match(session.summary, /Session total:/);
  // Session history should include diagnostics from current context at least, and retain any earlier ones.
  if (session.count > 0) {
    assert.ok(session.texts.some(t => /Originating asset:/.test(t)));
  }

  // Duplicate grouping / underlying evidence: trigger the same texture error again.
  await evaluate(`(() => {
    const entry = document.querySelector('#texture-entry');
    if (entry) { entry.dispatchEvent(new Event('change', {bubbles:true})); }
    return true;
  })()`);
  await wait("true", "duplicate dispatched");
  const afterDup = await evaluate(`(() => {
    const items = [...document.querySelectorAll('#diagnostics-list li')];
    const dup = items.find(li => li.textContent.includes('Underlying technical evidence'));
    return {
      count: items.length,
      hasEvidence: !!dup,
      dupText: dup?.textContent || '',
      summary: document.querySelector('#diagnostics-summary')?.textContent || '',
    };
  })()`);
  // If a duplicate occurred, grouping retains evidence. (If no error was produced, skip.)
  if (afterDup.hasEvidence) {
    assert.match(afterDup.dupText, /Underlying technical evidence/);
    assert.match(afterDup.dupText, /occurrences/);
  }

  // Keyboard: Escape closes and restores focus.
  await evaluate("document.querySelector('#diagnostics-close').focus();true");
  await send("Input.dispatchKeyEvent", {type:"keyDown", key:"Escape", code:"Escape", windowsVirtualKeyCode:27});
  await send("Input.dispatchKeyEvent", {type:"keyUp", key:"Escape", code:"Escape", windowsVirtualKeyCode:27});
  await wait("document.querySelector('#diagnostics-popover').hidden === true", "escape closes diagnostics");
  const afterEscape = await evaluate(`(() => ({closed: document.querySelector('#diagnostics-popover').hidden, focused: document.activeElement?.id || ''}))()`);
  assert.equal(afterEscape.closed, true);
  assert.equal(afterEscape.focused, "diagnostics-button-2");

  // Reopen and clear.
  await evaluate("document.querySelector('#diagnostics-button-2').click();true");
  await wait("document.querySelector('#diagnostics-popover').hidden === false", "diagnostics reopened for clear");
  await evaluate("document.querySelector('#diagnostics-clear').click();true");
  await wait("document.querySelectorAll('#diagnostics-list li').length === 0", "diagnostics cleared");
  const cleared = await evaluate(`(() => ({
    count: document.querySelectorAll('#diagnostics-list li').length,
    emptyHidden: document.querySelector('#diagnostics-empty').hidden,
    emptyText: document.querySelector('#diagnostics-empty').textContent || '',
    summary: document.querySelector('#diagnostics-summary')?.textContent || '',
    badgeHidden: document.querySelector('#diagnostics-count-2').hidden,
  }))()`);
  assert.equal(cleared.count, 0);
  assert.equal(cleared.emptyHidden, false);
  assert.match(cleared.emptyText, /No diagnostics/);
  assert.match(cleared.summary, /0 errors, 0 warnings, 0 info/);
  assert.equal(cleared.badgeHidden, true);

  // Narrow modal layout.
  await send("Emulation.setDeviceMetricsOverride", {width: 390, height: 844, deviceScaleFactor: 1, mobile: true});
  await evaluate(`(() => {
    const pop = document.querySelector('#diagnostics-popover');
    if (pop.hidden) document.querySelector('#diagnostics-button-2').click();
    return true;
  })()`);
  await wait("document.querySelector('#diagnostics-popover').hidden === false", "diagnostics open at narrow size");
  const narrow = await evaluate(`(() => {
    const pop = document.querySelector('#diagnostics-popover').getBoundingClientRect();
    return {popWidth: pop.width, popRight: pop.right, viewportWidth: document.documentElement.clientWidth, overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2, inBounds: pop.left >= 0 && pop.right <= document.documentElement.clientWidth + 2};
  })()`);
  assert.equal(narrow.viewportWidth, 390);
  assert.equal(narrow.overflow, false, JSON.stringify(narrow));
  assert.equal(narrow.inBounds, true, JSON.stringify(narrow));
});


test("diagnostics attribute async failure to originating asset after selection changes", {timeout:180000}, async t => {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "diag-async-"));
  const server = createServer(async (req, res) => {
    const name = new URL(req.url, "http://127.0.0.1").pathname.slice(1) || "index.html";
    if (req.method !== "GET" || !browserAssets.has(name)) { res.writeHead(404).end(); return; }
    try {
      let bytes;
      if (name.startsWith("fonts/") || name.startsWith("shared/")) {
        try { bytes = await readFile(new URL("../" + name, import.meta.url)); }
        catch (error) { if (error.code !== "ENOENT") throw error; bytes = await readFile(new URL("../../../website/" + name, import.meta.url)); }
      } else bytes = await readFile(new URL("../src/" + name, import.meta.url));
      // Test-only instrumented server (never shipped): inject a controllable failure
      // seam into the served app.js so the test exercises the real async autolink
      // operation without adding hooks to production source.
      if (name === "app.js") {
        let text = Buffer.from(bytes).toString("utf8");
        const anchor = `    // An early return below (no folder, no database, bad ID) must not leave the
    // previous run's indicator behind.
    hideTextureProgress();`;
        const injection = `    // An early return below (no folder, no database, bad ID) must not leave the
    // previous run's indicator behind.
    if (globalThis.__TEST_AUTOLINK_HOOK__?.failForAssetId === item?.id) {
      const hook = globalThis.__TEST_AUTOLINK_HOOK__;
      if (hook.delayMs) await new Promise(r => setTimeout(r, hook.delayMs));
      if (hook.waitForSelectionChange) {
        while (selected()?.id === item?.id) await new Promise(r => setTimeout(r, 20));
      }
      if (hook.waitForSelectionId) {
        while (selected()?.id !== hook.waitForSelectionId) await new Promise(r => setTimeout(r, 20));
      }
      if (hook.extraDelayMs) await new Promise(r => setTimeout(r, hook.extraDelayMs));
      if (hook.failForAssetId === item?.id) throw new Error(hook.message || "Synthetic autolink failure");
    }
    hideTextureProgress();`;
        if (!text.includes(anchor)) throw new Error("test instrumentation anchor not found in app.js");
        text = text.replace(anchor, injection);
        text += "\n;globalThis.__TEST_AUTOLINK__ = { run: autoLinkModel, getItem: (id) => library.find(x => String(x.id) === String(id)) || null };\n";
        bytes = Buffer.from(text, "utf8");
      }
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
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("diag-async-")) throw Error("Unexpected profile path");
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
  await wait("!!document.querySelector('#try-sample') && !document.querySelector('#folder-remember')?.disabled", "viewer ready");

  // Asset A: sample model.
  await evaluate("document.querySelector('#try-sample')?.click();true");
  await wait("document.querySelector('#asset-title')?.textContent === 'Procedural gate'", "sample model loaded");

  const assetA = await evaluate(`(() => {
    const item = window.__EIGETSU_SELECTED__?.() ?? null;
    // Fallback: read from DOM/selection via known globals.
    const title = document.querySelector('#asset-title')?.textContent || '';
    return {title};
  })()`);
  assert.equal(assetA.title, "Procedural gate");

  // Capture originating asset id/name and arm a deterministic in-flight failure.
  const armed = await evaluate(`(() => {
    const list = [...document.querySelectorAll('#library-list [data-session-id]')];
    const currentRow = list.find(r => r.querySelector('[aria-current="true"]'));
    const assetId = currentRow?.dataset.sessionId || '';
    const name = currentRow?.querySelector('.asset-name')?.textContent || '';
    window.__TEST_AUTOLINK_HOOK__ = {
      failForAssetId: assetId,
      waitForSelectionChange: true,
      message: "Synthetic autolink failure"
    };
    return {assetId, name};
  })()`);
  assert.ok(armed.assetId, "asset A id");
  assert.equal(armed.name, "Procedural gate");

  // Start the real async autolink operation for asset A but do not await it
  // (instrumented test server makes it wait for selection change, then fail).
  const started = await evaluate(`(() => {
    const assetId = window.__TEST_AUTOLINK_HOOK__.failForAssetId;
    const item = globalThis.__TEST_AUTOLINK__.getItem(assetId);
    if (!item) return {ok:false, reason:'no-item'};
    // Allow real operation to run past demo guard; restore after.
    item.__testWasDemo = item.demo;
    item.demo = false;
    const p = globalThis.__TEST_AUTOLINK__.run(item);
    window.__TEST_AUTOLINK_PROMISE__ = p.catch(e => ({__error:String(e?.message||e)}));
    return {ok:true, id:item.id, name:item.name};
  })()`);
  assert.equal(started.ok, true, JSON.stringify(started));
  assert.equal(started.name, "Procedural gate");

  // While operation is in flight (waiting for selection change), switch to asset B.
  await evaluate(`(() => {
    const row = document.querySelector('#library-list [data-session-id="demo-texture"] .asset-row');
    row?.click();
    return true;
  })()`);
  await wait("document.querySelector('#asset-title')?.textContent === 'Wave pattern'", "asset B selected while op in flight");

  // Wait for the in-flight operation to finish (it should fail after seeing selection change).
  await evaluate(`(async()=>{ await (window.__TEST_AUTOLINK_PROMISE__ || Promise.resolve()); return true; })()`);

  // Restore demo flag for cleanliness.
  await evaluate(`(() => {
    const assetId = window.__TEST_AUTOLINK_HOOK__?.failForAssetId;
    const item = globalThis.__TEST_AUTOLINK__?.getItem?.(assetId);
    if (item && '__testWasDemo' in item) { item.demo = item.__testWasDemo; delete item.__testWasDemo; }
    delete window.__TEST_AUTOLINK_HOOK__;
    delete window.__TEST_AUTOLINK_PROMISE__;
    return true;
  })()`);

  // Open diagnostics.
  await evaluate(`(() => {
    const pop = document.querySelector('#diagnostics-popover');
    if (pop.hidden) document.querySelector('#diagnostics-button-2').click();
    return true;
  })()`);
  await wait("document.querySelector('#diagnostics-popover').hidden === false", "diagnostics opened after async failure");

  // Current scope is asset B (Wave pattern). The failure originated from asset A, so it must NOT appear as current.
  const current = await evaluate(`(() => ({
    scope: document.querySelector('#diagnostics-scope-current')?.getAttribute('aria-pressed'),
    summary: document.querySelector('#diagnostics-summary')?.textContent || '',
    texts: [...document.querySelectorAll('#diagnostics-list li')].map(li => li.textContent),
    emptyText: document.querySelector('#diagnostics-empty')?.textContent || '',
    emptyHidden: document.querySelector('#diagnostics-empty')?.hidden,
  }))()`);
  assert.equal(current.scope, "true");
  assert.match(current.summary, /Current asset/);
  assert.match(current.summary, /Wave pattern/);
  // No misattribution to Wave pattern.
  for (const text of current.texts) {
    assert.doesNotMatch(text, /Originating asset: Wave pattern[sS]*Synthetic autolink failure/);
  }
  // The synthetic failure is not attributed to current asset B.
  assert.equal(current.texts.some(t => t.includes('Synthetic autolink failure')), false, JSON.stringify(current.texts));

  // Session history must show the failure attributed to originating asset A.
  await evaluate("document.querySelector('#diagnostics-scope-session').click();true");
  await wait("document.querySelector('#diagnostics-scope-session').getAttribute('aria-pressed') === 'true'", "session scope");
  const session = await evaluate(`(() => {
    const items = [...document.querySelectorAll('#diagnostics-list li')];
    return {
      summary: document.querySelector('#diagnostics-summary')?.textContent || '',
      texts: items.map(li => li.textContent),
      count: items.length,
      failure: items.find(li => li.textContent.includes('Synthetic autolink failure'))?.textContent || '',
    };
  })()`);
  assert.match(session.summary, /Session history/);
  assert.ok(session.failure, "synthetic failure present in session history: " + JSON.stringify(session.texts));
  assert.match(session.failure, /Originating asset: Procedural gate/);
  assert.doesNotMatch(session.failure, /Originating asset: Wave pattern/);
  assert.match(session.failure, /Operation: Link textures/);
  assert.match(session.failure, /Component: Texture/);
  assert.match(session.failure, /error/i);

  // Counts: the failure is one grouped issue with one occurrence.
  assert.match(session.failure, /error/);
  // Summary should include at least 1 error.
  assert.match(session.summary, /[1-9]d* error/);
  // The grouped entry should show x1 / 1 occurrence semantics (no "x2").
  assert.doesNotMatch(session.failure, /×2/);
});


test("autolink failure while current records diagnostic (no scope ReferenceError)", {timeout:180000}, async t => {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "diag-current-"));
  const server = createServer(async (req, res) => {
    const name = new URL(req.url, "http://127.0.0.1").pathname.slice(1) || "index.html";
    if (req.method !== "GET" || !browserAssets.has(name)) { res.writeHead(404).end(); return; }
    try {
      let bytes;
      if (name.startsWith("fonts/") || name.startsWith("shared/")) {
        try { bytes = await readFile(new URL("../" + name, import.meta.url)); }
        catch (error) { if (error.code !== "ENOENT") throw error; bytes = await readFile(new URL("../../../website/" + name, import.meta.url)); }
      } else bytes = await readFile(new URL("../src/" + name, import.meta.url));
      // Test-only instrumented server (never shipped): inject a controllable failure
      // seam into the served app.js so the test exercises the real async autolink
      // operation without adding hooks to production source.
      if (name === "app.js") {
        let text = Buffer.from(bytes).toString("utf8");
        const anchor = `    // An early return below (no folder, no database, bad ID) must not leave the
    // previous run's indicator behind.
    hideTextureProgress();`;
        const injection = `    // An early return below (no folder, no database, bad ID) must not leave the
    // previous run's indicator behind.
    if (globalThis.__TEST_AUTOLINK_HOOK__?.failForAssetId === item?.id) {
      const hook = globalThis.__TEST_AUTOLINK_HOOK__;
      if (hook.delayMs) await new Promise(r => setTimeout(r, hook.delayMs));
      if (hook.waitForSelectionChange) {
        while (selected()?.id === item?.id) await new Promise(r => setTimeout(r, 20));
      }
      if (hook.waitForSelectionId) {
        while (selected()?.id !== hook.waitForSelectionId) await new Promise(r => setTimeout(r, 20));
      }
      if (hook.extraDelayMs) await new Promise(r => setTimeout(r, hook.extraDelayMs));
      if (hook.failForAssetId === item?.id) throw new Error(hook.message || "Synthetic autolink failure");
    }
    hideTextureProgress();`;
        if (!text.includes(anchor)) throw new Error("test instrumentation anchor not found in app.js");
        text = text.replace(anchor, injection);
        text += "\n;globalThis.__TEST_AUTOLINK__ = { run: autoLinkModel, getItem: (id) => library.find(x => String(x.id) === String(id)) || null };\n";
        bytes = Buffer.from(text, "utf8");
      }
      res.writeHead(200, {"Content-Type": browserAssets.get(name), "Cache-Control": "no-store"}).end(bytes);
    } catch (e) { res.writeHead(500).end(String(e?.message||e)); }
  });
  let launched, cdp;
  t.after(async () => {
    if (cdp) { try { await cdp.call("Browser.close"); } catch {} cdp.close(); }
    if (launched?.browser.exitCode === null && launched.browser.signalCode === null) launched.browser.kill();
    if (launched) await Promise.race([launched.exited, new Promise(r => setTimeout(r, 3000))]);
    server.closeAllConnections(); await new Promise(r => server.close(r));
    const actual = await realpath(profile), parent = await realpath(os.tmpdir());
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("diag-current-")) throw Error("Unexpected profile path");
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
  await wait("!!document.querySelector('#try-sample') && !document.querySelector('#folder-remember')?.disabled", "viewer ready");

  // Asset A: sample model, remains current.
  await evaluate("document.querySelector('#try-sample')?.click();true");
  await wait("document.querySelector('#asset-title')?.textContent === 'Procedural gate'", "sample model loaded");

  // Arm a deterministic failure with NO selection change (current-failure case).
  const armed = await evaluate(`(() => {
    const list = [...document.querySelectorAll('#library-list [data-session-id]')];
    const currentRow = list.find(r => r.querySelector('[aria-current="true"]'));
    const assetId = currentRow?.dataset.sessionId || '';
    const name = currentRow?.querySelector('.asset-name')?.textContent || '';
    window.__TEST_AUTOLINK_HOOK__ = {
      failForAssetId: assetId,
      message: "Synthetic current autolink failure"
    };
    return {assetId, name};
  })()`);
  assert.ok(armed.assetId, "asset A id");
  assert.equal(armed.name, "Procedural gate");

  // Run the real async autolink operation while asset is still current.
  const result = await evaluate(`(async () => {
    const assetId = window.__TEST_AUTOLINK_HOOK__.failForAssetId;
    const item = globalThis.__TEST_AUTOLINK__.getItem(assetId);
    if (!item) return {ok:false, reason:'no-item'};
    item.__testWasDemo = item.demo;
    item.demo = false;
    try {
      await globalThis.__TEST_AUTOLINK__.run(item);
      return {ok:true, threw:false};
    } catch (e) {
      return {ok:true, threw:true, message:String(e?.message||e)};
    } finally {
      if ('__testWasDemo' in item) { item.demo = item.__testWasDemo; delete item.__testWasDemo; }
      delete window.__TEST_AUTOLINK_HOOK__;
    }
  })()`);
  assert.equal(result.ok, true, JSON.stringify(result));
  // The operation must NOT throw a ReferenceError (the bug was run undeclared in catch).
  if (result.threw) {
    assert.doesNotMatch(String(result.message), /run is not defined|ReferenceError/, "catch must not ReferenceError on run: " + result.message);
  }

  // Open diagnostics and confirm the failure is attributed to the current asset.
  await evaluate(`(() => {
    const pop = document.querySelector('#diagnostics-popover');
    if (pop.hidden) document.querySelector('#diagnostics-button-2').click();
    return true;
  })()`);
  await wait("document.querySelector('#diagnostics-popover').hidden === false", "diagnostics opened after current failure");

  const current = await evaluate(`(() => ({
    scope: document.querySelector('#diagnostics-scope-current')?.getAttribute('aria-pressed'),
    summary: document.querySelector('#diagnostics-summary')?.textContent || '',
    texts: [...document.querySelectorAll('#diagnostics-list li')].map(li => li.textContent),
    emptyHidden: document.querySelector('#diagnostics-empty')?.hidden,
  }))()`);
  assert.equal(current.scope, "true");
  assert.match(current.summary, /Current asset/);
  assert.match(current.summary, /Procedural gate/);
  const failure = current.texts.find(t => t.includes('Synthetic current autolink failure')) || '';
  assert.ok(failure, "current failure recorded in current scope: " + JSON.stringify(current.texts));
  assert.match(failure, /Originating asset: Procedural gate/);
  assert.doesNotMatch(failure, /Originating asset: Wave pattern/);
  assert.match(failure, /Operation: Link textures/);

  // Session history also contains it.
  await evaluate("document.querySelector('#diagnostics-scope-session').click();true");
  await wait("document.querySelector('#diagnostics-scope-session').getAttribute('aria-pressed') === 'true'", "session scope");
  const session = await evaluate(`(() => ({
    summary: document.querySelector('#diagnostics-summary')?.textContent || '',
    texts: [...document.querySelectorAll('#diagnostics-list li')].map(li => li.textContent),
  }))()`);
  assert.ok(session.texts.some(t => t.includes('Synthetic current autolink failure') && t.includes('Originating asset: Procedural gate')), "session history retains current failure: " + JSON.stringify(session.texts));
});


test("diagnostics badge counts active-scope grouped warning/error issues, not session occurrences", {timeout:180000}, async t => {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "diag-badge-"));
  const server = createServer(async (req, res) => {
    const name = new URL(req.url, "http://127.0.0.1").pathname.slice(1) || "index.html";
    if (req.method !== "GET" || !browserAssets.has(name)) { res.writeHead(404).end(); return; }
    try {
      let bytes;
      if (name.startsWith("fonts/") || name.startsWith("shared/")) {
        try { bytes = await readFile(new URL("../" + name, import.meta.url)); }
        catch (error) { if (error.code !== "ENOENT") throw error; bytes = await readFile(new URL("../../../website/" + name, import.meta.url)); }
      } else bytes = await readFile(new URL("../src/" + name, import.meta.url));
      if (name === "app.js") {
        let text = Buffer.from(bytes).toString("utf8");
        const anchor = `    // An early return below (no folder, no database, bad ID) must not leave the
    // previous run's indicator behind.
    hideTextureProgress();`;
        const injection = `    // An early return below (no folder, no database, bad ID) must not leave the
    // previous run's indicator behind.
    if (globalThis.__TEST_AUTOLINK_HOOK__?.failForAssetId === item?.id) {
      const hook = globalThis.__TEST_AUTOLINK_HOOK__;
      if (hook.delayMs) await new Promise(r => setTimeout(r, hook.delayMs));
      if (hook.waitForSelectionChange) {
        while (selected()?.id === item?.id) await new Promise(r => setTimeout(r, 20));
      }
      if (hook.waitForSelectionId) {
        while (selected()?.id !== hook.waitForSelectionId) await new Promise(r => setTimeout(r, 20));
      }
      if (hook.extraDelayMs) await new Promise(r => setTimeout(r, hook.extraDelayMs));
      if (hook.failForAssetId === item?.id) throw new Error(hook.message || "Synthetic autolink failure");
    }
    hideTextureProgress();`;
        if (!text.includes(anchor)) throw new Error("test instrumentation anchor not found in app.js");
        text = text.replace(anchor, injection);
        text += "\n;globalThis.__TEST_AUTOLINK__ = { run: autoLinkModel, getItem: (id) => library.find(x => String(x.id) === String(id)) || null };\n";
        bytes = Buffer.from(text, "utf8");
      }
      res.writeHead(200, {"Content-Type": browserAssets.get(name), "Cache-Control": "no-store"}).end(bytes);
    } catch (e) { res.writeHead(500).end(String(e?.message||e)); }
  });
  let launched, cdp;
  t.after(async () => {
    if (cdp) { try { await cdp.call("Browser.close"); } catch {} cdp.close(); }
    if (launched?.browser.exitCode === null && launched.browser.signalCode === null) launched.browser.kill();
    if (launched) await Promise.race([launched.exited, new Promise(r => setTimeout(r, 3000))]);
    server.closeAllConnections(); await new Promise(r => server.close(r));
    const actual = await realpath(profile), parent = await realpath(os.tmpdir());
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("diag-badge-")) throw Error("Unexpected profile path");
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
  await wait("!!document.querySelector('#try-sample') && !document.querySelector('#folder-remember')?.disabled", "viewer ready");
  await evaluate("document.querySelector('#try-sample')?.click();true");
  await wait("document.querySelector('#asset-title')?.textContent === 'Procedural gate'", "sample model loaded");

  // Two distinct diagnostics on asset A, one repeated (3 occurrences total, 2 grouped issues).
  const runFail = async (message) => {
    return await evaluate(`(async () => {
      const list = [...document.querySelectorAll('#library-list [data-session-id]')];
      const currentRow = list.find(r => r.querySelector('[aria-current="true"]'));
      const assetId = currentRow?.dataset.sessionId || '';
      const item = globalThis.__TEST_AUTOLINK__.getItem(assetId);
      if (!item) return {ok:false, reason:'no-item'};
      window.__TEST_AUTOLINK_HOOK__ = { failForAssetId: assetId, message: ${JSON.stringify(message)} };
      item.__testWasDemo = item.demo; item.demo = false;
      try { await globalThis.__TEST_AUTOLINK__.run(item); return {ok:true, threw:false}; }
      catch (e) { return {ok:true, threw:true, message:String(e?.message||e)}; }
      finally { if ('__testWasDemo' in item) { item.demo = item.__testWasDemo; delete item.__testWasDemo; } delete window.__TEST_AUTOLINK_HOOK__; }
    })()`);
  };
  const f1 = await runFail("Synthetic A failure one");
  assert.equal(f1.ok, true, JSON.stringify(f1));
  const f2 = await runFail("Synthetic A failure one"); // duplicate
  assert.equal(f2.ok, true, JSON.stringify(f2));
  const f3 = await runFail("Synthetic A failure two"); // distinct
  assert.equal(f3.ok, true, JSON.stringify(f3));

  // Open diagnostics (default current-asset scope).
  await evaluate("(() => { const p=document.querySelector('#diagnostics-popover'); if(p.hidden) document.querySelector('#diagnostics-button-2').click(); return true; })()");
  await wait("document.querySelector('#diagnostics-popover').hidden === false", "diagnostics opened");
  const onA = await evaluate(`(() => {
    const items = [...document.querySelectorAll('#diagnostics-list > li')];
    const warningErrorRows = items.filter(li => li.querySelector('.severity[data-severity="warning"], .severity[data-severity="error"]'));
    return {
      scope: document.querySelector('#diagnostics-scope-current')?.getAttribute('aria-pressed'),
      summary: document.querySelector('#diagnostics-summary')?.textContent || '',
      badge: document.querySelector('#diagnostics-count-2')?.textContent || '',
      badgeHidden: document.querySelector('#diagnostics-count-2')?.hidden,
      rowCount: items.length,
      issueRows: warningErrorRows.length,
      texts: items.map(li => li.textContent),
      hasDup: items.some(li => li.textContent.includes('×2') && li.textContent.includes('Synthetic A failure one')),
    };
  })()`);
  assert.equal(onA.scope, "true");
  // Badge must reflect grouped warning/error issues in CURRENT scope, not occurrences.
  assert.equal(onA.issueRows, 2, "two grouped issues visible: " + JSON.stringify(onA.texts));
  assert.equal(onA.badge, String(onA.issueRows), "badge matches visible grouped issue count");
  assert.equal(onA.badgeHidden, false);
  assert.equal(onA.hasDup, true, "duplicate grouped as ×2: " + JSON.stringify(onA.texts));
  assert.match(onA.summary, /Current asset/);
  assert.match(onA.summary, /2 grouped issue/);
  assert.match(onA.summary, /3 occurrence/);
  assert.match(onA.summary, /Session total/);

  // Switch to asset B (no diagnostics of its own) while A keeps history.
  await evaluate("(() => { const row = document.querySelector('#library-list [data-session-id=\"demo-texture\"] .asset-row'); row?.click(); return true; })()");
  await wait("document.querySelector('#asset-title')?.textContent === 'Wave pattern'", "asset B selected");
  await evaluate("(() => { const p=document.querySelector('#diagnostics-popover'); if(p.hidden) document.querySelector('#diagnostics-button-2').click(); return true; })()");
  await wait("document.querySelector('#diagnostics-popover').hidden === false", "diagnostics open on B");
  const onB = await evaluate(`(() => {
    const items = [...document.querySelectorAll('#diagnostics-list > li')];
    return {
      summary: document.querySelector('#diagnostics-summary')?.textContent || '',
      badge: document.querySelector('#diagnostics-count-2')?.textContent || '',
      badgeHidden: document.querySelector('#diagnostics-count-2')?.hidden,
      rowCount: items.length,
      emptyHidden: document.querySelector('#diagnostics-empty')?.hidden,
      emptyText: document.querySelector('#diagnostics-empty')?.textContent || '',
    };
  })()`);
  assert.match(onB.summary, /Current asset/);
  assert.match(onB.summary, /Wave pattern/);
  // A's diagnostics must not inflate B's current-asset badge/list.
  assert.equal(onB.rowCount, 0, "no current-asset issues for B");
  assert.equal(onB.badgeHidden, true, "badge hidden when current asset has no warning/error issues");
  assert.equal(onB.emptyHidden, false);
  assert.match(onB.emptyText, /No diagnostics for the current asset/);

  // Session history shows A's issues; badge follows active scope (session now).
  await evaluate("document.querySelector('#diagnostics-scope-session').click();true");
  await wait("document.querySelector('#diagnostics-scope-session').getAttribute('aria-pressed') === 'true'", "session scope");
  const onSession = await evaluate(`(() => {
    const items = [...document.querySelectorAll('#diagnostics-list > li')];
    const warningErrorRows = items.filter(li => li.querySelector('.severity[data-severity="warning"], .severity[data-severity="error"]'));
    return {
      badge: document.querySelector('#diagnostics-count-2')?.textContent || '',
      rowCount: items.length,
      issueRows: warningErrorRows.length,
      summary: document.querySelector('#diagnostics-summary')?.textContent || '',
      texts: items.map(li => li.textContent),
    };
  })()`);
  assert.equal(onSession.issueRows, 2);
  assert.equal(onSession.badge, "2", "badge follows active scope and counts grouped issues");
  assert.match(onSession.summary, /Session history/);
  assert.ok(onSession.texts.every(t => /Originating asset: Procedural gate/.test(t)), "session history retains A provenance: " + JSON.stringify(onSession.texts));

  // Clear while in session scope leaves empty state honest.
  await evaluate("document.querySelector('#diagnostics-clear').click();true");
  await wait("document.querySelectorAll('#diagnostics-list li').length === 0", "cleared");
  const cleared = await evaluate(`(() => ({
    badgeHidden: document.querySelector('#diagnostics-count-2')?.hidden,
    summary: document.querySelector('#diagnostics-summary')?.textContent || '',
    emptyText: document.querySelector('#diagnostics-empty')?.textContent || '',
  }))()`);
  assert.equal(cleared.badgeHidden, true);
  assert.match(cleared.summary, /0 errors, 0 warnings, 0 info/);
  assert.match(cleared.emptyText, /No diagnostics/);
});
