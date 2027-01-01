const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const dialogueFixtures = require("./dialogue-fixtures.cjs");

// Minimal DOM stand-in so the real fatesr.js source can run in a VM.
function stubElement() {
  const listeners = {};
  const element = {
    textContent: "", hidden: false, checked: false, dataset: {}, attributes: {},
    get className() { return [...this.classList.set].join(" "); },
    set className(value) { this.classList.set = new Set(String(value || "").split(/\s+/).filter(Boolean)); },
    style: { setProperty(name, value) { this[name] = value; } },
    scrollTop: 0, clientHeight: 0, offsetHeight: 0, children: [],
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
    // A DocumentFragment stub is flattened like the real DOM.
    replaceChildren(...nodes) {
      this.children = nodes.flatMap(node => (node && node.isFragment ? node.children : [node]));
    },
    setAttribute(name, value) { this.attributes[name] = value; },
    getAttribute(name) { return this.attributes[name] === undefined ? null : this.attributes[name]; },
    removeAttribute(name) { delete this.attributes[name]; },
    focus() { this.focused = true; },
    click() { this.fire("click"); },
    closest() { return null; }, remove() {}, select() {}
  };
  return element;
}

// First descendant child of a row whose class list includes the name.
function byClass(node, name) {
  return (node.children || []).find(child => String(child.className || "").split(" ").includes(name));
}

// First child with the tag name.
function byTag(node, tag) {
  return (node.children || []).find(child => child.tagName === String(tag).toUpperCase());
}

// Base text of a ruby (the sandbox stub models base as a child span).
function rubyBase(ruby) {
  const base = (ruby.children || []).find(child => String(child.className || "").split(" ").includes("ruby-base"));
  return base ? base.textContent : ruby.textContent;
}

// Concatenated rendered text of a stub subtree.
function textOf(node) {
  if (!node) return "";
  if (node.text !== undefined) return node.text;
  let out = node.textContent || "";
  for (const child of node.children || []) out += textOf(child);
  return out;
}

function createViewer(options = {}) {
  const elements = new Map();
  // HTML textarea.value normalizes CRLF and bare CR to LF. Model that in the
  // DOM stub so fallback-copy tests exercise the real browser constraint.
  function createElement(tag) {
    const node = stubElement();
    node.tagName = String(tag || "").toUpperCase();
    if (options.rowHeight) node.offsetHeight = options.rowHeight;
    if (node.tagName === "TEXTAREA" && options.normalizeTextarea !== false) {
      let raw = "";
      Object.defineProperty(node, "value", {
        get() { return raw; },
        set(v) { raw = String(v).replace(/\r\n?/g, "\n"); }
      });
    }
    return node;
  }
  const get = id => { if (!elements.has(id)) elements.set(id, stubElement()); return elements.get(id); };
  const workers = [];
  class FakeWorker {
    constructor(url) {
      if (options.failWorker) throw new Error("workers are blocked here");
      this.url = url;
      this.terminated = false;
      this.messages = [];
      this.listeners = {};
      workers.push(this);
    }
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
    terminate() { this.terminated = true; }
    postMessage(message) { this.messages.push(message); }
    fire(type, event) { for (const fn of this.listeners[type] || []) fn(event); }
  }
  const document = {
    getElementById: get,
    createElement,
    createElementNS: (_, tag) => createElement(tag),
    execCommand: options.execCommand ? (...args) => options.execCommand(document, copied)(...args) : undefined,
    createTextNode: text => ({ text }),
    createDocumentFragment: () => { const fragment = stubElement(); fragment.isFragment = true; return fragment; },
    querySelectorAll: () => [],
    body: stubElement(),
    documentElement: stubElement()
  };
  const copied = [];
  const clipboard = options.clipboard || { writeText: async text => { copied.push(text); } };
  const sandbox = {
    document,
    Worker: FakeWorker,
    navigator: { clipboard },
    performance: { now: () => 0 },
    console,
    setTimeout: (fn, ms) => { const timer = setTimeout(fn, ms); if (timer.unref) timer.unref(); return timer; },
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    requestAnimationFrame: () => 0,
    window: { addEventListener() {} },
    matchMedia: () => ({ matches: false, addEventListener() {} })
  };
  if (options.storage) sandbox.localStorage = options.storage;
  if (options.folderApi) sandbox.DialogueGameFolder = options.folderApi;
  // The shared reading state and text layer are separate scripts in the page.
  sandbox.DialogueReaderState = require("../reading-state.js");
  sandbox.DialogueTextFormat = require("../text-format.js");
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.resolve(__dirname, "..", "fatesr.js"), "utf8"), sandbox);
  return { sandbox, workers, get, copied };
}

// Option texts of a select, flattened through optgroups.
function optionTexts(select) {
  const texts = [];
  for (const child of select.children) {
    if (child.children && child.children.length) texts.push(...child.children.map(option => option.textContent));
    else texts.push(child.textContent);
  }
  return texts;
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
    plainKeys: options.plainKeys,
    languages: ["ja", "en", "ko", "zh-Hans", "zh-Hant"],
    stats: { entries: 1, tables: 1, fiveMemberGroups: 1, lines: lines.length, eventLinesJaOrEn: 0, distinctEvents: 0, bytesRead: 1, reads: 1 },
    timings: { totalMs: 1 }
  }
});

test("viewer recreates the worker per load and ignores stale messages", () => {
  const { workers, get } = createViewer();
  const input = get("file-input");
  input.fire("change", { target: { files: [{ name: "one.bin", size: 10 }] } });
  assert.equal(workers.length, 1);
  assert.equal(workers[0].messages.length, 1);
  assert.equal(workers[0].messages[0].type, "load");
  workers[0].fire("message", doneMessage(["x"]));
  assert.equal(get("result-count").textContent, "1");
  // Second load: the first worker is terminated.
  input.fire("change", { target: { files: [{ name: "two.bin", size: 20 }] } });
  assert.equal(workers.length, 2);
  assert.equal(workers[0].terminated, true);
  // A message from the terminated worker must not overwrite the new state.
  workers[0].fire("message", doneMessage(["a", "b", "c"]));
  assert.equal(get("result-count").textContent, "1");
  // The current worker still applies.
  workers[1].fire("message", doneMessage(["p", "q"]));
  assert.equal(get("result-count").textContent, "2");
});

test("viewer reports container and worker errors", () => {
  const { workers, get } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "bad.bin", size: 4 }] } });
  workers[0].fire("message", { data: { type: "error", message: "boom" } });
  assert.equal(get("toast").textContent, "Could not read the container: boom");
  assert.equal(get("progress").hidden, true);
  assert.match(get("folder-status").textContent, /Could not read the container: boom/);
  // A separate selection reports a worker-level error.
  get("file-input").fire("change", { target: { files: [{ name: "bad2.bin", size: 4 }] } });
  workers[1].fire("error", { message: "worker failed" });
  assert.equal(get("toast").textContent, "Worker error: worker failed");
});

test("viewer reports a worker that cannot start", () => {
  const { get } = createViewer({ failWorker: true });
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 2 }] } });
  assert.match(get("toast").textContent, /Worker could not start/);
  assert.equal(get("progress").hidden, true);
});

test("normalization maps highlights back onto the original string", () => {
  const { sandbox } = createViewer();
  const { normalizeWithMap, highlight } = sandbox.DialogueFatesr;
  const text = "ＡＢＣ　台詞";
  const { normalized, spans } = normalizeWithMap(text);
  assert.equal(normalized, "abc 台詞");
  for (const [start, end] of spans) assert.ok(start >= 0 && end <= text.length && start < end);
  // Combining marks stay with their base, matching whole-string NFKC.
  const half = normalizeWithMap("ﾊﾞｲ");
  assert.equal(half.normalized, "バイ");
  assert.deepEqual(Array.from(half.spans[0]), [0, 2]);
  // A full-width query still marks the original full-width characters.
  const parent = stubElement();
  highlight(parent, text, "abc");
  assert.equal(parent.children.length, 2);
  assert.equal(parent.children[0].textContent, "ＡＢＣ");
  assert.equal(parent.children[1].text, "　台詞");
});

test("variable-height metrics track measured rows through a Fenwick index", () => {
  const { sandbox } = createViewer();
  const viewer = sandbox.DialogueFatesr;
  viewer.metricReset(5);
  assert.equal(viewer.metricPrefix(5), 750);
  assert.equal(viewer.metricIndexAt(0), 0);
  assert.equal(viewer.metricIndexAt(149), 0);
  assert.equal(viewer.metricIndexAt(150), 1);
  assert.equal(viewer.metricIndexAt(100000), 4);
  viewer.metricSet(0, 300);
  assert.equal(viewer.metricPrefix(1), 300);
  assert.equal(viewer.metricPrefix(5), 900);
  assert.equal(viewer.metricIndexAt(299), 0);
  assert.equal(viewer.metricIndexAt(300), 1);
});

test("virtual window renders a bounded slice and sizes the spacer", () => {
  const { workers, get } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  const lines = Array.from({ length: 60 }, (_, i) => "line " + i);
  workers[0].fire("message", doneMessage(lines));
  assert.equal(get("virtual-spacer").style.height, 60 * 150 + "px");
  const rows = get("virtual-window").children;
  assert.ok(rows.length > 0);
  assert.ok(rows.length < 60);
});

test("all five languages render together and identifiers stay in the details panel", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a", "b"]));
  const viewer = sandbox.DialogueFatesr;
  viewer.state.enabled = [true, true, true, true, true];
  viewer.applyFilters();
  let row = get("virtual-window").children[0];
  assert.equal(row.children[1].children.length, 5);
  // No raw identifiers unless the technical view is on.
  assert.equal(byClass(row.children[0], "line-id"), undefined);
  assert.equal(byClass(row.children[0], "line-meta"), undefined);
  viewer.state.tech = true;
  viewer.renderWindow();
  row = get("virtual-window").children[0];
  assert.equal(byClass(row.children[0], "line-id").textContent, "id/0");
  assert.ok(byClass(row.children[0], "line-meta"));
});

test("long dialogue is kept whole in the row", () => {
  const { workers, get } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  const long = "長".repeat(4000);
  workers[0].fire("message", doneMessage([long]));
  const row = get("virtual-window").children[0];
  const cell = row.children[1].children[0];
  assert.equal(cell.children[1].textContent, long);
});

function storage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: key => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: key => data.delete(key)
  };
}

test("language preferences are restored", () => {
  const { sandbox } = createViewer({
    storage: storage({
      "eigetsu-dialogue-languages": JSON.stringify([true, true, true, true, true])
    })
  });
  assert.deepEqual(Array.from(sandbox.DialogueFatesr.state.enabled), [true, true, true, true, true]);
});

test("invalid saved preferences fall back to the defaults", () => {
  const { sandbox } = createViewer({ storage: storage({ "eigetsu-dialogue-languages": "nonsense" }) });
  assert.deepEqual(Array.from(sandbox.DialogueFatesr.state.enabled), [true, true, false, false, false]);
});

test("association mappings must match the container and stay in range", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a", "b", "c"]));
  const viewer = sandbox.DialogueFatesr;
  const valid = {
    schemaVersion: 1,
    source: { dialogueGroup: [0], containerBytes: 1, container: "ebc8c781/170b1e1e.bin" },
    associations: [{ kind: "chapter", id: "c1", label: "Chapter One", rows: [0, 1], status: "verified" }]
  };
  assert.equal(viewer.readAssociations({ ...valid, schemaVersion: 2 }, 1), null);
  assert.equal(viewer.readAssociations(valid, 2), null); // a stale container fingerprint is rejected
  assert.notEqual(viewer.readAssociations(valid, 1, "FateSamuraiRemnant/ebc8c781/170b1e1e.bin"), null);
  // A mapping without a declared container identity is rejected.
  assert.equal(viewer.readAssociations({ ...valid, source: { dialogueGroup: [0], containerBytes: 1 } }, 1), null);
  const outOfRange = { ...valid, associations: [{ ...valid.associations[0], rows: [5, 9] }] };
  assert.equal(viewer.applyAssociations(viewer.readAssociations(outOfRange, 1)), false);
  // Ranges reaching past filtered-out rows are clamped, not discarded.
  const clamped = { ...valid, associations: [{ ...valid.associations[0], rows: [0, 9] }] };
  assert.equal(viewer.applyAssociations(viewer.readAssociations(clamped, 1)), true);
  viewer.applyAssociations(null);
});

test("verified chapters drive navigation; everything else is Unclassified", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a", "b", "c"]));
  const viewer = sandbox.DialogueFatesr;
  const mapping = {
    schemaVersion: 1,
    source: { dialogueGroup: [0], containerBytes: 1, container: "ebc8c781/170b1e1e.bin" },
    associations: [
      { kind: "chapter", id: "c1", label: "Chapter One", rows: [0, 1], status: "verified" },
      { kind: "scene", id: "S1", rows: [2, 2], status: "hypothesis" }
    ]
  };
  assert.equal(viewer.applyAssociations(viewer.readAssociations(mapping, 1)), true);
  assert.equal(get("result-count").textContent, "3");
  // The hypothesis-only line stays reachable under Unclassified.
  viewer.state.chapter = "unclassified";
  viewer.applyFilters();
  assert.equal(get("result-count").textContent, "1");
  // Selecting the verified chapter narrows to its rows.
  viewer.state.chapter = "chapter:c1";
  viewer.applyFilters();
  assert.equal(get("result-count").textContent, "2");
  const options = optionTexts(get("chapter-filter"));
  assert.ok(options.includes("Chapter One"));
  assert.ok(!options.includes("S1"));
  viewer.state.chapter = "";
  viewer.applyFilters();
  assert.equal(get("result-count").textContent, "3");
});

test("event ID search matches full or partial prefixes", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a", "b", "c", "d"], { eventIds: ["ADV006_001", "ZEV00_01_000", "ADV006_002", null] }));
  const viewer = sandbox.DialogueFatesr;
  viewer.state.query = "ADV006";
  viewer.applyFilters();
  assert.equal(get("result-count").textContent, "2");
  viewer.state.query = "adv006_00";
  viewer.applyFilters();
  assert.equal(get("result-count").textContent, "2"); // ADV006_001 and ADV006_002 share this prefix
  viewer.state.query = "adv006_002";
  viewer.applyFilters();
  assert.equal(get("result-count").textContent, "1");
  viewer.state.query = "ZEV00";
  viewer.applyFilters();
  assert.equal(get("result-count").textContent, "1");
  viewer.state.query = "";
  viewer.applyFilters();
  assert.equal(get("result-count").textContent, "4");
});

test("group, language and untranslated filters combine", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["一", "二", "三", "四"], {
    groupStarts: [19436, 19436, 20077, 19436],
    texts: [["一", "二", "三", "四"], ["en", "", "", ""], ["", "대사", "", ""], [], []]
  }));
  const viewer = sandbox.DialogueFatesr;
  viewer.state.groupFilter = "19436";
  viewer.applyFilters();
  assert.equal(get("result-count").textContent, "3");
  viewer.state.coverage = "untranslated";
  viewer.applyFilters();
  assert.equal(get("result-count").textContent, "2");
  viewer.state.coverage = "";
  viewer.state.languageFilter = "ko";
  viewer.applyFilters();
  assert.equal(get("result-count").textContent, "1");
  viewer.state.groupFilter = "bogus";
  viewer.applyFilters();
  assert.equal(get("result-count").textContent, "0"); // invalid group input matches nothing
});

