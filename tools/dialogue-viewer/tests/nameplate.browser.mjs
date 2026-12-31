// Issue #162 browser entry: drives the REAL dialogue viewer page in headless
// Chromium/Edge through the CDP harness (no Playwright/network install). It
// builds a synthetic ARCH in Node, injects it as a local File, and verifies
// the Worker -> state -> Reader/Research nameplate path end to end.
//
// Run:
//   node --test tools/dialogue-viewer/tests/nameplate.browser.mjs
//
// It exercises both the source page (tools/dialogue-viewer/fatesr.html) and
// the parity-built website entry (website/dialogue/). All data is synthetic.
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
const dialogueRoot = path.resolve(here, "..");
const repoRoot = path.resolve(here, "..", "..", "..");
const websiteRoot = path.join(repoRoot, "website");

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml",
  ".ttf": "font/ttf", ".woff2": "font/woff2", ".png": "image/png", ".jpg": "image/jpeg",
  ".ico": "image/x-icon", ".webm": "video/webm", "": "application/octet-stream"
};

function startServer(root) {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://127.0.0.1");
      let pathname = decodeURIComponent(url.pathname);
      let filePath = path.join(root, pathname);
      if (!filePath.startsWith(root)) { res.writeHead(403).end(); return; }
      const stat = await import("node:fs/promises").then(fs => fs.stat(filePath)).catch(() => null);
      if (stat && stat.isDirectory()) filePath = path.join(filePath, "index.html");
      const bytes = await readFile(filePath);
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream", "Cache-Control": "no-store" });
      res.end(bytes);
    } catch {
      res.writeHead(404).end("not found");
    }
  });
  return new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(server)));
}

const INJECT_FILE = (b64) => `(async () => {
  const b64 = ${JSON.stringify(b64)};
  const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const file = new File([bin], "synthetic-nameplate.bin", { type: "application/octet-stream" });
  const input = document.getElementById("file-input");
  if (!input) return { ok: false, reason: "no file input" };
  const dt = new DataTransfer();
  dt.items.add(file);
  Object.defineProperty(input, "files", { value: dt.files, configurable: true });
  input.dispatchEvent(new Event("change", { bubbles: true }));
  return { ok: true, size: file.size };
})()`;

