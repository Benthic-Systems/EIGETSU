// SPDX-License-Identifier: GPL-3.0-only
// Browser regression: the Coherent (heuristic) model-state preset applies with
// one click on a real viewer page, is labelled a heuristic, and the existing
// mesh-group and model-state controls keep working unchanged.
// Synthetic G1M fixture only; no game data.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp, readFile, realpath, rm, writeFile} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {readBrowserAsset} from "../tools/browser-assets.mjs";
import {g1m} from "./fixtures.mjs";
import {browserAssets as assets} from "../tools/modules.mjs";

const primitive={primitive:3,vertexStart:0,vertexCount:4,indexStart:0,indexCount:6};

test("the Coherent preset applies and the existing presets are unchanged", {timeout:120000}, async t => {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "eigetsu-coherent-"));
  // Three coincident quads sharing one bone: sources 0 and 2 are one material
  // row, source 1 another. Coherent hides one duplicate without emptying a row.
  const model = path.join(profile, "coherent.g1m");
  await writeFile(model, g1m({skeleton:1, palettes:[[0]],
    submeshes:[{paletteIndex:0,primitives:[primitive]},{paletteIndex:0,primitives:[primitive]},
      {paletteIndex:0,primitives:[primitive]}],
    meshGroups:[{name:"A",kind:0,indices:[0,2]},{name:"B",kind:0,indices:[1]}]}));
  const server = createServer(async (req, res) => {
    const pathname = new URL(req.url, "http://127.0.0.1").pathname;
    const name = pathname.slice(1) || "index.html";
    if (req.method !== "GET" || !assets.has(name)) { res.writeHead(404).end(); return; }
    try {
      let bytes;
      if (name.startsWith("fonts/")) {
        try { bytes = await readFile(new URL("../" + name, import.meta.url)); }
        catch (error) {
          if (error.code !== "ENOENT") throw error;
          bytes = await readFile(new URL("../../../website/" + name, import.meta.url));
        }
      } else bytes = await readBrowserAsset(name, import.meta.url);
      res.writeHead(200, {"Content-Type":assets.get(name), "Cache-Control":"no-store"}).end(bytes);
    } catch { res.writeHead(500).end(); }
  });
  let launched = null, cdp = null;
  t.after(async () => {
    if (cdp) { try { await cdp.call("Browser.close"); } catch {} cdp.close(); }
    if (launched?.browser && launched.browser.exitCode === null && launched.browser.signalCode === null) launched.browser.kill();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    const actual = await realpath(profile), parent = await realpath(os.tmpdir());
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("eigetsu-coherent-"))
      throw new Error("Refusing to remove an unexpected browser profile path.");
    await rm(actual, {recursive:true, force:true, maxRetries:6, retryDelay:200});
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  launched = await launchChromium(executable, profile);
  cdp = await connectCDP(launched.endpoint);
  const {targetId} = await cdp.call("Target.createTarget", {url:"about:blank"});
  const {sessionId} = await cdp.call("Target.attachToTarget", {targetId, flatten:true});
  const send = (method, params) => cdp.call(method, params, sessionId);
  const evaluate = async expression => {
    const response = await send("Runtime.evaluate", {expression, returnByValue:true, awaitPromise:true});
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.text);
    return response.result.value;
  };
  await send("Page.enable");
  await send("Runtime.enable");
  const navigation = await send("Page.navigate", {url:"http://127.0.0.1:" + server.address().port + "/"});
  if (navigation.errorText) throw new Error(navigation.errorText);
  await waitFor(async () => {
    try { return await evaluate('document.querySelector("#folder-tab")?.getAttribute("aria-pressed") === "true"'); }
    catch { return false; }
  }, "viewer initialization");
  const input = await send("Runtime.evaluate", {expression:'document.querySelector("#file-input")'});
  await send("DOM.setFileInputFiles", {files:[model], objectId:input.result.objectId});
  await waitFor(async () => (await evaluate('document.querySelector("#asset-title").textContent')) === "coherent.g1m", "model open");
  await waitFor(() => evaluate('document.querySelector("#mesh-groups").hidden === false'), "mesh-group panel");

  // Every existing control is still present next to the new one.
  const ids = await evaluate('["mesh-state-default","mesh-state-all","mesh-state-coherent","mesh-state-custom","mesh-state-reset"].map(id => !!document.getElementById(id))');
  assert.deepEqual(ids, [true, true, true, true, true]);
  const readRows = () => evaluate('[...document.querySelectorAll(".mesh-group-row input")].map(box => box.checked)');
  const openTrees = async () => {
    await evaluate('[...document.querySelectorAll(".mesh-group-tree")].forEach(tree => { tree.open = true; })');
    await waitFor(() => evaluate('document.querySelectorAll(".mesh-submesh-row").length >= 3'), "submesh rows");
  };
  const readSubmeshes = () => evaluate('[...document.querySelectorAll(".mesh-submesh-row")].map(row => ({label:row.querySelector(".mesh-submesh-toggle span").textContent, checked:row.querySelector("input").checked}))');

  await openTrees();
  assert.deepEqual((await readSubmeshes()).map(row => row.checked), [true, true, true], "everything starts visible");

  // Coherent is a preview first: nothing is hidden until the user confirms.
  await evaluate('document.querySelector("#mesh-state-coherent").click()');
  assert.equal(await evaluate('document.querySelector("#coherent-preview").hidden'), false, "the preview opens");
  assert.match(await evaluate('document.querySelector("#coherent-preview").textContent'), /Nothing is hidden yet/);
  assert.match(await evaluate('document.querySelector("#coherent-preview").textContent'), /Heuristic - not a game-defined default/);
  await openTrees();
  assert.deepEqual((await readSubmeshes()).map(row => row.checked), [true, true, true],
    "the preview hides nothing");
  await evaluate('document.querySelector("#coherent-preview-cancel").click()');
  assert.equal(await evaluate('document.querySelector("#coherent-preview").hidden'), true);
  assert.deepEqual((await readSubmeshes()).map(row => row.checked), [true, true, true],
    "cancel leaves visibility untouched");
  await evaluate('document.querySelector("#mesh-state-coherent").click()');
  await evaluate('document.querySelector("#coherent-preview-apply").click()');
  assert.equal(await evaluate('document.querySelector("#mesh-state-coherent").getAttribute("aria-pressed")'), "true");
  const status = await evaluate('document.querySelector("#mesh-state-status").textContent');
  assert.match(status, /Coherent \(heuristic\): hid 1 of 3/);
  assert.match(status, /Heuristic - not a game-defined default/);
  assert.match(await evaluate('document.querySelector("#mesh-state-coherent").title'), /Heuristic - not a game-defined default/);
  assert.deepEqual(await readRows(), [true, true], "no row is emptied");
  await openTrees();
  // Rows are listed per group: group A holds #0 and #2, group B holds #1, so the
  // second DOM row is submesh #2 - the one hidden; keeper #0 and #1 stay visible.
  assert.deepEqual((await readSubmeshes()).map(row => row.checked), [true, false, true],
    "one duplicate is hidden; the preferred keeper (#0) and the other row stay visible");

  // Existing presets still work after the new one.
  await evaluate('document.querySelector("#mesh-group-actions").children[0].click()');
  await openTrees();
  assert.deepEqual((await readSubmeshes()).map(row => row.checked), [true, true, true], "All groups restores everything");
  await evaluate('document.querySelector("#mesh-group-actions").children[2].click()');
  assert.deepEqual(await readRows(), [false, false], "Hide all still hides every group");
  await evaluate('document.querySelector("#mesh-group-actions").children[0].click()');
  assert.deepEqual(await readRows(), [true, true], "All groups still restores every group");
  await evaluate('document.querySelector("#mesh-group-actions").children[1].click()');
  assert.deepEqual(await readRows(), [true, true], "Main groups (heuristic) keeps its fallback when no 0x20000 group exists");
  await evaluate('document.querySelector("#mesh-state-default").click()');
  await waitFor(() => evaluate('document.querySelector("#mesh-state-status").textContent.includes("Default unavailable")'), "Default fallback");
  assert.equal(await evaluate('document.querySelector("#mesh-state-all").getAttribute("aria-pressed")'), "true",
    "Default still falls back to All without a folder");
  await evaluate('document.querySelector("#mesh-state-coherent").click()');
  await evaluate('document.querySelector("#coherent-preview-apply").click()');
  await openTrees();
  const box = await send("Runtime.evaluate", {expression:'document.querySelectorAll(".mesh-submesh-row input")[1]'});
  await send("Runtime.callFunctionOn", {objectId:box.result.objectId, functionDeclaration:"function(){ this.click(); }", returnByValue:true});
  assert.equal(await evaluate('document.querySelector("#mesh-state-custom").getAttribute("aria-pressed")'), "true",
    "a manual edit after Coherent switches to Custom");
});
