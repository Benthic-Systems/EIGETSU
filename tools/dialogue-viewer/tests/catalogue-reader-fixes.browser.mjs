// Synthetic acceptance for the selected-anchor Reader corrections and the
// automatic verified local ARCH catalogue path. No game archive or dialogue is
// used: every label, event and byte is invented test data.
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

async function openPage(t, entryPath, viewport = { width: 1920, height: 1080 }) {
  const executable = await findChromium();
  const server = await serve(repoRoot);
  const profile = await mkdtemp(path.join(os.tmpdir(), "eigetsu-anchor-reader-"));
  let cdp, launched;
  t.after(async () => {
    try { if (cdp) await cdp.call("Browser.close"); } catch {}
    try { cdp?.close(); } catch {}
    if (launched?.browser && launched.browser.exitCode === null) launched.browser.kill();
    if (launched) await Promise.race([launched.exited, new Promise(resolve => setTimeout(resolve, 3000))]);
    await new Promise(resolve => server.close(resolve));
    await rm(profile, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 });
  });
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
  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { ...viewport, deviceScaleFactor: 1, mobile: viewport.width < 700 });
  await send("Page.navigate", { url: "http://127.0.0.1:" + server.address().port + entryPath });
  await waitFor(() => evaluate("document.readyState === 'complete' && !!window.DialogueFatesr"), "viewer boot");
  return { send, evaluate, port: server.address().port };
}

// Builds a synthetic corpus where D2 native rows 20..24 sit at global corpus
// positions 5000..5004, so comparing native row ordinals to global positions
// cannot align the verified anchors or resolve their source nameplates.
const SET_SYNTHETIC_D2 = `(() => {
  const total = 6000;
  const ids = [], groupStarts = [], lineNumbers = [], eventIds = [], nameplates = [];
  const texts = [[], [], [], [], []];
  for (let i = 0; i < total; i++) {
    ids.push('fatesr/synthetic-170b1e1e.bin/19999/' + String(i).padStart(4, '0'));
    groupStarts.push(19999); lineNumbers.push(i); eventIds.push(null); nameplates.push(null);
    for (let l = 0; l < 5; l++) texts[l].push('Synthetic filler ' + i + ' lang ' + l);
  }
  const events = ['TEV00_01_000','TEV00_01_001','TEV00_01_002','TEV00_01_003','TEV00_01_004'];
  const slots = [1, 10, 50, 0, 999];
  const highs = [1, 10, 1, 10, 1];
  const lines = [];
  for (let k = 0; k < 5; k++) {
    const pos = 5000 + k, row = 20 + k;
    ids[pos] = 'fatesr/synthetic-170b1e1e.bin/20077/' + String(row).padStart(4, '0');
    groupStarts[pos] = 20077; lineNumbers[pos] = row; eventIds[pos] = events[k];
    const locale = ['Synthetic JA ' + k + ' ' + 'あ'.repeat(40), 'Synthetic EN ' + k + ' ' + 'alpha '.repeat(22),
      'Synthetic KO ' + k + ' ' + 'beta '.repeat(18), 'Synthetic HS ' + k, 'Synthetic HT ' + k];
    for (let l = 0; l < 5; l++) texts[l][pos] = locale[l];
    nameplates[pos] = slots[k] === 0 ? { code: 'ambiguous-slot', slot: 0 }
      : slots[k] === 999 ? { code: 'out-of-range', slot: 999 }
      : { code: 'ok', slot: slots[k], event: events[k] };
    lines.push({ menu: 'D2', scriptOrdinal: 22880, scriptHash: 'dc72c1af079ac9a2', eventId: events[k],
      word2: DialogueArch.ktHash(events[k]), word4: ((highs[k] & 0xffff) << 16) | (21 + k), lowKey: 21 + k,
      lineIndex: row, nativeRowIdentity: DialogueNativeCatalogue.PROFILE.id + '/dialogue/' + row,
      texts: locale, languageRows: [] });
  }
  const state = DialogueFatesr.state;
  Object.assign(state, { ids, groupStarts, lineNumbers, eventIds, texts, nameplates,
    nameplateTable: { strings: ['NP JA', 'NP EN', 'NP KO', 'NP HS', 'NP HT'].map(prefix => {
      const column = new Array(751).fill('');
      column[1] = prefix + ' One'; column[10] = prefix + ' Ten'; column[50] = prefix + ' Crowd';
      return column;
    }), tableIndices: [21247, 21248, 21249, 21250, 21251], slots: 751 },
    nameplateInfo: { available: true, reason: 'ok', profileId: 'synthetic-profile', groupStart: 20077, stats: {}, evidence: [] },
    sourceSize: 123, sourceName: 'synthetic-170b1e1e.bin', languages: ['ja','en','ko','zh-Hans','zh-Hant'] });
  state.nativeAnchorRows = lines;
  const summary = { rows: Array.from({ length: 457 }, (_, i) => ({ nativeRow: i, titleKey: i,
    nativeGroup: 1, variant: 0, rawFlag: 1, titles: [{ language: 'en', text: 'Synthetic ' + i }],
    identity: { table: 'summary-metadata', archiveOrdinal: 20352 } })) };
  const titleRows = Array.from({ length: 601 }, (_, i) => ({ titleRow: i, text: 'Synthetic movie ' + i,
    record: { nativeRow: i % 201 }, identity: { table: 'cinematic-title-pointers', archiveOrdinal: 21224 } }));
  window.EIGETSU_SHARED_CATALOGUE = DialogueNativeCatalogueIntegration.makeCatalogue(
    { profileId: 'synthetic-profile', summary, cinematic: { titleRows }, scriptJoins: [] });
  state.nativeAnchorRows = lines;
  dispatchEvent(new CustomEvent('eigetsu-catalogue-change'));
  window.DialogueFatesr.setMode('reader', { persist: false, silent: true });
  const visibility = document.getElementById('reader-visibility');
  visibility.value = 'always'; visibility.dispatchEvent(new Event('change'));
  const button = Array.from(document.querySelectorAll('#catalogue-reader-nav .catalogue-tree-entry'))
    .find(item => item.textContent.includes('D2'));
  button.click();
  return { count: document.getElementById('result-count').textContent,
    cards: document.querySelectorAll('#catalogue-reader-detail-body .catalogue-reader-line').length };
})()`;

