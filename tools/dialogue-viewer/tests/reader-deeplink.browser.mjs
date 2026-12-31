// Reader deep-link reload acceptance over the source and parity-built site.
// Only the committed fictional demo and synthetic local archives are used.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { connectCDP, findChromium, launchChromium, waitFor } from "../../eigetsu-asset-viewer/tools/browser-harness.mjs";

const require = createRequire(import.meta.url);
const { buildNameplateArchive } = require("./nameplate-fixtures.cjs");
const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..", "..");
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8" };

function serve(root) {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://127.0.0.1");
      let target = path.join(root, decodeURIComponent(url.pathname));
      if (!target.startsWith(root + path.sep) && target !== root) { res.writeHead(403).end(); return; }
      const isDirectory = await (await import("node:fs/promises")).stat(target).then(s => s.isDirectory()).catch(() => false);
      if (isDirectory) target = path.join(target, "index.html");
      res.writeHead(200, { "Content-Type": MIME[path.extname(target).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-store" });
      res.end(await readFile(target));
    } catch { if (!res.headersSent) res.writeHead(404); res.end("not found"); }
  });
  return new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(server)));
}

async function checkEntry(t, entry) {
  const executable = await findChromium();
  const server = await serve(repoRoot);
  const profile = await mkdtemp(path.join(os.tmpdir(), "eigetsu-reader-link-"));
  let cdp, launched;
  t.after(async () => {
    try { if (cdp) await cdp.call("Browser.close"); } catch {}
    try { if (cdp) cdp.close(); } catch {}
    if (launched?.browser && launched.browser.exitCode === null) launched.browser.kill();
    if (launched) await Promise.race([launched.exited, new Promise(resolve => setTimeout(resolve, 3000))]);
    await new Promise(resolve => server.close(resolve));
    await rm(profile, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 });
  });

  // The profile and all served content are disposable synthetic fixtures.
  launched = await launchChromium(executable, profile, { args: ["--no-sandbox", "--disable-crash-reporter", "--disable-dev-shm-usage"] });
  cdp = await connectCDP(launched.endpoint);
  const { targetId } = await cdp.call("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp.call("Target.attachToTarget", { targetId, flatten: true });
  const send = (method, params = {}) => cdp.call(method, params, sessionId);
  const evaluate = async expression => {
    const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  };
  const boot = async () => waitFor(() => evaluate("document.readyState === 'complete' && !!window.DialogueFatesr"), "viewer boot");
  const loadHosted = async () => {
    await evaluate(`document.getElementById('hosted-base').value = ${JSON.stringify("http://127.0.0.1:" + server.address().port + "/website/dialogue/demo-api")}; document.getElementById('load-hosted').click()`);
    await waitFor(() => evaluate("document.getElementById('hosted-status').textContent.startsWith('Hosted dataset loaded')"), "synthetic hosted dataset");
  };
  const verifyHostedTarget = async () => {
    const snapshot = await evaluate(`(() => {
      const state = window.DialogueFatesr.state;
      const index = state.ids.indexOf('demo/00006');
      return { hash: location.hash, mode: state.mode, line: state.lastLineId, anchor: state.readerAnchor,
        index, visible: !!document.querySelector('.reader-line[data-index="' + index + '"]') };
    })()`);
    assert.equal(snapshot.hash, "#reader/line/demo%2F00006");
    assert.equal(snapshot.mode, "reader");
    assert.equal(snapshot.line, "demo/00006");
    assert.equal(snapshot.anchor, snapshot.index);
    assert.equal(snapshot.visible, true);
  };
  const settleReader = async () => evaluate(`new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 420))))`);
  const openHash = async hash => {
    await evaluate(`location.hash = ${JSON.stringify(hash)}`);
    await waitFor(() => evaluate("window.DialogueFatesr.state.mode === 'reader'"), "Reader hash navigation");
    await settleReader();
  };
  const verifyStableLine = async id => {
    const value = await evaluate(`({ hash: location.hash, line: DialogueFatesr.state.lastLineId,
      saved: Object.keys(localStorage).map(key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } })
        .find(item => item?.schema === 'eigetsu-reader-state/1')?.lineId })`);
    assert.equal(value.line, id);
    assert.equal(value.saved, id);
    assert.equal(value.hash, windowHashFor(id));
  };
  const windowHashFor = id => "#reader/line/" + encodeURIComponent(id);

  const hostedUrl = `http://127.0.0.1:${server.address().port}${entry.path}#reader/line/demo%2F00006`;
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Page.navigate", { url: hostedUrl });
  await boot();
  await loadHosted();
  await verifyHostedTarget();
  // Exercise translation controls and responsive progress at desktop and mobile sizes.
  await evaluate("document.getElementById('reader-language').value = '1'; document.getElementById('reader-language').dispatchEvent(new Event('change', { bubbles: true })); document.getElementById('reader-translation').value = '0'; document.getElementById('reader-translation').dispatchEvent(new Event('change', { bubbles: true }))");
  await waitFor(() => evaluate("!!document.querySelector('.reader-reveal')"), "synthetic translation reveal");
  const reveal = await evaluate("(() => { const b = document.querySelector('.reader-reveal'); const r=b.getBoundingClientRect(); return {label:b.textContent, opacity:getComputedStyle(b).opacity, height:r.height}; })()");
  assert.match(reveal.label, /日本語/);
  assert.equal(reveal.opacity, "1");
  assert.ok(reveal.height >= 44, `translation target is ${reveal.height}px tall`);
  assert.equal(await evaluate("document.querySelector('.reader-reveal').tabIndex"), 0);
  const themeOptions = await evaluate("document.querySelector('[data-eigetsu-theme-select]') ? Array.from(document.querySelector('[data-eigetsu-theme-select]').options, option => option.value) : null");
  if (themeOptions) assert.ok(themeOptions.includes('light') && themeOptions.includes('dark'));
  await evaluate("document.querySelector('.reader-reveal').click()");
  assert.equal(await evaluate("document.querySelector('.reader-reveal').getAttribute('aria-expanded')"), "true");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await evaluate(`(() => { const s=document.createElement('style'); s.id='reader-before-regression'; s.textContent=':root[data-mode="reader"] body{height:100dvh!important;overflow:hidden!important}:root[data-mode="reader"] .workspace{height:calc(100dvh - 146px)!important;min-height:0!important}:root[data-mode="reader"] .main-content{display:flex!important;flex-direction:column!important;min-height:0!important}:root[data-mode="reader"] .main-inner{height:auto!important;flex:1 1 auto!important;min-height:0!important;overflow:hidden!important}:root[data-mode="reader"] .virtual{height:auto!important;flex:1 1 0!important;min-height:200px!important}';document.head.append(s) })()`);
  const before = await evaluate("(() => ({overflow:getComputedStyle(document.body).overflowY, bodyHeight:document.body.scrollHeight}))()");
  assert.equal(before.overflow, "hidden", "baseline locks the mobile page scroll");
  const beforeShot = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
  await writeFile(path.join(os.tmpdir(), `eigetsu-reader-${entry.path.includes('/tools/') ? 'source' : 'site'}-390-before.png`), Buffer.from(beforeShot.data, "base64"));
  await evaluate("document.getElementById('reader-before-regression').remove()");
  for (const [width, height] of [[390, 844], [1366, 900], [1920, 1080]]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 600 });
    await new Promise(resolve => setTimeout(resolve, 120));
    const geometry = await evaluate(`(() => { const p=document.querySelector('.reader-position').getBoundingClientRect(); const v=document.querySelector('#result-list').getBoundingClientRect(); return {overflow:getComputedStyle(document.body).overflowY, bodyHeight:document.body.scrollHeight, positionBottom:p.bottom, viewport:innerHeight, listTop:v.top, listBottom:v.bottom}; })()`);
    if (width === 390) {
      const shot = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
      await writeFile(path.join(os.tmpdir(), `eigetsu-reader-${entry.path.includes('/tools/') ? 'source' : 'site'}-390.png`), Buffer.from(shot.data, "base64"));
      assert.equal(geometry.overflow, "auto");
      assert.ok(geometry.bodyHeight > height);
      await evaluate("scrollTo(0, document.body.scrollHeight)");
      const bottom = await evaluate("document.querySelector('.reader-position').getBoundingClientRect().bottom");
      assert.ok(bottom <= height, `mobile progress rail is visible after scrolling (${bottom}px)`);
    }
    const shot = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
    await writeFile(path.join(os.tmpdir(), `eigetsu-reader-${entry.path.includes('/tools/') ? 'source' : 'site'}-${width}.png`), Buffer.from(shot.data, "base64"));
  }
  await settleReader();
  await verifyStableLine("demo/00006");
  // A secondary chapter association is a valid section target even though it
  // is not the line's primary chapter. Resolve it, then retain the stable line
  // URL that survives a reload without requiring the optional mapping again.
  await evaluate(`(() => { const state = DialogueFatesr.state; const byLine = state.ids.map(() => []);
    byLine[1] = [{ kind: 'chapter', id: 'secondary-fixture', label: 'Secondary fixture chapter', status: 'verified' }];
    DialogueFatesr.applyHostedAssociations(byLine); })()`);
  await openHash("#reader/section/chapter%3Asecondary-fixture");
  await verifyStableLine("demo/00002");
  await send("Page.reload", { ignoreCache: true });
  await boot();
  await loadHosted();
  await verifyStableLine("demo/00002");
  const firstLine = await evaluate("DialogueFatesr.state.ids[0]");
  const penultimateLine = await evaluate("DialogueFatesr.state.ids[DialogueFatesr.state.ids.length - 2]");
  for (const id of [firstLine, penultimateLine]) {
    const hash = await evaluate(`DialogueReaderState.deepLinkHash({ type: 'line', value: ${JSON.stringify(id)} })`);
    await openHash(hash);
    await verifyStableLine(id);
  }
  await evaluate("document.getElementById('mode-tab-research').click(); document.getElementById('mode-tab-reader').click()");
  await waitFor(() => evaluate("window.DialogueFatesr.state.mode === 'reader'"), "cross-mode return to Reader");
  await settleReader();
  await verifyStableLine(penultimateLine);
  await evaluate("document.getElementById('result-list').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))");
  await settleReader();
  const keyboardLine = await evaluate("DialogueFatesr.state.lastLineId");
  assert.notEqual(keyboardLine, penultimateLine, "keyboard navigation should leave the explicit target");
  const savedBeforeInvalid = await evaluate(`(() => { const key = Object.keys(localStorage).find(key => key.startsWith('eigetsu-reader-state/'));
    return { key, value: localStorage.getItem(key) }; })()`);
  await evaluate("location.hash = '#reader/line/demo%2F00003';");
  await waitFor(() => evaluate("DialogueFatesr.state.lastLineId === 'demo/00003'"), "valid in-tab hash navigation before invalid link");
  await evaluate("location.hash = '#reader/line/demo%2F404';");
  await waitFor(() => evaluate("document.getElementById('toast').textContent.includes('not present in the loaded dataset')"), "visible invalid-link notice");
  await settleReader();
  const savedAfterInvalid = await evaluate(`localStorage.getItem(${JSON.stringify(savedBeforeInvalid.key)})`);
  assert.equal(savedAfterInvalid, savedBeforeInvalid.value, "invalid hash must not overwrite saved reading progress after debounce");
  assert.equal(await evaluate("DialogueFatesr.state.mode"), "research");
  assert.equal(await evaluate("location.hash"), "#reader/line/demo%2F404");
  // Reopen the same local synthetic archive after a full page reload. The URL
  // target must remain pending until the file parser supplies the stable IDs.
  const fixture = buildNameplateArchive();
  const encoded = fixture.bytes.toString("base64");
  await send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}${entry.path}` });
  await boot();
  // The shared navigation contract is exercised with invented records only.
  await evaluate(`(() => {
    const a = 'cat:v1:["fixture","synthetic-resource",0,0,0]';
    const b = 'cat:v1:["fixture","synthetic-resource",1,0,0]';
    const c = 'cat:v1:["fixture","synthetic-resource",2,1,0]';
    window.EIGETSU_SHARED_CATALOGUE = { schemaVersion: 1,
      entries: [
        { id: a, label: 'Synthetic scene line A', evidence: { grade: 'verified', locators: ['fixture row 0'] } },
        { id: b, label: 'Synthetic scene line B', evidence: { grade: 'verified', locators: ['fixture row 1'] } },
        { id: c, label: 'Unresolved synthetic line', evidence: { grade: 'unknown', locators: ['fixture row 2'] } }
      ],
      runs: [{ id: 'fixture-run', label: 'Observed synthetic scene', observedGroup: 'fixture-group', sourceGroup: 4,
        chapterLabel: 'Synthetic chapter', chapterEvidence: { grade: 'verified' }, entryIds: [a, b],
        evidence: { grade: 'verified', locators: ['fixture run rows 0-1'] } }], links: [] };
    window.__selectedCatalogueEntry = '';
    window.addEventListener('eigetsu-catalogue-entry', event => window.__selectedCatalogueEntry = event.detail.entryId);
    window.dispatchEvent(new Event('eigetsu-catalogue-change'));
    return { a, b, c };
  })()`);
  const sharedTree = await evaluate(`(() => {
    const tree = document.getElementById('catalogue-reader-nav');
    const entries = [...tree.querySelectorAll('.catalogue-tree-entry')];
    entries[0]?.click();
    return { visible: !tree.hidden, labels: entries.map(item => item.textContent), ids: entries.map(item => item.dataset.entryId),
      selected: window.__selectedCatalogueEntry, ariaCurrent: entries[0]?.getAttribute('aria-current'),
      storyVisible: !document.getElementById('catalogue-story-nav').hidden,
      researchVisible: !document.getElementById('catalogue-research-nav').hidden };
  })()`);
  assert.equal(sharedTree.visible, true);
  assert.deepEqual(sharedTree.labels, ["Synthetic scene line A", "Synthetic scene line B", "Unresolved synthetic line"]);
  // These entries have no verified lines, so they are listed but not controls.
  assert.equal(await evaluate("document.querySelectorAll('#catalogue-reader-nav button.catalogue-tree-entry').length"), 0);
  assert.equal(sharedTree.selected, "");
  assert.equal(sharedTree.ariaCurrent, null);
  assert.equal(sharedTree.storyVisible, true);
  assert.equal(sharedTree.researchVisible, true);
  await evaluate("document.getElementById('catalogue-raw-order').checked = true; document.getElementById('catalogue-raw-order').dispatchEvent(new Event('change'))");
  assert.equal(await evaluate("document.getElementById('catalogue-research-nav').textContent.includes('Catalogue evidence by observed run')"), true);
  await evaluate("document.getElementById('catalogue-raw-order').checked = false; document.getElementById('catalogue-raw-order').dispatchEvent(new Event('change'))");
  const inject = `(() => { const bytes = Uint8Array.from(atob(${JSON.stringify(encoded)}), c => c.charCodeAt(0)); const file = new File([bytes], 'synthetic-reader-reload.bin'); const input = document.querySelector('#file-input'); const data = new DataTransfer(); data.items.add(file); Object.defineProperty(input, 'files', { value: data.files, configurable: true }); input.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`;
  await evaluate(inject);
  await waitFor(() => evaluate("window.DialogueFatesr.state.ids.length > 0 && window.DialogueFatesr.sourceSelection().committed?.kind === 'file'"), "first synthetic local load", 30000);
  const target = await evaluate("window.DialogueFatesr.state.ids[Math.floor(window.DialogueFatesr.state.ids.length / 2)]");
  const hash = await evaluate(`window.DialogueReaderState.deepLinkHash({ type: 'line', value: ${JSON.stringify(target)} })`);
  await evaluate(`history.replaceState(null, '', location.pathname + ${JSON.stringify(hash)})`);
  await send("Page.reload", { ignoreCache: true });
  await boot();
  const startupHash = await evaluate("location.hash");
  assert.equal(startupHash, hash, "the source startup path must leave the pending local Reader link intact");
  const pendingAtBoot = await evaluate("DialogueFatesr.readerDeepLinkPending()");
  await evaluate(inject);
  try {
    await waitFor(() => evaluate(`window.DialogueFatesr.state.lastLineId === ${JSON.stringify(target)} && window.DialogueFatesr.state.mode === 'reader'`), "local deep-link restore after source reinitialization", 30000);
  } catch (error) {
    const diagnostic = await evaluate(`({ line: DialogueFatesr.state.lastLineId, mode: DialogueFatesr.state.mode, hash: location.hash,
      count: DialogueFatesr.state.ids.length, source: DialogueFatesr.sourceSelection(), status: document.getElementById('folder-status').textContent,
      toast: document.getElementById('toast').textContent, target: ${JSON.stringify(target)} })`);
    throw new Error(error.message + " pending=" + JSON.stringify(pendingAtBoot) + " " + JSON.stringify(diagnostic));
  }
  const localSnapshot = await evaluate(`(() => ({ hash: location.hash, line: DialogueFatesr.state.lastLineId,
    index: DialogueFatesr.state.ids.indexOf(${JSON.stringify(target)}), anchor: DialogueFatesr.state.readerAnchor,
    visible: !!document.querySelector('.reader-line[data-index="' + DialogueFatesr.state.ids.indexOf(${JSON.stringify(target)}) + '"]') }))()`);
  assert.equal(localSnapshot.hash, hash);
  assert.equal(localSnapshot.line, target);
  assert.equal(localSnapshot.anchor, localSnapshot.index);
  assert.equal(localSnapshot.visible, true);

  // Search stays within the current Reader section, reports empty results,
  // and can be cleared without leaving the synthetic local corpus.
  const searchProbe = await evaluate(`(() => {
    const input = document.getElementById('reader-search-input');
    return { label: input.labels?.[0]?.textContent || input.getAttribute('aria-label'),
      controls: input.getAttribute('aria-controls'), section: DialogueFatesr.state.readerChapter,
      total: DialogueFatesr.state.filtered.length,
      query: DialogueFatesr.state.keys[DialogueFatesr.state.filtered[0]].slice(0, 4) };
  })()`);
  assert.equal(searchProbe.controls, "result-list");
  assert.ok(searchProbe.section);
  await evaluate(`(() => { const input = document.getElementById('reader-search-input'); input.value = ${JSON.stringify(searchProbe.query)}; input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await waitFor(() => evaluate("DialogueFatesr.state.query.length > 0 && DialogueFatesr.state.filtered.length > 0"), "Reader search matches synthetic line");
  await evaluate("document.getElementById('reader-search-input').value = 'no-synthetic-line-can-match-987654'; document.getElementById('reader-search-input').dispatchEvent(new Event('input', { bubbles: true }))");
  await waitFor(() => evaluate("DialogueFatesr.state.query.startsWith('no-synthetic') && DialogueFatesr.state.filtered.length === 0"), "Reader no-match state");
  assert.match(await evaluate("document.getElementById('reader-search-status').textContent"), /No matching lines/);
  await evaluate("document.getElementById('reader-search-input').focus()");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
  assert.equal(await evaluate("document.activeElement.id"), "reader-search-clear");
  await evaluate("document.getElementById('reader-search-clear').click()");
  await waitFor(() => evaluate("DialogueFatesr.state.query === '' && DialogueFatesr.state.filtered.length > 0"), "Reader clear search");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  const responsive = await evaluate(`(() => {
    const box = document.getElementById('reader-search-input').getBoundingClientRect();
    return { right: box.right, viewport: innerWidth, clearType: document.getElementById('reader-search-clear').type,
      statusRole: document.getElementById('reader-search-status').getAttribute('role') };
  })()`);
  assert.ok(responsive.right <= responsive.viewport);
  assert.equal(responsive.clearType, "button");
  assert.equal(responsive.statusRole, "status");
}

test("Reader deep links survive hosted and local fixture reloads in the source entry", { timeout: 120000 }, async t => {
  await checkEntry(t, { path: "/tools/dialogue-viewer/fatesr.html" });
});

test("Reader deep links survive hosted and local fixture reloads in the published entry", { timeout: 120000 }, async t => {
  await checkEntry(t, { path: "/website/dialogue/" });
});