test("sorting by event ID is natural and keeps the original order for ties", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a", "b", "c", "d"], { eventIds: ["TEV10_01_000", "TEV2_01_000", null, "TEV2_01_000"] }));
  const viewer = sandbox.DialogueFatesr;
  viewer.state.sort = "event";
  viewer.applyFilters();
  const order = Array.from(viewer.state.filtered).map(index => viewer.state.eventIds[index]);
  assert.deepEqual(order, ["TEV2_01_000", "TEV2_01_000", "TEV10_01_000", null]);
  viewer.state.sort = "resource";
  viewer.applyFilters();
  assert.deepEqual(Array.from(viewer.state.filtered), [0, 1, 2, 3]);
});

test("neighbors come from the original order even during a search", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a", "b", "c", "d", "e"]));
  const viewer = sandbox.DialogueFatesr;
  viewer.state.query = "c";
  viewer.applyFilters();
  assert.equal(get("result-count").textContent, "1");
  viewer.openDetail(2);
  const neighbors = get("detail-neighbors").children;
  assert.equal(neighbors.length, 5);
  assert.equal(neighbors[0].dataset.neighbor, "0");
  assert.equal(neighbors[2].dataset.neighbor, "2");
  assert.equal(neighbors[2].attributes["aria-current"], "true");
});

test("candidate associations are navigable but never labeled as chapters", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a", "b", "c"]));
  const viewer = sandbox.DialogueFatesr;
  const mapping = {
    schemaVersion: 1,
    source: { dialogueGroup: [0], containerBytes: 1, container: "ebc8c781/170b1e1e.bin" },
    associations: [{ kind: "chapter", id: "c2", rows: [2, 2], status: "strongly-supported" }]
  };
  assert.equal(viewer.applyAssociations(viewer.readAssociations(mapping, 1)), true);
  const options = optionTexts(get("chapter-filter"));
  assert.ok(options.includes("c2 (candidate)"));
  viewer.state.chapter = "chapter:c2";
  viewer.applyFilters();
  assert.equal(get("result-count").textContent, "1");
  viewer.state.chapter = "unclassified";
  viewer.applyFilters();
  assert.equal(get("result-count").textContent, "2"); // lines 0 and 1 have no association at all
});

test("association mappings are bound to the container name, not only its size", () => {
  const { sandbox } = createViewer();
  const viewer = sandbox.DialogueFatesr;
  const mapping = {
    schemaVersion: 1,
    source: { dialogueGroup: [0], containerBytes: 1, container: "ebc8c781/170b1e1e.bin" },
    associations: []
  };
  assert.notEqual(viewer.readAssociations(mapping, 1, "FateSamuraiRemnant/ebc8c781/170b1e1e.bin"), null);
  assert.equal(viewer.readAssociations(mapping, 1, "FateSamuraiRemnant/ebc8c781/99999999.bin"), null);
});

test("a corrupt saved coverage preference falls back to all lines", () => {
  const { sandbox } = createViewer({ storage: storage({ "eigetsu-dialogue-coverage": "bogus" }) });
  assert.equal(sandbox.DialogueFatesr.state.coverage, "");
  const good = createViewer({ storage: storage({ "eigetsu-dialogue-coverage": "translated" }) });
  assert.equal(good.sandbox.DialogueFatesr.state.coverage, "translated");
});

test("every declared font face points at a bundled font file", () => {
  const css = fs.readFileSync(path.resolve(__dirname, "..", "fatesr.css"), "utf8");
  const faces = [...css.matchAll(/@font-face\s*{[^}]*url\("([^"]+)"\)/g)].map(match => match[1]);
  assert.equal(faces.length, 4);
  for (const face of faces) {
    assert.ok(fs.existsSync(path.resolve(__dirname, "..", face)), face + " is missing");
  }
});

test("a remembered folder reconnects through the saved directory handle", async () => {
  const file = { name: "170b1e1e.bin", size: 10, lastModified: 5 };
  const dir = { name: "saved-dir" };
  const calls = [];
  const folderApi = {
    openFolderStore: () => ({
      state: async () => ({
        revision: 3, keep: true,
        saved: {
          index: { version: 1, folderName: "FateSamuraiRemnant", containerPath: "FateSamuraiRemnant/ebc8c781/170b1e1e.bin", size: 10, lastModified: 5 },
          dir
        }
      })
    }),
    accessState: async handle => { calls.push(["permission", handle]); return "granted"; },
    locateInFolder: async (handle, index) => { calls.push(["locate", handle, index.containerPath]); return { file }; }
  };
  const { workers } = createViewer({ folderApi });
  await new Promise(resolve => setTimeout(resolve, 30));
  const located = calls.filter(call => call[0] === "locate");
  assert.equal(located.length, 1);
  assert.equal(located[0][1], dir);
  assert.equal(located[0][2], "FateSamuraiRemnant/ebc8c781/170b1e1e.bin");
  assert.equal(workers.length, 1);
  assert.equal(workers[0].messages[0].type, "load");
});

test("chapter groupings are derived from the loaded container", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a", "b", "c"], { eventIds: ["TEV0_01_000", "TEV0_02_000", "ADV006_001"] }));
  const viewer = sandbox.DialogueFatesr;
  const options = optionTexts(get("chapter-filter"));
  assert.ok(options.includes("TEV0 · 2 lines"));
  assert.ok(options.includes("ADV006 · 1 line"));
  // The provisional group is labelled separately from mapped chapters.
  assert.equal(get("chapter-filter").children[1].label, "Provisional event groupings (event-ID prefixes)");
  viewer.state.chapter = "provisional:TEV0";
  viewer.applyFilters();
  assert.equal(get("result-count").textContent, "2");
  // Rebuilding the options keeps the current selection.
  viewer.rebuildProvisional();
  assert.equal(viewer.state.chapter, "provisional:TEV0");
  // Provisional groupings are navigation aids, not chapters - but a line
  // with one is not "unclassified" either: the canonical association set is
  // shared with the Reader, so unclassified means no association at all.
  viewer.state.chapter = "unclassified";
  viewer.applyFilters();
  assert.equal(get("result-count").textContent, "0");
});

test("the upload area collapses once a container is loaded", () => {
  const { workers, get } = createViewer();
  assert.notEqual(get("drop-zone").hidden, true);
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a"]));
  assert.equal(get("drop-zone").hidden, true);
});

test("a file drop without directory support still loads the container", async () => {
  const { workers, sandbox } = createViewer();
  await sandbox.DialogueFatesr.droppedItem({ dataTransfer: { items: [], files: [{ name: "x.bin", size: 5 }] } });
  assert.equal(workers.length, 1);
  assert.equal(workers[0].messages[0].type, "load");
});

test("a dropped directory handle is walked and its container loaded", async () => {
  const file = { name: "t.bin", size: 10, lastModified: 1 };
  const handle = {
    kind: "directory", name: "Game",
    entries: async function* () { yield ["t.bin", { kind: "file", name: "t.bin", getFile: async () => file }]; }
  };
  const folderApi = {
    openFolderStore: () => ({ state: async () => ({ revision: 0, keep: true, saved: null }) }),
    discoverContainer: async () => ({ container: { path: "Game/t.bin", file } })
  };
  const { workers, get, sandbox } = createViewer({ folderApi });
  await sandbox.DialogueFatesr.droppedItem({
    dataTransfer: { items: [{ kind: "file", getAsFileSystemHandle: async () => handle }], files: [] }
  });
  assert.equal(workers.length, 1);
  assert.equal(workers[0].messages[0].type, "load");
  // No success message before the parse commits.
  assert.doesNotMatch(get("folder-status").textContent, /Dialogue container loaded/);
  workers[0].fire("message", doneMessage(["a"]));
  assert.match(get("folder-status").textContent, /Dialogue container loaded/);
});

test("a saved folder without a stored handle offers a clear restore action", async () => {
  const folderApi = {
    openFolderStore: () => ({
      state: async () => ({
        revision: 2, keep: true,
        saved: { index: { version: 1, folderName: "FateSamuraiRemnant", containerPath: "FateSamuraiRemnant/ebc8c781/170b1e1e.bin", size: 10, lastModified: 5 }, dir: null }
      })
    })
  };
  const { get } = createViewer({ folderApi });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.match(get("folder-status").textContent, /Choose the game folder again/);
  assert.equal(get("restore-banner").hidden, false);
  assert.match(get("restore-note").textContent, /Choose the game folder/);
  assert.equal(get("restore-connect").textContent, "Choose game folder");
});

test("a saved folder whose permission needs renewal shows reconnect actions", async () => {
  const folderApi = {
    openFolderStore: () => ({
      state: async () => ({
        revision: 2, keep: true,
        saved: { index: { version: 1, folderName: "FateSamuraiRemnant", containerPath: "FateSamuraiRemnant/ebc8c781/170b1e1e.bin", size: 10, lastModified: 5 }, dir: {} }
      })
    }),
    accessState: async () => "prompt"
  };
  const { get } = createViewer({ folderApi });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(get("reconnect-folder").hidden, false);
  assert.equal(get("restore-banner").hidden, false);
  assert.match(get("restore-note").textContent, /permission again/);
});

test("a legacy directory drop is routed through the entry adapter", async () => {
  const file = { name: "t.bin", size: 10 };
  const seen = [];
  const folderApi = {
    openFolderStore: () => ({ state: async () => ({ revision: 0, keep: true, saved: null }) }),
    legacyHandle: entry => { seen.push(entry.name); return { kind: "directory", name: entry.name }; },
    discoverContainer: async handle => { seen.push("discover:" + handle.name); return { container: { path: handle.name + "/t.bin", file } }; }
  };
  const entry = { isDirectory: true, name: "Game" };
  const { workers, sandbox } = createViewer({ folderApi });
  await sandbox.DialogueFatesr.droppedItem({ dataTransfer: { items: [{ kind: "file", webkitGetAsEntry: () => entry }], files: [] } });
  assert.deepEqual(Array.from(seen), ["Game", "discover:Game"]);
  assert.equal(workers.length, 1);
  assert.equal(workers[0].messages[0].type, "load");
});

test("a re-selected folder reopens the saved container without rescanning", async () => {
  let discovered = 0;
  const saved = { version: 1, folderName: "FateSamuraiRemnant", containerPath: "FateSamuraiRemnant/ebc8c781/170b1e1e.bin", size: 10, lastModified: 5 };
  const folderApi = {
    openFolderStore: () => ({
      state: async () => ({ revision: 3, keep: true, saved: { index: saved, dir: null } }),
      save: async (record, dir, revision) => ({ ok: true, revision: revision + 1, keptHandle: false })
    }),
    discoverFromFiles: async () => { discovered++; return { container: null }; }
  };
  const { workers, get } = createViewer({ folderApi });
  await new Promise(resolve => setTimeout(resolve, 20));
  get("folder-input").fire("change", { target: { files: [{ name: "170b1e1e.bin", webkitRelativePath: "FateSamuraiRemnant/ebc8c781/170b1e1e.bin", size: 10, lastModified: 5 }] } });
  await new Promise(resolve => setTimeout(resolve, 20));
  // The whole folder is not walked again: the saved index names the container.
  assert.equal(discovered, 0);
  assert.equal(workers.length, 1);
  assert.equal(workers[0].messages[0].type, "load");
  // The saved folder is only described as loaded after a successful parse.
  workers[0].fire("message", doneMessage(["x"]));
  assert.match(get("folder-status").textContent, /Reopened the saved dialogue container/);
});

test("the first remembered folder saves at revision zero", async () => {
  const seen = [];
  const folderApi = {
    openFolderStore: () => ({
      state: async () => ({ revision: 0, keep: true, saved: null }),
      save: async (record, dir, revision) => { seen.push({ record, dir, revision }); return { ok: true, revision: revision + 1, keptHandle: false }; }
    }),
    discoverFromFiles: async listing => ({ container: { path: listing[0].path, file: listing[0].file } })
  };
  const { get, workers } = createViewer({ folderApi });
  await new Promise(resolve => setTimeout(resolve, 20));
  get("folder-input").fire("change", { target: { files: [{ name: "t.bin", webkitRelativePath: "Game/t.bin", size: 7, lastModified: 1 }] } });
  await new Promise(resolve => setTimeout(resolve, 20));
  // A malformed/unparsed candidate is never remembered.
  assert.equal(seen.length, 0);
  workers[0].fire("message", doneMessage(["a"]));
  await new Promise(resolve => setTimeout(resolve, 20));
  // An empty store starts at revision 0; a null revision used to throw.
  assert.equal(seen.length, 1);
  assert.equal(seen[0].revision, 0);
  assert.equal(seen[0].dir, null);
  assert.equal(seen[0].record.containerPath, "Game/t.bin");
});
test("a failed reconnect offers re-selection instead of a dead end", async () => {
  const folderApi = {
    openFolderStore: () => ({
      state: async () => ({
        revision: 2, keep: true,
        saved: { index: { version: 1, folderName: "Game", containerPath: "Game/170b1e1e.bin", size: 10, lastModified: 5 }, dir: {} }
      })
    }),
    accessState: async () => "prompt"
  };
  const { get } = createViewer({ folderApi });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(get("restore-connect").textContent, "Reconnect");
  get("restore-connect").fire("click");
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(get("restore-connect").textContent, "Choose game folder");
  assert.match(get("folder-status").textContent, /Choose the game folder again/);
});
test("Forget clears the remember option and the restore banner", async () => {
  const folderApi = {
    openFolderStore: () => ({
      state: async () => ({
        revision: 2, keep: true,
        saved: { index: { version: 1, folderName: "FateSamuraiRemnant", containerPath: "FateSamuraiRemnant/ebc8c781/170b1e1e.bin", size: 10, lastModified: 5 }, dir: {} }
      }),
      forget: async () => ({ ok: true, revision: 3 })
    }),
    accessState: async () => "prompt"
  };
  const { get, sandbox } = createViewer({ folderApi });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(get("restore-banner").hidden, false);
  await sandbox.DialogueFatesr.forgetFolder();
  assert.equal(get("folder-remember").checked, false);
  assert.equal(get("restore-banner").hidden, true);
});

test("the mobile drawer toggle opens and closes the sidebar", () => {
  const { get } = createViewer();
  const toggle = get("mobile-filter-toggle"), sidebar = get("sidebar");
  toggle.fire("click");
  assert.equal(sidebar.classList.contains("is-open"), true);
  assert.equal(toggle.attributes["aria-expanded"], "true");
  toggle.fire("click");
  assert.equal(sidebar.classList.contains("is-open"), false);
  assert.equal(toggle.attributes["aria-expanded"], "false");
});

test("language controls are one aligned row per language", () => {
  const html = fs.readFileSync(path.resolve(__dirname, "..", "fatesr.html"), "utf8");
  assert.equal((html.match(/class="language-row"/g) || []).length, 5);
  assert.equal((html.match(/data-language=/g) || []).length, 5);
  // Each row is a label wrapping its checkbox, so the label toggles it.
  assert.equal((html.match(/<label class="language-row"><input type="checkbox"/g) || []).length, 5);
});

test("All lines keeps the empty option value", () => {
  const { get, sandbox } = createViewer();
  sandbox.DialogueFatesr.applyAssociations(null);
  const option = get("chapter-filter").children[0];
  assert.equal(option.value, "");
  assert.equal(sandbox.DialogueFatesr.state.chapter, "");
});

