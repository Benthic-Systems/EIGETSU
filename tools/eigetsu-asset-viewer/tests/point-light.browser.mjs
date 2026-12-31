// SPDX-License-Identifier: GPL-3.0-only
// Deterministic real-browser proof for the movable artist preview point light
// (#261 remainder). Synthetic G1M/G1T fixtures only; no game files or art.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp, mkdir, readFile, writeFile, rm, realpath} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {browserAssets} from "../tools/modules.mjs";
import {g1m, g1t, g1tCollection} from "./fixtures.mjs";

const checker = () => {
  const rgba = Buffer.alloc(64 * 64 * 4);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const at = (y * 64 + x) * 4;
    const cell = (x < 32) === (y < 32);
    rgba[at] = cell ? 210 : 60; rgba[at + 1] = cell ? 90 : 170;
    rgba[at + 2] = cell ? 45 : 220; rgba[at + 3] = 255;
  }
  return rgba;
};
const tex = rgba => g1tCollection(g1t({format: 0, widthExp: 6, heightExp: 6, blocks: rgba}));
// Unit XY quad at z=0 with the fixture's +Z normal, centered by the renderer
// at the origin after its center/scale transform.
const quadG1M = () => Buffer.from(g1m({textureStages: 1, materials: [[0]]}));

async function setup(t, {published = false} = {}) {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "point-light-"));
  let server;
  if (published) {
    const siteRoot = fileURLToPath(new URL("../../../website/", import.meta.url));
    const mime = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
      ".css": "text/css; charset=utf-8", ".zip": "application/zip", ".txt": "text/plain; charset=utf-8",
      ".ttf": "font/ttf", ".svg": "image/svg+xml"};
    server = createServer(async (req, res) => {
      let pathname;
      try { pathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname); }
      catch { res.writeHead(400).end(); return; }
      if (req.method !== "GET") { res.writeHead(405).end(); return; }
      const rel = pathname.replace(/^\/+/, "") || "index.html";
      const resolved = path.resolve(siteRoot, rel);
      const file = rel.endsWith("/") ? path.join(resolved, "index.html") : resolved;
      if (!file.startsWith(path.resolve(siteRoot) + path.sep)) { res.writeHead(403).end(); return; }
      try {
        const data = await readFile(file);
        res.writeHead(200, {"Content-Type": mime[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store"}).end(data);
      } catch { res.writeHead(404).end(); }
    });
  } else {
    server = createServer(async (req, res) => {
      const name = new URL(req.url, "http://127.0.0.1").pathname.slice(1) || "index.html";
      if (req.method !== "GET" || !browserAssets.has(name)) { res.writeHead(404).end(); return; }
      try {
        let bytes;
        if (name.startsWith("fonts/") || name.startsWith("shared/")) {
          try { bytes = await readFile(new URL("../" + name, import.meta.url)); }
          catch { bytes = await readFile(new URL("../../../website/" + name, import.meta.url)); }
        } else {
          bytes = await readFile(new URL("../src/" + name, import.meta.url));
        }
        res.writeHead(200, {"Content-Type": browserAssets.get(name), "Cache-Control": "no-store"}).end(bytes);
      } catch (error) { res.writeHead(500).end(String(error)); }
    });
  }
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const launched = await launchChromium(executable, profile);
  const cdp = await connectCDP(launched.endpoint);
  const {targetId} = await cdp.call("Target.createTarget", {url: "about:blank"});
  const {sessionId} = await cdp.call("Target.attachToTarget", {targetId, flatten: true});
  const send = (method, params = {}) => cdp.call(method, params, sessionId);
  const evaluate = async expression => {
    const r = await send("Runtime.evaluate", {expression, returnByValue: true, awaitPromise: true});
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const wait = (expression, label, timeout = 30000) => waitFor(() => evaluate(expression), label, timeout);
  t.after(async () => {
    if (cdp) { try { await cdp.call("Browser.close"); } catch {} cdp.close(); }
    if (launched?.browser.exitCode === null && launched.browser.signalCode === null) launched.browser.kill();
    if (launched) await Promise.race([launched.exited, new Promise(r => setTimeout(r, 3000))]);
    server.closeAllConnections(); await new Promise(r => server.close(r));
    const actual = await realpath(profile), parent = await realpath(os.tmpdir());
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("point-light-")) throw Error("Unexpected profile path");
    await rm(actual, {recursive: true, force: true, maxRetries: 6, retryDelay: 200});
  });
  return {send, evaluate, wait, port: server.address().port};
}

