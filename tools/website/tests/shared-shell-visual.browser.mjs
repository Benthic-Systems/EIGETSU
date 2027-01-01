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

  await t.test("mobile brand, theme icon and far-right menu stay in one row", async () => {
    for (const route of routes) for (const theme of ["light","dark"]) for (const width of [390,360,320]) {
      await go(route,width,844,theme,true);
      const layout=await evalPage(`(() => {
        const rect = s=>{const r=document.querySelector(s).getBoundingClientRect();return {x:r.x,right:r.right,mid:r.y+r.height/2,h:r.height,w:r.width}};
        const shown = s=>document.querySelector(s).getClientRects().length>0;
        const toggle=document.querySelector('.eigetsu-mobile-theme__toggle');
        return {brand:rect('.eigetsu-brand'),theme:rect('.eigetsu-mobile-theme__toggle'),menu:rect('.eigetsu-menu-toggle'),
          select:shown('.eigetsu-theme-select'),segmented:shown('.eigetsu-theme-control'),
          icons:[...toggle.querySelectorAll('svg')].filter(e=>e.getClientRects().length>0).length,
          name:toggle.getAttribute('aria-label'),border:getComputedStyle(toggle).borderTopWidth+' '+getComputedStyle(document.querySelector('.eigetsu-menu-toggle')).borderTopWidth,
          width:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth}
      })()`);
      const label=route+" "+theme+" "+width;
      assert.ok(Math.abs(layout.brand.mid-layout.theme.mid)<=3 && Math.abs(layout.theme.mid-layout.menu.mid)<=3,label+": global controls on one row");
      assert.ok(layout.brand.right<=layout.theme.x && layout.theme.right<=layout.menu.x,label+": brand, theme, then menu");
      assert.ok(layout.width-layout.menu.right<=14 && layout.menu.x-layout.theme.right<=10,label+": theme sits against the far-right menu, not beside the brand");
      assert.ok(layout.scrollWidth<=layout.width+1,label+": no horizontal overflow");
      for (const control of [layout.theme,layout.menu]) assert.ok(control.w>=44 && control.h>=44,label+": 44px touch target");
      assert.ok(!layout.select && !layout.segmented && layout.icons===1,label+": icon only theme control");
      assert.match(layout.name,/^Colour theme: /,label);
      assert.equal(layout.border,"0px 0px",label+": borderless");
    }
  });
  const tap = async selector => {
    const p=await evalPage(`(() => {const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
    await send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[p]});
    await send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
    await delay(120);
  };
  const disclosures = () => evalPage(`(() => ({
    theme:!document.querySelector('.eigetsu-mobile-theme__options').hidden,
    themeExpanded:document.querySelector('[data-eigetsu-theme-toggle]').getAttribute('aria-expanded'),
    menu:document.querySelector('[data-eigetsu-menu-toggle]').getAttribute('aria-expanded')==='true'
  }))()`);
  await t.test("with the menu open, one theme tap closes it and opens the choices", async () => {
    for (const route of chromeRoutes) {
      await go(route,390,844,"light",true);
      await tap(".eigetsu-menu-toggle");
      assert.deepEqual(await disclosures(),{theme:false,themeExpanded:"false",menu:true},route);
      await tap(".eigetsu-mobile-theme__toggle");
      assert.deepEqual(await disclosures(),{theme:true,themeExpanded:"true",menu:false},route+": single tap");
      await tap('.eigetsu-mobile-theme__options [data-eigetsu-theme-value="dark"]');
      assert.deepEqual(await disclosures(),{theme:false,themeExpanded:"false",menu:false},route);
      assert.equal(await evalPage("document.documentElement.dataset.eigetsuTheme"),"last-light",route);
      await tap(".eigetsu-mobile-theme__toggle");
      await tap(".eigetsu-menu-toggle");
      assert.deepEqual(await disclosures(),{theme:false,themeExpanded:"false",menu:true},route+": menu dismisses choices");
    }
  });
  await t.test("theme choices work from the keyboard and close when focus leaves", async () => {
    for (const route of chromeRoutes) {
      await go(route,390,844,"light");
      const open = async () => {
        await evalPage("document.querySelector('[data-eigetsu-theme-toggle]').focus()");
        await key("Enter","Enter",13);
        assert.equal((await disclosures()).theme,true,route+": Enter opens");
      };
      await open();
      for (const value of ["light","dark","system"]) {
        await key("Tab","Tab",9);
        assert.equal(await evalPage("document.activeElement.dataset.eigetsuThemeValue"),value,route);
        assert.equal((await disclosures()).theme,true,route+": stays open inside the choices");
      }
      await key("Tab","Tab",9);
      assert.deepEqual(await disclosures(),{theme:false,themeExpanded:"false",menu:false},route+": Tab past the choices closes");
      assert.ok(await evalPage("document.activeElement.hasAttribute('data-eigetsu-menu-toggle')"),route+": menu is next");
      await open();
      await send("Input.dispatchKeyEvent",{type:"keyDown",key:"Tab",code:"Tab",windowsVirtualKeyCode:9,modifiers:8});
      await send("Input.dispatchKeyEvent",{type:"keyUp",key:"Tab",code:"Tab",windowsVirtualKeyCode:9,modifiers:8});
      assert.equal((await disclosures()).theme,false,route+": Shift+Tab closes");
      await open();
      await key("Tab","Tab",9);
      await key("Escape","Escape",27);
      assert.equal((await disclosures()).theme,false,route+": Escape closes");
      assert.ok(await evalPage("document.activeElement.hasAttribute('data-eigetsu-theme-toggle')"),route+": Escape returns focus");
    }
  });
  await t.test("keyboard order follows the visible order across the breakpoint", async () => {
    const order = () => evalPage(`[...document.querySelector('.eigetsu-menu-toggle').parentNode.children]
      .map(e=>['eigetsu-brand','eigetsu-theme-slot','eigetsu-menu-toggle','eigetsu-primary-nav'].find(c=>e.classList.contains(c))).filter(Boolean).join()`);
    for (const route of chromeRoutes) {
      await go(route,1366,768,"light");
      assert.equal(await order(),"eigetsu-brand,eigetsu-menu-toggle,eigetsu-primary-nav,eigetsu-theme-slot",route+": desktop");
      await evalPage("document.querySelector('.eigetsu-theme-control [aria-pressed=true]').focus()");
      await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:false});
      await waitFor(()=>evalPage("document.activeElement.hasAttribute('data-eigetsu-theme-toggle')"),route+" focus to compact theme");
      assert.equal(await order(),"eigetsu-brand,eigetsu-theme-slot,eigetsu-menu-toggle,eigetsu-primary-nav",route+": phone");
      await send("Emulation.setDeviceMetricsOverride",{width:1366,height:768,deviceScaleFactor:1,mobile:false});
      await waitFor(()=>evalPage("!!document.activeElement.closest('.eigetsu-theme-control')"),route+" focus back to full theme");
    }
  });
  const capture = async selector => {
    const clip=await evalPage(`(() => {const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.x+scrollX,y:r.y+scrollY,width:r.width,height:r.height,scale:1}})()`);
    return (await send("Page.captureScreenshot",{format:"png",clip})).data;
  };
  const pixels = data => evalPage(`new Promise(resolve=>{const i=new Image();i.onload=()=>{const c=document.createElement('canvas');
    c.width=i.width;c.height=i.height;const x=c.getContext('2d');x.drawImage(i,0,0);const d=x.getImageData(0,0,i.width,i.height).data,out=[];
    for(let n=0;n<d.length;n+=4)out.push('rgb('+d[n]+','+d[n+1]+','+d[n+2]+')');resolve(out)};i.src='data:image/png;base64,${data}'})`);
  /* Pixels inside a control that stand out from its top-left background pixel. */
  const inked = async selector => {
    const all=await pixels(await capture(selector));
    return all.filter(color=>contrast(color,all[0])>=4.5).length;
  };
  await t.test("forced colours keep the hamburger and theme icons visible", async () => {
    try {
      for (const scheme of ["light","dark"]) for (const route of chromeRoutes) {
        await send("Emulation.setEmulatedMedia",{features:[{name:"forced-colors",value:"active"},{name:"prefers-color-scheme",value:scheme}]});
        await go(route,390,844,"system",true);
        assert.ok(await evalPage("matchMedia('(forced-colors: active)').matches"));
        const label=route+" "+scheme;
        assert.ok(await inked(".eigetsu-menu-toggle")>=40,label+": hamburger painted");
        assert.ok(await inked(".eigetsu-mobile-theme__toggle")>=30,label+": theme icon painted");
        // Negative control: the unfixed rule repaints the mask in the background colour.
        await evalPage("document.head.insertAdjacentHTML('beforeend','<style id=unfixed>.eigetsu-menu-toggle::before{forced-color-adjust:auto!important;background-color:currentColor!important}</style>')");
        await delay(60);
        assert.ok(await inked(".eigetsu-menu-toggle")<10,label+": the check detects an invisible hamburger");
        await evalPage("document.getElementById('unfixed').remove()");
      }
    } finally {
      await send("Emulation.setEmulatedMedia",{features:[]});
    }
  });
  await t.test("landing labels, hero links and scroll cue reach 4.5:1", async () => {
    const worst = async selector => {
      const color=await evalPage(`getComputedStyle(document.querySelector(${JSON.stringify(selector)})).color`);
      // Sample what is painted behind the glyphs by hiding only the text.
      await evalPage(`document.head.insertAdjacentHTML('beforeend','<style id=bare>${selector},${selector} *,${selector}::after{color:transparent!important;text-shadow:none!important;border-color:transparent!important;transition:none!important}</style>')`);
      await delay(60);
      const behind=await pixels(await capture(selector));
      await evalPage("document.getElementById('bare').remove()");
      return Math.min(...behind.map(background=>contrast(color,background)));
    };
    for (const theme of ["light","dark"]) for (const [w,h] of [[1366,768],[390,844],[360,640],[320,480]]) {
      await go("/",w,h,theme);
      for (const selector of [".hero-subtitle",".hero-link",".scroll-cue span"]) {
        const ratio=await worst(selector);
        assert.ok(ratio>=4.5,theme+" "+w+"x"+h+" "+selector+" "+ratio.toFixed(2));
      }
      const labels=await evalPage(`['.text-action','.eyebrow'].map(s=>({s,color:getComputedStyle(document.querySelector(s)).color,
        bg:getComputedStyle(document.body).backgroundColor}))`);
      for (const item of labels) assert.ok(contrast(item.color,item.bg)>=4.5,theme+" "+item.s);
    }
    // Negative control: the copper accent these labels used before does not pass.
    await go("/",390,844,"light");
    const old=await evalPage(`(() => {const e=document.querySelector('.eyebrow');e.style.color='var(--eigetsu-accent-warm)';
      return {color:getComputedStyle(e).color,bg:getComputedStyle(document.body).backgroundColor}})()`);
    assert.ok(contrast(old.color,old.bg)<4.5);
  });
  await t.test("short phone keeps the scroll cue in view and reveals the four tools", async () => {
    for (const theme of ["light","dark"]) {
      await go("/",320,480,theme);
      const state=await evalPage(`(() => {const r=s=>document.querySelector(s).getBoundingClientRect(),c=r('.scroll-cue');return {
        cueTop:c.top,cueBottom:c.bottom,linkBottom:r('.hero-link').bottom,height:innerHeight,
        hit:!!document.elementFromPoint(c.x+c.width/2,c.y+c.height/2)?.closest('.scroll-cue'),
        cards:document.querySelectorAll('.cards .card').length,footers:document.querySelectorAll('footer').length,
        overflow:[...document.querySelectorAll('.hero,.card')].some(e=>{const b=e.getBoundingClientRect();return b.left<-1||b.right>document.documentElement.clientWidth+1})}})()`);
      assert.ok(state.cueBottom<=state.height && state.hit,theme+": cue visible "+JSON.stringify(state));
      assert.ok(state.linkBottom<=state.cueTop,theme+": hero link clear of the cue");
      assert.equal(state.cards,4); assert.equal(state.footers,1); assert.equal(state.overflow,false);
      await evalPage("document.querySelector('.scroll-cue').focus()");
      await key("Enter","Enter",13);
      await waitFor(()=>evalPage("scrollY>200 && document.querySelector('.section-head').classList.contains('is-visible')"),"cue scrolls and reveals");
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
