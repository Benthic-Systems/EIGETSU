// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createServer} from "node:http";
import {access,mkdtemp,readFile,realpath,rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {setTimeout as delay} from "node:timers/promises";

async function findChromium() {
  if (process.env.CHROMIUM_PATH) { await access(process.env.CHROMIUM_PATH); return process.env.CHROMIUM_PATH; }
  const roots = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
  const candidates = roots.flatMap(root => [
    path.join(root, "Microsoft", "Edge", "Application", "msedge.exe"),
    path.join(root, "Google", "Chrome", "Application", "chrome.exe"),
    path.join(root, "BraveSoftware", "Brave-Browser", "Application", "brave.exe")
  ]);
  candidates.push("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge");
  for (const dir of (process.env.PATH || "").split(path.delimiter).filter(Boolean)) {
    for (const name of ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable", "microsoft-edge"]) candidates.push(path.join(dir, name));
  }
  for (const candidate of candidates) { try { await access(candidate); return candidate; } catch {} }
  throw new Error("Install Edge, Chrome or Chromium, or set CHROMIUM_PATH to its executable.");
}
async function waitFor(check, label, timeout = 15000) {
  const end = Date.now() + timeout;
  do { const value = await check(); if (value) return value; await delay(50); } while (Date.now() < end);
  throw new Error("Timed out waiting for " + label + ".");
}
async function connectCDP(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => { socket.addEventListener("open", resolve, {once:true}); socket.addEventListener("error", () => reject(new Error("Cannot connect to Chromium.")), {once:true}); });
  let id = 0; const pending = new Map();
  socket.addEventListener("message", event => {
    const message = JSON.parse(event.data); const item = pending.get(message.id); if (!item) return;
    pending.delete(message.id); clearTimeout(item.timer);
    if (message.error) item.reject(new Error(message.error.message)); else item.resolve(message.result);
  });
  socket.addEventListener("close", () => { for (const item of pending.values()) { clearTimeout(item.timer); item.reject(new Error("Chromium disconnected.")); } pending.clear(); });
  return {
    call(method, params = {}, sessionId) {
      return new Promise((resolve, reject) => {
        const requestId = ++id; const timer = setTimeout(() => { pending.delete(requestId); reject(new Error("CDP timeout: " + method)); }, 10000);
        pending.set(requestId, {resolve, reject, timer});
        socket.send(JSON.stringify({id:requestId, method, params, ...(sessionId ? {sessionId} : {})}));
      });
    },
    close() { socket.close(); }
  };
}

test("metadata-only records are accessible and collection switches reset filters", {timeout:60000}, async t => {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "eigetsu-archive-pilot-test-"));
  const sha1 = "1".repeat(64);
  const sha2 = "2".repeat(64);
  const registry = {version:1, collections:[
    {id:"official", title:"Official", kind:"official-media", catalog:"catalog.json"},
    {id:"ingame", title:"In-game", kind:"in-game", localOnly:true, catalog:"collections/ingame/catalog.json"},
    {id:"broken", title:"Broken", kind:"official-media", catalog:"collections/broken/catalog.json"}
  ]};
  const official = {version:1, kind:"official-media", title:"Official", sourcePage:"https://example.com/official", items:[
    {name:"demo-art", filename:"demo-art.png", category:"Other", character:null, mediaType:"Artwork", title:"Demo art", verification:"verified", date:"2026-01-01", sourceLink:"https://example.com/art", credits:"Demo", rights:"Demo", availability:"Metadata only.", notes:"Synthetic.", synthetic:true, size:100, sha256:sha1}
  ]};
  const ingame = {version:1, kind:"in-game", title:"In-game", sourcePage:"https://example.com/ingame", items:[
    {name:"demo-scene", filename:"demo-scene.png", category:"Other", character:"Sample character", characters:["Sample character"], mediaType:"Screenshot", title:"Demo scene", verification:"uncertain", date:"2026-03-01", sourceLink:"https://example.com/scene", credits:"Demo", rights:"Demo", availability:"Local-only. No hosted image.", notes:"Synthetic.", synthetic:true, size:200, sha256:sha2}
  ]};
  const allowed = new Set(["index.html","archive.css","archive.js","archive-core.js","archive-media-api.js"]);
  let failBroken = true;
  const server = createServer(async (req, res) => {
    const name = new URL(req.url, "http://127.0.0.1").pathname;
    if (name === "/archive/collections.json") { res.writeHead(200, {"Content-Type":"application/json"}).end(JSON.stringify(registry)); return; }
    if (name === "/archive/catalog.json") { res.writeHead(200, {"Content-Type":"application/json"}).end(JSON.stringify(official)); return; }
    if (name === "/archive/collections/ingame/catalog.json") { res.writeHead(200, {"Content-Type":"application/json"}).end(JSON.stringify(ingame)); return; }
    if (name === "/archive/collections/broken/catalog.json") {
      if (failBroken) { res.writeHead(500).end(); return; }
      res.writeHead(200, {"Content-Type":"application/json"}).end(JSON.stringify({version:1,kind:"official-media",title:"Broken",sourcePage:"https://example.com/broken",items:[]}));
      return;
    }
    if (name.startsWith("/shared/")) {
      try {
        const body = await readFile(new URL("../../website" + name, import.meta.url));
        const type = name.endsWith(".js") ? "text/javascript" : name.endsWith(".css") ? "text/css" : name.endsWith(".svg") ? "image/svg+xml" : "application/octet-stream";
        res.writeHead(200, {"Content-Type":type, "Cache-Control":"no-store"}).end(body);
      } catch { res.writeHead(404).end(); }
      return;
    }
    const file = name === "/archive/" ? "index.html" : name.replace(/^\/archive\//, "");
    if (!allowed.has(file)) { res.writeHead(404).end(); return; }
    try {
      const body = await readFile(new URL("../../website/archive/" + file, import.meta.url));
      const type = file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : "text/html";
      res.writeHead(200, {"Content-Type":type, "Cache-Control":"no-store"}).end(body);
    } catch { res.writeHead(500).end(); }
  });

  let browser, cdp, exited, spawnError, stderr = "";
  t.after(async () => {
    if (cdp) { try { await cdp.call("Browser.close"); } catch {} cdp.close(); }
    if (browser && browser.exitCode === null && browser.signalCode === null) browser.kill();
    if (exited) await Promise.race([exited, delay(3000, undefined, {ref:false})]);
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    const actual = await realpath(profile), parent = await realpath(os.tmpdir());
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("eigetsu-archive-pilot-test-")) throw new Error("Refusing to remove an unexpected profile path.");
    await rm(actual, {recursive:true, force:true, maxRetries:6, retryDelay:200});
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  browser = spawn(executable, ["--headless=new","--disable-gpu","--no-first-run","--no-default-browser-check","--disable-extensions","--disable-background-networking","--disable-component-update","--remote-debugging-address=127.0.0.1","--remote-debugging-port=0","--user-data-dir="+profile,"about:blank"], {stdio:["ignore","ignore","pipe"], windowsHide:true});
  browser.stderr.on("data", b => { stderr = (stderr + b.toString()).slice(-2000); });
  browser.on("error", e => { spawnError = e; });
  exited = new Promise(resolve => { browser.once("exit", resolve); browser.once("error", resolve); });
  const endpoint = await waitFor(async () => {
    if (spawnError) throw spawnError;
    if ((browser.exitCode !== null && browser.exitCode !== 0) || browser.signalCode !== null) throw new Error("Browser exited: " + stderr);
    try { const [port, route] = (await readFile(path.join(profile, "DevToolsActivePort"), "utf8")).trim().split(/\r?\n/); return /^\d+$/.test(port) && route?.startsWith("/devtools/browser/") ? "ws://127.0.0.1:" + port + route : false; } catch { return false; }
  }, "browser endpoint", 20000);
  cdp = await connectCDP(endpoint);
  const {targetId} = await cdp.call("Target.createTarget", {url:"about:blank"});
  const {sessionId} = await cdp.call("Target.attachToTarget", {targetId, flatten:true});
  const send = (method, params) => cdp.call(method, params, sessionId);
  const evaluate = async expression => { const r = await send("Runtime.evaluate", {expression, returnByValue:true, awaitPromise:true}); if (r.exceptionDetails) throw new Error(r.exceptionDetails.text); return r.result.value; };
  await send("Page.enable"); await send("Runtime.enable");

  const base = "http://127.0.0.1:" + server.address().port + "/archive/";
  await send("Page.navigate", {url: base});
  await waitFor(async () => { try { return await evaluate('document.querySelectorAll(".record-card").length===1'); } catch { return false; } }, "metadata record");

  // Unique accessible label + stable data-sha256 on metadata record control.
  assert.equal(await evaluate('document.querySelector(".record-open").dataset.sha256'), sha1);
  assert.equal(await evaluate('document.querySelector(".record-open").getAttribute("aria-label")'), "View details for Collection image 1");
  assert.equal(await evaluate('document.querySelector(".record-open").textContent'), "View details");

  // Direct label search finds the computed label for a metadata-only record.
  await evaluate('document.querySelector("#search").value="Collection image 1";document.querySelector("#search").dispatchEvent(new Event("input"))');
  await waitFor(async () => await evaluate('document.querySelectorAll(".record-card").length===1 && document.querySelector("#empty").hidden===true'), "label search match");
  await evaluate('document.querySelector("#search").value="Collection image 2";document.querySelector("#search").dispatchEvent(new Event("input"))');
  await waitFor(async () => await evaluate('document.querySelectorAll(".record-card").length===0 && document.querySelector("#empty").hidden===false'), "label search miss");
  await evaluate('document.querySelector("#search").value="";document.querySelector("#search").dispatchEvent(new Event("input"))');
  await waitFor(async () => await evaluate('document.querySelectorAll(".record-card").length===1 && document.querySelector("#empty").hidden===true'), "label search cleared");

  // Metadata-only preview wording and collapsed-details discoverability.
  await evaluate('document.querySelector(".record-open").click()');
  await waitFor(async () => await evaluate('document.querySelector("#preview").open'), "preview open");
  assert.equal(await evaluate('document.querySelector("#preview-details").open'), true);
  assert.match(await evaluate('document.querySelector("#preview-image-status").textContent'), /Image details/);
  assert.equal(await evaluate('document.querySelector("#zoom-preview").disabled'), true);

  // Direct-link opener lookup restores focus to metadata record control.
  await evaluate('document.querySelector("#close-preview").click()');
  await waitFor(async () => await evaluate('!document.querySelector("#preview").open'), "preview closed");
  await send("Page.navigate", {url: base + "?collection=official&image=" + sha1});
  await waitFor(async () => { try { return await evaluate('document.querySelector("#preview")?.open === true'); } catch { return false; } }, "direct metadata link");
  await evaluate('document.querySelector("#close-preview").click()');
  await waitFor(async () => await evaluate('!document.querySelector("#preview").open && document.activeElement?.classList?.contains("record-open")'), "focus restored to record control");

  // Type/verification filters are hidden immediately on failed/aborted collection switch.
  await send("Page.navigate", {url: base + "?collection=ingame"});
  await waitFor(async () => { try { return await evaluate('document.querySelector("#catalog-title").textContent==="In-game" && document.querySelectorAll(".record-card").length===1'); } catch { return false; } }, "ingame collection");
  assert.equal(await evaluate('document.querySelector("#media-type-filter").hidden'), false);
  assert.equal(await evaluate('document.querySelector("#verification-filter").hidden'), false);
  // Set filters before a failed switch; the switch must reset them immediately.
  await evaluate('document.querySelector("#search").value="demo";document.querySelector("#search").dispatchEvent(new Event("input"))');
  await evaluate('document.querySelector("#media-type").value="Screenshot";document.querySelector("#media-type").dispatchEvent(new Event("change"))');
  await evaluate('document.querySelector("#verification").value="uncertain";document.querySelector("#verification").dispatchEvent(new Event("change"))');
  await evaluate('document.querySelector("#hosted-only").checked=true;document.querySelector("#hosted-only").dispatchEvent(new Event("change"))');
  await waitFor(async () => await evaluate('document.querySelector("#filter-badge").textContent==="4 active"'), "filters active before failed switch");
  // switch to broken collection (fails)
  await evaluate('document.querySelector("#collection").value="broken"; document.querySelector("#collection").dispatchEvent(new Event("change"))');
  await waitFor(async () => { try { return await evaluate('document.querySelector("#status").textContent.includes("could not be loaded")'); } catch { return false; } }, "failed collection");
  assert.equal(await evaluate('document.querySelector("#media-type-filter").hidden'), true);
  assert.equal(await evaluate('document.querySelector("#verification-filter").hidden'), true);
  assert.equal(await evaluate('document.querySelector("#search").value'), "");
  assert.equal(await evaluate('document.querySelector("#media-type").value'), "");
  assert.equal(await evaluate('document.querySelector("#verification").value'), "");
  assert.equal(await evaluate('document.querySelector("#hosted-only").checked'), false);
  assert.equal(await evaluate('document.querySelector("#filter-badge").hidden'), true);
  assert.equal(await evaluate('document.querySelector("#collection-kind").textContent'), "");
  assert.equal(await evaluate('document.querySelector("#collection-local-note").hidden'), true);
});
