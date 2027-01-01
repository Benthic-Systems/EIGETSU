// SPDX-License-Identifier: GPL-3.0-only
// Round VI state-integrity reproduction with explicit synthetic fixtures only.
// No game data, no remote calls; permission states are injected in the browser.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp, readFile, realpath, rm} from "node:fs/promises";
import {createHash} from "node:crypto";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {browserAssets} from "../tools/modules.mjs";
import {g1m, g1t, syntheticG1A} from "./fixtures.mjs";

const source = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src");
const website = path.resolve(source, "../../../website");

// Explicit synthetic folder: 2 browsable assets and 2 non-browsable motion files.
// The saved snapshot stores all 4 indexed entries; only the 2 browsable kinds
// appear in the folder rail and in "browsable files".
const modelBytes = g1m({});
const textureBytes = g1t({});
const motionBytes = syntheticG1A();
const modelSha = createHash("sha256").update(modelBytes).digest("hex");
const fixtureFiles = [
  ["Synthetic/11111111.g1m", modelBytes],
  ["Synthetic/22222222.g1t", textureBytes],
  ["Synthetic/33333333.g1a", motionBytes],
  ["Synthetic/44444444.g1a", motionBytes]
];

test("Round VI state integrity: saved-index scope, identity scope, returning welcome", {timeout:240000}, async t => {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "eigetsu-r6-state-"));
  const server = createServer(async (req, res) => {
    const name = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname).replace(/^\/+/, "") || "index.html";
    if (req.method !== "GET" || (!browserAssets.has(name) && !name.startsWith("shared/"))) { res.writeHead(404).end(); return; }
    try {
      const bytes = name.startsWith("shared/") ? await readFile(path.resolve(website, name)) : await readFile(path.resolve(source, name));
      const mime = name.endsWith(".css") ? "text/css; charset=utf-8" : name.endsWith(".js") ? "text/javascript; charset=utf-8" : name.endsWith(".svg") ? "image/svg+xml" : browserAssets.get(name);
      res.writeHead(200, {"Content-Type": mime, "Cache-Control": "no-store"}).end(bytes);
    } catch { res.writeHead(404).end(); }
  });
  let launched, cdp;
  t.after(async () => {
    if (cdp) { try { await cdp.call("Browser.close"); } catch {} cdp.close(); }
    if (launched?.browser && launched.browser.exitCode === null && launched.browser.signalCode === null) launched.browser.kill();
    if (launched) await Promise.race([launched.exited, new Promise(r => setTimeout(r, 3000))]);
    server.closeAllConnections(); await new Promise(r => server.close(r));
    const actual = await realpath(profile), parent = await realpath(os.tmpdir());
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("eigetsu-r6-state-")) throw Error("Unexpected profile path");
    await rm(actual, {recursive:true, force:true, maxRetries:6, retryDelay:200});
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const origin = "http://127.0.0.1:" + server.address().port + "/";
  launched = await launchChromium(executable, profile);
  cdp = await connectCDP(launched.endpoint);
  const {targetId} = await cdp.call("Target.createTarget", {url:"about:blank"});
  const {sessionId} = await cdp.call("Target.attachToTarget", {targetId, flatten:true});
  const send = (method, params = {}) => cdp.call(method, params, sessionId);
  const evaluate = async expression => {
    const result = await send("Runtime.evaluate", {expression, returnByValue:true, awaitPromise:true});
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  };
  const navigate = async query => {
    await send("Page.navigate", {url: origin + query});
    await waitFor(() => evaluate('!!document.querySelector("#viewer-start-choose") && !document.querySelector("#folder-remember")?.disabled'), "viewer init", 30000);
  };
  await send("Page.enable"); await send("Runtime.enable");

  // 1. Saved-index and browser counts are different, legitimate scopes.
  await t.test("saved-index browsable count vs all indexed entries", async () => {
    await navigate("?r6=counts");
    const transfer = fixtureFiles.map(([p, b]) => [p, b.toString("base64")]);
    await evaluate(`(()=>{
      const dt=new DataTransfer();
      for(const [path,bytes] of ${JSON.stringify(transfer)}){
        const file=new File([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))],path.split("/").pop(),{lastModified:1700000000000});
        Object.defineProperty(file,"webkitRelativePath",{value:path});dt.items.add(file);
      }
      const input=document.querySelector("#folder-input");input.files=dt.files;input.dispatchEvent(new Event("change",{bubbles:true}));return true;
    })()`);
    await waitFor(() => evaluate('document.querySelector("#folder-panel").dataset.connected==="true" && document.querySelectorAll("#library-list .asset-row").length===2'), "synthetic folder connected", 45000);
    const connected = await evaluate('({cache:document.querySelector("#status-cache").textContent,scope:document.querySelector("#status-cache-scope").textContent,all:document.querySelector("#folder-category-all-count").textContent,rows:document.querySelectorAll("#library-list .asset-row").length,status:document.querySelector("#folder-status").textContent})');
    assert.match(connected.cache, /^Saved index · 2 browsable files$/);
    assert.match(connected.scope, /2 browsable files.*4 indexed entries, plus 0 linking databases/);
    assert.equal(connected.all, "2");
    assert.equal(connected.rows, 2);
    const note = await evaluate('(()=>{const d=document.querySelector("#folder-management"); d.open=true; const n=d.querySelector(".viewer-start-advanced-note"); const r=n.getBoundingClientRect(); const info={inPanel:!!d.closest("#folder-panel"), visible:r.width>0&&r.height>0,text:n.textContent};d.open=false;return info;})()');
    assert.equal(note.inPanel, true, "connected folder settings remain in the folder panel");
    assert.equal(note.visible, true, "connected folder notes visible when opened");
    assert.match(note.text, /Unsupported or damaged archives are reported during indexing/i, "connected folder retains indexing limitation");
    // A saved index write must have occurred; check authoritative scope after reload.
    await waitFor(() => evaluate('document.querySelector("#folder-storage-status").textContent.includes("remembered on this device")'), "index remembered", 30000);
    await navigate("?r6=counts-reload");
    await waitFor(() => evaluate('document.querySelector("#status-cache").textContent.includes("2 browsable files")'), "saved index restored", 30000);
    await evaluate('document.querySelector("#folder-tab").click();true');
    await waitFor(() => evaluate('document.querySelectorAll("#library-list .asset-row").length===2'), "saved rows listed", 15000);
    const restored = await evaluate('({cache:document.querySelector("#status-cache").textContent,scope:document.querySelector("#status-cache-scope").textContent,status:document.querySelector("#folder-status").textContent,rows:document.querySelectorAll("#library-list .asset-row").length,all:document.querySelector("#folder-category-all-count").textContent})');
    assert.match(restored.cache, /^Saved index · 2 browsable files$/);
    assert.match(restored.scope, /4 indexed entries, plus 0 linking databases/);
    assert.match(restored.status, /Showing 4 saved index entries/);
    assert.equal(restored.rows, 2);
    assert.equal(restored.all, "2");
  });

  // 2. Returning-user welcome: visible saved-folder status + recovery action.
  await t.test("returning-user welcome exposes saved index and permission status near tiles", async () => {
    // A real origin-private directory handle is stored in IndexedDB; permission
    // responses are injected in the page so startup sees an expired grant.
    await send("Page.addScriptToEvaluateOnNewDocument", {source: `
      (() => {
        const proto = globalThis.FileSystemDirectoryHandle?.prototype;
        if (proto && !proto.__r6Patched) {
          proto.__r6Patched = true;
          window.__r6Requests = 0;
          proto.queryPermission = async () => sessionStorage.getItem("r6Query") || "granted";
          proto.requestPermission = async () => {
            window.__r6Requests++;
            return sessionStorage.getItem("r6Request") || "granted";
          };
          window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle("SyntheticGame");
        }
      })();
    `});
    await navigate("?r6=returning-handle");
    await evaluate(`(async () => {
      sessionStorage.setItem("r6Query","granted");sessionStorage.setItem("r6Request","granted");
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle("SyntheticGame", {create:true});
      for (const [path, bytes] of ${JSON.stringify(fixtureFiles.map(([p,b])=>[p,b.toString("base64")]))}) {
        const name = path.split("/").pop();
        const fh = await dir.getFileHandle(name, {create:true});
        const w = await fh.createWritable();
        await w.write(Uint8Array.from(atob(bytes), c=>c.charCodeAt(0)));
        await w.close();
      }
      window.showDirectoryPicker = async () => dir;
      document.querySelector("#viewer-start-choose").click();
      return true;
    })()`);
    await waitFor(() => evaluate('document.querySelector("#folder-panel").dataset.connected==="true" && document.querySelector("#folder-storage-status").textContent.includes("remembered on this device")'), "handle folder connected and remembered", 45000);
    assert.equal(await evaluate('document.querySelector("#viewer-start-saved").hidden'), true, "connected welcome hides saved-folder line");
    await evaluate('sessionStorage.setItem("r6Query","prompt");sessionStorage.setItem("r6Request","granted");window.__r6Requests=0;true');
    await navigate("?r6=returning");
    await waitFor(() => evaluate('!document.querySelector("#viewer-start-saved").hidden && !document.querySelector("#viewer-start-reconnect").hidden && /Allow folder access/.test(document.querySelector("#viewer-start-reconnect").textContent)'), "visible returning-user recovery action", 30000);
    const welcome = await evaluate('({tiles:[...document.querySelectorAll(".viewer-start-tiles button")].map(b=>b.querySelector(".viewer-entry-tile-title").textContent.trim()),savedLine:document.querySelector("#viewer-start-saved-status").textContent,savedAction:document.querySelector("#viewer-start-reconnect").textContent,reconnect:document.querySelector("#folder-reconnect").textContent,storage:document.querySelector("#folder-storage-status").textContent,status:document.querySelector("#folder-status").textContent,cache:document.querySelector("#status-cache").textContent,settingsOpen:document.querySelector("#folder-management").open,remember:document.querySelector("#folder-remember").checked,forgetHidden:document.querySelector("#folder-forget").hidden,cancelHidden:document.querySelector("#folder-cancel").hidden,clearHidden:document.querySelector("#folder-clear").hidden,requests:window.__r6Requests,ids:[...document.querySelectorAll("[id]")].map(e=>e.id)})');
    assert.deepEqual(welcome.tiles, ["Open game folder", "Open individual files"]);
    assert.equal(welcome.savedAction, "Allow folder access");
    assert.equal(welcome.savedAction, welcome.reconnect, "welcome action mirrors existing reconnect label");
    assert.match(welcome.savedLine, /Saved folder: SyntheticGame · Permission needed to reconnect\./);
    assert.equal(welcome.settingsOpen, false, "recovery action is visible without opening settings");
    assert.equal(welcome.requests, 0, "startup queried permission only; no prompt auto-trigger");
    assert.equal(new Set(welcome.ids).size, welcome.ids.length, "no duplicate IDs");
    assert.equal(welcome.remember, true);
    assert.equal(welcome.forgetHidden, false);
    assert.equal(welcome.cancelHidden, true);
    assert.equal(welcome.clearHidden, true);
    // Keyboard focus and mobile layout of the visible recovery control.
    await evaluate('document.querySelector("#viewer-start-reconnect").focus();true');
    await send("Input.dispatchKeyEvent", {type:"keyDown", key:"Tab"});
    await send("Input.dispatchKeyEvent", {type:"keyUp", key:"Tab"});
    assert.equal(await evaluate('document.activeElement.id'), "viewer-start-choose", "welcome recovery action comes directly before the first-run choices in keyboard order");
    await send("Emulation.setDeviceMetricsOverride", {width:390,height:844,deviceScaleFactor:1,mobile:true});
    const mobile = await evaluate('(() => {const b=document.querySelector("#viewer-start-reconnect"),p=document.querySelector("#viewer-start-saved-status"),r=b.getBoundingClientRect(),s=p.getBoundingClientRect();return {visible:!document.querySelector("#viewer-start-saved").hidden&&r.width>0&&s.width>0,width:r.width,inside:r.right<=innerWidth+1&&s.right<=innerWidth+1,fullWidth:r.width>=s.width-2,scrollWidth:document.documentElement.scrollWidth}})()');
    assert.equal(mobile.visible, true, "recovery control visible at 390px");
    assert.equal(mobile.inside, true, "status and action fit within mobile viewport");
    assert.equal(mobile.fullWidth, true, "mobile recovery action uses full width");
    assert.ok(mobile.scrollWidth <= 391, "no horizontal overflow at 390px");
    await send("Emulation.setDeviceMetricsOverride", {width:1280,height:900,deviceScaleFactor:1,mobile:false});
    // Saved index is authoritative and browsable while permission is expired.
    await evaluate('document.querySelector("#folder-tab").click();true');
    await waitFor(() => evaluate('document.querySelectorAll("#library-list .asset-row").length===2'), "authoritative saved index listed", 15000);
    assert.equal(await evaluate('document.querySelector("#status-cache").textContent'), "Saved index · 2 browsable files");
    // Click the visible welcome recovery control (reuses reconnectFolder): denied.
    await evaluate('sessionStorage.setItem("r6Request","denied");true');
    await evaluate('document.querySelector("#viewer-start-reconnect").click();true');
    await waitFor(() => evaluate('/access was not granted|blocked/.test(document.querySelector("#folder-storage-status").textContent + " " + document.querySelector("#folder-status").textContent)'), "denied permission via welcome control", 15000);
    assert.equal(await evaluate('document.querySelector("#viewer-start-saved").hidden'), false, "saved-folder line remains visible when denied");
    assert.equal(await evaluate('document.querySelector("#viewer-start-reconnect").textContent'), "Re-select game folder");
    // Click the visible welcome control again with granted permission: reconnect/resume.
    await evaluate('sessionStorage.setItem("r6Request","granted");document.querySelector("#viewer-start-reconnect").click();true');
    await waitFor(() => evaluate('document.querySelector("#folder-panel").dataset.connected==="true" && !document.querySelector("#folder-clear").hidden'), "reconnected via welcome control", 45000);
    assert.equal(await evaluate('document.querySelector("#viewer-start-saved").hidden'), true, "welcome line hides when connected");
    assert.equal(await evaluate('document.querySelector("#folder-cancel").hidden'), true);
    await evaluate('document.querySelector("#folder-clear").click();true');
    await waitFor(() => evaluate('document.querySelector("#folder-panel").dataset.connected==="false"'), "cleared session folder", 15000);
    assert.match(await evaluate('document.querySelector("#folder-status").textContent'), /Showing 4 saved index entries/);
    await evaluate('document.querySelector("#folder-forget").click();true');
    await waitFor(() => evaluate('document.querySelector("#folder-storage-status").textContent.includes("removed from this browser")'), "saved folder forgotten", 15000);
    assert.equal(await evaluate('document.querySelector("#viewer-start-saved").hidden'), true, "first-time welcome restored after forget");
    assert.equal(await evaluate('document.querySelector("#folder-reconnect").hidden'), true);
    assert.equal(await evaluate('document.querySelector("#status-cache").textContent'), "Index not saved");
  });

  // 2b. Metadata-only saved index (no handle) offers Re-select game folder on welcome.
  await t.test("no-handle saved index shows reselect action on welcome", async () => {
    const {browserContextId} = await cdp.call("Target.createBrowserContext");
    const {targetId: t2} = await cdp.call("Target.createTarget", {url:"about:blank", browserContextId});
    const {sessionId: s2} = await cdp.call("Target.attachToTarget", {targetId:t2, flatten:true});
    const send2 = (m, p = {}) => cdp.call(m, p, s2);
    const ev = async expression => {
      const result = await send2("Runtime.evaluate", {expression, returnByValue:true, awaitPromise:true});
      if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
      return result.result.value;
    };
    await send2("Page.enable"); await send2("Runtime.enable");
    await send2("Page.navigate", {url: origin + "?r6=no-handle"});
    await waitFor(() => ev('!!document.querySelector("#viewer-start-choose") && !document.querySelector("#folder-remember")?.disabled'), "no-handle context init", 30000);
    assert.equal(await ev('document.querySelector("#viewer-start-saved").hidden'), true, "first-time welcome hides saved-folder line");
    await ev(`(async () => {
      const m = await import("./folder-store.js");
      const store = m.createFolderStore(), state = await store.state();
      await store.save(m.folderSnapshot("SavedOnly", [
        {key:"saved-1", name:"11111111.g1m", ext:"g1m", path:"SavedOnly/11111111.g1m", fileId:"11111111"}
      ], false), null, state.revision);
      return true;
    })()`);
    await send2("Page.navigate", {url: origin + "?r6=no-handle-reload"});
    await waitFor(() => ev('!!document.querySelector("#viewer-start-choose") && !document.querySelector("#folder-remember")?.disabled'), "no-handle reload init", 30000);
    await waitFor(() => ev('(() => {const line=document.querySelector("#viewer-start-saved"),action=document.querySelector("#viewer-start-reconnect");return !!line&&!line.hidden&&!!action&&action.textContent==="Re-select game folder";})()'), "reselect action on welcome", 30000);
    const line = await ev('({status:document.querySelector("#viewer-start-saved-status").textContent,cache:document.querySelector("#status-cache").textContent})');
    assert.match(line.status, /Saved folder: SavedOnly · Saved local index ready to reconnect\./);
    assert.match(line.cache, /1 browsable files/);
    await ev('window.__pickerCalls=0;window.showDirectoryPicker=async()=>{window.__pickerCalls++;throw new DOMException("cancel","AbortError");};document.querySelector("#viewer-start-reconnect").click();true');
    assert.equal(await ev('window.__pickerCalls'), 1, "welcome reselect action invokes the existing reselect handler");
    await cdp.call("Target.disposeBrowserContext", {browserContextId});
  });

  // 3. Preview verified local SHA match vs Research catalog-selection identity.
  await t.test("Preview SHA-256 file match and Research catalog identity are separate scopes", async () => {
    const {browserContextId} = await cdp.call("Target.createBrowserContext");
    const {targetId: t2} = await cdp.call("Target.createTarget", {url:"about:blank", browserContextId});
    const {sessionId: s2} = await cdp.call("Target.attachToTarget", {targetId:t2, flatten:true});
    const send2 = (m, p = {}) => cdp.call(m, p, s2);
    const ev = async expression => {
      const result = await send2("Runtime.evaluate", {expression, returnByValue:true, awaitPromise:true});
      if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
      return result.result.value;
    };
    await send2("Page.enable"); await send2("Runtime.enable");
    await send2("Page.navigate", {url: origin + "?r6=identity"});
    await waitFor(() => ev('!!document.querySelector("#label-model") && !document.querySelector("#folder-remember")?.disabled'), "identity context init", 30000);
    await ev(`(() => {
      window.__digestCalls = 0;
      const native = crypto.subtle.digest.bind(crypto.subtle);
      Object.defineProperty(crypto.subtle, "digest", {configurable:true, writable:true, value:(...a)=>{window.__digestCalls++;return native(...a);}});
      const data=Uint8Array.from(atob(${JSON.stringify(modelBytes.toString("base64"))}),c=>c.charCodeAt(0));
      const dt=new DataTransfer();dt.items.add(new File([data],"11111111.g1m"));
      const input=document.querySelector("#file-input");input.files=dt.files;input.dispatchEvent(new Event("change"));return true;
    })()`);
    await waitFor(() => ev('document.querySelector("#asset-title").textContent==="11111111.g1m"'), "local G1M open", 15000);
    // Create a personal label for the opened synthetic file (user assessment, not character identity).
    await ev('document.querySelector("#label-model").click();true');
    await ev(`(() => {
      document.querySelector("#label-name").value="Synthetic verified fixture";
      document.querySelector("#label-evidence").value="Synthetic test label only; not a character identification.";
      document.querySelector("#label-form").requestSubmit();
      const again=new DataTransfer();again.items.add(new File([Uint8Array.from(atob(${JSON.stringify(modelBytes.toString("base64"))}),c=>c.charCodeAt(0))],"11111111.g1m"));
      const fi=document.querySelector("#file-input");fi.files=again.files;fi.dispatchEvent(new Event("change"));
      return true;
    })()`);
    await waitFor(() => ev('document.querySelector("#identity-badge").textContent.includes("SHA-256 match")'), "Preview SHA-256 match", 15000);
    const preview = await ev('({badge:document.querySelector("#identity-badge").textContent,catalogStatus:document.querySelector("#catalog-status").textContent,guide:document.querySelector("#catalog-guide-disclosure").textContent})');
    assert.match(preview.badge, /Synthetic verified fixture · SHA-256 match/);
    assert.equal(preview.catalogStatus, "Personal label");
    assert.match(preview.guide, /File ID hints and embedded names do not prove character identity/);
    // Research mode: catalog identity is the selected catalog entry; none is selected.
    await ev('document.querySelector("#mode-research").click();true');
    await waitFor(() => ev('document.querySelector("#research-area").hidden===false'), "research mode", 15000);
    const before = await ev('window.__digestCalls');
    const research = await ev('({source:document.querySelector("#research-catalog-source").textContent,hash:document.querySelector("#research-catalog-hash").textContent,hashSource:document.querySelector("#research-catalog-hash-source").textContent,collHash:document.querySelector("#research-coll-hash").textContent,calls:window.__digestCalls})');
    assert.equal(research.source, "None");
    assert.equal(research.hash, "Not computed");
    assert.equal(research.hashSource, "unavailable");
    assert.equal(research.collHash, "Not computed", "no COLL family is displayed for this synthetic model");
    assert.equal(research.calls, before, "Research mode computes no new hash");
    await cdp.call("Target.disposeBrowserContext", {browserContextId});
  });
});
