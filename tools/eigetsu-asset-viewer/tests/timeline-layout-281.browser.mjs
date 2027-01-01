// SPDX-License-Identifier: GPL-3.0-only
// #281: loaded/unloaded animation timeline layout at desktop and narrow widths.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp, realpath, rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {readBrowserAsset} from "../tools/browser-assets.mjs";
import {browserAssets as assets} from "../tools/modules.mjs";
import {g1m, syntheticG1A} from "./fixtures.mjs";

test("#281 animation timeline transport is unclipped at desktop widths", {timeout: 180000}, async t => {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "timeline-layout-281-"));
  const server = createServer(async (req, res) => {
    const name = new URL(req.url, "http://127.0.0.1").pathname.slice(1) || "index.html";
    if (req.method !== "GET" || !assets.has(name)) { res.writeHead(404).end(); return; }
    try {
      const bytes = await readBrowserAsset(name, import.meta.url);
      res.writeHead(200, {"Content-Type": assets.get(name), "Cache-Control": "no-store"}).end(bytes);
    } catch { res.writeHead(500).end(); }
  });
  let cdp = null, launched = null, exited = null;
  t.after(async () => {
    if (cdp) { try { await cdp.call("Browser.close"); } catch {} cdp.close(); }
    if (launched?.browser && launched.browser.exitCode === null && launched.browser.signalCode === null) launched.browser.kill();
    if (exited) await Promise.race([exited, new Promise(r => setTimeout(r, 3000))]);
    server.closeAllConnections();
    await new Promise(r => server.close(r));
    const actual = await realpath(profile), parent = await realpath(os.tmpdir());
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("timeline-layout-281-"))
      throw new Error("Unexpected profile path");
    await rm(actual, {recursive: true, force: true, maxRetries: 6, retryDelay: 200});
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const origin = "http://127.0.0.1:" + server.address().port + "/";
  launched = await launchChromium(executable, profile);
  exited = launched.exited;
  cdp = await connectCDP(launched.endpoint);
  const {targetId} = await cdp.call("Target.createTarget", {url: "about:blank"});
  const {sessionId} = await cdp.call("Target.attachToTarget", {targetId, flatten: true});
  const send = (method, params = {}) => cdp.call(method, params, sessionId);
  const evaluate = async expression => {
    const r = await send("Runtime.evaluate", {expression, returnByValue: true, awaitPromise: true});
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + " " + (r.exceptionDetails.exception?.description ?? ""));
    return r.result.value;
  };
  const events = [];
  await send("Page.enable"); await send("Runtime.enable");
  cdp.socket?.addEventListener?.("message", e => { const m = JSON.parse(e.data); if (!m.id && /exception|error|crash/i.test(m.method||"")) events.push(m); });
  await send("Emulation.setDeviceMetricsOverride", {width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await send("Page.navigate", {url: origin});
  await waitFor(() => evaluate('!!document.querySelector("#mode-research") && !document.querySelector("#folder-remember").disabled'), "viewer init");
  const mouseClick = async selector => {
    const box = await evaluate(`(() => {
      const el=document.querySelector(${JSON.stringify(selector)});
      if(!el)return {error:"missing"};
      const r=el.getBoundingClientRect();
      return {x:r.left+r.width/2,y:r.top+r.height/2,w:r.width,h:r.height,disabled:!!el.disabled};
    })()`);
    if (box.error || box.w <= 0 || box.h <= 0 || box.disabled) throw new Error("Control not clickable: " + selector + " " + JSON.stringify(box));
    await send("Input.dispatchMouseEvent", {type:"mouseMoved", x:box.x, y:box.y});
    await send("Input.dispatchMouseEvent", {type:"mousePressed", x:box.x, y:box.y, button:"left", buttons:1, clickCount:1});
    await send("Input.dispatchMouseEvent", {type:"mouseReleased", x:box.x, y:box.y, button:"left", buttons:0, clickCount:1});
  };
  const upload = async (selector, name, bytes) => evaluate(`(() => {
    const input=document.querySelector(${JSON.stringify(selector)}),dt=new DataTransfer();
    const bytes=Uint8Array.from(atob(${JSON.stringify(bytes.toString("base64"))}),c=>c.charCodeAt(0));
    dt.items.add(new File([bytes],${JSON.stringify(name)}));input.files=dt.files;
    input.dispatchEvent(new Event("change"));return true;
  })()`);
  const geometry = () => evaluate(`(() => {
    const t=document.querySelector("#timeline"),row=document.querySelector(".timeline-row"),empty=document.querySelector("#motion-empty");
    const tr=t.getBoundingClientRect();
    const items = getComputedStyle(row).display === "none" ? [] : [...row.children].filter(e => getComputedStyle(e).display !== "none").map(e => {
      const r=e.getBoundingClientRect(),s=getComputedStyle(e);
      return {id:e.id||e.className,label:(e.textContent||"").trim().slice(0,40),
        left:r.left,right:r.right,top:r.top,bottom:r.bottom,w:r.width,h:r.height,
        scrollOverflow:e.scrollWidth>e.clientWidth+1,whiteSpace:s.whiteSpace,textOverflow:s.textOverflow};
    });
    return {width:innerWidth,available:t.dataset.motionAvailable,applicable:t.dataset.motionApplicable,
      timeline:{left:tr.left,right:tr.right,top:tr.top,bottom:tr.bottom,h:tr.height,
        clientHeight:t.clientHeight,scrollHeight:t.scrollHeight,scrollTop:t.scrollTop,overflowY:getComputedStyle(t).overflowY},
      emptyDisplay:getComputedStyle(empty).display,emptyH:empty.getBoundingClientRect().height,
      emptyLabel:document.querySelector(".motion-empty-label").textContent.trim(),
      loadShortcutVisible:getComputedStyle(document.querySelector("#motion-load-shortcut")).display!=="none"&&!document.querySelector("#motion-load-shortcut").hidden,
      playDisabled:document.querySelector("#motion-play").disabled,
      clearDisabled:document.querySelector("#motion-clear").disabled,
      discoverExists:!!document.querySelector("#motion-discover"),
      collapsed:document.body.classList.contains("timeline-collapsed"),items};
  })()`);
  const assertUnloaded = (g, width) => {
    assert.equal(g.available, "false", "unloaded: motionAvailable at " + width);
    assert.equal(g.emptyDisplay, "flex", "unloaded: compact bar visible at " + width);
    assert.equal(g.emptyLabel, "No motion loaded.", "unloaded: truthful label, no incorrect unavailable claim at " + width);
    assert.equal(g.loadShortcutVisible, true, "unloaded: Load motion shortcut visible at " + width);
    assert.ok(g.emptyH <= 60, "unloaded: compact bar height at " + width + " was " + g.emptyH);
    assert.equal(g.clearDisabled, true, "unloaded: Clear motions disabled at " + width);
    assert.equal(g.discoverExists, true, "unloaded: Discover control preserved at " + width);
  };
  const assertLoaded = (g, width) => {
    assert.equal(g.available, "true", "loaded: motionAvailable at " + width);
    assert.equal(g.emptyDisplay, "none", "loaded: empty bar hidden at " + width);
    assert.equal(g.playDisabled, false, "loaded: Play enabled at " + width);
    assert.equal(g.clearDisabled, false, "loaded: Clear enabled at " + width);
    assert.equal(g.discoverExists, true, "loaded: Discover control preserved at " + width);
    for (const control of ["Motion", "Play", "Frame", "Loop", "Camera", "Blend"])
      assert.ok(g.items.some(item => item.label.startsWith(control)), "loaded: " + control + " present at " + width + " " + JSON.stringify(g.items.map(item => item.label)));
    assert.ok(g.items.some(item => / \/ 60 · /.test(item.label)), "loaded: frame readout present at " + width);
    assert.ok(!g.items.some(item => item.label.startsWith("Blend 0%")), "loaded: blend amount waits for a second motion at " + width);
    const scrollable = g.timeline.overflowY === "auto" && g.timeline.scrollHeight > g.timeline.clientHeight;
    for (const item of g.items) {
      assert.ok(item.left >= g.timeline.left - 0.5 && item.right <= g.timeline.right + 0.5,
        "loaded: " + item.id + " fits timeline horizontally at " + width + " " + JSON.stringify(item));
      assert.ok(scrollable || (item.top >= g.timeline.top - 0.5 && item.bottom <= g.timeline.bottom + 0.5),
        "loaded: " + item.id + " fits timeline vertically or is reachable by scroll at " + width + " " + JSON.stringify(item));
      if (item.id !== "motion-status") assert.equal(item.scrollOverflow, false,
        "loaded: " + item.id + " is not clipped at " + width + " " + JSON.stringify(item));
      assert.ok(item.h <= 44, "loaded: " + item.id + " is not stacked/wrapped into letters at " + width + " " + JSON.stringify(item));
    }
    const checks = g.items.filter(item => typeof item.id === "string" && item.id.includes("check-row"));
    assert.equal(checks.length, 2, "loaded: Loop and Camera present at " + width);
    for (const check of checks) {
      assert.equal(check.whiteSpace, "nowrap", "loaded: " + check.label + " is nowrap at " + width);
      assert.ok(["Loop", "Camera"].includes(check.label), "loaded: " + check.label + " not stacked at " + width);
    }
    const status = g.items.find(item => item.id === "motion-status");
    assert.equal(status.textOverflow, "ellipsis", "loaded: status ellipsized rather than clipped at " + width);
  };
  await upload("#file-input", "synthetic.g1m", g1m({skeleton:1,blend:true,palettes:[[0]]}));
  await waitFor(() => evaluate('document.querySelector("#asset-title").textContent==="synthetic.g1m"'), "synthetic model");
  for (const width of [1280, 1440, 1920]) {
    await send("Emulation.setDeviceMetricsOverride", {width, height:900, deviceScaleFactor:1, mobile:false});
    await new Promise(r => setTimeout(r, 120));
    assertUnloaded(await geometry(), width);
  }
  await upload("#motion-input", "synthetic.g1a", syntheticG1A());
  await waitFor(() => evaluate('!document.querySelector("#motion-play").disabled'), "motion playable");
  for (const width of [1280, 1440, 1920]) {
    await send("Emulation.setDeviceMetricsOverride", {width, height:900, deviceScaleFactor:1, mobile:false});
    await new Promise(r => setTimeout(r, 120));
    assertLoaded(await geometry(), width);
  }
  // Existing transport and clear semantics remain unchanged.
  await mouseClick("#motion-play");
  await waitFor(() => evaluate('document.querySelector("#motion-play").getAttribute("aria-pressed")==="true"'), "playing");
  await waitFor(() => evaluate('Number(document.querySelector("#motion-time").value)>0'), "motion advances");
  await mouseClick("#motion-play");
  assert.equal(await evaluate('document.querySelector("#motion-play").getAttribute("aria-pressed")'), "false", "paused");
  // Real keyboard splitter resize to the 48px minimum: the strip wraps or scrolls, and every control stays reachable.
  const keyPress = async (key, code, vk) => {
    await send("Input.dispatchKeyEvent", {type:"keyDown", key, code, windowsVirtualKeyCode:vk, nativeVirtualKeyCode:vk});
    await send("Input.dispatchKeyEvent", {type:"keyUp", key, code, windowsVirtualKeyCode:vk, nativeVirtualKeyCode:vk});
  };
  const splitterValue = () => evaluate('document.querySelector("#splitter-timeline").getAttribute("aria-valuenow")');
  const resizeSplitter = async (key, code, vk, target) => {
    await evaluate('document.querySelector("#splitter-timeline").focus();true');
    for (let i=0; i<24 && await splitterValue()!==target; i++) await keyPress(key, code, vk);
    assert.equal(await splitterValue(), target, "keyboard splitter reached " + target);
  };
  const focusState = () => evaluate(`(() => {
    const e=document.activeElement,t=document.querySelector("#timeline"),tr=t.getBoundingClientRect(),r=e.getBoundingClientRect(),s=getComputedStyle(e);
    return {id:e.id,insideTimeline:t.contains(e),visible:r.top>=tr.top-1&&r.bottom<=tr.bottom+1&&r.left>=tr.left-1&&r.right<=tr.right+1&&r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth,
      outlineStyle:s.outlineStyle,outlineWidth:parseFloat(s.outlineWidth)||0,scrollTop:t.scrollTop,scrollHeight:t.scrollHeight,clientHeight:t.clientHeight};
  })()`);
  const focusable = () => evaluate(`(() => [...document.querySelectorAll("#timeline button, #timeline input, #timeline select")]
    .filter(e => !e.disabled && getComputedStyle(e).display !== "none" && e.getBoundingClientRect().width > 0)
    .map(e => e.id))()`);
  for (const width of [1280, 1440, 1920, 900]) {
    await send("Emulation.setDeviceMetricsOverride", {width, height:900, deviceScaleFactor:1, mobile:false});
    await new Promise(r => setTimeout(r, 120));
    await resizeSplitter("ArrowDown", "ArrowDown", 40, "48");
    const min = await geometry();
    assert.equal(min.timeline.overflowY, "auto", "min timeline scrolls vertically at " + width);
    assert.ok(min.timeline.h >= 48 && min.timeline.h <= 900 * 0.45, "min timeline height is bounded at " + width);
    assert.ok(min.timeline.clientHeight >= 47, "min timeline client height at " + width);
    assert.ok(min.timeline.scrollHeight > min.timeline.clientHeight || min.items.every(i=>i.bottom<=min.timeline.bottom+1),
      "min timeline content is scrollable or fully visible at " + width);
    // Focus is still on the splitter; Tab enters the timeline at the first transport control.
    await keyPress("Tab", "Tab", 9);
    const targets = await focusable();
    assert.ok(targets.length >= 5, "enabled transport controls at min height " + width + ": " + JSON.stringify(targets));
    for (const id of targets) {
      const state = await focusState();
      assert.equal(state.id, id, "keyboard reaches " + id + " at min height " + width);
      assert.equal(state.insideTimeline, true, "focus stays inside timeline: " + id + " at " + width);
      assert.equal(state.visible, true, "focused control revealed in timeline viewport: " + id + " at " + width + " " + JSON.stringify(state));
      assert.notEqual(state.outlineStyle, "none", "focus indicator visible on " + id + " at " + width);
      assert.ok(state.outlineWidth >= 1, "focus outline width on " + id + " at " + width);
      if (id !== targets[targets.length-1]) await keyPress("Tab", "Tab", 9);
    }
    const revealed = await geometry();
    console.log("Splitter minimum", {viewport:width, centerWidth:min.timeline.right-min.timeline.left, height:min.timeline.h, scrollHeight:min.timeline.scrollHeight, revealedScrollTop:revealed.timeline.scrollTop, targets});
    assert.ok(revealed.timeline.scrollTop > 0 || revealed.timeline.scrollHeight <= revealed.timeline.clientHeight,
      "scrolling revealed lower controls at min height " + width + " " + JSON.stringify(revealed.timeline));
    for (const item of revealed.items) {
      assert.ok(item.left >= revealed.timeline.left - 0.5 && item.right <= revealed.timeline.right + 0.5,
        "min: " + item.id + " fits timeline horizontally at " + width);
      if (item.id === "motion-status") {
        assert.equal(item.textOverflow, "ellipsis", "min: status ellipsized at " + width);
        assert.ok(item.h <= 30, "min: status readable single line at " + width);
      }
    }
    await evaluate('document.querySelector("#splitter-timeline").focus();true');
    for (let i=0; i<16 && Number(await splitterValue())<150; i++) await keyPress("ArrowUp", "ArrowUp", 38);
    assert.ok(Number(await splitterValue()) >= 150, "keyboard splitter restored at " + width);
    assertLoaded(await geometry(), width);
  }
  // Narrow/collapsed/resize behaviour: wrap predictably, keep everything inside the timeline.
  for (const [width, height] of [[900, 900], [390, 844], [1440, 900]]) {
    await send("Emulation.setDeviceMetricsOverride", {width, height, deviceScaleFactor:1, mobile:false});
    await new Promise(r => setTimeout(r, 120));
    if (width < 600) {
      await mouseClick("#preview-shortcut");
      await waitFor(() => evaluate('document.querySelector(".workspace").dataset.mobilePanel==="preview"'), "phone preview panel");
    }
    assertLoaded(await geometry(), width);
    await evaluate('document.querySelector("#timeline-collapse").click();true');
    const collapsed = await geometry();
    assert.equal(collapsed.collapsed, true, "collapsed at " + width);
    assert.ok(collapsed.timeline.scrollHeight <= collapsed.timeline.clientHeight + 1, "collapsed timeline fits content without scrolling at " + width + " " + JSON.stringify(collapsed.timeline));
    for (const item of collapsed.items.filter(x => x.w > 0 && x.h > 0)) {
      assert.ok(item.left >= collapsed.timeline.left - 0.5 && item.right <= collapsed.timeline.right + 0.5 && item.top >= collapsed.timeline.top - 0.5 && item.bottom <= collapsed.timeline.bottom + 0.5,
        "collapsed: " + item.id + " fits timeline horizontally at " + width + " " + JSON.stringify({item,timeline:collapsed.timeline}));
    }
    const motionField = collapsed.items.find(x => x.id === "field inline" && x.label.startsWith("Motion"));
    assert.ok(motionField && motionField.w > 0 && motionField.h > 0 && !motionField.scrollOverflow, "collapsed: motion selector label visible and unclipped at " + width);
    const collapsedTargets = await focusable();
    assert.deepEqual(collapsedTargets, ["motion-select", "motion-play", "timeline-collapse"], "collapsed: motion selector, play and expand enabled at " + width);
    await evaluate(width < 600 ? 'document.querySelector("#preview-back").focus();true' : 'document.querySelector("#splitter-timeline").focus();true');
    for (let i=0; i<60 && (await evaluate('document.activeElement.id'))!==collapsedTargets[0]; i++) await keyPress("Tab", "Tab", 9);
    for (let i=0; i<collapsedTargets.length; i++) {
      const state = await focusState();
      assert.equal(state.id, collapsedTargets[i], "collapsed: keyboard reaches " + collapsedTargets[i] + " at " + width);
      assert.equal(state.visible, true, "collapsed: focused " + collapsedTargets[i] + " revealed at " + width + " " + JSON.stringify(state));
      assert.notEqual(state.outlineStyle, "none", "collapsed focus indicator at " + width);
      assert.ok(state.outlineWidth >= 1, "collapsed focus outline width at " + width);
      if (i < collapsedTargets.length - 1) await keyPress("Tab", "Tab", 9);
    }
    console.log("Collapsed", {viewport:width, centerWidth:collapsed.timeline.right-collapsed.timeline.left, height:collapsed.timeline.h, scrollHeight:collapsed.timeline.scrollHeight, targets:collapsedTargets});
    await mouseClick("#timeline-collapse");
    assert.equal((await geometry()).collapsed, false, "click restores expanded timeline at " + width);
    assertLoaded(await geometry(), width);
  }
  await evaluate('document.querySelector("#motion-clear").click();true');
  await waitFor(() => evaluate('document.querySelector("#timeline").dataset.motionAvailable==="false"'), "motion cleared");
  assertUnloaded(await geometry(), 1440);
  assert.deepEqual(events, [], "no browser errors");
});
