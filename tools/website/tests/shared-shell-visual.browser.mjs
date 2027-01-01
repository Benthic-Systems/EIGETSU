// SPDX-License-Identifier: GPL-3.0-only
// Shared-shell regression against actual generated HTML/CSS and shared JS.
// No private content, external requests, GPU, or runtime game data.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp, readFile, realpath, rm, stat} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {setTimeout as delay} from "node:timers/promises";
import {connectCDP, findChromium, launchChromium, waitFor} from "../../eigetsu-asset-viewer/tools/browser-harness.mjs";

const root = path.resolve(process.env.EIGETSU_SHARED_VISUAL_ROOT ||
  fileURLToPath(new URL("../../../website/", import.meta.url)));
const routes = ["/", "/research/", "/about/", "/viewer/", "/dialogue/", "/archive/",
  "/research/tools/translation/", "/research/tools/dialogue-workbench/", "/research/publications/"];
const mime = {".html":"text/html; charset=utf-8", ".css":"text/css; charset=utf-8",
  ".js":"text/javascript; charset=utf-8", ".mjs":"text/javascript; charset=utf-8",
  ".json":"application/json", ".svg":"image/svg+xml", ".ttf":"font/ttf", ".woff2":"font/woff2"};
const chromeRoutes = ["/", "/viewer/", "/dialogue/", "/research/tools/dialogue-workbench/"];

