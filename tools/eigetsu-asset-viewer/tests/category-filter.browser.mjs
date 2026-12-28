// SPDX-License-Identifier: GPL-3.0-only
// Synthetic browser test for catalog category filter (base + inventory),
// including reset/search/empty states.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp, readFile, realpath, rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {browserAssets} from "../tools/modules.mjs";

function catalogEntry(over = {}) {
  return {
    source: "a/0x0001.fdata", offset: 16, file_id: "2d442b8d", type_id: "563bdef1",
    bytes: 160, sha256: "a".repeat(64), output: "payloads/a/0x0001/000000000010_2d442b8d.g1m", ...over
  };
}

test("category filter works for base catalog and inventory", {timeout:180000}, async t => {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "category-filter-"));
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
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("category-filter-")) throw Error("Unexpected profile path");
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
  const setSelect = async (selector, value) => evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    el.value = ${JSON.stringify(value)};
    el.dispatchEvent(new Event("change", {bubbles: true}));
    return el.value;
  })()`);

  await send("Page.navigate", {url: "http://127.0.0.1:" + server.address().port + "/#mode=standard"});
  await wait("!!document.querySelector('#filter-category') && !document.querySelector('#folder-remember')?.disabled", "viewer ready");
  await evaluate("document.querySelector('#catalog-tab').click();true");
  await wait("document.querySelector('#catalog-tab').getAttribute('aria-pressed') === 'true'", "catalog tab");

  // Base catalog: standard mode shows scene reference (model) + cinematic label (movie).
  const baseNames = await evaluate('[...document.querySelectorAll(".asset-row .asset-name")].map(x=>x.textContent)');
  assert.ok(baseNames.some(n => /Saber scene reference/.test(n)), "base catalog shows scene reference");
  assert.ok(baseNames.some(n => /A Wish/.test(n) || /Cinematic/.test(n)), "base catalog shows cinematic label");
  assert.equal(await evaluate("document.querySelector('#filter-category').value"), "", "default is All categories");

  // Category: Models only.
  await setSelect("#filter-category", "models");
  const modelNames = await evaluate('[...document.querySelectorAll(".asset-row .asset-name")].map(x=>x.textContent)');
  assert.ok(modelNames.some(n => /Saber scene reference/.test(n)), "models category keeps scene reference");
  assert.ok(!modelNames.some(n => /A Wish/.test(n) || /Cinematic/.test(n)), "models category hides cinematic label");
  assert.equal(await evaluate('document.querySelector(".empty-list")?.textContent ?? ""'), "");

  // Category: Movies only.
  await setSelect("#filter-category", "movies");
  const movieNames = await evaluate('[...document.querySelectorAll(".asset-row .asset-name")].map(x=>x.textContent)');
  assert.ok(movieNames.some(n => /A Wish/.test(n) || /Cinematic/.test(n)), "movies category keeps cinematic label");
  assert.ok(!movieNames.some(n => /Saber scene reference/.test(n)), "movies category hides model reference");

  // Empty state for a category with no base entries.
  await setSelect("#filter-category", "textures");
  assert.equal(await evaluate('document.querySelectorAll(".asset-row").length'), 0);
  assert.match(await evaluate('document.querySelector(".empty-list")?.textContent ?? ""'), /No matching catalog entries/);

  // Search + category combination -> empty state.
  await setSelect("#filter-category", "models");
  await evaluate(`(() => { const s = document.querySelector('#search'); s.value = 'zzzz-no-match'; s.dispatchEvent(new Event('input', {bubbles:true})); })()`);
  await wait("document.querySelectorAll('.asset-row').length === 0", "search+category empty");
  assert.match(await evaluate('document.querySelector(".empty-list")?.textContent ?? ""'), /No matching catalog entries/);

  // Reset: clear search and set category back to All.
  await evaluate(`(() => { const s = document.querySelector('#search'); s.value = ''; s.dispatchEvent(new Event('input', {bubbles:true})); })()`);
  await setSelect("#filter-category", "");
  const resetNames = await evaluate('[...document.querySelectorAll(".asset-row .asset-name")].map(x=>x.textContent)');
  assert.ok(resetNames.some(n => /Saber scene reference/.test(n)), "reset restores model reference");
  assert.ok(resetNames.some(n => /A Wish/.test(n) || /Cinematic/.test(n)), "reset restores cinematic label");

  // Inventory (synthetic) with mixed extensions.
  const loadInventory = async (files) => evaluate(`(() => {
    const transfer = new DataTransfer();
    for (const [name, lines] of ${JSON.stringify(files)}) transfer.items.add(new File([lines.join("\\n") + "\\n"], name));
    const input = document.querySelector("#catalog-input");
    input.files = transfer.files; input.dispatchEvent(new Event("change"));
  })()`);
  await loadInventory([
    ["entries.jsonl", [
      JSON.stringify(catalogEntry({file_id:"11111111", type_id:"563bdef1", sha256:"1".repeat(64), output:"payloads/a/0x0001/000000000010_11111111.g1m"})),
      JSON.stringify(catalogEntry({file_id:"22222222", type_id:"afbec60c", sha256:"2".repeat(64), output:"payloads/a/0x0001/000000000020_22222222.g1t"})),
      JSON.stringify(catalogEntry({file_id:"33333333", type_id:"00000000", sha256:"3".repeat(64), output:"payloads/a/0x0001/000000000030_33333333.bin"})),
      JSON.stringify(catalogEntry({file_id:"44444444", type_id:"00000000", sha256:"4".repeat(64), output:"payloads/a/0x0001/000000000040_44444444.g1a"})),
    ]],
    ["archives.jsonl", [JSON.stringify({source:"a/0x0001.fdata", bytes: 100, sha256:"b".repeat(64), unchanged:true, extracted:4, errors:0})]]
  ]);
  await wait("document.querySelector('#catalog-import-status').textContent.includes('4 entries')", "inventory loaded");
  const invAll = await evaluate('[...document.querySelectorAll(".asset-row .asset-name")].map(x=>x.textContent)');
  assert.equal(invAll.length, 4, "all inventory rows visible");

  await setSelect("#filter-category", "models");
  const invModels = await evaluate('[...document.querySelectorAll(".asset-row .asset-name")].map(x=>x.textContent)');
  assert.deepEqual(invModels.map(n => n.endsWith(".g1m")), [true]);
  assert.equal(invModels.length, 1);

  await setSelect("#filter-category", "textures");
  const invTex = await evaluate('[...document.querySelectorAll(".asset-row .asset-name")].map(x=>x.textContent)');
  assert.deepEqual(invTex.map(n => n.endsWith(".g1t")), [true]);

  await setSelect("#filter-category", "movies");
  const invMovies = await evaluate('[...document.querySelectorAll(".asset-row .asset-name")].map(x=>x.textContent)');
  assert.deepEqual(invMovies.map(n => n.endsWith(".bin")), [true]);

  await setSelect("#filter-category", "other-supported");
  const invOther = await evaluate('[...document.querySelectorAll(".asset-row .asset-name")].map(x=>x.textContent)');
  assert.deepEqual(invOther.map(n => n.endsWith(".g1a")), [true]);

  // Search within category -> empty state.
  await setSelect("#filter-category", "models");
  await evaluate(`(() => { const s = document.querySelector('#search'); s.value = '22222222'; s.dispatchEvent(new Event('input', {bubbles:true})); })()`);
  await wait("document.querySelectorAll('.asset-row').length === 0", "inventory search+category empty");
  assert.match(await evaluate('document.querySelector(".empty-list")?.textContent ?? ""'), /No matching catalog entries/);

  // Reset restores inventory rows.
  await evaluate(`(() => { const s = document.querySelector('#search'); s.value = ''; s.dispatchEvent(new Event('input', {bubbles:true})); })()`);
  await setSelect("#filter-category", "");
  const invReset = await evaluate('[...document.querySelectorAll(".asset-row .asset-name")].map(x=>x.textContent)');
  assert.equal(invReset.length, 4, "reset restores all inventory rows");
});
