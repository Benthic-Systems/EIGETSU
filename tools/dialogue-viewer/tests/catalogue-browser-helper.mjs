// Shared harness for the catalogue browser tests. The page, its state and its
// controls are real; the two archive readers are replaced by readers that
// answer from invented file contents, so no game archive is ever needed.
//
// File contents used by the tests:
//   corpus:<name>  a dialogue container that parses     bad:<reason>  one that does not
//   ok:<name>      a catalogue archive that validates   hold:<key>|<contents>  waits for release(key)
//
// EIGETSU_VIEWER_ROOT points the suite at another checkout (negative control).
import { createServer } from "node:http";
import { mkdtemp, rm, readFile, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { connectCDP, findChromium, launchChromium, waitFor } from "../../eigetsu-asset-viewer/tools/browser-harness.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
export const repoRoot = process.env.EIGETSU_VIEWER_ROOT ? path.resolve(process.env.EIGETSU_VIEWER_ROOT) : path.resolve(here, "..", "..", "..");
export const ENTRIES = ["/tools/dialogue-viewer/fatesr.html", "/website/dialogue/"];
export { waitFor };
export const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml" };

function serve(root) {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://127.0.0.1");
      let target = path.join(root, decodeURIComponent(url.pathname));
      if (!target.startsWith(root + path.sep) && target !== root) { res.writeHead(403).end(); return; }
      if (await stat(target).then(s => s.isDirectory()).catch(() => false)) target = path.join(target, "index.html");
      const body = await readFile(target);
      res.writeHead(200, { "Content-Type": MIME[path.extname(target).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-store" });
      res.end(body);
    } catch { if (!res.headersSent) res.writeHead(404); res.end("not found"); }
  });
  return new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(server)));
}

