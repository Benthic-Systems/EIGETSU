// SPDX-License-Identifier: GPL-3.0-only
// Synthetic browser test using Chromium's DevTools protocol and Node 24.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { access, mkdtemp, readFile, readdir, writeFile, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const candidateReleases = require("./fixtures/release-notes.candidate.js");
const [release] = candidateReleases;
const root = fileURLToPath(new URL("../../../website/", import.meta.url));
const key = "eigetsu-website-release";
const delay = ms => new Promise(ok => setTimeout(ok, ms));
const debug = message => { if (process.env.EIGETSU_BROWSER_DEBUG) console.error(message); };

async function until(fn, label) {
  for (let i = 0; i < 200; i++) {
    try { const value = await fn(); if (value) return value; } catch {}
    await delay(50);
  }
  throw Error("Timed out: " + label);
}

async function browserPath() {
  const paths = [process.env.CHROMIUM_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/chromium", "/usr/bin/google-chrome"];
  for (const path of paths.filter(Boolean)) {
    try { await access(path); return path; } catch {}
  }
  throw Error("Set CHROMIUM_PATH to a Chromium executable.");
}

async function connect(port) {
  const target = await (await fetch("http://127.0.0.1:" + port + "/json/new?about:blank", { method: "PUT" })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, fail) => {
    const timer = setTimeout(() => fail(Error("DevTools connection timed out")), 10000);
    ws.onopen = () => { clearTimeout(timer); ok(); };
    ws.onerror = error => { clearTimeout(timer); fail(error); };
  });
  let id = 0;
  const pending = new Map();
  ws.onmessage = event => {
    const message = JSON.parse(event.data);
    const call = pending.get(message.id);
    if (!call) return;
    pending.delete(message.id);
    if (message.error) call.fail(Error(message.error.message));
    else call.ok(message.result);
  };
  function send(method, params = {}) {
    return new Promise((ok, fail) => {
      const n = ++id;
      pending.set(n, { ok, fail });
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  }
  async function evaluate(expression) {
    const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw Error(result.exceptionDetails.text);
    return result.result.value;
  }
  return { send, evaluate, close: () => ws.close() };
}

test("website releases across pages, themes and storage modes", { timeout: 120000 }, async () => {
  const mime = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript",
    ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".ttf": "font/ttf" };
  let syntheticHistory = false, stampedBuild = false, candidateState = true;
  const server = createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
      if (!path.startsWith("/EIGETSU/")) throw Error();
      const relative = path.slice("/EIGETSU/".length);
      // Serve only site code and markup. Never load game media, fonts, viewer
      // application data or dialogue scripts in this synthetic test.
      if (/\.(?:png|jpe?g|webp|gif|ttf|woff2?|mp[34]|ogg|wav|zip)$/i.test(relative) ||
          (/\.svg$/i.test(relative) && !relative.startsWith("shared/theme/")) ||
          (/\.m?js$/i.test(relative) && !relative.startsWith("shared/"))) {
        res.writeHead(204); res.end(); return;
      }
      const file = resolve(root, relative + (!relative || relative.endsWith("/") ? "index.html" : ""));
      if (!file.startsWith(resolve(root) + sep)) throw Error();
      res.writeHead(200, { "content-type": mime[extname(file)] || "application/octet-stream", "cache-control": "no-store" });
      let bytes = await readFile(file);
      if (extname(file) === ".html") {
        bytes = bytes.toString().replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, tag =>
          /\bsrc="[^"]*shared\/(?:theme|site)\//i.test(tag) ? tag : "");
      }
      if (candidateState && relative === "shared/site/release-notes.js" && !stampedBuild && !syntheticHistory) {
        res.end(await readFile(resolve(root, "../tools/website/tests/fixtures/release-notes.candidate.js")));
      } else if (stampedBuild && relative === "shared/site/release-notes.js") {
        const baseBytes = candidateState ? await readFile(resolve(root, "../tools/website/tests/fixtures/release-notes.candidate.js")) : bytes;
        res.end(baseBytes.toString() + "\nwindow.EIGETSU_RELEASE_BUILD={releaseId:window.EIGETSU_RELEASES.candidate.id,commit:\"" + "a".repeat(40) + "\",runId:\"1234\",attempt:\"1\",builtAt:\"2026-12-29T06:25:00.000Z\"};");
      } else if (syntheticHistory && relative === "shared/site/release-notes.js") {
        const baseBytes = candidateState ? await readFile(resolve(root, "../tools/website/tests/fixtures/release-notes.candidate.js")) : bytes;
        res.end(baseBytes.toString() + "\nwindow.EIGETSU_RELEASES.push({id:'test-old',title:'Test release',categories:[{name:'Website',notes:['Synthetic note']}]});");
      } else res.end(bytes);
    } catch { if (!res.headersSent) res.writeHead(404); res.end(); }
  });
  await new Promise(ok => server.listen(0, "127.0.0.1", ok));
  const base = "http://127.0.0.1:" + server.address().port + "/EIGETSU/";
  const profile = await mkdtemp(join(tmpdir(), "eigetsu-release-browser-"));
  let browser, cdp;
  try {
    browser = spawn(await browserPath(), ["--headless=new", "--disable-gpu", "--no-first-run", "--disable-crashpad-for-testing",
      "--disable-background-networking", "--remote-debugging-port=0", "--user-data-dir=" + profile,
      "about:blank"], { windowsHide: true, stdio: process.env.EIGETSU_BROWSER_DEBUG ? "inherit" : "ignore" });
    browser.on("error", error => debug("Browser error: " + error.message));
    browser.on("exit", (code, signal) => debug("Browser exit: " + code + " " + signal));
    debug("Browser launched");
    const port = await until(async () => (await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0], "browser start");
    debug("DevTools port ready");
    cdp = await connect(port);
    debug("DevTools connected");
    const { send, evaluate } = cdp;
    await send("Page.enable");
    const size = (width, height) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
    const go = async path => {
      debug("Navigate " + path);
      await send("Page.navigate", { url: base + path });
      await until(() => evaluate("location.href === " + JSON.stringify(base + path) +
        " && document.readyState === 'complete' && !!document.querySelector('[data-eigetsu-whats-new]:not([hidden])')"), path);
    };
    const opened = () => evaluate("!!document.querySelector('.eigetsu-release-dialog[open]')");
    const click = selector => evaluate("document.querySelector(" + JSON.stringify(selector) + ").click()");
    const keypress = async (key, code, number) => {
      for (const type of ["keyDown", "keyUp"]) {
        await send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: number,
          ...(type === "keyDown" && key === "Enter" ? { text: "\r" } : {}) });
      }
    };
    const screenshot = async name => {
      const dir = process.env.EIGETSU_CHANGELOG_EVIDENCE;
      if (!dir) return;
      await mkdir(dir, { recursive: true });
      const shot = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(join(dir, name + ".png"), Buffer.from(shot.data, "base64"));
    };
    await size(1440, 900);
    await go("");
    await until(() => evaluate("localStorage.getItem(" + JSON.stringify(key) + ") === " + JSON.stringify(release.id)), "silent baseline");
    assert.equal(await opened(), false, "first visit stays quiet");
    await evaluate("EIGETSUTheme.set('light')");
    await evaluate("localStorage.setItem(" + JSON.stringify(key) + ", 'older-release')");
    await go("viewer/");
    await until(opened, "returning visitor notice");
    assert.equal(await evaluate("document.querySelector('.eigetsu-release-candidate .eigetsu-release-status')?.textContent"),
      "Candidate · publication not confirmed");
    assert.match(await evaluate("document.querySelector('.eigetsu-release-candidate').textContent"), /Cleaner workspace/);
    assert.match(await evaluate("document.querySelector('.eigetsu-release-current .eigetsu-release-timing').textContent"), /Published/);
    assert.equal(await evaluate("document.activeElement.textContent"), "Close");
    assert.equal(await evaluate("document.querySelector('.eigetsu-release-dialog').getAttribute('aria-labelledby')"), "eigetsu-release-title");
    const releaseView = await evaluate(`(() => {
      const dialog = document.querySelector(".eigetsu-release-dialog");
      const timing = dialog.querySelector(".eigetsu-release-timing");
      return {
        width: dialog.getBoundingClientRect().width,
        timestamp: timing.querySelector("time").dateTime,
        relative: timing.querySelector(".eigetsu-release-relative").textContent,
        currentLabelCount: dialog.querySelectorAll(".eigetsu-release-current .eigetsu-release-label").length,
        emphasizedLeads: dialog.querySelectorAll(".eigetsu-release-current .eigetsu-release-category li strong").length,
        categories: [...dialog.querySelectorAll(".eigetsu-release-current .eigetsu-release-category h3")].map(node => node.textContent)
      };
    })()`);
    assert.ok(releaseView.width > 500, "desktop release dialog uses the wider layout");
    assert.equal(releaseView.timestamp, release.deployedAt, "UTC deployment timestamp remains machine readable");
    assert.equal(releaseView.currentLabelCount, 1, "the confirmed release title and version stay visible");
    assert.equal(releaseView.emphasizedLeads, release.categories.reduce((count, category) => count + category.notes.filter(note => typeof note === "object").length, 0), "concise feature leads use semantic strong markup");
    assert.match(releaseView.relative, /^Published \d+ (?:minute|hour|day)s? ago$/);
    assert.equal(await evaluate("document.querySelector('.eigetsu-release-current .eigetsu-release-notes').open"), false,
      "complete published notes start collapsed behind a discoverable disclosure");
    assert.equal(await evaluate("document.querySelector('.eigetsu-release-candidate .eigetsu-release-notes').open"), false,
      "complete candidate notes start collapsed behind a discoverable disclosure");
    assert.deepEqual(releaseView.categories, ["Asset Viewer", "Image Archive", "Website"]);
    await screenshot("viewer-desktop");
    await keypress("Escape", "Escape", 27);
    await until(async () => !(await opened()), "escape closes");
    await until(() => evaluate("document.activeElement.tagName === 'MAIN'"), "automatic notice focus return");
    assert.equal(await evaluate("document.activeElement.tagName"), "MAIN");
    await go("viewer/"); // reload after dismissal
    assert.equal(await opened(), false);

    // The native close event is queued after close(). Reopen in the same
    // task, then let that old event arrive while the new invocation is open.
    await evaluate(`(() => {
      const trigger = document.querySelector('[data-eigetsu-whats-new]');
      trigger.focus(); trigger.click();
      document.querySelector('.eigetsu-release-close').click();
      trigger.click();
    })()`);
    await delay(100);
    assert.equal(await opened(), true, "reopened invocation remains open");
    await click(".eigetsu-release-close");
    await delay(100);
    assert.equal(await evaluate("document.activeElement.hasAttribute('data-eigetsu-whats-new')"), true,
      "old close event cannot clear the new focus target");
    await evaluate(`(() => {
      const trigger = document.querySelector('[data-eigetsu-whats-new]');
      trigger.focus(); trigger.click();
      document.querySelector('.eigetsu-release-dialog').close();
      document.querySelector('.eigetsu-brand').focus();
    })()`);
    await delay(100);
    assert.equal(await evaluate("document.activeElement.classList.contains('eigetsu-brand')"), true,
      "a delayed close cannot take focus from a later owner");

    // Open the viewer's real Help dialog using a synthetic load hook, before
    // the automatic check runs. No viewer application data is loaded.
    const helpOnLoad = await send("Page.addScriptToEvaluateOnNewDocument", {
      source: `document.addEventListener('DOMContentLoaded', () => {
        const help = document.querySelector('#help-dialog');
        if (help) help.showModal();
      });`
    });
    await evaluate("localStorage.setItem(" + JSON.stringify(key) + ", 'older-release')");
    await go("viewer/");
    await delay(100);
    assert.equal(await evaluate("document.querySelector('#help-dialog').open"), true);
    assert.equal(await opened(), false, "automatic notice waits for Help");
    assert.equal(await evaluate("localStorage.getItem(" + JSON.stringify(key) + ")"), "older-release");
    await evaluate("document.querySelector('#help-dialog').close()");
    await until(opened, "notice after Help dismissal");
    await click(".eigetsu-release-close");
    await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: helpOnLoad.identifier });
    await go("dialogue/");
    await delay(100);
    assert.equal(await opened(), false, "shared release does not repeat on another page");

    // A manual opening wins over a pending automatic recheck.
    await evaluate("localStorage.setItem(" + JSON.stringify(key) + ", 'older-release')");
    const helpAgain = await send("Page.addScriptToEvaluateOnNewDocument", {
      source: `document.addEventListener('DOMContentLoaded', () => {
        const help = document.querySelector('#help-dialog'); if (help) help.showModal();
      });`
    });
    await go("viewer/");
    await delay(100);
    await evaluate(`document.querySelector('#help-dialog').close();
      document.querySelector('[data-eigetsu-whats-new]').click();
      document.querySelector('.eigetsu-release-close').click();`);
    await delay(100);
    assert.equal(await opened(), false, "stale automatic check cannot reopen after manual dismissal");
    await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: helpAgain.identifier });

    const pages = ["", "404.html", "viewer/", "dialogue/", "archive/", "atlas/", "research/", "about/",
      "research/computer-graphics/", "research/dialogue-narrative/", "research/game-data-formats/",
      "research/community-modding/", "research/publications/", "research/publications/r-2026-901/",
      "research/publications/r-2026-902/", "research/publications/r-2026-903/",
      "research/tools/", "research/tools/dialogue-workbench/", "research/tools/translation/",
      "research/tools/translation/workbench/"];
    const rendered = [];
    for (const file of await readdir(root, { recursive: true })) {
      if (!file.endsWith(".html")) continue;
      const html = await readFile(join(root, file), "utf8");
      if (!html.includes("data-eigetsu-whats-new")) continue;
      const path = file.replaceAll("\\", "/");
      rendered.push(path === "index.html" ? "" : path.replace(/index\.html$/, ""));
    }
    const sourceScaffold = process.env.EIGETSU_SOURCE_SCAFFOLD === "1";
    const pagesUnderTest = sourceScaffold ? pages.filter(path => rendered.includes(path)) : pages;
    const expectedPageCount = sourceScaffold ? pagesUnderTest.filter(path => path !== "404.html").length : 19;
    assert.equal(rendered.filter(path => path !== "404.html").length, expectedPageCount);
    assert.deepEqual(pagesUnderTest.slice().sort(), rendered.sort(), "all rendered pages are covered");
    for (const width of [1440, 390]) {
      await size(width, 900);
      await go("");
      const theme = width === 1440 ? "light" : "dark";
      await evaluate("EIGETSUTheme.set(" + JSON.stringify(theme) + ")");
      // The shared dialog contract is exercised in Atlas full-story mode.
      // Protected Atlas visits intentionally omit these site-wide spoilers.
      await evaluate("localStorage.setItem('eigetsu-atlas-spoilers','full')");
      for (const path of pagesUnderTest) {
        await go(path);
        assert.equal(await opened(), false, "no repeated prompt: " + path);
        assert.equal(await evaluate("document.documentElement.dataset.eigetsuTheme"),
          theme === "light" ? "first-light" : "last-light", "theme: " + path);
        assert.equal(await evaluate("document.querySelectorAll('[data-eigetsu-whats-new]:not([hidden])').length"), 1, path);
        if (!sourceScaffold) {
        assert.equal(await evaluate(`(() => {
          const brand = document.querySelector('.eigetsu-brand').getBoundingClientRect();
          const controls = document.querySelector('.eigetsu-theme-slot').getBoundingClientRect();
          return brand.left < controls.left;
        })()`), true, "brand stays left: " + path);
        }
        assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true, "overflow: " + path);
      }
    }
    // Open from the mobile menu using the keyboard and return focus to it.
    await go("");
    await click('[data-eigetsu-menu-toggle]');
    await evaluate("document.querySelector('[data-eigetsu-whats-new]').focus()");
    await keypress("Enter", "Enter", 13);
    await until(opened, "keyboard opening");
    await keypress("Escape", "Escape", 27);
    await until(async () => !(await opened()), "keyboard closing");
    await until(() => evaluate("document.activeElement.hasAttribute('data-eigetsu-whats-new')"), "keyboard focus return");
    assert.equal(await evaluate("document.activeElement.hasAttribute('data-eigetsu-whats-new')"), true);
    await evaluate("document.querySelector('[data-eigetsu-theme-select]').value = 'dark'; document.querySelector('[data-eigetsu-theme-select]').dispatchEvent(new Event('change', {bubbles:true}))");
    await click("[data-eigetsu-whats-new]");
    await until(opened, "manual reopen");
    const mobileDialog = await evaluate(`(() => {
      const dialog = document.querySelector(".eigetsu-release-dialog").getBoundingClientRect();
      return { width: dialog.width, viewport: innerWidth, categories: document.querySelectorAll(".eigetsu-release-current .eigetsu-release-category").length };
    })()`);
    assert.ok(mobileDialog.width <= mobileDialog.viewport - 16, "mobile release dialog stays within viewport");
    assert.equal(mobileDialog.categories, 3, "mobile release dialog keeps all categories");
    await screenshot("home-mobile-dark");
    await click(".eigetsu-release-close");
    await until(async () => !(await opened()), "close button");
    await until(() => evaluate("document.activeElement.hasAttribute('data-eigetsu-whats-new')"), "focus returned");
    assert.equal(await evaluate("document.activeElement.hasAttribute('data-eigetsu-whats-new')"), true);
    await evaluate("localStorage.setItem(" + JSON.stringify(key) + ", 'another-release')");
    await go("archive/");
    await until(opened, "new release on archive");
    await click(".eigetsu-release-close");
    await go("dialogue/");
    assert.equal(await opened(), false, "dismissal shared across pages");

    syntheticHistory = true;
    await go("archive/");
    await click("[data-eigetsu-whats-new]");
    await until(opened, "history opens");
    await click(".eigetsu-release-history > summary");
    assert.equal(await evaluate("document.querySelector('.eigetsu-release-history').open"), true);
    assert.equal(await evaluate("document.querySelector('.eigetsu-release-history').textContent.includes('Synthetic note')"), true);
    await click(".eigetsu-release-close");
    syntheticHistory = false;

    await evaluate("localStorage.removeItem(" + JSON.stringify(key) + "); localStorage.setItem('eigetsu-theme', 'dark')");
    await go(sourceScaffold ? "archive/" : "about/");
    await until(opened, "existing site preference identifies a returning visitor");
    await click(".eigetsu-release-close");
    await evaluate("localStorage.setItem(" + JSON.stringify(key) + ", 'older-release')");
    const noWrites = await send("Page.addScriptToEvaluateOnNewDocument", {
      source: "Storage.prototype.setItem = function () { throw new DOMException('Denied', 'QuotaExceededError'); };"
    });
    await go("archive/");
    assert.equal(await opened(), false, "failed storage writes suppress automatic prompts");
    await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: noWrites.identifier });

    const denied = await send("Page.addScriptToEvaluateOnNewDocument", {
      source: "Object.defineProperty(window, 'localStorage', {get() { throw new DOMException('Denied', 'SecurityError'); }});"
    });
    await go("viewer/");
    assert.equal(await opened(), false, "storage denial suppresses automatic prompts");
    await click('[data-eigetsu-menu-toggle]');
    await click("[data-eigetsu-whats-new]");
    await until(opened, "manual access with storage denied");
    await click(".eigetsu-release-close");
    await until(async () => !(await opened()), "close with storage denied");
    await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: denied.identifier });
    stampedBuild = true;
    await size(1440, 900);
    await go("");
    await until(opened, "new stamped candidate build notice");
    assert.match(await evaluate("document.querySelector('.eigetsu-release-candidate .eigetsu-release-timing').textContent"), /^Built /);
    assert.equal(await evaluate("document.querySelector('.eigetsu-release-candidate time').dateTime"), "2026-12-29T06:25:00.000Z");
    assert.match(await evaluate("document.querySelector('.eigetsu-release-candidate').textContent"), /Cleaner workspace/);
    assert.match(await evaluate("document.querySelector('.eigetsu-release-current .eigetsu-release-time').textContent"), /^Published /);
    assert.match(await evaluate("document.querySelector('.eigetsu-release-candidate .eigetsu-release-status').textContent"), /publication not confirmed/);
    assert.match(await evaluate("document.querySelector('.eigetsu-release-history').textContent"), /2026-12-28\.2[\s\S]*2026-12-28\.1/);
    await click(".eigetsu-release-close");
    await go("archive/");
    assert.equal(await opened(), false, "stamped build notice dismissed across pages");

  } finally {
    cdp?.close();
    if (browser && browser.exitCode === null && browser.signalCode === null) {
      const exited = new Promise(ok => browser.once("exit", ok));
      browser.kill();
      await Promise.race([exited, delay(3000)]);
    }
    await new Promise(ok => server.close(ok));
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});
