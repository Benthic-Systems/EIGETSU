// Real-browser source transaction lifecycle regression (#287).
// Drives the actual source entry (tools/dialogue-viewer/fatesr.html) and the
// parity-built website entry (/dialogue/) in headless Chromium through the
// repository's CDP harness. All fixtures are synthetic: a 13-row synthetic
// ARCH container, a genuinely malformed synthetic file, an injected delayed
// local folder discovery, and the committed synthetic demo API. No game data.
//
// Run:
//   node --test tools/dialogue-viewer/tests/source-lifecycle.browser.mjs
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
const repoRoot = path.resolve(here, "..", "..", "..");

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
  return { name: file.name, size: file.size };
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
  return { count: dt.files.length };
})()`;

const SNAPSHOT = `({
  status: document.getElementById('folder-status').textContent,
  attempt: document.getElementById('local-attempt-status').textContent,
  attemptHidden: document.getElementById('local-attempt-status').hidden,
  heading: document.getElementById('source-heading').textContent,
  title: document.getElementById('source-title').textContent,
  name: document.getElementById('source-name').textContent,
  size: document.getElementById('source-size').textContent,
  lines: document.getElementById('stat-lines').textContent,
  statsHidden: document.getElementById('stats').hidden,
  progressHidden: document.getElementById('progress').hidden,
  progressWidth: document.getElementById('progress-fill').style.width,
  rows: window.DialogueFatesr.state.ids.length,
  committed: window.DialogueFatesr.sourceSelection().committed,
  token: window.DialogueFatesr.sourceSelection().token,
  hosted: window.DialogueFatesr.hosted.manifest
})`;

const SET_DELAYED_FOLDER = `(${`(containerPath, containerBytes, lastModified) => {
  window.__oldDiscoveryRelease = null;
  window.DialogueGameFolder.locateInFolder = async () => ({ file: null });
  window.DialogueGameFolder.discoverContainer = () => new Promise(resolve => {
    window.__oldDiscoveryRelease = () => resolve({ container: {
      path: containerPath,
      file: new File([new Uint8Array(containerBytes)], containerPath.split('/').pop(), { lastModified })
    }});
  });
  window.showDirectoryPicker = async () => ({ name: 'OldSyntheticFolder', kind: 'directory' });
  return true;
}`})`;

const RELEASE_DELAYED_FOLDER = `(() => {
  if (!window.__oldDiscoveryRelease) throw new Error('no delayed folder discovery pending');
  window.__oldDiscoveryRelease();
  return true;
})()`;

const INSTALL_DELAYED_WORKER = `(() => {
  if (window.__originalWorker) return true;
  window.__originalWorker = window.Worker;
  window.__heldWorkerMessages = [];
  window.Worker = class extends window.__originalWorker {
    constructor(url) {
      super(url);
      const original = this.addEventListener.bind(this);
      this.addEventListener = (type, fn) => original(type, type === 'message' ? event => {
        const data = event.data || {};
        if (data.type === 'done' && window.__holdWorkerDone && window.__heldWorkerMessages.length < 1) {
          window.__heldWorkerMessages.push(() => fn(event));
          return;
        }
        fn(event);
      } : fn);
    }
  };
  return true;
})()`;

// Wraps the real IndexedDB folder store before fatesr.js boots so browser
// scenarios can delay, fail or conflict saves without patching app internals.
const INSTALL_STORE_PROBE = `(() => {
  Object.defineProperty(window, "__folderStoreProbe", {
    value: { saveCalls: [], release: null, mode: "normal" }, configurable: true, writable: true
  });
  let real;
  Object.defineProperty(window, "DialogueGameFolder", {
    configurable: true,
    get() { return real; },
    set(api) {
      const originalOpen = api.openFolderStore.bind(api);
      api.openFolderStore = (...args) => {
        const store = originalOpen(...args);
        const originalSave = store.save.bind(store);
        store.save = (record, dir, expected) => {
          const probe = window.__folderStoreProbe;
          probe.saveCalls.push({ record, expected, hasDir: !!dir });
          if (probe.mode === "delay") {
            return new Promise(resolve => { probe.release = () => resolve({ ok: true, revision: expected + 1, keptHandle: true }); });
          }
          if (probe.mode === "throw") return Promise.reject(new Error("storage quota exceeded"));
          if (probe.mode === "conflict") return Promise.resolve({ ok: false, revision: 99 });
          return originalSave(record, dir, expected);
        };
        return store;
      };
      real = api;
    }
  });
  return true;
})()`;

const PROBE = `({
  saveCalls: window.__folderStoreProbe.saveCalls.map(call => ({ record: call.record, expected: call.expected, hasDir: call.hasDir })),
  release: !!window.__folderStoreProbe.release,
  mode: window.__folderStoreProbe.mode
})`;

async function runEntry(t, entry, port) {
  let executable;
  try { executable = await findChromium(); }
  catch { t.skip("No Chromium/Edge/Chrome available for the browser entry"); return; }

  const profile = await mkdtemp(path.join(os.tmpdir(), "eigetsu-lifecycle-"));
  let cdp, launched;
  t.after(async () => {
    try { if (cdp) await cdp.call("Browser.close"); } catch {}
    try { if (cdp) cdp.close(); } catch {}
    if (launched?.browser && launched.browser.exitCode === null) launched.browser.kill();
    if (launched) await Promise.race([launched.exited, new Promise(r => setTimeout(r, 3000))]);
    await rm(profile, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 });
  });

  launched = await launchChromium(executable, profile);
  cdp = await connectCDP(launched.endpoint);

  // Each scenario gets an isolated browser context and target so saved folder
  // state and injected mocks cannot leak between scenarios.
  async function scenario(fn) {
    const { browserContextId } = await cdp.call("Target.createBrowserContext");
    const { targetId } = await cdp.call("Target.createTarget", {
      url: "about:blank", browserContextId
    });
    const { sessionId } = await cdp.call("Target.attachToTarget", { targetId, flatten: true });
    const send = (method, params = {}) => cdp.call(method, params, sessionId);
    const evaluate = async expression => {
      const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || "evaluate failed");
      return result.result.value;
    };
    try {
      await send("Page.enable");
      await send("Runtime.enable");
      await send("Page.addScriptToEvaluateOnNewDocument", { source: INSTALL_STORE_PROBE });
      await send("Page.navigate", { url: "http://127.0.0.1:" + port + entry.path });
      await waitFor(() => evaluate("document.readyState === 'complete' && !!window.DialogueFatesr && !!document.getElementById('file-input')"), "viewer boot", 30000);
      await fn({ evaluate, send });
    } finally {
      try { await cdp.call("Target.disposeBrowserContext", { browserContextId }); } catch {}
    }
  }

  const { bytes } = buildNameplateArchive();
  const b64 = bytes.toString("base64");
  const malformed = Buffer.from("definitely not ARCH", "utf8").toString("base64");
  const demoBase = "http://127.0.0.1:" + port + "/website/dialogue/demo-api";
  const loadValidFile = (evaluate, name = "synthetic-nameplate.bin") => evaluate(INJECT_FILE("#file-input", b64, name));
  const waitRows = (evaluate, rows = 13) => waitFor(() => evaluate("window.DialogueFatesr.state.ids.length === " + rows), "synthetic " + rows + "-row parse", 45000);

  // ---- 1. Valid 13 rows -> genuine malformed synthetic file -------------
  await scenario(async ({ evaluate }) => {
    await loadValidFile(evaluate);
    await waitRows(evaluate);
    const before = await evaluate(SNAPSHOT);
    assert.equal(before.heading, "Local file");
    assert.equal(before.name, "synthetic-nameplate.bin");
    assert.equal(before.rows, 13);
    assert.equal(before.lines, "13");
    assert.match(before.status, /^Local file loaded · Single container: synthetic-nameplate\.bin loaded\./);

    await evaluate(INJECT_FILE("#file-input", malformed, "definitely not ARCH"));
    await waitFor(() => evaluate("document.getElementById('local-attempt-status').textContent.includes('Could not read the container')"), "durable malformed parse error", 30000);
    const after = await evaluate(SNAPSHOT);
    assert.equal(after.heading, before.heading);
    assert.equal(after.title, before.title);
    assert.equal(after.name, before.name);
    assert.equal(after.size, before.size);
    assert.equal(after.status, before.status);
    assert.equal(after.lines, "13");
    assert.equal(after.rows, 13);
    assert.equal(after.statsHidden, false);
    assert.equal(after.progressHidden, true);
    assert.equal(after.attemptHidden, false);
    assert.match(after.attempt, /Could not read the container/);
    assert.deepEqual(after.committed, before.committed);
    await new Promise(r => setTimeout(r, 300));
    assert.deepEqual(await evaluate(SNAPSHOT), after);
  });

  // ---- 2. Malformed first file with no prior source ---------------------
  await scenario(async ({ evaluate }) => {
    const before = await evaluate(SNAPSHOT);
    assert.equal(before.heading, "Choose a source");
    assert.equal(before.name, "No file loaded");
    assert.equal(before.statsHidden, true);
    await evaluate(INJECT_FILE("#file-input", malformed, "definitely not ARCH"));
    await waitFor(() => evaluate("document.getElementById('folder-status').textContent.includes('Could not read the container')"), "durable error with no prior source", 30000);
    const after = await evaluate(SNAPSHOT);
    assert.equal(after.heading, "Choose a source");
    assert.equal(after.name, "No file loaded");
    assert.equal(after.size, "Open your Fate/Samurai Remnant folder");
    assert.equal(after.statsHidden, true);
    assert.equal(after.progressHidden, true);
    assert.equal(after.rows, 0);
    assert.equal(after.committed, null);
    assert.match(after.status, /Could not read the container/);
  });

  // ---- 3. Delayed old folder discovery -> newer standalone file ---------
  await scenario(async ({ evaluate }) => {
    await evaluate(`(${SET_DELAYED_FOLDER})(${JSON.stringify("OldSyntheticFolder/ebc8c781/old.bin")}, ${bytes.length}, 1)`);
    await evaluate("document.getElementById('open-local-folder').click()");
    await waitFor(() => evaluate("!!window.__oldDiscoveryRelease"), "old folder discovery started", 15000);
    const olderToken = await evaluate("window.DialogueFatesr.sourceSelection().token");
    assert.equal(await evaluate("window.DialogueFatesr.sourceSelection().pending.kind"), "folder");

    await loadValidFile(evaluate, "newer-13.bin");
    await waitRows(evaluate);
    const committed = await evaluate(SNAPSHOT);
    assert.equal(committed.heading, "Local file");
    assert.equal(committed.name, "newer-13.bin");
    assert.equal(committed.rows, 13);
    assert.ok(committed.token > olderToken);

    // Resolve the old discovery with a genuine valid synthetic archive now.
    await evaluate(RELEASE_DELAYED_FOLDER);
    await new Promise(r => setTimeout(r, 500));
    const after = await evaluate(SNAPSHOT);
    assert.deepEqual(after, committed);
    assert.equal(after.rows, 13);
    assert.equal(after.progressHidden, true);
  });

  // ---- 4. Inverse old file -> newer folder; delayed file -> newer file --
  await scenario(async ({ evaluate }) => {
    await evaluate(INSTALL_DELAYED_WORKER);
    await evaluate("window.__holdWorkerDone = true");
    await loadValidFile(evaluate, "old-file.bin");
    await waitFor(() => evaluate("window.__heldWorkerMessages.length === 1"), "old file parse held", 20000);
    const olderToken = await evaluate("window.DialogueFatesr.sourceSelection().token");

    // Newer folder input commits while the old file parse message is held.
    const folderInject = await evaluate(INJECT_FILES("#folder-input", [
      { name: "synthetic-nameplate.bin", path: "NewSyntheticGame/ebc8c781/synthetic-nameplate.bin", b64 },
      { name: "readme.txt", path: "NewSyntheticGame/readme.txt", b64: Buffer.from("synthetic folder", "utf8").toString("base64") }
    ]));
    assert.equal(folderInject.count, 2);
    await waitFor(() => evaluate("window.DialogueFatesr.state.ids.length === 13 && document.getElementById('source-heading').textContent === 'Game folder'"), "newer folder commit", 45000);
    const committed = await evaluate(SNAPSHOT);
    assert.ok(committed.token > olderToken);

    // Release the stale file's done message: it must not rewrite the folder.
    await evaluate("window.__heldWorkerMessages.shift()()");
    await new Promise(r => setTimeout(r, 300));
    assert.deepEqual(await evaluate(SNAPSHOT), committed);

    // Delayed file -> newer file.
    await evaluate("window.__holdWorkerDone = true");
    await loadValidFile(evaluate, "delayed-file.bin");
    await waitFor(() => evaluate("window.__heldWorkerMessages.length === 1"), "delayed file parse held", 20000);
    await evaluate("window.__holdWorkerDone = false");
    await loadValidFile(evaluate, "winner-file.bin");
    await waitFor(() => evaluate("window.DialogueFatesr.sourceSelection().committed && window.DialogueFatesr.sourceSelection().committed.name === 'winner-file.bin'"), "newer file commit", 45000);
    const winner = await evaluate(SNAPSHOT);
    assert.equal(winner.name, "winner-file.bin");
    await evaluate("window.__heldWorkerMessages.shift()()");
    await new Promise(r => setTimeout(r, 300));
    assert.deepEqual(await evaluate(SNAPSHOT), winner);
  });

  // ---- 5. Hosted transitions, staleness and failure ---------------------
  await scenario(async ({ evaluate }) => {
    if (entry.kind === "source") {
      await evaluate(`(() => { const f = document.getElementById('hosted-base'); f.value = ${JSON.stringify(demoBase)}; f.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    }
    await loadValidFile(evaluate, "accepted-13.bin");
    await waitRows(evaluate);
    const local = await evaluate(SNAPSHOT);
    assert.equal(local.heading, "Local file");
    assert.equal(local.rows, 13);

    // A held hosted fetch that resolves only after a newer local file commits
    // is ignored completely, including its status and progress channels.
    await evaluate(`(() => {
      window.__hostedRelease = null;
      window.__holdHosted = true;
      if (!window.__originalFetch) window.__originalFetch = window.fetch;
      window.fetch = (...args) => String(args[0]).includes('/v1/manifest') && window.__holdHosted
        ? new Promise(resolve => { window.__hostedRelease = () => resolve(window.__originalFetch(...args)); })
        : window.__originalFetch(...args);
      return true;
    })()`);
    await evaluate("document.getElementById('load-hosted').click()");
    await waitFor(() => evaluate("!!window.__hostedRelease"), "held hosted fetch", 15000);
    await loadValidFile(evaluate, "newer-during-hosted.bin");
    await waitFor(() => evaluate("window.DialogueFatesr.sourceSelection().committed && window.DialogueFatesr.sourceSelection().committed.name === 'newer-during-hosted.bin'"), "newer local commit during hosted fetch", 45000);
    const during = await evaluate(SNAPSHOT);
    await evaluate("window.__holdHosted = false; window.__hostedRelease()");
    await new Promise(r => setTimeout(r, 500));
    assert.deepEqual(await evaluate(SNAPSHOT), during);
    assert.equal(await evaluate("document.getElementById('hosted-status').textContent"), "No hosted dataset loaded.");

    // A failing hosted attempt keeps the accepted local source and shows a
    // durable attempt error.
    await evaluate(`(() => { const f = document.getElementById('hosted-base'); f.value = 'http://127.0.0.1:1/unreachable-demo-api'; f.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await evaluate("document.getElementById('load-hosted').click()");
    await waitFor(() => evaluate("!document.getElementById('local-attempt-status').hidden && document.getElementById('local-attempt-status').textContent.includes('Could not load the hosted dataset')"), "durable hosted failure", 30000);
    const failed = await evaluate(SNAPSHOT);
    assert.equal(failed.heading, during.heading);
    assert.equal(failed.name, during.name);
    assert.equal(failed.status, during.status);
    assert.equal(failed.rows, 13);
    assert.equal(failed.progressHidden, true);

    // A successful hosted validation atomically replaces the local source.
    await evaluate(`(() => { const f = document.getElementById('hosted-base'); f.value = ${JSON.stringify(demoBase)}; f.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await evaluate("document.getElementById('load-hosted').click()");
    await waitFor(() => evaluate("window.DialogueFatesr.state.ids.length === 12 && document.getElementById('source-heading').textContent === 'Hosted synthetic dataset'"), "hosted commit", 30000);
    const hosted = await evaluate(SNAPSHOT);
    assert.equal(hosted.name, "Hosted · eigetsu-demo");
    assert.equal(hosted.lines, "12");
    assert.match(hosted.status, /^Hosted synthetic dataset selected/);
    assert.equal(hosted.progressHidden, true);

    // A newer local file commits over hosted, clearing hosted identity.
    await loadValidFile(evaluate, "after-hosted.bin");
    await waitRows(evaluate);
    const after = await evaluate(SNAPSHOT);
    assert.equal(after.heading, "Local file");
    assert.equal(after.name, "after-hosted.bin");
    assert.equal(after.rows, 13);
    assert.equal(after.hosted, null);
  });

  // ---- 6. Exact malformed folder + Remember + delayed save -------------
  await scenario(async ({ evaluate }) => {
    await loadValidFile(evaluate);
    await waitRows(evaluate);
    const before = await evaluate(SNAPSHOT);
    assert.equal(before.heading, "Local file");
    assert.equal(before.rows, 13);
    assert.equal(await evaluate("document.getElementById('folder-remember').checked"), true);
    await evaluate(`(() => {
      window.__folderStoreProbe.mode = 'delay';
      const bad = new File([new TextEncoder().encode('definitely not ARCH')], 'short.bin', { lastModified: 7 });
      window.DialogueGameFolder.locateInFolder = async () => ({ file: null });
      window.DialogueGameFolder.discoverContainer = async () => ({ container: { path: 'SyntheticFolder/ebc8c781/short.bin', file: bad } });
      window.showDirectoryPicker = async () => ({ name: 'SyntheticFolder', kind: 'directory', getFileHandle: async () => ({}) });
      return true;
    })()`);
    await evaluate("document.getElementById('open-local-folder').click()");
    await waitFor(() => evaluate("document.getElementById('local-attempt-status').textContent.includes('The ARCH file is too short')"), "malformed folder durable error", 30000);
    await new Promise(r => setTimeout(r, 400));
    const after = await evaluate(SNAPSHOT);
    const probe = await evaluate(PROBE);
    assert.equal(probe.saveCalls.length, 0);
    assert.equal(probe.release, false);
    assert.equal(after.heading, before.heading);
    assert.equal(after.name, before.name);
    assert.equal(after.status, before.status);
    assert.equal(after.rows, 13);
    assert.deepEqual(after.committed, before.committed);
    assert.match(after.attempt, /The ARCH file is too short/);
    assert.doesNotMatch(after.attempt, /remembered/i);
    assert.equal(after.progressHidden, true);
  });

  // ---- 7. Valid folder commits before delayed save; newer selection; storage failure ----
  await scenario(async ({ evaluate }) => {
    const goodB64 = JSON.stringify(b64);
    await evaluate(`(() => {
      window.__folderStoreProbe.mode = 'delay';
      const good = new File([Uint8Array.from(atob(${goodB64}), c => c.charCodeAt(0))], 'synthetic-nameplate.bin', { lastModified: 1 });
      window.DialogueGameFolder.locateInFolder = async () => ({ file: null });
      window.DialogueGameFolder.discoverContainer = async () => ({ container: { path: 'SyntheticFolder/ebc8c781/synthetic-nameplate.bin', file: good } });
      window.showDirectoryPicker = async () => ({ name: 'SyntheticFolder', kind: 'directory', getFileHandle: async () => ({}) });
      return true;
    })()`);
    await evaluate("document.getElementById('open-local-folder').click()");
    await waitFor(() => evaluate("window.DialogueFatesr.state.ids.length === 13 && document.getElementById('source-heading').textContent === 'Game folder'"), "valid folder commit", 45000);
    const committed = await evaluate(SNAPSHOT);
    const probe = await evaluate(PROBE);
    assert.equal(committed.committed.kind, "folder");
    assert.equal(probe.saveCalls.length, 1);
    assert.equal(probe.saveCalls[0].expected, 0);
    assert.equal(probe.saveCalls[0].record.containerPath, "SyntheticFolder/ebc8c781/synthetic-nameplate.bin");
    assert.equal(probe.release, true);
    assert.doesNotMatch(committed.attempt, /remembered/i);

    // A newer malformed parse fails while the folder save is still pending.
    await evaluate(INJECT_FILE("#file-input", malformed, "newer-bad.bin"));
    await waitFor(() => evaluate("document.getElementById('local-attempt-status').textContent.includes('Could not read the container')"), "newer durable parse error", 30000);
    const before = await evaluate(SNAPSHOT);
    await evaluate("window.__folderStoreProbe.release()");
    await new Promise(r => setTimeout(r, 400));
    assert.deepEqual(await evaluate(SNAPSHOT), before);
    assert.equal((await evaluate(PROBE)).saveCalls.length, 1);

    // Honest storage failure preserves the accepted folder and records detail.
    await evaluate(`(() => {
      window.__folderStoreProbe.mode = 'throw';
      window.DialogueGameFolder.discoverContainer = async () => ({
        container: { path: 'SyntheticFolder/ebc8c781/synthetic-nameplate.bin',
          file: new File([Uint8Array.from(atob(${goodB64}), c => c.charCodeAt(0))], 'synthetic-nameplate.bin', { lastModified: 2 }) }
      });
      return true;
    })()`);
    await evaluate("document.getElementById('open-local-folder').click()");
    await waitFor(() => evaluate("document.getElementById('local-attempt-status').textContent.includes('Could not save the folder: storage quota exceeded')"), "honest storage failure", 30000);
    const failed = await evaluate(SNAPSHOT);
    assert.equal(failed.heading, "Game folder");
    assert.equal(failed.rows, 13);
    assert.match(failed.status, /^Local game folder selected/);
  });

  // ---- 8. Changed remembered-path shortcut: invalid file cannot be re-saved ----
  await scenario(async ({ evaluate }) => {
    const goodB64 = JSON.stringify(b64);
    await evaluate(`(() => {
      window.__folderStoreProbe.mode = 'normal';
      const good = new File([Uint8Array.from(atob(${goodB64}), c => c.charCodeAt(0))], 'synthetic-nameplate.bin', { lastModified: 1 });
      window.DialogueGameFolder.locateInFolder = async () => ({ file: null });
      window.DialogueGameFolder.discoverContainer = async () => ({ container: { path: 'SyntheticFolder/ebc8c781/synthetic-nameplate.bin', file: good } });
      return true;
    })()`);
    await evaluate("window.DialogueFatesr.connectHandle({ name: 'SyntheticFolder', kind: 'directory', getFileHandle: async () => ({}) })");
    await waitFor(() => evaluate("window.DialogueFatesr.state.ids.length === 13 && /remembered/i.test(document.getElementById('local-attempt-status').textContent)"), "valid folder remembered", 45000);
    const accepted = await evaluate(SNAPSHOT);
    const beforeCalls = (await evaluate(PROBE)).saveCalls.length;
    assert.equal(beforeCalls, 1);

    // The saved-index shortcut now finds a changed, genuinely malformed file.
    await evaluate(`(() => {
      window.__folderStoreProbe.mode = 'delay';
      const bad = new File([new TextEncoder().encode('definitely not ARCH')], 'synthetic-nameplate.bin', { lastModified: 9 });
      window.DialogueGameFolder.locateInFolder = async () => ({ changed: true, file: bad });
      return true;
    })()`);
    await evaluate("window.DialogueFatesr.connectHandle({ name: 'SyntheticFolder', kind: 'directory', getFileHandle: async () => ({}) })");
    await waitFor(() => evaluate("document.getElementById('local-attempt-status').textContent.includes('The ARCH file is too short')"), "changed shortcut durable error", 30000);
    await new Promise(r => setTimeout(r, 400));
    const probe = await evaluate(PROBE);
    const after = await evaluate(SNAPSHOT);
    assert.equal(probe.saveCalls.length, beforeCalls);
    assert.equal(probe.release, false);
    assert.equal(after.heading, accepted.heading);
    assert.equal(after.status, accepted.status);
    assert.equal(after.name, accepted.name);
    assert.equal(after.rows, 13);
    assert.deepEqual(after.committed, accepted.committed);
    assert.match(after.attempt, /The ARCH file is too short/);
    assert.doesNotMatch(after.attempt, /remembered/i);
  });
}

test("source lifecycle browser: source viewer (fatesr.html)", { timeout: 240000 }, async t => {
  const server = await startServer(repoRoot);
  try { await runEntry(t, { kind: "source", path: "/tools/dialogue-viewer/fatesr.html" }, server.address().port); }
  finally { await new Promise(r => server.close(r)); }
});

test("source lifecycle browser: parity-built website (/dialogue/)", { timeout: 240000 }, async t => {
  const server = await startServer(repoRoot);
  try { await runEntry(t, { kind: "website", path: "/website/dialogue/" }, server.address().port); }
  finally { await new Promise(r => server.close(r)); }
});