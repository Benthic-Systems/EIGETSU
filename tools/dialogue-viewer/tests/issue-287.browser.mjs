// Issue #287 real-browser layout and behaviour checks.
// Drives the REAL source entry (tools/dialogue-viewer/fatesr.html) and the
// parity-built website entry (website/dialogue/) in headless Chromium via the
// repository's CDP harness. All data is synthetic: the committed demo API and
// a synthetic ARCH container plus a synthetic evidence-graded mapping.
//
// Run:
//   node --test tools/dialogue-viewer/tests/issue-287.browser.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { connectCDP, findChromium, launchChromium, waitFor } from "../../eigetsu-asset-viewer/tools/browser-harness.mjs";

const require = createRequire(import.meta.url);
const { buildNameplateArchive } = require("./nameplate-fixtures.cjs");

const here = path.dirname(fileURLToPath(import.meta.url));
const sourceRoot = path.resolve(here, "..");
const repoRoot = path.resolve(here, "..", "..", "..");
const websiteRoot = path.join(repoRoot, "website");

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml",
  ".ttf": "font/ttf", ".woff2": "font/woff2", ".png": "image/png", ".ico": "image/x-icon"
};

function startServer(root) {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://127.0.0.1");
      let filePath = path.join(root, decodeURIComponent(url.pathname));
      if (!filePath.startsWith(root + path.sep) && filePath !== root) { res.writeHead(403).end(); return; }
      const stat = await import("node:fs/promises").then(fs => fs.stat(filePath)).catch(() => null);
      if (stat && stat.isDirectory()) filePath = path.join(filePath, "index.html");
      const bytes = await readFile(filePath);
      res.writeHead(200, { "Content-Type": MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-store" });
      res.end(bytes);
    } catch { res.writeHead(404).end("not found"); }
  });
  return new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(server)));
}

const INJECT_FILE = (selector, b64, name, type = "application/octet-stream") => `(async () => {
  const bin = Uint8Array.from(atob(${JSON.stringify(b64)}), c => c.charCodeAt(0));
  const file = new File([bin], ${JSON.stringify(name)}, { type: ${JSON.stringify(type)} });
  const input = document.querySelector(${JSON.stringify(selector)});
  const dt = new DataTransfer();
  dt.items.add(file);
  Object.defineProperty(input, "files", { value: dt.files, configurable: true });
  input.dispatchEvent(new Event("change", { bubbles: true }));
  return { ok: true, size: file.size, name: file.name };
})()`;

const INJECT_FILES = (selector, items) => `(async () => {
  const dt = new DataTransfer();
  for (const item of ${JSON.stringify(items)}) {
    const bin = Uint8Array.from(atob(item.b64), c => c.charCodeAt(0));
    const file = new File([bin], item.name, { type: item.type || "application/octet-stream" });
    if (item.path) Object.defineProperty(file, "webkitRelativePath", { value: item.path });
    dt.items.add(file);
  }
  const input = document.querySelector(${JSON.stringify(selector)});
  Object.defineProperty(input, "files", { value: dt.files, configurable: true });
  input.dispatchEvent(new Event("change", { bubbles: true }));
  return { ok: true, count: dt.files.length };
})()`;

const DROP_FILE = (b64, name) => `(async () => {
  const bin = Uint8Array.from(atob(${JSON.stringify(b64)}), c => c.charCodeAt(0));
  const file = new File([bin], ${JSON.stringify(name)}, { type: "application/octet-stream" });
  const dt = new DataTransfer();
  dt.items.add(file);
  window.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
  return { ok: true, name: file.name };
})()`;

const VIEWPORTS = [[1920, 1080], [1366, 768], [1280, 720], [390, 844]];

