"use strict";
// Fabricated numbers only, except the last tests, which read the menu tokens
// already committed in native-catalogue-integration.js. No file is opened.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const tool = require("../diagnostics/replay-order.cjs");

const run = (id, sourceGroup, values, record = null) => ({ id, sourceGroup, values, record });
const LOCALES = ["l0", "l1", "l2"];

function anchorCase() {
  const hash = 0xa1b2c3d4, lowKey = 77, refWord = 3 * 0x10000 + lowKey;
  return {
    claim: { token: "D20", runId: "r", record: "rat", scriptOrdinal: 900, eventHash: hash, lowKey,
      locales: LOCALES.map(locale => ({ locale, row: 41, eventHash: hash, refWord })) },
    context: { runs: [run("r", 2, ["D10", "M5", "D20", "D11"], "rat"), run("other", 3, ["D30", "D31"], "snake")],
      rows: [{ kind: "D", row: 6, titleKey: 20, group: 2 }, { kind: "D", row: 7, titleKey: 11, group: 2 }],
      scripts: [{ ordinal: 900, refs: [[hash, lowKey]] }, { ordinal: 901, refs: [[hash, lowKey + 1]] }],
      locales: LOCALES, trainingTokens: ["D10"], splitGroups: [2, 3] }
  };
}
const screen = change => {
  const input = anchorCase();
  change(input.claim, input.context);
  const { state, codes } = tool.screenAnchor(input.claim, input.context);
  return [state, ...codes];
};

test("a complete held-out claim is a candidate, never verified", () => {
  assert.deepEqual(screen(() => {}), ["CANDIDATE"]);
});

test("each single defect gives its own code", () => {
  const cases = {
    "wrong group": [(_, x) => { x.rows[0].group = 3; }, ["REJECTED", "WRONG_GROUP"]],
    "one of two rows in another group": [(_, x) => x.rows.push({ kind: "D", row: 8, titleKey: 20, group: 3 }), ["UNRESOLVED", "GROUP_CONFLICT"]],
    "duplicate title rows": [(_, x) => x.rows.push({ kind: "D", row: 8, titleKey: 20, group: 2 }), ["UNRESOLVED", "ROW_TIED"]],
    "no native row": [(_, x) => x.rows.shift(), ["UNRESOLVED", "ROW_MISSING"]],
    "same number in the movie table only": [(_, x) => { x.rows[0].kind = "M"; }, ["UNRESOLVED", "ROW_MISSING"]],
    "wrong script": [c => { c.scriptOrdinal = 901; }, ["REJECTED", "WRONG_SCRIPT"]],
    "two scripts hold the key": [(_, x) => x.scripts[1].refs.push(x.scripts[0].refs[0]), ["UNRESOLVED", "SCRIPT_TIED"]],
    "no script holds the key": [(_, x) => { x.scripts.shift(); }, ["UNRESOLVED", "SCRIPT_MISSING"]],
    "other route": [c => { c.record = "snake"; }, ["REJECTED", "WRONG_RECORD"]],
    "route not noted in the claim": [c => { c.record = null; }, ["UNRESOLVED", "RECORD_UNKNOWN"]],
    "route not noted for the run": [(_, x) => { x.runs[0].record = null; }, ["UNRESOLVED", "RECORD_UNKNOWN"]],
    "locale row differs": [c => { c.locales[2].row++; }, ["REJECTED", "LOCALE_MISMATCH"]],
    "locale event differs": [c => { c.locales[1].eventHash++; }, ["REJECTED", "LOCALE_MISMATCH"]],
    "locale high word differs": [c => { c.locales[1].refWord += 0x10000; }, ["REJECTED", "LOCALE_MISMATCH"]],
    "all locales agree on another key": [c => { for (const item of c.locales) item.refWord++; }, ["REJECTED", "LOCALE_MISMATCH"]],
    "locale missing": [c => { c.locales.pop(); }, ["UNRESOLVED", "LOCALE_INCOMPLETE"]],
    "locale repeated in place of another": [c => { c.locales[2].locale = "l1"; }, ["UNRESOLVED", "LOCALE_INCOMPLETE"]],
    "title from another run": [c => { c.runId = "other"; c.record = "snake"; }, ["REJECTED", "NOT_IN_RUN", "WRONG_GROUP"]],
    "title repeated in the run": [(_, x) => x.runs[0].values.push("D20"), ["UNRESOLVED", "OCCURRENCE_TIED"]],
    "title also seen in another group": [(_, x) => x.runs[1].values.push("D20"), ["UNRESOLVED", "RUN_CONFLICT"]],
    "title also seen under the other heading": [(_, x) => x.runs.push(run("s", 2, ["D20"], "snake")), ["UNRESOLVED", "RUN_CONFLICT"]],
    "route claimed without an observed heading": [(_, x) => { x.runs[0].record = null; x.splitGroups = []; }, ["UNRESOLVED", "RECORD_UNKNOWN"]],
    "title also seen with no heading noted": [(_, x) => x.runs.push(run("s", 2, ["D20"])), ["UNRESOLVED", "RUN_CONFLICT"]],
    "observed heading left out of the claim": [(c, x) => { c.record = null; x.splitGroups = []; }, ["UNRESOLVED", "RECORD_UNKNOWN"]],
    "training token reused": [(_, x) => x.trainingTokens.push("D20"), ["UNRESOLVED", "NOT_HELD_OUT"]]
  };
  for (const [name, [change, expected]] of Object.entries(cases)) assert.deepEqual(screen(change), expected, name);
});

