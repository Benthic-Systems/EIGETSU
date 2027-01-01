const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { createHash, webcrypto } = require("node:crypto");

// Minimal DOM stand-in (same shape as fatesr-hosted.test.cjs) so the real
// fatesr.js and hosted-client.js sources run in a VM.
function stubElement() {
  const listeners = {};
  return {
    textContent: "", hidden: false, checked: false, dataset: {}, attributes: {},
    style: {}, scrollTop: 0, clientHeight: 0, offsetHeight: 0, children: [], value: "",
    classList: {
      set: new Set(),
      add(name) { this.set.add(name); },
      remove(name) { this.set.delete(name); },
      toggle(name, force) { if (force === undefined ? !this.set.has(name) : force) this.set.add(name); else this.set.delete(name); },
      contains(name) { return this.set.has(name); }
    },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    fire(type, event) { for (const fn of listeners[type] || []) fn(event || {}); },
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren(...nodes) { this.children = nodes.flatMap(node => (node && node.isFragment ? node.children : [node])); },
    setAttribute(name, value) { this.attributes[name] = value; },
    closest() { return null; }, remove() {}, select() {}
  };
}

// Invented fixture: two verified chapters of two lines each. Every string is
// synthetic; no game, artist or publication data is referenced anywhere.
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const jsonl = records => records.map(record => JSON.stringify(record)).join("\n") + "\n";
const records = [
  { id: "fixture/1000/0000", group: 1000, line: 0, event: "SYN01_00_010", text: { ja: "合成甲一", en: "First line of the alpha group" }, meta: { chapter: { id: "ca", label: "Alpha Chapter", status: "verified" } } },
  { id: "fixture/1000/0001", group: 1000, line: 1, event: "SYN01_00_020", text: { ja: "合成甲二", en: "Second line with unique token zephyr" }, meta: { chapter: { id: "ca", label: "Alpha Chapter", status: "verified" } } },
  { id: "fixture/1000/0002", group: 1000, line: 2, event: "SYN02_00_010", text: { ja: "合成乙一", en: "Gamma line in the beta group" }, meta: { chapter: { id: "cb", label: "Beta Chapter", status: "verified" } } },
  { id: "fixture/1000/0003", group: 1000, line: 3, event: "SYN02_00_020", text: { ja: "合成乙二", en: "Delta line in the beta group" }, meta: { chapter: { id: "cb", label: "Beta Chapter", status: "verified" } } }
];
const shardBytes = Buffer.from(jsonl(records), "utf8");
const manifest = {
  schema: "eigetsu-dialogue/1", dataset: "fixture", version: "0.1.0",
  generated: "2027-01-01T00:00:00.000Z", languages: ["ja", "en"],
  counts: { lines: 4, shards: 1, withEvent: 4 },
  shards: [{ name: "0000.jsonl", path: "shards/0000.jsonl", bytes: shardBytes.length, sha256: sha256(shardBytes), lines: 4, firstId: "fixture/1000/0000", lastId: "fixture/1000/0003", firstGroup: 1000, lastGroup: 1000 }],
  source: { product: "Representative fixture", kind: "synthetic" }
};

function response(body) {
  const raw = Buffer.isBuffer(body) || body instanceof Uint8Array;
  const bytes = raw ? Buffer.from(body) : Buffer.from(typeof body === "string" ? body : JSON.stringify(body), "utf8");
  return {
    ok: true, status: 200,
    async json() { return JSON.parse(bytes.toString("utf8")); },
    async arrayBuffer() { return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength); }
  };
}