async function runEntry(t, entry) {
  let executable;
  try { executable = await findChromium(); }
  catch { t.skip("No Chromium/Edge/Chrome available for the browser entry"); return; }

  // The website entry only runs after build-website.cjs has regenerated it.
  if (entry.kind === "website") {
    const built = await readFile(path.join(websiteRoot, "dialogue", "fatesr.js"), "utf8").catch(() => "");
    if (!built.includes("reader-nameplate")) {
      t.skip("website/dialogue is stale; run node tools/dialogue-viewer/build-website.cjs");
      return;
    }
  }

  const { bytes } = buildNameplateArchive();
  const b64 = bytes.toString("base64");
  const server = await startServer(entry.root);
  const port = server.address().port;
  const profile = await mkdtemp(path.join(os.tmpdir(), "eigetsu-np-browser-"));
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
  await send("Page.enable");
  await send("Runtime.enable");
  const url = "http://127.0.0.1:" + port + entry.path;
  await send("Page.navigate", { url });
  await waitFor(async () => {
    try { return await evaluate("document.readyState === 'complete' && !!window.DialogueFatesr && !!document.getElementById('file-input')"); }
    catch { return false; }
  }, "viewer boot", 30000);

  const injected = await evaluate(INJECT_FILE(b64));
  assert.equal(injected.ok, true, "synthetic file injected: " + JSON.stringify(injected));

  await waitFor(async () => {
    try {
      return await evaluate("!!(window.DialogueFatesr && DialogueFatesr.state.nameplateTable && document.querySelectorAll('.line-nameplate .nameplate-name').length >= 5)");
    } catch { return false; }
  }, "Research nameplate chips from worker parse", 45000);

  // ---- Research mode: chips + preserved group fallback + provenance ------
  await evaluate("document.getElementById('mode-tab-research').click()");
  await waitFor(() => evaluate("document.querySelectorAll('.line-nameplate .nameplate-name').length >= 5"), "research chips");
  const research = await evaluate(`(() => ({
    names: Array.from(document.querySelectorAll('.line-nameplate .nameplate-name')).map(e => e.textContent),
    kinds: Array.from(document.querySelectorAll('.line-nameplate .nameplate-kind')).map(e => e.textContent),
    groups: Array.from(document.querySelectorAll('.line-speaker')).map(e => e.textContent),
    slots: DialogueFatesr.state.nameplateTable.slots,
    indices: DialogueFatesr.state.nameplateTable.tableIndices,
    closed: [DialogueFatesr.nameplateLabelAt(5,1), DialogueFatesr.nameplateLabelAt(6,1),
             DialogueFatesr.nameplateRowAt(5).code, DialogueFatesr.nameplateRowAt(6).code]
  }))()`);
  for (const expected of ["NP EN Guide", "NP EN Elder", "NP EN One", "NP EN Ten", "NP EN Crowd"]) {
    assert.ok(research.names.includes(expected), "Research chip missing " + expected + " in " + JSON.stringify(research.names));
  }
  assert.ok(research.kinds.every(k => k === "nameplate"));
  assert.ok(research.groups.includes("Group 20077"), "neutral group fallback preserved");
  assert.equal(research.slots, 751);
  assert.deepEqual(research.indices, [21247, 21248, 21249, 21250, 21251]);
  assert.deepEqual(research.closed, ["", "", "ambiguous-slot", "out-of-range"]);

  await evaluate("DialogueFatesr.openDetail(0)");
  await waitFor(() => evaluate("document.getElementById('tech-list').textContent.includes('Source nameplate')"), "detail provenance");
  const detail = await evaluate("document.getElementById('tech-list').textContent");
  for (const fragment of ["Source nameplate", "NP EN Guide", "Nameplate · all languages", "TEV00_00_000", "not a canonical audible speaker", "21247", "21251"]) {
    assert.ok(detail.includes(fragment), "detail missing fragment: " + fragment);
  }
  await evaluate("document.getElementById('detail-dialog').close && document.getElementById('detail-dialog').close()");

  // ---- Reader mode: primary-language label and live language change ------
  await evaluate("document.getElementById('mode-tab-reader').click()");
  await waitFor(() => evaluate("document.querySelectorAll('.reader-nameplate .nameplate-name').length >= 5"), "reader nameplates");
  const readerEN = await evaluate("Array.from(document.querySelectorAll('.reader-nameplate .nameplate-name')).map(e => e.textContent)");
  for (const expected of ["NP EN Guide", "NP EN One", "NP EN Crowd"]) {
    assert.ok(readerEN.includes(expected), "Reader EN missing " + expected + " in " + JSON.stringify(readerEN));
  }
  assert.equal(await evaluate("document.querySelectorAll('.reader-speaker').length"), 0, "nameplate is not rendered as speaker");

  await evaluate(`(() => {
    const select = document.getElementById('reader-language');
    select.value = '0';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await waitFor(() => evaluate("!!document.querySelector('.reader-nameplate.ja .nameplate-name') && document.querySelector('.reader-nameplate.ja .nameplate-name').textContent === 'NP JA Guide'"), "Japanese nameplate after language change");
  const readerJA = await evaluate("Array.from(document.querySelectorAll('.reader-nameplate .nameplate-name')).map(e => e.textContent)");
  for (const expected of ["NP JA Guide", "NP JA One", "NP JA Crowd"]) {
    assert.ok(readerJA.includes(expected), "Reader JA missing " + expected + " in " + JSON.stringify(readerJA));
  }
}

test("nameplate browser entry: source viewer (fatesr.html)", { timeout: 180000 }, async t => {
  await runEntry(t, { kind: "source", root: dialogueRoot, path: "/fatesr.html" });
});

test("nameplate browser entry: parity-built website (/dialogue/)", { timeout: 180000 }, async t => {
  await runEntry(t, { kind: "website", root: websiteRoot, path: "/dialogue/" });
});