// Decode the real screenshot in-page and sample the model canvas region.
const sampleExpression = `(async () => {
  const image = new Image(); image.src = "data:image/png;base64,__DATA__"; await image.decode();
  const c = document.createElement("canvas"); c.width = image.width; c.height = image.height;
  const ctx = c.getContext("2d"); ctx.drawImage(image, 0, 0);
  const r = document.querySelector("#model-canvas").getBoundingClientRect();
  const px = (x, y) => [...ctx.getImageData(Math.round(r.x + r.width * x), Math.round(r.y + r.height * y), 1, 1).data].slice(0, 3);
  const points = [];
  let total = 0, count = 0;
  for (let y = 0.34; y <= 0.66; y += 0.04) for (let x = 0.34; x <= 0.66; x += 0.04) {
    const p = px(x, y); total += (p[0] + p[1] + p[2]) / 3; count++; points.push(p);
  }
  return {mean: Math.round(total / count * 100) / 100, points, center: px(0.5, 0.5)};
})()`;

test("artist point light: labelled bounded controls, directional pixels, reset, persistence and responsive fit", {timeout: 240000}, async t => {
  const {send, evaluate, wait, port} = await setup(t);
  await send("Emulation.setDeviceMetricsOverride", {width: 1440, height: 900, deviceScaleFactor: 1, mobile: false});
  await send("Page.navigate", {url: "http://127.0.0.1:" + port + "/"});
  await wait('!!document.querySelector("#point-light-enabled") && !document.querySelector("#folder-remember")?.disabled', "viewer ready");

  const openPopover = () => evaluate(`(() => { const p=document.querySelector("#lighting-popover"); if (p.hidden) document.querySelector("#lighting-popover-toggle").click(); return !p.hidden; })()`);
  const closePopover = () => evaluate(`(() => { const p=document.querySelector("#lighting-popover"); if (p && !p.hidden) document.querySelector("#lighting-popover-toggle").click(); return true; })()`);
  const readState = () => evaluate(`(() => {
    const q = s => document.querySelector(s);
    return {
      checked: q("#point-light-enabled").checked,
      intensity: q("#point-light-intensity").value,
      color: q("#point-light-color").value,
      range: q("#point-light-range").value,
      x: q("#point-light-x").value, y: q("#point-light-y").value, z: q("#point-light-z").value,
      intensityDisabled: q("#point-light-intensity").disabled,
      colorDisabled: q("#point-light-color").disabled,
      rangeDisabled: q("#point-light-range").disabled,
      xDisabled: q("#point-light-x").disabled, yDisabled: q("#point-light-y").disabled, zDisabled: q("#point-light-z").disabled,
      fieldsDisabled: q("#point-light-fields").classList.contains("is-disabled"),
      stored: JSON.parse(localStorage.getItem("eigetsu-preview-point-light") || "null"),
    };
  })()`);
  // Apply a full point state through the real controls/events.
  const applyPoint = s => evaluate(`(() => {
    const en = document.querySelector("#point-light-enabled");
    en.checked = ${s.enabled}; en.dispatchEvent(new Event("change", {bubbles: true}));
    const setRange = (id, v) => { const el = document.querySelector(id); el.value = String(v); el.dispatchEvent(new Event("input", {bubbles: true})); };
    setRange("#point-light-intensity", ${s.intensity});
    setRange("#point-light-x", ${s.x}); setRange("#point-light-y", ${s.y}); setRange("#point-light-z", ${s.z});
    if (${JSON.stringify(s.color ?? null)} !== null) { const c = document.querySelector("#point-light-color"); c.value = ${JSON.stringify(s.color ?? "#ffffff")}; c.dispatchEvent(new Event("input", {bubbles: true})); }
    if (${JSON.stringify(s.range ?? null)} !== null) setRange("#point-light-range", ${JSON.stringify(s.range ?? 1)});
    return true;
  })()`);
  const shot = async name => {
    const {data} = await send("Page.captureScreenshot", {format: "png"});
    assert.ok(data, "screenshot bytes");
    if (process.env.POINT_LIGHT_EVIDENCE_DIR) {
      await mkdir(process.env.POINT_LIGHT_EVIDENCE_DIR, {recursive: true});
      await writeFile(path.join(process.env.POINT_LIGHT_EVIDENCE_DIR, name + ".png"), Buffer.from(data, "base64"));
    }
    return data;
  };
  const sample = async data => evaluate(sampleExpression.replace("__DATA__", data));
  const capture = async name => { await closePopover(); await new Promise(r => setTimeout(r, 260)); return sample(await shot(name)); };
  const maxDelta = (a, b) => Math.max(...a.points.flatMap((p, i) => p.map((v, k) => Math.abs(v - b.points[i][k]))), ...a.center.map((v, k) => Math.abs(v - b.center[k])));

  // 1. Accessibility / labelling / default-disabled audit, with shipped controls intact.
  await openPopover();
  const audit = await evaluate(`(() => {
    const q = s => document.querySelector(s);
    const axis = a => { const el = q("#point-light-" + a); return {min: el.min, max: el.max, step: el.step, disabled: el.disabled, value: el.value, aria: el.getAttribute("aria-label")}; };
    return {
      count: document.querySelectorAll("#point-light-enabled").length,
      checked: q("#point-light-enabled").checked,
      intensity: {min: q("#point-light-intensity").min, max: q("#point-light-intensity").max, disabled: q("#point-light-intensity").disabled, value: q("#point-light-intensity").value},
      color: {type: q("#point-light-color").type, disabled: q("#point-light-color").disabled, value: q("#point-light-color").value, aria: q("#point-light-color").getAttribute("aria-label")},
      range: {min: q("#point-light-range").min, max: q("#point-light-range").max, step: q("#point-light-range").step, disabled: q("#point-light-range").disabled, value: q("#point-light-range").value, aria: q("#point-light-range").getAttribute("aria-label")},
      axes: ["x", "y", "z"].map(axis),
      fieldsRole: q("#point-light-fields").getAttribute("role"),
      note: q("#point-light-note").textContent,
      toggle: q('label[for="point-light-enabled"]').textContent.replace(/\\s+/g, " ").trim(),
      existing: {
        dial: !!q("#light-dial"), direction: !!q("#light-direction-number"), fill: !!q("#light-fill"),
        rim: !!q("#light-rim"), ambient: !!q("#light-ambient"), gloss: !!q("#gloss-intensity"), matte: !!q("#matte-preview"),
        presets: document.querySelectorAll(".lighting-presets button[aria-pressed]").length,
        quick: document.querySelectorAll(".intensity-steps button").length, reset: !!q("#light-reset"),
      },
    };
  })()`);
  assert.equal(audit.count, 1, "single enable control");
  assert.equal(audit.checked, false);
  assert.equal(audit.intensity.disabled, true);
  assert.equal(audit.color.disabled, true);
  assert.equal(audit.range.disabled, true);
  assert.deepEqual(audit.axes.map(a => a.disabled), [true, true, true]);
  assert.equal(audit.intensity.min, "0"); assert.equal(audit.intensity.max, "200");
  assert.equal(audit.color.type, "color");
  assert.equal(audit.color.value, "#ffffff");
  assert.match(audit.color.aria, /point light color/i);
  assert.equal(audit.range.min, "0.2"); assert.equal(audit.range.max, "5"); assert.equal(audit.range.step, "0.1");
  assert.equal(audit.range.value, "1");
  assert.match(audit.range.aria, /point light range/i);
  for (const [i, a] of audit.axes.entries()) {
    assert.equal(a.min, "-3"); assert.equal(a.max, "3"); assert.equal(a.step, "0.1");
    assert.match(a.aria, /point light [xyz] position/i);
  }
  assert.equal(audit.fieldsRole, "group");
  assert.match(audit.toggle, /Movable artist point light/i);
  assert.match(audit.toggle, /Preview only/);
  assert.match(audit.note, /not (a reconstruction of an )?in-game light/i);
  assert.match(audit.note, /not native shader fidelity/i);
  assert.deepEqual(audit.existing, {dial: true, direction: true, fill: true, rim: true, ambient: true, gloss: true, matte: true, presets: 5, quick: 3, reset: true});

  // 2. Demo default/reset pixels stay exact with the feature present.
  await evaluate('document.querySelector("#try-sample").click();true');
  await wait('document.querySelector("#asset-title")?.textContent === "Procedural gate"', "demo model");
  const demoDefault = await capture("point-01-demo-default");
  await openPopover();
  await applyPoint({enabled: true, intensity: 100, x: 1.5, y: 1.6, z: 2.0});
  await evaluate('document.querySelector("#light-reset").click();true');
  const demoReset = await capture("point-02-demo-reset");
  assert.deepEqual(demoReset, demoDefault, "exact demo default/reset pixels with point light feature");
  let state = await readState();
  assert.equal(state.checked, false); assert.equal(state.fieldsDisabled, true);
  assert.equal(state.intensity, "100"); assert.deepEqual([state.x, state.y, state.z], ["1.5", "1.6", "2"]);
  assert.equal(state.stored, null);

  // 3. Synthetic textured quad: directional, intensity-gated pixel proof.
  const entries = [["11111111.g1m", quadG1M().toString("base64")], ["22222222.g1t", tex(checker()).toString("base64")]];
  await evaluate(`(() => {
    const dt = new DataTransfer();
    for (const [name, b64] of ${JSON.stringify(entries)}) dt.items.add(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], name, {lastModified: 1700000000000}));
    const input = document.querySelector("#file-input"); input.files = dt.files;
    input.dispatchEvent(new Event("change")); return true;
  })()`);
  await wait(`[...document.querySelectorAll("#library-list .asset-row")].some(b=>b.textContent.includes("11111111.g1m"))`, "uploaded g1m row");
  await evaluate(`[...document.querySelectorAll("#library-list .asset-row")].find(b=>b.textContent.includes("11111111.g1m")).click();true`);
  await wait('document.querySelector("#asset-title")?.textContent==="11111111.g1m"', "synthetic model selected");
  await wait(`[...document.querySelector("#surface").options].some(o=>o.textContent.includes("22222222.g1t"))`, "surface option");
  await evaluate(`(() => { const s=document.querySelector("#surface"); const o=[...s.options].find(o=>o.textContent.includes("22222222.g1t")); s.value=o.value; s.dispatchEvent(new Event("change")); return true; })()`);
  await new Promise(r => setTimeout(r, 450));

  const base = await capture("point-03-quad-base");
  await openPopover();
  await applyPoint({enabled: true, intensity: 200, x: 0, y: 0, z: 2});
  const frontHigh = await capture("point-04-point-plus-z");
  assert.ok(frontHigh.mean - base.mean > 8, "point light brightens the facing side " + JSON.stringify({base: base.mean, lit: frontHigh.mean}));
  assert.ok(maxDelta(frontHigh, base) > 20, "point light changes concrete pixels");

  // Intensity zero disables the contribution even while the checkbox is on.
  await openPopover();
  await applyPoint({enabled: true, intensity: 0, x: 0, y: 0, z: 2});
  const zero = await capture("point-05-intensity-zero");
  assert.ok(Math.abs(zero.mean - base.mean) < 0.6, "zero intensity adds no light " + JSON.stringify({zero: zero.mean, base: base.mean}));
  assert.ok(maxDelta(zero, base) <= 3, "zero intensity pixels match baseline");

  // Moving the light behind the +Z quad leaves the visible face unlit.
  await openPopover();
  await applyPoint({enabled: true, intensity: 200, x: 0, y: 0, z: -2});
  const behind = await capture("point-06-point-minus-z");
  assert.ok(Math.abs(behind.mean - base.mean) < 2.0, "opposite side does not light the face " + JSON.stringify({behind: behind.mean, base: base.mean}));
  assert.ok(frontHigh.mean - behind.mean > 8, "position changes the lighting");

  // Color changes the lighting (red point on a checker texture) while default white matches the original result.
  await openPopover();
  await applyPoint({enabled: true, intensity: 200, x: 0, y: 0, z: 2, color: "#ffffff", range: 1});
  const whiteDefault = await capture("point-06b-color-default-white");
  assert.deepEqual(whiteDefault, frontHigh, "default white/range preserves the original point-light pixels");
  await openPopover();
  await applyPoint({enabled: true, intensity: 200, x: 0, y: 0, z: 2, color: "#ff0000", range: 1});
  const redPoint = await capture("point-06c-color-red");
  assert.ok(maxDelta(redPoint, frontHigh) > 15, "point color changes concrete pixels");
  assert.ok(redPoint.center[0] > frontHigh.center[0] - 5, "red channel remains strong");
  assert.ok(frontHigh.center[1] - redPoint.center[1] > 15, "red point reduces green contribution");
  assert.ok(frontHigh.center[2] - redPoint.center[2] > 15, "red point reduces blue contribution");

  // Range changes falloff (smaller range = weaker at same distance) and default range 1 matches original.
  await openPopover();
  await applyPoint({enabled: true, intensity: 200, x: 0, y: 0, z: 2, color: "#ffffff", range: 0.5});
  const smallRange = await capture("point-06d-range-small");
  await openPopover();
  await applyPoint({enabled: true, intensity: 200, x: 0, y: 0, z: 2, color: "#ffffff", range: 3});
  const largeRange = await capture("point-06e-range-large");
  assert.ok(largeRange.mean > smallRange.mean + 5, "larger range reaches the surface more " + JSON.stringify({small: smallRange.mean, large: largeRange.mean}));
  assert.ok(maxDelta(smallRange, frontHigh) > 10, "smaller range changes pixels");
  assert.ok(maxDelta(largeRange, frontHigh) > 10, "larger range changes pixels");

  // Camera/selection independence: orbiting does not alter point light state or controls.
  await openPopover();
  await applyPoint({enabled: true, intensity: 200, x: 0, y: 0, z: 2, color: "#ff6644", range: 1.5});
  const beforeOrbit = await readState();
  await closePopover();
  await evaluate(`(() => {
    const c = document.querySelector("#model-canvas");
    const r = c.getBoundingClientRect();
    const cx = r.left + r.width/2, cy = r.top + r.height/2;
    const fire = (type, x, y, buttons) => c.dispatchEvent(new PointerEvent(type, {clientX:x, clientY:y, bubbles:true, button:0, buttons, pointerId:1, pointerType:"mouse", isPrimary:true}));
    fire("pointerdown", cx, cy, 1); fire("pointermove", cx+90, cy+35, 1); fire("pointerup", cx+90, cy+35, 0);
    return true;
  })()`);
  await new Promise(r => setTimeout(r, 220));
  await openPopover();
  const afterOrbit = await readState();
  assert.equal(afterOrbit.checked, beforeOrbit.checked);
  assert.equal(afterOrbit.intensity, beforeOrbit.intensity);
  assert.equal(afterOrbit.color, beforeOrbit.color);
  assert.equal(afterOrbit.range, beforeOrbit.range);
  assert.deepEqual([afterOrbit.x,afterOrbit.y,afterOrbit.z], [beforeOrbit.x,beforeOrbit.y,beforeOrbit.z]);
  assert.deepEqual(afterOrbit.stored, beforeOrbit.stored);
  // Restore camera so remaining pixel-baseline assertions stay valid.
  await closePopover();
  await evaluate('document.querySelector("#fit").click();true');
  await new Promise(r => setTimeout(r, 260));
  // Re-capture baseline after camera restore (orbit changed the view).
  await openPopover();
  await applyPoint({enabled: false, intensity: 100, x: 1.5, y: 1.6, z: 2.0, color: "#ffffff", range: 1});
  const baseAfterOrbit = await capture("point-06f-base-after-orbit");

  // Unchecking removes the effect and disables the fields.
  await openPopover();
  await applyPoint({enabled: false, intensity: 200, x: 0, y: 0, z: -2});
  state = await readState();
  assert.equal(state.checked, false); assert.equal(state.fieldsDisabled, true);
  assert.equal(state.intensityDisabled, true); assert.equal(state.colorDisabled, true); assert.equal(state.rangeDisabled, true); assert.equal(state.xDisabled, true);
  const off = await capture("point-07-disabled");
  assert.ok(Math.abs(off.mean - baseAfterOrbit.mean) < 0.6, "disabled point matches baseline");
  assert.ok(maxDelta(off, baseAfterOrbit) <= 3, "disabled pixels match baseline");

  // Reset restores exact default/reset pixels and control state.
  await openPopover();
  await evaluate('document.querySelector("#light-reset").click();true');
  state = await readState();
  assert.equal(state.checked, false); assert.equal(state.fieldsDisabled, true);
  assert.equal(state.intensity, "100"); assert.deepEqual([state.x, state.y, state.z], ["1.5", "1.6", "2"]);
  assert.equal(state.color, "#ffffff"); assert.equal(state.range, "1");
  assert.equal(state.stored, null);
  const reset = await capture("point-08-reset");
  assert.deepEqual(reset, baseAfterOrbit, "exact non-demo default/reset pixels after point edits");

  // 4. Real keyboard stepping and bounded range sanitization.
  await openPopover();
  await applyPoint({enabled: true, intensity: 100, x: 1.5, y: 1.6, z: 2.0});
  await evaluate('document.querySelector("#point-light-x").focus();true');
  const beforeX = Number((await readState()).x);
  await send("Input.dispatchKeyEvent", {type: "keyDown", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39, nativeVirtualKeyCode: 39});
  await send("Input.dispatchKeyEvent", {type: "keyUp", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39, nativeVirtualKeyCode: 39});
  await wait(`Number(document.querySelector("#point-light-x").value) > ${beforeX}`, "keyboard step");
  const keyboard = await readState();
  assert.ok(Math.abs(Number(keyboard.x) - (beforeX + 0.1)) < 1e-6, "ArrowRight steps X by 0.1: " + keyboard.x);
  assert.ok(Math.abs(keyboard.stored.position[0] - Number(keyboard.x)) < 1e-6, "keyboard step persisted");

  const clamp = await evaluate(`(() => {
    const x = document.querySelector("#point-light-x"), i = document.querySelector("#point-light-intensity");
    x.value = "99"; x.dispatchEvent(new Event("input", {bubbles: true}));
    const hi = x.value;
    x.value = "-99"; x.dispatchEvent(new Event("input", {bubbles: true}));
    const lo = x.value;
    i.value = "999"; i.dispatchEvent(new Event("input", {bubbles: true}));
    return {hi, lo, intensity: i.value, stored: JSON.parse(localStorage.getItem("eigetsu-preview-point-light"))};
  })()`);
  assert.equal(clamp.hi, "3"); assert.equal(clamp.lo, "-3"); assert.equal(clamp.intensity, "200");
  assert.equal(clamp.stored.position[0], -3); assert.equal(clamp.stored.intensity, 2);
  await evaluate('document.querySelector("#light-reset").click();true');

  // 5. Narrow viewport: no horizontal overflow; every control reachable in the popover.
  await send("Emulation.setDeviceMetricsOverride", {width: 390, height: 844, deviceScaleFactor: 1, mobile: true});
  await evaluate(`[...document.querySelectorAll("#library-list .asset-row")].find(b=>b.textContent.includes("11111111.g1m"))?.click();true`);
  await wait('document.querySelector(".workspace").dataset.mobilePanel === "preview"', "mobile preview panel");
  await openPopover();
  await evaluate('document.querySelector("#lighting-popover").scrollTop = 0;true');
  const narrow = await evaluate(`(() => {
    const pop = document.querySelector("#lighting-popover").getBoundingClientRect();
    const ids = ["#point-light-enabled", "#point-light-intensity", "#point-light-color", "#point-light-range", "#point-light-x", "#point-light-y", "#point-light-z", "#point-light-note"];
    const fit = {};
    for (const id of ids) {
      const el = document.querySelector(id);
      el.scrollIntoView({block: "nearest"});
      const r = el.getBoundingClientRect();
      fit[id] = {w: r.width, inH: r.left >= pop.left - 1 && r.right <= pop.right + 1, inV: r.top >= pop.top - 1 && r.bottom <= pop.bottom + 1};
    }
    return {overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      popover: {left: pop.left, right: pop.right, width: pop.width}, fit};
  })()`);
  assert.equal(narrow.overflow, false, "no page horizontal overflow " + JSON.stringify(narrow.popover));
  for (const [id, r] of Object.entries(narrow.fit)) {
    assert.ok(r.w > 0, id + " visible");
    assert.equal(r.inH, true, id + " inside popover horizontally " + JSON.stringify(r));
    assert.equal(r.inV, true, id + " reachable inside scrolling popover " + JSON.stringify(r));
  }

  // 6. Persistence across reload, then reset.
  await send("Emulation.setDeviceMetricsOverride", {width: 1440, height: 900, deviceScaleFactor: 1, mobile: false});
  await openPopover();
  await applyPoint({enabled: true, intensity: 160, x: 2.4, y: -1.2, z: 0.4, color: "#ff8844", range: 2.5});
  const beforeReload = await readState();
  assert.equal(beforeReload.stored.intensity, 1.6);
  assert.deepEqual(beforeReload.stored.position, [2.4, -1.2, 0.4]);
  assert.deepEqual(beforeReload.stored.color, [1, 0.5333333333333333, 0.26666666666666666]);
  assert.equal(beforeReload.stored.range, 2.5);
  await send("Page.reload");
  await wait('!!document.querySelector("#point-light-enabled") && !document.querySelector("#folder-remember")?.disabled', "reloaded viewer");
  await openPopover();
  const restored = await readState();
  assert.equal(restored.checked, true); assert.equal(restored.fieldsDisabled, false);
  assert.equal(restored.intensity, "160");
  assert.equal(restored.color, "#ff8844");
  assert.equal(restored.range, "2.5");
  assert.equal(restored.x, "2.4"); assert.equal(restored.y, "-1.2"); assert.equal(restored.z, "0.4");
  assert.deepEqual(restored.stored.position, [2.4, -1.2, 0.4]);
  assert.equal(restored.stored.range, 2.5);
  await evaluate('document.querySelector("#light-reset").click();true');
  assert.equal((await readState()).stored, null);
});

