// A Reader line link holds the position on its line only until the reader
// moves. Real key and wheel input, source page and website copy, invented
// data only (see catalogue-browser-helper.mjs).
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { ENTRIES, openPage, waitFor, delay } from "./catalogue-browser-helper.mjs";

const LINK = "fatesr/A/19999/0060";
const hashFor = id => "#reader/line/" + encodeURIComponent(id);
const settle = 550; // key scrolling plus the save delay
const KEYS = {
  PageDown: [{ key: "PageDown", vk: 34 }, 1], PageUp: [{ key: "PageUp", vk: 33 }, -1],
  Home: [{ key: "Home", vk: 36 }, -1], End: [{ key: "End", vk: 35 }, 1],
  Space: [{ key: " ", code: "Space", vk: 32, text: " " }, 1],
  "Shift+Space": [{ key: " ", code: "Space", vk: 32, text: " ", modifiers: 8 }, -1],
  "Ctrl+End": [{ key: "End", vk: 35, modifiers: 2 }, 1]
};

describe("reader link release", { concurrency: true }, () => { for (const entry of ENTRIES) test("reader link release " + entry, async t => {
  // The page opens on the link, as after a reload, before any source is loaded.
  const page = await openPage(t, entry, { hash: hashFor(LINK) });
  const { evaluate, loadFolderA, wheel } = page;
  const now = () => evaluate("({ ...__t.reader(), hash: location.hash, saved: __t.savedLine(), index: DialogueFatesr.state.ids.indexOf(DialogueFatesr.state.lastLineId), geometric: DialogueFatesr.state.ids[DialogueFatesr.state.filtered[DialogueFatesr.readingLinePosition()]], place: DialogueFatesr.state.filtered.indexOf(DialogueFatesr.state.ids.indexOf(DialogueFatesr.state.lastLineId)) + 1 })");
  const press = name => page.key(KEYS[name][0].key, KEYS[name][0]);
  const agrees = (state, label) => {
    assert.equal(state.line, state.geometric, label + ": the line on screen is the position");
    assert.equal(state.saved, state.line, label + ": saved line");
    assert.equal(state.hash, hashFor(state.line), label + ": address");
    assert.match(state.label, new RegExp("^Line " + state.place + " of "), label + ": position bar");
  };
  const scenario = (name, run) => t.test(name, async () => { await page.boot({}); await run(); });
  const openLinked = async () => {
    await loadFolderA();
    await waitFor(() => evaluate(`DialogueFatesr.state.lastLineId === ${JSON.stringify(LINK)}`), "linked line", 4000);
    await evaluate("document.getElementById('result-list').focus({ preventScroll: true })");
    await delay(settle);
    return now();
  };

  for (const name of Object.keys(KEYS)) await scenario(name + " after a reload moves the position, address and saved line", async () => {
    const start = await openLinked();
    assert.equal(start.saved, LINK);
    await press(name); await delay(settle);
    const after = await now();
    assert.notEqual(after.scrollTop, start.scrollTop, "the list scrolled");
    assert.equal(Math.sign(after.index - start.index), KEYS[name][1], "position follows " + after.line);
    agrees(after, name);
  });

  await scenario("keys that do not scroll keep the linked line", async () => {
    await openLinked();
    await page.key("t", { code: "KeyT", vk: 84 });
    await evaluate("document.querySelector('.reader-line .reader-reveal').focus({ preventScroll: true })");
    await press("Space"); await delay(settle);
    const after = await now();
    assert.equal(after.line, LINK);
    assert.equal(after.hash, hashFor(LINK));
  });

  const missing = "fatesr/B/19999/0060";
  const openMissing = async () => {
    await evaluate(`history.replaceState(null, "", ${JSON.stringify(hashFor(missing))}); dispatchEvent(new Event("hashchange"))`);
    await loadFolderA(); await delay(settle);
    assert.equal(await evaluate("DialogueFatesr.state.mode"), "research");
    assert.equal((await now()).hash, hashFor(missing), "the unresolved link is kept until the reader moves");
  };
  const readAndMove = async (move, label) => {
    await evaluate("document.querySelector('[data-mode=reader]').click()"); await delay(150);
    // A longer section than the first, reached without a jump control.
    await evaluate("(() => { const s = DialogueFatesr.state; s.readerChapter = DialogueFatesr.readerChapterEntries().find(e => e.value.includes('TEV05')).value; DialogueFatesr.applyFilters(); document.getElementById('result-list').focus({ preventScroll: true }); })()");
    await delay(settle);
    const before = await now();
    await move(); await delay(settle);
    const after = await now();
    assert.ok(after.scrollTop > before.scrollTop, label + " scrolled");
    assert.notEqual(after.line, before.line);
    agrees(after, label);
  };

  await scenario("the next wheel saves again after a link the source does not have", async () => {
    await openMissing();
    await readAndMove(() => wheel("#result-list", 900), "wheel");
  });

  await scenario("PageDown saves again after a link the source does not have", async () => {
    await openMissing();
    await readAndMove(() => press("PageDown"), "PageDown");
  });

  await scenario("the next wheel saves again after changing to another source without the line", async () => {
    await openMissing();
    await evaluate("__t.pickFile('corpus:C', 'c.bin')");
    await waitFor(() => evaluate("(DialogueFatesr.state.ids[0] || '').startsWith('fatesr/C/')"), "source C", 4000);
    await delay(settle);
    await readAndMove(() => wheel("#result-list", 900), "wheel");
    assert.match((await now()).saved, /^fatesr\/C\//);
  });

  await scenario("an unresolved link still opens when its source arrives", async () => {
    await openMissing();
    await evaluate("__t.pickFile('corpus:B', 'b.bin')");
    await waitFor(() => evaluate(`DialogueFatesr.state.lastLineId === ${JSON.stringify(missing)}`), "late link", 4000);
    assert.equal(await evaluate("DialogueFatesr.state.mode"), "reader");
  });
}); });