// Runs in the page before any of its scripts.
function installSynthetic(options) {
  const T = globalThis.__t = { held: new Map(), saved: options.saved || null, permission: options.permission || "prompt" };
  T.release = key => { const go = T.held.get(key); T.held.delete(key); if (!go) throw new Error("nothing held: " + key); go(); };
  T.file = (text, name = "x.bin") => new File([text], name, { lastModified: 1 });
  const open = async text => {
    const held = /^hold:([^|]+)\|([\s\S]*)$/.exec(text);
    if (held) { await new Promise(resolve => T.held.set(held[1], resolve)); return open(held[2]); }
    if (text.startsWith("bad:")) throw new Error(text.slice(4));
    return text;
  };
  const rowOf = anchor => anchor.menu === "D500" ? 6456 : anchor.key - 1;
  const textsOf = (origin, anchor) => ["JA", "EN", "KO", "HS", "HT"].map(tag =>
    "Synthetic " + tag + " " + origin + " " + anchor.eventId + " " + "word ".repeat(12 + (anchor.key % 5) * 14));
  T.lines = origin => DialogueNativeCatalogueIntegration.confirmedAnchors.map(anchor => ({
    menu: anchor.menu, scriptOrdinal: anchor.scriptOrdinal, scriptHash: "synthetic", eventId: anchor.eventId, word2: 1,
    word4: anchor.key, lowKey: anchor.key, lineIndex: rowOf(anchor),
    nativeRowIdentity: DialogueNativeCatalogue.PROFILE.id + "/dialogue/" + rowOf(anchor), texts: textsOf(origin, anchor),
    languageRows: [0, 1, 2, 3, 4].map(l => ({ index: 20077 + l, row: rowOf(anchor) }))
  }));
  T.parsed = () => ({
    profileId: DialogueNativeCatalogue.PROFILE.id, scriptJoins: [],
    summary: { rows: Array.from({ length: 457 }, (_, i) => ({ nativeRow: i, titleKey: i, nativeGroup: 1, variant: 0, rawFlag: 1,
      titles: [{ language: "en", text: "Synthetic title " + i }], identity: { table: "summary-metadata", archiveOrdinal: 20352 } })) },
    cinematic: { titleRows: Array.from({ length: 601 }, (_, i) => ({ titleRow: i, text: "Synthetic movie " + i,
      record: { nativeRow: i % 201 }, identity: { table: "cinematic-title-pointers", archiveOrdinal: 21224 } })) }
  });
  T.catalogue = async text => {
    const value = await open(text);
    if (!value.startsWith("ok:")) throw new Error("synthetic unsupported profile");
    return { parsed: T.parsed(), lines: T.lines(value.slice(3)) };
  };
  T.corpus = origin => {
    const out = { ids: [], groupStarts: [], lineNumbers: [], eventIds: [], nameplates: [], texts: [[], [], [], [], []] };
    const add = (group, row, event, texts) => {
      out.ids.push("fatesr/" + origin + "/" + group + "/" + String(row).padStart(4, "0"));
      out.groupStarts.push(group); out.lineNumbers.push(row); out.eventIds.push(event); out.nameplates.push(null);
      texts.forEach((value, l) => out.texts[l].push(value));
    };
    for (const chapter of ["05", "06"]) for (let i = 0; i < 300; i++) {
      add(19999, out.ids.length, "TEV" + chapter + "_00_" + String(i).padStart(3, "0"),
        ["JA", "EN", "KO", "HS", "HT"].map(tag => "Synthetic " + tag + " filler " + chapter + "-" + i + " " + "word ".repeat((i * 7) % 60)));
    }
    for (const anchor of DialogueNativeCatalogueIntegration.confirmedAnchors) add(20077, rowOf(anchor), anchor.eventId, textsOf(origin, anchor));
    const keys = out.ids.map((_, i) => out.texts.map(column => column[i]).join("\n").normalize("NFKC").toLowerCase());
    return { type: "done", ...out, keys, plainKeys: keys, languages: ["ja", "en", "ko", "zh-Hans", "zh-Hant"],
      stats: { entries: 1, tables: 1, fiveMemberGroups: 1, lines: out.ids.length, eventLinesJaOrEn: 0, distinctEvents: 1, bytesRead: 1, reads: 1 }, timings: { totalMs: 1 } };
  };
  const RealWorker = globalThis.Worker;
  T.workers = [];
  globalThis.Worker = class {
    constructor(url) {
      if (T.realWorkers) return new RealWorker(url);
      this.url = String(url); this.listeners = {}; this.dead = false; T.workers.push(this.url);
    }
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
    terminate() { this.dead = true; }
    async postMessage({ file, token }) {
      let data;
      try {
        const text = await file.text();
        if (this.url.includes("catalogue")) data = { type: "done", ...await T.catalogue(text) };
        else {
          const value = await open(text);
          if (!value.startsWith("corpus:")) throw new Error("not an ARCH container");
          data = T.corpus(value.slice(7));
        }
      } catch (error) { data = { type: "error", name: error.name, message: error.message }; }
      if (!this.dead) for (const fn of this.listeners.message || []) fn({ data: { ...data, token } });
    }
  };
  // Module globals are wrapped as the page defines them.
  const wrap = (name, change) => {
    let value;
    Object.defineProperty(globalThis, name, { configurable: true, get: () => value, set: next => { value = change(next); } });
  };
  // Only the reader that predates the worker calls these three.
  wrap("DialogueArch", arch => ({ ...arch,
    parseArch: bytes => ({ text: new TextDecoder().decode(bytes), bytes: new Uint8Array(0), entries: Array.from({ length: 23514 }, () => ({})) }),
    parseTable: () => ({ strings: [] }) }));
  wrap("DialogueNativeCatalogue", native => ({ ...native, parseArchive: archive => T.catalogue(archive.text) }));
  wrap("DialogueNativeCatalogueIntegration", integration => ({ ...integration, resolveVerifiedAnchors: async parsed => ({ lines: parsed.lines, scriptJoins: [] }),
    makeCatalogue: parsed => integration.makeCatalogue(parsed.parsed || parsed) }));
  // A directory tree: { name: "contents" | subtree | Error }. Errors are thrown on access.
  T.handle = (name, tree, onOpen) => ({
    kind: "directory", name,
    async queryPermission() { return T.permission; }, async requestPermission() { return "granted"; },
    async *entries() { for (const [key, value] of Object.entries(tree)) if (!(value instanceof Error)) yield [key, typeof value === "string"
      ? { kind: "file", getFile: async () => T.file(value, key) } : T.handle(key, value)]; },
    async getDirectoryHandle(key) {
      if (onOpen) await onOpen(key);
      if (tree[key] instanceof Error) throw tree[key];
      if (!tree[key] || typeof tree[key] === "string") throw new DOMException("missing", "NotFoundError");
      return T.handle(key, tree[key]);
    },
    async getFileHandle(key) {
      if (tree[key] instanceof Error) throw tree[key];
      if (typeof tree[key] !== "string") throw new DOMException("missing", "NotFoundError");
      return { kind: "file", getFile: async () => T.file(tree[key], key) };
    }
  });
  // The older FileSystemEntry shape some browsers give for a dropped folder.
  T.entry = (name, tree) => typeof tree === "string"
    ? { isFile: true, isDirectory: false, name, file: ok => ok(T.file(tree, name)) }
    : { isFile: false, isDirectory: true, name,
        createReader: () => { let done = false; return { readEntries: ok => { const list = done ? [] : Object.entries(tree).map(([k, v]) => T.entry(k, v)); done = true; ok(list); } }; },
        getDirectory: (key, _, ok, no) => tree[key] && typeof tree[key] !== "string" ? ok(T.entry(key, tree[key])) : no(new DOMException("missing", "NotFoundError")),
        getFile: (key, _, ok, no) => typeof tree[key] === "string" ? ok(T.entry(key, tree[key])) : no(new DOMException("missing", "NotFoundError")) };
  T.listing = files => Object.entries(files).map(([path, text]) => ({ path, name: path.split("/").pop(), file: T.file(text, path.split("/").pop()) }));
  wrap("DialogueGameFolder", api => {
    const discover = async files => {
      for (const item of files) if (/corpus:|bad:/.test(await item.file.text())) return { container: item };
      return { container: null, reason: "no ARCH container found" };
    };
    return { ...api, discoverFromFiles: discover, discoverContainer: async top => discover(await api.walkFiles(top)),
      openFolderStore: () => ({
        state: async () => ({ revision: 1, keep: true, saved: T.saved && {
          index: { version: 1, folderName: T.saved.name, containerPath: T.saved.name + "/ebc8c781/other.bin", size: 1, lastModified: 1 },
          dir: T.saved.tree ? T.handle(T.saved.name, T.saved.tree) : null } }),
        save: async (index, dir, revision) => ({ ok: true, revision: revision + 1, keptHandle: !!dir }),
        forget: async revision => ({ ok: true, revision: revision + 1 })
      }) };
  });
  T.pickArchive = (text, name) => {
    const input = document.getElementById("catalogue-archive-input");
    const transfer = new DataTransfer();
    if (text) transfer.items.add(T.file(text, name));
    Object.defineProperty(input, "files", { configurable: true, value: transfer.files });
    input.dispatchEvent(new Event("change"));
  };
  T.pickFile = (text, name) => {
    const input = document.getElementById("file-input");
    const transfer = new DataTransfer();
    if (text) transfer.items.add(T.file(text, name));
    Object.defineProperty(input, "files", { configurable: true, value: transfer.files });
    input.dispatchEvent(new Event("change"));
  };
  T.folder = files => DialogueFatesr.connectFiles(T.listing(files));
  T.catalogueInfo = () => ({
    present: !!globalThis.EIGETSU_SHARED_CATALOGUE,
    origin: (DialogueFatesr.state.nativeAnchorRows[0] || { texts: ["", ""] }).texts[1].split(" ")[2] || null,
    name: globalThis.EIGETSU_NATIVE_CATALOGUE_SOURCE ? globalThis.EIGETSU_NATIVE_CATALOGUE_SOURCE.name : null,
    treeHidden: document.getElementById("catalogue-reader-nav").hidden,
    status: document.getElementById("catalogue-archive-status").textContent
  });
  const visible = node => { const box = node.getBoundingClientRect(); return box.width > 0 && box.height > 0; };
  T.reader = () => {
    const list = document.getElementById("result-list"), box = list.getBoundingClientRect();
    const cards = [...list.querySelectorAll(".virtual-row")];
    const top = cards.find(card => card.getBoundingClientRect().bottom > box.top + 1);
    return { listVisible: visible(list), cards: cards.length, scrollTop: Math.round(list.scrollTop), top: top ? Number(top.dataset.index) : null,
      offset: top ? Math.round(box.top - top.getBoundingClientRect().top) : null, line: DialogueFatesr.state.lastLineId,
      label: document.getElementById("reader-position-line").textContent, chapter: DialogueFatesr.state.readerChapter,
      pane: visible(document.getElementById("catalogue-reader-detail")) };
  };
  T.savedLine = () => { for (let i = 0; i < localStorage.length; i++) if (localStorage.key(i).startsWith("eigetsu-reader-state/fatesr-local")) return JSON.parse(localStorage.getItem(localStorage.key(i))).lineId; return null; };
  T.treeButton = (token, view = "reader") => [...document.querySelectorAll("#catalogue-" + view + "-nav button.catalogue-tree-entry")].find(item => item.textContent.startsWith(token + " "));
  T.tocButton = value => [...document.querySelectorAll("#reader-toc .reader-toc-entry")].find(item => item.dataset.value === value);
}

