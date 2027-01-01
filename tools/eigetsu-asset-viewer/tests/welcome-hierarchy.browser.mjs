// SPDX-License-Identifier: GPL-3.0-only
// Public-first welcome: two local source choices and the separate sample action
// stay reachable at desktop/mobile sizes; advanced local handling details remain
// keyboard accessible in the existing disclosure.
// Synthetic browser only; no game/private data.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdir, mkdtemp, readFile, realpath, rm, writeFile} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {browserAssets} from "../tools/modules.mjs";

const source = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src");
const website = path.resolve(source, "../../../website");
const evidenceDir = process.env.WELCOME_EVIDENCE_DIR || null;

test("Round VI welcome hierarchy: choices above footer, no stray notes, disclosure works", {timeout:180000}, async t => {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "eigetsu-welcome-hierarchy-"));
  const server = createServer(async (req, res) => {
    const name = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname).replace(/^\/+/, "") || "index.html";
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
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("eigetsu-welcome-hierarchy-")) throw Error("Unexpected profile path");
    await rm(actual, {recursive:true, force:true, maxRetries:6, retryDelay:200});
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const origin = "http://127.0.0.1:" + server.address().port + "/";
  launched = await launchChromium(executable, profile);
  cdp = await connectCDP(launched.endpoint);
  const {targetId} = await cdp.call("Target.createTarget", {url:"about:blank"});
  const {sessionId} = await cdp.call("Target.attachToTarget", {targetId, flatten:true});
  const send = (method, params = {}) => cdp.call(method, params, sessionId);
  const evaluate = async expression => {
    const result = await send("Runtime.evaluate", {expression, returnByValue:true, awaitPromise:true});
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  };
  const shot = async name => {
    const s = await send("Page.captureScreenshot", {format:"png", captureBeyondViewport:false});
    const bytes = Buffer.from(s.data, "base64");
    assert.ok(bytes.length > 8, "screenshot returned bytes");
    if (evidenceDir) { await mkdir(evidenceDir, {recursive:true}); await writeFile(path.join(evidenceDir, name), bytes); }
  };

  await send("Page.enable"); await send("Runtime.enable");

  async function measure(width, height) {
    await send("Emulation.setDeviceMetricsOverride", {width, height, deviceScaleFactor:1, mobile: width < 700});
    await send("Page.navigate", {url: origin + "index.html"});
    await waitFor(() => evaluate('!!document.querySelector("#viewer-start-choose") && !document.querySelector("#folder-remember")?.disabled'), "viewer init", 30000);
    await evaluate('document.querySelector("[data-eigetsu-theme-value=light]").click(); true');
    const light=await evaluate('({theme:document.documentElement.getAttribute("data-theme"),width:document.documentElement.scrollWidth})');
    assert.equal(light.theme,"light","light theme applies at "+width+"px");
    assert.ok(light.width<=width+1,"light theme has no horizontal overflow at "+width+"px");
    await evaluate('document.querySelector("[data-eigetsu-theme-value=dark]").click(); true');
    assert.equal(await evaluate('document.documentElement.getAttribute("data-theme")'),"dark","dark theme applies at "+width+"px");
    await evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))");
    return evaluate(`(()=>{
      const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); const cs = getComputedStyle(el); return {id:el.id||'', top:b.top, bottom:b.bottom, left:b.left, right:b.right, width:b.width, height:b.height, visible:!!(b.width&&b.height) && cs.visibility!=='hidden' && cs.display!=='none'}; };
      const footer = r(document.querySelector('.statusbar'));
      const tiles = [...document.querySelectorAll('.viewer-entry-tile')].map(el => {
        const b = el.getBoundingClientRect(); const cs = getComputedStyle(el);
        return {id:el.id, text:(el.querySelector('.viewer-entry-tile-title')?.textContent||'').trim(), top:b.top, bottom:b.bottom, left:b.left, right:b.right, width:b.width, height:b.height, visible:!!(b.width&&b.height) && cs.visibility!=='hidden' && cs.display!=='none'};
      });
      const note = document.querySelector('.viewer-start-local-note');
      const advancedNote = document.querySelector('.viewer-start-advanced-note');
      const noteRect = note ? note.getBoundingClientRect() : null;
      const noteInDisclosure = !!advancedNote && !!advancedNote.closest('#folder-management');
      const noteInCard = !!advancedNote && !!advancedNote.closest('.folder-management-card');
      const disclosure = document.querySelector('#folder-management');
      const disclosureRect = disclosure ? disclosure.getBoundingClientRect() : null;
      const folderInspector = r(document.querySelector('#folder-inspector'));
      const strayFolderNotes = [...document.querySelectorAll('h2,p')].filter(el => {
        const t = (el.textContent||'').trim();
        if (t !== 'Folder notes' && t !== 'Local processing') return false;
        const b = el.getBoundingClientRect(); const cs = getComputedStyle(el);
        const visible = !!(b.width&&b.height) && cs.visibility!=='hidden' && cs.display!=='none';
        if (!visible) return false;
        // A visible note inside the inspector is only stray if the inspector is not part of the normal hidden aside flow.
        return !!el.closest('#folder-inspector');
      }).map(el => { const b = el.getBoundingClientRect(); return {text:(el.textContent||'').trim(), top:b.top, width:b.width, height:b.height, withinInspector:!!el.closest('#folder-inspector')}; });
      const advancedRect=advancedNote?.getBoundingClientRect();
      const demo=document.querySelector('.viewer-start-sample');const demoRect=demo?.getBoundingClientRect();
      return {viewport:{w:innerWidth,h:innerHeight,scrollW:document.documentElement.scrollWidth}, footer, tiles, noteInDisclosure, noteInCard, noteVisible: !!(noteRect && noteRect.width && noteRect.height), advancedVisible:!!(advancedRect&&advancedRect.width&&advancedRect.height), demoVisible:!!(demoRect&&demoRect.width&&demoRect.height), previewHidden:document.querySelector('#preview-panel').hidden, disclosure: {open: disclosure?.open, visible: !!(disclosureRect && disclosureRect.width && disclosureRect.height), top: disclosureRect?.top, bottom: disclosureRect?.bottom, width: disclosureRect?.width}, folderInspector, strayFolderNotes};
    })()`);
  }

  for (const [name, width, height] of [["1400x900", 1400, 900], ["390x844", 390, 844]]) {
    await t.test(name + ": choices above footer, no stray notes, disclosure works", async () => {
      const m = await measure(width, height);

      // Only local sources are presented as primary choices; demo is separate.
      assert.deepEqual(m.tiles.map(x => x.text), ["Open game folder", "Open individual files"], "two local source choices present in order");
      for (const tile of m.tiles) {
        assert.equal(tile.visible, true, tile.text + " visible at " + name);
        assert.ok(tile.bottom <= m.footer.top - 1, tile.text + " bottom " + tile.bottom + " must be above footer top " + m.footer.top + " at " + name);
        assert.ok(tile.top >= 0, tile.text + " top on screen at " + name);
      }

      // No stray full-width Folder Notes / Local processing block.
      assert.deepEqual(m.strayFolderNotes, [], "no stray visible Folder notes block at " + name);
      assert.equal(m.folderInspector?.visible ?? false, false, "folder-inspector is not shown as a separate block at " + name);

      // Local/read-only reassurance is inside the secondary disclosure/card, not a separate note.
      assert.equal(m.noteVisible, true, "short local-only reassurance visible at " + name);
      assert.equal(m.demoVisible, true, "optional synthetic demo remains visible at " + name);
      assert.equal(m.previewHidden, true, "no asset preview is shown before an explicit choice at " + name);
      assert.equal(m.noteInDisclosure, true, "detailed local/read-only reassurance inside disclosure at " + name);
      assert.equal(m.noteInCard, true, "detailed reassurance inside disclosure card at " + name);
      // Advanced details stay hidden until disclosure is opened.
      assert.equal(m.disclosure.open, false, "disclosure closed by default at " + name);
      assert.equal(m.advancedVisible, false, "advanced reassurance stays collapsed at " + name);
      await shot("asset-welcome-" + name + "-dark.png");

      // Disclosure works (keyboard/interaction): open and confirm reassurance becomes visible.
      await evaluate('document.querySelector("#folder-management > summary").focus(); true');
      assert.equal(await evaluate('document.activeElement === document.querySelector("#folder-management > summary")'), true, "summary focusable at " + name);
      await send("Input.dispatchKeyEvent", {type:"keyDown",key:"Enter",code:"Enter",text:"\r",unmodifiedText:"\r",windowsVirtualKeyCode:13,nativeVirtualKeyCode:13});
      await send("Input.dispatchKeyEvent", {type:"keyUp",key:"Enter",code:"Enter",windowsVirtualKeyCode:13,nativeVirtualKeyCode:13});
      await waitFor(() => evaluate('document.querySelector("#folder-management").open === true'), "disclosure opens at " + name, 5000);
      const afterOpen = await evaluate(`(()=>{
        const note=document.querySelector('.viewer-start-advanced-note'); const b=note?.getBoundingClientRect();
        const disc=document.querySelector('#folder-management');
        return {open:disc.open, noteVisible:!!(b&&b.width&&b.height), noteInDisclosure:!!note?.closest('#folder-management'), text:(note?.textContent||'').trim()};
      })()`);
      assert.equal(afterOpen.open, true, "disclosure open at " + name);
      assert.equal(afterOpen.noteVisible, true, "reassurance visible inside open disclosure at " + name);
      assert.equal(afterOpen.noteInDisclosure, true, "reassurance remains inside disclosure at " + name);
      assert.match(afterOpen.text, /Local only/i, "reassurance text present at " + name);
      assert.match(afterOpen.text, /not uploaded/i, "read-only reassurance present at " + name);
      assert.match(afterOpen.text, /Unsupported or damaged archives are reported during indexing/i, "indexing limitation preserved at " + name);
      await send("Input.dispatchKeyEvent", {type:"keyDown",key:" ",code:"Space",text:" ",unmodifiedText:" ",windowsVirtualKeyCode:32,nativeVirtualKeyCode:32});
      await send("Input.dispatchKeyEvent", {type:"keyUp",key:" ",code:"Space",windowsVirtualKeyCode:32,nativeVirtualKeyCode:32});
      await waitFor(() => evaluate('document.querySelector("#folder-management").open === false'), "keyboard disclosure closes at " + name, 5000);

      await evaluate('document.querySelector("#viewer-start-sample").click(); true');
      await waitFor(() => evaluate('!document.querySelector("#preview-panel").hidden && document.querySelector("#asset-title").textContent==="Procedural gate"'), "explicit synthetic demo at " + name, 15000);
      await shot("asset-demo-" + name + "-dark.png");

      // No horizontal overflow at 390.
      if (width <= 390) {
        assert.ok(m.viewport.scrollW <= 391, "no horizontal overflow at " + name);
        await evaluate('document.querySelector("#viewer-start-open").scrollIntoView({block:"center"}); true');
        const reachable=await evaluate('(()=>{const r=document.querySelector("#viewer-start-open").getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight})()');
        assert.equal(reachable,true,"individual file choice can be brought fully into view on a short phone");
      }

      await shot("welcome-hierarchy-" + name + ".png");
    });
  }
});