test("bare-number rows are placeholders, not translations", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a", "b"], { texts: [["a", "b"], ["0", "text"], ["0", "대사"], [], []] }));
  const viewer = sandbox.DialogueFatesr;
  viewer.state.coverage = "untranslated";
  viewer.applyFilters();
  assert.equal(get("result-count").textContent, "1"); // only "a" lacks an English translation
  viewer.state.coverage = "";
  viewer.state.languageFilter = "ko";
  viewer.applyFilters();
  assert.equal(get("result-count").textContent, "1"); // the "0" row is not Korean text
});

test("the Remember opt-out survives a reload", () => {
  const { get } = createViewer({ storage: storage({ "eigetsu-dialogue-remember": "off" }) });
  assert.equal(get("folder-remember").checked, false);
  const fresh = createViewer();
  assert.equal(fresh.get("folder-remember").checked, true);
});

test("the page declares the three viewer modes", () => {
  const html = fs.readFileSync(path.resolve(__dirname, "..", "fatesr.html"), "utf8");
  for (const mode of ["story", "reader", "research"]) {
    assert.ok(html.includes('id="mode-tab-' + mode + '"'), mode + " tab");
    assert.ok(html.includes('data-mode="' + mode + '"'), mode + " panel");
  }
});

test("mode tabs switch the active mode and persist the choice", () => {
  const store = storage();
  const { sandbox, get } = createViewer({ storage: store });
  const eyebrow = get("source-eyebrow");
  eyebrow.lastChild = { textContent: " Research Mode · Local source" };
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("story");
  assert.equal(sandbox.document.documentElement.dataset.mode, "story");
  assert.equal(eyebrow.lastChild.textContent, " Story Mode · Local source");
  assert.equal(get("mode-tab-story").attributes["aria-selected"], "true");
  assert.equal(get("mode-tab-reader").attributes["aria-selected"], "false");
  assert.equal(get("mode-note").textContent, "Navigate the derived groupings - provisional unless a verified mapping is loaded.");
  assert.equal(store.getItem("eigetsu-dialogue-mode"), "story");
  viewer.setMode("research");
  assert.equal(store.getItem("eigetsu-dialogue-mode"), "research");
  viewer.setMode("nonsense");
  assert.equal(sandbox.document.documentElement.dataset.mode, "research");
  // The tab buttons themselves are wired, not just the exposed function.
  get("mode-tab-story").fire("click");
  assert.equal(sandbox.document.documentElement.dataset.mode, "story");
});

test("the reading language is remembered", () => {
  const store = storage();
  const { get } = createViewer({ storage: store });
  const select = get("reader-language");
  select.value = "0";
  select.fire("change", { target: select });
  assert.equal(store.getItem("eigetsu-dialogue-reader-language"), "0");
});

test("reader mode shows one language and reveals its translation on demand", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a"], { texts: [["原文"], ["translation"], [], [], []] }));
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("reader");
  viewer.applyFilters();
  const row = get("virtual-window").children[0];
  assert.ok(row.className.includes("reader-line"));
  // The section heading opens the document; no speaker is shown without a verified one.
  assert.equal(byClass(row, "reader-section-head").children[0].textContent, "Unclassified");
  assert.equal(byClass(row, "reader-speaker"), undefined);
  assert.equal(textOf(byClass(row, "reader-primary")), "translation"); // English is the default reading language
  const control = byClass(row, "reader-reveal");
  assert.equal(control.attributes["aria-expanded"], "false");
  assert.equal(control.attributes["aria-controls"], "reader-translation-0");
  assert.equal(textOf(control), "", "the control is an icon");
  assert.equal(byTag(byTag(control, "svg"), "use").attributes.href, "#i-translate");
  assert.equal(control.attributes["aria-label"], "Show Japanese translation");
  assert.equal(control.title, "Show Japanese translation");
  assert.equal(textOf(byClass(row, "reader-secondary")), "日本語原文", "a language hint, then the text");
  assert.equal(byClass(row, "reader-secondary").lang, "ja");
  row.offsetHeight = 240; // the expanded row measures taller
  control.fire("click");
  assert.equal(control.attributes["aria-expanded"], "true");
  assert.equal(control.attributes["aria-label"], "Hide Japanese translation");
  assert.equal(control.title, "Hide Japanese translation");
  assert.equal(row.classList.contains("revealed"), true);
  // The Fenwick index follows the new height instead of drifting.
  assert.equal(viewer.metricPrefix(1), 240);
  // A primary Japanese reader gets the English translation offered instead.
  viewer.state.readerLanguage = 0;
  viewer.applyFilters();
  const japaneseRow = get("virtual-window").children[0];
  assert.equal(textOf(byClass(japaneseRow, "reader-primary")), "原文");
  assert.equal(byClass(japaneseRow, "reader-reveal").attributes["aria-label"], "Show English translation");
  assert.equal(byClass(japaneseRow, "reader-primary").lang, "ja");
});

test("reader reveal height follows the filtered position, not the source index", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a", "b"], { eventIds: ["TEV00_1", "TEV01_1"], texts: [["原文A", "原文B"], ["translationA", "translationB"], [], [], []] }));
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("reader");
  // The chapter keeps only the second source line, at filtered position 0.
  viewer.selectReaderChapter("provisional:TEV01");
  assert.equal(viewer.state.filtered.join(","), "1");
  const row = get("virtual-window").children[0];
  row.offsetHeight = 240;
  byClass(row, "reader-reveal").fire("click");
  // The height must land on the filtered position (0), not the source index (1).
  assert.equal(viewer.metricPrefix(1), 240);
});

test("reader settings are remembered and restored", () => {
  const store = storage();
  const first = createViewer({ storage: store });
  const language = first.get("reader-language");
  language.value = "0";
  language.fire("change", { target: language });
  const translation = first.get("reader-translation");
  translation.value = "0";
  translation.fire("change", { target: translation });
  const visibility = first.get("reader-visibility");
  visibility.value = "always";
  visibility.fire("change", { target: visibility });
  first.get("reader-size-up").fire("click");
  const measure = first.get("reader-measure");
  measure.value = "58ch";
  measure.fire("change", { target: measure });
  first.get("reader-focus").fire("click");
  assert.equal(store.getItem("eigetsu-dialogue-reader-language"), "0");
  assert.equal(store.getItem("eigetsu-dialogue-reader-translation"), "0");
  assert.equal(store.getItem("eigetsu-dialogue-reader-reveal"), "always");
  assert.equal(store.getItem("eigetsu-dialogue-reader-size"), "18");
  assert.equal(store.getItem("eigetsu-dialogue-reader-measure"), "58ch");
  assert.equal(store.getItem("eigetsu-dialogue-reader-focus"), "on");
  const second = createViewer({ storage: store });
  const restored = second.sandbox.DialogueFatesr.state;
  assert.equal(restored.readerLanguage, 0);
  assert.equal(restored.readerTranslation, "0");
  assert.equal(restored.readerReveal, "always");
  assert.equal(restored.readerSize, 18);
  assert.equal(restored.readerMeasure, "58ch");
  assert.equal(restored.readerFocus, true);
  assert.equal(second.get("reader-visibility").value, "always");
  assert.equal(second.get("reader-focus").attributes["aria-pressed"], "true");
  assert.equal(second.sandbox.document.documentElement.dataset.readerFocus, "true");
});

test("translation visibility offers on demand, always and hidden", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a"], { texts: [["原文"], ["translation"], [], [], []] }));
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("reader");
  viewer.state.readerReveal = "always";
  viewer.renderWindow();
  let row = get("virtual-window").children[0];
  assert.equal(row.classList.contains("revealed"), true);
  assert.equal(byClass(row, "reader-reveal").attributes["aria-expanded"], "true");
  assert.equal(textOf(byClass(row, "reader-secondary")), "日本語原文", "a language hint, then the text");
  assert.equal(byClass(row, "reader-secondary").lang, "ja");
  viewer.state.readerReveal = "hidden";
  viewer.renderWindow();
  row = get("virtual-window").children[0];
  assert.equal(byClass(row, "reader-reveal"), undefined);
  assert.equal(byClass(row, "reader-secondary"), undefined);
  assert.ok(byClass(row, "reader-primary"));
});

test("an explicit translation preference offers exactly that language", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a"], { texts: [["原文"], ["English"], ["대사"], [], []] }));
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("reader");
  viewer.state.readerLanguage = 1;
  viewer.state.readerTranslation = "2";
  viewer.renderWindow();
  let row = get("virtual-window").children[0];
  assert.equal(byClass(row, "reader-reveal").attributes["aria-label"], "Show Korean translation");
  assert.equal(textOf(byClass(row, "reader-secondary")), "한국어대사");
  viewer.state.readerTranslation = "0";
  viewer.renderWindow();
  row = get("virtual-window").children[0];
  assert.equal(byClass(row, "reader-reveal").attributes["aria-label"], "Show Japanese translation");
  // A language with no text anywhere offers no control.
  viewer.state.readerTranslation = "4";
  viewer.renderWindow();
  assert.equal(byClass(get("virtual-window").children[0], "reader-reveal"), undefined);
});

test("one reading line drives section, percentage and contents highlight", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a", "b", "c", "d", "e", "f"], { eventIds: ["TEV00_1", "TEV00_2", "TEV00_3", "TEV00_4", "TEV00_5", "TEV00_6"] }));
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("reader");
  get("result-list").clientHeight = 300;
  get("result-list").scrollTop = 0;
  viewer.updateReaderPosition();
  assert.equal(get("reader-position-label").textContent, "TEV00");
  // A provisional event grouping is a section, not a verified chapter (one of six lines).
  assert.equal(get("reader-position-percent").textContent, "17% section");
  assert.equal(get("reader-toc").children.find(entry => entry.dataset.value === "provisional:TEV00").attributes["aria-current"], "true");
  // At the bottom of the section, 100% still shows that section.
  get("result-list").scrollTop = 10000;
  viewer.updateReaderPosition();
  assert.equal(get("reader-position-label").textContent, "TEV00");
  assert.equal(get("reader-position-percent").textContent, "100% section");
  assert.match(get("reader-narrative").textContent, /verified narrative/);
});

test("the reading position survives a language change", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  const lines = Array.from({ length: 10 }, (_, i) => "line " + i);
  workers[0].fire("message", doneMessage(lines, { texts: [lines.map(l => l + " 原文"), lines.map(l => l + " en"), [], [], []] }));
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("reader");
  get("result-list").clientHeight = 300;
  get("result-list").scrollTop = 450;
  assert.equal(viewer.readingLinePosition(), 3);
  const language = get("reader-language");
  language.value = "0";
  language.fire("change", { target: language });
  assert.equal(viewer.readingLinePosition(), 3);
});

test("the reading position survives a mode switch", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  const lines = Array.from({ length: 10 }, (_, i) => "line " + i);
  workers[0].fire("message", doneMessage(lines));
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("reader");
  get("result-list").clientHeight = 300;
  get("result-list").scrollTop = 450;
  viewer.updateReaderPosition();
  viewer.setMode("research");
  viewer.setMode("reader");
  assert.equal(viewer.readingLinePosition(), 3);
});

test("the reading position is restored from the shared reading state", () => {
  const store = storage();
  const first = createViewer({ storage: store });
  first.get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  const lines = Array.from({ length: 10 }, (_, i) => "line " + i);
  first.workers[0].fire("message", doneMessage(lines));
  const viewer = first.sandbox.DialogueFatesr;
  const identity = viewer.datasetIdentity();
  assert.equal(identity.name, "fatesr-local");
  assert.equal(identity.version, "x.bin-1");
  viewer.setMode("reader");
  first.get("result-list").clientHeight = 300;
  first.get("result-list").scrollTop = 450;
  viewer.updateReaderPosition();
  assert.equal(viewer.state.lastLineId, "id/3");
  viewer.saveReadingState();
  // A reload of the same container restores the line, mode and real progress.
  const second = createViewer({ storage: store });
  second.get("result-list").clientHeight = 300;
  second.get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  second.workers[0].fire("message", doneMessage(lines));
  const restored = second.sandbox.DialogueFatesr;
  assert.equal(restored.state.mode, "reader");
  assert.equal(restored.readingLinePosition(), 3);
  assert.equal(restored.state.lastLinePercent, 0.4);
});

test("verified speaker names are shown and nothing is shown without one", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a", "b", "c"]));
  const viewer = sandbox.DialogueFatesr;
  const mapping = {
    schemaVersion: 1,
    source: { dialogueGroup: [0], containerBytes: 1, container: "ebc8c781/x.bin" },
    associations: [
      { kind: "speaker", id: "sp1", label: "Saber", rows: [0, 0], status: "verified" },
      { kind: "speaker", id: "sp2", label: "Rider", rows: [1, 1], status: "strongly-supported" }
    ]
  };
  assert.equal(viewer.applyAssociations(viewer.readAssociations(mapping, 1, "x.bin")), true);
  viewer.setMode("reader");
  viewer.applyFilters();
  const rows = get("virtual-window").children;
  assert.equal(byClass(rows[0], "reader-speaker").textContent, "Saber");
  assert.equal(byClass(rows[1], "reader-speaker"), undefined);
  assert.equal(byClass(rows[2], "reader-speaker"), undefined);
});

test("reader contents mirror the evidence and navigate the document", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a", "b", "c", "d"], { eventIds: ["TEV00_1", "TEV00_2", "ADV001_1", null] }));
  const viewer = sandbox.DialogueFatesr;
  const mapping = {
    schemaVersion: 1,
    source: { dialogueGroup: [0], containerBytes: 1, container: "ebc8c781/x.bin" },
    associations: [
      { kind: "chapter", id: "c1", label: "Chapter One", rows: [2, 2], status: "verified" },
      { kind: "chapter", id: "c2", rows: [1, 1], status: "strongly-supported" }
    ]
  };
  assert.equal(viewer.applyAssociations(viewer.readAssociations(mapping, 1, "x.bin")), true);
  viewer.setMode("reader");
  const toc = get("reader-toc");
  const labels = toc.children.map(entry => entry.children[0].textContent);
  assert.deepEqual(Array.from(labels), ["Chapter One", "c2 (candidate)", "TEV00", "Unclassified"]);
  assert.equal(toc.children[0].children[1].children[0].textContent, "verified");
  assert.equal(toc.children[1].children[1].children[0].textContent, "candidate");
  // The chapter takes precedence over the line's provisional event prefix.
  assert.equal(toc.children[2].children[1].children[1].textContent, "1");
  get("result-list").clientHeight = 300;
  toc.children[3].fire("click");
  assert.equal(viewer.state.readerChapter, "unclassified");
  assert.equal(viewer.state.filtered.join(","), "3");
  assert.equal(get("reader-position-label").textContent, "Unclassified");
});

test("reader keyboard navigation steps, jumps sections and toggles translations", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a", "b", "c", "d"], {
    eventIds: ["TEV00_1", "TEV00_2", "TEV01_1", "TEV01_2"],
    texts: [["あ", "い", "う", "え"], ["A", "B", "C", "D"], [], [], []]
  }));
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("reader");
  get("result-list").clientHeight = 100;
  get("result-list").scrollTop = 0;
  const press = key => viewer.readerKeydown({ key, target: {}, preventDefault() {} });
  press("j");
  assert.equal(viewer.readingLinePosition(), 1);
  // ] moves to the next chapter, not merely the next section heading.
  press("]");
  assert.equal(viewer.state.readerChapter, "provisional:TEV01");
  assert.equal(viewer.readingLinePosition(), 0);
  press("k");
  assert.equal(viewer.readingLinePosition(), 0);
  press("t");
  const row = get("virtual-window").children.find(child => child.dataset.index === "2");
  assert.equal(row.classList.contains("revealed"), true);
  press("g");
  assert.equal(get("reader-toc").children[0].focused, true);
});

