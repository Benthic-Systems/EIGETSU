const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { webcrypto } = require("node:crypto");

// Source transaction lifecycle regression (#287): ONE generation token across
// file, drop, folder and hosted selection paths. Candidate metadata is
// isolated until a successful parse/hosted validation commits corpus and
// metadata together. Runs against both the source entry and the parity-built
// website copy. Every fixture is synthetic; no game data or network access.
const root = path.resolve(__dirname, "..", "..", "..");
const entries = [path.resolve(__dirname, ".."), path.join(root, "website", "dialogue")];

function stubElement() {
  const listeners = {};
  return {
    textContent: "", hidden: false, checked: false, dataset: {}, attributes: {},
    get className() { return [...this.classList.set].join(" "); },
    set className(value) { this.classList.set = new Set(String(value || "").split(/\s+/).filter(Boolean)); },
    style: { setProperty(name, value) { this[name] = value; } },
    scrollTop: 0, clientHeight: 0, offsetHeight: 0, children: [], value: "",
    classList: {
      set: new Set(),
      add(name) { this.set.add(name); },
      remove(name) { this.set.delete(name); },
      toggle(name, force) {
        const next = force === undefined ? !this.set.has(name) : !!force;
        if (next) this.set.add(name); else this.set.delete(name);
        return next;
      },
      contains(name) { return this.set.has(name); }
    },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    fire(type, event) { for (const fn of listeners[type] || []) fn(event || {}); },
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren(...nodes) { this.children = nodes.flatMap(node => (node && node.isFragment ? node.children : [node])); },
    setAttribute(name, value) { this.attributes[name] = value; },
    getAttribute(name) { return this.attributes[name] === undefined ? null : this.attributes[name]; },
    removeAttribute(name) { delete this.attributes[name]; },
    focus() {}, click() { this.clicked = true; this.fire("click"); },
    closest() { return null; }, remove() {}, select() {}
  };
}

function response(bytes) {
  return {
    ok: true, status: 200,
    async json() { return JSON.parse(bytes.toString("utf8")); },
    async arrayBuffer() { return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength); }
  };
}

function createViewer(directory, options = {}) {
  const elements = new Map();
  const get = id => { if (!elements.has(id)) elements.set(id, stubElement()); return elements.get(id); };
  const document = {
    getElementById: get,
    createElement: tag => { const node = stubElement(); node.tagName = String(tag || "").toUpperCase(); return node; },
    createElementNS: (_, tag) => document.createElement(tag),
    createTextNode: text => ({ text }),
    createDocumentFragment: () => { const fragment = stubElement(); fragment.isFragment = true; return fragment; },
    querySelectorAll: () => [],
    body: stubElement(),
    documentElement: stubElement()
  };
  const site = path.join(root, "website", "dialogue");
  const base = "https://example.test/dialogue/demo-api";
  const workers = [];
  const sandbox = {
    document, console, URL, TextDecoder, TextEncoder, crypto: webcrypto,
    location: { href: "https://example.test/dialogue/index.html" },
    navigator: { clipboard: { writeText: async () => {} } },
    performance: { now: () => 0 },
    setTimeout: (fn, ms) => { const timer = setTimeout(fn, ms); if (timer.unref) timer.unref(); return timer; },
    clearTimeout, setInterval: () => 0, clearInterval: () => {}, requestAnimationFrame: () => 0,
    window: { addEventListener() {} },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    EIGETSU_HOSTED_BASE: "./demo-api",
    Worker: class {
      constructor(url) { this.url = url; this.messages = []; this.listeners = {}; workers.push(this); }
      addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
      fire(type, event) { for (const fn of this.listeners[type] || []) fn(event); }
      postMessage(message) { this.messages.push(message); }
      terminate() { this.terminated = true; }
    },
    fetch: async url => {
      if (!String(url).startsWith(base + "/")) return { ok: false, status: 404 };
      const file = path.join(site, "demo-api", ...String(url).slice(base.length + 1).split("/"));
      if (!file.startsWith(path.join(site, "demo-api") + path.sep) || !fs.existsSync(file)) return { ok: false, status: 404 };
      let bytes = fs.readFileSync(file);
      if (options.fetchPatch) {
        const patched = await options.fetchPatch(String(url), bytes);
        if (patched !== undefined) bytes = patched;
      }
      return response(bytes);
    }
  };
  if (options.folderApi) sandbox.DialogueGameFolder = options.folderApi;
  if (options.showDirectoryPicker) sandbox.showDirectoryPicker = options.showDirectoryPicker;
  sandbox.DialogueTextFormat = require("../text-format.js");
  vm.createContext(sandbox);
  for (const file of ["hosted-client.js", "reading-state.js", "fatesr.js"]) {
    vm.runInContext(fs.readFileSync(path.join(directory, file), "utf8"), sandbox, { filename: file });
  }
  get("source-eyebrow").lastChild = { textContent: " Research Mode · Local source" };
  get("folder-status").textContent = "No game folder selected.";
  get("source-name").textContent = "No file loaded";
  get("source-size").textContent = "Open your Fate/Samurai Remnant folder";
  get("stats").hidden = true;
  get("folder-remember").checked = true;
  get("reader-position-percent").textContent = "0% corpus";
  sandbox.DialogueFatesr.prefillHostedBase();
  return { sandbox, get, viewer: sandbox.DialogueFatesr, workers };
}