test("all defects are listed together and a contradiction outranks a gap", () => {
  assert.deepEqual(screen((c, x) => { c.scriptOrdinal = 901; c.locales.pop(); x.rows[0].group = 9; }),
    ["REJECTED", "WRONG_GROUP", "WRONG_SCRIPT", "LOCALE_INCOMPLETE"]);
});

test("duplicate title rows are all kept", () => {
  const rows = [4, 9, 12].map(row => ({ kind: "D", row, titleKey: 5, group: 2 }));
  assert.deepEqual(tool.resolveToken("D5", 2, rows), { token: "D5", state: "ROW_TIED", rows: [4, 9, 12] });
  rows[1].group = 3;
  assert.deepEqual(tool.resolveToken("D5", 2, rows), { token: "D5", state: "GROUP_CONFLICT", rows: [4, 9, 12] });
});

test("a key is contradicted, partial, consistent or without evidence", () => {
  const runs = [run("a", 1, ["D1", "M9", "D500", "D2"]), run("b", 1, ["D1", "D3"])];
  const audit = values => tool.auditKey(runs, item => values[item.token] ?? null);
  assert.equal(audit({ D1: 0, D500: 1, D2: 2, D3: 9 }).verdict, "CONSISTENT");
  assert.equal(audit({ D1: 0, D500: 1, D2: 1, D3: 9 }).verdict, "PARTIAL");
  assert.equal(audit({ D1: 0, D500: 1 }).verdict, "PARTIAL");
  assert.equal(audit({ D1: 4, D500: 4, D2: 4, D3: 4 }).verdict, "NO_EVIDENCE");
  const raw = tool.auditKey(runs, item => item.key);
  assert.deepEqual([raw.verdict, raw.counterexamples], ["CONTRADICTED", [["a", "D500", "D2"]]]);
  // Runs are never compared with each other.
  assert.equal(raw.pairs, 4);
  assert.equal(tool.auditKey(runs, item => item.key, "cross-type").pairs, 3);
});

test("type orders alone do not give the mixed order", () => {
  assert.equal(tool.interleavings(run("a", 1, ["D1", "M1", "D2", "M2"])), 6n);
  assert.equal(tool.interleavings(run("a", 1, ["D1", "D2"])), 1n);
});

test("captures join only on a clear overlap under one known record heading", () => {
  const state = (a, b) => tool.auditBoundary(a, b).state;
  const a = run("a", 6, ["D1", "M2", "D3"], "rat"), b = run("b", 6, ["M2", "D3", "D4"], "rat");
  assert.equal(state(a, b), "JOIN_CANDIDATE");
  assert.equal(state(a, { ...b, values: ["D4", "D5"] }), "OPEN", "ascending keys are not adjacency");
  assert.equal(state(a, { ...b, values: ["D3", "D4"] }), "OPEN", "one shared token is not enough");
  assert.equal(state(a, { ...b, record: null }), "RECORD_UNKNOWN");
  assert.equal(state(a, { ...b, record: "snake" }), "DIFFERENT_RECORD");
  assert.equal(state(a, { ...b, sourceGroup: 7 }), "DIFFERENT_GROUP");
  assert.equal(state(run("a", 6, ["D1", "D2", "D1", "D2"], "rat"), run("b", 6, ["D1", "D2", "D1", "D2"], "rat")), "OVERLAP_TIED");
});