// Mocks only the directory picker and its discovery result; the active 13-row
// synthetic container in the viewer is never replaced.
const MOCK_MISSING_FOLDER = `(() => {
  if (!('__eigetsuOriginalPicker' in window)) {
    window.__eigetsuOriginalPicker = window.showDirectoryPicker;
    window.__eigetsuOriginalDiscover = window.DialogueGameFolder.discoverContainer;
  }
  window.showDirectoryPicker = async () => ({ name: "MissingSyntheticFolder", kind: "directory" });
  window.DialogueGameFolder.discoverContainer = async () => ({ container: null, reason: "no ARCH container found" });
  return true;
})()`;
const MOCK_CANCELED_PICKER = `(() => {
  window.showDirectoryPicker = async () => {
    const error = new Error("canceled by user");
    error.name = "AbortError";
    throw error;
  };
  return true;
})()`;
const RESTORE_PICKER = `(() => {
  if (window.__eigetsuOriginalDiscover) window.DialogueGameFolder.discoverContainer = window.__eigetsuOriginalDiscover;
  if (window.__eigetsuOriginalPicker) window.showDirectoryPicker = window.__eigetsuOriginalPicker;
  else delete window.showDirectoryPicker;
  return true;
})()`;
const ACTIVE_FILE_SNAPSHOT = `({
  status: document.getElementById('folder-status').textContent,
  heading: document.getElementById('source-heading').textContent,
  title: document.getElementById('source-title').textContent,
  intro: document.getElementById('source-intro').textContent,
  eyebrow: document.getElementById('source-eyebrow').lastChild.textContent,
  name: document.getElementById('source-name').textContent,
  size: document.getElementById('source-size').textContent,
  lines: document.getElementById('stat-lines').textContent,
  rows: window.DialogueFatesr.state.ids.length
})`;