const doneMessage = (lines, options = {}) => ({
  data: {
    type: "done",
    ids: lines.map((_, i) => "synthetic/" + i),
    groupStarts: options.groupStarts || lines.map(() => 20077),
    lineNumbers: lines.map((_, i) => i),
    eventIds: lines.map(() => null),
    texts: options.texts || [lines.map(line => line), lines.map(() => "en"), [], [], []],
    keys: lines.map(line => line),
    languages: ["ja", "en", "ko", "zh-Hans", "zh-Hant"],
    stats: { entries: options.entries || 1, tables: 1, fiveMemberGroups: 1, lines: lines.length, eventLinesJaOrEn: 0, distinctEvents: 0, bytesRead: 1, reads: 1 },
    timings: { totalMs: 1 }
  }
});

const ROWS = Array.from({ length: 13 }, (_, i) => "synthetic line " + (i + 1));
const snapshot = get => ({
  status: get("folder-status").textContent,
  attempt: get("local-attempt-status").textContent,
  attemptHidden: get("local-attempt-status").hidden,
  heading: get("source-heading").textContent,
  title: get("source-title").textContent,
  intro: get("source-intro").textContent,
  name: get("source-name").textContent,
  size: get("source-size").textContent,
  statsHidden: get("stats").hidden,
  lines: get("stat-lines").textContent,
  progressHidden: get("progress").hidden,
  progressWidth: get("progress-fill").style.width,
  resultCount: get("result-count").textContent
});

function loadFile(viewer, get, workers, name, size) {
  const token = viewer.sourceSelection().token;
  get("file-input").fire("change", { target: { files: [{ name, size }] } });
  assert.equal(viewer.sourceSelection().token, token + 1);
  return workers[workers.length - 1];
}

test("source lifecycle: malformed file after valid 13 rows commits nothing and keeps durable error", () => {
  for (const directory of entries) {
    const { viewer, get, workers } = createViewer(directory);
    loadFile(viewer, get, workers, "valid-13.bin", 13);
    assert.equal(snapshot(get).heading, "Choose a source");
    assert.equal(snapshot(get).name, "No file loaded");
    assert.equal(viewer.sourceSelection().pending.kind, "file");
    workers[0].fire("message", doneMessage(ROWS));
    assert.equal(viewer.state.ids.length, 13);
    assert.equal(get("stat-lines").textContent, "13");
    const before = snapshot(get);
    assert.equal(before.heading, "Local file");
    assert.equal(before.name, "valid-13.bin");
    assert.match(before.status, /^Local file loaded · Single container: valid-13.bin loaded./);
    const committed = viewer.sourceSelection().committed;
    assert.equal(committed.kind, "file");
    assert.equal(committed.name, "valid-13.bin");

    // A genuinely malformed synthetic file produces a real worker parse error.
    const bad = loadFile(viewer, get, workers, "definitely not ARCH", 20);
    assert.deepEqual(viewer.sourceSelection().committed, committed);
    // Pending metadata is isolated: the active card never switches to the bad name.
    assert.equal(snapshot(get).name, before.name);
    assert.equal(snapshot(get).heading, before.heading);
    assert.equal(get("local-attempt-status").textContent, "Reading definitely not ARCH…");
    bad.fire("message", { data: { type: "error", message: "not an ARCH container" } });

    const after = snapshot(get);
    assert.equal(after.heading, before.heading);
    assert.equal(after.title, before.title);
    assert.equal(after.intro, before.intro);
    assert.equal(after.name, before.name);
    assert.equal(after.size, before.size);
    assert.equal(after.status, before.status);
    assert.equal(after.lines, "13");
    assert.equal(after.resultCount, "13");
    assert.equal(after.progressHidden, true);
    assert.equal(after.attemptHidden, false);
    assert.equal(after.attempt, "Could not read the container: not an ARCH container");
    assert.equal(viewer.state.ids.length, 13);
    assert.deepEqual(viewer.sourceSelection().committed, committed);
    assert.equal(viewer.sourceSelection().pending, null);
    // A late message from the failed worker cannot resurrect a commit.
    bad.fire("message", doneMessage(["stale line"]));
    assert.equal(viewer.state.ids.length, 13);
    assert.equal(get("stat-lines").textContent, "13");
  }
});