test("nearest-key grouping reports errors and ties", () => {
  const result = tool.auditNearestKey([run("a", 1, ["D1", "D2", "D9"]), run("b", 2, ["D10", "D11", "M1"]), run("c", 3, ["D30", "D34"]), run("d", 4, ["D32"])]);
  assert.deepEqual([result.correct, result.wrong, result.tied, result.unavailable], [3, ["D9", "D30", "D34", "D32"], ["D10"], ["M1"]]);
});

test("a movie crosswalk fails when one major spans two groups", () => {
  const runs = [run("a", 1, ["M4", "M8"]), run("b", 2, ["M5", "M6"])];
  const verdict = ordinals => tool.auditMovieCrosswalk(runs, ordinals.map(ordinal => ({ ordinal, major: 0, minor: ordinal }))).verdict;
  assert.equal(verdict([4, 8]), "CONSISTENT");
  assert.equal(verdict([4, 5]), "CONTRADICTED");
  assert.equal(verdict([4, 7]), "NO_EVIDENCE");
  assert.equal(verdict([4, 4]), "NO_EVIDENCE");
  assert.equal(tool.auditMovieCrosswalk(runs, [{ ordinal: 4, major: 0 }, { ordinal: 5, major: 1 }]).verdict, "NO_EVIDENCE");
});

test("malformed input is refused", () => {
  for (const token of ["D01", "X1", "D", "D-1", "D1 ", null]) assert.throws(() => tool.parseToken(token), /Malformed/);
  assert.throws(() => tool.auditKey([run("a", 1, ["D1"]), run("a", 1, ["D2"])], () => 0), /unique id/);
  assert.throws(() => tool.auditBoundary(run("a", 1, ["D1"], "ox"), run("b", 1, ["D2"])), /record heading/);
  assert.throws(() => screen(c => { c.token = "M5"; }), /dialogue anchor/);
  assert.throws(() => screen(c => { c.runId = "none"; }), /unknown run/);
  for (const record of ["ox", "", 0]) assert.throws(() => screen(c => { c.record = record; }), /record heading/);
  assert.throws(() => tool.auditMovieCrosswalk([run("a", 1, ["M4", "M8"])], [{ ordinal: 4 }, { ordinal: 8 }]), /ordinal and a major/);
  assert.throws(() => tool.auditKey(Array(10001).fill(run("a", 1, [])), () => 0), /at most/);
});

test("the committed tokens give the recorded counts and leave the order open", () => {
  const report = tool.committedReport();
  assert.equal(report.authority, "UNVERIFIED");
  assert.equal(report.occurrences, 72);
  assert.deepEqual(report.withinTypePairs, { training: 114, heldOut: 115 });
  assert.equal(report.keys.titleKeyWithinType.discordant, 40);
  const { concordant, discordant, tied } = report.keys.titleKeyCrossType;
  assert.deepEqual([concordant, discordant, tied], [106, 124, 7]);
  for (const key of ["summaryRow", "nativeIndex", "scriptOrdinal", "firstAnchorKey"]) {
    assert.deepEqual([report.keys[key].verdict, report.keys[key].concordant, report.keys[key].missing], ["PARTIAL", 3, 226], key);
  }
  assert.equal(report.interleavings["group-1-a"], "497420");
  assert.deepEqual([report.nearestKeyChapter.correct, report.nearestKeyChapter.wrong.length, report.nearestKeyChapter.tied.length], [62, 5, 5]);
  assert.deepEqual(report.boundaries.map(item => item.state), ["OPEN", "OPEN", "OPEN"]);
  assert.deepEqual(report.movieCrosswalk.rows.map(row => row.groups), [[1], [], [1], [1], []]);
  assert.equal(report.heldOut.length, 35);
  assert.ok(!report.heldOut.some(row => ["D1", "D2", "D500"].includes(row.token)));
});

test("the command takes no input", () => {
  const script = require.resolve("../diagnostics/replay-order.cjs");
  const ok = spawnSync(process.execPath, [script], { encoding: "utf8" });
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(JSON.parse(ok.stdout).authority, "UNVERIFIED");
  const refused = spawnSync(process.execPath, [script, "some/path"], { encoding: "utf8" });
  assert.deepEqual([refused.status, refused.stdout], [64, ""]);
});
