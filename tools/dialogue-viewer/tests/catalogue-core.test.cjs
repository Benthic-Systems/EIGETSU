"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const core = require("../catalogue-core.js");

const ev = (grade = "verified", locator = "synthetic observation") => ({ grade, locators: [locator] });
const item = (row, options = {}) => ({
  identity: { profile: "fixture", resource: "table-A", row, variant: options.variant || 0, occurrence: options.occurrence || 0 },
  nativeGroup: options.nativeGroup === undefined ? 1 : options.nativeGroup,
  titleSourceGroup: options.titleSourceGroup === undefined ? 8 : options.titleSourceGroup,
  titleRow: options.titleRow === undefined ? row : options.titleRow,
  title: options.title || "Synthetic title",
  evidence: options.evidence || ev()
});
const id = entry => core.stableId(entry.identity);
const base = () => [item(0), item(1), item(2)];
const catalogue = (entries = base(), extras = {}) => core.buildCatalogue({ schemaVersion: 1, entries, ...extras });

test("stable IDs include profile, physical row, variant and occurrence", () => {
  const a = item(4), b = item(4, { variant: 1 }), c = item(4, { occurrence: 1 });
  assert.match(id(a), /^cat:v1:/);
  assert.notEqual(id(a), id(b));
  assert.notEqual(id(a), id(c));
  assert.notEqual(id(a), core.stableId({ ...a.identity, resource: "table-B" }));
  assert.notEqual(id(a), core.stableId({ ...a.identity, profile: "other" }));
});

test("rejects invalid counts, identities, duplicate identity and bad run references", () => {
  assert.throws(() => catalogue(base(), { entryCount: 99 }), /count/);
  assert.throws(() => catalogue([item(-1)]), /non-negative/);
  assert.throws(() => catalogue([item(0), item(0)]), /Duplicate stable identity/);
  assert.throws(() => catalogue(base(), { runs: [{ id: "r", observedGroup: "g", sourceGroup: 2, entryIds: ["missing", id(base()[1])], evidence: ev() }] }), /missing entry/);
  assert.throws(() => catalogue(base(), { runs: [{ id: "r", observedGroup: "g", sourceGroup: 2, entryIds: [id(base()[0])], evidence: ev() }] }), /at least two/);
});

test("only explicit verified observed runs create adjacent edges; no inferred cross-run edge", () => {
  const entries = base();
  const run1 = { id: "run-1", observedGroup: "capture-A", sourceGroup: 3, entryIds: [id(entries[0]), id(entries[1])], evidence: ev() };
  const run2 = { id: "run-2", observedGroup: "capture-B", sourceGroup: 9, entryIds: [id(entries[1]), id(entries[2])], evidence: ev() };
  const c = catalogue(entries, { runs: [run1, run2] });
  assert.equal(c.edges.size, 2);
  assert.equal(c.edges.has(id(entries[0]) + "\u0000" + id(entries[2])), false);
  assert.throws(() => catalogue(entries, { runs: [{ ...run1, evidence: ev("strongly-supported") }] }), /Only verified/);
});

test("rejects mixed source group per observed group and contradictory order, including cycles", () => {
  const e = base();
  const run = (name, observedGroup, sourceGroup, sequence) => ({ id: name, observedGroup, sourceGroup, entryIds: sequence.map(x => id(e[x])), evidence: ev() });
  assert.throws(() => catalogue(e, { runs: [run("a", "same", 2, [0, 1]), run("b", "same", 4, [1, 2])] }), /mixes source groups/);
  assert.throws(() => catalogue(e, { runs: [run("a", "one", 2, [0, 1]), run("b", "two", 8, [1, 0])] }), /Contradictory/);
  assert.throws(() => catalogue(e, { runs: [run("a", "one", 2, [0, 1]), run("b", "two", 4, [1, 2]), run("c", "three", 8, [2, 0])] }), /cycle/);
});

test("validates a 12,000-entry run iteratively and catches a deep cycle", () => {
  const entries = Array.from({ length: 12000 }, (_, row) => item(row));
  const ids = entries.map(id);
  const longRun = { id: "long", observedGroup: "capture-long", sourceGroup: 12, entryIds: ids, evidence: ev() };
  const c = catalogue(entries, { runs: [longRun] });
  assert.equal(c.edges.size, 11999);
  assert.deepEqual(core.projectResearch(c, "raw").map(x => x.id), ids);
  assert.deepEqual(core.projectResearch(c, "raw").map(x => x.id), core.projectResearch(c, "raw").map(x => x.id));
  assert.throws(() => catalogue(entries, { runs: [longRun,
    { id: "close-cycle", observedGroup: "capture-cycle", sourceGroup: 13, entryIds: [ids.at(-1), ids[0]], evidence: ev() }
  ] }), /cycle/);
});

test("preserves repeated occurrences, route variants and explicit unknown/conflicting evidence", () => {
  const e = [item(2), item(2, { occurrence: 1 }), item(2, { variant: 1 }),
    item(7, { evidence: ev("unknown", "unresolved locator") }), item(8, { evidence: ev("conflicting", "two candidate matches") })];
  const c = catalogue(e);
  assert.equal(c.entries.length, 5);
  assert.deepEqual(c.entries.slice(3).map(x => x.evidence.grade), ["unknown", "conflicting"]);
});

test("keeps title source coordinates separate from native group and does not merge same titles", () => {
  const e = [item(1, { nativeGroup: 4, titleSourceGroup: 7, titleRow: 3 }), item(2, { nativeGroup: 5, titleSourceGroup: 7, titleRow: 3 })];
  const c = catalogue(e);
  const rows = core.projectResearch(c, "catalogue");
  assert.equal(rows.length, 2);
  assert.equal(rows[0].nativeGroup, 4);
  assert.deepEqual(rows[0].titleSource, { group: 7, row: 3 });
  assert.equal(rows[0].title, rows[1].title);
});

test("Reader requires exact verified occurrence scope; anchor-only and prefix matches stay unresolved", () => {
  const e = base();
  const c = catalogue(e, { links: [
    { anchorId: "event:chapter-2", entryId: id(e[0]), scope: "anchor", evidence: ev("verified") },
    { anchorId: "event:chapter-20", entryId: id(e[1]), scope: "exact-occurrence", evidence: ev() }
  ] });
  assert.equal(core.projectReader(c, "event:chapter-2").state, "unresolved");
  assert.equal(core.projectReader(c, "event:chapter-2-extra").state, "unresolved");
  assert.equal(core.projectReader(c, "event:chapter-20").state, "verified-lines");
  assert.throws(() => catalogue(e, { links: [{ anchorId: "x", entryId: id(e[0]), scope: "exact-occurrence", evidence: ev("strongly-supported") }] }), /requires verified/);
});

test("Research raw projection retains every row; Story preserves ordered mixed entries without media reconstruction", () => {
  const e = [item(0, { nativeGroup: 1 }), item(1, { nativeGroup: 6 }), item(2, { nativeGroup: 7 })];
  const run = { id: "run", observedGroup: "capture", sourceGroup: 10, entryIds: e.map(id), evidence: ev() };
  const c = catalogue(e, { runs: [run] });
  assert.equal(core.projectResearch(c, "raw").length, 3);
  const story = core.projectStory(c, e.map(id));
  assert.deepEqual(story.entries.map(x => x.nativeGroup), [1, 6, 7]);
  assert.equal(story.runs.length, 1);
  assert.equal(story.media, null);
  assert.deepEqual(core.projectStory(c, [id(e[0]), id(e[2])]).runs, []);
});