test("source lifecycle: malformed first file shows durable error with no prior source", () => {
  for (const directory of entries) {
    const { viewer, get, workers } = createViewer(directory);
    const bad = loadFile(viewer, get, workers, "definitely not ARCH", 20);
    bad.fire("message", { data: { type: "error", message: "not an ARCH container" } });
    const state = snapshot(get);
    assert.equal(state.heading, "Choose a source");
    assert.equal(state.title, "Dialogue source viewer");
    assert.equal(state.name, "No file loaded");
    assert.equal(state.size, "Open your Fate/Samurai Remnant folder");
    assert.equal(state.progressHidden, true);
    assert.equal(state.statsHidden, true);
    assert.equal(viewer.state.ids.length, 0);
    assert.equal(viewer.sourceSelection().committed, null);
    assert.match(state.status, /Could not read the container: not an ARCH container/);
  }
});

test("source lifecycle: delayed old folder discovery cannot overwrite newer standalone file", async () => {
  for (const directory of entries) {
    let releaseOld;
    const folderApi = {
      openFolderStore: () => ({ state: async () => ({ revision: 0, keep: true, saved: null }) }),
      discoverContainer: () => new Promise(resolve => { releaseOld = () => resolve({ container: { path: "OldGame/ebc8c781/old.bin", file: { name: "old.bin", size: 13 } } }); })
    };
    const { viewer, get, workers } = createViewer(directory, { folderApi });
    const oldFolder = viewer.connectHandle({ name: "OldGame", kind: "directory" });
    assert.equal(viewer.sourceSelection().pending.kind, "folder");
    const oldToken = viewer.sourceSelection().token;

    // A newer standalone file fully validates while the folder discovery waits.
    const newer = loadFile(viewer, get, workers, "newer-13.bin", 13);
    assert.equal(viewer.sourceSelection().token, oldToken + 1);
    newer.fire("message", doneMessage(ROWS));
    const committed = viewer.sourceSelection().committed;
    assert.equal(committed.kind, "file");
    const before = snapshot(get);
    assert.equal(before.heading, "Local file");
    assert.equal(before.lines, "13");
    assert.equal(viewer.state.ids.length, 13);

    // Old discovery resolves with a valid synthetic archive: ignored entirely.
    releaseOld();
    await oldFolder;
    assert.equal(workers.length, 1);
    assert.deepEqual(viewer.sourceSelection().committed, committed);
    assert.deepEqual(snapshot(get), before);
    assert.equal(viewer.state.ids.length, 13);
  }
});

test("source lifecycle: inverse old file to newer folder and delayed file to newer file", async () => {
  for (const directory of entries) {
    let releaseOld;
    const folderApi = {
      openFolderStore: () => ({ state: async () => ({ revision: 0, keep: true, saved: null }) }),
      discoverContainer: async () => ({ container: { path: "NewGame/ebc8c781/new.bin", file: { name: "new.bin", size: 13 } } })
    };
    const { viewer, get, workers } = createViewer(directory, { folderApi });

    // Old file parse is still in flight; newer folder wins.
    const oldFile = loadFile(viewer, get, workers, "old-file.bin", 13);
    assert.notEqual(workers[0].terminated, true);
    const folderPromise = viewer.connectHandle({ name: "NewGame", kind: "directory" });
    assert.equal(workers[0].terminated, true);
    await folderPromise;
    assert.equal(workers.length, 2);
    workers[1].fire("message", doneMessage(ROWS, { entries: 2 }));
    const folderCommitted = viewer.sourceSelection().committed;
    assert.equal(folderCommitted.kind, "folder");
    assert.equal(folderCommitted.path, "NewGame/ebc8c781/new.bin");
    assert.equal(get("source-heading").textContent, "Game folder");
    const before = snapshot(get);
    // Old file worker messages cannot overwrite the committed folder.
    oldFile.fire("message", doneMessage(["stale old file"]));
    oldFile.fire("message", { data: { type: "error", message: "stale failure" } });
    assert.equal(viewer.sourceSelection().committed, folderCommitted);
    assert.deepEqual(snapshot(get), before);
    assert.equal(viewer.state.ids.length, 13);

    // Delayed older file selection cannot overwrite a newer file selection.
    const first = loadFile(viewer, get, workers, "delayed.bin", 13);
    const second = loadFile(viewer, get, workers, "winner.bin", 13);
    assert.equal(workers[2].terminated, true);
    second.fire("message", doneMessage(["winner 1", "winner 2"]));
    const winner = viewer.sourceSelection().committed;
    assert.equal(winner.name, "winner.bin");
    first.fire("message", doneMessage(["stale delayed"]));
    assert.deepEqual(viewer.sourceSelection().committed, winner);
    assert.equal(viewer.state.ids.length, 2);
    assert.equal(get("source-name").textContent, "winner.bin");
    assert.equal(get("stat-lines").textContent, "2");
    assert.equal(releaseOld, undefined);
  }
});

