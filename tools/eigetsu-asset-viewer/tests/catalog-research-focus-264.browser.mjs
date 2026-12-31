// SPDX-License-Identifier: GPL-3.0-only
// Runs against an isolated headless Chromium profile with no external packages.
import test from "node:test";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createServer} from "node:http";
import {access, mkdir, mkdtemp, readFile, realpath, rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {connectCDP, findChromium, waitFor} from "../tools/browser-harness.mjs";
import {readBrowserAsset} from "../tools/browser-assets.mjs";
import {browserAssets as assets} from "../tools/modules.mjs";


test("Catalog Research-only candidate variants accept keyboard input (#264)", {timeout:120000}, async t => {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "eigetsu-browser-test-"));
  const server = createServer(async (req, res) => {
    const pathname = new URL(req.url, "http://127.0.0.1").pathname;
    if(req.method==="GET"&&pathname==="/folder-fixture"){
      res.writeHead(200,{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"}).end("<!doctype html><title>Folder fixture</title>");
      return;
    }
    const name = (pathname.startsWith("/viewer/") ? pathname.slice(8) : pathname.slice(1)) || "index.html";
    if (req.method !== "GET" || !assets.has(name)) { res.writeHead(404).end(); return; }
    try {
      let bytes;
      if (name.startsWith("fonts/")) {
        try { bytes = await readFile(new URL("../" + name, import.meta.url)); }
        catch (e) {
          if (e.code !== "ENOENT") throw e;
          bytes = await readFile(new URL("../../../website/" + name, import.meta.url));
        }
      } else bytes = await readBrowserAsset(name, import.meta.url);
      res.writeHead(200, {"Content-Type":assets.get(name), "Cache-Control":"no-store"}).end(bytes);
    } catch { res.writeHead(500).end(); }
  });
  let browser, cdp, exited, spawnError, stderr = "";
  t.after(async () => {
    if (cdp) {
      try { await cdp.call("Browser.close"); } catch {}
      cdp.close();
    }
    if (browser && browser.exitCode === null && browser.signalCode === null) browser.kill();
    if (exited) await Promise.race([exited, delay(3000, undefined, {ref:false})]);
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    const actual = await realpath(profile);
    const parent = await realpath(os.tmpdir());
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("eigetsu-browser-test-")) {
      throw new Error("Refusing to remove an unexpected browser profile path.");
    }
    await rm(actual, {recursive:true, force:true, maxRetries:6, retryDelay:200});
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  browser = spawn(executable, [
    "--headless=new", "--no-first-run", "--no-default-browser-check", "--disable-extensions",
    "--disable-background-networking", "--disable-component-update", "--disable-default-apps",
    "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=0",
    "--user-data-dir=" + profile, "about:blank"
  ], {stdio:["ignore", "ignore", "pipe"], windowsHide:true});
  browser.stderr.on("data", chunk => { stderr = (stderr + chunk.toString()).slice(-2000); });
  browser.on("error", error => { spawnError = error; });
  exited = new Promise(resolve => { browser.once("exit", resolve); browser.once("error", resolve); });
  const endpoint = await waitFor(async () => {
    if (spawnError) throw spawnError;
    // Windows launchers can exit successfully before the browser writes its
    // debugging port. Keep waiting for DevToolsActivePort in that case.
    if ((browser.exitCode !== null && browser.exitCode !== 0) || browser.signalCode !== null) {
      throw new Error("Chromium exited before starting: " + stderr);
    }
    try {
      const [port, route] = (await readFile(path.join(profile, "DevToolsActivePort"), "utf8")).trim().split(/\r?\n/);
      return /^\d+$/.test(port) && route?.startsWith("/devtools/browser/") ?
        "ws://127.0.0.1:" + port + route : false;
    } catch { return false; }
  }, "Chromium debugging endpoint", 20000);
  cdp = await connectCDP(endpoint);
  const {targetId} = await cdp.call("Target.createTarget", {url:"about:blank"});
  const {sessionId} = await cdp.call("Target.attachToTarget", {targetId, flatten:true});
  const send = (method, params) => cdp.call(method, params, sessionId);
  const evaluate = async expression => {
    const response = await send("Runtime.evaluate", {expression, returnByValue:true, awaitPromise:true});
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.text);
    return response.result.value;
  };
  let downloads=0;
  const downloadExport=async (button,name)=>{
    const directory=path.join(profile,"download-"+(++downloads));
    await mkdir(directory);
    await cdp.call("Browser.setDownloadBehavior",{behavior:"allow",downloadPath:directory});
    await evaluate('document.querySelector('+JSON.stringify("#"+button)+').click()');
    return waitFor(async()=>{
      try{return await readFile(path.join(directory,name),"utf8");}catch{return false;}
    },name+" download");
  };
  const key = async (key, code, virtualKey) => {
    const fields = {key, code, windowsVirtualKeyCode:virtualKey, nativeVirtualKeyCode:virtualKey};
    await send("Input.dispatchKeyEvent", {type:"keyDown", ...fields, ...(key === "Enter" ? {text:"\r"} : {})});
    await send("Input.dispatchKeyEvent", {type:"keyUp", ...fields});
  };
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Page.getFrameTree");
  const nav = await send("Page.navigate", {url:"http://127.0.0.1:" + server.address().port + "/"});
  if (nav.errorText) throw new Error(nav.errorText);
  await waitFor(async () => {
    try { return await evaluate('document.querySelector("#folder-tab")?.getAttribute("aria-pressed") === "true"'); }
    catch { return false; }
  }, "viewer initialization");

  // Standard mode: identified assets and local cinematic remain visible; scene references and DLC candidates are Research-only.
  await evaluate('document.querySelector("#catalog-tab").focus()');
  await key("Enter", "Enter", 13);
  await waitFor(() => evaluate('document.querySelector("#catalog-tab").getAttribute("aria-pressed") === "true"'), "Catalog");
  await evaluate('document.querySelector("#search").focus()');
  // Tab reaches the catalog rows (filter controls may sit between search and the list).
  for (let i = 0; i < 8; i++) { await key("Tab", "Tab", 9); if (await evaluate('document.activeElement.classList?.contains("asset-row")')) break; }
  assert.equal(await evaluate('document.activeElement.querySelector(".asset-name")?.textContent'), "Archer", "First alphabetically sorted identified character must be keyboard accessible");
  const standardRows = await evaluate('[...document.querySelectorAll("#library-list .asset-row")].map(row=>({name:row.querySelector(".asset-name")?.textContent||"",kind:row.querySelector(".asset-kind")?.textContent||"",variant:row.querySelector(".asset-variant")?.textContent||""}))');
  assert.ok(standardRows.some(row=>row.name==="Saber"), "Identified Saber remains in Standard");
  assert.ok(!standardRows.some(row=>/Saber scene reference/.test(row.name)), "Scene reference is Research-only");
  assert.ok(standardRows.some(row=>/A Wish/.test(row.name)), "Local cinematic remains in Standard");
  assert.ok(!standardRows.some(row=>/DLC scene reference|Strongest candidate|Linked LOD candidate|Seated candidate|Kneeling candidate/.test(row.name+" "+row.kind+" "+row.variant)), "Unverified scene and candidate entries are Research-only");

  // Research mode retains the four unverified candidates before the scene reference, after identified assets.
  await evaluate('document.querySelector("#mode-research").click()');
  await waitFor(() => evaluate('document.querySelector("#mode-research").getAttribute("aria-pressed") === "true"'), "research mode");
  await evaluate('document.querySelector("#search").focus()');
  for (let i = 0; i < 8; i++) { await key("Tab", "Tab", 9); if (await evaluate('document.activeElement.classList?.contains("asset-row")')) break; }
  assert.equal(await evaluate('document.activeElement.querySelector(".asset-name")?.textContent'), "Archer");
  const researchRowCount = await evaluate('document.querySelectorAll("#library-list .asset-row").length');
  for (let i = 0; i < researchRowCount; i++) { if (await evaluate('/Strongest candidate/.test(document.activeElement.querySelector(".asset-variant")?.textContent||"")')) break; await key("Tab", "Tab", 9); }
  assert.match(await evaluate('document.activeElement.querySelector(".asset-variant")?.textContent'), /Strongest candidate/);
  assert.equal(await evaluate('document.activeElement.querySelector(".asset-name")?.textContent'), "Saber DLC candidate");
  await key("Tab", "Tab", 9);
  assert.match(await evaluate('document.activeElement.querySelector(".asset-variant")?.textContent'), /Linked LOD candidate/);
  await key("Enter", "Enter", 13);
  const selected = await evaluate('({kind:document.activeElement.querySelector(".asset-variant")?.textContent, current:document.activeElement.getAttribute("aria-current"), detail:document.querySelector("#catalog-subtitle").textContent})');
  assert.match(selected.kind || "", /Linked LOD candidate/);
  assert.equal(selected.current, "true");
  assert.match(selected.detail, /Linked LOD candidate/);
  await key("Tab", "Tab", 9);
  assert.match(await evaluate('document.activeElement.querySelector(".asset-variant")?.textContent'), /Seated candidate/);
  await key("Tab", "Tab", 9);
  assert.match(await evaluate('document.activeElement.querySelector(".asset-variant")?.textContent'), /Kneeling candidate/);
  const researchKinds = await evaluate('[...document.querySelectorAll("#library-list .asset-row .asset-variant")].map(x=>x.textContent)');
  assert.deepEqual(researchKinds.map(t => /DLC scene reference|Strongest|Linked LOD|Seated|Kneeling/.exec(t)?.[0] ?? null).filter(Boolean),
    ["Strongest","Linked LOD","Seated","Kneeling","DLC scene reference"],
    "Research mode keeps the four candidates before the unverified scene reference");
  await evaluate('document.querySelector("#mode-research").click()');
  await waitFor(() => evaluate('document.querySelector("#mode-research").getAttribute("aria-pressed") === "false"'), "standard mode restored");

});
