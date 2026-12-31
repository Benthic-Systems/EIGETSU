// SPDX-License-Identifier: GPL-3.0-only
// Browser regression for the joint, COLL and cloth research tables: wide
// columns stay inside their own scroll region, headers stay with their rows,
// and joints can be looked up by decoded ID. Layout is measured at 1440, 900
// and 390 pixels. Synthetic G1M and G1CO fixtures only.
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp, realpath, rm, writeFile} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {connectCDP, findChromium, launchChromium, waitFor} from "../tools/browser-harness.mjs";
import {readBrowserAsset} from "../tools/browser-assets.mjs";
import {browserAssets as assets} from "../tools/modules.mjs";
import {g1m, collFixture, nunoFixture} from "./fixtures.mjs";
import {parseG1MNuno} from "../src/nuno.js";
import {clothGridEntries, rawSolverRows} from "../src/cloth-sim.js";

const u16=n=>{const b=Buffer.alloc(2);b.writeUInt16LE(n);return b;};
const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n>>>0);return b;};
const i32=n=>{const b=Buffer.alloc(4);b.writeInt32LE(n);return b;};
const f32=n=>{const b=Buffer.alloc(4);b.writeFloatLE(n);return b;};
const cat=(...parts)=>Buffer.concat(parts.flat(Infinity));

// One NUNO5 grid with per-node and distance records, so every table has rows.
function gridNuno(w=3,r=25){
  const records=[],skin=[],distance=[];
  for(let i=0;i<w*r;i++){
    const row=Math.floor(i/w),col=i%w;
    records.push(cat(...[col,-row,0].map(f32),...[0,1,0].map(f32),
      i32(col?i-1:-1),i32(col<w-1?i+1:-1),i32(row?i-w:-1),i32(row<r-1?i+w:-1),i32(row<1?1:0)));
    skin.push(cat(f32(1),f32(0),f32(0),f32(0),u32(1),Buffer.alloc(4),Buffer.alloc(8)));
    if(row) distance.push(cat(u32(i),u32(col),f32(row)));
  }
  return nunoFixture({sections:[{type:0x00030005,subs:[cat(u16(0),u16(0),u32(0),u32(0),
    i32(2),i32(0),i32(0),i32(0),i32(0),...records,...skin,...distance)]}]});
}

// A single 40-joint chain (the deepest indentation the list has to carry) and
// one cloth solver submesh, whose long attachment text stresses that table.
function model(){
  const primitives=[{primitive:3,vertexStart:0,vertexCount:4,indexStart:0,indexCount:6}];
  return g1m({skeleton:40,jointOverrides:{2:{translation:[0.123456,-12.5,1234.5]}},
    submeshes:[{paletteIndex:0,primitives},{paletteIndex:0,primitives}],
    meshGroups:[{name:"solver",kind:1,indices:[0]},{name:"body",kind:0,indices:[1]}],
    coll:collFixture({sets:Array.from({length:30},(_,i)=>({usage:1,entries:[{type:5},{type:6,boneId:i}]}))}),
    nuno:gridNuno()});
}

// Minimal HLP_3 tetrahedron hull, so the G1CO collision table has rows.
function collisionHull(){
  const body=Buffer.alloc(0x68+4*16+12);
  body.write("HLP_3",0);
  body.writeUInt32LE(body.length,0x0c);
  body.writeUInt32LE(4,0x10);body.writeUInt32LE(0x50,0x14);body.writeUInt32LE(4,0x18);
  body.writeUInt16LE(0x68,0x1c);body.writeUInt16LE(0x68+4*16+4,0x1e);
  for(let i=0;i<8;i++){body.writeUInt16LE(0x68+4*16,0x20+i*4);body.writeUInt16LE(2,0x22+i*4);}
  [0,2,1,0,1,3,0,3,2,1,2,3].forEach((index,k)=>body.writeUInt16LE(index,0x50+k*2));
  [[0,0,0],[1,0,0],[0,1,0],[0,0,1]].forEach((point,i)=>point.forEach((value,k)=>body.writeFloatLE(value,0x68+i*16+k*4)));
  return cat(Buffer.from("OC1G"),u32(50),Buffer.from([0,0,1,2]),u32(16+body.length),body);
}

