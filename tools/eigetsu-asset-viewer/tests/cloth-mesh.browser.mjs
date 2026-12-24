// SPDX-License-Identifier: GPL-3.0-only
// Browser regression: a NUN cloth solver submesh is listed, is not drawn by
// default, and a cloth-only asset previews its raw streams only on request.
// Synthetic G1M fixtures only; no game data.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp, readFile, realpath, rm, writeFile} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {readBrowserAsset} from "../tools/browser-assets.mjs";
import {g1m, g1mx, g1t, nunoFixture} from "./fixtures.mjs";
import {browserAssets as assets} from "../tools/modules.mjs";

const primitive={primitive:3,vertexStart:0,vertexCount:4,indexStart:0,indexCount:6};

test("cloth solver submeshes are listed and drawn only on request", {timeout:120000}, async t => {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "eigetsu-cloth-mesh-"));
  const mixed = path.join(profile, "mixed.g1m");
  await writeFile(mixed, g1m({submeshes:[{paletteIndex:0,primitives:[primitive]},{paletteIndex:0,primitives:[primitive]}],
    meshGroups:[{name:"solver",kind:1,indices:[0]},{name:"body",kind:0,indices:[1]}]}));
  const clothOnly = path.join(profile, "clothOnly.g1m");
  await writeFile(clothOnly, g1m({submeshes:[{paletteIndex:0,primitives:[primitive]}],
    meshGroups:[{name:"solver",kind:1,indices:[0]}]}));
  const pack = path.join(profile, "cloth.g1mx");
  // A single NUNO5 entry with one LOD and one control point.
  const entry = Buffer.alloc(36 + 52 + 44);
  entry.writeUInt32LE(1, 8);
  entry.writeUInt32LE(1, 36);
  entry.writeUInt32LE(4, 36 + 48);
  const nuno = nunoFixture({sections:[{type:0x30005, subs:[entry]}]});
  const surface = g1m({nuno, clothStreams:true, skeleton:1,
    meshGroups:[{name:"solver",kind:1,externalID:0,indices:[0]}]});
  await writeFile(pack, g1mx([surface, g1m()]).bytes);
  const texture = path.join(profile, "texture.g1t");
  await writeFile(texture, g1t());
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
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("eigetsu-cloth-mesh-"))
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
  await send("DOM.setFileInputFiles", {files:[mixed], objectId:input.result.objectId});
  await waitFor(async () => (await evaluate('document.querySelector("#asset-title").textContent')) === "mixed.g1m", "model open");
  const state = await evaluate(`({
    notice: document.querySelector("#notice").textContent,
    diagnostics: document.querySelector("#diagnostics-list").textContent,
    clothPanelHidden: document.querySelector("#cloth-mesh-panel").hidden,
    clothSummary: document.querySelector("#cloth-mesh-summary").textContent,
    clothRows: document.querySelector("#cloth-mesh-rows").textContent,
    clothToggleDisabled: document.querySelector("#cloth-mesh-overlay").disabled,
    exportsDisabled: ["obj-export","gltf-export","dae-export","fbx-export"].map(id => document.getElementById(id).disabled),
    submeshOptions: [...document.querySelectorAll("#submesh option")].map(option => option.textContent)
  })`);
  // This warning is consolidated into the compact diagnostics chip, not the
  // prominent notice strip.
  assert.doesNotMatch(state.notice, /1 cloth solver submesh is listed but not drawn/);
  assert.match(state.diagnostics, /1 cloth solver submesh is listed but not drawn/);
  assert.match(state.diagnostics, /attachment is unresolved/);
  assert.equal(state.clothPanelHidden, false);
  assert.match(state.clothSummary, /1 submesh/);
  assert.match(state.clothSummary, /attachment unresolved/);
  assert.match(state.clothRows, /Submesh 0/);
  assert.deepEqual(state.submeshOptions, ["All submeshes", "Submesh 1"], "the cloth submesh is not a drawable choice");
  assert.deepEqual(state.exportsDisabled, [false,false,false,false]);
  assert.equal(state.clothToggleDisabled, true, "the raw preview only applies to cloth-only assets");

  // A cloth-only asset: the raw preview is off by default and draws only after
  // the explicit toggle, so nothing is ever drawn silently.
  await send("DOM.setFileInputFiles", {files:[clothOnly], objectId:input.result.objectId});
  await waitFor(async () => (await evaluate('document.querySelector("#asset-title").textContent')) === "clothOnly.g1m", "cloth-only model open");
  const readClothOnly = () => evaluate(`({
    notice: document.querySelector("#notice").textContent,
    diagnostics: document.querySelector("#diagnostics-list").textContent,
    checked: document.querySelector("#cloth-mesh-overlay").checked,
    exportsDisabled: ["obj-export","gltf-export","dae-export","fbx-export"].map(id => document.getElementById(id).disabled),
    disabled: document.querySelector("#cloth-mesh-overlay").disabled,
    summary: document.querySelector("#cloth-mesh-summary").textContent,
    submeshOptions: [...document.querySelectorAll("#submesh option")].map(option => option.textContent)
  })`);
  const before = await readClothOnly();
  assert.equal(before.checked, false, "the raw cloth preview is off by default");
  assert.equal(before.disabled, false);
  assert.deepEqual(before.exportsDisabled, [true,true,true,true]);
  // Consolidated into the diagnostics chip like the other cloth warnings.
  assert.match(before.diagnostics, /they are not drawn/);
  assert.match(before.diagnostics, /enable Cloth solver streams/);
  assert.match(before.summary, /not drawn/);
  assert.deepEqual(before.submeshOptions, ["All submeshes"]);
  await evaluate('document.querySelector("#cloth-mesh-overlay").click()');
  const after = await readClothOnly();
  assert.deepEqual(after.exportsDisabled, [true,true,true,true], "raw streams cannot be exported");
  assert.match(after.diagnostics, /raw solver streams are previewed/);
  assert.match(after.summary, /raw streams previewed/);
  assert.deepEqual(after.submeshOptions, ["All submeshes", "Submesh 0"]);

  // Switching assets hides the cloth panel and clears the raw preview opt-in.
  await send("DOM.setFileInputFiles", {files:[texture], objectId:input.result.objectId});
  await waitFor(async () => (await evaluate('document.querySelector("#asset-title").textContent')) === "texture.g1t", "texture open");
  assert.equal(await evaluate('document.querySelector("#cloth-mesh-panel").hidden'), true);
  await evaluate('[...document.querySelectorAll(".asset-row")].find(row => row.textContent.includes("clothOnly.g1m")).click()');
  const reopened = await readClothOnly();
  assert.equal(reopened.checked, false);
  assert.match(reopened.summary, /not drawn/);

  await send("DOM.setFileInputFiles", {files:[pack], objectId:input.result.objectId});
  await waitFor(() => evaluate('document.querySelector("#asset-title").textContent === "cloth.g1mx"'), "pack open");
  assert.equal(await evaluate('document.querySelector("#cloth-reconstruct-overlay").disabled'), false);
  assert.equal(await evaluate('document.querySelector("#cloth-reconstruct-overlay").checked'), true, "the reconstructed surface is on by default");
  await evaluate('document.querySelector("#wire").click()');
  for (const enabled of [false, true]) {
    await evaluate('document.querySelector("#cloth-reconstruct-overlay").click()');
    assert.equal(await evaluate('document.querySelector("#g1mx-entry-label").hidden'), false);
    assert.equal(await evaluate('document.querySelector("#wire").checked'), true);
    assert.equal(await evaluate('document.querySelector("#submesh").options.length'), enabled ? 2 : 1);
    assert.equal(await evaluate('document.querySelector("#obj-export").disabled'), true);
  }
  await evaluate('document.querySelector("#cloth-reconstruct-overlay").click()');
  assert.equal(await evaluate('document.querySelector("#cloth-reconstruct-overlay").checked'), false);
  await evaluate('document.querySelector("#g1mx-entry").value = "1"; document.querySelector("#g1mx-entry").dispatchEvent(new Event("change"))');
  assert.equal(await evaluate('document.querySelector("#cloth-reconstruct-overlay").checked'), true, "a new pack entry resets the cloth toggles to their defaults");
  assert.equal(await evaluate('document.querySelector("#cloth-mesh-panel").hidden'), true);
  assert.equal(await evaluate('document.querySelector("#obj-export").disabled'), false);
});