test("source lifecycle: hosted validation, staleness and failure preserve accepted local source", async () => {
  for (const directory of entries) {
    let releaseHosted;
    const { viewer, get, workers } = createViewer(directory, {
      fetchPatch: url => {
        if (!url.endsWith("/v1/manifest")) return undefined;
        return new Promise(resolve => { releaseHosted = () => resolve(fs.readFileSync(path.join(root, "website", "dialogue", "demo-api", "v1", "manifest"))); });
      }
    });
    // Commit a valid local 13-row source first.
    loadFile(viewer, get, workers, "accepted-13.bin", 13);
    workers[0].fire("message", doneMessage(ROWS));
    const committed = viewer.sourceSelection().committed;
    const before = snapshot(get);
    assert.equal(viewer.state.ids.length, 13);

    // Hosted fetch is in flight; a newer local parse commits before it resolves.
    const hostedPromise = viewer.loadHosted();
    const newer = loadFile(viewer, get, workers, "newer-13.bin", 13);
    newer.fire("message", doneMessage(ROWS, { entries: 3 }));
    releaseHosted();
    await hostedPromise;
    assert.equal(viewer.sourceSelection().committed.kind, "file");
    assert.equal(viewer.sourceSelection().committed.name, "newer-13.bin");
    assert.equal(viewer.hosted.manifest, null);
    assert.equal(get("source-heading").textContent, "Local file");
    assert.equal(get("stat-resources").textContent, "3");

    // A failing hosted attempt leaves the accepted local source untouched and
    // records a durable error in the separate attempt channel.
    const failing = createViewer(directory, { fetchPatch: url => {
      if (url.endsWith("/v1/manifest")) return Buffer.from("not json", "utf8");
      return undefined;
    } });
    failing.get("file-input").fire("change", { target: { files: [{ name: "accepted.bin", size: 13 }] } });
    failing.workers[0].fire("message", doneMessage(ROWS));
    const accepted = snapshot(failing.get);
    await failing.viewer.loadHosted();
    assert.deepEqual(snapshot(failing.get), { ...accepted, attempt: failing.get("local-attempt-status").textContent, attemptHidden: false });
    assert.equal(failing.get("source-heading").textContent, "Local file");
    assert.equal(failing.viewer.state.ids.length, 13);
    assert.match(failing.get("local-attempt-status").textContent, /Could not load the hosted dataset/);

    // A successful hosted validation atomically swaps corpus and framing.
    const hosted = createViewer(directory);
    hosted.get("file-input").fire("change", { target: { files: [{ name: "before-hosted.bin", size: 13 }] } });
    hosted.workers[0].fire("message", doneMessage(ROWS));
    await hosted.viewer.loadHosted();
    assert.equal(hosted.viewer.sourceSelection().committed.kind, "hosted");
    assert.equal(hosted.get("source-heading").textContent, "Hosted synthetic dataset");
    assert.equal(hosted.get("source-name").textContent, "Hosted · eigetsu-demo");
    assert.equal(hosted.get("stat-lines").textContent, "12");
    assert.equal(hosted.viewer.state.ids.length, 12);
    assert.equal(hosted.viewer.state.sourceName, "");
    assert.equal(hosted.get("local-attempt-status").hidden, true);
    // A later local commit replaces hosted framing and clears hosted metadata.
    hosted.get("file-input").fire("change", { target: { files: [{ name: "after-hosted.bin", size: 13 }] } });
    hosted.workers[1].fire("message", doneMessage(ROWS));
    assert.equal(hosted.viewer.hosted.manifest, null);
    assert.equal(hosted.get("source-heading").textContent, "Local file");
    assert.equal(hosted.get("stat-lines").textContent, "13");
    assert.equal(committed.name, "accepted-13.bin");
  }
});

test("source lifecycle: empty/canceled pickers and stale folder persistence never rewrite active source", async () => {
  for (const directory of entries) {
    let releaseSave;
    const folderApi = {
      openFolderStore: () => ({
        state: async () => ({ revision: 0, keep: true, saved: null }),
        save: () => new Promise(resolve => { releaseSave = () => resolve({ ok: true, revision: 1, keptHandle: false }); })
      }),
      discoverFromFiles: async listing => ({ container: listing[0] })
    };
    const { viewer, get, workers } = createViewer(directory, { folderApi });
    const folderPromise = viewer.connectFiles([{ path: "OldGame/ebc8c781/old.bin", name: "old.bin", file: { name: "old.bin", size: 13 } }]);
    // Wait for discovery to dispatch the parse; folder persistence is still pending.
    for (let i = 0; i < 50 && !workers.length; i++) await new Promise(resolve => setTimeout(resolve, 1));
    assert.equal(workers.length, 1);
    workers[0].fire("message", doneMessage(ROWS));
    const committed = viewer.sourceSelection().committed;
    assert.equal(committed.kind, "folder");
    assert.equal(snapshot(get).heading, "Game folder");

    // A newer valid standalone file commits while the folder's save awaits.
    const newer = loadFile(viewer, get, workers, "newer.bin", 13);
    newer.fire("message", doneMessage(["newer 1", "newer 2"]));
    const newCommitted = viewer.sourceSelection().committed;
    const active = snapshot(get);
    assert.equal(active.heading, "Local file");
    assert.equal(active.lines, "2");

    releaseSave();
    await folderPromise;
    assert.deepEqual(viewer.sourceSelection().committed, newCommitted);
    assert.deepEqual(snapshot(get), active);

    // Empty local file and folder pickers are tracked as canceled intents.
    const token = viewer.sourceSelection().token;
    get("file-input").fire("change", { target: { files: [] } });
    assert.equal(viewer.sourceSelection().token, token + 1);
    assert.equal(get("local-attempt-status").textContent, "Local file selection was canceled.");
    assert.deepEqual(snapshot(get), { ...active, attempt: "Local file selection was canceled.", attemptHidden: false });
    get("folder-input").fire("change", { target: { files: [] } });
    assert.equal(viewer.sourceSelection().token, token + 2);
    assert.equal(get("local-attempt-status").textContent, "Local folder selection was canceled.");
    assert.equal(get("source-heading").textContent, "Local file");
    assert.equal(viewer.state.ids.length, 2);
    assert.deepEqual(viewer.sourceSelection().committed, newCommitted);
  }
});

