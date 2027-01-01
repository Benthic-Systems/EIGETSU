// Issue #296: the Reader as one continuous long-form text column. Synthetic,
// invented text only. EIGETSU_VIEWER_ROOT points the suite at another checkout
// (negative control).
import test from "node:test";
import assert from "node:assert/strict";
import { ENTRIES, openPage, delay } from "./catalogue-browser-helper.mjs";

// Invented nameplates: two consecutive named rows, then one with no name box.
const SEED = `(() => {
  const s = DialogueFatesr.state;
  s.nameplates = s.ids.map((_, i) => i % 3 === 2 ? null : { code: "ok", slot: 0, event: s.eventIds[i] });
  s.nameplateTable = { tableIndices: [1, 2, 3, 4, 5], slots: 1, strings: [["灯守り"], ["Lamplighter"], ["a"], ["a"], ["a"]] };
  DialogueFatesr.setMode("reader");
  DialogueFatesr.selectReaderChapter("provisional:TEV05");
  DialogueFatesr.applyFilters();
})()`;

const SHOWN = id => `(() => { const n = document.getElementById("${id}"); return n.checkVisibility({ visibilityProperty: true }) && n.getBoundingClientRect().height > 0; })()`;

async function reader(t, entry, width, height) {
  const page = await openPage(t, entry, { width, height });
  await page.loadFolderA();
  await page.evaluate(SEED);
  await delay(150);
  return page;
}

const layout = `(() => {
  const box = n => n.getBoundingClientRect();
  const rows = [...document.querySelectorAll("#virtual-window .reader-line")];
  const row = rows.find(r => r.querySelector(".reader-nameplate"));
  const style = getComputedStyle(row), name = box(row.querySelector(".nameplate-name")), text = box(row.querySelector(".reader-primary"));
  return {
    pageScroll: document.documentElement.scrollHeight - innerHeight,
    sideways: document.documentElement.scrollWidth - innerWidth,
    listHeight: box(document.getElementById("result-list")).height,
    positionBottom: box(document.getElementById("reader-position")).bottom,
    border: style.borderTopWidth, background: style.backgroundColor,
    runIn: Math.abs(name.top - text.top) < 24,
    named: rows.map(r => [Number(r.dataset.index) % 3 !== 2, !!r.querySelector(".nameplate-name")]),
    revealHeight: box(document.querySelector(".reader-reveal")).height,
    column: box(document.getElementById("virtual-window")).width,
    size: parseFloat(getComputedStyle(row.querySelector(".reader-primary")).fontSize),
    hero: !!document.querySelector(".hero").getClientRects().length
  };
})()`;

