const { test } = require("node:test");
const assert = require("node:assert/strict");
const core = require("../core.js");

test("reads bilingual JSON and retains original whitespace and control tags", () => {
  const entries = core.parseFile(JSON.stringify({
    entries: [{ id: "  s:01  ", JP: "  台詞\n<wait>  ", English: "Line", speaker: " Guide " }]
  }), "json");
  assert.deepEqual(entries, [{ id: "s:01", ja: "  台詞\n<wait>  ", en: "Line", speaker: "Guide" }]);
});

test("accepts Japanese headers and normalizes full-width field names", () => {
  const entries = core.parseFile("識別子,原文,英語,話者,章,シーン\n1,川です。,A river.,旅人,一章,川辺", "csv");
  assert.deepEqual(entries[0], { id: "1", ja: "川です。", en: "A river.", speaker: "旅人", chapter: "一章", scene: "川辺" });
  assert.equal(core.parseFile('[{"ＩＤ":"a","ＪＰ":"はい"}]', "json")[0].ja, "はい");
});

test("parses quoted CSV fields, escaped quotes, and embedded newlines", () => {
  const rows = core.parseDelimited('id,en,ja\r\n1,"Hello, ""friend""\r\nagain",はい\r\n', ",");
  assert.deepEqual(rows, [["id", "en", "ja"], ["1", 'Hello, "friend"\r\nagain', "はい"]]);
  assert.equal(core.parseFile('id\ten\n2\t"One\tTwo"', "tsv")[0].en, "One\tTwo");
});

test("rejects malformed quoted fields and ambiguous headers", () => {
  assert.throws(() => core.parseDelimited('1,"unfinished', ","), /not closed/);
  assert.throws(() => core.parseDelimited('1,un"quoted', ","), /Unexpected quote/);
  assert.throws(() => core.parseDelimited('1,"a"x', ","), /after a quoted field/);
  assert.throws(() => core.parseFile("id,jp,ja\n1,a,b", "csv"), /duplicate fields/);
  assert.throws(() => core.parseFile("id,other\n1,a", "csv"), /header must contain/);
  assert.throws(() => core.parseFile("id,en\n1,a,extra", "csv"), /more columns/);
});

test("rejects invalid records without discarding text", () => {
  assert.throws(() => core.parseFile('[{"en":"Line"}]', "json"), /line ID/);
  assert.throws(() => core.parseFile('[{"id":"a","ja":"  "}]', "json"), /Japanese or English/);
  assert.throws(() => core.parseFile('[{"id":"a","ja":{"text":"x"}}]', "json"), /non-text ja/);
  assert.throws(() => core.parseFile('[{"id":9007199254740992,"en":"x"}]', "json"), /unsafe numeric ID/);
  assert.throws(() => core.parseFile('[{"id":"a","en":"x","order":-1}]', "json"), /invalid order/);
  assert.throws(() => core.parseFile('{"entries":[]}', "json"), /no dialogue records/);
  assert.throws(() => core.parseFile("not json", "json"), /Invalid JSON/);
});

test("pairs separate language files by ID and keeps input order", () => {
  const ja = core.parseFile("id,ja,speaker\na,川です。,旅人\nb,はい,案内人", "csv");
  const en = core.parseFile("id,en\nb,Yes\na,A river.", "csv");
  const combined = core.mergeEntries(ja, en);
  assert.deepEqual(combined, [
    { id: "a", ja: "川です。", speaker: "旅人", en: "A river." },
    { id: "b", ja: "はい", speaker: "案内人", en: "Yes" }
  ]);
  assert.equal(ja[0].en, undefined);
});

test("rejects conflicting IDs or metadata and permits identical duplicates", () => {
  const initial = [{ id: "a", ja: "はい", speaker: "Guide" }];
  assert.deepEqual(core.mergeEntries(initial, initial), initial);
  assert.throws(() => core.mergeEntries(initial, [{ id: "a", ja: "いいえ" }]), /Conflicting ja/);
  assert.throws(() => core.mergeEntries(initial, [{ id: "a", en: "Yes", speaker: "Other" }]), /Conflicting speaker/);
  assert.equal(initial[0].en, undefined);
});

test("sorts by explicit order only when every line has one", () => {
  const entries = [{ id: "b", order: 2 }, { id: "a", order: 1 }];
  assert.deepEqual(core.orderEntries(entries).map(e => e.id), ["a", "b"]);
  assert.deepEqual(core.orderEntries([...entries, { id: "c" }]).map(e => e.id), ["b", "a", "c"]);
  assert.deepEqual(entries.map(e => e.id), ["b", "a"]);
});

test("indexes IDs, scene metadata and both languages with Unicode normalization", () => {
  const [item] = core.indexEntries([{ id: "Ａ１", chapter: "Chapter 1", scene: "River", speaker: "Guide", ja: "川", en: "Hello" }]);
  for (const query of ["a1", "chapter 1", "river", "guide", "川", "HELLO"]) {
    assert.ok(item.search.includes(core.searchKey(query)));
  }
  assert.equal(item.index, 0);
});

test("decodes UTF-8, BOM-marked UTF-16 and Shift JIS", () => {
  const utf8 = new TextEncoder().encode("日本語");
  assert.equal(core.decodeBytes(utf8.buffer, "auto").text, "日本語");
  const utf16 = Uint8Array.from([0xff, 0xfe, 0x42, 0x30]);
  assert.deepEqual(core.decodeBytes(utf16.buffer, "auto"), { text: "あ", encoding: "utf-16le" });
  const sjis = Uint8Array.from([0x82, 0xa0]);
  assert.deepEqual(core.decodeBytes(sjis.buffer, "auto"), { text: "あ", encoding: "shift_jis" });
  assert.throws(() => core.decodeBytes(sjis.buffer, "utf-8"), /Unable to decode/);
});

test("round-trips an exported collection", () => {
  const collection = { version: 1, name: "Example", entries: [{ id: "01", ja: "はい", en: "Yes", order: 0 }] };
  assert.deepEqual(core.parseFile(JSON.stringify(collection), "json"), collection.entries);
});