test("source lifecycle: accepted association mapping survives a malformed attempt", () => {
  const mapping = {
    schemaVersion: 1,
    source: { dialogueGroup: [20077], containerBytes: 13, container: "accepted-13.bin" },
    associations: [{ kind: "chapter", id: "c1", label: "Verified Chapter", rows: [0, 1], status: "verified" }]
  };
  for (const directory of entries) {
    const { viewer, get, workers } = createViewer(directory);
    loadFile(viewer, get, workers, "accepted-13.bin", 13);
    workers[0].fire("message", doneMessage(ROWS));
    assert.equal(viewer.applyAssociations(viewer.readAssociations(mapping, 13, "accepted-13.bin")), true);
    const mappingStatus = get("mapping-status").textContent;
    const bad = loadFile(viewer, get, workers, "definitely not ARCH", 20);
    bad.fire("message", { data: { type: "error", message: "not an ARCH container" } });
    assert.equal(get("mapping-status").textContent, mappingStatus);
    assert.equal(viewer.state.ids.length, 13);
    assert.match(get("local-attempt-status").textContent, /not an ARCH container/);
    // A valid different container clears the mapping at commit.
    const other = loadFile(viewer, get, workers, "different.bin", 99);
    other.fire("message", doneMessage(["other line"]));
    assert.equal(get("mapping-status").hidden, true);
    assert.equal(get("source-name").textContent, "different.bin");
  }
});

// ---- Post-commit folder persistence gate (#287) --------------------------
// Folder discovery/reconnect may propose a malformed candidate. Remembering
// must be a consequence of a validated commit, never a parallel side effect.

async function waitForWorker(workers, count = 1) {
  for (let i = 0; i < 100 && workers.length < count; i++) await new Promise(resolve => setTimeout(resolve, 1));
  assert.equal(workers.length, count);
}

function persistenceFolderApi(options = {}) {
  const calls = [];
  const store = {
    state: async () => ({ revision: options.revision === undefined ? 0 : options.revision, keep: true, saved: options.saved || null }),
    save: (record, dir, expected) => {
      calls.push({ record, dir, expected, atCommit: options.atCommit ? options.atCommit() : null });
      return options.save ? options.save(record, dir, expected) : Promise.resolve({ ok: true, revision: expected + 1, keptHandle: !!dir });
    }
  };
  return {
    calls,
    openFolderStore: () => store,
    locateInFolder: options.locateInFolder || (async () => ({ file: null })),
    discoverContainer: options.discoverContainer || (async () => ({ container: null })),
    discoverFromFiles: options.discoverFromFiles || (async () => ({ container: null })),
    accessState: options.accessState || (async () => "granted")
  };
}

test("folder persistence gate: malformed discovered candidate with Remember checked never saves and keeps durable parse error", async () => {
  for (const directory of entries) {
    let releaseSave;
    const folderApi = persistenceFolderApi({
      discoverContainer: async () => ({
        container: { path: "SyntheticFolder/ebc8c781/short.bin", file: { name: "short.bin", size: 4, lastModified: 7 } }
      }),
      save: () => new Promise(resolve => { releaseSave = () => resolve({ ok: true, revision: 1, keptHandle: true }); })
    });
    const handle = { name: "SyntheticFolder", kind: "directory", getFileHandle: async () => ({}) };
    const { viewer, get, workers } = createViewer(directory, { folderApi, showDirectoryPicker: async () => handle });
    await new Promise(resolve => setTimeout(resolve, 20));
    get("folder-remember").checked = true;

    // Commit a valid standalone 13-row source first so the rejection must
    // preserve the accepted source and its status verbatim.
    loadFile(viewer, get, workers, "accepted-13.bin", 13);
    workers[0].fire("message", doneMessage(ROWS));
    const committed = viewer.sourceSelection().committed;
    const before = snapshot(get);
    assert.equal(before.heading, "Local file");
    assert.equal(before.lines, "13");

    const folderPromise = viewer.connectHandle(handle);
    await waitForWorker(workers, 2);
    assert.equal(viewer.sourceSelection().pending.kind, "folder");
    assert.equal(viewer.sourceSelection().pending.persistence.mode, "folder");
    assert.equal(folderApi.calls.length, 0);
    workers[1].fire("message", { data: { type: "error", message: "The ARCH file is too short" } });
    await folderPromise;
    await new Promise(resolve => setTimeout(resolve, 20));

    assert.equal(folderApi.calls.length, 0);
    assert.equal(releaseSave, undefined);
    assert.deepEqual(viewer.sourceSelection().committed, committed);
    assert.equal(viewer.sourceSelection().pending, null);
    assert.equal(viewer.state.ids.length, 13);
    const after = snapshot(get);
    assert.equal(after.status, before.status);
    assert.equal(after.heading, before.heading);
    assert.equal(after.name, before.name);
    assert.equal(after.lines, "13");
    assert.equal(after.attempt, "Could not read the container: The ARCH file is too short");
    assert.equal(after.attemptHidden, false);
    assert.doesNotMatch(after.attempt, /remembered/i);
  }
});

