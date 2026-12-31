// Catalogue lifetime against the source transaction, in a real browser, for
// the source page and the website copy. Everything loaded is invented; see
// catalogue-browser-helper.mjs. Each case starts from a fresh page.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { ENTRIES, openPage, waitFor, delay } from "./catalogue-browser-helper.mjs";

const SOON = 4000;

describe("catalogue lifecycle", { concurrency: true }, () => { for (const entry of ENTRIES) test("catalogue lifecycle " + entry, async t => {
  const page = await openPage(t, entry);
  const { evaluate, info, loadFolderA } = page;
  const failed = "!!document.getElementById('local-attempt-status').textContent && !DialogueFatesr.sourceSelection().pending";
  const until = (expression, label) => waitFor(() => evaluate(expression), label, SOON);
  // The first line's ID names the synthetic container it came from.
  const committed = origin => until(`(DialogueFatesr.state.ids[0] || "").startsWith("fatesr/${origin}/") && !DialogueFatesr.sourceSelection().pending`, origin + " committed");
  const status = (pattern, label) => waitFor(async () => pattern.test((await info()).status), label + " status", SOON);
  const scenario = (name, run, options) => t.test(name, async () => { await page.boot(options); await run(); });
  const gone = async () => {
    await waitFor(async () => !(await info()).present, "catalogue cleared", SOON);
    const now = await info();
    assert.equal(now.origin, null, "no anchor rows remain");
    assert.equal(now.name, null, "no catalogue source remains");
    assert.equal(now.treeHidden, true, "no catalogue navigation remains");
  };

  // ---- A committed source ends the previous source's catalogue ----
  await scenario("P1-2 a single-file commit clears the folder's catalogue", async () => {
    await loadFolderA();
    assert.equal((await info()).origin, "A");
    await evaluate("__t.pickFile('corpus:F', 'single.bin')");
    await committed("F");
    await gone();
    assert.doesNotMatch((await info()).status, /loaded from|stays active/i);
  });

  await scenario("P1-2 a hosted commit clears the folder's catalogue", async () => {
    await loadFolderA();
    await evaluate(`(() => { const f = document.getElementById('hosted-base'); f.value = location.origin + '/website/dialogue/demo-api'; f.dispatchEvent(new Event('change', { bubbles: true })); document.getElementById('load-hosted').click(); })()`);
    await until("!!DialogueFatesr.hosted.manifest", "hosted commit");
    await gone();
    assert.doesNotMatch((await info()).status, /loaded from|stays active/i);
  });

  await scenario("P1-2 a commit clears a hand-picked catalogue too, and closes its open entry", async () => {
    await loadFolderA();
    await evaluate("__t.pickArchive('ok:M', 'manual.bin')");
    await waitFor(async () => (await info()).origin === "M", "manual catalogue", SOON);
    await evaluate("document.querySelector('[data-mode=reader]').click(); __t.treeButton('D1').click()");
    assert.equal((await evaluate("__t.reader()")).pane, true);
    await evaluate("__t.pickFile('corpus:F', 'single.bin')");
    await committed("F");
    await gone();
    const reader = await evaluate("__t.reader()");
    assert.equal(reader.pane, false);
    assert.equal(reader.listVisible, true);
    assert.ok(reader.cards > 0, "the new source is on screen, not a blank Reader");
  });

  await scenario("P1-2 an archive picked while a source is loading belongs to that source", async () => {
    await loadFolderA();
    await evaluate("__t.pickFile('hold:src|corpus:F', 'single.bin')");
    await until("__t.held.has('src')", "held source");
    await evaluate("__t.pickArchive('ok:M', 'manual.bin')");
    await waitFor(async () => (await info()).origin === "M", "manual catalogue", SOON);
    await evaluate("__t.release('src')");
    await committed("F");
    await delay(150);
    assert.equal((await info()).origin, "M", "kept for the source it was picked for");
    await evaluate("__t.pickFile('corpus:G', 'next.bin')");
    await committed("G");
    await gone();
  });

  // ---- An attempt that commits nothing destroys nothing ----
  for (const [name, act] of [
    ["a canceled file picker", "__t.pickFile('', '')"],
    ["an unreadable file", "__t.pickFile('bad:not an ARCH container', 'broken.bin')"],
    ["a folder without a container", "__t.folder({ 'GameB/readme.txt': 'nothing here' })"],
    ["an empty drop", "DialogueFatesr.droppedItem({ dataTransfer: { items: [], files: [] } })"]
  ]) await scenario("P1-3 " + name + " keeps the catalogue and settles its status", async () => {
    await loadFolderA();
    const before = await info();
    await evaluate(`void (${act})`);
    await until(failed, "attempt settled");
    await delay(100);
    assert.deepEqual(await info(), before);
  });

  await scenario("P1-3 a rejected or canceled archive pick keeps the catalogue", async () => {
    await loadFolderA();
    await evaluate("__t.pickArchive('bad:synthetic unsupported profile', 'broken.bin')");
    await status(/cannot be used|unavailable/i, "rejection");
    let now = await info();
    assert.equal(now.present, true);
    assert.equal(now.origin, "A");
    assert.equal(now.treeHidden, false);
    assert.match(now.status, /synthetic unsupported profile/);
    assert.match(now.status, /stays active/);
    await evaluate("__t.pickArchive('', '')");
    await delay(100);
    now = await info();
    assert.equal(now.origin, "A");
    assert.doesNotMatch(now.status, /Checking|Validating/);
  });

  await scenario("P1-3 a catalogue check paused by a canceled selection runs again", async () => {
    await loadFolderA("hold:cat|ok:A");
    await until("__t.held.has('cat')", "held catalogue");
    const first = await evaluate("(globalThis.__first = __t.held.get('cat'), true)");
    assert.equal(first, true);
    await evaluate("__t.held.delete('cat'); __t.pickFile('', '')");
    await until("__t.held.has('cat')", "catalogue check restarted");
    // The abandoned read may still finish; it must not count.
    await evaluate("__first()");
    await delay(100);
    assert.equal((await info()).present, false, "the abandoned read commits nothing");
    await evaluate("__t.release('cat')");
    await waitFor(async () => (await info()).origin === "A", "resumed catalogue", SOON);
    assert.doesNotMatch((await info()).status, /Checking|paused|cancel/i);
  });

  await scenario("P1-3 a failed selection leaves no pending catalogue status", async () => {
    await loadFolderA("hold:cat|ok:A");
    await until("__t.held.has('cat')", "held catalogue");
    await evaluate("__t.pickFile('bad:not an ARCH container', 'broken.bin')");
    await until(failed, "attempt settled");
    await delay(50);
    await evaluate("for (const key of [...__t.held.keys()]) __t.release(key)");
    await waitFor(async () => (await info()).origin === "A", "intact source has its catalogue", SOON);
  });

  await scenario("P1-3 a newer source makes a slow catalogue result irrelevant", async () => {
    await loadFolderA("hold:cat|ok:A");
    await until("__t.held.has('cat')", "held catalogue");
    await evaluate("__t.pickFile('corpus:F', 'single.bin')");
    await committed("F");
    await evaluate("__t.release('cat')");
    await delay(200);
    await gone();
    assert.doesNotMatch((await info()).status, /Checking|Validating|paused/i);
  });

  await scenario("P1-3 a hand-picked archive wins whichever read finishes last", async () => {
    await loadFolderA("hold:cat|ok:A");
    await until("__t.held.has('cat')", "held catalogue");
    await evaluate("__t.pickArchive('ok:M', 'manual.bin')");
    await waitFor(async () => (await info()).origin === "M", "manual catalogue", SOON);
    await evaluate("__t.release('cat')");
    await delay(150);
    assert.equal((await info()).origin, "M", "late automatic result ignored");
    assert.equal((await info()).name, "manual.bin");
  });

  await scenario("P1-3 the automatic check cannot displace a pick still being read", async () => {
    await evaluate("__t.folder({ 'GameA/ebc8c781/other.bin': 'hold:src|corpus:A', 'GameA/ebc8c781/170b1e1e.bin': 'ok:A' })");
    await until("__t.held.has('src')", "held source");
    await evaluate("__t.pickArchive('hold:pick|ok:M', 'manual.bin')");
    await until("__t.held.has('pick')", "held pick");
    await evaluate("__t.release('src')");
    await until("DialogueFatesr.state.ids.length > 0", "source");
    await delay(150);
    await evaluate("__t.release('pick')");
    await waitFor(async () => (await info()).origin === "M", "manual catalogue", SOON);
    await delay(100);
    assert.equal((await info()).origin, "M");
  });

  await scenario("P1-3 a failed pick falls back to the automatic check it displaced", async () => {
    await loadFolderA("hold:cat|ok:A");
    await until("__t.held.has('cat')", "held catalogue");
    await evaluate("__t.held.delete('cat'); __t.pickArchive('bad:synthetic unsupported profile', 'broken.bin')");
    await until("__t.held.has('cat')", "automatic check restarted");
    await evaluate("__t.release('cat')");
    await waitFor(async () => (await info()).origin === "A", "automatic catalogue", SOON);
    assert.match((await info()).status, /synthetic unsupported profile/, "the failed pick is still reported");
  });

  // ---- An older pick, paused by a source selection, never returns ----
  const pausedPick = async () => {
    await loadFolderA();
    await evaluate("__t.pickArchive('hold:one|ok:M1', 'one.bin')");
    await until("__t.held.has('one')", "first pick");
    await evaluate("globalThis.__one = __t.held.get('one'); __t.held.delete('one'); __t.pickFile('hold:src|corpus:F', 'single.bin')");
    await until("__t.held.has('src')", "held source");
  };
  const oldReads = "globalThis.__one(); if (__t.held.has('one')) __t.release('one');";

  await scenario("R3 a newer pick survives canceling the source selection", async () => {
    await pausedPick();
    await evaluate("__t.pickArchive('ok:M2', 'two.bin')");
    await waitFor(async () => (await info()).origin === "M2", "second pick", SOON);
    await evaluate("__t.pickFile('', '')"); await delay(150);
    await evaluate(oldReads); await delay(200);
    assert.equal((await info()).origin, "M2");
    assert.equal((await info()).name, "two.bin");
    assert.match((await info()).status, /two\.bin/);
  });

  await scenario("R3 a newer pick still being read survives it too", async () => {
    await pausedPick();
    await evaluate("__t.pickArchive('hold:two|ok:M2', 'two.bin')");
    await until("__t.held.has('two')", "second pick");
    await evaluate("globalThis.__two = __t.held.get('two'); __t.pickFile('', '')"); await delay(150);
    await evaluate(oldReads); await delay(150);
    await evaluate("__two(); if (__t.held.has('two')) __t.release('two')");
    await waitFor(async () => (await info()).origin === "M2", "second pick", SOON);
    await delay(150);
    assert.equal((await info()).origin, "M2");
  });

  await scenario("R3 a rejected newer pick does not revive the older one", async () => {
    await pausedPick();
    await evaluate("__t.pickArchive('bad:synthetic unsupported profile', 'two.bin')");
    await status(/synthetic unsupported profile/, "rejection");
    await evaluate("__t.pickFile('', '')"); await delay(150);
    await evaluate(oldReads); await delay(200);
    assert.equal((await info()).origin, "A", "the folder's own catalogue stays");
  });

  await scenario("R3 an only pick still resumes after the selection is canceled", async () => {
    await pausedPick();
    await evaluate("__t.pickFile('', '')");
    await until("__t.held.has('one')", "pick resumed");
    await evaluate("__t.release('one')");
    await waitFor(async () => (await info()).origin === "M1", "resumed pick", SOON);
  });

  // ---- A folder's catalogue comes from that folder ----
  const treeA = { ebc8c781: { "other.bin": "corpus:A", "170b1e1e.bin": "ok:A" } };

  await scenario("P1-5 the catalogue of saved folder A is never read for folder B's file list", async () => {
    await delay(150);
    await evaluate("__t.folder({ 'GameB/ebc8c781/other.bin': 'corpus:B' })");
    await committed("B");
    await status(/not in this folder|unavailable|not found/i, "missing catalogue");
    await delay(150);
    assert.equal((await info()).origin, null);
    await evaluate("__t.folder({ 'GameB/ebc8c781/other.bin': 'corpus:B', 'GameB/ebc8c781/170b1e1e.bin': 'ok:B' })");
    await waitFor(async () => (await info()).origin === "B", "folder B's own catalogue", SOON);
  }, { saved: { name: "GameA", tree: treeA } });

  await scenario("P1-5 same folder name, different folder", async () => {
    await delay(150);
    await evaluate("__t.folder({ 'GameA/ebc8c781/third.bin': 'corpus:B' })");
    await committed("B");
    await delay(300);
    assert.equal((await info()).origin, null, "a matching name is not a matching folder");
  }, { saved: { name: "GameA", tree: treeA } });

  await scenario("P1-5 a dropped folder uses its own catalogue", async () => {
    await delay(150);
    await evaluate("void DialogueFatesr.droppedItem({ dataTransfer: { files: [], items: [{ kind: 'file', webkitGetAsEntry: () => __t.entry('GameB', { ebc8c781: { 'other.bin': 'corpus:B', '170b1e1e.bin': 'ok:B' } }) }] } })");
    await committed("B");
    await waitFor(async () => (await info()).origin === "B", "dropped folder's catalogue", SOON);
    await evaluate("void DialogueFatesr.droppedItem({ dataTransfer: { files: [], items: [{ kind: 'file', getAsFileSystemHandle: async () => __t.handle('GameC', { ebc8c781: { 'other.bin': 'corpus:C' } }) }] } })");
    await committed("C");
    await gone();
    await status(/not in this folder/i, "missing catalogue");
  }, { saved: { name: "GameA", tree: treeA } });

  await scenario("P1-5 reconnecting by index alone still finds the catalogue in the chosen files", async () => {
    await delay(150);
    await evaluate("__t.folder({ 'GameA/ebc8c781/other.bin': 'corpus:A', 'GameA/ebc8c781/170b1e1e.bin': 'ok:A2' })");
    await committed("A");
    await waitFor(async () => (await info()).origin === "A2", "catalogue from the listing", SOON);
  }, { saved: { name: "GameA", tree: null } });

  await scenario("P1-5 reconnecting a saved folder reads the catalogue through its own handle", async () => {
    await delay(150);
    await evaluate("document.getElementById('restore-connect').click()");
    await committed("A");
    await waitFor(async () => (await info()).origin === "A", "catalogue through the handle", SOON);
  }, { saved: { name: "GameA", tree: treeA } });

  await scenario("P1-5 two copies in one folder are refused, not guessed", async () => {
    await evaluate("__t.folder({ 'Games/x/data/other.bin': 'corpus:A', 'Games/a/ebc8c781/170b1e1e.bin': 'ok:A', 'Games/b/ebc8c781/170b1e1e.bin': 'ok:B' })");
    await committed("A");
    await status(/2 copies/, "ambiguous");
    assert.equal((await info()).present, false);
  });

  await scenario("P2 a blocked archive says what to do, and the source keeps working", async () => {
    await evaluate(`(() => {
      const denied = __t.file('ok:A', '170b1e1e.bin');
      denied.text = async () => { throw new DOMException('denied', 'NotReadableError'); };
      denied.arrayBuffer = denied.text;
      return DialogueFatesr.connectFiles([...__t.listing({ 'GameA/ebc8c781/other.bin': 'corpus:A' }), { path: 'GameA/ebc8c781/170b1e1e.bin', name: '170b1e1e.bin', file: denied }]);
    })()`);
    await committed("A");
    await status(/not allowed to read/i, "permission");
    assert.match((await info()).status, /Reconnect the game folder or select the archive again/);
    assert.equal(await evaluate("DialogueFatesr.state.ids.length > 0"), true);
  });

  await scenario("P2 the real worker refuses a file it does not know", async () => {
    await loadFolderA();
    await evaluate("__t.realWorkers = true; __t.pickArchive('not an archive', 'unsupported.bin')");
    await status(/cannot be used|unavailable/i, "worker rejection");
    assert.equal((await info()).origin, "A");
  });
}); });