test("selected D2 anchors align by exact identity, show source nameplates and scroll independently", async t => {
  for (const entry of ["/tools/dialogue-viewer/fatesr.html", "/website/dialogue/"]) {
    await t.test(entry, async t => {
      // Short enough that the five anchor lines overflow and must scroll.
      const { send, evaluate } = await openPage(t, entry, { width: 1920, height: 720 });
      const setup = await evaluate(SET_SYNTHETIC_D2);
      assert.equal(setup.count, "5");
      assert.equal(setup.cards, 5);
      const detail = await evaluate(`(() => {
        const cards = [...document.querySelectorAll('#catalogue-reader-detail-body .catalogue-reader-line')];
        const body = document.getElementById('catalogue-reader-detail-body');
        const panel = document.getElementById('catalogue-reader-detail');
        const sidebar = document.getElementById('sidebar');
        return {
          aligned: cards.map(c => c.dataset.anchorAligned),
          corpus: cards.map(c => c.dataset.corpusIndex),
          nameplates: cards.map(c => c.querySelector('.reader-nameplate .nameplate-name')?.textContent || ''),
          slots: cards.map(c => c.querySelector('.reader-nameplate')?.dataset.nameplateSource || ''),
          text: panel.textContent,
          listHidden: document.getElementById('result-list').hidden,
          emptyHidden: document.getElementById('empty-state').hidden,
          modeAttribute: document.documentElement.dataset.catalogueReader,
          panelWidth: Math.round(panel.getBoundingClientRect().width),
          bodyWidth: Math.round(body.getBoundingClientRect().width),
          bodyHeight: body.clientHeight, scrollHeight: body.scrollHeight,
          sidebarHeight: sidebar.clientHeight, sidebarScrollHeight: sidebar.scrollHeight,
          rowHeights: cards.map(c => Math.round(c.getBoundingClientRect().height)),
          primaryLineHeight: getComputedStyle(cards[0].querySelector('.reader-primary')).lineHeight,
          revealVisible: !!document.querySelector('#catalogue-reader-translation-4')?.textContent
        };
      })()`);
      assert.deepEqual(detail.aligned, ["true","true","true","true","true"]);
      assert.deepEqual(detail.corpus, ["5000","5001","5002","5003","5004"]);
      assert.deepEqual(detail.nameplates, ["NP EN One","NP EN Ten","NP EN Crowd","",""]);
      assert.deepEqual(detail.slots, ["arch-name-table","arch-name-table","arch-name-table","",""]);
      assert.doesNotMatch(detail.text, /Iori|Kaya/, "no inferred character names");
      assert.equal(detail.listHidden, true);
      assert.equal(detail.emptyHidden, true);
      assert.equal(detail.modeAttribute, "true");
      assert.ok(detail.panelWidth >= 760 && detail.panelWidth <= 900, "desktop measure 760-900px: " + detail.panelWidth);
      assert.ok(detail.scrollHeight > detail.bodyHeight + 40, "detail body must be scrollable");
      assert.ok(detail.sidebarScrollHeight > detail.sidebarHeight, "sidebar must be independently scrollable");
      assert.ok(detail.rowHeights.every(h => h < 190), "compact rows: " + detail.rowHeights);
      assert.equal(detail.revealVisible, true);

      // Wheel over the detail body scrolls only that document.
      const box = await evaluate(`(() => {
        const r = document.getElementById('catalogue-reader-detail-body').getBoundingClientRect();
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
      })()`);
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: box.x, y: box.y });
      await send("Input.dispatchMouseEvent", { type: "mouseWheel", x: box.x, y: box.y, deltaX: 0, deltaY: 320 });
      await new Promise(resolve => setTimeout(resolve, 120));
      const wheeled = await evaluate("({body:document.getElementById('catalogue-reader-detail-body').scrollTop, sidebar:document.getElementById('sidebar').scrollTop})");
      assert.ok(wheeled.body > 0, "wheel scrolls the anchor document");
      assert.equal(wheeled.sidebar, 0, "sidebar stays still while the anchor document scrolls");

      // Keyboard End reveals the last anchor line and its translation.
      await evaluate("document.getElementById('catalogue-reader-detail-body').focus()");
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "End", code: "End", windowsVirtualKeyCode: 35 });
      await send("Input.dispatchKeyEvent", { type: "keyUp", key: "End", code: "End", windowsVirtualKeyCode: 35 });
      await new Promise(resolve => setTimeout(resolve, 120));
      const end = await evaluate(`(() => {
        const body = document.getElementById('catalogue-reader-detail-body');
        const last = body.querySelector('.catalogue-reader-line:last-of-type');
        const tr = last && last.querySelector('.reader-secondary');
        const box = body.getBoundingClientRect(), lb = last.getBoundingClientRect(), tb = tr.getBoundingClientRect();
        return { scrollTop: body.scrollTop, max: body.scrollHeight - body.clientHeight,
          lastVisible: lb.bottom <= box.bottom + 2 && lb.top >= box.top - 2,
          translationVisible: !!tr && tb.bottom <= box.bottom + 2 && tb.top >= box.top - 2,
          sidebar: document.getElementById('sidebar').scrollTop };
      })()`);
      assert.ok(end.scrollTop >= end.max - 2, "End reaches the bottom");
      assert.equal(end.lastVisible, true, "last anchor line visible");
      assert.equal(end.translationVisible, true, "last line translation visible");
      assert.equal(end.sidebar, 0, "sidebar still independent after keyboard scroll");

      // Distinct responsive measure: legacy measure cannot alter the anchor pane.
      await evaluate("(() => { const m=document.getElementById('reader-measure'); m.value='58ch'; m.dispatchEvent(new Event('change')); })()");
      const distinct = await evaluate(`(() => ({
        legacy: getComputedStyle(document.documentElement).getPropertyValue('--reader-measure').trim(),
        width: Math.round(document.getElementById('catalogue-reader-detail').getBoundingClientRect().width)
      }))()`);
      assert.equal(distinct.legacy, "58ch");
      assert.equal(distinct.width, detail.panelWidth, "catalogue measure is independent of legacy measure");

      // Narrow responsive layout keeps the anchor pane inside the viewport.
      await send("Emulation.setDeviceMetricsOverride", { width: 480, height: 800, deviceScaleFactor: 1, mobile: true });
      await new Promise(resolve => setTimeout(resolve, 150));
      const mobile = await evaluate(`(() => {
        const panel = document.getElementById('catalogue-reader-detail');
        const body = document.getElementById('catalogue-reader-detail-body');
        const reveal = body.querySelector('.reader-reveal');
        return { width: Math.round(panel.getBoundingClientRect().width), viewport: innerWidth,
          scrollable: body.scrollHeight > body.clientHeight,
          revealMinHeight: reveal ? parseInt(getComputedStyle(reveal).minHeight, 10) : 0 };
      })()`);
      assert.ok(mobile.width <= mobile.viewport - 8, "narrow measure fits viewport: " + mobile.width);
      assert.equal(mobile.scrollable, true);
      assert.ok(mobile.revealMinHeight >= 36, "touch-sized reveal on narrow screens");
    });
  }
});

// Automatic, stale, canceled and manual loading: catalogue-lifecycle.browser.mjs.