function createClock() {
  let now = 0;
  let nextId = 0;
  const timers = new Map();
  return {
    setTimeout(callback, delay) {
      const id = ++nextId;
      timers.set(id, { callback, due: now + delay });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    advance(ms) {
      const end = now + ms;
      for (;;) {
        const next = Array.from(timers).sort((a, b) => a[1].due - b[1].due)[0];
        if (!next || next[1].due > end) break;
        const [id, { callback, due }] = next;
        now = due;
        timers.delete(id);
        callback();
      }
      now = end;
    }
  };
}

function createViewer() {
  const elements = new Map();
  const get = id => {
    if (!elements.has(id)) {
      const element = stubElement();
      element.focus = () => { document.activeElement = element; };
      elements.set(id, element);
    }
    return elements.get(id);
  };
  const clock = createClock();
  const document = {
    getElementById: get,
    createElement: () => stubElement(),
    createElementNS: (_, tag) => document.createElement(tag),
    createTextNode: text => ({ text }),
    createDocumentFragment: () => { const fragment = stubElement(); fragment.isFragment = true; return fragment; },
    querySelectorAll: () => [],
    body: stubElement(),
    documentElement: stubElement()
  };
  const sandbox = {
    document, console, URL, TextDecoder, TextEncoder, crypto: webcrypto,
    navigator: { clipboard: { writeText: async () => {} } },
    performance: { now: () => 0 },
    setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout,
    setInterval: () => 0, clearInterval: () => {}, requestAnimationFrame: () => 0,
    window: { addEventListener() {} },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    fetch: async url => {
      if (url.endsWith("/v1/manifest")) return response(manifest);
      if (url.includes("/shards/0000.jsonl")) return response(shardBytes);
      return { ok: false, status: 404 };
    }
  };
  vm.createContext(sandbox);
  for (const file of ["hosted-client.js", "reading-state.js", "fatesr.js"]) {
    vm.runInContext(fs.readFileSync(path.resolve(__dirname, "..", file), "utf8"), sandbox, { filename: file });
  }
  let filterRuns = 0;
  Object.defineProperty(get("search-time"), "textContent", { set() { filterRuns++; } });
  return { sandbox, get, clock, filterRuns: () => filterRuns };
}

async function loadViewer() {
  const viewer = createViewer();
  viewer.get("hosted-base").value = "https://api.example";
  await viewer.sandbox.DialogueFatesr.loadHosted();
  return viewer;
}
// The Research and Reader search boxes share one debounce timer, and
// flushPendingSearch commits a pending search before the mode changes. This
// suite pins that guarantee on the Reader side too: typing in the Reader
// search box and switching modes inside the 120 ms window must commit the
// query into the Reader session - never silently drop it.

test("a pending Reader search is committed when the mode changes inside the debounce window", async () => {
  const { sandbox, get } = await loadViewer();
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("reader");
  // Reader opens scoped to the first verified chapter: the two Alpha lines.
  // (Array.from keeps the comparison realm-safe: filtered comes from the VM.)
  assert.deepEqual(Array.from(viewer.state.filtered), [0, 1]);
  const readerSearch = get("reader-search-input");
  readerSearch.value = "zephyr";
  readerSearch.fire("input", { target: readerSearch });
  // The 120 ms debounce is still pending; leave Reader before it fires.
  viewer.setMode("research");
  // Research keeps its own session: the Reader query must not leak into it.
  assert.equal(viewer.state.query, "");
  assert.equal(viewer.state.filtered.length, 4);
  // Back in Reader the typed query survives: committed, not silently lost.
  viewer.setMode("reader");
  assert.equal(viewer.state.query, "zephyr");
  assert.equal(readerSearch.value, "zephyr");
  assert.deepEqual(Array.from(viewer.state.filtered), [1]);
  assert.equal(get("result-count").textContent, "1");
  assert.equal(get("reader-search-status").textContent, "1 matching line");
});

test("the same debounce already commits a pending Research search (control)", async () => {
  const { sandbox, get } = await loadViewer();
  const viewer = sandbox.DialogueFatesr;
  assert.equal(viewer.state.mode, "research");
  const search = get("search");
  search.value = "zephyr";
  search.fire("input", { target: search });
  viewer.setMode("reader");
  // Reader starts from its own neutral session, not the Research query.
  assert.equal(viewer.state.query, "");
  assert.deepEqual(Array.from(viewer.state.filtered), [0, 1]);
  viewer.setMode("research");
  assert.equal(viewer.state.query, "zephyr");
  assert.equal(search.value, "zephyr");
  assert.deepEqual(Array.from(viewer.state.filtered), [1]);
});

test("a whitespace-only pending Reader query commits as typed and still matches like an empty query", async () => {
  const { sandbox, get } = await loadViewer();
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("reader");
  const readerSearch = get("reader-search-input");
  readerSearch.value = "   ";
  readerSearch.fire("input", { target: readerSearch });
  viewer.setMode("research");
  viewer.setMode("reader");
  // The raw text is preserved verbatim; the search normaliser treats it as
  // empty, so the whole scoped chapter stays visible.
  assert.equal(viewer.state.query, "   ");
  assert.equal(readerSearch.value, "   ");
  assert.deepEqual(Array.from(viewer.state.filtered), [0, 1]);
  assert.equal(get("reader-search-status").textContent, "2 matching lines");
});

function typeSearch(box, value) {
  box.focus();
  box.value = value;
  box.fire("input", { target: box });
}

test("a Reader edit survives a chapter render after blur and stays out of Story and Research", async () => {
  const { sandbox, get, clock } = await loadViewer();
  const viewer = sandbox.DialogueFatesr;
  typeSearch(get("search"), "zephyr");
  get("mode-tab-reader").focus();
  get("mode-tab-reader").fire("click");
  const readerSearch = get("reader-search-input");
  typeSearch(readerSearch, "delta");
  clock.advance(60);
  typeSearch(readerSearch, "gamma");
  const nextChapter = get("reader-next-chapter");
  nextChapter.focus();
  nextChapter.fire("click");
  assert.deepEqual(Array.from(viewer.state.filtered), [2, 3]);
  const draft = readerSearch.value;
  const storyTab = get("mode-tab-story");
  storyTab.focus();
  storyTab.fire("click");
  const search = get("search");
  search.value = "delta";
  search.fire("input", { target: search });
  clock.advance(120);
  assert.equal(viewer.state.query, "");
  assert.equal(get("reader-search-status").textContent, "");
  get("mode-tab-research").fire("click");
  assert.equal(viewer.state.query, "zephyr");
  assert.deepEqual(Array.from(viewer.state.filtered), [1]);
  get("mode-tab-reader").fire("click");
  assert.equal(viewer.state.query, "gamma");
  assert.equal(draft, "gamma");
  assert.equal(readerSearch.value, "gamma");
  assert.deepEqual(Array.from(viewer.state.filtered), [2]);
});

for (const [mode, boxId] of [["research", "search"], ["reader", "reader-search-input"]]) {
  test(`a settled ${mode} search does not refilter on leaving its mode`, async () => {
    const { sandbox, get, clock, filterRuns } = await loadViewer();
    const viewer = sandbox.DialogueFatesr;
    viewer.setMode(mode);
    const before = filterRuns();
    typeSearch(get(boxId), "first");
    clock.advance(60);
    typeSearch(get(boxId), "zephyr");
    clock.advance(119);
    assert.equal(viewer.state.query, "");
    assert.equal(filterRuns() - before, 0);
    clock.advance(1);
    assert.equal(viewer.state.query, "zephyr");
    assert.equal(filterRuns() - before, 1);
    get("mode-tab-story").focus();
    get("mode-tab-story").fire("click");
    assert.equal(viewer.state.query, "");
    assert.equal(filterRuns() - before, 2, "one search pass and one mode-entry pass");
  });
}

test("Reader Clear cancels the draft, restores focus and leaves no search to flush", async () => {
  const { sandbox, get, clock, filterRuns } = await loadViewer();
  const viewer = sandbox.DialogueFatesr;
  viewer.setMode("reader");
  const readerSearch = get("reader-search-input");
  typeSearch(readerSearch, "zephyr");
  const clear = get("reader-search-clear");
  clear.focus();
  clear.fire("click");
  assert.equal(sandbox.document.activeElement, readerSearch);
  assert.equal(readerSearch.value, "");
  assert.deepEqual(Array.from(viewer.state.filtered), [0, 1]);
  assert.equal(get("reader-search-status").textContent, "2 matching lines");
  const afterClear = filterRuns();
  get("mode-tab-research").focus();
  get("mode-tab-research").fire("click");
  clock.advance(120);
  assert.equal(viewer.state.query, "");
  assert.deepEqual(Array.from(viewer.state.filtered), [0, 1, 2, 3]);
  assert.equal(filterRuns() - afterClear, 1, "only mode entry refilters after Clear");

  typeSearch(get("search"), "delta");
  clear.fire("click");
  clock.advance(120);
  assert.equal(viewer.state.query, "delta", "Reader Clear cannot cancel a Research edit");
});

test("process read scope grants the worktree and denies an outside synthetic path", {
  skip: process.permission ? false : "Node filesystem permissions are inactive"
}, () => {
  const worktree = path.resolve(__dirname, "..", "..", "..");
  const outside = path.resolve(worktree, "..", "reader-search-synthetic-scope-probe.txt");
  // Permission queries check the configured boundary without touching either file.
  assert.equal(process.permission.has("fs.read", __filename), true);
  assert.equal(process.permission.has("fs.read"), false);
  assert.equal(process.permission.has("fs.read", outside), false);
});
