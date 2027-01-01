const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { webcrypto } = require("node:crypto");

// Issue 287: three Dialogue Viewer presentation fixes, checked against the
// actual website entry (website/dialogue/) and its committed synthetic demo
// API, which is generated from the fictional demo.js sample. No game data.
const root = path.resolve(__dirname, "..", "..", "..");
const site = path.join(root, "website", "dialogue");
const source = path.resolve(__dirname, "..");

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

// Runs the website copy of the viewer scripts in a VM and serves the
// committed demo-api files for its default relative base ("./demo-api").
function createSiteViewer(directory = site, options = {}) {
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
    // Opening a local container only needs a worker that accepts messages.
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
      if (options.manifestPatch && /manifest(\.json)?$/.test(String(url))) {
        const parsed = JSON.parse(bytes.toString("utf8"));
        options.manifestPatch(parsed);
        bytes = Buffer.from(JSON.stringify(parsed), "utf8");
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
  // The hero eyebrow keeps a decorative dot node; model its text node.
  get("source-eyebrow").lastChild = { textContent: " Research Mode · Local source" };
  get("folder-status").textContent = "No game folder selected.";
  get("reader-position-percent").textContent = "0% corpus";
  sandbox.DialogueFatesr.prefillHostedBase();
  return { sandbox, get, viewer: sandbox.DialogueFatesr, workers };
}

const doneMessage = (lines, options = {}) => ({
  data: {
    type: "done",
    ids: lines.map((_, i) => "id/" + i),
    groupStarts: options.groupStarts || lines.map(() => 0),
    lineNumbers: lines.map((_, i) => i),
    eventIds: options.eventIds || lines.map(() => null),
    texts: options.texts || [lines.map(line => line), lines.map(() => "en"), [], [], []],
    keys: options.keys || lines.map(line => line),
    languages: ["ja", "en", "ko", "zh-Hans", "zh-Hant"],
    stats: { entries: 1, tables: 1, fiveMemberGroups: 1, lines: lines.length, eventLinesJaOrEn: 0, distinctEvents: 0, bytesRead: 1, reads: 1 },
    timings: { totalMs: 1 }
  }
});

const ENTRIES = [source, site];

const css = file => fs.readFileSync(file, "utf8");
function rule(text, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = text.match(new RegExp("(^|\\n)" + escaped + "\\s*\\{([^}]*)\\}"));
  return match ? match[2].replace(/\s+/g, " ").trim() : null;
}

test("issue 287: the synthetic website demo loads with every line Unclassified", async () => {
  const { viewer, get } = createSiteViewer();
  await viewer.loadHosted();
  assert.equal(viewer.hosted.manifest.dataset, "eigetsu-demo");
  assert.equal(viewer.hosted.manifest.source.kind, "synthetic");
  viewer.setMode("reader");
  const toc = get("reader-toc").children;
  assert.deepEqual(toc.map(entry => entry.dataset.value), ["unclassified"]);
});

test("issue 287: Unclassified reading progress is not labelled as a chapter", async () => {
  const { viewer, get } = createSiteViewer();
  await viewer.loadHosted();
  viewer.setMode("reader");
  get("result-list").clientHeight = 300;
  get("result-list").scrollTop = 0;
  viewer.updateReaderPosition();
  assert.equal(viewer.state.readerChapter, "unclassified");
  assert.equal(get("reader-position-label").textContent, "Unclassified");
  assert.equal(get("reader-position-chip").textContent, "unclassified");
  const first = get("reader-position-percent").textContent;
  assert.doesNotMatch(first, /chapter/);
  assert.match(first, /^\d+% section$/);
  get("result-list").scrollTop = 100000;
  viewer.updateReaderPosition();
  assert.equal(get("reader-position-percent").textContent, "100% section");
  // The empty-selection branch follows the same rule.
  viewer.updateReaderPosition(-1);
  assert.equal(get("reader-position-percent").textContent, "0% section");
});

test("issue 287: a hosted synthetic source is not framed as a game folder", async () => {
  const { viewer, get, workers } = createSiteViewer();
  await viewer.loadHosted();
  assert.equal(get("source-heading").textContent, "Hosted synthetic dataset");
  assert.doesNotMatch(get("source-intro").textContent, /installation|game folder/i);
  assert.match(get("source-intro").textContent, /synthetic/i);
  assert.equal(get("source-title").textContent, "Dialogue from the hosted dataset");
  assert.equal(get("source-eyebrow").lastChild.textContent, " Research Mode · Hosted source");
  // The framing survives a mode switch, and a local source restores it.
  viewer.setMode("reader");
  assert.equal(get("source-heading").textContent, "Hosted synthetic dataset");
  // A standalone local container is a local file, not a selected game folder.
  get("file-input").fire("change", { target: { files: [{ name: "synthetic.bin", size: 1 }] } });
  assert.equal(get("source-heading").textContent, "Hosted synthetic dataset");
  workers[0].fire("message", doneMessage(["local line"]));
  assert.equal(viewer.hosted.manifest, null);
  assert.equal(get("source-heading").textContent, "Local file");
  assert.equal(get("source-title").textContent, "Dialogue from the local file");
  assert.match(get("source-intro").textContent, /single \.bin container/i);
  assert.match(get("source-intro").textContent, /open the local game folder separately/);
  assert.match(get("source-intro").textContent, /nothing is uploaded/);
});

test("issue 287: the static page keeps truthful no-source framing until a source loads", () => {
  for (const file of [path.join(source, "fatesr.html"), path.join(site, "index.html")]) {
    const html = fs.readFileSync(file, "utf8");
    assert.match(html, /<h2 class="sidebar-title" id="source-heading">Choose a source<\/h2>/, file);
    assert.match(html, /<h1 id="source-title">Dialogue source viewer<\/h1>/, file);
    assert.match(html, /<p id="source-intro">No source loaded\./, file);
    assert.match(html, /nothing is uploaded/);
    assert.match(html, /id="reader-position-percent"[^>]*>0% corpus</, file);
    assert.match(html, /id="reader-prev-chapter" aria-label="Previous section"/, file);
  }
});

test("issue 287: narrow contents labels wrap between words, never mid-word", () => {
  for (const file of [path.join(source, "fatesr.css"), path.join(site, "fatesr.css")]) {
    const text = css(file);
    const label = rule(text, ".reader-toc-label");
    const entry = rule(text, ".reader-toc-entry");
    assert.ok(label && entry, file);
    // overflow-wrap: anywhere lets the label's min-content shrink to one
    // character, so a squeezed sidebar broke "Unclassified" mid-word.
    assert.doesNotMatch(label, /overflow-wrap:\s*anywhere|word-break:\s*break-all/, file);
    assert.match(label, /overflow-wrap:\s*break-word/, file);
    assert.match(label, /flex:\s*1 1 auto/, file);
    // When the label and its chip and count cannot share one line, the chip
    // and count move to the next line instead of squeezing the label.
    assert.match(entry, /flex-wrap:\s*wrap/, file);
    assert.match(entry, /min-width:\s*0/, file);
    assert.match(css(file), /\.reader-toc \{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/, file);
    const meta = rule(text, ".reader-toc-meta");
    assert.ok(meta && /flex:\s*none/.test(meta), file);
  }
});

test("issue 287: only a verified chapter is a chapter; every other reading scope is a section", () => {
  for (const directory of ENTRIES) {
    const { viewer, get, workers } = createSiteViewer(directory);
    get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
    workers[0].fire("message", doneMessage(["a", "b", "c", "d", "e", "f"], {
      eventIds: ["TEV00_1", "TEV00_2", "TEV00_3", "TEV00_4", "TEV00_5", null]
    }));
    const mapping = {
      schemaVersion: 1,
      source: { dialogueGroup: [0], containerBytes: 1, container: "ebc8c781/x.bin" },
      associations: [
        { kind: "chapter", id: "c1", label: "Chapter One", rows: [0, 1], status: "verified" },
        { kind: "chapter", id: "c2", rows: [2, 2], status: "strongly-supported" },
        { kind: "chapter", id: "c3", label: "Unverified guess", rows: [3, 3], status: "hypothesis" },
        { kind: "speaker", id: "s1", label: "Inferred speaker", rows: [0, 0], status: "unknown" }
      ]
    };
    assert.equal(viewer.applyAssociations(viewer.readAssociations(mapping, 1, "x.bin")), true);
    viewer.setMode("reader");
    get("result-list").clientHeight = 300;
    const toc = get("reader-toc").children;
    assert.deepEqual(toc.map(entry => entry.children[0].textContent),
      ["Chapter One", "c2 (candidate)", "TEV00", "Unclassified"]);
    assert.deepEqual(toc.map(entry => entry.children[1].children[0].textContent),
      ["verified", "candidate", "provisional", "unclassified"]);
    assert.deepEqual(toc.map(entry => entry.children[1].children[1].textContent), ["2", "1", "2", "1"]);
    const expected = [
      ["Chapter One", "verified", "% chapter", "2"],
      ["c2 (candidate)", "candidate", "% section", "1"],
      ["TEV00", "provisional", "% section", "2"],
      ["Unclassified", "unclassified", "% section", "1"]
    ];
    for (const [value, chip, suffix, count] of expected) {
      toc.find(entry => entry.dataset.value === value || entry.children[0].textContent === value).fire("click");
      get("result-list").scrollTop = 100000;
      viewer.updateReaderPosition();
      assert.equal(get("reader-position-chip").textContent, chip, directory + " chip " + value);
      assert.match(get("reader-position-percent").textContent, new RegExp("^\\d+%" + (suffix === "% chapter" ? " chapter$" : " section$")), directory + " " + value);
      assert.equal(get("reader-narrative").textContent, "verified narrative: chapter labels only - not measured");
      assert.match(get("reader-order-note").textContent, /no verified story sequence/);
      assert.equal(get("reader-position-line").textContent, "Line " + count + " of " + count);
    }
    // The empty-selection branch and the corpus scope follow the same rule.
    viewer.state.readerChapter = "unclassified";
    viewer.updateReaderPosition(-1);
    assert.equal(get("reader-position-percent").textContent, "0% section");
    viewer.state.readerChapter = "chapter:c1";
    viewer.updateReaderPosition(-1);
    assert.equal(get("reader-position-percent").textContent, "0% chapter");
    viewer.state.readerChapter = null;
    viewer.updateReaderPosition(-1);
    assert.equal(get("reader-position-percent").textContent, "0% corpus");
  }
});

test("issue 287: the source status names the selected hosted or local source and separates the folder action", async () => {
  for (const directory of ENTRIES) {
    const { viewer, get, workers } = createSiteViewer(directory);
    assert.equal(get("folder-status").textContent, "No game folder selected.");
    for (const file of ENTRIES.map(dir => path.join(dir, path.basename(dir) === "dialogue" ? "index.html" : "fatesr.html"))) {
      assert.match(fs.readFileSync(file, "utf8"), /<button[^>]*id="open-local-folder"[^>]*>[\s\S]*?Open local game folder<\/button>/);
    }
    assert.equal(get("reader-position-percent").textContent, "0% corpus");
    await viewer.loadHosted();
    const hostedNote = get("folder-status").textContent;
    assert.match(hostedNote, /^Hosted synthetic dataset selected · eigetsu-demo 0\.1\.0 · 12 lines/);
    assert.match(hostedNote, /read-only API, text only, nothing is uploaded/);
    assert.match(hostedNote, /local game folder separately/);
    assert.doesNotMatch(hostedNote, /No game folder selected/);
    assert.equal(get("source-heading").textContent, "Hosted synthetic dataset");
    assert.match(get("source-intro").textContent, /synthetic/i);
    // Opening the separate local folder action replaces the hosted source.
    get("open-local-folder").fire("click");
    assert.equal(get("folder-input").clicked, true);
    get("file-input").fire("change", { target: { files: [{ name: "synthetic.bin", size: 1 }] } });
    workers[0].fire("message", doneMessage(["local synthetic line"]));
    assert.equal(viewer.hosted.manifest, null);
    assert.equal(get("source-heading").textContent, "Local file");
    assert.equal(get("source-title").textContent, "Dialogue from the local file");
    assert.match(get("folder-status").textContent, /^Local file loaded · .*Read locally, never uploaded\.$/);
    assert.doesNotMatch(get("folder-status").textContent, /game folder selected/);
    assert.equal(get("hosted-status").textContent, "No hosted dataset loaded.");
  }
});

test("issue 287: hosted and missing or unavailable local states stay distinct", async () => {
  const saved = { index: { version: 1, folderName: "SyntheticFolder", containerPath: "SyntheticFolder/x.bin", size: 1, lastModified: 1 }, dir: null };
  const missingApi = {
    openFolderStore: () => ({ state: async () => ({ revision: 1, saved }) })
  };
  const { get, viewer } = createSiteViewer(source, { folderApi: missingApi });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.match(get("folder-status").textContent, /Saved folder index found\. Choose the game folder again/);
  // A hosted load does not turn the missing saved folder into a selected one.
  await viewer.loadHosted();
  assert.match(get("folder-status").textContent, /^Hosted synthetic dataset selected/);
  assert.match(get("folder-status").textContent, /No local game folder is selected\./);
  assert.doesNotMatch(get("folder-status").textContent, /No game folder selected\./);

  const deniedApi = {
    openFolderStore: () => ({ state: async () => ({ revision: 2, saved: { ...saved, dir: {} } }) }),
    accessState: async () => "denied"
  };
  const denied = createSiteViewer(site, { folderApi: deniedApi });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.match(denied.get("folder-status").textContent, /Saved folder access is blocked\. Choose the game folder again/);

  const approved = createSiteViewer(source, { manifestPatch: manifest => { manifest.source.kind = "approved"; } });
  await approved.viewer.loadHosted();
  assert.match(approved.get("folder-status").textContent, /^Hosted dataset selected · eigetsu-demo 0\.1\.0/);
  assert.match(approved.get("folder-status").textContent, /read-only API, text only, nothing is uploaded/);
  assert.doesNotMatch(approved.get("folder-status").textContent, /synthetic/);
  assert.equal(approved.get("source-heading").textContent, "Hosted dataset");
  assert.doesNotMatch(approved.get("source-intro").textContent, /synthetic/i);
});

test("issue 287: verified routes and categories stay sections; only a verified chapter is a chapter", () => {
  for (const directory of ENTRIES) {
    // Separate verified route and verified category associations, with no
    // verified chapter: neither may be labelled as a chapter or promote the
    // verified narrative note.
    const nonchapter = createSiteViewer(directory);
    nonchapter.get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
    nonchapter.workers[0].fire("message", doneMessage(["a", "b", "c", "d", "e", "f"]));
    const nonchapterMapping = {
      schemaVersion: 1,
      source: { dialogueGroup: [0], containerBytes: 1, container: "x.bin" },
      associations: [
        { kind: "route", id: "r1", label: "Verified Route", rows: [0, 2], status: "verified" },
        { kind: "category", id: "k1", label: "Verified Category", rows: [3, 5], status: "verified" }
      ]
    };
    assert.equal(nonchapter.viewer.applyAssociations(nonchapter.viewer.readAssociations(nonchapterMapping, 1, "x.bin")), true);
    assert.match(nonchapter.get("mapping-status").textContent, /0 verified chapter labels/);
    nonchapter.viewer.setMode("reader");
    nonchapter.get("result-list").clientHeight = 300;
    const nonchapterToc = nonchapter.get("reader-toc").children;
    assert.deepEqual(nonchapterToc.map(e => [e.children[0].textContent, e.children[1].children[0].textContent]),
      [["Verified Route", "verified"], ["Verified Category", "verified"]]);
    for (const entry of nonchapterToc) {
      entry.fire("click");
      nonchapter.get("result-list").scrollTop = 100000;
      nonchapter.viewer.updateReaderPosition();
      assert.match(nonchapter.get("reader-position-percent").textContent, /^\d+% section$/, directory + " " + entry.children[0].textContent);
      assert.doesNotMatch(nonchapter.get("reader-position-percent").textContent, /chapter/);
      assert.equal(nonchapter.get("reader-narrative").textContent, "verified narrative: none loaded");
      assert.match(nonchapter.get("reader-order-note").textContent, /no verified story sequence/);
    }
    nonchapter.viewer.updateReaderPosition(-1);
    assert.equal(nonchapter.get("reader-position-percent").textContent, "0% section");

    // An actual verified chapter alongside the verified route/category
    // promotes only the chapter and the narrative note.
    const withChapter = createSiteViewer(directory);
    withChapter.get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
    withChapter.workers[0].fire("message", doneMessage(["a", "b", "c", "d", "e", "f"]));
    const chapterMapping = {
      schemaVersion: 1,
      source: { dialogueGroup: [0], containerBytes: 1, container: "x.bin" },
      associations: [
        { kind: "route", id: "r1", label: "Verified Route", rows: [0, 1], status: "verified" },
        { kind: "category", id: "k1", label: "Verified Category", rows: [2, 3], status: "verified" },
        { kind: "chapter", id: "c1", label: "Verified Chapter", rows: [4, 5], status: "verified" }
      ]
    };
    assert.equal(withChapter.viewer.applyAssociations(withChapter.viewer.readAssociations(chapterMapping, 1, "x.bin")), true);
    assert.match(withChapter.get("mapping-status").textContent, /1 verified chapter labels/);
    withChapter.viewer.setMode("reader");
    withChapter.get("result-list").clientHeight = 300;
    const expected = [
      ["Verified Route", "% section"],
      ["Verified Category", "% section"],
      ["Verified Chapter", "% chapter"]
    ];
    const toc = withChapter.get("reader-toc").children;
    assert.deepEqual(toc.map(e => e.children[0].textContent), expected.map(e => e[0]));
    for (const [index, [label, suffix]] of expected.entries()) {
      toc[index].fire("click");
      withChapter.get("result-list").scrollTop = 100000;
      withChapter.viewer.updateReaderPosition();
      assert.equal(withChapter.get("reader-position-chip").textContent, "verified");
      assert.match(withChapter.get("reader-position-percent").textContent, new RegExp("^\\d+%" + suffix.slice(1) + "$"), directory + " " + label);
      assert.equal(withChapter.get("reader-narrative").textContent, "verified narrative: chapter labels only - not measured");
    }
    withChapter.viewer.updateReaderPosition(-1);
    assert.equal(withChapter.get("reader-position-percent").textContent, "0% chapter");
    assert.match(withChapter.viewer.state.mode === "reader" ? withChapter.get("reader-order-note").textContent : "", /no verified story sequence/);
  }
});

test("issue 287: folder, standalone file and dropped file each report their actual local source", async () => {
  for (const directory of ENTRIES) {
    const html = fs.readFileSync(path.join(directory, path.basename(directory) === "dialogue" ? "index.html" : "fatesr.html"), "utf8");
    assert.match(html, /<p id="local-attempt-status"[^>]*role="status" aria-live="polite" hidden><\/p>/);
    const folderApi = {
      openFolderStore: () => ({
        state: async () => ({ revision: 0, keep: true, saved: null }),
        save: async (record, dir, revision) => ({ ok: true, revision: revision + 1, keptHandle: false })
      }),
      discoverFromFiles: async listing => ({ container: listing[0] })
    };
    const { viewer, get, workers } = createSiteViewer(directory, { folderApi });
    assert.equal(get("local-attempt-status").hidden, true);
    // A real folder input path (webkitRelativePath) reports a selected folder
    // only after its container parses successfully.
    await viewer.connectFiles([{ path: "SyntheticGame/ebc8c781/x.bin", name: "x.bin", file: { name: "x.bin", size: 1 } }]);
    assert.equal(workers.length, 1);
    assert.equal(get("source-heading").textContent, "Choose a source");
    workers[0].fire("message", doneMessage(["folder line"]));
    assert.match(get("folder-status").textContent, /^Local game folder selected · .*Read locally, never uploaded\.$/);
    assert.equal(get("local-attempt-status").hidden, true);

    // Dropping a single container is a local file, not a selected folder, and
    // must not inherit the earlier folder's note.
    await viewer.droppedItem({ dataTransfer: { items: [], files: [{ name: "dropped.bin", size: 2 }] } });
    assert.equal(workers.length, 2);
    assert.equal(get("source-heading").textContent, "Game folder");
    workers[1].fire("message", doneMessage(["dropped line"]));
    assert.match(get("folder-status").textContent, /^Local file loaded · /);
    assert.match(get("folder-status").textContent, /Single container: dropped\.bin/);
    assert.match(get("folder-status").textContent, /Read locally, never uploaded\.$/);
    assert.doesNotMatch(get("folder-status").textContent, /game folder selected|Found the dialogue container|Loaded from the folder/);
    assert.equal(get("local-attempt-status").hidden, true);

    // The standalone file input also clears the earlier folder note.
    get("file-input").fire("change", { target: { files: [{ name: "chosen.bin", size: 3 }] } });
    assert.equal(workers.length, 3);
    workers[2].fire("message", doneMessage(["chosen line"]));
    assert.match(get("folder-status").textContent, /^Local file loaded · /);
    assert.match(get("folder-status").textContent, /Single container: chosen\.bin loaded\./);
    assert.doesNotMatch(get("folder-status").textContent, /game folder selected|Found the dialogue container|Loaded from the folder/);
  }
});

test("issue 287: local attempt failures persist separately while the hosted source stays active", async () => {
  for (const directory of ENTRIES) {
    const folderApi = {
      openFolderStore: () => ({
        state: async () => ({ revision: 1, keep: true, saved: null }),
        save: async (record, dir, revision) => ({ ok: true, revision: revision + 1, keptHandle: false })
      }),
      discoverFromFiles: async () => ({ container: null, reason: "no ARCH container found" })
    };
    const { viewer, get, workers } = createSiteViewer(directory, { folderApi });
    await viewer.loadHosted();
    const hostedStatus = get("folder-status").textContent;
    const hostedHeading = get("source-heading").textContent;
    const hostedDetail = get("hosted-status").textContent;
    const hostedName = get("source-name").textContent;
    const hostedSize = get("source-size").textContent;
    const lines = get("stat-lines").textContent;
    assert.match(hostedStatus, /^Hosted synthetic dataset selected · eigetsu-demo 0\.1\.0 · 12 lines/);
    // Missing dialogue container in the chosen local folder.
    await viewer.connectFiles([{ path: "EmptyGame/readme.txt", name: "readme.txt", file: { name: "readme.txt", size: 1 } }]);
    assert.equal(get("folder-status").textContent, hostedStatus);
    assert.equal(get("source-heading").textContent, hostedHeading);
    assert.equal(get("hosted-status").textContent, hostedDetail);
    assert.equal(get("source-name").textContent, hostedName);
    assert.equal(get("source-size").textContent, hostedSize);
    assert.equal(get("stat-lines").textContent, lines);
    assert.equal(get("local-attempt-status").hidden, false);
    assert.equal(get("local-attempt-status").textContent, "No dialogue container was found: no ARCH container found.");
    const html = fs.readFileSync(path.join(directory, path.basename(directory) === "dialogue" ? "index.html" : "fatesr.html"), "utf8");
    assert.match(html, /class="storage-note"[^>]*>[^<]*Nothing is uploaded/);
    assert.match(html, /id="open-local-folder"/);

    // A denied or unreadable local folder describes its real reason, still
    // without touching the selected hosted dataset.
    folderApi.discoverFromFiles = async () => { throw new Error("folder unreadable"); };
    await viewer.connectFiles([{ path: "LockedGame/x.bin", name: "x.bin", file: { name: "x.bin", size: 1 } }]);
    assert.equal(get("folder-status").textContent, hostedStatus);
    assert.equal(get("local-attempt-status").textContent, "Could not read the folder: folder unreadable");

    // A successful local folder load clears the stale local-attempt detail.
    folderApi.discoverFromFiles = async listing => ({ container: listing[0] });
    await viewer.connectFiles([{ path: "SyntheticGame/x.bin", name: "x.bin", file: { name: "x.bin", size: 1 } }]);
    assert.equal(get("source-heading").textContent, "Hosted synthetic dataset");
    workers[0].fire("message", doneMessage(["local folder line"]));
    assert.equal(viewer.hosted.manifest, null);
    assert.match(get("folder-status").textContent, /^Local game folder selected/);
    assert.equal(get("local-attempt-status").hidden, true);
    assert.equal(get("local-attempt-status").textContent, "");
  }
});

test("issue 287: denied saved-folder access persists as local detail after hosting loads", async () => {
  const saved = { index: { version: 1, folderName: "SyntheticFolder", containerPath: "SyntheticFolder/x.bin", size: 1, lastModified: 1 }, dir: {} };
  for (const directory of ENTRIES) {
    const folderApi = {
      openFolderStore: () => ({ state: async () => ({ revision: 2, keep: true, saved }) }),
      accessState: async () => "denied"
    };
    const { viewer, get } = createSiteViewer(directory, { folderApi });
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(get("folder-status").textContent, "Saved folder access is blocked. Choose the game folder again.");
    await viewer.loadHosted();
    assert.match(get("folder-status").textContent, /^Hosted synthetic dataset selected/);
    assert.equal(get("local-attempt-status").hidden, false);
    assert.equal(get("local-attempt-status").textContent, "Saved folder access is blocked. Choose the game folder again.");
    assert.equal(get("hosted-status").textContent.startsWith("Hosted dataset loaded"), true);
    assert.equal(get("stat-lines").textContent, "12");
  }
});

test("issue 287: a failed or canceled local folder picker never rewrites an active standalone file", async () => {
  const rows = Array.from({ length: 13 }, (_, i) => "synthetic local line " + (i + 1));
  for (const directory of ENTRIES) {
    let picker = async () => ({ name: "MissingSyntheticFolder", kind: "directory" });
    const folderApi = {
      openFolderStore: () => ({ state: async () => ({ revision: 0, keep: true, saved: null }) }),
      discoverContainer: async () => ({ container: null, reason: "no ARCH container found" }),
      discoverFromFiles: async () => ({ container: null, reason: "no ARCH container found" })
    };
    const { viewer, get, workers } = createSiteViewer(directory, {
      folderApi,
      showDirectoryPicker: () => picker()
    });
    await new Promise(resolve => setTimeout(resolve, 10));
    // Load a standalone synthetic 13-row file as the committed active source.
    get("file-input").fire("change", { target: { files: [{ name: "synthetic-nameplate.bin", size: 13 }] } });
    workers[0].fire("message", doneMessage(rows));
    assert.equal(viewer.state.ids.length, 13);
    const active = {
      status: get("folder-status").textContent,
      heading: get("source-heading").textContent,
      title: get("source-title").textContent,
      intro: get("source-intro").textContent,
      eyebrow: get("source-eyebrow").lastChild.textContent,
      name: get("source-name").textContent,
      size: get("source-size").textContent,
      lines: get("stat-lines").textContent
    };
    assert.match(active.status, /^Local file loaded · Single container: synthetic-nameplate\.bin loaded\./);
    assert.equal(active.heading, "Local file");
    assert.equal(active.title, "Dialogue from the local file");
    assert.equal(active.name, "synthetic-nameplate.bin");
    assert.equal(active.lines, "13");

    // Attempt the local directory picker with a mocked MissingSyntheticFolder
    // that contains no ARCH container.
    get("open-local-folder").fire("click");
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(get("folder-status").textContent, active.status);
    assert.equal(get("source-heading").textContent, active.heading);
    assert.equal(get("source-title").textContent, active.title);
    assert.equal(get("source-intro").textContent, active.intro);
    assert.equal(get("source-eyebrow").lastChild.textContent, active.eyebrow);
    assert.equal(get("source-name").textContent, active.name);
    assert.equal(get("source-size").textContent, active.size);
    assert.equal(get("stat-lines").textContent, active.lines);
    assert.equal(viewer.state.ids.length, 13);
    assert.equal(workers.length, 1);
    assert.doesNotMatch(get("folder-status").textContent, /MissingSyntheticFolder|Reading |Local game folder selected/);
    assert.equal(get("local-attempt-status").hidden, false);
    assert.equal(get("local-attempt-status").textContent, "No dialogue container was found: no ARCH container found.");

    // Aborting the picker leaves a durable cancel reason without touching the
    // active 13-row file.
    picker = async () => { const error = new Error("canceled"); error.name = "AbortError"; throw error; };
    get("open-local-folder").fire("click");
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(get("folder-status").textContent, active.status);
    assert.equal(get("source-heading").textContent, active.heading);
    assert.equal(get("source-name").textContent, active.name);
    assert.equal(viewer.state.ids.length, 13);
    assert.equal(get("local-attempt-status").hidden, false);
    assert.equal(get("local-attempt-status").textContent, "Local folder selection was canceled.");

    // An empty local folder picker change is likewise a cancel, not a load.
    get("folder-input").fire("change", { target: { files: [] } });
    assert.equal(get("folder-status").textContent, active.status);
    assert.equal(get("local-attempt-status").textContent, "Local folder selection was canceled.");
  }
});

test("issue 287: stale local attempts cannot replace the committed active source", async () => {
  for (const directory of ENTRIES) {
    let releaseFirst;
    let firstCall = true;
    const folderApi = {
      openFolderStore: () => ({ state: async () => ({ revision: 0, keep: true, saved: null }) }),
      discoverFromFiles: async listing => {
        if (firstCall) {
          firstCall = false;
          return new Promise(resolve => { releaseFirst = () => resolve({ container: listing[0] }); });
        }
        return { container: null, reason: "no ARCH container found" };
      }
    };
    const { viewer, get, workers } = createSiteViewer(directory, { folderApi });
    await new Promise(resolve => setTimeout(resolve, 10));
    get("file-input").fire("change", { target: { files: [{ name: "synthetic-nameplate.bin", size: 13 }] } });
    workers[0].fire("message", doneMessage(["synthetic local line"]));
    const active = {
      status: get("folder-status").textContent,
      heading: get("source-heading").textContent,
      name: get("source-name").textContent
    };
    // First folder attempt is slow; a newer attempt fails with a real reason.
    const stale = viewer.connectFiles([{ path: "SlowFolder/x.bin", name: "x.bin", file: { name: "x.bin", size: 1 } }]);
    const newer = viewer.connectFiles([{ path: "MissingSyntheticFolder/readme.txt", name: "readme.txt", file: { name: "readme.txt", size: 1 } }]);
    await newer;
    assert.equal(get("local-attempt-status").textContent, "No dialogue container was found: no ARCH container found.");
    assert.equal(get("folder-status").textContent, active.status);
    releaseFirst();
    await stale;
    assert.equal(workers.length, 1);
    assert.equal(viewer.state.ids.length, 1);
    assert.equal(get("folder-status").textContent, active.status);
    assert.equal(get("source-heading").textContent, active.heading);
    assert.equal(get("source-name").textContent, active.name);
    assert.equal(get("local-attempt-status").textContent, "No dialogue container was found: no ARCH container found.");
  }
});

test("issue 287: active source copy names file, folder, hosted and none truthfully", async () => {
  const folderApi = {
    openFolderStore: () => ({ state: async () => ({ revision: 0, keep: true, saved: null }) }),
    discoverFromFiles: async listing => ({ container: listing.find(item => /\.bin$/i.test(item.name)) })
  };
  for (const directory of ENTRIES) {
    const { viewer, get, workers } = createSiteViewer(directory, { folderApi });
    // none: no source committed yet.
    assert.equal(get("source-heading").textContent, "Choose a source");
    assert.equal(get("source-title").textContent, "Dialogue source viewer");
    assert.match(get("source-intro").textContent, /No source loaded/);
    assert.match(get("source-intro").textContent, /nothing is uploaded/);
    // file: requested only, so framing stays with the committed no-source state.
    get("file-input").fire("change", { target: { files: [{ name: "single.bin", size: 1 }] } });
    assert.equal(get("source-heading").textContent, "Choose a source");
    workers[0].fire("message", doneMessage(["local file line"]));
    assert.equal(get("source-heading").textContent, "Local file");
    assert.equal(get("source-title").textContent, "Dialogue from the local file");
    assert.match(get("source-intro").textContent, /single \.bin container/i);
    assert.match(get("source-intro").textContent, /open the local game folder separately/);
    assert.match(get("source-intro").textContent, /nothing is uploaded/);
    assert.match(get("folder-status").textContent, /^Local file loaded · Single container: single\.bin loaded\./);
    // folder: accepted local game folder with the separate action preserved.
    await viewer.connectFiles([{ path: "SyntheticGame/ebc8c781/x.bin", name: "x.bin", file: { name: "x.bin", size: 1 } }]);
    assert.equal(get("source-heading").textContent, "Local file");
    workers[1].fire("message", doneMessage(["folder line"]));
    assert.equal(get("source-heading").textContent, "Game folder");
    assert.equal(get("source-title").textContent, "Dialogue from the game folder");
    assert.match(get("source-intro").textContent, /installation/);
    assert.match(get("folder-status").textContent, /^Local game folder selected/);
    // hosted: synthetic framing and separate local folder action.
    await viewer.loadHosted();
    assert.equal(get("source-heading").textContent, "Hosted synthetic dataset");
    assert.equal(get("source-title").textContent, "Dialogue from the hosted dataset");
    assert.match(get("source-intro").textContent, /synthetic/i);
    assert.match(get("folder-status").textContent, /Select a local game folder separately/);
    assert.equal(get("open-local-folder").hidden, false);
  }
});