// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp, readFile, realpath, rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {browserAssets} from "../tools/modules.mjs";

test("responsive regressions #205-#208: research splitter, popovers, library kind, movie header", {timeout:180000}, async t => {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "responsive-205-208-"));
  const server = createServer(async (req, res) => {
    const name = new URL(req.url, "http://127.0.0.1").pathname.slice(1) || "index.html";
    if (req.method !== "GET" || (!browserAssets.has(name) && !name.startsWith("shared/"))) { res.writeHead(404).end(); return; }
    try {
      let bytes;
      if (name.startsWith("fonts/") || name.startsWith("shared/")) {
        try { bytes = await readFile(new URL("../" + name, import.meta.url)); }
        catch (error) { if (error.code !== "ENOENT") throw error; bytes = await readFile(new URL("../../../website/" + name, import.meta.url)); }
      } else bytes = await readFile(new URL("../src/" + name, import.meta.url));
      const mime = name.endsWith(".css") ? "text/css; charset=utf-8" : name.endsWith(".js") ? "text/javascript; charset=utf-8" : name.endsWith(".svg") ? "image/svg+xml" : browserAssets.get(name);
      res.writeHead(200, {"Content-Type": mime, "Cache-Control": "no-store"}).end(bytes);
    } catch { res.writeHead(500).end(); }
  });
  let launched, cdp;
  t.after(async () => {
    if (cdp) { try { await cdp.call("Browser.close"); } catch {} cdp.close(); }
    if (launched?.browser.exitCode === null && launched.browser.signalCode === null) launched.browser.kill();
    if (launched) await Promise.race([launched.exited, new Promise(r => setTimeout(r, 3000))]);
    server.closeAllConnections(); await new Promise(r => server.close(r));
    const actual = await realpath(profile), parent = await realpath(os.tmpdir());
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("responsive-205-208-")) throw Error("Unexpected profile path");
    await rm(actual, {recursive: true, force: true, maxRetries: 6, retryDelay: 200});
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  launched = await launchChromium(executable, profile);
  cdp = await connectCDP(launched.endpoint);
  const {targetId} = await cdp.call("Target.createTarget", {url: "about:blank"});
  const {sessionId} = await cdp.call("Target.attachToTarget", {targetId, flatten: true});
  const send = (method, params = {}) => cdp.call(method, params, sessionId);
  const evaluate = async expression => {
    const r = await send("Runtime.evaluate", {expression, returnByValue: true, awaitPromise: true});
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const wait = (expression, label, timeout=30000) => waitFor(() => evaluate(expression), label, timeout);
  const setViewport = async (width, height, mobile, touch) => {
    await send("Emulation.setDeviceMetricsOverride", {width, height, deviceScaleFactor: 1, mobile});
    await send("Emulation.setTouchEmulationEnabled", {enabled: touch});
  };
  const navigate = async () => {
    await send("Page.navigate", {url: "http://127.0.0.1:" + server.address().port + "/"});
    await wait("!!document.querySelector('#try-sample') && !document.querySelector('#folder-remember')?.disabled", "viewer ready");
  };

  // #205 tablet 768x1024: Research splitter must resize, not be stuck at 112px both panes.
  await send("Page.enable"); await send("Runtime.enable");
  await setViewport(768, 1024, true, true);
  await navigate();
  await evaluate("document.querySelector('#try-sample').click(); true");
  await wait("document.querySelector('#asset-title')?.textContent === 'Procedural gate'", "sample loaded");
  await evaluate("document.querySelector('#mode-research').click(); true");
  await wait("!document.querySelector('#research-area').hidden && document.querySelector('#research-resize').hidden", "compact research shown without splitter");
  await setViewport(1440, 1024, false, false);
  await wait("!document.querySelector('#research-area').hidden && !document.querySelector('#research-resize').hidden", "desktop research splitter shown");
  // Ensure layout has settled and bounds are synced.
  await evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))");
  await evaluate("window.dispatchEvent(new Event('resize')); true");
  await evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))");
  const before = await evaluate(`(() => {
    const splitter=document.querySelector('#research-resize');
    const area=document.querySelector('#research-area');
    const content=document.querySelector('#preview-inspector>.inspector-content');
    const sr=splitter.getBoundingClientRect();
    const ar=area.getBoundingClientRect();
    const cr=content.getBoundingClientRect();
    return {splitterH:sr.height, areaH:ar.height, contentH:cr.height, ariaNow:Number(splitter.getAttribute('aria-valuenow')), ariaMin:Number(splitter.getAttribute('aria-valuemin')), ariaMax:Number(splitter.getAttribute('aria-valuemax'))};
  })()`);
  assert.ok(before.areaH >= 56, "research area has height: " + JSON.stringify(before));
  assert.ok(before.contentH >= 56, "content pane has height: " + JSON.stringify(before));
  assert.ok(before.ariaMax > before.ariaMin, "research splitter has movable range: " + JSON.stringify(before));
  // Keyboard resize.
  await evaluate("document.querySelector('#research-resize').focus(); true");
  await send("Input.dispatchKeyEvent", {type:"keyDown", key:"ArrowUp", code:"ArrowUp", windowsVirtualKeyCode:38, nativeVirtualKeyCode:38});
  await send("Input.dispatchKeyEvent", {type:"keyUp", key:"ArrowUp", code:"ArrowUp", windowsVirtualKeyCode:38, nativeVirtualKeyCode:38});
  const afterKey = await evaluate(`(() => {
    const splitter=document.querySelector('#research-resize');
    const area=document.querySelector('#research-area');
    return {areaH:area.getBoundingClientRect().height, ariaNow:Number(splitter.getAttribute('aria-valuenow'))};
  })()`);
  assert.notEqual(afterKey.ariaNow, before.ariaNow, "keyboard resized research splitter: " + JSON.stringify({before, afterKey}));
  assert.ok(afterKey.areaH > before.areaH - 1, "ArrowUp grew research area: " + JSON.stringify({before, afterKey}));

  // Pointer drag resize.
  const drag = await evaluate(`(() => {
    const splitter=document.querySelector('#research-resize');
    const r=splitter.getBoundingClientRect();
    return {x:r.left+r.width/2, y:r.top+r.height/2};
  })()`);
  await send("Input.dispatchMouseEvent", {type:"mousePressed", x:drag.x, y:drag.y, button:"left", clickCount:1});
  await send("Input.dispatchMouseEvent", {type:"mouseMoved", x:drag.x, y:drag.y - 40, button:"left", clickCount:1});
  await send("Input.dispatchMouseEvent", {type:"mouseReleased", x:drag.x, y:drag.y - 40, button:"left", clickCount:1});
  const afterDrag = await evaluate(`(() => {
    const splitter=document.querySelector('#research-resize');
    const area=document.querySelector('#research-area');
    return {areaH:area.getBoundingClientRect().height, ariaNow:Number(splitter.getAttribute('aria-valuenow'))};
  })()`);
  assert.ok(afterDrag.ariaNow > afterKey.ariaNow, "pointer drag resized research splitter: " + JSON.stringify({afterKey, afterDrag}));

  // #207 tablet library asset-kind clipping and 3D VIEW badge wrap.
  await setViewport(768, 1024, true, true);
  const tabletUi = await evaluate(`(() => {
    const badge=document.querySelector('#view-badge');
    const br=badge.getBoundingClientRect();
    const row=document.querySelector('#library-list .asset-row');
    const kind=row?.querySelector('.asset-kind');
    const kr=kind?.getBoundingClientRect();
    const rr=row?.getBoundingClientRect();
    const style=getComputedStyle(badge);
    const kindStyle=kind?getComputedStyle(kind):null;
    return {
      badgeText:badge.textContent.trim(),
      badgeW:br.width, badgeH:br.height, badgeWhiteSpace:style.whiteSpace,
      kindText:kind?.textContent||'',
      kindW:kr?.width||0, kindH:kr?.height||0, rowW:rr?.width||0,
      kindOverflow:kindStyle?kindStyle.overflow:'', kindOverflowWrap:kindStyle?kindStyle.overflowWrap:''
    };
  })()`);
  assert.equal(tabletUi.badgeText.includes("3D VIEW"), true, "badge present");
  assert.equal(tabletUi.badgeWhiteSpace, "nowrap", "3D VIEW badge does not wrap: " + JSON.stringify(tabletUi));
  assert.ok(tabletUi.badgeH < 40, "3D VIEW badge is single-line height: " + JSON.stringify(tabletUi));
  if (tabletUi.kindText) {
    assert.ok(tabletUi.kindW <= tabletUi.rowW, "asset kind fits within row: " + JSON.stringify(tabletUi));
    assert.ok(tabletUi.kindH > 0 && tabletUi.kindH < 60, "asset kind is visible: " + JSON.stringify(tabletUi));
  }

  // #206 compact popovers: scroll affordance and controls reachable.
  await setViewport(390, 700, true, true);
  await navigate();
  await evaluate("document.querySelector('#try-sample').click(); true");
  await wait("document.querySelector('#asset-title')?.textContent === 'Procedural gate'", "sample loaded mobile");
  await evaluate("document.querySelector('#lighting-popover-toggle').click(); true");
  await wait("!document.querySelector('#lighting-popover').hidden", "lighting popover open");
  const pop = await evaluate(`(() => {
    const panel=document.querySelector('#lighting-popover');
    const reset=document.querySelector('#light-reset');
    const pr=panel.getBoundingClientRect();
    const rr=reset.getBoundingClientRect();
    const style=getComputedStyle(panel);
    // scroll to bottom to prove control is reachable
    panel.scrollTop = panel.scrollHeight;
    const afterTop = panel.scrollTop;
    const rr2=reset.getBoundingClientRect();
    const inside = rr2.top >= pr.top - 2 && rr2.bottom <= pr.bottom + 2;
    return {overflowY:style.overflowY,scrollHeight:panel.scrollHeight,clientH:panel.clientHeight,canScroll:panel.scrollHeight > panel.clientHeight+2,scrolled:afterTop,resetReachable:inside,panelH:pr.height,resetBottom:rr2.bottom,panelBottom:pr.bottom};
  })()`);
  assert.equal(pop.overflowY, "auto", "popover scrolls: " + JSON.stringify(pop));
  assert.equal(pop.resetReachable, true, "reset lighting reachable after scrolling: " + JSON.stringify(pop));
  if (pop.canScroll) assert.ok(pop.scrolled > 0, "popover actually scrolled: " + JSON.stringify(pop));

  // background popover too
  await evaluate("document.querySelector('#background-popover-toggle').click(); true");
  await wait("!document.querySelector('#background-popover').hidden", "background popover open");
  const bgPop = await evaluate(`(() => {
    const panel=document.querySelector('#background-popover');
    const reset=document.querySelector('#viewport-background-reset');
    const pr=panel.getBoundingClientRect();
    panel.scrollTop = panel.scrollHeight;
    const rr=reset.getBoundingClientRect();
    return {overflowY:getComputedStyle(panel).overflowY,resetReachable: rr.top >= pr.top - 2 && rr.bottom <= pr.bottom + 2,scrollHeight:panel.scrollHeight,clientH:panel.clientHeight};
  })()`);
  assert.equal(bgPop.overflowY, "auto");
  assert.equal(bgPop.resetReachable, true, "background reset reachable: " + JSON.stringify(bgPop));

  // #208 mobile movie header status clipping.
  const movie = await evaluate(`(() => {
    // Simulate movie view state via the actual UI elements.
    const wrap=document.querySelector('#movie-wrap');
    const note=document.querySelector('#movie-note');
    const summary=document.querySelector('#movie-summary');
    const status=document.querySelector('#local-cinema-status');
    const dock=document.querySelector('#local-cinema-dock');
    const options=document.querySelector('#local-cinema-options');
    const head=document.querySelector('.local-cinema-head');
    // make visible for layout measurement
    const prev={w:wrap.hidden,n:note.textContent,s:status.textContent,sum:summary.textContent,dh:dock.hidden,oh:options.hidden,ws:wrap.style.display,os:options.style.display,ds:dock.style.display};
    wrap.hidden=false; dock.hidden=false; options.hidden=false;
    wrap.style.display='flex'; options.style.display='block'; dock.style.display='block';
    note.textContent='Status: Local movie file is loaded and ready for playback in this session.';
    status.textContent='Playing 00:12 / 03:45 · 720p local file status line that should remain visible';
    summary.textContent='movie_sample.bin';
    const hr=head.getBoundingClientRect();
    const nr=note.getBoundingClientRect();
    const sr=status.getBoundingClientRect();
    const noteStyle=getComputedStyle(note);
    const statusStyle=getComputedStyle(status);
    const clippedVertically = nr.bottom > hr.bottom + 2;
    const clippedHoriz = nr.right > hr.right + 2;
    const statusVisible = sr.height > 0 && sr.width > 0;
    // restore
    note.textContent=prev.n; status.textContent=prev.s; summary.textContent=prev.sum; wrap.hidden=prev.w; dock.hidden=prev.dh; options.hidden=prev.oh; wrap.style.display=prev.ws; options.style.display=prev.os; dock.style.display=prev.ds;
    return {clippedVertically,clippedHoriz,statusVisible,headH:hr.height,noteH:nr.height,noteW:nr.width,headW:hr.width,noteWhiteSpace:noteStyle.whiteSpace,noteOverflow:noteStyle.overflow,statusOverflowWrap:statusStyle.overflowWrap};
  })()`);
  assert.equal(movie.clippedVertically, false, "movie header note not vertically clipped: " + JSON.stringify(movie));
  assert.equal(movie.clippedHoriz, false, "movie header note not horizontally clipped: " + JSON.stringify(movie));
  assert.equal(movie.statusVisible, true, "movie status visible: " + JSON.stringify(movie));
  assert.notEqual(movie.noteWhiteSpace, "nowrap", "movie note wraps on mobile: " + JSON.stringify(movie));
});