for (const entry of ENTRIES) {
  for (const [width, height, share] of [[1920, 1080, 0.7], [1366, 768, 0.6], [1024, 640, 0.6], [390, 844, 0.55]]) {
    test(`${entry} ${width}x${height}: one unboxed column is the only thing that scrolls`, async t => {
      const page = await reader(t, entry, width, height);
      const state = await page.evaluate(layout);
      assert.ok(state.pageScroll <= 0, "the page does not scroll: " + state.pageScroll);
      assert.ok(state.sideways <= 0, "no sideways overflow");
      assert.ok(state.positionBottom <= height + 0.5, "the position bar is on screen");
      assert.ok(state.listHeight >= height * share, `text gets the window: ${state.listHeight} of ${height}`);
      assert.equal(state.border, "0px", "lines are not boxed");
      assert.equal(state.background, "rgba(0, 0, 0, 0)", "lines sit on the page surface");
      assert.equal(state.runIn, true, "the nameplate runs into its line");
      assert.ok(state.named.length > 2 && state.named.every(([has, shown]) => has === shown),
        "every named line says its name and an unnamed line borrows none");
      assert.ok(state.revealHeight >= 44, "translation target " + state.revealHeight);
      assert.equal(await page.evaluate(SHOWN("reader-language")), false, "options start closed");
    });
  }

  for (const [width, height] of [[1366, 768], [1024, 640], [390, 844]]) {
    test(`${entry} ${width}x${height}: names keep their casing and are never shown without the caveat`, async t => {
      const page = await reader(t, entry, width, height);
      // On screen, unclipped and not covered, with Reading options closed.
      const names = scope => `(() => {
        const cue = document.getElementById("reader-nameplate-cue"), box = cue.getBoundingClientRect();
        const name = [...document.querySelectorAll("${scope} .nameplate-name")].find(n => n.getClientRects().length);
        const altered = [];
        for (let node = name; node; node = node.parentElement) {
          const style = getComputedStyle(node);
          if (style.textTransform !== "none" || style.fontVariantCaps !== "normal") altered.push(node.className);
        }
        return { name: name && name.textContent, altered, options: document.getElementById("reader-options").open, cue: cue.textContent,
          seen: cue.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && box.width > 100 && box.height > 8 &&
            box.top >= 0 && box.bottom <= innerHeight && document.elementFromPoint(box.left + 4, box.top + box.height / 2) === cue };
      })()`;
      const expected = { name: "Lamplighter", altered: [], options: false, cue: "Names are source nameplates, not verified speakers.", seen: true };
      assert.deepEqual(await page.evaluate(names("#virtual-window")), expected);
      await page.evaluate(`document.querySelectorAll("#catalogue-reader-nav details").forEach(d => d.open = true); __t.treeButton("D1").click()`);
      await delay(200);
      assert.deepEqual(await page.evaluate(names("#catalogue-reader-detail-body")), expected, "anchor view");
    });
  }

  test(`${entry} 390x844: the match count is readable while searching`, async t => {
    const page = await reader(t, entry, 390, 844);
    await page.evaluate(`(() => { const i = document.getElementById("reader-search-input"); i.value = "filler 06-123"; i.dispatchEvent(new Event("input")); })()`);
    await delay(400);
    const count = await page.evaluate(`(() => { const n = document.getElementById("reader-search-status"), b = n.getBoundingClientRect(); return { text: n.textContent, width: b.width, height: b.height, sideways: document.documentElement.scrollWidth - innerWidth }; })()`);
    assert.match(count.text, /matching line/);
    assert.ok(count.width > 50 && count.height > 8 && count.sideways <= 0, JSON.stringify(count));
  });

  test(`${entry}: reading options disclose, keep the choices and close from the keyboard`, async t => {
    const page = await reader(t, entry, 1366, 768);
    const summary = `document.querySelector("#reader-options > summary")`;
    await page.evaluate(summary + ".focus()");
    await page.key("Enter", { vk: 13, text: "\r" });
    assert.equal(await page.evaluate(SHOWN("reader-language")), true);
    const before = await page.evaluate(layout);
    await page.evaluate(`(() => { const m = document.getElementById("reader-measure"); m.value = "58ch"; m.dispatchEvent(new Event("change")); })()`);
    await delay(100);
    const narrow = await page.evaluate(layout);
    assert.ok(narrow.column < before.column, "measure narrows the column");
    await page.evaluate(`document.getElementById("reader-size-up").click()`);
    await delay(100);
    const larger = await page.evaluate(layout);
    assert.ok(larger.size > narrow.size && larger.column > narrow.column, "the measure follows the text size");
    await page.evaluate(`document.getElementById("reader-measure").focus()`);
    await page.key("Escape", { vk: 27 });
    assert.equal(await page.evaluate(SHOWN("reader-language")), false);
    assert.equal(await page.evaluate("document.activeElement === " + summary), true, "focus returns to the control");
    await page.click(summary);
    await page.click(`document.getElementById("reader-title")`);
    assert.equal(await page.evaluate(`document.getElementById("reader-options").open`), false, "an outside press closes it");
  });

  test(`${entry} 390x844: the contents drawer covers, then gets out of the way`, async t => {
    const page = await reader(t, entry, 390, 844);
    const drawer = `(() => { const s = document.getElementById("sidebar"); const b = s.getBoundingClientRect(); return { shown: !!s.getClientRects().length, top: b.top, height: b.height }; })()`;
    assert.equal((await page.evaluate(drawer)).shown, false);
    await page.click(`document.getElementById("reader-contents")`);
    const open = await page.evaluate(drawer);
    assert.deepEqual([open.shown, open.top, open.height], [true, 0, 844], "the drawer is a full overlay");
    await page.key("Escape", { vk: 27 });
    assert.equal((await page.evaluate(drawer)).shown, false);
    assert.equal(await page.evaluate("document.activeElement.id"), "reader-contents");
    // A real press on the drawer's own Close bar.
    const opener = `(() => ({ focus: document.activeElement.id, expanded: ["reader-contents", "mobile-filter-toggle"].map(id => document.getElementById(id).getAttribute("aria-expanded")) }))()`;
    await page.click(`document.getElementById("reader-contents")`);
    assert.equal((await page.evaluate(opener)).expanded[0], "true");
    await page.click(`document.getElementById("mobile-filter-toggle")`);
    assert.equal((await page.evaluate(drawer)).shown, false, "Close hides the drawer");
    assert.deepEqual(await page.evaluate(opener), { focus: "reader-contents", expanded: ["false", "false"] });
    await page.click(`document.getElementById("reader-contents")`);
    await page.click(`__t.tocButton("provisional:TEV06")`);
    assert.equal((await page.evaluate(drawer)).shown, false, "choosing a section uncovers the text");
    assert.equal(await page.evaluate("DialogueFatesr.state.readerChapter"), "provisional:TEV06");
    assert.equal(await page.evaluate("document.activeElement.id"), "result-list");

    // The anchor view: a full-width title under the way back.
    await page.click(`document.getElementById("reader-contents")`);
    await page.evaluate(`document.querySelectorAll("#catalogue-reader-nav details").forEach(d => d.open = true)`);
    await page.click(`__t.treeButton("D1")`);
    const head = await page.evaluate(`(() => { const b = id => document.getElementById(id).getBoundingClientRect(); const r = b("catalogue-reader-return"), h = b("catalogue-reader-detail-title"), d = b("catalogue-reader-detail"); return { above: r.bottom <= h.top, title: h.width / d.width, pageScroll: document.documentElement.scrollHeight - innerHeight }; })()`);
    assert.equal(head.above, true);
    assert.ok(head.title > 0.9, "title width " + head.title);
    assert.ok(head.pageScroll <= 0);
  });
}