test("shared shell responsive visual regressions", {timeout: 240000}, async t => {
  const server = createServer(async (req, res) => {
    try {
      let file = path.resolve(root, "." + decodeURIComponent(new URL(req.url, "http://localhost").pathname));
      if (file !== root && !file.startsWith(root + path.sep)) return res.writeHead(403).end();
      if ((await stat(file)).isDirectory()) file = path.join(file, "index.html");
      const ext = path.extname(file).toLowerCase();
      // Render the exact shell but do not load any media except bundled brand marks.
      if (!mime[ext] || (ext === ".svg" && !["moon.svg", "favicon.svg"].includes(path.basename(file)))) return res.writeHead(403).end();
      res.writeHead(200, {"Content-Type": mime[ext], "Cache-Control": "no-store"}).end(await readFile(file));
    } catch { if (!res.headersSent) res.writeHead(404); res.end(); }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = "http://127.0.0.1:" + server.address().port;
  const profile = await mkdtemp(path.join(os.tmpdir(), "eigetsu-shared-shell-"));
  let browser, cdp;
  t.after(async () => {
    if (cdp) { try { await cdp.call("Browser.close"); } catch {} cdp.close(); }
    if (browser?.browser && browser.browser.exitCode === null && browser.browser.signalCode === null) browser.browser.kill();
    if (browser?.exited) await Promise.race([browser.exited, delay(3000, undefined, {ref:false})]);
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    const actual = await realpath(profile), parent = await realpath(os.tmpdir());
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("eigetsu-shared-shell-")) throw new Error("Unexpected temporary profile path");
    await rm(actual, {recursive:true, force:true, maxRetries:6, retryDelay:200});
  });
  browser = await launchChromium(await findChromium(), profile, {args:[
    "--disable-gpu", "--disable-webgl", "--disable-accelerated-2d-canvas",
    "--renderer-process-limit=1", "--disable-sync", "--disable-domain-reliability",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1",
    "--proxy-server=http://127.0.0.1:1", "--proxy-bypass-list=127.0.0.1"
  ]});
  cdp = await connectCDP(browser.endpoint);
  const {targetId} = await cdp.call("Target.createTarget", {url:"about:blank"});
  const {sessionId} = await cdp.call("Target.attachToTarget", {targetId, flatten:true});
  const send = (method, params = {}) => cdp.call(method, params, sessionId);
  const evalPage = async expression => {
    const result = await send("Runtime.evaluate", {expression, awaitPromise:true, returnByValue:true});
    if (result.exceptionDetails) throw Error(result.exceptionDetails.text);
    return result.result.value;
  };
  for (const method of ["Page.enable", "Runtime.enable", "Network.enable"]) await send(method);
  await send("Network.setBlockedURLs", {urls:["https://*", "ws://*", "wss://*"]});
  const go = async (route, w, h, theme, touch = false) => {
    await send("Emulation.setDeviceMetricsOverride", {width:w, height:h, deviceScaleFactor:1, mobile:false});
    await send("Emulation.setTouchEmulationEnabled", {enabled:touch, maxTouchPoints:1});
    await send("Page.navigate", {url: origin + route});
    await waitFor(() => evalPage("document.readyState==='complete' && location.pathname===" + JSON.stringify(route) +
      " && !!document.querySelector('[data-eigetsu-whats-new]:not([hidden])')"), "ready " + route);
    await evalPage("localStorage.setItem('eigetsu-website-release', EIGETSU_RELEASES[0].id); EIGETSUTheme.set(" + JSON.stringify(theme) + ");");
    if (await evalPage("!!document.querySelector('.eigetsu-release-dialog[open]')"))
      await evalPage("document.querySelector('.eigetsu-release-close').click()");
    await evalPage("(async()=>{await document.fonts.ready; return true})()");
    await delay(30);
  };
  const key = async (k, code, vk) => {
    for(const type of ["keyDown","keyUp"]) await send("Input.dispatchKeyEvent", {type, key:k, code, windowsVirtualKeyCode:vk,
      ...(k === "Enter" && type === "keyDown" ? {text:"\r"} : {})});
  };
  const panelState = id => evalPage(`(() => {
    const p = document.getElementById(${JSON.stringify(id)}), l=p.querySelector('.eigetsu-nav-links'), a=l.lastElementChild.querySelector('a');
    const b=p.getBoundingClientRect(), r=l.getBoundingClientRect(), last=a.getBoundingClientRect();
    return {panelTop:b.top,panelBottom:b.bottom,listTop:r.top,listHeight:l.clientHeight,listScrollHeight:l.scrollHeight,
      scrollTop:l.scrollTop,lastBottom:last.bottom,lastHit:document.elementFromPoint(last.left+8,last.top+last.height/2)?.closest('a')===a,
      pageY:scrollY, listX:r.left+r.width/2,listY:r.top+Math.min(30,r.height/2),height:innerHeight}
  })()`);
  const openPanel = id => evalPage(`(() => {
    const b=document.querySelector('[aria-controls="'+${JSON.stringify(id)}+'"]');
    if(b.getAttribute('aria-expanded')!=='true')b.click();return b.getAttribute('aria-expanded');
  })()`);
  const luminance = color => {
    const values = color.match(/[\d.]+/g).slice(0,3).map(Number).map(v => (v/=255, v <= .04045 ? v / 12.92 : ((v+.055)/1.055)**2.4));
    return values.reduce((sum,v,i) => sum+v*[.2126,.7152,.0722][i],0);
  };
  const contrast = (a,b) => (Math.max(luminance(a),luminance(b))+.05)/(Math.min(luminance(a),luminance(b))+.05);

  await t.test("mobile brand, menu and theme stay in one consistent row", async () => {
    for (const route of routes) for (const theme of ["light","dark"]) for (const width of [390,360,320]) {
      await go(route,width,844,theme,true);
      const layout=await evalPage(`(() => {
        const rect = s=>{const e=document.querySelector(s),r=e.getBoundingClientRect();return {x:r.x,top:r.top,right:r.right,bottom:r.bottom,h:r.height,w:r.width}};
        return {brand:rect('.eigetsu-brand'),menu:rect('.eigetsu-menu-toggle'),theme:rect('.eigetsu-theme-select'),themeFont:parseFloat(getComputedStyle(document.querySelector('.eigetsu-theme-select')).fontSize),width:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth}
      })()`);
      const label=route+" "+theme+" "+width;
      assert.ok(Math.abs(layout.brand.top-layout.menu.top)<=2 && Math.abs(layout.menu.top-layout.theme.top)<=3,label+": global controls on one row");
      assert.ok(layout.brand.right<=layout.menu.x && layout.menu.right<=layout.theme.x,label+": visual order matches closed menu tab order");
      assert.ok(layout.theme.right<=layout.width+1 && layout.scrollWidth<=layout.width+1,label+": no horizontal overflow");
      assert.ok(layout.menu.h>=44 && layout.theme.h>=44,label+": touch-target height");
      assert.ok(layout.themeFont>=12,label+": compact selector text at least 12px");
    }
  });
  await t.test("workspace header keeps brand left and import actions after navigation/theme", async () => {
    for (const route of ["/dialogue/","/research/tools/dialogue-workbench/"]) {
      await go(route,1366,768,"dark");
      const layout=await evalPage(`(() => {const rect=s=>document.querySelector(s).getBoundingClientRect();return {
        brand:rect('.eigetsu-brand').left, navRight:rect('.eigetsu-primary-nav').right,
        themeLeft:rect('.eigetsu-theme-slot').left, themeRight:rect('.eigetsu-theme-slot').right,
        actions:rect('.top-actions').left, actionColor:getComputedStyle(document.querySelector('.top-actions .button-primary')).color,
        actionBg:getComputedStyle(document.querySelector('.top-actions .button-primary')).backgroundColor
      }})()`);
      assert.ok(layout.brand<=45,route+": workspace brand aligns with left gutter");
      assert.ok(layout.navRight<=layout.themeLeft && layout.themeRight<=layout.actions,route+": global navigation before local action");
      assert.ok(contrast(layout.actionColor,layout.actionBg)>=4.5,route+": dark primary action contrast");
    }
  });
  await t.test("short desktop Research dropdown scrolls links without moving the document", async () => {
    for (const route of ["/","/viewer/","/dialogue/"]) {
      await go(route,721,360,"dark");
      assert.equal(await openPanel("eigetsu-nav-research"),"true");
      const before=await panelState("eigetsu-nav-research");
      assert.ok(before.listScrollHeight>before.listHeight,route+": link list constrained and scrollable");
      assert.ok(before.panelBottom<=before.height-4,route+": panel fits short viewport");
      await send("Input.dispatchMouseEvent",{type:"mouseWheel", x:before.listX,y:before.listY,deltaX:0,deltaY:640});
      await waitFor(async()=> (await panelState("eigetsu-nav-research")).scrollTop>0,"wheel scroll");
      const after=await panelState("eigetsu-nav-research");
      assert.ok(after.lastHit,route+": final Research link is reachable by mouse");
      assert.equal(after.pageY,0,route+": document/header stays in place");
    }
  });
  await t.test("short mobile menu scrolls its disclosure rather than clipping the last links", async () => {
    await go("/viewer/",683,384,"dark",true);
    await evalPage("document.querySelector('.eigetsu-menu-toggle').click()");
    assert.equal(await openPanel("eigetsu-nav-research"),"true");
    const before=await evalPage(`(() => {const n=document.querySelector('.eigetsu-primary-nav'),r=n.getBoundingClientRect();return {
      bottom:r.bottom,client:n.clientHeight,scroll:n.scrollHeight,viewport:innerHeight};})()`);
    assert.ok(before.bottom<=before.viewport-4 && before.scroll>before.client,"whole mobile disclosure is bounded");
    const focused=await evalPage(`(() => {
      const n=document.querySelector('.eigetsu-primary-nav'),last=document.querySelector('#eigetsu-nav-research .eigetsu-nav-links li:last-child a');
      last.focus();const r=last.getBoundingClientRect(),nr=n.getBoundingClientRect();
      return {inside:r.top>=nr.top-1&&r.bottom<=nr.bottom+1,navScroll:n.scrollTop,pageY:scrollY}
    })()`);
    assert.ok(focused.inside && focused.navScroll>0,"keyboard focus scrolls the disclosure to the last link");
    assert.equal(focused.pageY,0);
  });
  await t.test("mobile disclosure keyboard focus stays within clipped scroll edges", async () => {
    for(const theme of ["light","dark"]) for(const route of chromeRoutes) {
      await go(route,320,360,theme,true);
      await evalPage("document.querySelector('.eigetsu-menu-toggle').focus()");
      await key("Enter","Enter",13);
      await key("Tab","Tab",9);
      const state = await evalPage(`(() => {
        const e=document.activeElement,n=document.querySelector('.eigetsu-primary-nav');
        const s=getComputedStyle(e),r=e.getBoundingClientRect(),nr=n.getBoundingClientRect();
        return {inside:n.contains(e),visible:e.matches(':focus-visible'),offset:parseFloat(s.outlineOffset),
          width:parseFloat(s.outlineWidth),style:s.outlineStyle,outline:s.outlineColor,
          background:getComputedStyle(document.querySelector('.eigetsu-site-header')).backgroundColor,
          left:r.left,right:r.right,navLeft:nr.left,navRight:nr.right};
      })()`);
      const label=route+" "+theme;
      assert.ok(state.inside && state.visible && state.width===2 && state.style==="solid",label+": actual focus on disclosure trigger");
      assert.ok(state.offset<=-state.width && state.left>=state.navLeft-1 && state.right<=state.navRight+1,label+": complete inward ring inside scroll container");
      assert.ok(contrast(state.outline,state.background)>=3,label+": mobile focus contrast");
      await key("Enter","Enter",13);
      await key("Tab","Tab",9);
      const child=await evalPage(`(() => {
        const e=document.activeElement,s=getComputedStyle(e);
        return {inside:!!e.closest('.eigetsu-nav-panel'),visible:e.matches(':focus-visible'),
          offset:parseFloat(s.outlineOffset),width:parseFloat(s.outlineWidth)};
      })()`);
      assert.ok(child.inside&&child.visible&&child.width===2&&child.offset<=-child.width,label+": inward ring on child link");
    }
  });
  await t.test("keyboard focus ring uses content contrast inside light desktop overlay", async () => {
    for(const route of chromeRoutes) {
      await go(route,1366,768,"light");
      await evalPage("document.querySelector('[aria-controls=eigetsu-nav-explore]').focus()");
      await key("Enter","Enter",13);await key("Tab","Tab",9);
      const colors=await evalPage(`(() => {const a=document.activeElement,p=document.querySelector('#eigetsu-nav-explore'),s=getComputedStyle(a);return {
        inside:p.contains(a),visible:a.matches(':focus-visible'),outline:s.outlineColor,width:s.outlineWidth,style:s.outlineStyle,
        background:getComputedStyle(p).backgroundColor
      }})()`);
      assert.ok(colors.inside&&colors.visible&&colors.width==="2px"&&colors.style==="solid",route+": actual keyboard focus in overlay");
      assert.ok(contrast(colors.outline,colors.background)>=3,route+": ring stands out on First Light surface");
    }
  });
  await t.test("What's New jumps keep focus targets below sticky heading and mobile separator hidden", async () => {
    for(const route of ["/","/viewer/","/dialogue/"]) for(const [w,h,touch] of [[1366,768,false],[390,844,true],[721,360,false]]) {
      await go(route,w,h,"dark",touch);
      if(touch) await evalPage("document.querySelector('.eigetsu-menu-toggle').click()");
      await evalPage("document.querySelector('[data-eigetsu-whats-new]').click()");
      const state=await evalPage(`(() => {const d=document.querySelector('.eigetsu-release-dialog'),head=d.querySelector('.eigetsu-release-heading'),
        results=[...d.querySelectorAll('.eigetsu-release-index button')].map(b=>{b.click();const a=document.activeElement,ar=a.getBoundingClientRect(),hr=head.getBoundingClientRect();return {
        label:b.textContent,top:ar.top,headingBottom:hr.bottom,bottom:ar.bottom,dialogBottom:d.getBoundingClientRect().bottom,
        hit:document.elementFromPoint(ar.left+8,ar.top+ar.height/2)?.closest('p,summary')===a
      }}), relative=d.querySelector('.eigetsu-release-relative');
      return {results,separator:getComputedStyle(d.querySelector('.eigetsu-release-separator')||d).display,
        color:getComputedStyle(relative).color,bg:getComputedStyle(d).backgroundColor};})()`);
      for(const r of state.results) assert.ok(r.top>=r.headingBottom-1 && r.bottom<=r.dialogBottom+1 && r.hit,route+" "+w+" "+r.label+": focused target unobscured");
      if(w===390) assert.equal(state.separator,"none",route+": no orphaned mobile date separator");
      assert.ok(contrast(state.color,state.bg)>=4.5,route+": date metadata contrast on Last Light overlay");
      await evalPage("document.querySelector('.eigetsu-release-close').click()");
      assert.ok(await evalPage("document.activeElement.hasAttribute('data-eigetsu-whats-new')"),route+": focus returns to invoking control");
    }
  });
});
