const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { createHash, webcrypto } = require("node:crypto");

// Minimal DOM stand-in (same shape as fatesr-viewer.test.cjs) so the real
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

const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const jsonl = records => records.map(record => JSON.stringify(record)).join("\n") + "\n";
const records = [
  { id: "fixture/1000/0000", group: 1000, line: 0, event: "SYN00_00_000", text: { ja: "合成一", en: "Synthetic one" }, meta: { chapter: { id: "c1", label: "Fixture Chapter", status: "verified" }, speaker: { id: "s1", label: "Maybe Saber", status: "hypothesis" } } },
  { id: "fixture/1000/0001", group: 1000, line: 1, event: null, text: { ja: "合成二", en: "Synthetic two" }, meta: { chapter: { id: "c2", status: "strongly-supported" } } }
];
const shardBytes = Buffer.from(jsonl(records), "utf8");
const manifest = {
  schema: "eigetsu-dialogue/1", dataset: "fixture", version: "0.1.0",
  generated: "2026-12-22T00:00:00.000Z", languages: ["ja", "en"],
  counts: { lines: 2, shards: 1, withEvent: 1 },
  shards: [{ name: "0000.jsonl", path: "shards/0000.jsonl", bytes: shardBytes.length, sha256: sha256(shardBytes), lines: 2, firstId: "fixture/1000/0000", lastId: "fixture/1000/0001", firstGroup: 1000, lastGroup: 1000 }],
  source: { product: "Representative fixture", kind: "synthetic" }
};

function manifestFor(options) {
  const served = JSON.parse(JSON.stringify(manifest));
  if (options.containers) served.containers = options.containers;
  if (options.mapping) {
    const bytes = Buffer.from(JSON.stringify(options.mapping), "utf8");
    served.mappings = [{ kind: "chapter", path: "mappings/chapter.json", sha256: sha256(bytes), bytes: bytes.length }];
  }
  return served;
}

function response(body) {
  const raw = Buffer.isBuffer(body) || body instanceof Uint8Array;
  const bytes = raw ? Buffer.from(body) : Buffer.from(typeof body === "string" ? body : JSON.stringify(body), "utf8");
  return {
    ok: true, status: 200,
    async json() { return JSON.parse(bytes.toString("utf8")); },
    async arrayBuffer() { return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength); }
  };
}

function createViewer(options = {}) {
  const elements = new Map();
  const get = id => { if (!elements.has(id)) elements.set(id, stubElement()); return elements.get(id); };
  const calls = [];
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
    ...(options.storage ? { localStorage: options.storage } : {}),
    navigator: { clipboard: { writeText: async () => {} } },
    ...(options.location ? { location: options.location } : {}),
    ...(options.history ? { history: options.history } : {}),
    performance: { now: () => 0 },
    setTimeout: (fn, ms) => { const timer = setTimeout(fn, ms); if (timer.unref) timer.unref(); return timer; },
    clearTimeout, setInterval: () => 0, clearInterval: () => {}, requestAnimationFrame: () => 0,
    window: { addEventListener() {} },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    fetch: async (url, init) => {
      calls.push({ url, init });
      if (options.fail) return { ok: false, status: 500 };
      if (url.endsWith("/v1/manifest")) return response(manifestFor(options));
      if (url.includes("/shards/0000.jsonl")) return response(shardBytes);
      if (options.mapping && url.endsWith("/mappings/chapter.json")) return response(options.mapping);
      return { ok: false, status: 404 };
    }
  };
  vm.createContext(sandbox);
  for (const file of ["hosted-client.js", "reading-state.js", "fatesr.js"]) {
    vm.runInContext(fs.readFileSync(path.resolve(__dirname, "..", file), "utf8"), sandbox, { filename: file });
  }
  return { sandbox, get, calls };
}

test("hosted mode loads through the real viewer and keeps all features working", async () => {
  const { sandbox, get, calls } = createViewer();
  const viewer = sandbox.DialogueFatesr;
  get("hosted-base").value = "https://api.example";
  await viewer.loadHosted();
  assert.match(get("hosted-status").textContent, /Hosted dataset loaded · fixture 0.1.0/);
  assert.equal(get("result-count").textContent, "2");
  assert.equal(viewer.state.texts[0][0], "合成一");
  assert.deepEqual(Array.from(viewer.state.languages), ["ja", "en", "ko", "zh-Hans", "zh-Hant"]);
  assert.ok(calls.every(call => call.init.method === "GET" && call.init.credentials === "omit"));
  // Verified chapter is navigable; the candidate is listed but not a chapter option.
  const options = get("chapter-filter").children.flatMap(child => (child.children.length ? child.children : [child])).map(option => option.textContent);
  assert.ok(options.includes("Fixture Chapter"));
  assert.ok(options.includes("c2 (candidate)"));
  assert.ok(!options.some(text => /Maybe Saber/.test(text)));
  // Search and language coverage still work over the hosted lines.
  viewer.state.query = "synthetic two";
  viewer.applyFilters();
  assert.equal(get("result-count").textContent, "1");
  viewer.state.query = "";
  viewer.applyFilters();
  // Technical inspection shows the dataset and the marked association statuses.
  viewer.openDetail(0);
  const detail = get("tech-list").children.map(node => node.textContent);
  assert.ok(detail.includes("fixture 0.1.0"));
  assert.ok(detail.includes("eigetsu-dialogue/1"));
  assert.ok(detail.some(text => /hypothesis/.test(text)));
});