function contrastRatio(a, b) {
  const lum = rgb => {
    const parts = String(rgb).match(/\d+/g).slice(0, 3).map(Number).map(v => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * parts[0] + 0.7152 * parts[1] + 0.0722 * parts[2];
  };
  const x = lum(a), y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

async function runEntry(t, entry) {
  let executable;
  try { executable = await findChromium(); }
  catch { t.skip("No Chromium/Edge/Chrome available for the browser entry"); return; }

  const server = await startServer(repoRoot);
  const port = server.address().port;
  const profile = await mkdtemp(path.join(os.tmpdir(), "eigetsu-287-browser-"));
  let cdp, launched;
  t.after(async () => {
    try { if (cdp) await cdp.call("Browser.close"); } catch {}
    try { if (cdp) cdp.close(); } catch {}
    if (launched?.browser && launched.browser.exitCode === null) launched.browser.kill();
    if (launched) await Promise.race([launched.exited, new Promise(r => setTimeout(r, 3000))]);
    await new Promise(r => server.close(r));
    await rm(profile, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 });
  });

  launched = await launchChromium(executable, profile);
  cdp = await connectCDP(launched.endpoint);
  const { targetId } = await cdp.call("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp.call("Target.attachToTarget", { targetId, flatten: true });
  const send = (method, params = {}) => cdp.call(method, params, sessionId);
  const evaluate = async expression => {
    const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || "evaluate failed");
    }
    return result.result.value;
  };
  const key = k => send("Input.dispatchKeyEvent", { type: "keyDown", key: k, text: k.length === 1 ? k : "", windowsVirtualKeyCode: k.toUpperCase().charCodeAt(0) });
  await send("Page.enable");
  await send("Runtime.enable");
  const url = "http://127.0.0.1:" + port + entry.path;
  await send("Page.navigate", { url });
  await waitFor(() => evaluate("document.readyState === 'complete' && !!window.DialogueFatesr && !!document.getElementById('file-input')"), "viewer boot", 30000);

  const setViewport = async (w, h) => {
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700 });
    await new Promise(r => setTimeout(r, 120));
  };
  const setTheme = async value => {
    if (entry.kind === "source") {
      await evaluate(`document.documentElement.setAttribute('data-theme', '${value}')`);
    } else {
      await evaluate(`document.querySelector('[data-eigetsu-theme-value="${value}"]').click()`);
    }
    await new Promise(r => setTimeout(r, 100));
  };
  const openContents = async () => {
    const mobile = await evaluate("innerWidth < 700 && !document.getElementById('sidebar').classList.contains('is-open')");
    if (mobile) await evaluate("document.getElementById('mobile-filter-toggle').click()");
    await new Promise(r => setTimeout(r, 80));
  };
  const tocMetrics = () => evaluate(`(() => {
    const toc = document.getElementById('reader-toc');
    const entries = Array.from(toc.querySelectorAll('.reader-toc-entry')).map(e => {
      const label = e.querySelector('.reader-toc-label');
      const meta = e.querySelector('.reader-toc-meta');
      const chip = e.querySelector('.evidence-chip');
      const count = e.querySelector('.reader-toc-count');
      const er = e.getBoundingClientRect(), lr = label.getBoundingClientRect();
      const cr = chip.getBoundingClientRect(), nr = count.getBoundingClientRect();
      const style = getComputedStyle(label);
      return {
        value: e.dataset.value, label: label.textContent, chip: chip.textContent, count: count.textContent,
        labelH: Math.round(lr.height), lineH: parseFloat(style.lineHeight) || 18,
        chipTop: Math.round(cr.top - er.top), countTop: Math.round(nr.top - er.top),
        metaW: Math.round(meta.getBoundingClientRect().width),
        entryW: Math.round(er.width), entryScrollW: e.scrollWidth, entryClientW: e.clientWidth,
        color: style.color, outline: getComputedStyle(e).outlineStyle
      };
    });
    return {
      docScrollW: document.documentElement.scrollWidth, innerW: innerWidth,
      tocW: Math.round(toc.getBoundingClientRect().width), tocScrollW: toc.scrollWidth, tocClientW: toc.clientWidth,
      sidebarScrollW: document.getElementById('sidebar').scrollWidth,
      sidebarClientW: document.getElementById('sidebar').clientWidth,
      status: document.getElementById('folder-status').textContent,
      percent: document.getElementById('reader-position-percent').textContent,
      line: document.getElementById('reader-position-line').textContent,
      narrative: document.getElementById('reader-narrative').textContent,
      order: document.getElementById('reader-order-note').textContent,
      sourceHeading: document.getElementById('source-heading').textContent,
      sourceIntro: document.getElementById('source-intro').textContent,
      entries
    };
  })()`);

  // ---- 1. Hosted synthetic dataset through the actual Load hosted control -
  if (entry.kind === "source") {
    const base = "http://127.0.0.1:" + port + "/website/dialogue/demo-api";
    await evaluate(`(() => { const f = document.getElementById('hosted-base'); f.value = ${JSON.stringify(base)}; f.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  }
  await evaluate("document.getElementById('load-hosted').click()");
  await waitFor(() => evaluate("document.getElementById('hosted-status').textContent.includes('Hosted dataset loaded')"), "hosted synthetic load", 30000);
  const hostedState = await tocMetrics();
  assert.match(hostedState.status, /^Hosted synthetic dataset selected · eigetsu-demo 0\.1\.0 · 12 lines/);
  assert.match(hostedState.status, /read-only API, text only, nothing is uploaded/);
  assert.match(hostedState.status, /local game folder separately/);
  assert.doesNotMatch(hostedState.status, /No game folder selected/);
  assert.equal(hostedState.sourceHeading, "Hosted synthetic dataset");
  assert.match(hostedState.sourceIntro, /synthetic/i);
  assert.equal(hostedState.narrative, "verified narrative: none loaded");
  await evaluate("document.getElementById('mode-tab-reader').click()");
  await waitFor(() => evaluate("document.querySelectorAll('.reader-toc-entry').length === 1"), "Unclassified contents");
  const unclassified = await tocMetrics();
  assert.deepEqual(unclassified.entries.map(e => [e.label, e.chip, e.count]), [["Unclassified", "unclassified", "12"]]);
  assert.match(unclassified.percent, /^\d+% section$/);
  assert.match(unclassified.order, /no verified story sequence/);

  // ---- 1b. A blocked local folder attempt while hosted stays active ------
  const attemptNode = await evaluate("(() => { const n = document.getElementById('local-attempt-status'); return { role: n.getAttribute('role'), live: n.getAttribute('aria-live'), hidden: n.hidden }; })()");
  assert.equal(attemptNode.role, "status");
  assert.equal(attemptNode.live, "polite");
  assert.equal(attemptNode.hidden, true);
  const hostedBeforeAttempt = await evaluate("({ status: document.getElementById('folder-status').textContent, heading: document.getElementById('source-heading').textContent, hosted: document.getElementById('hosted-status').textContent, count: document.getElementById('stat-lines').textContent })");
  await evaluate(INJECT_FILES("#folder-input", [{ name: "readme.txt", path: "EmptySyntheticGame/readme.txt", b64: Buffer.from("synthetic folder without a container", "utf8").toString("base64") }]));
  await waitFor(() => evaluate("!document.getElementById('local-attempt-status').hidden"), "local attempt detail while hosted", 15000);
  const attemptState = await evaluate("({ status: document.getElementById('folder-status').textContent, heading: document.getElementById('source-heading').textContent, hosted: document.getElementById('hosted-status').textContent, count: document.getElementById('stat-lines').textContent, attempt: document.getElementById('local-attempt-status').textContent, action: !!document.getElementById('open-local-folder'), privacy: document.querySelector('.storage-note').textContent })");
  assert.equal(attemptState.status, hostedBeforeAttempt.status);
  assert.equal(attemptState.heading, hostedBeforeAttempt.heading);
  assert.equal(attemptState.hosted, hostedBeforeAttempt.hosted);
  assert.equal(attemptState.count, hostedBeforeAttempt.count);
  assert.equal(attemptState.attempt, "No dialogue container was found: no ARCH container found.");
  assert.equal(attemptState.action, true);
  assert.match(attemptState.privacy, /Nothing is uploaded/);

  // ---- 2. Local synthetic ARCH + evidence-graded mapping -----------------
  const { bytes } = buildNameplateArchive();
  const b64 = bytes.toString("base64");
  await evaluate("document.getElementById('mode-tab-research').click()");
  const injected = await evaluate(INJECT_FILE("#file-input", b64, "synthetic-nameplate.bin"));
  assert.equal(injected.ok, true);
  await waitFor(() => evaluate("!!(window.DialogueFatesr && DialogueFatesr.state.ids.length === 13 && DialogueFatesr.sourceSelection().committed && DialogueFatesr.sourceSelection().committed.name === 'synthetic-nameplate.bin')"), "synthetic local container parse", 45000);
  const localStatus = await evaluate("document.getElementById('folder-status').textContent");
  assert.match(localStatus, /^Local file loaded · /);
  assert.match(localStatus, /Single container: synthetic-nameplate\.bin loaded\./);
  assert.match(localStatus, /Read locally, never uploaded/);
  assert.doesNotMatch(localStatus, /game folder selected/);
  const fileFraming = await evaluate(ACTIVE_FILE_SNAPSHOT);
  assert.equal(fileFraming.heading, "Local file");
  assert.equal(fileFraming.title, "Dialogue from the local file");
  assert.match(fileFraming.intro, /single \.bin container/i);
  assert.match(fileFraming.intro, /local game folder separately/);
  assert.match(fileFraming.intro, /nothing is uploaded/);
  assert.match(fileFraming.status, /^Local file loaded · Single container: synthetic-nameplate\.bin loaded\./);
  assert.equal(fileFraming.rows, 13);
  assert.equal(await evaluate("window.DialogueFatesr.hosted.manifest"), null);

  // A failed local directory picker (MissingSyntheticFolder, no ARCH) and a
  // canceled picker must never rewrite the active 13-row standalone file.
  await evaluate(MOCK_MISSING_FOLDER);
  await evaluate("document.getElementById('open-local-folder').click()");
  await waitFor(() => evaluate("!document.getElementById('local-attempt-status').hidden && document.getElementById('local-attempt-status').textContent.includes('no ARCH container found')"), "missing folder attempt detail", 15000);
  const afterMissing = await evaluate(ACTIVE_FILE_SNAPSHOT);
  assert.deepEqual(afterMissing, fileFraming);
  assert.doesNotMatch(afterMissing.status, /MissingSyntheticFolder|Reading |Local game folder selected/);
  assert.equal(await evaluate("document.getElementById('local-attempt-status').textContent"), "No dialogue container was found: no ARCH container found.");
  await evaluate(MOCK_CANCELED_PICKER);
  await evaluate("document.getElementById('open-local-folder').click()");
  await waitFor(() => evaluate("document.getElementById('local-attempt-status').textContent.includes('canceled')"), "canceled folder picker detail", 15000);
  assert.deepEqual(await evaluate(ACTIVE_FILE_SNAPSHOT), fileFraming);
  assert.equal(await evaluate("document.getElementById('local-attempt-status').textContent"), "Local folder selection was canceled.");
  await evaluate(RESTORE_PICKER);

  // A real synthetic folder input (webkitRelativePath) reports a selected
  // local game folder, not a standalone file or hosted dataset.
  const folderInjected = await evaluate(INJECT_FILES("#folder-input", [
    { name: "synthetic-nameplate.bin", path: "SyntheticGame/ebc8c781/synthetic-nameplate.bin", b64 },
    { name: "readme.txt", path: "SyntheticGame/readme.txt", b64: Buffer.from("synthetic folder fixture", "utf8").toString("base64") }
  ]));
  assert.equal(folderInjected.ok, true);
  await waitFor(() => evaluate("!!(window.DialogueFatesr && DialogueFatesr.state.ids.length === 13) && document.getElementById('folder-status').textContent.startsWith('Local game folder selected') && DialogueFatesr.sourceSelection().committed.kind === 'folder'"), "synthetic folder parse", 45000);
  const folderStatus = await evaluate("document.getElementById('folder-status').textContent");
  assert.match(folderStatus, /^Local game folder selected · /);
  assert.match(folderStatus, /Loaded from the folder/);
  assert.match(folderStatus, /Read locally, never uploaded\.$/);
  assert.equal(await evaluate("document.getElementById('local-attempt-status').hidden"), true);

  // A real drop of a single synthetic container is a local file load: it must
  // not inherit the earlier folder's note or claim a selected folder.
  const dropped = await evaluate(DROP_FILE(b64, "dropped-single.bin"));
  assert.equal(dropped.ok, true);
  await waitFor(() => evaluate("!!(window.DialogueFatesr && DialogueFatesr.state.ids.length === 13) && document.getElementById('folder-status').textContent.startsWith('Local file loaded') && DialogueFatesr.sourceSelection().committed.name === 'dropped-single.bin'"), "synthetic dropped file parse", 45000);
  const dropStatus = await evaluate("document.getElementById('folder-status').textContent");
  assert.match(dropStatus, /^Local file loaded · /);
  assert.match(dropStatus, /Single container: dropped-single\.bin/);
  assert.doesNotMatch(dropStatus, /game folder selected|Found the dialogue container|Loaded from the folder/);
  assert.match(dropStatus, /Read locally, never uploaded\.$/);

  // Restore the exact standalone file identity used by the mapping fixture.
  await evaluate(INJECT_FILE("#file-input", b64, "synthetic-nameplate.bin"));
  await waitFor(() => evaluate("!!(window.DialogueFatesr && DialogueFatesr.state.ids.length === 13) && document.getElementById('folder-status').textContent.startsWith('Local file loaded') && DialogueFatesr.sourceSelection().committed.name === 'synthetic-nameplate.bin'"), "synthetic standalone file parse", 45000);

  const mapping = {
    schemaVersion: 1,
    source: { dialogueGroup: [20077], containerBytes: bytes.length, container: "synthetic-nameplate.bin" },
    associations: [
      { kind: "chapter", id: "c1", label: "Chapter One", rows: [0, 1], status: "verified" },
      { kind: "chapter", id: "c2", rows: [2, 2], status: "strongly-supported" },
      { kind: "chapter", id: "c3", label: "Unverified guess", rows: [3, 3], status: "hypothesis" },
      { kind: "speaker", id: "sp1", label: "Inferred speaker", rows: [0, 0], status: "unknown" }
    ]
  };
  await evaluate(INJECT_FILE("#associations-input", Buffer.from(JSON.stringify(mapping), "utf8").toString("base64"), "synthetic-mapping.json", "application/json"));
  await waitFor(() => evaluate("window.DialogueFatesr.state.mode === 'research' && document.getElementById('mapping-status').textContent.includes('4 associations · 1 verified chapter labels')"), "synthetic mapping", 15000);
  await evaluate("document.getElementById('mode-tab-reader').click()");
  await waitFor(() => evaluate("document.querySelectorAll('.reader-toc-entry').length === 4"), "evidence-graded contents");

  const scopes = await evaluate(`(() => {
    const entries = Array.from(document.querySelectorAll('.reader-toc-entry'));
    const out = [];
    for (const e of entries) {
      e.click();
      const list = document.getElementById('result-list');
      list.scrollTop = 100000;
      list.dispatchEvent(new Event('scroll'));
      out.push({
        label: e.querySelector('.reader-toc-label').textContent,
        chip: e.querySelector('.evidence-chip').textContent,
        count: e.querySelector('.reader-toc-count').textContent,
        percent: document.getElementById('reader-position-percent').textContent,
        narrative: document.getElementById('reader-narrative').textContent,
        order: document.getElementById('reader-order-note').textContent
      });
    }
    return out;
  })()`);
  assert.deepEqual(scopes.map(s => [s.label, s.chip, s.count]), [
    ["Chapter One", "verified", "2"],
    ["c2 (candidate)", "candidate", "1"],
    ["TEV00", "provisional", "4"],
    ["Unclassified", "unclassified", "6"]
  ]);
  assert.deepEqual(scopes.map(s => /% chapter$/.test(s.percent)), [true, false, false, false]);
  for (const s of scopes) assert.match(s.percent, /^\d+% (chapter|section)$/);
  for (const s of scopes) {
    assert.match(s.narrative, /^verified narrative: chapter labels only - not measured$/);
    assert.match(s.order, /no verified story sequence/);
  }
  // Scrolling within a section moves the reading line and progress honestly.
  // Wait for the real scroll and virtual-row measurement to settle before
  // reading the position, instead of assuming a fixed number of frames.
  // A short window, so the two lines overflow and there is something to scroll.
  await setViewport(1280, 360);
  await evaluate("document.querySelector('.reader-toc-entry').click()");
  // Drive the real scroll and wait for virtual-row measurement to settle:
  // an explicit renderWindow + updateReaderPosition pass keeps the position
  // label tied to the actual scroll offset even when rAF is throttled.
  const settleChapterScroll = atEnd => waitFor(() => evaluate(`(() => {
    const list = document.getElementById('result-list');
    const before = document.getElementById('virtual-spacer').style.height;
    list.scrollTop = ${atEnd ? 'list.scrollHeight' : '0'};
    list.dispatchEvent(new Event('scroll'));
    window.DialogueFatesr.renderWindow();
    window.DialogueFatesr.updateReaderPosition();
    const after = document.getElementById('virtual-spacer').style.height;
    return before === after &&
      (${atEnd ? 'list.scrollTop >= list.scrollHeight - list.clientHeight - 2' : 'list.scrollTop === 0'}) &&
      document.getElementById('reader-position-line').textContent === 'Line ${atEnd ? '2 of 2' : '1 of 2'}';
  })()`), "Chapter One " + (atEnd ? "end" : "start") + " settled", 15000);
  await settleChapterScroll(false);
  const start = await evaluate("({ percent: document.getElementById('reader-position-percent').textContent, line: document.getElementById('reader-position-line').textContent, top: document.getElementById('result-list').scrollTop })");
  assert.equal(start.percent, "50% chapter");
  assert.equal(start.line, "Line 1 of 2");
  await settleChapterScroll(true);
  const end = await evaluate("({ percent: document.getElementById('reader-position-percent').textContent, line: document.getElementById('reader-position-line').textContent, top: document.getElementById('result-list').scrollTop })");
  assert.equal(end.percent, "100% chapter");
  assert.equal(end.line, "Line 2 of 2");
  assert.ok(end.top > start.top);

  // ---- 3. Viewports, both themes, zoom, long labels, focus and scrolling --
  for (const [w, h] of VIEWPORTS) {
    await setViewport(w, h);
    await openContents();
    const themeColors = {};
    for (const theme of ["light", "dark"]) {
      await setTheme(theme);
      const m = await tocMetrics();
      themeColors[theme] = m.entries[0].color;
      assert.ok(m.docScrollW <= m.innerW + 1, entry.kind + " " + w + " " + theme + " horizontal page overflow");
      assert.ok(m.tocScrollW <= m.tocClientW + 1, entry.kind + " " + w + " " + theme + " horizontal contents overflow");
      assert.ok(m.entries.length === 4);
      for (const e of m.entries) {
        assert.ok(e.entryScrollW <= e.entryClientW + 1, entry.kind + " " + w + " " + theme + " entry overflow: " + e.label);
        assert.ok(e.labelH >= e.lineH - 2, entry.kind + " " + w + " " + theme + " collapsed label: " + e.label);
        // Badge and count stay on the same row, either beside the label or
        // together on a wrapped second row.
        assert.ok(Math.abs(e.chipTop - e.countTop) <= 6, entry.kind + " " + w + " " + theme + " badge/count split");
        const bg = await evaluate("getComputedStyle(document.getElementById('sidebar')).backgroundColor");
        assert.ok(contrastRatio(e.color, bg) >= 4.5, entry.kind + " " + w + " " + theme + " label contrast");
      }
    }
    // The website loads the shared First Light / Last Light tokens; the
    // standalone source page's saved theme boot only flips component overrides.
    if (entry.kind === "website") {
      assert.notEqual(themeColors.light, themeColors.dark, entry.kind + " " + w + " theme did not change label colour");
    }
    // Zoom: reflow without horizontal clipping or mid-word overflow.
    await setTheme(entry.kind === "source" ? "light" : "light");
    await evaluate("document.documentElement.style.zoom = '1.5'");
    await new Promise(r => setTimeout(r, 100));
    const z = await tocMetrics();
    assert.ok(z.docScrollW <= z.innerW + 1, entry.kind + " " + w + " zoom page overflow");
    assert.ok(z.tocScrollW <= z.tocClientW + 1, entry.kind + " " + w + " zoom contents overflow");
    await evaluate("document.documentElement.style.zoom = ''");
  }

  // A long synthetic label with an unbreakable token wraps inside the rail.
  await setViewport(1280, 720);
  const longMapping = {
    schemaVersion: 1,
    source: { dialogueGroup: [20077], containerBytes: bytes.length, container: "synthetic-nameplate.bin" },
    associations: [
      { kind: "chapter", id: "c1", label: "VerifiedChapterWithAnExtraordinarilyLongUnbreakableTokenForLayoutTestingAndLegibilityChecks", rows: [0, 1], status: "verified" },
      { kind: "chapter", id: "c2", rows: [2, 2], status: "strongly-supported" }
    ]
  };
  await evaluate(INJECT_FILE("#associations-input", Buffer.from(JSON.stringify(longMapping), "utf8").toString("base64"), "synthetic-long-mapping.json", "application/json"));
  await waitFor(() => evaluate("document.querySelector('.reader-toc-label').textContent.includes('ExtraordinarilyLong')"), "long synthetic label", 15000);
  const long = await tocMetrics();
  assert.ok(long.docScrollW <= long.innerW + 1, entry.kind + " long label page overflow");
  assert.ok(long.tocScrollW <= long.tocClientW + 1, entry.kind + " long label contents overflow");
  assert.ok(long.entries[0].labelH > long.entries[0].lineH * 2, entry.kind + " long label did not wrap");
  assert.ok(long.entries[0].entryScrollW <= long.entries[0].entryClientW + 1, entry.kind + " long label entry overflow");

  // Keyboard: g focuses the contents rail with a visible focus indicator;
  // j/] move the reading line and update the progress line.
  await evaluate("document.getElementById('result-list').focus()");
  await key("g");
  const focus = await evaluate("({ id: document.activeElement.id, cls: document.activeElement.className, outline: getComputedStyle(document.activeElement).outlineStyle, outlineWidth: getComputedStyle(document.activeElement).outlineWidth })");
  assert.match(focus.cls, /reader-toc-entry/, entry.kind + " g did not focus contents: " + JSON.stringify(focus));
  assert.notEqual(focus.outline, "none", entry.kind + " contents focus has no outline");
  assert.ok(parseFloat(focus.outlineWidth) >= 2, entry.kind + " contents focus outline too thin: " + JSON.stringify(focus));
  await evaluate("document.getElementById('result-list').focus()");
  const before = await evaluate("({ percent: document.getElementById('reader-position-percent').textContent, top: document.getElementById('result-list').scrollTop })");
  await key("j");
  await key("]");
  await new Promise(r => setTimeout(r, 120));
  const after = await evaluate("({ percent: document.getElementById('reader-position-percent').textContent, top: document.getElementById('result-list').scrollTop })");
  assert.ok(after.percent !== before.percent || after.top !== before.top, entry.kind + " keyboard navigation did not move the reader");

  // ---- 4. Verified route/category vs an actual verified chapter -----------
  await setViewport(1280, 720);
  await evaluate("document.getElementById('mode-tab-reader').click()");
  const nonchapterMapping = {
    schemaVersion: 1,
    source: { dialogueGroup: [20077], containerBytes: bytes.length, container: "synthetic-nameplate.bin" },
    associations: [
      { kind: "route", id: "r1", label: "Verified Route", rows: [0, 0], status: "verified" },
      { kind: "category", id: "k1", label: "Verified Category", rows: [1, 1], status: "verified" }
    ]
  };
  await evaluate(INJECT_FILE("#associations-input", Buffer.from(JSON.stringify(nonchapterMapping), "utf8").toString("base64"), "synthetic-route-mapping.json", "application/json"));
  await waitFor(() => evaluate("document.getElementById('mapping-status').textContent.includes('0 verified chapter labels')"), "verified route/category mapping", 15000);
  const nonchapterScopes = await evaluate(`(() => {
    const list = document.getElementById('result-list');
    return Array.from(document.querySelectorAll('.reader-toc-entry'))
      .filter(e => ['route:r1', 'category:k1'].includes(e.dataset.value))
      .map(e => {
        e.click();
        list.scrollTop = 100000;
        list.dispatchEvent(new Event('scroll'));
        return {
          label: e.querySelector('.reader-toc-label').textContent,
          chip: e.querySelector('.evidence-chip').textContent,
          percent: document.getElementById('reader-position-percent').textContent,
          narrative: document.getElementById('reader-narrative').textContent
        };
      });
  })()`);
  assert.deepEqual(nonchapterScopes.map(s => [s.label, s.chip, /% section$/.test(s.percent), s.narrative]), [
    ["Verified Route", "verified", true, "verified narrative: none loaded"],
    ["Verified Category", "verified", true, "verified narrative: none loaded"]
  ]);

  const chapterMapping = {
    schemaVersion: 1,
    source: { dialogueGroup: [20077], containerBytes: bytes.length, container: "synthetic-nameplate.bin" },
    associations: [
      { kind: "route", id: "r1", label: "Verified Route", rows: [0, 0], status: "verified" },
      { kind: "category", id: "k1", label: "Verified Category", rows: [1, 1], status: "verified" },
      { kind: "chapter", id: "c1", label: "Verified Chapter", rows: [2, 2], status: "verified" }
    ]
  };
  await evaluate(INJECT_FILE("#associations-input", Buffer.from(JSON.stringify(chapterMapping), "utf8").toString("base64"), "synthetic-chapter-mapping.json", "application/json"));
  await waitFor(() => evaluate("document.getElementById('mapping-status').textContent.includes('1 verified chapter labels')"), "verified chapter mapping", 15000);
  const chapterScopes = await evaluate(`(() => {
    const list = document.getElementById('result-list');
    return Array.from(document.querySelectorAll('.reader-toc-entry'))
      .filter(e => ['route:r1', 'category:k1', 'chapter:c1'].includes(e.dataset.value))
      .map(e => {
        e.click();
        list.scrollTop = 100000;
        list.dispatchEvent(new Event('scroll'));
        return {
          value: e.dataset.value,
          chip: e.querySelector('.evidence-chip').textContent,
          percent: document.getElementById('reader-position-percent').textContent,
          narrative: document.getElementById('reader-narrative').textContent
        };
      });
  })()`);
  assert.deepEqual(chapterScopes.map(s => [s.value, s.chip, /% chapter$/.test(s.percent), s.narrative]), [
    ["route:r1", "verified", false, "verified narrative: chapter labels only - not measured"],
    ["category:k1", "verified", false, "verified narrative: chapter labels only - not measured"],
    ["chapter:c1", "verified", true, "verified narrative: chapter labels only - not measured"]
  ]);
  for (const s of chapterScopes) assert.match(s.percent, /^100% (chapter|section)$/);
}

test("issue 287 browser: source viewer (fatesr.html)", { timeout: 180000 }, async t => {
  await runEntry(t, { kind: "source", path: "/tools/dialogue-viewer/fatesr.html" });
});

test("issue 287 browser: parity-built website (/dialogue/)", { timeout: 180000 }, async t => {
  await runEntry(t, { kind: "website", path: "/website/dialogue/" });
});
