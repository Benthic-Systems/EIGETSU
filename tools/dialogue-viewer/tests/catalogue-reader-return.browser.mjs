// The Reader behind a catalogue entry: leaving the entry brings back the
// same line, view and saved position; layouts, controls and keys work at real
// window sizes. Source page and website copy, invented data only.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { ENTRIES, openPage, waitFor, delay } from "./catalogue-browser-helper.mjs";

const RETURN = "document.getElementById('catalogue-reader-return')";
const SIZES = [[1024, 600], [1366, 768], [1920, 1080], [390, 844]];
const settle = 260; // longer than the resize and save delays

describe("reader behind a catalogue entry", { concurrency: true }, () => { for (const entry of ENTRIES) test("reader return " + entry, async t => {
  const page = await openPage(t, entry);
  const { evaluate, click, key, wheel, resize, loadFolderA } = page;
  const reader = () => evaluate("__t.reader()");
  const scenario = (name, run, size = [1366, 768]) => t.test(name, async () => {
    await resize(...size); await page.boot({}); await loadFolderA(); await run(size);
  });
  // Reads into the second half of the corpus, off any row boundary.
  const readSomewhere = async () => {
    await evaluate("document.querySelector('[data-mode=reader]').click()");
    await evaluate("document.getElementById('result-list').scrollTop = 9000"); await delay(120);
    await evaluate("document.getElementById('result-list').scrollTop += 137"); await delay(settle);
    const before = await reader();
    assert.ok(before.listVisible && before.cards > 0 && before.line, "a real reading position");
    return { ...before, saved: await evaluate("__t.savedLine()") };
  };
  const open = async (token = "D1") => {
    await evaluate(`__t.treeButton(${JSON.stringify(token)}).click()`); await delay(settle);
    assert.equal((await reader()).pane, true, token + " opened");
  };
  const same = async (before, label) => {
    await delay(settle);
    const after = await reader();
    assert.deepEqual({ ...after, saved: await evaluate("__t.savedLine()") }, before, label);
  };
  const reachable = expression => evaluate(`(() => { const n = ${expression}, b = n.getBoundingClientRect();
    if (!b.width || !b.height || b.top < 0 || b.bottom > innerHeight || b.left < 0 || b.right > innerWidth) return false;
    const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return hit === n || n.contains(hit); })()`);

  for (const size of SIZES) await scenario("P1-1 the return control is on screen and restores the view at " + size.join("x"), async () => {
    const before = await readSomewhere();
    await open();
    assert.equal(await reachable(RETURN), true, "return control can be clicked");
    assert.equal((await reader()).listVisible, false);
    assert.equal(await evaluate("__t.savedLine()"), before.saved, "the hidden list saves nothing");
    await click(RETURN);
    await same(before, "same line, pixel and saved position");
  }, size);

  await scenario("P1-1 Escape and a second entry return to the original view", async () => {
    const before = await readSomewhere();
    await open("D1"); await open("D2");
    await key("Escape", { vk: 27 });
    await same(before, "Escape");
    assert.equal(await evaluate("document.activeElement.id"), "result-list", "focus follows");
  });

  await scenario("P1-1 leaving through another mode keeps the reading line", async () => {
    const before = await readSomewhere();
    await open();
    await evaluate("document.querySelector('[data-mode=research]').click()"); await delay(settle);
    await evaluate("document.querySelector('[data-mode=story]').click()"); await delay(settle);
    assert.equal(await evaluate("__t.savedLine()"), before.saved);
    await evaluate("document.querySelector('[data-mode=reader]').click()"); await delay(settle);
    const after = await reader();
    assert.equal(after.pane, false);
    assert.ok(after.listVisible && after.cards > 0, "Reader is not blank");
    assert.equal(after.line, before.line);
  });

  await scenario("P1-1 resizing behind the entry keeps the reading line", async () => {
    const before = await readSomewhere();
    await open();
    await resize(700, 800); await delay(settle);
    assert.equal(await evaluate("__t.savedLine()"), before.saved);
    assert.equal(await reachable(RETURN), true, "still reachable after the resize");
    await click(RETURN); await delay(settle);
    let after = await reader();
    assert.ok(after.listVisible && after.cards > 0);
    assert.equal(after.line, before.line, "same line in the new layout");
    await resize(1366, 768); await delay(settle);
    after = await reader();
    assert.equal(after.line, before.line, "same line back in the old layout");
  });

  await scenario("P1-1 a canceled source picker does not disturb the entry or the position", async () => {
    const before = await readSomewhere();
    await open();
    await evaluate("__t.pickFile('', '')"); await delay(settle);
    assert.equal((await reader()).pane, true, "the entry stays open");
    await click(RETURN);
    await same(before, "after cancel");
  });

  await scenario("P1-1 changing text settings behind the entry keeps the line", async () => {
    const before = await readSomewhere();
    await open();
    await evaluate("(() => { const s = document.getElementById('reader-language'); s.value = '2'; s.dispatchEvent(new Event('change')); })()");
    await delay(settle);
    await click(RETURN); await delay(settle);
    const after = await reader();
    assert.ok(after.cards > 0);
    assert.equal(after.line, before.line);
  });

  await scenario("P1-4 the outline and contents stay beside the observed menu runs", async () => {
    await evaluate("document.querySelector('[data-mode=reader]').click()"); await delay(100);
    const state = await evaluate(`(() => {
      const shown = n => !!n && n.getClientRects().length > 0;
      const out = { toc: [...document.querySelectorAll('#reader-toc .reader-toc-entry')].filter(shown).length, tree: shown(document.getElementById('catalogue-reader-nav')),
        listed: document.querySelectorAll('#catalogue-reader-nav .catalogue-tree-entry').length,
        controls: [...document.querySelectorAll('#catalogue-reader-nav button.catalogue-tree-entry')].map(n => n.textContent.split(' ')[0]),
        gaps: document.querySelectorAll('#catalogue-reader-nav .catalogue-tree-gap').length, note: document.getElementById('catalogue-reader-nav').textContent };
      document.querySelector('[data-mode=story]').click();
      out.outline = [...document.querySelectorAll('#story-outline button')].filter(shown).length;
      out.storyTree = shown(document.getElementById('catalogue-story-nav'));
      return out;
    })()`);
    assert.ok(state.toc >= 2, "Reader contents visible: " + state.toc);
    assert.ok(state.outline >= 2, "Story outline visible: " + state.outline);
    assert.equal(state.tree && state.storyTree, true);
    assert.equal(state.listed, 72);
    assert.deepEqual(state.controls.sort(), ["D1", "D2", "D500"], "only entries with lines are controls");
    assert.ok(state.gaps >= 1, "unobserved stretches are marked");
    assert.match(state.note, /not a story order/);
  });

  await scenario("P1-4 contents jumps, filter and the g shortcut work with a catalogue loaded", async () => {
    await readSomewhere();
    await evaluate("document.getElementById('result-list').focus()");
    await key("g", { code: "KeyG", vk: 71 });
    assert.equal(await evaluate("document.activeElement.className.includes('reader-toc-entry')"), true, "g reaches the contents");
    await open();
    await key("g", { code: "KeyG", vk: 71 });
    assert.equal(await evaluate("document.activeElement.className.includes('reader-toc-entry')"), true, "g reaches the contents from an entry");
    const jump = await evaluate("(() => { const all = [...document.querySelectorAll('#reader-toc .reader-toc-entry')], n = all[all.length - 1]; n.click(); return n.dataset.value; })()");
    await delay(settle);
    const after = await reader();
    assert.equal(after.pane, false, jump + " leaves the entry");
    assert.ok(after.listVisible && after.cards > 0);
    await evaluate("(() => { const i = document.getElementById('reader-search-input'); i.value = 'filler 06-123'; i.dispatchEvent(new Event('input')); })()");
    await delay(settle);
    assert.equal(await evaluate("DialogueFatesr.state.filtered.length"), 1, "filter applies to the open source");
  });

  await scenario("P1-4 Research offers a link only for a line that is in the open source", async () => {
    await evaluate("document.querySelector('[data-mode=research]').click()");
    const links = await evaluate("[...document.querySelectorAll('#catalogue-research-nav button.catalogue-tree-entry')].map(n => n.title.split(' · ')[0])");
    assert.equal(links.length, 3);
    await evaluate("__t.treeButton('D1', 'research').click()"); await delay(150);
    assert.equal(await evaluate("DialogueFatesr.state.mode"), "research", "Research stays in Research");
    assert.equal(await evaluate("document.body.textContent.includes('fatesr/A/20077/0000')"), true, "the promised line opened");
    // The same catalogue beside a source without those lines links nowhere.
    await evaluate("(() => { DialogueFatesr.state.nativeAnchorRows = __t.lines('elsewhere'); dispatchEvent(new CustomEvent('eigetsu-catalogue-change')); })()");
    assert.equal(await evaluate("document.querySelectorAll('#catalogue-research-nav button.catalogue-tree-entry').length"), 0);
  });

  for (const size of SIZES) await scenario("P2 entry text has a usable, independent scroll area at " + size.join("x"), async ([width, height]) => {
    await evaluate("document.querySelector('[data-mode=reader]').click()");
    await open();
    const box = await evaluate(`(() => { const b = document.getElementById('catalogue-reader-detail-body').getBoundingClientRect(), n = document.getElementById('catalogue-reader-detail-body');
      return { height: Math.round(Math.min(innerHeight, b.bottom) - Math.max(0, b.top)), bottom: Math.round(b.bottom), scrolls: n.scrollHeight > n.clientHeight + 20, wide: document.documentElement.scrollWidth - innerWidth }; })()`);
    assert.ok(box.scrolls, "entry text scrolls");
    assert.ok(box.height >= height * (height < 700 ? 0.35 : 0.45), "visible text height " + box.height + " of " + height);
    assert.ok(width < 900 || box.bottom <= height, "ends inside the window: " + box.bottom);
    if (width < 900) assert.equal(await evaluate("(() => { const f = document.querySelector('.eigetsu-site-footer'); return !f || !f.getClientRects().length || f.getBoundingClientRect().top >= document.getElementById('catalogue-reader-detail').getBoundingClientRect().bottom; })()"), true, "the footer starts below the entry");
    assert.ok(box.wide <= 0, "no sideways overflow");
    const tops = "({ page: Math.round(scrollY), side: Math.round(document.getElementById('sidebar').scrollTop), text: Math.round(document.getElementById('catalogue-reader-detail-body').scrollTop) })";
    const start = await evaluate(tops);
    await wheel("#catalogue-reader-detail-body", 160);
    const text = await evaluate(tops);
    assert.ok(text.text > start.text, "wheel scrolls the text");
    assert.deepEqual([text.page, text.side], [start.page, start.side], "nothing else moves");
    if (width < 900) return;
    await wheel("#sidebar", 160);
    const side = await evaluate(tops);
    assert.ok(side.side > text.side, "sidebar scrolls on its own");
    assert.deepEqual([side.page, side.text], [text.page, text.text]);
  }, size);

  await scenario("P2 reader controls redraw the entry in place", async () => {
    await evaluate("document.querySelector('[data-mode=reader]').click()");
    await open();
    await wheel("#catalogue-reader-detail-body", 420);
    const top = "(() => { const b = document.getElementById('catalogue-reader-detail-body'), y = b.getBoundingClientRect().top; const c = [...b.querySelectorAll('.catalogue-reader-line')].find(n => n.getBoundingClientRect().bottom > y + 1); return { at: c.dataset.anchorPosition, scrolled: b.scrollTop > 0, text: c.querySelector('.reader-primary').textContent }; })()";
    const before = await evaluate(top);
    assert.ok(Number(before.at) > 0);
    for (const [id, value, pattern] of [["reader-language", "2", /Synthetic KO/], ["reader-language", "0", /Synthetic JA/], ["reader-visibility", "always", null], ["reader-visibility", "hidden", null]]) {
      await evaluate(`(() => { const s = document.getElementById('${id}'); s.value = '${value}'; s.dispatchEvent(new Event('change')); })()`); await delay(150);
      const after = await evaluate(top);
      assert.equal(after.at, before.at, id + "=" + value + " keeps the line");
      if (pattern) assert.match(after.text, pattern);
    }
  });

  await scenario("P2 counts, provenance and gaps are stated without claiming a scene", async () => {
    await evaluate("document.querySelector('[data-mode=reader]').click()");
    await evaluate("(() => { DialogueFatesr.state.nativeAnchorRows = DialogueFatesr.state.nativeAnchorRows.filter(l => l.eventId !== 'TEV00_00_004'); dispatchEvent(new CustomEvent('eigetsu-catalogue-change')); })()");
    await open();
    const text = await evaluate("document.getElementById('catalogue-reader-detail').textContent");
    assert.match(text, /9 of 9 verified anchors shown · 10 expected · 1 missing from this archive/);
    assert.match(text, /TEV00_00_004 · expected, not found/);
    assert.match(text, /Gap · row 4 is not a verified anchor/);
    assert.match(text, /Row 0 · tables 20077–20081/);
    assert.match(text, /not a complete scene/);
    assert.match(text, /No scene extent, order or link between title and script contents is implied/);
  });

  await scenario("P2 keyboard: focus, aria-current, Space, Shift+Space and browser shortcuts", async () => {
    await evaluate("document.querySelector('[data-mode=reader]').click()");
    await evaluate("__t.treeButton('D1').focus()");
    await key("Enter", { vk: 13, text: "\r" }); await delay(settle);
    assert.equal(await evaluate("document.activeElement.id"), "catalogue-reader-detail-body");
    assert.deepEqual(await evaluate("[...document.querySelectorAll('#catalogue-reader-nav [aria-current=true]')].map(n => n.textContent.split(' ')[0])"), ["D1"]);
    assert.equal(await evaluate("document.querySelectorAll('#reader-toc [aria-current=true]').length"), 0, "one current place, not two");
    const top = () => evaluate("Math.round(document.getElementById('catalogue-reader-detail-body').scrollTop)");
    await key(" ", { code: "Space", vk: 32 }); const down = await top();
    assert.ok(down > 0, "Space");
    await key(" ", { code: "Space", vk: 32, modifiers: 8 });
    assert.equal(await top(), 0, "Shift+Space");
    await key("g", { code: "KeyG", vk: 71, modifiers: 2 });
    assert.equal(await evaluate("document.activeElement.id"), "catalogue-reader-detail-body", "Ctrl+G is left to the browser");
    await key("Escape", { vk: 27 }); await delay(100);
    assert.equal(await evaluate("document.querySelectorAll('#catalogue-reader-nav [aria-current=true]').length"), 0);
  });

  await scenario("P2 a line link leaves the entry for that line", async () => {
    await readSomewhere();
    await open();
    await evaluate("[...document.querySelectorAll('.catalogue-line-context')][3].click()"); await delay(settle);
    const after = await reader();
    assert.equal(after.pane, false);
    assert.ok(after.listVisible && after.cards > 0);
    assert.equal(after.line, "fatesr/A/20077/0003");
    await open("D2");
    const target = await evaluate("DialogueFatesr.state.ids[320]");
    await evaluate("location.hash = '#reader/line/' + encodeURIComponent(DialogueFatesr.state.ids[320])");
    await delay(settle);
    const linked = await reader();
    assert.equal(linked.pane, false, "a deep link replaces the entry");
    assert.equal(linked.line, target);
  });
}); });