test("reader virtualizes a large corpus", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  const lines = Array.from({ length: 5000 }, (_, i) => "line " + i);
  workers[0].fire("message", doneMessage(lines));
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("reader");
  viewer.applyFilters();
  const rows = get("virtual-window").children;
  assert.ok(rows.length > 0);
  assert.ok(rows.length < 100);
  assert.equal(get("virtual-spacer").style.height, 5000 * 150 + "px");
});

test("reader keeps long and multiline text whole", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  const long = "長".repeat(4000) + "\\nsecond line";
  workers[0].fire("message", doneMessage([long]));
  sandbox.DialogueFatesr.setMode("reader");
  sandbox.DialogueFatesr.state.readerLanguage = 0;
  sandbox.DialogueFatesr.applyFilters();
  const row = get("virtual-window").children[0];
  assert.equal(textOf(byClass(row, "reader-primary")), long);
});

test("reader handles every language and missing text", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a"], { texts: [["原文"], ["English"], [], [], []] }));
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("reader");
  for (const [index, expected] of [[0, "原文"], [1, "English"]]) {
    viewer.state.readerLanguage = index;
    viewer.applyFilters();
    assert.equal(textOf(byClass(get("virtual-window").children[0], "reader-primary")), expected);
  }
  for (const index of [2, 3, 4]) {
    viewer.state.readerLanguage = index;
    viewer.applyFilters();
    const primary = byClass(get("virtual-window").children[0], "reader-primary");
    assert.equal(primary.textContent, "(no text in this language)");
    assert.equal(primary.classList.contains("missing"), true);
  }
  // The default English reading language falls back when a dataset lacks it.
  viewer.state.languages = ["ja", "ko"];
  viewer.state.readerLanguage = 1;
  assert.equal(viewer.readerPrimary(), 0);
});

test("measured row heights include the list gap (none in reader)", () => {
  const { workers, sandbox } = createViewer({ rowHeight: 100 });
  sandbox.document.getElementById("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a", "b"]));
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("research");
  viewer.renderWindow();
  assert.equal(viewer.metricPrefix(1), 112);
  viewer.setMode("reader");
  viewer.renderWindow();
  assert.equal(viewer.metricPrefix(1), 100);
});

test("the narrow-screen reader keeps its controls and touch targets", () => {
  const css = fs.readFileSync(path.resolve(__dirname, "..", "fatesr.css"), "utf8");
  assert.match(css, /@media \(max-width: 900px\) \{[\s\S]*\.reader-contents-button \{ display: inline-flex; \}/);
  assert.match(css, /\.reader-reveal \{[^}]*min-width: 44px; min-height: 44px;/, "the translation target does not depend on the pointer");
});

test("reader renders verified ruby and keeps unverified controls inspectable", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a"], { texts: [["^83^8D鬼事^8E~おにごと~！^8C"], ["A ^50pause"], [], [], []] }));
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("reader");
  viewer.state.readerLanguage = 0;
  viewer.applyFilters();
  const row = get("virtual-window").children[0];
  const primary = byClass(row, "reader-primary");
  const ruby = byTag(primary, "ruby");
  assert.ok(ruby, "ruby element rendered");
  assert.equal(ruby.className, "dialogue-ruby");
  assert.equal(rubyBase(ruby), "鬼事");
  const rt = byTag(ruby, "rt");
  assert.equal(rt.textContent, "おにごと");
  // Unknown wrapper controls stay visible markers carrying their code.
  const markers = primary.children.filter(child => String(child.className || "").includes("text-control"));
  assert.deepEqual(Array.from(markers.map(marker => marker.textContent)), ["^83", "^8C"]);
  assert.equal(markers[0].dataset.code, "83");
  assert.match(markers[0].title, /meaning not verified/);
  // The English translation's pause is a non-lexical boundary, not a marker.
  const secondary = byClass(byClass(row, "reader-secondary"), "reader-translation-text");
  const pause = (secondary.children || []).find(child => String(child.className || "").includes("text-pause"));
  assert.ok(pause, "pause boundary rendered");
  assert.equal(pause.dataset.code, "50");
  assert.equal((secondary.children || []).some(child => String(child.className || "").includes("text-control")), false);
});

test("malformed ruby stays text plus markers, nothing is lost", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a"], { texts: [["^8Dbase"], ["x"], [], [], []] }));
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("reader");
  viewer.state.readerLanguage = 0;
  viewer.applyFilters();
  const primary = byClass(get("virtual-window").children[0], "reader-primary");
  assert.equal(byTag(primary, "ruby"), undefined);
  assert.equal(textOf(primary), "^8Dbase");
});

test("research renders text by default and offers a raw toggle", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a"], { texts: [["^8D鬼事^8E~おにごと~^50"], ["en"], [], [], []] }));
  const viewer = sandbox.DialogueFatesr;
  // Rendered is the default across the multilingual columns.
  let cell = get("virtual-window").children[0].children[1].children[0];
  const ruby = byTag(cell.children[1], "ruby");
  assert.ok(ruby);
  assert.equal(rubyBase(ruby), "鬼事");
  assert.equal(byTag(ruby, "rt").textContent, "おにごと");
  // The trailing pause is a non-lexical boundary, not a marker.
  const pause = (cell.children[1].children || []).find(child => String(child.className || "").includes("text-pause"));
  assert.ok(pause);
  assert.equal(pause.dataset.code, "50");
  // Raw shows the exact stored characters and can be switched back.
  get("text-view-raw").fire("click");
  assert.equal(viewer.state.rendered, false);
  cell = get("virtual-window").children[0].children[1].children[0];
  assert.equal(cell.children[1].textContent, "^8D鬼事^8E~おにごと~^50");
  assert.equal(byTag(cell.children[1], "ruby"), undefined);
  get("text-view-rendered").fire("click");
  assert.equal(viewer.state.rendered, true);
  cell = get("virtual-window").children[0].children[1].children[0];
  assert.ok(byTag(cell.children[1], "ruby"));
  // The base -> reading association is inspectable, not only rendered.
  sandbox.DialogueFatesr.openDetail(0);
  const tech = get("tech-list").children;
  const at = tech.findIndex((child, i) => i % 2 === 0 && child.textContent.startsWith("Ruby ·"));
  assert.ok(at >= 0);
  assert.equal(tech[at + 1].textContent, "鬼事 → おにごと");
});

test("search matches across controls and inside ruby readings", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  const first = "すべてを^50等しく";
  const second = "^8D鬼事^8E~おにごと~";
  workers[0].fire("message", doneMessage([first, second], {
    texts: [[first, second], ["all equally", "demon business"], [], [], []],
    keys: [first + "\nall equally", second + "\ndemon business"],
    plainKeys: ["すべてを等しく\nall equally", "鬼事\ndemon business"]
  }));
  const viewer = sandbox.DialogueFatesr;
  viewer.state.query = "すべてを等しく";
  viewer.applyFilters();
  assert.equal(get("result-count").textContent, "1");
  viewer.state.query = "^50";
  viewer.applyFilters();
  assert.equal(get("result-count").textContent, "1");
  viewer.state.query = "おにごと";
  viewer.applyFilters();
  assert.equal(get("result-count").textContent, "1");
  viewer.state.query = "鬼事";
  viewer.applyFilters();
  assert.equal(get("result-count").textContent, "1");
  viewer.state.query = "存在しない";
  viewer.applyFilters();
  assert.equal(get("result-count").textContent, "0");
});

test("copy offers raw and readable text", () => {
  const { workers, sandbox } = createViewer();
  sandbox.document.getElementById("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  const raw = "^8D鬼事^8E~おにごと~^50後";
  workers[0].fire("message", doneMessage(["a"], { texts: [[raw], ["after"], [], [], []] }));
  const viewer = sandbox.DialogueFatesr;
  assert.match(viewer.detailText(0, "raw"), /\^8D鬼事\^8E~おにごと~\^50後/);
  const readable = viewer.detailText(0, "readable");
  assert.match(readable, /鬼事 \(おにごと\) 後/);
  assert.doesNotMatch(readable, /\^/);
});

test("every ruby pair is inspectable and an empty reading is named", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  const raw = "^8D漢^8E~かん~^8D字^8E~じ~^8D語^8E~ご~^8D文^8E~~";
  workers[0].fire("message", doneMessage(["a"], { texts: [[raw], ["en"], [], [], []] }));
  const viewer = sandbox.DialogueFatesr;
  viewer.openDetail(0);
  const tech = get("tech-list").children;
  const at = tech.findIndex((child, i) => i % 2 === 0 && child.textContent.startsWith("Ruby ·"));
  assert.ok(at >= 0);
  const dd = tech[at + 1];
  // Displaying a reading never alters the stored text.
  assert.equal(viewer.state.texts[0][0], raw);
  assert.match(dd.textContent, /漢 → かん/);
  const details = byTag(dd, "details");
  assert.ok(details, "a long list expands instead of truncating");
  assert.equal(details.children[0].textContent, "All 4 pairs");
  const list = byTag(details, "ol");
  assert.equal(list.children.length, 4);
  assert.equal(list.children[3].textContent, "文 → (empty reading)");
});
test("toggling the text view preserves the reading line", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  const lines = Array.from({ length: 20 }, (_, i) => "^8D鬼" + i + "^8E~おに" + i + "~");
  workers[0].fire("message", doneMessage(lines));
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("research");
  get("result-list").clientHeight = 300;
  get("result-list").scrollTop = 450;
  const before = viewer.readingLinePosition();
  get("text-view-raw").fire("click");
  assert.equal(viewer.readingLinePosition(), before);
});

test("the same line renders consistently in Research, Story and Reader", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a"], { texts: [["^8D術^8E~すべ~"], ["technique"], [], [], []] }));
  const viewer = sandbox.DialogueFatesr;
  const firstCell = () => get("virtual-window").children[0].children[1].children[0];
  viewer.setMode("research");
  viewer.applyFilters();
  const researchRuby = byTag(firstCell().children[1], "ruby");
  assert.ok(researchRuby, "Research renders by default");
  assert.equal(rubyBase(researchRuby), "術");
  assert.equal(byTag(researchRuby, "rt").textContent, "すべ");
  // An explicit Raw choice is Research-only; Story keeps rendering.
  get("text-view-raw").fire("click");
  viewer.setMode("story");
  viewer.applyFilters();
  const storyRuby = byTag(firstCell().children[1], "ruby");
  assert.ok(storyRuby, "Story uses the same shared rendering");
  assert.equal(rubyBase(storyRuby), rubyBase(researchRuby));
  assert.equal(byTag(storyRuby, "rt").textContent, "すべ");
  viewer.setMode("reader");
  viewer.state.readerLanguage = 0;
  viewer.applyFilters();
  const row = get("virtual-window").children[0];
  const readerRuby = byTag(byClass(row, "reader-primary"), "ruby");
  assert.ok(readerRuby, "Reader uses the same shared rendering");
  assert.equal(rubyBase(readerRuby), rubyBase(researchRuby));
  assert.equal(byTag(readerRuby, "rt").textContent, "すべ");
});

test("ruby rows feed their measured height into the virtual list", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a"], { texts: [["^8D鬼事^8E~おにごと~"], ["translation"], [], [], []] }));
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("reader");
  viewer.state.readerLanguage = 0;
  viewer.applyFilters();
  const row = get("virtual-window").children[0];
  row.offsetHeight = 180; // ruby annotation makes the row taller
  byClass(row, "reader-reveal").fire("click");
  assert.equal(viewer.metricPrefix(1), 180);
});

test("hosted line sets share the interpreted search key", () => {
  const { sandbox } = createViewer();
  const keys = sandbox.DialogueFatesr.plainKeysFor([["^8D鬼事^8E~おにごと~^50"], ["demon business"], [], [], []]);
  assert.equal(keys.length, 1);
  assert.match(keys[0], /鬼事/);
  assert.match(keys[0], /demon business/);
  assert.doesNotMatch(keys[0], /おにごと|\^50/);
  assert.deepEqual(Array.from(sandbox.DialogueFatesr.plainKeysFor(null)), []);
});

test("reader keeps search marks when a query is active", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["abc^50def"], { texts: [["abc^50def"], ["translation"], [], [], []] }));
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("reader");
  viewer.state.readerLanguage = 0;
  viewer.state.query = "abc";
  viewer.applyFilters();
  const primary = byClass(get("virtual-window").children[0], "reader-primary");
  const marks = (primary.children || []).filter(child => child.tagName === "MARK");
  assert.equal(marks.length, 1);
  assert.equal(marks[0].textContent, "abc");
});
test("the shared text layer is loaded by the page and the worker", () => {
  const html = fs.readFileSync(path.resolve(__dirname, "..", "fatesr.html"), "utf8");
  assert.match(html, /<script src="text-format\.js"><\/script>\s*<script src="fatesr\.js"><\/script>/);
  const worker = fs.readFileSync(path.resolve(__dirname, "..", "fatesr-worker.js"), "utf8");
  assert.match(worker, /importScripts\("arch-core\.js", "text-format\.js"\)/);
});
test("Research searches and filters do not leak into Story or Reader", async () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["alpha", "beta", "gamma", "delta"]));
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("research");
  const input = get("search");
  input.value = "alpha";
  input.fire("input", { target: input });
  await new Promise(resolve => setTimeout(resolve, 160));
  assert.equal(viewer.state.filtered.length, 1);
  viewer.setMode("story");
  assert.equal(viewer.state.query, "");
  assert.equal(viewer.state.filtered.length, 4);
  viewer.setMode("reader");
  assert.equal(viewer.state.filtered.length, 4); // one Unclassified chapter, all lines
  viewer.setMode("research");
  // The Research session is exactly as it was left.
  assert.equal(viewer.state.query, "alpha");
  assert.equal(get("search").value, "alpha");
  assert.equal(viewer.state.filtered.length, 1);
});

test("each mode keeps its own scroll position", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(Array.from({ length: 20 }, (_, i) => "line " + i)));
  const viewer = sandbox.DialogueFatesr;
  get("result-list").clientHeight = 300;
  viewer.setMode("research");
  get("result-list").scrollTop = 300;
  viewer.setMode("story");
  get("result-list").scrollTop = 150;
  viewer.setMode("research");
  assert.equal(get("result-list").scrollTop, 300);
  viewer.setMode("story");
  assert.equal(get("result-list").scrollTop, 150);
});

test("Reader restores its exact offset and remembered line after a switch", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(Array.from({ length: 10 }, (_, i) => "line " + i)));
  const viewer = sandbox.DialogueFatesr;
  get("result-list").clientHeight = 300;
  viewer.setMode("reader");
  get("result-list").scrollTop = 450;
  viewer.updateReaderPosition();
  assert.equal(viewer.state.lastLineId, "id/3");
  viewer.setMode("research");
  viewer.setMode("reader");
  // The exact offset is restored, not a re-anchored (clamped) estimate.
  assert.equal(get("result-list").scrollTop, 450);
  // And the bar still reports the line that was being read.
  assert.equal(viewer.state.lastLineId, "id/3");
});
test("measured rows above the reading position correct the scroll offset", () => {
  // Stub rows measure 100px + the 12px card gap, against the 150px estimate.
  const { workers, get, sandbox } = createViewer({ rowHeight: 100 });
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(Array.from({ length: 60 }, (_, i) => "line " + i)));
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("research");
  get("result-list").clientHeight = 300;
  // A fresh metrics generation, as after entering an unmeasured region.
  viewer.metricReset(viewer.state.filtered.length);
  const estimate = viewer.metricPrefix(1);
  get("result-list").scrollTop = 300;
  viewer.renderWindow();
  // The two rows above the reading line measure 112px instead of the
  // estimate: the offset follows so the content under the viewport does not jump.
  assert.equal(get("result-list").scrollTop, 300 - (estimate - 112) * 2);
});
test("switching modes never reloads or duplicates the corpus", () => {
  const { workers, sandbox } = createViewer();
  sandbox.document.getElementById("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a", "b", "c"]));
  const ids = sandbox.DialogueFatesr.state.ids;
  for (const mode of ["story", "reader", "research", "reader"]) sandbox.DialogueFatesr.setMode(mode);
  assert.equal(workers.length, 1);
  assert.equal(sandbox.DialogueFatesr.state.ids, ids); // the same loaded array
});