test("published /viewer/ entrypoint ships and runs the point light controls", {timeout: 180000}, async t => {
  const {send, evaluate, wait, port} = await setup(t, {published: true});
  await send("Emulation.setDeviceMetricsOverride", {width: 1440, height: 900, deviceScaleFactor: 1, mobile: false});
  await send("Page.navigate", {url: "http://127.0.0.1:" + port + "/"});
  await wait(`!!document.querySelector('a[href="./viewer/"]')`, "landing page");
  await evaluate(`document.querySelector('a[href="./viewer/"]').click();true`);
  await wait('!!document.querySelector("#point-light-enabled") && !document.querySelector("#folder-remember")?.disabled', "published viewer");
  assert.match(await evaluate("location.pathname"), /\/viewer\/?$/);
  await evaluate('document.querySelector("#lighting-popover-toggle").click();true');
  const labels = await evaluate(`(() => ({
    toggle: document.querySelector('label[for="point-light-enabled"]').textContent,
    note: document.querySelector("#point-light-note").textContent,
    axes: ["x","y","z"].map(a => document.querySelector("#point-light-"+a).getAttribute("aria-label")),
  }))()`);
  assert.match(labels.toggle, /Movable artist point light/i);
  assert.match(labels.note, /not native shader fidelity/i);
  assert.deepEqual(labels.axes, ["Point light X position", "Point light Y position", "Point light Z position"]);
  await evaluate(`(() => { const en=document.querySelector("#point-light-enabled"); en.checked=true; en.dispatchEvent(new Event("change",{bubbles:true}));
    const i=document.querySelector("#point-light-intensity"); i.value="140"; i.dispatchEvent(new Event("input",{bubbles:true})); return true; })()`);
  const state = await evaluate(`(() => ({checked: document.querySelector("#point-light-enabled").checked,
    disabled: document.querySelector("#point-light-x").disabled,
    stored: JSON.parse(localStorage.getItem("eigetsu-preview-point-light")||"null")}))()`);
  assert.equal(state.checked, true); assert.equal(state.disabled, false);
  assert.equal(state.stored.enabled, true); assert.equal(state.stored.intensity, 1.4);
  await evaluate('document.querySelector("#light-reset").click();true');
  assert.equal(await evaluate('localStorage.getItem("eigetsu-preview-point-light")'), null);
});