test("folder persistence gate: valid changed remembered-path file commits before save and Remember-off never saves", async () => {
  for (const directory of entries) {
    const saved = {
      version: 1, folderName: "SyntheticFolder", containerPath: "SyntheticFolder/ebc8c781/valid.bin",
      size: 13, lastModified: 1
    };
    const dir = { name: "SyntheticFolder", kind: "directory", getFileHandle: async () => ({}) };
    let releaseSave;
    const folderApi = persistenceFolderApi({
      revision: 3,
      saved: { index: saved, dir },
      locateInFolder: async () => ({ changed: true, file: { name: "valid.bin", size: 13, lastModified: 9 } }),
      atCommit: () => viewer.sourceSelection().committed,
      save: () => new Promise(resolve => { releaseSave = () => resolve({ ok: true, revision: 4, keptHandle: true }); })
    });
    const { viewer, get, workers } = createViewer(directory, { folderApi });
    // initFolder auto-reconnects with the granted handle; hold its save first.
    for (let i = 0; i < 50 && workers.length < 1; i++) await new Promise(resolve => setTimeout(resolve, 1));
    assert.equal(workers.length, 1);
    assert.equal(folderApi.calls.length, 0);
    assert.equal(viewer.sourceSelection().committed, null);
    workers[0].fire("message", doneMessage(ROWS));
    assert.equal(viewer.sourceSelection().committed.kind, "folder");
    assert.equal(viewer.sourceSelection().committed.path, saved.containerPath);
    assert.equal(folderApi.calls.length, 1);
    assert.equal(folderApi.calls[0].expected, 3);
    assert.equal(folderApi.calls[0].atCommit, viewer.sourceSelection().committed);
    releaseSave();
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.match(get("local-attempt-status").textContent, /Game folder remembered/);

    // Remember off: a valid commit is still accepted, but no save is issued.
    const offApi = persistenceFolderApi({
      revision: 2,
      saved: { index: saved, dir },
      locateInFolder: async () => ({ changed: true, file: { name: "valid.bin", size: 13, lastModified: 10 } })
    });
    const off = createViewer(directory, { folderApi: offApi });
    off.get("folder-remember").checked = false;
    for (let i = 0; i < 50 && off.workers.length < 1; i++) await new Promise(resolve => setTimeout(resolve, 1));
    off.workers[0].fire("message", doneMessage(ROWS));
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(off.viewer.sourceSelection().committed.kind, "folder");
    assert.equal(offApi.calls.length, 0);
    assert.equal(off.get("local-attempt-status").textContent, "The folder was opened but not remembered (Remember is off).");
  }
});

test("folder persistence gate: delayed save cannot mask a newer selection or its durable failure", async () => {
  for (const directory of entries) {
    let releaseSave;
    const handle = { name: "SyntheticFolder", kind: "directory", getFileHandle: async () => ({}) };
    const folderApi = persistenceFolderApi({
      discoverContainer: async () => ({
        container: { path: "SyntheticFolder/ebc8c781/valid.bin", file: { name: "valid.bin", size: 13, lastModified: 1 } }
      }),
      save: () => new Promise(resolve => { releaseSave = () => resolve({ ok: true, revision: 1, keptHandle: true }); })
    });
    const { viewer, get, workers } = createViewer(directory, { folderApi });
    await new Promise(resolve => setTimeout(resolve, 20));
    get("folder-remember").checked = true;

    const folderPromise = viewer.connectHandle(handle);
    await waitForWorker(workers, 1);
    workers[0].fire("message", doneMessage(ROWS));
    const folderCommitted = viewer.sourceSelection().committed;
    assert.equal(folderCommitted.kind, "folder");
    assert.equal(folderApi.calls.length, 1);

    // A newer parse fails: its durable error must survive the delayed save.
    const newer = loadFile(viewer, get, workers, "newer-bad.bin", 20);
    newer.fire("message", { data: { type: "error", message: "newer ARCH container is truncated" } });
    const before = snapshot(get);
    assert.equal(before.attempt, "Could not read the container: newer ARCH container is truncated");
    releaseSave();
    await folderPromise;
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(folderApi.calls.length, 1);
    assert.equal(viewer.sourceSelection().committed, folderCommitted);
    assert.deepEqual(snapshot(get), before);
    assert.doesNotMatch(get("local-attempt-status").textContent, /remembered/i);
  }
});

