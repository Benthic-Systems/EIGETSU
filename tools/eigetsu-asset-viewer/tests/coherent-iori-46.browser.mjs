// SPDX-License-Identifier: GPL-3.0-only
// Regression for the documented Iori #46 case (PR #129): the Coherent material
// guard hides #46 against #44 because their material content is byte-identical,
// even though the material indices differ (28 vs 26). This test verifies both
// halves of MASTER's decision:
//   (a) material preservation - #46's material content is carried by the
//       visible #44 (the content-based guard stays; no index-based exclusion);
//   (b) rendered-output equivalence - rendering with the Coherent mask (#46
//       hidden) produces the same pixels as the same mask with #46 forced
//       visible, with a positive control proving the comparison is sensitive.
//       Because #46 is fully occluded in the full model that comparison alone
//       could pass for unrelated surfaces, so it is paired with an isolation
//       probe: #46 alone and #44 alone each render a non-blank image and the two
//       images are pixel-identical.
// The private extraction is read in place and the test skips when absent.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {existsSync, readFileSync} from "node:fs";
import {mkdtemp, readFile, realpath, rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {readBrowserAsset} from "../tools/browser-assets.mjs";
import {browserAssets as assets} from "../tools/modules.mjs";
import {coherentPlan, materialSignature} from "../src/coherent-preset.js";
import {parseG1M} from "../src/formats.js";
import {meshGroupRows} from "../src/mesh-groups.js";

const CORPUS = process.env.EIGETSU_MODEL_STATE_CORPUS ?? "E:\\FateSR-Private-Extraction-f2daff3\\payloads";
const IORI = path.join(CORPUS, "b6e28c40", "0xb9772fd4", "000000001c50_30d1683c.g1m");
const VIEWER_SRC = new URL("../src/", import.meta.url);
const WEBSITE = new URL("../../../website/", import.meta.url);

test("Iori #46: material content survives and the render is equivalent", {timeout:600000}, async t => {
  if (!existsSync(IORI)) { t.skip("extraction not present"); return; }

  // (a) Material preservation, computed from the real file and the real plan.
  const model = parseG1M(readFileSync(IORI));
  const materialOf = new Map();
  for (const mesh of model.submeshes ?? [])
    if (!materialOf.has(mesh.sourceIndex ?? mesh.index)) materialOf.set(mesh.sourceIndex ?? mesh.index, mesh.material);
  const rows = meshGroupRows(model.meshGroups ?? [])
    .map(row => ({...row, indices:new Set([...row.indices].filter(index => materialOf.has(index)))}))
    .filter(row => row.indices.size);
  const plan = coherentPlan(model, rows);
  assert.equal(plan.hidden.has(46), true, "#46 is hidden by the documented guard");
  assert.equal(plan.hidden.has(44), false, "#44 (the keeper) stays visible");
  assert.deepEqual([...plan.hidden].sort((a, b) => a - b), [13, 29, 46], "the pinned guarded plan");
  assert.equal(materialSignature(model, materialOf.get(46)), materialSignature(model, materialOf.get(44)),
    "#46 and #44 have byte-identical material content at different indices");

  // (b) Rendered comparison in the real viewer renderer.
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "eigetsu-iori46-"));
  const server = createServer(async (req, res) => {
    const pathname = new URL(req.url, "http://127.0.0.1").pathname;
    if (pathname === "/iori.g1m.js") {
      // The app page's CSP is connect-src 'none', so the payload is handed over
      // as a same-origin ES module (script-src 'self') instead of fetch().
      const data = readFileSync(IORI);
      res.writeHead(200, {"Content-Type":"text/javascript"}).end("export const data=\"" + data.toString("base64") + "\";");
      return;
    }
    const name = pathname.slice(1) || "index.html";
    if (!assets.has(name)) { res.writeHead(404).end(); return; }
    try {
      const bytes = name.startsWith("fonts/")
        ? await readFile(new URL(name, WEBSITE))
        : await readFile(new URL(name, VIEWER_SRC));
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
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("eigetsu-iori46-"))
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
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text);
    return response.result.value;
  };
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Page.navigate", {url:"http://127.0.0.1:" + server.address().port + "/"});
  await waitFor(() => evaluate('!!document.querySelector("#file-input")'), "viewer app", 60000);

  // The page expression is written as plain source lines (no template literal)
  // so the test file stays readable and the harness stays dependency-free.
  const pageExpression = [
    "(async () => {",
    "  const [{ModelViewport},{parseG1M},{coherentPlan},{meshGroupRows}] = await Promise.all([",
    "    import('./renderer.js'), import('./formats.js'), import('./coherent-preset.js'), import('./mesh-groups.js')]);",
    "  const {data} = await import('./iori.g1m.js');",
    "  const binary = atob(data), raw = new Uint8Array(binary.length);",
    "  for (let i = 0; i < binary.length; i++) raw[i] = binary.charCodeAt(i);",
    "  const model = parseG1M(raw);",
    "  const materialOf = new Map();",
    "  for (const mesh of model.submeshes ?? [])",
    "    if (!materialOf.has(mesh.sourceIndex ?? mesh.index)) materialOf.set(mesh.sourceIndex ?? mesh.index, mesh.material);",
    "  const rows = meshGroupRows(model.meshGroups ?? [])",
    "    .map(row => ({...row, indices:new Set([...row.indices].filter(index => materialOf.has(index)))}))",
    "    .filter(row => row.indices.size);",
    "  const plan = coherentPlan(model, rows);",
    "  const canvas = document.createElement('canvas');",
    "  canvas.style.cssText = 'position:fixed;left:-1000px;top:0;width:640px;height:640px';",
    "  document.body.append(canvas);",
    "  const gl = canvas.getContext('webgl2', {alpha:false, antialias:false});",
    "  if (!gl) { canvas.remove(); return {supported:false}; }",
    "  const view = new ModelViewport(canvas);",
    "  view.grid = false;",
    "  view.setSkeleton(model.skeleton, model.palettes, model.inverseBinds);",
    "  const all = model.submeshes, source = mesh => mesh.sourceIndex ?? mesh.index;",
    "  const render = meshes => {",
    "    view.setModel(meshes);",
    "    view.box = view.fullBox; view.distance = view.fitDistance(); view.yaw = 0.6; view.pitch = -0.2; view.pan = [0,0,0];",
    "    view.draw();",
    "    const pixels = new Uint8Array(canvas.width * canvas.height * 4);",
    "    gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);",
    "    return pixels;",
    "  };",
    "  const compare = (a, b) => {",
    "    let differing = 0, maxDelta = 0;",
    "    for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); if (d) { differing++; if (d > maxDelta) maxDelta = d; } }",
    "    return {differing, maxDelta};",
    "  };",
    "  const forcedVisible = new Set(plan.hidden); forcedVisible.delete(46);",
    "  const withMask = render(all.filter(mesh => !plan.hidden.has(source(mesh))));",
    "  const with46 = render(all.filter(mesh => !forcedVisible.has(source(mesh))));",
    "  const control = render(all.filter(mesh => source(mesh) !== 48));",
    "  const allVisible = render(all);",
    "  const only = set => all.filter(mesh => set.has(source(mesh)));",
    "  const render46 = render(only(new Set([46])));",
    "  const render44 = render(only(new Set([44])));",
    "  const nonBlank = pixels => {",
    "    let n = 0;",
    "    for (let i = 0; i < pixels.length; i += 4) if (pixels[i] || pixels[i+1] || pixels[i+2]) n++;",
    "    return n;",
    "  };",
    "  return {supported:true, glError:gl.getError(), nonBlankMask:nonBlank(withMask), nonBlankAll:nonBlank(allVisible),",
    "    nonBlank46:nonBlank(render46), nonBlank44:nonBlank(render44), hidden:[...plan.hidden].sort((a,b)=>a-b),",
    "    mask_vs_forced46: compare(withMask, with46), control_vs_all: compare(control, allVisible),",
    "    isolation_46_vs_44: compare(render46, render44)};",
    "})()"
  ].join("\n");
  const result = await evaluate(pageExpression);
  assert.equal(result.supported, true, "WebGL2 is available");
  assert.equal(result.glError, 0);
  assert.deepEqual(result.hidden, [13, 29, 46], "the page computes the same Coherent plan");
  assert.ok(result.nonBlankMask > 1000, "the Coherent-mask render is non-blank");
  assert.equal(result.mask_vs_forced46.differing, 0,
    "the Coherent mask and the mask with #46 forced visible render identically");
  // #46 is fully occluded in the full model, so the comparison above could pass
  // for unrelated surfaces; the isolation probe keeps it non-vacuous.
  assert.ok(result.nonBlank46 > 1000, "#46 alone renders a non-blank image");
  assert.ok(result.nonBlank44 > 1000, "#44 alone renders a non-blank image");
  assert.equal(result.isolation_46_vs_44.differing, 0,
    "#46 alone and #44 alone render pixel-identically");
  assert.ok(result.control_vs_all.differing > 1000,
    "positive control: hiding a non-coincident submesh (#48) does change pixels");
  assert.ok(result.control_vs_all.maxDelta > 100, "positive control changes more than dither noise");
});