export async function openPage(t, entry, { width = 1366, height = 768, synthetic = {}, install = true, hash = "" } = {}) {
  const executable = await findChromium();
  const server = await serve(repoRoot);
  const profile = await mkdtemp(path.join(os.tmpdir(), "eigetsu-catalogue-"));
  let cdp, launched;
  t.after(async () => {
    try { if (cdp) await cdp.call("Browser.close"); } catch {}
    try { cdp?.close(); } catch {}
    if (launched?.browser && launched.browser.exitCode === null) launched.browser.kill();
    if (launched) await Promise.race([launched.exited, delay(3000)]);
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
  const resize = (w, h) => send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700 });
  await send("Page.enable"); await send("Runtime.enable");
  await resize(width, height);
  const origin = "http://127.0.0.1:" + server.address().port;
  const boot = async (options = synthetic) => {
    // A fresh document each time, with its own synthetic starting state.
    await send("Page.navigate", { url: "about:blank" });
    if (boot.script) await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: boot.script });
    if (install) boot.script = (await send("Page.addScriptToEvaluateOnNewDocument", { source: "(" + installSynthetic + ")(" + JSON.stringify(options) + ")" })).identifier;
    await send("Page.navigate", { url: origin + entry + hash });
    await waitFor(() => evaluate("location.href !== 'about:blank' && document.readyState === 'complete' && !!window.DialogueFatesr"), "viewer boot");
    await evaluate("localStorage.clear(); document.fonts.ready.then(() => true)");
    await delay(60);
  };
  await boot();
  const key = async (name, { modifiers = 0, code = name, vk = 0, text } = {}) => {
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: name, code, windowsVirtualKeyCode: vk, modifiers, ...(text ? { text } : {}) });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: name, code, windowsVirtualKeyCode: vk, modifiers });
    await delay(60);
  };
  const click = async expression => {
    const point = await evaluate(`(() => { const node = ${expression}; node.scrollIntoView({ block: "nearest" }); const b = node.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, ...point, button: "left", clickCount: 1 });
    await delay(80);
  };
  const wheel = async (selector, deltaY) => {
    const point = await evaluate(`(() => { const b = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: b.left + b.width / 2, y: (Math.max(0, b.top) + Math.min(innerHeight, b.bottom)) / 2 }; })()`);
    await send("Input.dispatchMouseEvent", { type: "mouseWheel", ...point, deltaX: 0, deltaY });
    await delay(180);
  };
  const info = () => evaluate("__t.catalogueInfo()");
  // Folder A, opened as a directory handle: a container that is not itself the catalogue, plus the catalogue.
  const loadFolderA = async (catalogue = "ok:A") => {
    await evaluate(`void DialogueFatesr.connectHandle(__t.handle("GameA", { ebc8c781: { "other.bin": "corpus:A", "170b1e1e.bin": ${JSON.stringify(catalogue)} } }))`);
    await waitFor(() => evaluate("DialogueFatesr.state.ids.length > 0"), "synthetic corpus");
    if (catalogue.startsWith("ok:")) await waitFor(async () => (await info()).present, "automatic catalogue");
  };
  const screenshot = async file => {
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    await (await import("node:fs/promises")).writeFile(file, Buffer.from(data, "base64"));
  };
  return { send, evaluate, resize, boot, key, click, wheel, info, loadFolderA, screenshot, origin };
}
