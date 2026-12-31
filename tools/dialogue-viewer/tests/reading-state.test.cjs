const { test } = require("node:test");
const assert = require("node:assert/strict");
const state = require("../reading-state.js");

const dataset = { name: "fatesr-pc", version: "0.1.0" };
function storage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: key => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: key => data.delete(key)
  };
}

test("the state record is versioned per dataset and bounded", () => {
  const empty = state.empty(dataset);
  assert.equal(empty.schema, "eigetsu-reader-state/1");
  assert.equal(state.storageKey(dataset), "eigetsu-reader-state/fatesr-pc@0.1.0");
  assert.deepEqual(state.validate(empty), empty);
  assert.throws(() => state.empty({ name: "x y", version: "1" }), /dataset name/);
  assert.throws(() => state.empty(dataset, "cinema"), /Unknown viewer mode/);
  assert.throws(() => state.validate({ ...empty, schema: "eigetsu-reader-state/2" }), /Unsupported/);
  assert.throws(() => state.validate({ ...empty, mode: "cinema" }), /mode is invalid/);
  assert.throws(() => state.validate({ ...empty, lineId: "x".repeat(201) }), /lineId/);
  assert.throws(() => state.validate({ ...empty, filters: { languages: ["JAPANESE"] } }), /invalid tag/);
  assert.throws(() => state.validate({ ...empty, progress: { lineId: "a", percent: 2, updated: new Date().toISOString() } }), /percent/);
  assert.throws(() => state.validate({ ...empty, progress: { lineId: "a", percent: 0.5, updated: "not a date" } }), /updated/);
});

test("unknown fields are ignored and known ones normalized", () => {
  const clean = state.validate({
    ...state.empty(dataset),
    somethingNew: { future: true },
    filters: { query: "  saber  ", chapter: "Chapter 1", coverage: "bogus", languages: ["ja", "ja", "en"] }
  });
  assert.equal(clean.somethingNew, undefined);
  assert.equal(clean.filters.query, "  saber  ");
  assert.equal(clean.filters.coverage, "");
  assert.deepEqual(clean.filters.languages, ["ja", "en"]);
});

test("save, load and clear round-trip through storage", () => {
  const store = storage();
  const selected = state.selectLine(state.empty(dataset), "fatesr/170b1e1e.bin/19436/0001", 0.4);
  assert.equal(selected.progress.percent, 0.4);
  assert.ok(state.save(store, selected));
  const loaded = state.load(store, dataset);
  assert.equal(loaded.lineId, "fatesr/170b1e1e.bin/19436/0001");
  assert.equal(loaded.progress.percent, 0.4);
  // Another dataset never reads this record.
  assert.equal(state.load(store, { name: "fatesr-pc", version: "0.2.0" }), null);
  assert.equal(state.clear(store, dataset), true);
  assert.equal(state.load(store, dataset), null);
});

test("corrupt or foreign records fall back to no state", () => {
  const store = storage({ [state.storageKey(dataset)]: "not json" });
  assert.equal(state.load(store, dataset), null);
  const foreign = storage({ [state.storageKey(dataset)]: JSON.stringify({ ...state.empty(dataset), dataset: { name: "other", version: "1" } }) });
  assert.equal(state.load(foreign, dataset), null);
  assert.equal(state.load(null, dataset), null);
});

test("blocked storage never throws", () => {
  const blocked = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); } };
  assert.equal(state.load(blocked, dataset), null);
  assert.equal(state.save(blocked, state.empty(dataset)), null);
  assert.equal(state.clear(blocked, dataset), false);
});

test("mode switches preserve the line and filters for hand-off", () => {
  const research = state.setFilters(state.selectLine(state.empty(dataset), "line/1", 0.2), { chapter: "Chapter 1", query: "saber" });
  const story = state.switchMode(research, "story");
  assert.equal(story.mode, "story");
  assert.equal(story.lineId, "line/1");
  assert.equal(story.filters.chapter, "Chapter 1");
  assert.equal(story.progress.percent, 0.2);
  const reader = state.switchMode(story, "reader");
  assert.equal(reader.mode, "reader");
  assert.throws(() => state.switchMode(reader, "cinema"), /Unknown viewer mode/);
});

test("Reader deep links encode stable line and section identifiers safely", () => {
  const line = "fixture/1000/0001";
  const hash = state.deepLinkHash({ type: "line", value: line });
  assert.equal(hash, "#reader/line/fixture%2F1000%2F0001");
  assert.deepEqual(state.parseDeepLink(hash), { type: "line", value: line });
  assert.deepEqual(state.parseDeepLink(state.deepLinkHash({ type: "section", value: "chapter:c1" })), { type: "section", value: "chapter:c1" });
  assert.equal(state.parseDeepLink("#reader/line/%E0%A4%A"), null);
  assert.equal(state.parseDeepLink("#reader/line/" + "x".repeat(201)), null);
  assert.equal(state.parseDeepLink("#main"), null);
  assert.equal(state.deepLinkHash({ type: "story", value: line }), "");
});