test("folder persistence gate: honest storage failure and CAS conflict keep the accepted folder", async () => {
  for (const directory of entries) {
    for (const mode of ["throw", "conflict"]) {
      const handle = { name: "SyntheticFolder", kind: "directory", getFileHandle: async () => ({}) };
      const folderApi = persistenceFolderApi({
        revision: 5,
        discoverContainer: async () => ({
          container: { path: "SyntheticFolder/ebc8c781/valid.bin", file: { name: "valid.bin", size: 13, lastModified: 1 } }
        }),
        save: mode === "throw"
          ? async () => { throw new Error("storage quota exceeded"); }
          : async () => ({ ok: false, revision: 9 })
      });
      const { viewer, get, workers } = createViewer(directory, { folderApi });
      await new Promise(resolve => setTimeout(resolve, 20));
      await viewer.connectHandle(handle);
      workers[0].fire("message", doneMessage(ROWS));
      await new Promise(resolve => setTimeout(resolve, 20));
      assert.equal(viewer.sourceSelection().committed.kind, "folder");
      assert.equal(viewer.state.ids.length, 13);
      assert.equal(get("stat-lines").textContent, "13");
      assert.match(get("folder-status").textContent, /^Local game folder selected/);
      assert.equal(get("local-attempt-status").hidden, false);
      if (mode === "throw") assert.equal(get("local-attempt-status").textContent, "Could not save the folder: storage quota exceeded");
      else assert.match(get("local-attempt-status").textContent, /Another tab changed the saved folder/);
    }
  }
});

test("folder persistence gate: an invalid changed remembered-path shortcut cannot be re-saved", async () => {
  for (const directory of entries) {
    const saved = {
      version: 1, folderName: "SyntheticFolder", containerPath: "SyntheticFolder/ebc8c781/changed.bin",
      size: 13, lastModified: 1
    };
    const dir = { name: "SyntheticFolder", kind: "directory", getFileHandle: async () => ({}) };
    let permission = "prompt";
    const folderApi = persistenceFolderApi({
      revision: 4,
      saved: { index: saved, dir },
      locateInFolder: async () => ({ changed: true, file: { name: "changed.bin", size: 4, lastModified: 2 } }),
      accessState: async () => permission
    });
    const { viewer, get, workers } = createViewer(directory, { folderApi });
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(workers.length, 0);
    assert.equal(folderApi.calls.length, 0);
    permission = "granted";
    // The remembered-path shortcut itself, with the saved directory handle.
    await viewer.connectHandle(dir);
    assert.equal(workers.length, 1);
    assert.equal(viewer.sourceSelection().pending.persistence.mode, "folder");
    workers[0].fire("message", { data: { type: "error", message: "The ARCH file is too short" } });
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(folderApi.calls.length, 0);
    assert.equal(viewer.sourceSelection().committed, null);
    assert.equal(get("folder-status").textContent, "Could not read the container: The ARCH file is too short");
    assert.equal(get("local-attempt-status").textContent, "");
    assert.equal(get("local-attempt-status").hidden, true);

    // The Reconnect button's changed-file shortcut has the same post-commit gate.
    let reconnectPermission = "prompt";
    const reconnectApi = persistenceFolderApi({
      revision: 4,
      saved: { index: saved, dir },
      locateInFolder: async () => ({ changed: true, file: { name: "changed.bin", size: 4, lastModified: 2 } }),
      accessState: async () => reconnectPermission
    });
    const reconnect = createViewer(directory, { folderApi: reconnectApi });
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(reconnect.workers.length, 0);
    assert.equal(reconnect.get("reconnect-folder").hidden, false);
    reconnectPermission = "granted";
    reconnect.get("reconnect-folder").fire("click");
    await waitForWorker(reconnect.workers, 1);
    assert.equal(reconnect.viewer.sourceSelection().pending.persistence.mode, "folder");
    reconnect.workers[0].fire("message", { data: { type: "error", message: "The ARCH file is too short" } });
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(reconnectApi.calls.length, 0);
    assert.equal(reconnect.viewer.sourceSelection().committed, null);
    assert.match(reconnect.get("folder-status").textContent, /The ARCH file is too short/);
  }
});

