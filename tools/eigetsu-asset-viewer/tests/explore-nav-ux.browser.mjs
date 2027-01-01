// SPDX-License-Identifier: GPL-3.0-only
// Deterministic hidden-Chromium regression for the shared Explore/Research
// navigation on the viewer and another shared-site page: no active underline on
// the current menu trigger, predictable full-label trigger, continuous hover
// bridge, tolerant close, keyboard/touch/outside-click and light/dark contrast.
// Served only from local source files and loopback.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp, readFile, realpath, rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {readBrowserAsset} from "../tools/browser-assets.mjs";
import {browserAssets as assets} from "../tools/modules.mjs";

const CLOSE_TOLERANCE_MS = 160;

test("shared Explore/Research nav hover, keyboard, touch, outside close and contrast", {timeout: 240000}, async t => {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "eigetsu-explore-nav-"));
  const site = new URL("../../../website/", import.meta.url);
  const server = createServer(async (req, res) => {
    const pathname = new URL(req.url, "http://127.0.0.1").pathname;
    if (req.method !== "GET") { res.writeHead(404).end(); return; }
    try {
      const viewerAsset = pathname.startsWith("/viewer/");
      const name = (viewerAsset ? pathname.slice(8) : pathname.slice(1)) || "index.html";
      let bytes;
      if (viewerAsset || assets.has(name)) bytes = await readBrowserAsset(name, import.meta.url);
      else {
        const file = new URL(name, site);
        if (!file.href.startsWith(site.href)) { res.writeHead(404).end(); return; }
        bytes = await readFile(file);
      }
      const type = assets.get(name) || (name.endsWith(".css") ? "text/css; charset=utf-8"
        : name.endsWith(".js") ? "text/javascript; charset=utf-8"
        : name.endsWith(".svg") ? "image/svg+xml" : "text/html; charset=utf-8");
      res.writeHead(200, {"Content-Type": type, "Cache-Control": "no-store"}).end(bytes);
    } catch { res.writeHead(404).end(); }
  });
  let cdp = null, launched = null;
  t.after(async () => {
    if (cdp) { try { await cdp.call("Browser.close"); } catch {} cdp.close(); }
    if (launched?.browser && launched.browser.exitCode === null && launched.browser.signalCode === null) launched.browser.kill();
    if (launched?.exited) await Promise.race([launched.exited, delay(3000, undefined, {ref: false})]);
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    const actual = await realpath(profile), parent = await realpath(os.tmpdir());
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("eigetsu-explore-nav-"))
      throw new Error("Unexpected browser profile path");
    await rm(actual, {recursive: true, force: true, maxRetries: 6, retryDelay: 200});
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const origin = "http://127.0.0.1:" + server.address().port;
  launched = await launchChromium(executable, profile);
  cdp = await connectCDP(launched.endpoint);
  const {targetId} = await cdp.call("Target.createTarget", {url: "about:blank"});
  const {sessionId} = await cdp.call("Target.attachToTarget", {targetId, flatten: true});
  const send = (method, params = {}) => cdp.call(method, params, sessionId);
  const evaluate = async expression => {
    const r = await send("Runtime.evaluate", {expression, returnByValue: true, awaitPromise: true});
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + " " + (r.exceptionDetails.exception?.description ?? ""));
    return r.result.value;
  };
  const move = (x, y) => send("Input.dispatchMouseEvent", {type: "mouseMoved", x, y});
  const press = (key, code, windowsVirtualKeyCode, extra = {}) => send("Input.dispatchKeyEvent", {
    type: "keyDown", key, code, windowsVirtualKeyCode, ...extra
  });
  const release = (key, code, windowsVirtualKeyCode, extra = {}) => send("Input.dispatchKeyEvent", {
    type: "keyUp", key, code, windowsVirtualKeyCode, ...extra
  });
  const tap = async (x, y) => {
    await send("Input.dispatchTouchEvent", {type: "touchStart", touchPoints: [{x, y, id: 1}]});
    await send("Input.dispatchTouchEvent", {type: "touchEnd", touchPoints: []});
  };
  const contrast = (foreground, background) => evaluate(`(() => {
    const lum = color => {
      const parts = color.match(/[\\d.]+/g).slice(0, 3).map(Number).map(v => {
        v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      });
      return parts.reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0);
    };
    const a = lum(getComputedStyle(document.querySelector(${JSON.stringify(foreground)})).color);
    const b = lum(getComputedStyle(document.querySelector(${JSON.stringify(background)})).backgroundColor);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  })()`);
  const state = label => evaluate(`(() => {
    const trigger = [...document.querySelectorAll('[data-eigetsu-nav-trigger]')].find(b => b.textContent.trim().startsWith(${JSON.stringify(label)}));
    const group = trigger.parentNode, panel = document.getElementById(trigger.getAttribute('aria-controls'));
    return {
      expanded: trigger.getAttribute('aria-expanded'),
      groupOpen: group.getAttribute('data-open'),
      panelId: panel.id,
      visible: getComputedStyle(panel).display !== 'none',
      trigger: (() => { const r = trigger.getBoundingClientRect(); return {x: r.x, y: r.y, w: r.width, h: r.height, bottom: r.bottom, right: r.right}; })(),
      labelBox: (() => { const r = trigger.querySelector('.eigetsu-nav-trigger__label').getBoundingClientRect(); return {x: r.x, y: r.y, w: r.width, h: r.height}; })(),
      chevronBox: (() => { const r = trigger.querySelector('.eigetsu-nav-chevron').getBoundingClientRect(); return {x: r.x, y: r.y, w: r.width, h: r.height}; })(),
      panel: (() => { const r = panel.getBoundingClientRect(); return {x: r.x, y: r.y, w: r.width, h: r.height, bottom: r.bottom, right: r.right}; })()
    };
  })()`);
  const openViaHover = async label => {
    const s = await state(label);
    await move(s.labelBox.x + s.labelBox.w / 2, s.labelBox.y + s.labelBox.h / 2);
    await waitFor(async () => (await state(label)).expanded === "true", "hover opens " + label);
    await delay(40);
    return state(label);
  };
  const topItems = () => evaluate(`(() => [...document.querySelectorAll('.eigetsu-primary-nav > ul > li')].map(li => {
    const el = li.querySelector('[data-eigetsu-nav-trigger]') || li.querySelector('a, button');
    const r = el.getBoundingClientRect();
    return {text: el.textContent.trim().replace(/\\s+/g, ' ').slice(0, 28), x: r.x + r.width / 2,
      top: r.top, bottom: r.bottom, width: r.width, height: r.height};
  }))()`);
  // 1px stepped pointer path from the trigger bottom through the gap into the
  // panel, with a deliberate pause in the gap longer than the close tolerance.
  const traceOnePixel = async label => {
    const s = await openViaHover(label);
    const x = s.labelBox.x + s.labelBox.w / 2;
    const gapY = (s.trigger.bottom + s.panel.y) / 2;
    assert.ok(gapY > s.trigger.bottom && gapY < s.panel.y, "Physical gap exists for " + label + ": " + JSON.stringify(s));
    const gapHit = await evaluate(`(() => {
      const panel = document.getElementById(${JSON.stringify(s.panelId)});
      const el = document.elementFromPoint(${x}, ${gapY});
      return {insidePanel: !!el && panel.contains(el), tag: el?.className || el?.tagName};
    })()`);
    assert.equal(gapHit.insidePanel, true, "Bridge covers gap for " + label + ": " + JSON.stringify(gapHit));
    for (let y = Math.floor(s.trigger.bottom) - 1; y <= Math.ceil(s.panel.y) + 2; y += 1) {
      await move(x, y);
      await delay(30);
      const current = await state(label);
      assert.equal(current.expanded, "true", "1px hover step y=" + y + " keeps " + label + " open");
      assert.equal(current.visible, true, "1px hover step y=" + y + " keeps " + label + " panel visible");
    }
    await move(x, gapY);
    await delay(CLOSE_TOLERANCE_MS + 120);
    assert.equal((await state(label)).expanded, "true", "Pause in bridge keeps " + label + " open");
    const destination = await evaluate(`(() => {
      const a = document.querySelector(${JSON.stringify("#" + s.panelId + " .eigetsu-nav-links a")});
      const r = a.getBoundingClientRect(); return {x: r.x + 8, y: r.y + r.height / 2};
    })()`);
    await move(x, s.panel.y + 8);
    await move(destination.x, destination.y);
    assert.equal((await state(label)).expanded, "true", "Slow label-to-menu path keeps " + label + " open");
    assert.equal(await evaluate(`document.getElementById(${JSON.stringify(s.panelId)}).contains(document.elementFromPoint(${destination.x}, ${destination.y}))`), true,
      "Pointer reaches a real menu link for " + label);
    await move(s.chevronBox.x + s.chevronBox.w / 2, s.chevronBox.y + s.chevronBox.h / 2);
    assert.equal((await state(label)).expanded, "true", "Chevron remains inside the open group for " + label);
    await move(s.chevronBox.x + s.chevronBox.w / 2, gapY);
    await move(destination.x, destination.y);
    assert.equal((await state(label)).expanded, "true", "Slow chevron-to-menu path keeps " + label + " open");
  };
  // With each dropdown open, the bottom 1px of every top-level item must hit
  // that item itself, never the open dropdown's hover bridge.
  const checkBottomHitTests = async openLabel => {
    const items = await topItems();
    assert.equal(items.length, 4, "All four top-level items are present");
    assert.deepEqual(items.map(item => item.text.slice(0, 4)), ["Expl", "Rese", "Abou", "What"], "Top-level item labels");
    for (const item of items) {
      const hit = await evaluate(`(() => {
        const el = document.elementFromPoint(${item.x}, ${item.bottom - 1});
        const navItems = [...document.querySelectorAll('.eigetsu-primary-nav > ul > li')];
        const owner = navItems.find(li => li.contains(el));
        const own = owner?.querySelector('[data-eigetsu-nav-trigger]') || owner?.querySelector('a, button');
        return {insidePanel: !!el?.closest('.eigetsu-nav-panel'), ownerText: own?.textContent.trim().replace(/\\s+/g, ' ').slice(0, 28), tag: el?.className || el?.tagName};
      })()`);
      assert.equal(hit.insidePanel, false, "Bottom of " + item.text + " is not covered by " + openLabel + " bridge: " + JSON.stringify(hit));
      assert.equal(hit.ownerText, item.text, "Bottom of " + item.text + " hits its own control with " + openLabel + " open: " + JSON.stringify(hit));
    }
  };
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", {width: 1440, height: 900, deviceScaleFactor: 1, mobile: false});
  await send("Page.navigate", {url: origin + "/viewer/"});
  await waitFor(() => evaluate('!!document.querySelector("#folder-remember") && !document.querySelector("#folder-remember").disabled && document.querySelector(".eigetsu-site-header").getAttribute("data-menu") === "ready"'), "viewer shared shell ready");

  await t.test("no active underline on Explore/Research menu triggers, current semantics intact", async () => {
    assert.equal(await evaluate('document.querySelector(".eigetsu-nav-group.is-current .eigetsu-nav-trigger__label").textContent'), "Explore");
    assert.equal(await evaluate('document.querySelector("#eigetsu-nav-explore a[aria-current=page] .eigetsu-nav-link-label").textContent'), "Asset Viewer");
    for (const theme of ["light", "dark"]) {
      await evaluate(`document.querySelector('[data-eigetsu-theme-value="${theme}"]').click();true`);
      const style = await evaluate(`(() => {
        const trigger = document.querySelector('[aria-controls="eigetsu-nav-explore"]');
        const s = getComputedStyle(trigger);
        return {borderBottomColor: s.borderBottomColor, borderBottomWidth: s.borderBottomWidth, boxShadow: s.boxShadow};
      })()`);
      assert.equal(style.borderBottomColor, "rgba(0, 0, 0, 0)", "Explore menu trigger has no active underline in " + theme + ": " + JSON.stringify(style));
      assert.ok(await contrast('[aria-controls="eigetsu-nav-explore"]', '.eigetsu-site-header') >= 4.5, "Explore trigger contrast " + theme);
      assert.ok(await contrast('#eigetsu-nav-explore .eigetsu-nav-links a', '#eigetsu-nav-explore') >= 4.5, "Explore link contrast " + theme);
      assert.ok(await contrast('#eigetsu-nav-explore a[aria-current="page"]', '#eigetsu-nav-explore') >= 4.5, "Current page link contrast " + theme);
    }
    await evaluate('document.querySelector(\'[data-eigetsu-theme-value="light"]\').click();true');
  });

  await t.test("1px hover continuity and bottom hit tests at 1440 and 800px", async () => {
    await evaluate('document.querySelector("main").focus({preventScroll:true});true');
    for (const width of [1440, 800]) {
      await send("Emulation.setDeviceMetricsOverride", {width, height: 900, deviceScaleFactor: 1, mobile: false});
      await delay(40);
      for (const label of ["Explore", "Research"]) {
        await traceOnePixel(label);
        await checkBottomHitTests(label);
        await evaluate('document.querySelector("main").focus({preventScroll:true});true');
      }
      await move(1, 1);
      await delay(CLOSE_TOLERANCE_MS + 60);
    }
    await send("Emulation.setDeviceMetricsOverride", {width: 1440, height: 900, deviceScaleFactor: 1, mobile: false});
    await delay(40);
  });

  await t.test("tolerant close cancels brief excursions but closes after leaving", async () => {
    const s = await openViaHover("Explore");
    const outside = {x: s.panel.right + 24, y: s.panel.y + 20};
    await move(outside.x, outside.y);
    await delay(40);
    await move(s.panel.x + 20, s.panel.y + 20);
    await delay(CLOSE_TOLERANCE_MS + 60);
    assert.equal((await state("Explore")).expanded, "true", "Brief pointer excursion does not dismiss the menu");
    await move(outside.x, outside.y);
    await waitFor(async () => (await state("Explore")).expanded === "false", "sustained pointer exit closes the menu");
    assert.equal((await state("Explore")).visible, false, "Hidden panel cannot be shown after close");
    // Escape closes a hovered menu without stealing unrelated focus.
    await evaluate('document.querySelector("main").focus({preventScroll:true});true');
    await openViaHover("Explore");
    await press("Escape", "Escape", 27);
    await release("Escape", "Escape", 27);
    assert.equal((await state("Explore")).expanded, "false", "Escape closes hovered menu");
    assert.equal(await evaluate('document.activeElement.id'), "main", "Escape preserves unrelated focus");
  });

  await t.test("click, keyboard, focus and outside click remain intact", async () => {
    await move(1, 1);
    await delay(CLOSE_TOLERANCE_MS + 60);
    const exploreBox = await evaluate(`(() => {
      const b = document.querySelector('[aria-controls="eigetsu-nav-explore"]'), r = b.querySelector('.eigetsu-nav-trigger__label').getBoundingClientRect();
      return {x: r.x + r.width / 2, y: r.y + r.height / 2};
    })()`);
    await move(exploreBox.x, exploreBox.y);
    await waitFor(async () => (await state("Explore")).expanded === "true", "label hover opens Explore");
    // A click on the label after hover-open toggles the same disclosure closed,
    // and a second click opens it again: the entire label is the trigger.
    await send("Input.dispatchMouseEvent", {type: "mousePressed", x: exploreBox.x, y: exploreBox.y, button: "left", buttons: 1, clickCount: 1});
    await send("Input.dispatchMouseEvent", {type: "mouseReleased", x: exploreBox.x, y: exploreBox.y, button: "left", buttons: 0, clickCount: 1});
    assert.equal((await state("Explore")).expanded, "false", "Clicking the label toggles the menu closed");
    await send("Input.dispatchMouseEvent", {type: "mousePressed", x: exploreBox.x, y: exploreBox.y, button: "left", buttons: 1, clickCount: 1});
    await send("Input.dispatchMouseEvent", {type: "mouseReleased", x: exploreBox.x, y: exploreBox.y, button: "left", buttons: 0, clickCount: 1});
    assert.equal((await state("Explore")).expanded, "true", "Clicking the label toggles the menu open");
    await move(1, 1);
    await press("Escape", "Escape", 27);
    await release("Escape", "Escape", 27);
    assert.equal((await state("Explore")).expanded, "false", "Escape closes before keyboard check");
    await evaluate('document.querySelector("[aria-controls=eigetsu-nav-explore]").focus();true');
    await press("Enter", "Enter", 13, {text: "\r"});
    await release("Enter", "Enter", 13);
    assert.equal((await state("Explore")).expanded, "true", "Keyboard Enter opens the menu");
    await press("Tab", "Tab", 9);
    await release("Tab", "Tab", 9);
    assert.equal(await evaluate('document.activeElement.closest("#eigetsu-nav-explore") !== null'), true, "Tab reaches dropdown links");
    await press("Escape", "Escape", 27);
    await release("Escape", "Escape", 27);
    assert.equal((await state("Explore")).expanded, "false", "Escape closes keyboard-opened menu");
    assert.equal(await evaluate('document.activeElement.getAttribute("aria-controls")'), "eigetsu-nav-explore", "Escape returns focus to trigger");
    await press("Enter", "Enter", 13, {text: "\r"});
    await release("Enter", "Enter", 13);
    assert.equal((await state("Explore")).expanded, "true");
    const outsideClick = await evaluate('(() => { const r = document.querySelector("#main").getBoundingClientRect(); return {x: Math.max(4, r.x + 4), y: Math.min(innerHeight - 4, r.y + 4)}; })()');
    await send("Input.dispatchMouseEvent", {type: "mousePressed", x: outsideClick.x, y: outsideClick.y, button: "left", buttons: 1, clickCount: 1});
    await send("Input.dispatchMouseEvent", {type: "mouseReleased", x: outsideClick.x, y: outsideClick.y, button: "left", buttons: 0, clickCount: 1});
    assert.equal((await state("Explore")).expanded, "false", "Outside click closes the menu");
  });

  await t.test("another shared-site page keeps current links and bridge continuity", async () => {
    await send("Page.navigate", {url: origin + "/about/index.html"});
    await waitFor(() => evaluate('location.pathname === "/about/index.html" && document.querySelector(".eigetsu-site-header")?.getAttribute("data-menu") === "ready" && !!document.querySelector(".eigetsu-primary-nav")'), "about shared shell ready");
    assert.equal(await evaluate('document.querySelector(".eigetsu-primary-nav a[aria-current=page]")?.textContent.trim()'), "About",
      "About current link: " + JSON.stringify(await evaluate('({href:location.href, cur:document.querySelector(".eigetsu-primary-nav a[aria-current]")?.outerHTML, navCount:document.querySelectorAll(".eigetsu-primary-nav").length})')));
    assert.equal(await evaluate('getComputedStyle(document.querySelector(".eigetsu-primary-nav a[aria-current=page]")).borderBottomColor !== "rgba(0, 0, 0, 0)"'), true,
      "Top-level current link keeps its underline");
    assert.equal(await evaluate('document.querySelectorAll(".eigetsu-nav-group.is-current").length'), 0, "About page marks current section on its top-level link");
    await evaluate('document.querySelector("main").focus({preventScroll:true});true');
    for (const width of [1440, 800]) {
      await send("Emulation.setDeviceMetricsOverride", {width, height: 900, deviceScaleFactor: 1, mobile: false});
      await delay(40);
      for (const label of ["Explore", "Research"]) {
        await traceOnePixel(label);
        await checkBottomHitTests(label);
        await evaluate('document.querySelector("main").focus({preventScroll:true});true');
      }
      await move(1, 1);
      await delay(CLOSE_TOLERANCE_MS + 60);
    }
    await send("Emulation.setDeviceMetricsOverride", {width: 1440, height: 900, deviceScaleFactor: 1, mobile: false});
    // Research section page: current menu trigger loses only the underline,
    // while .is-current and the panel aria-current="page" link remain.
    await send("Page.navigate", {url: origin + "/research/index.html"});
    await waitFor(() => evaluate('location.pathname === "/research/index.html" && document.querySelector(".eigetsu-site-header")?.getAttribute("data-menu") === "ready"'), "research shared shell ready");
    assert.equal(await evaluate('document.querySelector(".eigetsu-nav-group.is-current .eigetsu-nav-trigger__label").textContent'), "Research");
    assert.equal(await evaluate('getComputedStyle(document.querySelector(".eigetsu-nav-group.is-current > .eigetsu-nav-trigger")).borderBottomColor'), "rgba(0, 0, 0, 0)");
    assert.equal(await evaluate('document.querySelector("#eigetsu-nav-research a[aria-current=page] .eigetsu-nav-link-label").textContent'), "Research overview");
  });

  await t.test("responsive touch uses tap, not hover", async () => {
    await send("Emulation.setDeviceMetricsOverride", {width: 390, height: 844, deviceScaleFactor: 1, mobile: true});
    await send("Emulation.setTouchEmulationEnabled", {enabled: true, maxTouchPoints: 1});
    await send("Page.navigate", {url: origin + "/viewer/"});
    await waitFor(() => evaluate('!!document.querySelector("#folder-remember") && !document.querySelector("#folder-remember").disabled && document.querySelector(".eigetsu-site-header").getAttribute("data-menu") === "ready"'), "mobile viewer shell ready");
    const toggle = await evaluate('(() => { const r = document.querySelector("[data-eigetsu-menu-toggle]").getBoundingClientRect(); return {x: r.x + r.width / 2, y: r.y + r.height / 2}; })()');
    await tap(toggle.x, toggle.y);
    await waitFor(() => evaluate('document.querySelector("[data-eigetsu-menu-toggle]").getAttribute("aria-expanded") === "true"'), "mobile menu opens on tap");
    const trigger = await evaluate('(() => { const b = document.querySelector("[aria-controls=eigetsu-nav-explore]"), r = b.querySelector(".eigetsu-nav-trigger__label").getBoundingClientRect(); return {x: r.x + r.width / 2, y: r.y + r.height / 2}; })()');
    await tap(trigger.x, trigger.y);
    await waitFor(async () => (await state("Explore")).expanded === "true", "touch tap opens Explore group");
    assert.equal((await state("Explore")).visible, true, "Mobile dropdown becomes visible");
    for (const theme of ["light", "dark"]) {
      await evaluate(`document.querySelector('[data-eigetsu-theme-value="${theme}"]').click();true`);
      assert.ok(await contrast('#eigetsu-nav-explore a[aria-current="page"]', '#eigetsu-nav-explore a[aria-current="page"]') >= 4.5, "Mobile current link contrast " + theme);
    }
    await tap(trigger.x, trigger.y);
    assert.equal((await state("Explore")).expanded, "false", "Second touch tap closes Explore group");
    await send("Emulation.setTouchEmulationEnabled", {enabled: false});
    await send("Emulation.setDeviceMetricsOverride", {width: 1440, height: 900, deviceScaleFactor: 1, mobile: false});
  });
});