test("Reader search scopes results to the current section and exposes clear and empty states", async () => {
  const { sandbox, get } = createViewer();
  const viewer = sandbox.DialogueFatesr;
  get("hosted-base").value = "https://api.example";
  await viewer.loadHosted();
  viewer.setMode("reader");
  viewer.state.readerChapter = viewer.readerChapterEntries()[0].value;
  viewer.applyFilters();
  const visibleLine = viewer.state.filtered[0];
  viewer.state.query = viewer.state.texts[1][visibleLine];
  viewer.applyFilters();
  assert.equal(viewer.state.filtered.length, 1);
  assert.equal(get("reader-search-status").textContent, "1 matching line");
  viewer.state.query = "no-synthetic-line-987654";
  viewer.applyFilters();
  assert.equal(viewer.state.filtered.length, 0);
  assert.match(get("reader-search-status").textContent, /No matching lines/);
  viewer.state.query = "";
  viewer.applyFilters();
  assert.ok(viewer.state.filtered.length > 0);
  assert.match(get("reader-search-status").textContent, /matching lines?$/);
});

test("a container-bound mapping takes precedence over inline metadata", async () => {
  const mapping = {
    schemaVersion: 1,
    source: { dialogueGroup: [1000], containerBytes: 4242, container: "fixture.bin" },
    associations: [{ kind: "chapter", id: "m1", label: "Mapped Chapter", rows: [0, 1], status: "verified" }]
  };
  const { sandbox, get } = createViewer({ containers: [{ id: "fixture.bin", bytes: 4242 }], mapping });
  get("hosted-base").value = "https://api.example";
  await sandbox.DialogueFatesr.loadHosted();
  const options = get("chapter-filter").children.flatMap(child => (child.children.length ? child.children : [child])).map(option => option.textContent);
  assert.ok(options.includes("Mapped Chapter"));
  assert.ok(!options.includes("Fixture Chapter"));
  // A mapping for another container is rejected and inline meta is used.
  const other = createViewer({ containers: [{ id: "fixture.bin", bytes: 1 }], mapping });
  other.get("hosted-base").value = "https://api.example";
  await other.sandbox.DialogueFatesr.loadHosted();
  const fallback = other.get("chapter-filter").children.flatMap(child => (child.children.length ? child.children : [child])).map(option => option.textContent);
  assert.ok(fallback.includes("Fixture Chapter"));
});

function storage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: key => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: key => data.delete(key)
  };
}

test("reading state restores the chapter and saves the opened line", async () => {
  const store = storage({
    "eigetsu-reader-state/fixture@0.1.0": JSON.stringify({
      schema: "eigetsu-reader-state/1",
      dataset: { name: "fixture", version: "0.1.0" },
      mode: "research",
      lineId: "fixture/1000/0000",
      sceneId: null,
      filters: { query: "", chapter: "chapter:c1", coverage: "", languages: ["ja", "en"] },
      progress: { lineId: "fixture/1000/0000", percent: 0, updated: "2026-12-22T00:00:00.000Z" }
    })
  });
  const { sandbox, get } = createViewer({ storage: store });
  get("hosted-base").value = "https://api.example";
  await sandbox.DialogueFatesr.loadHosted();
  assert.equal(sandbox.DialogueFatesr.state.chapter, "chapter:c1");
  assert.equal(get("result-count").textContent, "1");
  sandbox.DialogueFatesr.openDetail(0);
  const saved = JSON.parse(store.getItem("eigetsu-reader-state/fixture@0.1.0"));
  assert.equal(saved.lineId, "fixture/1000/0000");
  assert.equal(saved.mode, "research");
  assert.equal(saved.schema, "eigetsu-reader-state/1");
});