test("Read in context opens Reader at the exact entry in its chapter", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  const eventIds = ["TEV00_1", "TEV00_2", "TEV00_3", "TEV00_4", "TEV01_1", "TEV01_2", "TEV01_3", "TEV01_4"];
  workers[0].fire("message", doneMessage(eventIds.map((_, i) => "line " + i), { eventIds }));
  const viewer = sandbox.DialogueFatesr;
  get("result-list").clientHeight = 100;
  viewer.setMode("research");
  assert.equal(viewer.readInContext(5), true);
  assert.equal(viewer.state.mode, "reader");
  assert.equal(viewer.state.readerChapter, "provisional:TEV01");
  // Surrounding dialogue stays: the whole chapter, in order.
  assert.equal(viewer.state.filtered.join(","), "4,5,6,7");
  assert.equal(viewer.state.navTarget, viewer.state.ids[5]);
  assert.equal(viewer.readingLinePosition(), 1); // the target sits at the reading anchor
});

test("Inspect in Research preserves the Research session", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["alpha", "beta", "gamma", "delta"]));
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("research");
  viewer.state.query = "alpha";
  viewer.applyFilters();
  viewer.setMode("reader");
  assert.equal(viewer.inspectInResearch(1), true);
  assert.equal(viewer.state.mode, "research");
  // The filters are untouched; the entry is shown as an explicit reveal.
  assert.equal(viewer.state.query, "alpha");
  assert.equal(get("search").value, "alpha");
  assert.equal(viewer.state.reveal, 1);
  assert.ok(viewer.state.filtered.includes(1));
  assert.equal(get("result-count").textContent, "2");
  const row = get("virtual-window").children.find(child => child.dataset.index === "1");
  assert.ok(byClass(row.children[0], "reveal-badge"));
  assert.ok(row.classList.contains("revealed-entry"));
});

test("Open in Story exists only with an established association", () => {
  const { workers, sandbox } = createViewer();
  sandbox.document.getElementById("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a", "b"], { eventIds: ["TEV00_1", null] }));
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("research");
  assert.equal(viewer.storyEntryFor(0), "provisional:TEV00");
  assert.equal(viewer.storyEntryFor(1), null);
  assert.equal(viewer.openInStory(1), false);
  assert.equal(viewer.openInStory(0), true);
  assert.equal(viewer.state.mode, "story");
  assert.equal(viewer.state.chapter, "provisional:TEV00");
});

test("Reader reads one chapter at a time and remembers each chapter's position", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  const eventIds = ["TEV00_1", "TEV00_2", "TEV00_3", "TEV01_1", "TEV01_2", "TEV01_3"];
  workers[0].fire("message", doneMessage(eventIds.map((_, i) => "line " + i), { eventIds }));
  const viewer = sandbox.DialogueFatesr;
  get("result-list").clientHeight = 100;
  viewer.setMode("reader");
  assert.equal(viewer.state.readerChapter, "provisional:TEV00");
  assert.equal(viewer.state.filtered.join(","), "0,1,2");
  get("result-list").scrollTop = 150;
  viewer.updateReaderPosition();
  assert.equal(viewer.readingLinePosition(), 1);
  viewer.stepReaderChapter(1);
  assert.equal(viewer.state.readerChapter, "provisional:TEV01");
  assert.equal(viewer.state.filtered.join(","), "3,4,5");
  viewer.stepReaderChapter(-1);
  assert.equal(viewer.state.readerChapter, "provisional:TEV00");
  assert.equal(viewer.readingLinePosition(), 1); // restored by line ID
});
test("a pending Research search commits before a mode switch", async () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["alpha", "beta"]));
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("research");
  const input = get("search");
  input.value = "alpha";
  input.fire("input", { target: input });
  // Switch before the 120ms debounce fires.
  viewer.setMode("story");
  await new Promise(resolve => setTimeout(resolve, 160));
  // Story never received the Research query, and the query was not lost.
  assert.equal(viewer.state.query, "");
  assert.equal(viewer.state.filtered.length, 2);
  viewer.setMode("research");
  assert.equal(viewer.state.query, "alpha");
  assert.equal(viewer.state.filtered.length, 1);
});

test("reloading restores the Reader chapter of the saved line", () => {
  const store = storage();
  const eventIds = ["TEV00_1", "TEV00_2", "TEV01_1", "TEV01_2"];
  const first = createViewer({ storage: store });
  first.get("file-input").fire("change", { target: { files: [{ name: "z.bin", size: 2 }] } });
  first.workers[0].fire("message", doneMessage(["a", "b", "c", "d"], { eventIds }));
  const viewer = first.sandbox.DialogueFatesr;
  viewer.setMode("reader");
  viewer.selectReaderChapter("provisional:TEV01");
  viewer.updateReaderPosition();
  viewer.saveReadingState();
  const second = createViewer({ storage: store });
  second.get("result-list").clientHeight = 100;
  second.get("file-input").fire("change", { target: { files: [{ name: "z.bin", size: 2 }] } });
  second.workers[0].fire("message", doneMessage(["a", "b", "c", "d"], { eventIds }));
  const restored = second.sandbox.DialogueFatesr;
  assert.equal(restored.state.mode, "reader");
  // The saved line's chapter is selected, so the line is really in view.
  assert.equal(restored.state.readerChapter, "provisional:TEV01");
  assert.equal(restored.state.filtered.join(","), "2,3");
});
test("ruby keeps one base and one reading in every mode, never per character", () => {
  const findTag = (node, tag) => {
    if (String(node.tagName || "") === tag.toUpperCase()) return node;
    for (const child of node.children || []) {
      const found = findTag(child, tag);
      if (found) return found;
    }
    return null;
  };
  for (const mode of ["research", "reader", "story"]) {
    const { workers, get, sandbox } = createViewer();
    get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
    workers[0].fire("message", doneMessage(["a"], { texts: [["^8D蒼穹^8E~あおぞらのはてまでひろがるひかり~……"], [], [], [], []], eventIds: ["ZEV01_00_001"] }));
    const viewer = sandbox.DialogueFatesr;
    viewer.setMode(mode);
    if (mode === "reader") {
      get("reader-language").fire("change", { target: { value: "0" } });
      viewer.selectReaderChapter("provisional:TEV01");
    }
    const ruby = findTag(get("virtual-window"), "ruby");
    assert.ok(ruby, mode + ": ruby rendered");
    assert.equal(ruby.className.includes("dialogue-ruby"), true, mode);
    // One base run in its own element and one reading, never one element per
    // character or one wrapper per base glyph.
    assert.equal(rubyBase(ruby), "蒼穹", mode);
    assert.equal(ruby.children.length, 2, mode);
    assert.equal(ruby.children[0].className, "ruby-base", mode);
    const rt = byTag(ruby, "rt");
    assert.ok(rt, mode);
    assert.equal(rt.textContent, "あおぞらのはてまでひろがるひかり", mode);
  }
});

test("the ruby annotation is in flow above an unstretched base", () => {
  const css = fs.readFileSync(path.join(__dirname, "..", "fatesr.css"), "utf8");
  const rubyRule = css.match(/\.dialogue-ruby\s*\{([^}]*)\}/);
  assert.ok(rubyRule, ".dialogue-ruby rule");
  for (const declaration of ["display: inline-flex", "flex-direction: column-reverse", "align-items: center", "max-width: 100%", "vertical-align: bottom", "word-break: keep-all", "overflow-wrap: normal"]) {
    assert.ok(rubyRule[1].includes(declaration), declaration);
  }
  const baseRule = css.match(/\.dialogue-ruby \.ruby-base\s*\{([^}]*)\}/);
  assert.ok(baseRule, ".ruby-base rule");
  assert.match(baseRule[1], /display:\s*block/);
  const rtRule = css.match(/\.dialogue-ruby rt\s*\{([^}]*)\}/);
  assert.ok(rtRule, ".dialogue-ruby rt rule");
  for (const declaration of ["display: block", "white-space: pre-wrap", "overflow-wrap: anywhere", "max-width: 100%", "text-align: center"]) {
    assert.ok(rtRule[1].includes(declaration), declaration);
  }
  assert.doesNotMatch(rtRule[1], /position:\s*absolute|white-space:\s*nowrap/);
  // Reading height/width is in flow; no fixed line-height or padding hacks.
  assert.doesNotMatch(css, /\.line-text:has\(ruby\)\s*\{[^}]*line-height/);
  assert.doesNotMatch(css, /\.line-text:has\(ruby\)\s*\{[^}]*padding-top/);
  assert.doesNotMatch(css, /\.reader-line:has\(\.dialogue-ruby\)\s*\{[^}]*padding-top/);
});
test("supported controls render naturally and unknown controls stay recoverable", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  const ja = ["^50ごめん。", "^8D蒼穹^8E~あおぞらのはてまでひろがるひかり~……", "^83待て！^8C"];
  const en = ["^78Step back! Please!^81", "^78Captain! CAPTAIN!!^81", "^83...Wait!^8C"];
  workers[0].fire("message", doneMessage(["a", "b", "c"], { texts: [ja, en, [], [], []] }));
  const viewer = sandbox.DialogueFatesr;
  // Rendered Research view: pause is a non-lexical boundary, annotation is
  // neutral, and unverified wrapper delimiters remain inspectable markers.
  const firstRow = get("virtual-window").children[0];
  const jaText = firstRow.children[1].children[0].children[1];
  const pause = (jaText.children || []).find(child => String(child.className || "").includes("text-pause"));
  assert.ok(pause);
  assert.equal(pause.dataset.code, "50");
  assert.equal(pause.textContent, "");
  assert.equal((jaText.children || []).some(child => String(child.className || "").includes("text-control")), false);
  // Raw view returns the exact stored string.
  get("text-view-raw").fire("click");
  assert.equal(get("virtual-window").children[0].children[1].children[0].children[1].textContent, "^50ごめん。");
  get("text-view-rendered").fire("click");
  // The intentional reading is rendered as ruby, unmodified.
  const rubyRow = get("virtual-window").children[1];
  const ruby = byTag(rubyRow.children[1].children[0].children[1], "ruby");
  assert.equal(rubyBase(ruby), "蒼穹");
  assert.equal(byTag(ruby, "rt").textContent, "あおぞらのはてまでひろがるひかり");
  // The English annotation is a paired neutral span with no raw delimiter chips.
  const enText = rubyRow.children[1].children[1].children[1];
  const annotation = (enText.children || []).find(child => String(child.className || "").includes("dialogue-annotation"));
  assert.ok(annotation);
  assert.equal(annotation.children.length, 1);
  assert.equal(annotation.children[0].text, "Captain! CAPTAIN!!");
  assert.equal((enText.children || []).some(child => String(child.className || "").includes("text-control")), false);
  // Wrapper delimiters stay markers, and raw copy keeps the source.
  const wrapperRow = get("virtual-window").children[2];
  const wrapperMarkers = (wrapperRow.children[1].children[0].children[1].children || [])
    .filter(child => String(child.className || "").includes("text-control"));
  assert.deepEqual(wrapperMarkers.map(marker => marker.textContent), ["^83", "^8C"]);
  assert.equal(viewer.storedRawText(0, 0), ja[0]);
  assert.doesNotMatch(viewer.detailText(0, "readable"), /\^/);
});
test("story entries keep provisional groups separate from mapped chapters", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a", "b", "c", "d"], { eventIds: ["TEV00_1", "TEV00_2", "ADV001_1", null] }));
  const viewer = sandbox.DialogueFatesr;
  let entries = viewer.chapterEntries();
  assert.equal(entries.all.count, 4);
  assert.equal(entries.chapters.length, 0);
  assert.equal(entries.provisional.map(entry => entry.label).join(","), "ADV001,TEV00");
  assert.equal(entries.provisional.find(entry => entry.label === "TEV00").count, 2);
  // A provisional group already classifies the line; only the null line is unclassified.
  assert.equal(entries.unclassified.count, 1);
  const mapping = {
    schemaVersion: 1,
    source: { dialogueGroup: [0], containerBytes: 1, container: "ebc8c781/170b1e1e.bin" },
    associations: [{ kind: "chapter", id: "c1", label: "Chapter One", rows: [0, 1], status: "verified" }]
  };
  assert.equal(viewer.applyAssociations(viewer.readAssociations(mapping, 1)), true);
  entries = viewer.chapterEntries();
  assert.equal(entries.chapters.length, 1);
  assert.equal(entries.chapters[0].label, "Chapter One");
  assert.equal(entries.chapters[0].count, 2);
  assert.equal(entries.unclassified.count, 1);
  // The two TEV00 lines now belong to the verified chapter: the group has
  // nothing left and is no longer listed.
  assert.equal(entries.provisional.find(entry => entry.label === "TEV00"), undefined);
});

test("selecting a story grouping filters the lines and syncs the chapter select", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a", "b", "c"], { eventIds: ["TEV00_1", "TEV00_2", null] }));
  assert.equal(get("result-count").textContent, "3");
  const buttons = [];
  const walk = node => {
    if (node.dataset && node.dataset.value !== undefined) buttons.push(node);
    for (const child of node.children || []) walk(child);
  };
  walk(get("story-outline"));
  const tev = buttons.find(button => button.dataset.value === "provisional:TEV00");
  assert.ok(tev, "provisional TEV00 entry is listed");
  assert.equal(tev.attributes["aria-pressed"], "false");
  tev.fire("click");
  assert.equal(get("result-count").textContent, "2");
  assert.equal(get("chapter-filter").value, "provisional:TEV00");
  assert.equal(get("story-title").textContent, "TEV00");
  assert.equal(tev.attributes["aria-pressed"], "true");
  // Choosing a chapter through the select keeps the outline selection in sync.
  get("chapter-filter").value = "";
  get("chapter-filter").fire("change", { target: { value: "" } });
  assert.equal(get("result-count").textContent, "3");
  assert.equal(tev.attributes["aria-pressed"], "false");
});

// ---- Consolidated cross-mode matrix -------------------------------------
// One shared fixture set (dialogue-fixtures.cjs) drives all three modes: the
// same source line must render the same ruby, the same inspectable markers
// and the same visible text in Story, Reader and Research.