// A different browser selection may use the same display folder name and file
// metadata. The accepted file list has no permission-bearing directory handle.
// Persisting an unrelated handle would restore the previous folder next visit.
test("folder provenance: same-name file-list selection persists metadata only", async () => {
  for (const directory of entries) {
    const saved = { version: 1, folderName: "SameName", containerPath: "SameName/data/dialogue.bin", size: 13, lastModified: 1 };
    const oldDir = { name: "SameName", kind: "directory" };
    const folderApi = persistenceFolderApi({ revision: 3, saved: { index: saved, dir: oldDir }, accessState: async () => "prompt" });
    const { viewer, get, workers } = createViewer(directory, { folderApi });
    await new Promise(resolve => setTimeout(resolve, 15));
    get("folder-remember").checked = true;
    const file = { name: "dialogue.bin", size: 13, lastModified: 1 };
    await viewer.connectFiles([{ path: saved.containerPath, name: file.name, file }]);
    await waitForWorker(workers);
    assert.equal(folderApi.calls.length, 0);
    workers[0].fire("message", doneMessage(ROWS));
    await new Promise(resolve => setTimeout(resolve, 15));
    assert.equal(folderApi.calls.length, 1);
    assert.equal(folderApi.calls[0].dir, null, "a name match is not directory identity");
    assert.equal(folderApi.calls[0].record.containerPath, saved.containerPath);
    assert.equal(viewer.sourceSelection().committed.kind, "folder");
  }
});

test("folder provenance: reselecting an unchanged path persists the newly chosen handle", async () => {
  for (const directory of entries) {
    for (const name of ["SameName", "RenamedRoot"]) {
      const saved = { version: 1, folderName: "SameName", containerPath: "SameName/data/dialogue.bin", size: 13, lastModified: 1 };
      const oldDir = { name: "SameName", kind: "directory" };
      const freshDir = { name, kind: "directory", getFileHandle: async () => ({}) };
      const file = { name: "dialogue.bin", size: 13, lastModified: 1 };
      let opened;
      const folderApi = persistenceFolderApi({ revision: 3, saved: { index: saved, dir: oldDir }, accessState: async () => "prompt",
        locateInFolder: async (handle, index) => { opened = { handle, index }; return { file }; } });
      const { viewer, get, workers } = createViewer(directory, { folderApi });
      await new Promise(resolve => setTimeout(resolve, 15));
      get("folder-remember").checked = true;
      await viewer.connectHandle(freshDir);
      await waitForWorker(workers);
      assert.equal(folderApi.calls.length, 0);
      workers[0].fire("message", doneMessage(ROWS));
      await new Promise(resolve => setTimeout(resolve, 15));
      assert.equal(folderApi.calls.length, 1, "the selected handle must replace the old handle after validation");
      assert.equal(opened.handle, freshDir);
      assert.equal(opened.index.containerPath, name + "/data/dialogue.bin");
      assert.equal(folderApi.calls[0].dir, freshDir);
      assert.equal(folderApi.calls[0].record.folderName, name);
      assert.equal(folderApi.calls[0].record.containerPath, name + "/data/dialogue.bin");
      assert.equal(viewer.sourceSelection().committed.path, name + "/data/dialogue.bin");
    }
  }
});

test("folder provenance: saved path reuse requires one exact relative path, not a matching basename or tail", async () => {
  for (const directory of entries) {
    const saved = { version: 1, folderName: "Previous", containerPath: "Previous/nested/data/dialogue.bin", size: 13, lastModified: 1 };
    const folderApi = persistenceFolderApi({ saved: { index: saved, dir: null } });
    const { viewer, workers } = createViewer(directory, { folderApi });
    await new Promise(resolve => setTimeout(resolve, 15));
    const listing = ["Current/incorrect/data/dialogue.bin", "Current/nested/data/dialogue.bin"].map(path => ({path, name: "dialogue.bin", file: { name: "dialogue.bin", size: 13, lastModified: 1 }}));
    await viewer.connectFiles(listing);
    await waitForWorker(workers);
    assert.equal(workers[0].messages[0].file, listing[1].file, "same filename, tail and size are not enough");
    workers[0].fire("message", doneMessage(ROWS));
    assert.equal(viewer.sourceSelection().committed.path, listing[1].path);
  }
});

test("folder provenance: missing or duplicate relative path falls back to content discovery", async () => {
  for (const directory of entries) {
    for (const paths of [["Current/first/dialogue.bin", "Current/second/dialogue.bin"], ["Current/nested/data/dialogue.bin", "Current/nested/data/dialogue.bin"]]) {
      const saved = { version: 1, folderName: "Previous", containerPath: "Previous/nested/data/dialogue.bin", size: 13, lastModified: 1 };
      let discoveryCalls = 0;
      const folderApi = persistenceFolderApi({ saved: { index: saved, dir: null }, discoverFromFiles: async () => { discoveryCalls++; return { container: null, reason: "ambiguous" }; } });
      const { viewer, workers } = createViewer(directory, { folderApi });
      await new Promise(resolve => setTimeout(resolve, 15));
      const listing = paths.map(path => ({path, name: "dialogue.bin", file: { name: "dialogue.bin", size: 13, lastModified: 1 }}));
      await viewer.connectFiles(listing);
      assert.equal(discoveryCalls, 1);
      assert.equal(workers.length, 0, "a duplicate/missing relative path must not guess a file");
      assert.equal(viewer.sourceSelection().committed, null);
    }
  }
});
