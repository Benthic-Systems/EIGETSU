// Synthetic shared-catalogue UI acceptance for the source page and generated
// website copy. No native ARCH or game dialogue is used.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { connectCDP, findChromium, launchChromium, waitFor } from "../../eigetsu-asset-viewer/tools/browser-harness.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..", "..");
const mime = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" };
function serve(root) {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://127.0.0.1");
      let target = path.join(root, decodeURIComponent(url.pathname));
      if (!target.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
      const isDirectory = await (await import("node:fs/promises")).stat(target).then(s => s.isDirectory()).catch(() => false);
      if (isDirectory) target = path.join(target, "index.html");
      res.writeHead(200, { "Content-Type": mime[path.extname(target).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-store" });
      res.end(await readFile(target));
    } catch { if (!res.headersSent) res.writeHead(404); res.end("not found"); }
  });
  return new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(server)));
}

async function checkEntry(t, entry) {
  const executable = await findChromium();
  const server = await serve(repoRoot);
  const profile = await mkdtemp(path.join(os.tmpdir(), "eigetsu-catalogue-"));
  let cdp, launched;
  t.after(async () => {
    try { if (cdp) await cdp.call("Browser.close"); } catch {}
    try { cdp?.close(); } catch {}
    if (launched?.browser && launched.browser.exitCode === null) launched.browser.kill();
    if (launched) await Promise.race([launched.exited, new Promise(resolve => setTimeout(resolve, 3000))]);
    await new Promise(resolve => server.close(resolve));
    await rm(profile, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 });
  });
  launched = await launchChromium(executable, profile, { args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  cdp = await connectCDP(launched.endpoint);
  const { targetId } = await cdp.call("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp.call("Target.attachToTarget", { targetId, flatten: true });
  const send = (method, params = {}) => cdp.call(method, params, sessionId);
  const evaluate = async expression => {
    const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  };
  await send("Page.enable"); await send("Runtime.enable");
  const navigation = await send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}${entry.path}` });
  await waitFor(() => evaluate("document.readyState === 'complete'"), "page load");
  const boot = await evaluate("({ready:document.readyState, url:location.href, title:document.title, viewer:!!window.DialogueFatesr, scripts:Array.from(document.scripts).map(s=>s.src)})");
  assert.equal(boot.viewer, true, JSON.stringify({ navigation, boot }));
  await evaluate(`(() => {
    const summary = { rows: Array.from({length:457}, (_, i) => ({ nativeRow:i, titleKey:i, nativeGroup:1, variant:0, rawFlag:1, titles:[{language:'en',text:'Synthetic '+i}], identity:{table:'summary-metadata',archiveOrdinal:20352} })) };
    const titleRows = Array.from({length:601}, (_, i) => ({ titleRow:i, text:'Synthetic movie '+i, record:{nativeRow:i%201}, identity:{table:'cinematic-title-pointers',archiveOrdinal:21224} }));
    window.EIGETSU_SHARED_CATALOGUE = DialogueNativeCatalogueIntegration.makeCatalogue({profileId:'synthetic', summary, cinematic:{titleRows}});
    dispatchEvent(new CustomEvent('eigetsu-catalogue-change'));
  })()`);
  for (const mode of ["story", "reader", "research"]) {
    const snapshot = await evaluate(`(() => { document.querySelector('[data-mode="${mode}"]').click(); const tree=document.getElementById('catalogue-${mode}-nav'); return {hidden:tree.hidden, entries:tree.querySelectorAll('.catalogue-tree-entry').length, buttons:tree.querySelectorAll('button.catalogue-tree-entry').length, first:tree.querySelector('.catalogue-tree-entry')?.textContent}; })()`);
    assert.equal(snapshot.hidden, false, `${mode} catalogue is visible`);
    assert.equal(snapshot.entries, 72, `${mode} preserves all observed menu occurrences`);
    assert.equal(snapshot.buttons, 0, `${mode} offers no control without a verified line`);
    assert.match(snapshot.first, /M60/);
  }
  await evaluate("document.querySelector('[data-mode=research]').click(); document.getElementById('catalogue-raw-order').checked=true; document.getElementById('catalogue-raw-order').dispatchEvent(new Event('change'))");

  const presentations = await evaluate("(() => { const out=[]; for(const mode of ['story','reader','research']) { document.querySelector('[data-mode='+mode+']').click(); if(mode==='research'){ for(const id of ['catalogue-raw-order','catalogue-native-order']){const c=document.getElementById(id);c.checked=false;c.dispatchEvent(new Event('change'));} } const tree=document.getElementById('catalogue-'+mode+'-nav'); out.push({chapters:Array.from(tree.querySelectorAll('.catalogue-tree-chapter > summary')).map(x=>x.textContent),runs:Array.from(tree.querySelectorAll('.catalogue-tree-scene > summary')).map(x=>x.textContent)}); } return out; })()");
  for (const view of presentations) {
    assert.deepEqual(view.chapters, ["Prologue", "Chapter V", "Final Chapter"]);
    assert.deepEqual(view.runs.map(label => label.replace(/ · \d+ entries$/, "")), ["Observed run A", "Observed run A", "Observed run B", "Observed run A", "Observed run B", "Observed run C"]);
  }
  await evaluate("document.getElementById('catalogue-raw-order').checked=true; document.getElementById('catalogue-raw-order').dispatchEvent(new Event('change'))");
  const raw = await evaluate("document.querySelector('#catalogue-research-nav .catalogue-tree-entry').textContent");
  assert.match(raw, /cat:v1:/);
  assert.match(raw, /verified/);
  const rawRuns = await evaluate("({count:document.querySelectorAll('#catalogue-research-nav .catalogue-tree-scene').length, labels:Array.from(document.querySelectorAll('#catalogue-research-nav .catalogue-tree-scene > summary')).map(node=>node.textContent)})");
  assert.equal(rawRuns.count, 6);
  assert.ok(rawRuns.labels.every(label => label.startsWith("Observed run group-")));
  await evaluate("document.getElementById('catalogue-raw-order').checked=false; document.getElementById('catalogue-native-order').checked=true; document.getElementById('catalogue-native-order').dispatchEvent(new Event('change'))");
  const nativeRows = await evaluate("({labels:Array.from(document.querySelectorAll('#catalogue-research-nav .catalogue-tree-scene > summary')).map(node=>node.textContent), groups:Array.from(document.querySelectorAll('#catalogue-research-nav .catalogue-tree-scene')).map(scene=>Array.from(scene.querySelectorAll('.catalogue-tree-entry')).map(button=>button.textContent))})");
  assert.equal(nativeRows.labels.filter(label => label.includes('Dialogue title keys')).length, 1);
  assert.equal(nativeRows.labels.filter(label => label.includes('Movie title keys')).length, 1);
  assert.ok(nativeRows.groups[0].every(label => label.includes('D')));
  assert.ok(nativeRows.groups[1].every(label => label.includes('M')));
  await evaluate("window.DialogueFatesr.state.nativeAnchorRows=[{eventId:'BT00_00_000',word4:5957,scriptOrdinal:23513,lineIndex:6456,nativeRowIdentity:'synthetic-native-row',texts:['Synthetic Japanese','Synthetic English','Synthetic Korean','Synthetic Chinese simplified','Synthetic Chinese traditional']}]; dispatchEvent(new CustomEvent('eigetsu-catalogue-change'))");
  await evaluate("document.querySelector('[data-mode=reader]').click(); Array.from(document.querySelectorAll('#catalogue-reader-nav button.catalogue-tree-entry')).find(button => button.textContent.includes('D500')).click()");
  const reader = await evaluate("({status:document.getElementById('catalogue-reader-status').textContent, body:document.getElementById('catalogue-reader-detail-body').textContent, raw:document.getElementById('catalogue-reader-detail-raw').textContent, count:document.getElementById('result-count').textContent, order:document.getElementById('reader-order-note').textContent})");
  assert.doesNotMatch(reader.body, /BT00_00_000/);
  assert.match(reader.raw, /BT00_00_000/);
  assert.match(reader.status, /1 of 1 verified anchors shown · 1 expected/);
  assert.equal(reader.count, "1");
  assert.match(reader.order, /Verified anchor lines · not a complete scene/);
  assert.match(reader.body, /Synthetic English/);
  await evaluate("(()=>{const input=document.getElementById('reader-search-input'); input.value='Synthetic Korean'; input.dispatchEvent(new Event('input'));})()");
  await new Promise(resolve=>setTimeout(resolve,160));
  assert.equal(await evaluate("document.getElementById('result-count').textContent"), "1");
  await evaluate("(()=>{const input=document.getElementById('reader-search-input'); input.value='no such anchor'; input.dispatchEvent(new Event('input'));})()");
  await new Promise(resolve=>setTimeout(resolve,160));
  assert.equal(await evaluate("document.getElementById('result-count').textContent"), "0");
  await evaluate("document.getElementById('reader-search-clear').click()");
  await evaluate("const language=document.getElementById('reader-language'); language.value='2'; language.dispatchEvent(new Event('change'))");
  const localized = await evaluate("document.getElementById('catalogue-reader-detail-body').textContent");
  assert.match(localized, /Synthetic Korean/);
  await evaluate(`(() => { const input=document.getElementById('catalogue-archive-input'); const transfer=new DataTransfer(); transfer.items.add(new File(['not an archive'], 'unsupported.bin')); Object.defineProperty(input, 'files', {configurable:true,value:transfer.files}); input.dispatchEvent(new Event('change')); })()`);
  await waitFor(() => evaluate("document.getElementById('catalogue-archive-status').textContent.includes('This archive cannot be used')"), "unsupported archive fallback");
  const fallback = await evaluate("({available:!!window.EIGETSU_SHARED_CATALOGUE, hidden:document.getElementById('catalogue-research-nav').hidden, lines:window.DialogueFatesr.state.nativeAnchorRows.length, detailHidden:document.getElementById('catalogue-reader-detail').hidden, legacyHidden:document.getElementById('result-list').hidden, text:document.getElementById('catalogue-archive-status').textContent})");
  // A rejected archive changes nothing but the status.
  assert.equal(fallback.available, true);
  assert.equal(fallback.hidden, false);
  assert.equal(fallback.lines, 1);
  assert.equal(fallback.detailHidden, false);
  assert.match(fallback.text, /Story and Reader contents still work/);
}

test("source and generated site show the shared order and unsupported-archive fallback", async t => {
  await checkEntry(t, { path: "/tools/dialogue-viewer/fatesr.html" });
  await checkEntry(t, { path: "/website/dialogue/" });
});