// Visible text (no annotation readings, no control tokens, no pause
// character), control markers in order, ruby pairs, pause boundaries,
// annotations and UI glyph markers in order.
function inspectRendering(node) {
  const out = { text: "", codes: [], uiCodes: [], rubies: [], pauses: [], annotations: [] };
  const merge = inner => {
    out.text += inner.text;
    out.codes.push(...inner.codes);
    out.uiCodes.push(...inner.uiCodes);
    out.rubies.push(...inner.rubies);
    out.pauses.push(...inner.pauses);
    out.annotations.push(...inner.annotations);
  };
  const visit = child => {
    if (!child) return;
    if (child.text !== undefined) { out.text += child.text; return; }
    const classes = String(child.className || "").split(" ");
    if (child.tagName === "RT") return;
    if (classes.includes("text-control")) {
      out.codes.push(child.textContent);
      if (classes.includes("text-control-ui")) out.uiCodes.push(child.textContent);
      return;
    }
    if (classes.includes("text-pause")) {
      const variant = classes.includes("text-pause-only") ? "only" : classes.includes("text-pause-gap") ? "gap" : "zero";
      out.pauses.push({ code: child.dataset && child.dataset.code, variant });
      return;
    }
    if (classes.includes("dialogue-ruby")) {
      const rt = byTag(child, "rt");
      const base = rubyBase(child);
      out.rubies.push([base, rt ? rt.textContent : null]);
      out.text += base;
      return;
    }
    if (classes.includes("dialogue-annotation")) {
      const inner = inspectRendering(child);
      out.annotations.push({ code: child.dataset && child.dataset.code, text: inner.text });
      merge(inner);
      return;
    }
    if (child.children && child.children.length) {
      for (const grandchild of child.children) visit(grandchild);
    } else if (child.textContent) {
      out.text += child.textContent;
    }
  };
  for (const child of node.children || []) visit(child);
  if ((!node.children || !node.children.length) && node.textContent) out.text += node.textContent;
  return out;
}

function loadFixtures() {
  const context = createViewer();
  context.get("file-input").fire("change", { target: { files: [{ name: "fixtures.bin", size: 1 }] } });
  const texts = [[], [], [], [], []];
  for (const fixture of dialogueFixtures.FIXTURES) {
    for (let l = 0; l < dialogueFixtures.LANGUAGES.length; l++) texts[l].push(fixture.texts[l]);
  }
  context.workers[0].fire("message", doneMessage(dialogueFixtures.FIXTURES.map(fixture => fixture.id), { texts }));
  context.get("result-list").clientHeight = 100000;
  return context;
}

function fixtureRows(get) {
  const rows = new Map();
  for (const row of get("virtual-window").children) {
    if (row.dataset && row.dataset.index !== undefined) rows.set(Number(row.dataset.index), row);
  }
  return rows;
}

function assertRendering(host, slot, where) {
  const got = inspectRendering(host);
  // A marker shows the exact raw representation, caret included.
  for (const marker of got.codes) assert.match(marker, /^\^[0-9A-F]{2}$/, where + ": marker is a raw code");
  assert.deepEqual(got.codes.map(marker => marker.slice(1)), slot.expected.codes, where + ": control markers");
  assert.deepEqual(got.uiCodes.map(marker => marker.slice(1)), slot.expected.uiCodes || [], where + ": UI glyph markers");
  assert.deepEqual(got.pauses, slot.expected.pauses || [], where + ": pause boundaries");
  assert.deepEqual(got.annotations, slot.expected.annotations || [], where + ": annotation spans");
  assert.deepEqual(got.rubies, slot.expected.rubies, where + ": ruby pairs");
  assert.equal(got.text, slot.expected.plain, where + ": visible text");
}

test("the shared fixture set covers every known control code", () => {
  const covered = new Set();
  for (const fixture of dialogueFixtures.FIXTURES) for (const code of fixture.covers) covered.add(code);
  assert.deepEqual([...covered].sort(), dialogueFixtures.ALL_CODES);
});

test("every fixture renders the same in Research, Story and Reader", () => {
  const { get, sandbox } = loadFixtures();
  const viewer = sandbox.DialogueFatesr;
  for (const mode of ["research", "story", "reader"]) {
    viewer.setMode(mode);
    viewer.state.enabled = [true, true, true, true, true];
    if (mode === "reader") viewer.state.readerLanguage = 0;
    viewer.applyFilters();
    const rows = fixtureRows(get);
    for (let f = 0; f < dialogueFixtures.FIXTURES.length; f++) {
      const fixture = dialogueFixtures.FIXTURES[f];
      const row = rows.get(f);
      assert.ok(row, mode + ": " + fixture.id + " is rendered");
      for (const slot of dialogueFixtures.slots(fixture)) {
        if (mode === "reader" && slot.language !== 0) continue;
        let host;
        if (mode === "reader") host = byClass(row, "reader-primary");
        else {
          const body = byClass(row, "line-body");
          host = byClass(body.children[slot.language], "line-text");
        }
        assertRendering(host, slot, mode + " " + fixture.id + " language " + slot.language);
      }
    }
  }
});

test("the Reader renders every language slot of every fixture", () => {
  const { get, sandbox } = loadFixtures();
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("reader");
  viewer.state.enabled = [true, true, true, true, true];
  for (let l = 0; l < dialogueFixtures.LANGUAGES.length; l++) {
    viewer.state.readerLanguage = l;
    viewer.applyFilters();
    const rows = fixtureRows(get);
    for (let f = 0; f < dialogueFixtures.FIXTURES.length; f++) {
      const fixture = dialogueFixtures.FIXTURES[f];
      const host = byClass(rows.get(f), "reader-primary");
      const slot = dialogueFixtures.slots(fixture).find(entry => entry.language === l);
      if (!slot) {
        assert.match(textOf(host), /no text in this language/, fixture.id + " language " + l + " is a named placeholder");
        continue;
      }
      assertRendering(host, slot, "reader " + fixture.id + " language " + l);
    }
  }
});

test("every fixture's raw text stays exactly recoverable", () => {
  const { get, sandbox } = loadFixtures();
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("research");
  viewer.state.enabled = [true, true, true, true, true];
  viewer.applyFilters();
  // Rendered first: the stored strings are untouched by rendering.
  for (let f = 0; f < dialogueFixtures.FIXTURES.length; f++) {
    const fixture = dialogueFixtures.FIXTURES[f];
    for (let l = 0; l < dialogueFixtures.LANGUAGES.length; l++) {
      assert.equal(viewer.state.texts[l][f], fixture.texts[l], fixture.id + " language " + l + " is not modified");
    }
  }
  // Raw view shows the exact stored characters, code for code.
  get("text-view-raw").fire("click");
  assert.equal(viewer.state.rendered, false);
  let rows = fixtureRows(get);
  for (let f = 0; f < dialogueFixtures.FIXTURES.length; f++) {
    const fixture = dialogueFixtures.FIXTURES[f];
    const body = byClass(rows.get(f), "line-body");
    for (let l = 0; l < dialogueFixtures.LANGUAGES.length; l++) {
      const host = byClass(body.children[l], "line-text");
      assert.equal(host.textContent, fixture.texts[l] || "", fixture.id + " language " + l + " exact raw");
    }
  }
  // The copy payloads: raw keeps every code, readable keeps no code and
  // every reading.
  for (let f = 0; f < dialogueFixtures.FIXTURES.length; f++) {
    const fixture = dialogueFixtures.FIXTURES[f];
    const raw = viewer.detailText(f, "raw");
    const readable = viewer.detailText(f, "readable");
    // Readable copy keeps unknown/UI controls as angle-bracket markers, but
    // never as bare raw codes (and supported controls are serialized).
    assert.doesNotMatch(readable.replace(/\u27e8\^[0-9A-F]{2}\u27e9/g, ""), /\^/, fixture.id + " readable copy has no bare control code");
    assert.doesNotMatch(readable, /[-]/, fixture.id + " readable copy has no private-use guess");
    for (const slot of dialogueFixtures.slots(fixture)) {
      assert.ok(raw.includes(slot.raw), fixture.id + " raw copy keeps language " + slot.language);
      for (const [, reading] of slot.expected.rubies) {
        if (reading) assert.ok(readable.includes(reading), fixture.id + " readable copy keeps the reading " + reading);
      }
    }
  }
});

test("MASTER's 我が妻よ fixture keeps its exact pair in every mode", () => {
  const { get, sandbox } = loadFixtures();
  const viewer = sandbox.DialogueFatesr;
  const index = dialogueFixtures.FIXTURES.findIndex(fixture => fixture.id === "long-reading-short-base");
  assert.ok(index >= 0);
  const pair = () => {
    const rows = fixtureRows(get);
    const row = rows.get(index);
    let host;
    if (viewer.state.mode === "reader") host = byClass(row, "reader-primary");
    else host = byClass(byClass(row, "line-body").children[0], "line-text");
    return inspectRendering(host).rubies;
  };
  for (const mode of ["research", "story", "reader"]) {
    viewer.setMode(mode);
    viewer.state.enabled = [true, true, true, true, true];
    if (mode === "reader") viewer.state.readerLanguage = 0;
    viewer.applyFilters();
    assert.deepEqual(pair(), [["蒼穹", "あおぞらのはてまでひろがるひかり"]], mode);
  }
});

// ---- Consolidated remediation regressions -------------------------------
// One test per audit finding (ERD-2026-052), so each fix is pinned.

test("a presentation change re-measures every row", () => {
  const { workers, get, sandbox } = createViewer({ rowHeight: 100 });
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a", "b", "c"]));
  const viewer = sandbox.DialogueFatesr;
  get("result-list").clientHeight = 1000;
  viewer.renderWindow();
  // A stale height (as after a resize) survives in the Fenwick tree.
  viewer.metricSet(0, 500);
  assert.equal(viewer.metricPrefix(3), 500 + 112 + 112);
  // A presentation toggle now invalidates and re-measures every row.
  get("tech-toggle").fire("change", { target: { checked: true } });
  assert.equal(viewer.metricPrefix(3), 3 * 112);
});

test("Story and Reader agree on the canonical chapter set", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a", "b", "c", "d"], { eventIds: ["TEV00_1", "TEV00_2", "ADV001_1", null] }));
  const viewer = sandbox.DialogueFatesr;
  const mapping = {
    schemaVersion: 1,
    source: { dialogueGroup: [0], containerBytes: 1, container: "ebc8c781/170b1e1e.bin" },
    associations: [
      { kind: "chapter", id: "c0", rows: [0, 0], status: "strongly-supported" },
      { kind: "chapter", id: "c1", label: "One", rows: [0, 0], status: "verified" },
      { kind: "chapter", id: "c2", label: "Two", rows: [0, 0], status: "verified" }
    ]
  };
  assert.equal(viewer.applyAssociations(viewer.readAssociations(mapping, 1)), true);
  // The line belongs to every chapter association; the mapping lists a
  // candidate first, but the set keeps the primary (verified) one first.
  assert.deepEqual([...viewer.sectionKeysAt(0)], ["chapter:c1", "chapter:c0", "chapter:c2"]);
  assert.equal(viewer.primarySection(0).key, "chapter:c1");
  const entries = viewer.chapterEntries();
  assert.equal(entries.chapters.find(entry => entry.value === "chapter:c1").count, 1);
  assert.equal(entries.chapters.find(entry => entry.value === "chapter:c2").count, 1);
  const catalog = viewer.readerSectionCatalog();
  assert.equal(catalog.find(entry => entry.value === "chapter:c1").count, 1);
  assert.equal(catalog.find(entry => entry.value === "chapter:c2").count, 1);
  // The Story filter selects it for either chapter...
  viewer.state.chapter = "chapter:c2";
  viewer.applyFilters();
  assert.equal(get("result-count").textContent, "1");
  // ... and the Reader scopes it into both chapters, not only its primary.
  viewer.setMode("reader");
  viewer.state.readerChapter = "chapter:c2";
  viewer.applyFilters();
  assert.ok(viewer.state.filtered.includes(0));
});

test("a bare-number slot is missing text in every mode, not dialogue", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a"], { texts: [["原文"], ["0"], [], [], []] }));
  const viewer = sandbox.DialogueFatesr;
  viewer.state.enabled = [true, true, false, false, false];
  viewer.setMode("research");
  viewer.applyFilters();
  const englishCell = get("virtual-window").children[0].children[1].children[1];
  assert.equal(byClass(englishCell, "line-text").textContent, "(no text in this language)");
  viewer.setMode("reader");
  viewer.state.readerLanguage = 1;
  viewer.applyFilters();
  assert.equal(byClass(get("virtual-window").children[0], "reader-primary").textContent, "(no text in this language)");
});

test("a search match spanning a control is marked on both sides", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a"], {
    texts: [["すべてを^50等しく"], [""], [], [], []],
    keys: ["すべてを^50等しく"],
    plainKeys: ["すべてを等しく"]
  }));
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("research");
  viewer.state.enabled = [true, false, false, false, false];
  viewer.state.query = "すべてを等しく";
  viewer.applyFilters();
  const cell = get("virtual-window").children[0].children[1].children[0];
  const marks = [];
  const walk = node => {
    if (node.tagName === "MARK") marks.push(node.textContent);
    for (const child of node.children || []) walk(child);
  };
  walk(cell);
  assert.deepEqual(marks, ["すべてを", "等しく"]);
});

test("a decomposed Hangul query is marked after composition", () => {
  const { sandbox } = createViewer();
  const viewer = sandbox.DialogueFatesr;
  assert.equal(viewer.normalizeWithMap("\u1100\u1161").normalized, "가");
  const parent = sandbox.document.createElement("p");
  viewer.highlight(parent, "\u1100\u1161", "가");
  assert.equal(parent.children[0].tagName, "MARK");
  assert.equal(parent.children[0].textContent, "\u1100\u1161");
});

test("the Reader marks its translation and keeps markers focusable", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a"], {
    texts: [["alpha ^1B原文"], ["alpha beta"], [], [], []],
    keys: ["alpha ^1B原文\nalpha beta"],
    plainKeys: ["alpha 原文\nalpha beta"]
  }));
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("reader");
  viewer.state.readerLanguage = 0;
  viewer.state.query = "alpha";
  viewer.applyFilters();
  const row = get("virtual-window").children[0];
  const primary = byClass(row, "reader-primary");
  const marker = primary.children.find(child => String(child.className || "").includes("text-control"));
  assert.equal(marker.attributes.tabindex, "0");
  byClass(row, "reader-reveal").fire("click");
  const secondary = byClass(byClass(row, "reader-secondary"), "reader-translation-text");
  const marks = (secondary.children || []).filter(child => child.tagName === "MARK");
  assert.equal(marks.length, 1);
  assert.equal(marks[0].textContent, "alpha");
});

test("the Reader translation keeps stored whitespace", () => {
  const css = fs.readFileSync(path.resolve(__dirname, "..", "fatesr.css"), "utf8");
  const rule = css.match(/\.reader-secondary\s*{([^}]*)}/);
  assert.ok(rule);
  for (const declaration of ["white-space: pre-wrap", "overflow-wrap: anywhere"]) {
    assert.ok(rule[1].includes(declaration), declaration);
  }
});

test("neighbor previews are interpreted, enabled-language and grapheme-safe", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  const long = "😀".repeat(120);
  workers[0].fire("message", doneMessage(["a", "b"], { texts: [["^8D鬼事^8E~おにごと~", long], ["", ""], [], [], []] }));
  const viewer = sandbox.DialogueFatesr;
  viewer.state.enabled = [true, false, false, false, false];
  viewer.openDetail(1);
  const neighbors = get("detail-neighbors").children;
  assert.equal(neighbors[0].children[1].textContent, "鬼事");
  const sample = neighbors[1].children[1].textContent;
  assert.ok(sample.endsWith("…"));
  assert.ok([...sample].slice(0, -1).every(character => character === "😀"));
});

test("contents navigation in focus mode re-measures instead of throwing", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a", "b"]));
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("reader");
  viewer.state.readerFocus = true;
  assert.doesNotThrow(() => get("reader-contents").fire("click"));
  assert.equal(viewer.state.readerFocus, false);
});