test("a stable Reader URL opens its synthetic record despite stale saved filters", async () => {
  const location = { href: "https://example.test/dialogue/#reader/line/fixture%2F1000%2F0001", hash: "#reader/line/fixture%2F1000%2F0001" };
  const history = { replaceState(_state, _title, href) { const url = new URL(href); location.href = url.href; location.hash = url.hash; } };
  const store = storage({
    "eigetsu-reader-state/fixture@0.1.0": JSON.stringify({
      schema: "eigetsu-reader-state/1", dataset: { name: "fixture", version: "0.1.0" }, mode: "research",
      lineId: "fixture/1000/0000", sceneId: null,
      filters: { query: "never matches", chapter: "chapter:c1", coverage: "", languages: ["ja", "en"] }, progress: null
    })
  });
  const { sandbox, get } = createViewer({ storage: store, location, history });
  get("hosted-base").value = "https://api.example";
  await sandbox.DialogueFatesr.loadHosted();
  assert.equal(sandbox.DialogueFatesr.state.mode, "reader");
  assert.equal(sandbox.DialogueFatesr.state.lastLineId, "fixture/1000/0001");
  assert.equal(sandbox.DialogueFatesr.state.readerChapter, "chapter:c2");
  assert.equal(get("result-count").textContent, "1");
  assert.equal(location.hash, "#reader/line/fixture%2F1000%2F0001");
});

test("a stable section URL resolves the first line carrying that association", async () => {
  const location = { href: "https://example.test/dialogue/#reader/section/chapter%3Ac1", hash: "#reader/section/chapter%3Ac1" };
  const history = { replaceState(_state, _title, href) { const url = new URL(href); location.href = url.href; location.hash = url.hash; } };
  const { sandbox, get } = createViewer({ location, history });
  get("hosted-base").value = "https://api.example";
  await sandbox.DialogueFatesr.loadHosted();
  assert.equal(sandbox.DialogueFatesr.state.mode, "reader");
  assert.equal(sandbox.DialogueFatesr.state.lastLineId, "fixture/1000/0000");
  assert.equal(sandbox.DialogueFatesr.state.readerChapter, "chapter:c1");
  assert.equal(get("result-count").textContent, "1");
  assert.equal(location.hash, "#reader/line/fixture%2F1000%2F0000");
});

test("a missing Reader target fails visibly without restoring or guessing another saved line", async () => {
  const location = { href: "https://example.test/dialogue/#reader/line/fixture%2F404%2F0000", hash: "#reader/line/fixture%2F404%2F0000" };
  const history = { replaceState(_state, _title, href) { const url = new URL(href); location.href = url.href; location.hash = url.hash; } };
  const store = storage({
    "eigetsu-reader-state/fixture@0.1.0": JSON.stringify({
      schema: "eigetsu-reader-state/1", dataset: { name: "fixture", version: "0.1.0" }, mode: "reader",
      lineId: "fixture/1000/0001", sceneId: null, filters: { query: "", chapter: "", coverage: "", languages: ["ja", "en"] },
      progress: { lineId: "fixture/1000/0001", percent: 0.5, updated: "2026-12-22T00:00:00.000Z" }
    })
  });
  const { sandbox, get } = createViewer({ storage: store, location, history });
  get("hosted-base").value = "https://api.example";
  await sandbox.DialogueFatesr.loadHosted();
  assert.equal(sandbox.DialogueFatesr.state.mode, "research");
  assert.equal(sandbox.DialogueFatesr.state.lastLineId, null);
  assert.equal(location.hash, "#reader/line/fixture%2F404%2F0000");
  assert.match(get("toast").textContent, /not present in the loaded dataset.*No record was selected/);
  assert.equal(JSON.parse(store.getItem("eigetsu-reader-state/fixture@0.1.0")).lineId, "fixture/1000/0001");
});

test("a relative hosted base from the published site is resolved against the page", async () => {
  const { sandbox, get, calls } = createViewer({ location: { href: "https://example.test/dialogue/index.html" } });
  sandbox.EIGETSU_HOSTED_BASE = "./demo-api";
  sandbox.DialogueFatesr.prefillHostedBase();
  assert.equal(get("hosted-base").value, "https://example.test/dialogue/demo-api");
  // A bare host without a scheme is left alone so validation can report it.
  assert.equal(sandbox.DialogueFatesr.resolveHostedBase("api.example"), "api.example");
  // The hero copy follows the actual source; the eyebrow keeps its dot node.
  const eyebrow = get("source-eyebrow");
  eyebrow.lastChild = { textContent: " Research Mode · Local source" };
  await sandbox.DialogueFatesr.loadHosted();
  assert.equal(calls[0].url, "https://example.test/dialogue/demo-api/v1/manifest");
  assert.equal(sandbox.DialogueFatesr.hosted.manifest.dataset, "fixture");
  assert.equal(get("source-title").textContent, "Dialogue from the hosted dataset");
  assert.equal(eyebrow.lastChild.textContent, " Research Mode · Hosted source");
});

test("hosted mode reports API failures honestly and keeps the viewer usable", async () => {
  const { sandbox, get } = createViewer({ fail: true });
  get("hosted-base").value = "https://api.example";
  await sandbox.DialogueFatesr.loadHosted();
  assert.match(get("hosted-status").textContent, /Could not load the hosted dataset: The hosted API returned HTTP 500/);
  assert.match(get("toast").textContent, /Hosted dialogue failed/);
  assert.equal(sandbox.DialogueFatesr.state.ids.length, 0);
});
