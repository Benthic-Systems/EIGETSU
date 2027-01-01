// Issues #296 and #307: the Reader as one continuous long-form text column
// with names above their lines and one translation icon per line. Synthetic,
// invented text only. EIGETSU_VIEWER_ROOT points the suite at another checkout
// (negative control).
import test from "node:test";
import assert from "node:assert/strict";
import { ENTRIES, openPage, delay, waitFor } from "./catalogue-browser-helper.mjs";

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
  const style = getComputedStyle(row), nameNode = row.querySelector(".nameplate-name"), nameStyle = getComputedStyle(nameNode);
  const name = box(nameNode), text = box(row.querySelector(".reader-primary")), icon = box(row.querySelector(".reader-reveal"));
  const inner = row.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const targets = rows.map(r => r.querySelector(".reader-reveal")).filter(Boolean).map(box);
  return {
    pageScroll: document.documentElement.scrollHeight - innerHeight,
    sideways: document.documentElement.scrollWidth - innerWidth,
    listHeight: box(document.getElementById("result-list")).height,
    positionBottom: box(document.getElementById("reader-position")).bottom,
    border: style.borderTopWidth, background: style.backgroundColor,
    nameAbove: name.bottom <= text.top, sameLeft: Math.abs(name.left - text.left) < 1,
    nameFont: [nameStyle.fontSize, nameStyle.fontWeight, nameStyle.fontStyle],
    iconRow: Math.abs((icon.top + icon.bottom) / 2 - (name.top + name.bottom) / 2) <= 1.5,
    iconRight: Math.abs(icon.right - text.right) < 1, fullWidth: Math.abs(text.width - inner) < 1,
    iconText: row.querySelector(".reader-reveal").textContent, iconWidth: icon.width,
    targetsApart: targets.every((b, i) => !i || b.top >= targets[i - 1].bottom - 0.5),
    textClear: rows.every(r => {
      const b = box(r.querySelector(".reader-reveal")), range = document.createRange();
      range.selectNodeContents(r.querySelector(".reader-primary"));
      return [...range.getClientRects()].every(c => c.right <= b.left || c.top + c.height / 4 >= b.bottom || c.bottom - c.height / 4 <= b.top);
    }),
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
      assert.deepEqual([state.nameAbove, state.sameLeft, state.fullWidth], [true, true, true], "the name stands above a full-width paragraph");
      assert.deepEqual(state.nameFont, ["16px", "600", "normal"]);
      assert.deepEqual([state.iconRow, state.iconRight, state.iconText], [true, true, ""], "an icon at the right of the name row");
      assert.ok(state.iconWidth >= 44, "translation target width " + state.iconWidth);
      assert.equal(state.targetsApart, true, "translation targets never overlap");
      assert.equal(state.textClear, true, "no text runs under a control");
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

  for (const [width, height] of [[1366, 768], [390, 844]]) {
    test(`${entry} ${width}x${height}: the keyboard opens a translation in place with its language named`, async t => {
      const page = await reader(t, entry, width, height);
      const probe = `(() => {
        const row = document.activeElement.closest(".reader-line"), b = document.activeElement, s = row.querySelector(".reader-secondary");
        const hint = s.querySelector(".reader-translation-language");
        return { index: Number(row.dataset.index), expanded: b.getAttribute("aria-expanded"), label: b.getAttribute("aria-label"), title: b.title,
          controls: document.getElementById(b.getAttribute("aria-controls")) === s, shown: s.getClientRects().length > 0,
          hint: hint.textContent, hintSize: parseFloat(getComputedStyle(hint).fontSize), lang: s.lang, primaryLang: row.querySelector(".reader-primary").lang,
          below: s.getBoundingClientRect().top >= row.querySelector(".reader-primary").getBoundingClientRect().bottom,
          inside: row.getBoundingClientRect().bottom >= s.getBoundingClientRect().bottom,
          scrollTop: document.getElementById("result-list").scrollTop, sideways: document.documentElement.scrollWidth - innerWidth };
      })()`;
      await page.evaluate(`document.querySelector("#virtual-window .reader-reveal").focus()`);
      const closed = await page.evaluate(probe);
      assert.deepEqual([closed.expanded, closed.label, closed.title, closed.shown, closed.controls],
        ["false", "Show Japanese translation", "Show Japanese translation", false, true]);
      await page.key("Enter", { vk: 13, text: "\r" });
      const open = await page.evaluate(probe);
      assert.deepEqual([open.expanded, open.label, open.title, open.shown], ["true", "Hide Japanese translation", "Hide Japanese translation", true]);
      assert.deepEqual([open.hint, open.lang, open.primaryLang, open.below, open.inside], ["日本語", "ja", "en", true, true]);
      assert.ok(open.hintSize >= 12);
      assert.equal(open.scrollTop, closed.scrollTop, "the text above does not move");
      assert.ok(open.sideways <= 0);
      await page.key(" ", { vk: 32, code: "Space", text: " " });
      assert.equal((await page.evaluate(probe)).expanded, "false", "Space closes it");
      // Tabbing on scrolls and renders the list again; focus goes on line by line.
      for (let step = 1; step <= 12; step++) {
        await page.key("Tab", { vk: 9 });
        assert.equal((await page.evaluate(probe)).index, closed.index + step, "focus after " + step + " tabs");
      }
    });
  }

  test(`${entry}: names, icons and translations stay readable in every theme`, async t => {
    const page = await reader(t, entry, 1366, 768);
    for (const theme of ["light", "dark", "paper"]) {
      await page.evaluate(`(() => { const root = document.documentElement, dark = "${theme}" === "dark";
        if (root.dataset.eigetsuTheme) root.dataset.eigetsuTheme = dark ? "last-light" : "first-light"; else root.dataset.theme = dark ? "dark" : "light";
        const select = document.getElementById("reading-theme"); select.value = "${theme}" === "paper" ? "paper" : "site"; select.dispatchEvent(new Event("change"));
        const open = document.querySelector("#virtual-window .reader-reveal[aria-expanded=false]"); if (open) open.click(); })()`);
      await delay(150);
      const ratios = await page.evaluate(`(() => {
        const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
        const rgb = color => { canvas.clearRect(0, 0, 1, 1); canvas.fillStyle = color; canvas.fillRect(0, 0, 1, 1); return [...canvas.getImageData(0, 0, 1, 1).data]; };
        const lum = c => { const [r, g, b] = c.map(v => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
        const back = node => { for (; node; node = node.parentElement) { const c = rgb(getComputedStyle(node).backgroundColor); if (c[3] === 255) return c; } return [255, 255, 255, 255]; };
        const row = document.querySelector("#virtual-window .reader-line.revealed"), out = {};
        for (const s of [".nameplate-name", ".reader-reveal", ".reader-primary", ".reader-translation-language", ".reader-translation-text", ".evidence-chip"]) {
          const node = (s === ".evidence-chip" ? document : row).querySelector(s === ".evidence-chip" ? "#virtual-window .evidence-chip" : s);
          const a = lum(rgb(getComputedStyle(node).color)), b = lum(back(node));
          out[s] = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        }
        return out;
      })()`);
      for (const [part, ratio] of Object.entries(ratios)) assert.ok(ratio >= (part === ".reader-reveal" ? 3 : 4.5), `${theme} ${part} ${ratio.toFixed(2)}`);
    }
  });

  test(`${entry}: 200% zoom and a long name keep the text and its control apart`, async t => {
    const page = await reader(t, entry, 1366, 768);
    await page.evaluate(`DialogueFatesr.state.nameplateTable.strings[1][0] = "The Keeper of the Lanterns on the Outermost Pier of the Quiet Harbour"`);
    // Browser zoom halves the CSS viewport and doubles the pixel ratio.
    await page.send("Emulation.setDeviceMetricsOverride", { width: 683, height: 384, deviceScaleFactor: 2, mobile: false });
    await page.evaluate("DialogueFatesr.applyFilters()");
    await delay(200);
    for (const width of [683, 320]) {
      await page.send("Emulation.setDeviceMetricsOverride", { width, height: 384, deviceScaleFactor: 2, mobile: false });
      await delay(200);
      const state = await page.evaluate(layout);
      assert.ok(state.sideways <= 0, "no sideways overflow at " + width);
      assert.deepEqual([state.nameAbove, state.fullWidth, state.targetsApart, state.textClear], [true, true, true, true], "at " + width);
      const collision = await page.evaluate(`(() => { const r = [...document.querySelectorAll("#virtual-window .reader-line")].find(r => r.querySelector(".nameplate-name"));
        return r.querySelector(".nameplate-name").getBoundingClientRect().right > r.querySelector(".reader-reveal").getBoundingClientRect().left; })()`);
      assert.equal(collision, false, "the name wraps before the icon at " + width);
    }
  });

  test(`${entry}: a Story line opens in context; search and an open translation keep its stable link`, async t => {
    const page = await reader(t, entry, 1366, 768);
    await page.evaluate(`DialogueFatesr.setMode("story"); DialogueFatesr.selectStory("provisional:TEV06")`);
    await delay(150);
    const row = `document.querySelector("#virtual-window .line-card[data-index='303']")`;
    await page.click(row + `.querySelector("[data-nav=reader]")`);
    await delay(200);
    const at = `(() => { const s = DialogueFatesr.state, r = document.querySelector("#virtual-window .reader-line[data-index='303']"), l = document.getElementById("result-list").getBoundingClientRect(), b = r && r.getBoundingClientRect();
      return { mode: s.mode, chapter: s.readerChapter, hash: decodeURIComponent(location.hash), seen: !!r && b.top >= l.top - 1 && b.top < l.bottom, open: !!r && r.classList.contains("revealed") }; })()`;
    const hash = "#reader/line/fatesr/" + await page.evaluate("DialogueFatesr.state.ids[303].split('/').slice(1).join('/')");
    assert.deepEqual(await page.evaluate(at), { mode: "reader", chapter: "provisional:TEV06", hash, seen: true, open: false });
    await page.evaluate(`(() => { const i = document.getElementById("reader-search-input"); i.focus(); i.value = "TEV06_00_003"; i.dispatchEvent(new Event("input")); })()`);
    await delay(400);
    assert.deepEqual(await page.evaluate("DialogueFatesr.state.filtered"), [303]);
    await page.evaluate(`document.querySelector("#virtual-window .reader-reveal").click()`);
    const found = await page.evaluate(at);
    assert.deepEqual([found.hash, found.open], [hash, true]);
    await page.evaluate(`document.getElementById("reader-search-clear").click()`);
    await delay(200);
    assert.equal(await page.evaluate("DialogueFatesr.state.filtered.length"), 300);
    // The same address opens the same line after a reload.
    await page.evaluate(`history.replaceState(null, "", ${JSON.stringify("#reader/line/")} + encodeURIComponent(DialogueFatesr.state.ids[303]))`);
    await page.send("Page.reload");
    await waitFor(() => page.evaluate("document.readyState === 'complete' && !!window.DialogueFatesr && !DialogueFatesr.state.ids.length"), "reload");
    await page.loadFolderA();
    await delay(250);
    const again = await page.evaluate(at);
    assert.deepEqual([again.mode, again.chapter, again.hash, again.seen], ["reader", "provisional:TEV06", hash, true]);
  });
}