test("the row gap follows the stylesheet when computed styles exist", () => {
  const { sandbox } = createViewer();
  const viewer = sandbox.DialogueFatesr;
  assert.equal(viewer.rowGap(), 12); // fallback without computed styles
  sandbox.getComputedStyle = () => ({ rowGap: "20px" });
  assert.equal(viewer.rowGap(), 20);
});

test("chapter positions are dataset-scoped and cleared by the reset action", () => {
  const store = storage();
  const { workers, get, sandbox } = createViewer({ storage: store });
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a", "b"]));
  const viewer = sandbox.DialogueFatesr;
  viewer.chapterPositions["chapter:c1"] = "id/1";
  viewer.saveChapterPositions();
  const key = "eigetsu-dialogue-reader-chapters";
  assert.deepEqual(JSON.parse(store.getItem(key)).datasets["fatesr-local@x.bin-1"], { "chapter:c1": "id/1" });
  get("reset-reading-state").fire("click");
  assert.deepEqual(Object.keys(viewer.chapterPositions), []);
  assert.deepEqual(JSON.parse(store.getItem(key)).datasets["fatesr-local@x.bin-1"], {});
});

test("Story shows verified speakers and keeps the group as a fallback", () => {
  const { workers, sandbox } = createViewer();
  sandbox.document.getElementById("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a", "b"], { groupStarts: [7, 7] }));
  const viewer = sandbox.DialogueFatesr;
  const mapping = {
    schemaVersion: 1,
    source: { dialogueGroup: [7], containerBytes: 1, container: "ebc8c781/170b1e1e.bin" },
    associations: [{ kind: "speaker", id: "s1", label: "Iori", rows: [0, 0], status: "verified" }]
  };
  assert.equal(viewer.applyAssociations(viewer.readAssociations(mapping, 1)), true);
  viewer.setMode("story");
  viewer.applyFilters();
  const rows = sandbox.document.getElementById("virtual-window").children;
  assert.equal(byClass(byClass(rows[0], "line-header"), "line-speaker").textContent, "Iori");
  // Without a verified speaker the resource group is kept, never invented.
  assert.equal(byClass(byClass(rows[1], "line-header"), "line-speaker").textContent, "Group 7");
});

test("ruby annotations need no post-layout margins or padding", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a"], { texts: [["^8D蒼穹^8E~あおぞらのはてまでひろがるひかり~……"], [], [], [], []] }));
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("story");
  viewer.applyFilters();
  assert.equal(viewer.reserveAnnotations, undefined);
  assert.equal(viewer.annotationOverhang, undefined);
  let ruby = null;
  const findRuby = node => {
    if (node.tagName === "RUBY" && ruby === null) ruby = node;
    for (const child of node.children || []) findRuby(child);
  };
  findRuby(get("virtual-window"));
  assert.ok(ruby);
  assert.equal(ruby.style.marginInlineStart, undefined);
  assert.equal(ruby.style.marginInlineEnd, undefined);
  const cell = get("virtual-window").children[0].children[1].children[0];
  assert.equal(cell.children[1].style.paddingTop, undefined);
});

test("ruby readings keep trailing and internal spaces and wrapped bases", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  const raw = "^8D蒼^8E~あお ~^8D穹^8E~そら ~\n^8DEvery word here becomes a shield^8E~every　　word　　a　　shield~";
  workers[0].fire("message", doneMessage(["a"], { texts: [[raw], [], [], [], []] }));
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("research");
  viewer.applyFilters();
  const rubies = [];
  const walk = node => {
    if (node.tagName === "RUBY") rubies.push(node);
    for (const child of node.children || []) walk(child);
  };
  walk(get("virtual-window"));
  assert.equal(rubies.length, 3);
  assert.deepEqual(rubies.map(rt => byTag(rt, "rt").textContent), ["あお ", "そら ", "every　　word　　a　　shield"]);
  assert.deepEqual(rubies.map(rubyBase), ["蒼", "穹", "Every word here becomes a shield"]);
  for (const ruby of rubies) assert.equal(ruby.children.length, 2);
  // Raw source stays untouched and recoverable.
  assert.equal(viewer.state.texts[0][0], raw);
});

test("the search timing label covers filtering and rendering", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a"]));
  sandbox.DialogueFatesr.applyFilters();
  assert.match(get("search-time").textContent, /ms filter \+ render$/);
});

test("the local page loads the Reading theme script it offers", () => {
  const html = fs.readFileSync(path.resolve(__dirname, "..", "fatesr.html"), "utf8");
  assert.match(html, /<script src="reading-theme\.js"><\/script>/);
});

test("standalone page resolves every shared semantic token used by fatesr.css in light and dark", () => {
  const html = fs.readFileSync(path.resolve(__dirname, "..", "fatesr.html"), "utf8");
  const fatesr = fs.readFileSync(path.resolve(__dirname, "..", "fatesr.css"), "utf8");
  const styles = fs.readFileSync(path.resolve(__dirname, "..", "styles.css"), "utf8");
  const shared = fs.readFileSync(path.resolve(__dirname, "..", "..", "..", "website/shared/theme/tokens.css"), "utf8");
  // Standalone page must load its own stylesheets, not the shared website tokens.
  assert.match(html, /<link rel="stylesheet" href="styles\.css">/);
  assert.match(html, /<link rel="stylesheet" href="fatesr\.css">/);
  assert.doesNotMatch(html, /shared\/theme\/tokens\.css/);
  const used = [...new Set(fatesr.match(/--eigetsu-[a-z0-9-]+/g) || [])].sort();
  assert.ok(used.length > 0, "fatesr.css uses shared semantic tokens");
  const defined = token => styles.includes(token + ":");
  for (const token of used) {
    assert.ok(defined(token), "standalone styles.css defines " + token);
    assert.ok(shared.includes(token + ":"), "shared design system defines " + token);
  }
  // Guarded so the bridge never overrides the hosted design system.
  assert.match(styles, /:root:not\(\[data-eigetsu-theme\]\)/);
  // Both standalone light and dark themes define the status token overrides.
  assert.match(styles, /:root:not\(\[data-eigetsu-theme\]\)\[data-theme="dark"\]\s*\{[^}]*--eigetsu-status-success-text:/);
  assert.match(styles, /:root:not\(\[data-eigetsu-theme\]\)\[data-theme="dark"\]\s*\{[^}]*--eigetsu-status-danger-text:/);
  // Every token value resolves without referencing an undefined variable.
  const standaloneDefined = new Set([...styles.matchAll(/(--[a-z0-9-]+)\s*:/g)].map(m => m[1]));
  const bridge = styles.slice(styles.indexOf(":root:not([data-eigetsu-theme])"));
  for (const [, value] of bridge.matchAll(/var\((--[a-z0-9-]+)\)/g)) {
    assert.ok(standaloneDefined.has(value), "standalone bridge var " + value + " is defined");
  }
});

// ---- 2026-12-23 control-sequence rendering contract --------------------

test("control presentation CSS is non-lexical and invents no styling", () => {
  const css = fs.readFileSync(path.resolve(__dirname, "..", "fatesr.css"), "utf8");
  const pause = css.match(/\.text-pause\s*\{([^}]*)\}/);
  assert.ok(pause, ".text-pause rule");
  assert.match(pause[1], /display:\s*inline-block/);
  assert.match(pause[1], /width:\s*0/);
  assert.match(css, /\.text-pause-gap\s*\{[^}]*width:\s*\.28em/);
  assert.match(css, /\.text-pause-only\s*\{[^}]*background:/);
  const annotation = css.match(/\.dialogue-annotation\s*\{([^}]*)\}/);
  assert.ok(annotation, ".dialogue-annotation rule");
  for (const invented of ["font-style", "font-weight", "color:", "text-decoration", "background"]) {
    assert.doesNotMatch(annotation[1], new RegExp(invented), invented);
  }
  assert.match(css, /\.text-control-ui\s*\{[^}]*border-style:\s*solid/);
  // Reader's quieter marker style keeps UI-glyph borders and an explicit
  // focus-visible state so keyboard inspection is visible.
  assert.match(css, /:root\[data-mode="reader"\] \.text-control-ui\s*\{[^}]*border-color:/);
  assert.match(css, /:root\[data-mode="reader"\] \.text-control:focus-visible\s*\{[^}]*border-color:/);
  // Accepted ruby CSS remains in place.
  assert.match(css, /\.dialogue-ruby\s*\{[^}]*display:\s*inline-flex/);
});

test("pause boundaries preserve visible text, variants and raw source in every mode", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  const raw = "먼^50후 / ^50가 / We hold^50the line.";
  workers[0].fire("message", doneMessage(["a"], { texts: [[raw], ["same"], [], [], []] }));
  const viewer = sandbox.DialogueFatesr;
  for (const mode of ["research", "story", "reader"]) {
    viewer.setMode(mode);
    viewer.state.enabled = [true, true, true, true, true];
    if (mode === "reader") viewer.state.readerLanguage = 0;
    viewer.applyFilters();
    const row = get("virtual-window").children[0];
    const host = mode === "reader" ? byClass(row, "reader-primary") : byClass(byClass(row, "line-body").children[0], "line-text");
    const got = inspectRendering(host);
    assert.equal(got.text, "먼후 / 가 / We holdthe line.", mode);
    assert.deepEqual(got.pauses, [
      { code: "50", variant: "gap" },
      { code: "50", variant: "zero" },
      { code: "50", variant: "gap" }
    ], mode);
    assert.deepEqual(got.codes, [], mode + ": pause is never a raw chip");
    // Rendering never mutates the stored source.
    assert.equal(viewer.state.texts[0][0], raw, mode);
  }
});

test("annotation spans are neutral, preserve whitespace, and malformed pairs stay markers", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  const raws = ["A^78 two words ^81B", "^78line one\nline two^81", "^78^81", "^78open", "close^81", "^78a^81^78b^81"];
  const expectedText = ["A two words B", "line one\nline two", "", "open", "close", "ab"];
  const expectedAnnotations = [
    [{ code: "78:81", text: " two words " }],
    [{ code: "78:81", text: "line one\nline two" }],
    [], [], [],
    [{ code: "78:81", text: "a" }, { code: "78:81", text: "b" }]
  ];
  const expectedCodes = [[], [], ["^78", "^81"], ["^78"], ["^81"], []];
  workers[0].fire("message", doneMessage(raws, { texts: [raws, ["x", "x", "x", "x", "x", "x"], [], [], []] }));
  const viewer = sandbox.DialogueFatesr;
  for (const mode of ["research", "story", "reader"]) {
    viewer.setMode(mode);
    viewer.state.enabled = [true, true, true, true, true];
    if (mode === "reader") viewer.state.readerLanguage = 0;
    viewer.applyFilters();
    const rows = get("virtual-window").children;
    for (let i = 0; i < raws.length; i++) {
      const row = rows[i];
      const host = mode === "reader" ? byClass(row, "reader-primary") : byClass(byClass(row, "line-body").children[0], "line-text");
      const got = inspectRendering(host);
      assert.equal(got.text, expectedText[i], mode + " row " + i);
      assert.deepEqual(got.annotations, expectedAnnotations[i], mode + " row " + i);
      assert.deepEqual(got.codes, expectedCodes[i], mode + " row " + i + ": malformed pairs remain markers");
    }
  }
});

test("UI glyph markers stay distinct and expose family and grade", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a", "b", "c"], {
    texts: [["Hold the ^A8 to guard", "^83ない！^8C", "^52。"], ["x", "y", "z"], [], [], []]
  }));
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("research");
  viewer.state.enabled = [true, false, false, false, false];
  viewer.applyFilters();
  const rows = get("virtual-window").children;
  const firstText = byClass(byClass(rows[0], "line-body").children[0], "line-text");
  const uiMarker = (firstText.children || []).find(child => String(child.className || "").includes("text-control-ui"));
  assert.ok(uiMarker, "UI glyph marker has its own class");
  assert.equal(uiMarker.textContent, "^A8");
  assert.equal(uiMarker.dataset.presentation, "ui-glyph");
  assert.match(uiMarker.title, /UI glyph/);
  assert.match(uiMarker.title, /identity not verified/);
  assert.equal(uiMarker.attributes.tabindex, "0");
  const wrapperText = byClass(byClass(rows[1], "line-body").children[0], "line-text");
  const wrapperMarkers = (wrapperText.children || []).filter(child => String(child.className || "").includes("text-control"));
  assert.equal(wrapperMarkers.length, 2);
  assert.match(wrapperMarkers[0].title, /wrapper start/);
  assert.match(wrapperMarkers[0].title, /meaning not verified/);
  assert.match(wrapperMarkers[1].title, /wrapper end/);
  const beatText = byClass(byClass(rows[2], "line-body").children[0], "line-text");
  const beat = (beatText.children || []).find(child => String(child.className || "").includes("text-control"));
  assert.equal(beat.textContent, "^52");
  assert.match(beat.title, /speech-beat|pause-class/i);
  assert.match(beat.title, /literal ellipsis not established/i);
  // The detail panel lists every code with its grade and family note.
  viewer.openDetail(0);
  const tech = get("tech-list").children;
  const at = tech.findIndex(child => child.textContent.startsWith("Controls"));
  assert.ok(at >= 0, "controls field exists");
  assert.match(tech[at + 1].textContent, /^\^A8 ×1 — Strongly supported glyph/);
  assert.match(tech[at + 1].textContent, /which button is unknown/);
});