// Table regions with the control that precedes each one in tab order.
const REGIONS = [
  {id:"coll-rows", before:"#stage-research-coll", tall:true},
  {id:"nuno-rows", before:"#coll-scroll", tall:true},
  {id:"cloth-mesh-rows", before:"#nuno-scroll", tall:false},
  {id:"dynamics-record-rows", before:"#dynamics-records>summary", tall:true},
  {id:"dynamics-distance-rows", before:"#dynamics-distances>summary", tall:true},
  {id:"dynamics-raw-rows", before:"#dynamics-raw>summary", tall:false}
];

test("research tables stay readable in the narrow inspector", {timeout:120000}, async t => {
  const executable = await findChromium();
  const profile = await mkdtemp(path.join(os.tmpdir(), "eigetsu-research-tables-"));
  const first = path.join(profile, "first.g1m"), second = path.join(profile, "second.g1m");
  await writeFile(first, model());
  await writeFile(second, model());
  const hull = path.join(profile, "hull.g1co");
  await writeFile(hull, collisionHull());
  const server = createServer(async (req, res) => {
    const name = new URL(req.url, "http://127.0.0.1").pathname.slice(1) || "index.html";
    if (req.method !== "GET" || (!assets.has(name) && !name.startsWith("shared/"))) { res.writeHead(404).end(); return; }
    try {
      const bytes = await readBrowserAsset(name, import.meta.url);
      const type = name.endsWith(".css") ? "text/css; charset=utf-8" : name.endsWith(".js") ? "text/javascript; charset=utf-8" :
        name.endsWith(".svg") ? "image/svg+xml" : assets.get(name);
      res.writeHead(200, {"Content-Type":type, "Cache-Control":"no-store"}).end(bytes);
    } catch { res.writeHead(404).end(); }
  });
  let launched = null, cdp = null;
  t.after(async () => {
    if (cdp) { try { await cdp.call("Browser.close"); } catch {} cdp.close(); }
    if (launched?.browser && launched.browser.exitCode === null && launched.browser.signalCode === null) launched.browser.kill();
    if (launched?.exited) await Promise.race([launched.exited, new Promise(resolve => setTimeout(resolve, 3000))]);
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    const actual = await realpath(profile), parent = await realpath(os.tmpdir());
    if (path.dirname(actual) !== parent || !path.basename(actual).startsWith("eigetsu-research-tables-"))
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
  const key = async (name, code) => {
    const base = {key:name, code:name, windowsVirtualKeyCode:code, nativeVirtualKeyCode:code};
    await send("Input.dispatchKeyEvent", {type:"keyDown", ...base, ...(name === "Enter" ? {text:"\r"} : {})});
    await send("Input.dispatchKeyEvent", {type:"keyUp", ...base});
  };
  const open = async (file, name) => {
    const input = await send("Runtime.evaluate", {expression:'document.querySelector("#file-input")'});
    await send("DOM.setFileInputFiles", {files:[file], objectId:input.result.objectId});
    await waitFor(async () => (await evaluate('document.querySelector("#asset-title").textContent')) === name, name + " open");
  };
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", {width:1440, height:900, deviceScaleFactor:1, mobile:false});
  await send("Page.navigate", {url:"http://127.0.0.1:" + server.address().port + "/"});
  await waitFor(async () => {
    try { return await evaluate('!!document.querySelector("#folder-remember") && !document.querySelector("#folder-remember").disabled'); }
    catch { return false; }
  }, "viewer initialization");
  await open(first, "first.g1m");
  await evaluate(`(() => {
    document.querySelector("#inspector-tab-more").click();
    document.querySelector("#research-disclosure").open = true;
    document.querySelector("#dynamics-overlay").click();
    for (const details of document.querySelectorAll("#dynamics-panel details")) details.open = true;
  })()`);

  // Wide tables scroll inside their own focusable region, not the whole tab.
  const layout = await evaluate(`(() => {
    const panel = document.querySelector("#inspector-panel-more");
    const ids = ["coll-rows","nuno-rows","dynamics-record-rows","dynamics-distance-rows","dynamics-raw-rows"];
    return {overflow: panel.scrollWidth - panel.clientWidth, regions: ids.map(id => {
      const region = document.getElementById(id).closest(".tech-scroll");
      return {id, tabIndex: region.tabIndex, role: region.getAttribute("role"), label: region.getAttribute("aria-label"),
        height: region.getBoundingClientRect().height, right: region.getBoundingClientRect().right - panel.getBoundingClientRect().right,
        rows: document.getElementById(id).children.length};
    })};
  })()`);
  assert.ok(layout.overflow <= 2, JSON.stringify(layout));
  for (const region of layout.regions) {
    assert.equal(region.tabIndex, 0, region.id);
    assert.equal(region.role, "region", region.id);
    assert.ok(region.label && region.rows > 0, JSON.stringify(region));
    assert.ok(region.height <= 362 && region.right <= 0, JSON.stringify(region));
  }

  // The header stays at the top of the region while its rows scroll.
  for (const body of ["coll-rows","dynamics-record-rows","dynamics-distance-rows"]) {
    const sticky = await evaluate(`(() => {
      const region = document.getElementById("${body}").closest(".tech-scroll");
      region.scrollTop = 150;
      const head = region.querySelector("thead th").getBoundingClientRect();
      return {scrolled: region.scrollTop, offset: head.top - region.getBoundingClientRect().top};
    })()`);
    assert.ok(sticky.scrolled > 0 && Math.abs(sticky.offset) <= 2, body + " " + JSON.stringify(sticky));
  }

  // Parent IDs are visible on the row, values are unchanged, and a deep chain
  // keeps a usable content width.
  const joints = await evaluate(`(() => {
    const rows = [...document.querySelectorAll(".joint-row")], deep = rows.at(-1), style = getComputedStyle(deep);
    return {count: rows.length, root: rows[0].querySelector(".joint-parent").textContent,
      parent: rows[2].querySelector(".joint-parent").textContent, trs: rows[2].querySelector(".joint-trs").textContent,
      content: deep.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight), width: deep.clientWidth};
  })()`);
  assert.equal(joints.count, 40);
  assert.equal(joints.root, "root");
  assert.equal(joints.parent, "parent 1");
  assert.equal(joints.trs, "T 0.123, -12.500, 1234.500 · R 0.000, 0.000, 0.000, 1.000");
  assert.ok(joints.content >= joints.width * 0.55, JSON.stringify(joints));

  // Lookup by decoded ID, then keyboard movement over the matching rows only.
  const state = () => evaluate(`({
    shown: [...document.querySelectorAll(".joint-row")].filter(row => row.offsetParent).map(row => row.querySelector(".joint-index").textContent),
    status: document.querySelector("#joints-match").textContent,
    hidden: document.querySelector("#joints-match").hidden,
    value: document.querySelector("#joints-search").value,
    focus: document.activeElement.querySelector?.(".joint-index")?.textContent ?? document.activeElement.id,
    detail: document.querySelector("#joints-detail").textContent
  })`);
  const type = async text => {
    await evaluate(`(() => { const box = document.querySelector("#joints-search"); box.focus(); box.value = ""; })()`);
    await send("Input.insertText", {text});
  };
  await type("parent 7");
  assert.deepEqual((await state()).shown, ["#8"]);
  assert.equal((await state()).status, "1 match in 40 joints.");
  await type("g39");
  await key("Enter", 13);
  const found = await state();
  assert.equal(found.focus, "#39");
  assert.match(found.detail, /^Joint 39 · global 39 · parent 38 · depth 39 · T \(/);
  await key("ArrowDown", 40);
  assert.equal((await state()).focus, "#39", "arrows stay inside the matches");
  await type("999");
  assert.deepEqual((await state()).shown, []);
  assert.equal((await state()).status, "0 matches in 40 joints.");
  await type("hand");
  assert.equal((await state()).shown.length, 40, "an unrecognised query hides nothing");
  assert.match((await state()).status, /^Not a joint ID search/);
  await type("root");
  await key("Escape", 27);
  const cleared = await state();
  assert.equal(cleared.value, "");
  assert.equal(cleared.hidden, true);
  assert.equal(cleared.shown.length, 40);
  assert.equal(cleared.focus, "joints-search");

  // Another model starts without the previous lookup or table position.
  await type("#3");
  await evaluate('document.querySelector("#coll-scroll").scrollTop = 150; document.querySelector("#coll-scroll").scrollLeft = 60; document.querySelector("#inspector-tab-overview").click(); true');
  await open(second, "second.g1m");
  await evaluate('document.querySelector("#inspector-tab-more").click()');
  const next = await state();
  assert.equal(next.value, "");
  assert.equal(next.shown.length, 40);
  assert.deepEqual(await evaluate('[document.querySelector("#coll-scroll").scrollTop, document.querySelector("#coll-scroll").scrollLeft]'), [0, 0]);

  const rawRows = rawSolverRows(clothGridEntries(parseG1MNuno(gridNuno()))[0].sub)
    .map(row => ["0x" + row.offset.toString(16), row.raw, row.f32, row.u32, row.meaning].map(String));

  // Measured in the page: what sticks out of the viewport or a scroll owner.
  const clipping = () => evaluate(`(() => {
    const scrolled = element => element.closest(".bind-scroll, .joints-list");
    return {
      document: document.documentElement.scrollWidth - innerWidth,
      body: document.body.scrollWidth - innerWidth,
      pageOffset: document.scrollingElement.scrollLeft,
      tabOffset: document.querySelector("#inspector-panel-more").scrollLeft + document.querySelector(".inspector-content").scrollLeft,
      tabOverflow: document.querySelector("#inspector-panel-more").scrollWidth - document.querySelector("#inspector-panel-more").clientWidth,
      outside: [...document.querySelectorAll("#research-disclosure *, #dynamics-section *")].filter(element => {
        if (scrolled(element) && !element.matches(".bind-scroll, .joints-list")) return false;
        const box = element.getBoundingClientRect();
        return box.width > 0 && (box.left < -0.5 || box.right > innerWidth + 0.5);
      }).map(element => element.id || element.tagName)
    };
  })()`);
  const assertNoClipping = async label => {
    const page = await clipping(), detail = label + " " + JSON.stringify(page);
    assert.ok(page.document <= 0 && page.body <= 0, detail);
    assert.equal(page.pageOffset, 0, detail);
    assert.equal(page.tabOffset, 0, detail);
    assert.ok(page.tabOverflow <= 2, detail);
    assert.deepEqual(page.outside, [], detail);
  };
  const measure = id => evaluate(`(() => {
    const region = document.getElementById("${id}").closest(".tech-scroll"), box = region.getBoundingClientRect();
    const lines = element => {
      const range = document.createRange(); range.selectNodeContents(element);
      return new Set([...range.getClientRects()].map(rect => Math.round(rect.top))).size;
    };
    return {
      left: box.left, right: box.right, viewport: innerWidth,
      overflowX: region.scrollWidth - region.clientWidth, overflowY: region.scrollHeight - region.clientHeight,
      headings: [...region.querySelectorAll("thead th")].map(th => ({text: th.textContent, lines: lines(th),
        whiteSpace: getComputedStyle(th).whiteSpace, spill: th.scrollWidth - th.clientWidth}))
    };
  })()`);
  const assertHeadings = (id, layout) => {
    for (const heading of layout.headings) {
      assert.equal(heading.whiteSpace, "normal", id + " " + JSON.stringify(heading));
      assert.ok(heading.spill <= 1, id + " " + JSON.stringify(heading));
    }
  };
  // Focus arrives by Tab from the preceding control, never by script.
  const tabTo = async (before, id) => {
    await evaluate(`document.querySelector("${before}").focus(); true`);
    await key("Tab", 9);
    const focus = await evaluate(`(() => {
      const region = document.getElementById("${id}").closest(".tech-scroll");
      return {reached: document.activeElement === region, visible: region.matches(":focus-visible"),
        outline: getComputedStyle(region).outlineStyle, active: document.activeElement.id || document.activeElement.tagName};
    })()`);
    assert.ok(focus.reached && focus.visible && focus.outline !== "none", id + " " + JSON.stringify(focus));
  };
  const offsets = id => evaluate(`(() => { const region = document.getElementById("${id}").closest(".tech-scroll");
    return {x: region.scrollLeft, y: region.scrollTop}; })()`);

  for (const [width, height, mobile] of [[900, 900, false], [390, 844, true]]) {
    await t.test("measured layout and keyboard access at " + width + "px", async () => {
      await send("Emulation.setDeviceMetricsOverride", {width, height, deviceScaleFactor:1, mobile});
      await send("Page.navigate", {url:"about:blank"});
      await send("Page.navigate", {url:"http://127.0.0.1:" + server.address().port + "/"});
      await waitFor(async () => {
        try { return await evaluate('!!document.querySelector("#folder-remember") && !document.querySelector("#folder-remember").disabled'); }
        catch { return false; }
      }, "viewer initialization");
      assert.equal(await evaluate("innerWidth"), width);
      await open(first, "first.g1m");
      await evaluate(`(() => {
        const inspector = document.querySelector("#mobile-inspector-toggle");
        if (innerWidth <= 600 && inspector.getAttribute("aria-expanded") !== "true") inspector.click();
        document.querySelector("#inspector-tab-more").click();
        document.querySelector("#research-disclosure").open = true;
        document.querySelector("#dynamics-overlay").click();
        for (const details of document.querySelectorAll("#dynamics-panel details")) details.open = true;
      })()`);
      await assertNoClipping("initial");
      const paneFits = () => evaluate(`(() => { const pane = document.querySelector("#preview-inspector>.inspector-content").clientHeight;
        return [...document.querySelectorAll("#inspector-panel-more .tech-scroll")].every(region => region.offsetHeight <= pane); })()`);
      await waitFor(paneFits, "table regions no taller than the inspector pane at " + width + "px");

      for (const {id, before, tall} of REGIONS) {
        const layout = await measure(id);
        assert.ok(layout.left >= 0 && layout.right <= layout.viewport, id + " " + JSON.stringify(layout));
        assertHeadings(id, layout);
        await tabTo(before, id);

        // The region owns its overflow: arrow keys move it, not the page.
        if (tall) {
          assert.ok(layout.overflowY > 0, id + " should overflow vertically: " + JSON.stringify(layout));
          await key("ArrowDown", 40);
          await waitFor(async () => (await offsets(id)).y > 0, id + " keyboard scroll down");
        }
        if (layout.overflowX > 0) {
          await key("ArrowRight", 39);
          await waitFor(async () => (await offsets(id)).x > 0, id + " keyboard scroll right");
        }

        // Every column is reachable, and the header stays over the rows.
        const reached = await evaluate(`(() => {
          const region = document.getElementById("${id}").closest(".tech-scroll");
          region.scrollIntoView({block:"center"});
          region.scrollLeft = region.scrollWidth;
          region.scrollTop = Math.floor((region.scrollHeight - region.clientHeight) / 2);
          const box = region.getBoundingClientRect(), last = region.querySelector("thead th:last-child"), head = last.getBoundingClientRect();
          const top = document.elementFromPoint(head.left + head.width / 2, head.top + head.height / 2);
          const pane = document.querySelector("#preview-inspector>.inspector-content").getBoundingClientRect();
          return {scrolled: region.scrollTop, offset: head.top - box.top, hidden: head.right - box.right, overRows: last.contains(top),
            above: pane.top - box.top, below: box.bottom - pane.bottom};
        })()`);
        if (tall) assert.ok(reached.scrolled > 0, id + " " + JSON.stringify(reached));
        assert.ok(Math.abs(reached.offset) <= 2 && reached.hidden <= 1 && reached.overRows, id + " " + JSON.stringify(reached));
        assert.ok(reached.above <= 1 && reached.below <= 1, id + " region fits the visible pane " + JSON.stringify(reached));
        await assertNoClipping(id);
        await evaluate(`(() => { const region = document.getElementById("${id}").closest(".tech-scroll"); region.scrollTop = region.scrollLeft = 0; })()`);
      }

      // On the phone the real multi-word headings have to wrap.
      if (width === 390) {
        const records = await measure("dynamics-record-rows");
        for (const text of ["Count field", "Index bytes"])
          assert.ok(records.headings.find(heading => heading.text === text).lines >= 2, JSON.stringify(records.headings));
      }
      // A much longer synthetic heading wraps inside the same bounded region.
      for (const id of ["coll-rows", "dynamics-record-rows", "dynamics-raw-rows"]) {
        const before = await measure(id);
        await evaluate(`(() => { const th = document.getElementById("${id}").closest("table").querySelector("th:nth-child(2)");
          th.dataset.original = th.textContent; th.textContent = "Synthetic technical column heading ".repeat(8); })()`);
        const long = await measure(id), heading = long.headings[1];
        assert.ok(heading.lines >= 2 && heading.spill <= 1, id + " " + JSON.stringify(heading));
        assert.ok(Math.abs(long.left - before.left) < 1 && Math.abs(long.right - before.right) < 1, id + " " + JSON.stringify({before, long}));
        const column = await evaluate(`(() => { const th = document.getElementById("${id}").closest("table").querySelector("th:nth-child(2)");
          return {width: th.getBoundingClientRect().width, region: th.closest(".tech-scroll").clientWidth}; })()`);
        assert.ok(column.width <= column.region, id + " " + JSON.stringify(column));
        await assertNoClipping(id + " long heading");
        await evaluate(`(() => { const th = document.getElementById("${id}").closest("table").querySelector("th:nth-child(2)");
          th.textContent = th.dataset.original; })()`);
      }

      // Raw words are unchanged, stay on one line and scroll sideways.
      const raw = await evaluate(`[...document.querySelectorAll("#dynamics-raw-rows tr")].map(row => [...row.cells].map(cell => {
        const range = document.createRange(); range.selectNodeContents(cell);
        return {text: cell.textContent, lines: new Set([...range.getClientRects()].map(rect => Math.round(rect.top))).size};
      }))`);
      assert.deepEqual(raw.map(row => row.map(cell => cell.text)), rawRows);
      for (const row of raw) for (const cell of row.slice(0, 4)) assert.equal(cell.lines, 1, JSON.stringify(row));
      if (width === 390) assert.ok((await measure("dynamics-raw-rows")).overflowX > 0, "raw words scroll horizontally");

      const joints = await evaluate(`(() => { const list = document.querySelector("#joints-list"), box = document.querySelector("#joints-search").getBoundingClientRect();
        return {overflow: list.scrollWidth - list.clientWidth, left: box.left, right: box.right, viewport: innerWidth}; })()`);
      assert.ok(joints.overflow <= 0 && joints.left >= 0 && joints.right <= joints.viewport, JSON.stringify(joints));

      // The G1CO collision table follows the same rules.
      await open(hull, "hull.g1co");
      await evaluate('document.querySelector("#inspector-tab-more").click(); document.querySelector("#research-disclosure").open = true; true');
      const collision = await measure("g1co-rows");
      assert.equal(await evaluate('document.querySelector("#g1co-panel").hidden'), false);
      assert.ok(collision.left >= 0 && collision.right <= collision.viewport && collision.overflowX <= 0, JSON.stringify(collision));
      assertHeadings("g1co-rows", collision);
      await tabTo("#stage-research-g1co", "g1co-rows");
      await assertNoClipping("g1co");
    });
  }
});
