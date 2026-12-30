// SPDX-License-Identifier: GPL-3.0-only
// Browser regression for #259: context-aware status bar.
// Covers model/texture/movie states, folder/catalog switching,
// authoritative folder/index status, and a real deferred async completion.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp, readFile, realpath, rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {browserAssets} from "../tools/modules.mjs";

function assertModelCounts(text) {
  assert.match(text, /^Vertices \d+ · Triangles \d+$/);
  const [v, t] = text.match(/\d+/g).map(Number);
  assert.ok(v > 0 && t > 0);
  return {vertices: v, triangles: t};
}

test("status bar is context-aware across preview, folder/catalog and deferred completion", {timeout:180000}, async t => {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "status-bar-259-"));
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
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("status-bar-259-")) throw Error("Unexpected profile path");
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
  const status = () => evaluate(`(() => {
    const q = id => document.querySelector(id);
    const counts = q('#status-counts').textContent;
    const folder = q('#status-folder').textContent;
    const indexing = q('#status-indexing').textContent;
    const cache = q('#status-cache').textContent;
    const tab = document.querySelector('.workspace')?.dataset.libraryView || '';
    const previewHidden = q('#preview-panel')?.hidden;
    const folderHidden = q('#folder-panel')?.hidden;
    const catalogHidden = q('#catalog-panel')?.hidden;
    const kind = q('#kind-label')?.textContent || '';
    const title = q('#asset-title')?.textContent || '';
    return {counts, folder, indexing, cache, tab, previewHidden, folderHidden, catalogHidden, kind, title};
  })()`);

  await send("Page.navigate", {url: "http://127.0.0.1:" + server.address().port + "/"});
  await wait("!!document.querySelector('#folder-tab') && !document.querySelector('#folder-remember')?.disabled", "viewer ready");
  await wait("document.querySelector('.workspace')?.dataset.libraryView === 'folder'", "folder landing");
  {
    const s = await status();
    assert.equal(s.tab, "folder");
    assert.equal(s.folderHidden, false);
    assert.equal(s.previewHidden, true);
    assert.equal(s.counts, "Preview not active");
    assert.equal(s.folder, "No folder");
    assert.equal(s.indexing, "Indexing: -");
    assert.equal(s.cache, "Index not saved");
  }

  await evaluate("document.querySelector('#try-sample')?.click();true");
  await wait("document.querySelector('#asset-title')?.textContent === 'Procedural gate'", "sample model loaded");
  const model = await status();
  assert.equal(model.tab, "files");
  assert.equal(model.previewHidden, false);
  assert.equal(model.kind, "Model");
  const modelCounts = assertModelCounts(model.counts);
  assert.deepEqual(modelCounts, {vertices: 336, triangles: 168});

  await evaluate("document.querySelector('#folder-tab')?.click();true");
  await wait("document.querySelector('.workspace')?.dataset.libraryView === 'folder'", "folder workspace");
  {
    const s = await status();
    assert.equal(s.previewHidden, true);
    assert.equal(s.folderHidden, false);
    assert.equal(s.counts, "Preview not active");
    assert.equal(s.folder, "No folder");
    assert.equal(s.indexing, "Indexing: -");
    assert.equal(s.cache, "Index not saved");
  }

  // Real deferred async completion after switching workspaces.
  await evaluate("document.querySelector('#preview-shortcut')?.click();true");
  await wait("document.querySelector('.workspace')?.dataset.libraryView === 'files'", "files before deferred");
  await evaluate(`(() => {
    const orig = Blob.prototype.arrayBuffer;
    window.__deferredRead = {calls:0, resolve:null, orig};
    Blob.prototype.arrayBuffer = function() {
      if (!this.name || !String(this.name).endsWith('.g1m')) return orig.call(this);
      window.__deferredRead.calls++;
      return new Promise(r => { window.__deferredRead.resolve = () => r(orig.call(this)); });
    };
    const input = document.querySelector('#file-input');
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array([1,2,3,4])], 'broken.g1m', {type: 'application/octet-stream'}));
    input.files = dt.files;
    input.dispatchEvent(new Event('change', {bubbles:true}));
    return true;
  })()`);
  await wait("window.__deferredRead && window.__deferredRead.calls > 0 && typeof window.__deferredRead.resolve === 'function'", "deferred read pending");
  await evaluate("document.querySelector('#folder-tab')?.click();true");
  await wait("document.querySelector('.workspace')?.dataset.libraryView === 'folder'", "folder during deferred");
  {
    const s = await status();
    assert.equal(s.tab, "folder");
    assert.equal(s.previewHidden, true);
    assert.equal(s.counts, "Preview not active");
    assert.equal(s.folder, "No folder");
  }
  await evaluate(`(async () => { const d = window.__deferredRead; if (d?.resolve) d.resolve(); Blob.prototype.arrayBuffer = d.orig; })()`);
  await new Promise(r => setTimeout(r, 500));
  {
    const s = await status();
    assert.equal(s.tab, "folder");
    assert.equal(s.previewHidden, true);
    assert.equal(s.counts, "Preview not active");
    assert.equal(s.folder, "No folder");
    assert.equal(s.indexing, "Indexing: -");
  }

  await evaluate("document.querySelector('#catalog-tab')?.click();true");
  await wait("document.querySelector('.workspace')?.dataset.libraryView === 'catalog'", "catalog workspace");
  {
    const s = await status();
    assert.equal(s.tab, "catalog");
    assert.equal(s.previewHidden, true);
    assert.equal(s.catalogHidden, false);
    assert.equal(s.counts, "Preview not active");
  }

  await evaluate("document.querySelector('#preview-shortcut')?.click();true");
  await wait("document.querySelector('.workspace')?.dataset.libraryView === 'files' && document.querySelector('#asset-title')?.textContent === 'Procedural gate'", "preview restored");
  {
    const s = await status();
    assert.equal(s.previewHidden, false);
    assert.equal(s.kind, "Model");
    assert.deepEqual(assertModelCounts(s.counts), modelCounts);
    assert.equal(s.title, "Procedural gate");
  }

  await evaluate("document.querySelector('[data-session-id=\"demo-texture\"] .asset-row')?.click();true");
  await wait("document.querySelector('#asset-title')?.textContent === 'Wave pattern'", "texture selected");
  {
    const s = await status();
    assert.equal(s.previewHidden, false);
    assert.equal(s.kind, "Texture");
    assert.equal(s.counts, "Texture preview");
  }
  await evaluate("document.querySelector('#folder-tab')?.click();true");
  await wait("document.querySelector('.workspace')?.dataset.libraryView === 'folder'", "folder from texture");
  assert.equal((await status()).counts, "Preview not active");
  await evaluate("document.querySelector('#catalog-tab')?.click();true");
  await wait("document.querySelector('.workspace')?.dataset.libraryView === 'catalog'", "catalog from texture");
  assert.equal((await status()).counts, "Preview not active");
  await evaluate("document.querySelector('#preview-shortcut')?.click();true");
  await wait("document.querySelector('.workspace')?.dataset.libraryView === 'files' && document.querySelector('#asset-title')?.textContent === 'Wave pattern'", "texture restored");
  {
    const s = await status();
    assert.equal(s.kind, "Texture");
    assert.equal(s.counts, "Texture preview");
  }

  // Synthetic movie status (browser runtime): generate WebM, feed via folder-input,
  // open through folder flow (same fixture pattern as local-cinema.browser.mjs).
  const movie = await evaluate(`(async () => {
    const c = document.createElement('canvas'); c.width = 64; c.height = 48;
    const ctx = c.getContext('2d'), stream = c.captureStream(15);
    if (typeof MediaRecorder !== 'function' || !MediaRecorder.isTypeSupported('video/webm')) return {supported:false};
    const rec = new MediaRecorder(stream, {mimeType:'video/webm'}), chunks = [];
    rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    const done = new Promise(r => rec.onstop = r);
    rec.start();
    const start = performance.now();
    while (performance.now() - start < 2000) {
      ctx.fillStyle = Math.floor(performance.now()/100)%2 ? '#345' : '#789';
      ctx.fillRect(0,0,64,48);
      await new Promise(r => setTimeout(r, 30));
    }
    rec.stop(); await done; stream.getTracks().forEach(t => t.stop());
    const dt = new DataTransfer();
    dt.items.add(new File(chunks, '11111111.bin', {type:'video/webm'}));
    const input = document.querySelector('#folder-input');
    input.files = dt.files;
    input.dispatchEvent(new Event('change', {bubbles:true}));
    return {supported:true};
  })()`);
  if (!movie.supported) {
    t.diagnostic('MediaRecorder WebM not available; movie runtime case skipped');
  } else {
    await wait("Array.from(document.querySelectorAll('.asset-row')).some(e=>e.textContent.includes('11111111'))", 'movie row');
    await evaluate("Array.from(document.querySelectorAll('.asset-row')).find(e=>e.textContent.includes('11111111')).click(); true");
    await wait("!document.querySelector('#folder-selection-open')?.disabled", 'movie row selected');
    await evaluate("document.querySelector('#folder-selection-open').click(); true");
    await wait("!document.querySelector('#movie-video')?.hidden && document.querySelector('#kind-label')?.textContent === 'Movie'", 'movie preview shown');
    {
      const s = await status();
      assert.equal(s.previewHidden, false);
      assert.equal(s.kind, 'Movie');
      assert.equal(s.counts, 'Movie preview');
    }
    await evaluate("document.querySelector('#folder-tab')?.click();true");
    await wait("document.querySelector('.workspace')?.dataset.libraryView === 'folder'", "folder from movie");
    assert.equal((await status()).counts, "Preview not active");
    await evaluate("document.querySelector('#catalog-tab')?.click();true");
    await wait("document.querySelector('.workspace')?.dataset.libraryView === 'catalog'", "catalog from movie");
    assert.equal((await status()).counts, "Preview not active");
    await evaluate("document.querySelector('#preview-shortcut')?.click();true");
    await wait("document.querySelector('.workspace')?.dataset.libraryView === 'files' && document.querySelector('#kind-label')?.textContent === 'Movie'", "movie restored");
    {
      const s = await status();
      assert.equal(s.kind, 'Movie');
      assert.equal(s.counts, 'Movie preview');
    }
  }

  await evaluate("document.querySelector('#clear')?.click();true");
  await wait("document.querySelector('.workspace')?.dataset.libraryView === 'files' && document.querySelector('#asset-title')?.textContent", "cleared to files");
  {
    const s = await status();
    assert.equal(s.previewHidden, false);
    if (s.kind === "Model") assertModelCounts(s.counts);
    else if (s.kind === "Texture") assert.equal(s.counts, "Texture preview");
    else assert.fail("unexpected fallback kind: " + s.kind);
  }
});
