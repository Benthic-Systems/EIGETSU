import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp, readFile, realpath, rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {browserAssets} from "../tools/modules.mjs";
import {g1m} from "./fixtures.mjs";

const source = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src");
const website = path.resolve(source, "../../../website");
const filePayloads = [["Synthetic/asset_284ce16d.g1m", g1m({})]];

test("Folder disclosure focus is preserved across connect and disconnect", {timeout:180000}, async t => {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "folder-disclosure-focus-"));
  const server = createServer(async (req, res) => {
    const name = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname).replace(/^\/+/, "");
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
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("folder-disclosure-focus-")) throw new Error("Unexpected profile path");
    await rm(actual, {recursive: true, force: true, maxRetries: 6, retryDelay: 200});
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  launched = await launchChromium(executable, profile);
  cdp = await connectCDP(launched.endpoint);
  const {targetId} = await cdp.call("Target.createTarget", {url: "about:blank"});
  const {sessionId} = await cdp.call("Target.attachToTarget", {targetId, flatten: true});
  const send = (method, params = {}) => cdp.call(method, params, sessionId);
  const evaluate = async expression => {
    const result = await send("Runtime.evaluate", {expression, returnByValue: true, awaitPromise: true});
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  };
  await send("Page.enable"); await send("Runtime.enable");
  await send("Page.navigate", {url: "http://127.0.0.1:" + server.address().port + "/index.html"});
  await waitFor(() => evaluate('!!document.querySelector("#viewer-start-choose") && !document.querySelector("#folder-remember")?.disabled'), "viewer init");

  await evaluate('document.querySelector("#viewer-start-choose").focus(); true');
  const transfer = filePayloads.map(([p, b]) => [p, b.toString("base64")]);
  await evaluate(`(()=>{const dt=new DataTransfer();for(const [path,bytes] of ${JSON.stringify(transfer)}){const file=new File([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))],path.split("/").pop(),{lastModified:1700000000000});Object.defineProperty(file,"webkitRelativePath",{value:path});dt.items.add(file)}const input=document.querySelector("#folder-input");input.files=dt.files;input.dispatchEvent(new Event("change",{bubbles:true}));return true})()`);
  await waitFor(() => evaluate('document.querySelector("#folder-panel").dataset.connected === "true" && !document.querySelector("#folder-clear").hidden'), "connected", 45000);

  const connectedFocus = await evaluate('(() => { const a=document.activeElement, s=document.querySelector("#folder-management > summary"); return a===s; })()');
  assert.equal(connectedFocus, true, "connect moves focus to the disclosure summary");

  await evaluate('document.querySelector("#folder-clear").click(); true');
  await waitFor(() => evaluate('document.querySelector("#folder-panel").dataset.connected === "false"'), "disconnected", 45000);

  const disconnectedFocus = await evaluate('(() => { const a=document.activeElement, s=document.querySelector("#folder-management > summary"); return a===s; })()');
  assert.equal(disconnectedFocus, true, "disconnect preserves disclosure focus");
  await evaluate('document.querySelector("#folder-choose").focus(); true');
  await evaluate('const s=document.querySelector("#search"); s.value=""; s.dispatchEvent(new Event("input",{bubbles:true})); true');
  await new Promise(r => setTimeout(r, 100));
  const repeatedFocus = await evaluate('document.querySelector("#folder-management")?.contains(document.activeElement) === true');
  assert.equal(repeatedFocus, true, "repeated disconnected update keeps focus in the disclosure");

  const insideWelcome = await evaluate('document.querySelector("#viewer-start")?.contains(document.querySelector("#folder-management")) === true');
  assert.equal(insideWelcome, true, "disclosure returns inside the welcome card");
});