test("copy raw and copy readable stay separate for controls", () => {
  const { workers, sandbox, copied } = createViewer();
  sandbox.document.getElementById("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  const raw = "^78Note^81: We hold^50the line. ^52、 ^83마지막 경계!^8C ^A8";
  workers[0].fire("message", doneMessage(["a"], { texts: [[raw], [""], [], [], []] }));
  const viewer = sandbox.DialogueFatesr;
  assert.equal(viewer.storedRawText(0, 0), raw);
  viewer.copyDetail(0, "raw", 0);
  assert.equal(copied[0], raw, "copied raw equals the exact stored string");
  const readableCopy = viewer.detailText(0, "readable");
  assert.ok(readableCopy.includes("Note: We hold the line. ⟨^52⟩、 ⟨^83⟩마지막 경계!⟨^8C⟩ ⟨^A8⟩"), readableCopy);
  assert.doesNotMatch(readableCopy, /…/, "no ellipsis is invented for ^52");
  assert.notEqual(copied[0], readableCopy);
  // No bare control code remains outside the explicit discrepancy markers.
  assert.doesNotMatch(readableCopy.replace(/⟨\^[0-9A-F]{2}⟩/g, ""), /\^/);
});

test("copy raw returns the exact stored string in all five languages, including placeholders", () => {
  const { workers, sandbox, get, copied } = createViewer();
  sandbox.document.getElementById("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  // Language-major: five arrays, one per language, three stored rows each.
  const stored = [
    ["^8D蒼天の誓い^8E~そうてんのちかい~ ^50と", "", "\t"],
    ["", "  \u00a0  ", "\u3000"],
    ["0", "0", "^50"],
    ["   ", "42", "1"],
    ["\n\t", "", " \n "]
  ];
  workers[0].fire("message", doneMessage(["a", "b", "c"], { texts: stored }));
  const viewer = sandbox.DialogueFatesr;
  viewer.state.enabled = [true, true, true, true, true];
  for (let index = 0; index < stored.length; index++) {
    for (let language = 0; language < 5; language++) {
      const originalStoredString = stored[language][index] || "";
      assert.equal(viewer.storedRawText(index, language), originalStoredString, "storedRawText language " + language + " row " + index);
      copied.length = 0;
      viewer.copyDetail(index, "raw", language);
      assert.equal(copied.length, 1, "one clipboard write");
      const copiedRaw = copied[0];
      assert.equal(copiedRaw, originalStoredString, "copiedRaw === originalStoredString (language " + language + ", row " + index + ")");
      assert.doesNotMatch(copiedRaw, /^(ID:|Event:|ja:|en:|ko:|zh-Hans:|zh-Hant:|\(no text)/);
      assert.ok(!copiedRaw.includes("id/"), "no line ID in raw payload");
    }
  }
  viewer.openDetail(0);
  const detailBody = get("detail-body");
  assert.equal(detailBody.children.length, 5, "one language cell per enabled language; got " + detailBody.children.length + " (languages " + viewer.state.languages.length + ")");
  const buttons = detailBody.children.flatMap(cell => (cell.children || []).filter(child => child && child.dataset && child.dataset.copyLanguage !== undefined));

  assert.equal(buttons.length, 5, "one Copy raw control per language");
  assert.equal(buttons[2].dataset.copyLanguage, "2");
  copied.length = 0;
  buttons[2].fire("click");
  assert.equal(copied[0], stored[2][0], "korean Copy raw button copies its own original string");
});

test("direct clipboard API preserves exact CR, CRLF, LF, whitespace-only and empty raw strings", async () => {
  const { workers, sandbox, copied } = createViewer();
  sandbox.document.getElementById("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  const cases = [" \r\n\t", "\r", "\r\n", "\n", "   ", "\t", "\u3000", "", "line\rbreak\r\nend", " ^50\r\n "];
  workers[0].fire("message", doneMessage(cases, { texts: [cases, cases, cases, cases, cases] }));
  const viewer = sandbox.DialogueFatesr;
  for (let index = 0; index < cases.length; index++) {
    for (let language = 0; language < 5; language++) {
      const originalStoredString = cases[index];
      assert.equal(viewer.storedRawText(index, language), originalStoredString);
      copied.length = 0;
      viewer.copyDetail(index, "raw", language);
      await Promise.resolve();
      assert.equal(copied.length, 1, "one direct clipboard write (row " + index + ", language " + language + ")");
      assert.equal(copied[0], originalStoredString, "direct copiedRaw === originalStoredString (row " + index + ", language " + language + ")");
    }
  }
});

test("textarea fallback never silently normalizes CR/CRLF and reports exact-copy failure honestly", async () => {
  const failing = [];
  const { workers, sandbox, copied, get } = createViewer({
    clipboard: { writeText: async () => { throw new Error("clipboard API blocked"); } },
    execCommand: (doc, out) => () => { out.push(doc.body.children[doc.body.children.length - 1].value); return true; }
  });
  sandbox.document.getElementById("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  const cases = [" \r\n\t", "\r", "\r\n", "\n", "   ", "", "plain text"];
  workers[0].fire("message", doneMessage(cases, { texts: [cases, cases, cases, cases, cases] }));
  const viewer = sandbox.DialogueFatesr;
  for (let index = 0; index < cases.length; index++) {
    copied.length = 0;
    viewer.copyDetail(index, "raw", 0);
    await Promise.resolve();
    await Promise.resolve();
    const originalStoredString = cases[index];
    const hasCR = originalStoredString.includes("\r");
    const toastText = get("toast").textContent;
    if (hasCR) {
      assert.equal(copied.length, 0, "lossy fallback must not claim an exact copy (row " + index + ")");
      assert.match(toastText, /Exact copy unavailable|Clipboard unavailable/, "honest failure reported (row " + index + "): " + toastText);
      failing.push({ index, toastText });
    } else {
      assert.equal(copied.length, 1, "fallback wrote to selected textarea (row " + index + ")");
      assert.equal(copied[0], originalStoredString, "fallback copiedRaw === originalStoredString (row " + index + ")");
      assert.match(toastText, /Raw line copied/, "exact success reported (row " + index + ")");
    }
  }
  assert.equal(failing.length, 3, "CR, CRLF and mixed CRLF cases all refused");
});

test("fallback refuses when execCommand fails and keeps Readable serialization separate", async () => {
  const { workers, sandbox, get } = createViewer({
    clipboard: { writeText: async () => { throw new Error("blocked"); } },
    execCommand: () => false
  });
  sandbox.document.getElementById("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a"], { texts: [["plain text"], [], [], [], []] }));
  const viewer = sandbox.DialogueFatesr;
  viewer.copyDetail(0, "raw", 0);
  await Promise.resolve();
  await Promise.resolve();
  assert.match(get("toast").textContent, /Clipboard unavailable/);
  assert.equal(viewer.detailText(0, "readable"), "ID: id/0\nJapanese · 原文: plain text\nEnglish: ");
  assert.notEqual(viewer.detailText(0, "readable"), viewer.storedRawText(0, 0), "Readable stays separate from Raw");
});

test("search spans annotation, wrapper and pause boundaries and marks both sides", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  const raws = ["A^78annotated^81B", "We are^50a team.", "すべてを^50等しく", "x^83wrap^8C"];
  const keys = raws.map(raw => raw);
  const plainKeys = raws.map(raw => sandbox.DialogueTextFormat.searchKey([raw]));
  workers[0].fire("message", doneMessage(["a", "b", "c", "d"], {
    texts: [raws, ["", "", "", ""], [], [], []], keys, plainKeys
  }));
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("research");
  viewer.state.enabled = [true, false, false, false, false];
  const marksFor = query => {
    viewer.state.query = query;
    viewer.applyFilters();
    const cell = get("virtual-window").children[0].children[1].children[0];
    const marks = [];
    const walk = node => {
      if (node.tagName === "MARK") marks.push(node.textContent);
      for (const child of node.children || []) walk(child);
    };
    walk(cell);
    return { count: get("result-count").textContent, marks };
  };
  assert.deepEqual(marksFor("AannotatedB"), { count: "1", marks: ["A", "annotated", "B"] });
  assert.deepEqual(marksFor("We are a team"), { count: "1", marks: ["We are", "a team"] });
  assert.deepEqual(marksFor("すべてを等しく"), { count: "1", marks: ["すべてを", "等しく"] });
  assert.deepEqual(marksFor("xwrap"), { count: "1", marks: ["x", "wrap"] });
  // A raw code query still finds the stored source key.
  viewer.state.query = "^83";
  viewer.applyFilters();
  assert.equal(get("result-count").textContent, "1");
});

test("mode switching preserves the shared control interpretation and Research Raw exactness", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  const raw = "^78Note^81 We are^50a team. ^83止まれ！^8C";
  workers[0].fire("message", doneMessage(["a"], { texts: [[raw], [""], [], [], []] }));
  const viewer = sandbox.DialogueFatesr;
  const signature = () => {
    viewer.state.enabled = [true, false, false, false, false];
    viewer.applyFilters();
    const row = get("virtual-window").children[0];
    const host = viewer.state.mode === "reader" ? byClass(row, "reader-primary") : byClass(byClass(row, "line-body").children[0], "line-text");
    return inspectRendering(host);
  };
  viewer.setMode("story");
  const story = signature();
  viewer.setMode("research");
  const research = signature();
  assert.deepEqual(research, story);
  // Research Raw shows the exact stored string, without interpretation.
  get("text-view-raw").fire("click");
  const rawCell = byClass(byClass(get("virtual-window").children[0], "line-body").children[0], "line-text");
  assert.equal(rawCell.textContent, raw);
  // Story and Reader ignore the Research-only Raw toggle and keep the same
  // interpretation.
  viewer.setMode("story");
  assert.deepEqual(signature(), story);
  viewer.setMode("reader");
  viewer.state.readerLanguage = 0;
  assert.deepEqual(signature(), story);
  // Returning to Research Rendered applies the same interpretation again.
  viewer.setMode("research");
  get("text-view-rendered").fire("click");
  assert.deepEqual(signature(), story);
  assert.equal(viewer.state.texts[0][0], raw);
});

// ---- Issue #162: evidence-backed source nameplate labels -----------------
// All nameplate strings below are synthetic NP tokens; no game names are used.
function npColumn(values) {
  const column = new Array(262).fill("");
  for (const [slot, value] of Object.entries(values)) column[Number(slot)] = value;
  return column;
}
function syntheticNameplateTable() {
  const rows = {
    1: ["NP JA One", "NP EN One", "NP KO One", "NP HS One", "NP HT One"],
    10: ["NP JA Ten", "NP EN Ten", "NP KO Ten", "NP HS Ten", "NP HT Ten"],
    50: ["NP JA Crowd", "NP EN Crowd", "NP KO Crowd", "NP HS Crowd", "NP HT Crowd"],
    260: ["NP JA Guide", "NP EN Guide", "NP KO Guide", "NP HS Guide", "NP HT Guide"],
    261: ["NP JA Elder", "NP EN Elder", "NP KO Elder", "NP HS Elder", "NP HT Elder"]
  };
  return {
    profileId: "synthetic-profile", start: 21247, slots: 751,
    tableIndices: [21247, 21248, 21249, 21250, 21251],
    languages: ["ja", "en", "ko", "zh-Hans", "zh-Hant"],
    strings: [0, 1, 2, 3, 4].map(language => {
      const column = npColumn({});
      for (const [slot, labels] of Object.entries(rows)) column[Number(slot)] = labels[language];
      return column;
    })
  };
}
function syntheticNameplateStates() {
  return [
    { code: "ok", slot: 260, word3: 5964036, event: "TEV00_00_000", family: "TEV" },
    { code: "ok", slot: 1, word3: 65537, event: "TEV00_01_000", family: "TEV" },
    { code: "ok", slot: 50, word3: 50, event: "TEV00_01_002", family: "TEV" },
    { code: "ambiguous-slot", slot: 0, word3: 0, event: "TEV00_01_003", family: "TEV" },
    { code: "out-of-range", slot: 999, word3: 999, event: "TEV00_01_004", family: "TEV" }
  ];
}
function fireNameplateDone(workers) {
  const message = doneMessage(
    ["l0", "l1", "l2", "l3", "l4"],
    {
      groupStarts: [20077, 20077, 20077, 20077, 20077],
      lineNumbers: [0, 2, 4, 5, 6],
      eventIds: ["TEV00_00_000", "TEV00_01_000", "TEV00_01_002", "TEV00_01_003", "TEV00_01_004"],
      texts: [
        ["JA guide", "JA one", "JA crowd", "JA zero", "JA oor"],
        ["EN guide", "EN one", "EN crowd", "EN zero", "EN oor"],
        [], [], []
      ]
    }
  );
  message.data.nameplates = syntheticNameplateStates();
  message.data.nameplateTable = syntheticNameplateTable();
  message.data.nameplateInfo = { available: true, reason: null, profileId: "synthetic-profile", groupStart: 20077, stats: {}, evidence: [] };
  workers[0].fire("message", message);
}

test("Research shows nameplate chips, keeps the group fallback and never calls it speaker", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  fireNameplateDone(workers);
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("research");
  viewer.applyFilters();
  const rows = get("virtual-window").children;
  assert.equal(rows.length, 5);

  const header0 = byClass(rows[0], "line-header");
  const chip0 = byClass(header0, "line-nameplate");
  assert.ok(chip0, "first row gets a nameplate chip");
  assert.equal(byClass(chip0, "nameplate-kind").textContent, "nameplate");
  assert.equal(byClass(chip0, "nameplate-name").textContent, "NP EN Guide");
  assert.equal(byClass(header0, "line-speaker").textContent, "Group 20077", "the neutral group fallback stays");
  assert.match(chip0.title, /name table 21248, slot 260/);
  assert.equal(chip0.attributes["data-nameplate-slot"], "260");

  const chip1 = byClass(byClass(rows[1], "line-header"), "line-nameplate");
  assert.equal(byClass(chip1, "nameplate-name").textContent, "NP EN One");
  const chip2 = byClass(byClass(rows[2], "line-header"), "line-nameplate");
  assert.equal(byClass(chip2, "nameplate-name").textContent, "NP EN Crowd", "collective labels are valid");

  // Ambiguous and out-of-range rows fail closed with no chip.
  assert.equal(byClass(byClass(rows[3], "line-header"), "line-nameplate"), undefined);
  assert.equal(byClass(byClass(rows[4], "line-header"), "line-nameplate"), undefined);

  // The nameplate channel never populates the verified speaker association.
  assert.equal(viewer.verifiedSpeakers(0).length, 0);
  assert.equal(viewer.verifiedSpeakers(2).length, 0);
});

test("Reader shows the primary-language nameplate and updates on language change", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  fireNameplateDone(workers);
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("reader");
  viewer.applyFilters();

  let rows = get("virtual-window").children;
  const plate0 = byClass(rows[0], "reader-nameplate");
  assert.ok(plate0);
  assert.equal(byClass(plate0, "nameplate-eyebrow").textContent, "Nameplate");
  assert.equal(byClass(plate0, "nameplate-name").textContent, "NP EN Guide");
  assert.equal(byClass(rows[0], "reader-speaker"), undefined, "nameplate is not the speaker line");
  assert.equal(byClass(rows[3], "reader-nameplate"), undefined);
  assert.equal(byClass(rows[4], "reader-nameplate"), undefined);

  // Switching the Reader primary language re-resolves the aligned name column.
  viewer.state.readerLanguage = 0;
  viewer.applyFilters();
  rows = get("virtual-window").children;
  const japanese = byClass(rows[0], "reader-nameplate");
  assert.ok(japanese.className.split(/\s+/).includes("ja"));
  assert.equal(byClass(japanese, "nameplate-name").textContent, "NP JA Guide");
  assert.equal(byClass(byClass(rows[1], "reader-nameplate"), "nameplate-name").textContent, "NP JA One");
  assert.equal(byClass(byClass(rows[2], "reader-nameplate"), "nameplate-name").textContent, "NP JA Crowd");
});

test("detail dialog shows nameplate provenance and fail-closed reasons", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  fireNameplateDone(workers);
  const viewer = sandbox.DialogueFatesr;

  viewer.openDetail(0);
  let tech = textOf(get("tech-list"));
  assert.match(tech, /Source nameplate/);
  assert.match(tech, /NP EN Guide/);
  assert.match(tech, /Nameplate · all languages/);
  assert.match(tech, /21247\D+21251/);
  assert.match(tech, /TEV00_00_000/);
  assert.match(tech, /not a canonical audible speaker/);

  viewer.openDetail(3);
  tech = textOf(get("tech-list"));
  assert.match(tech, /Not shown/);
  assert.match(tech, /ambiguous slot 0/);

  viewer.openDetail(4);
  tech = textOf(get("tech-list"));
  assert.match(tech, /outside the 751 name-table slots/);
});

test("payloads without nameplate data render no nameplate and helpers stay empty", () => {
  const { workers, get, sandbox } = createViewer();
  get("file-input").fire("change", { target: { files: [{ name: "x.bin", size: 1 }] } });
  workers[0].fire("message", doneMessage(["a"]));
  const viewer = sandbox.DialogueFatesr;
  assert.equal(viewer.nameplateRowAt(0), null);
  assert.equal(viewer.nameplateLabelAt(0, 1), "");
  assert.equal(viewer.nameplateDetailFields(0).length, 0);
  viewer.setMode("research");
  viewer.applyFilters();
  const header = byClass(get("virtual-window").children[0], "line-header");
  assert.equal(byClass(header, "line-nameplate"), undefined);
  assert.equal(byClass(header, "line-speaker").textContent, "Group 0");
});
