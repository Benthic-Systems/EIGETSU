"use strict";
/* Research-only diagnostic for #293. It is not loaded by any viewer page.
   It compares observed replay-menu tokens with numeric metadata and screens
   proposed dialogue anchors. It reads no files, archive or environment, takes
   no command-line input, and never returns a "verified" result: its strongest
   outcome is a candidate for a person to confirm. See docs/REPLAY-ORDER-METHOD.md. */

const MAX_ITEMS = 10000;
const fail = message => { throw new Error(message); };
const isIndex = value => Number.isSafeInteger(value) && value >= 0;
const list = (value, label) => {
  if (!Array.isArray(value) || value.length > MAX_ITEMS) fail(label + " must be an array of at most " + MAX_ITEMS + " items.");
  return value;
};

function parseToken(token) {
  const match = /^([DM])(0|[1-9]\d{0,5})$/.exec(token);
  if (!match) fail("Malformed menu token: " + String(token));
  return { token, kind: match[1], key: Number(match[2]) };
}

/* A run is one contiguous capture: { id, sourceGroup, values, record }.
   record is the heading seen for that run ("rat", "snake"), or null when the
   capture notes do not say. It is never derived from a token or a group. */
function readRuns(runs) {
  const ids = new Set();
  return list(runs, "Runs").map(run => {
    if (!run || typeof run.id !== "string" || !run.id || ids.has(run.id)) fail("Each run needs a unique id.");
    if (!isIndex(run.sourceGroup)) fail("Run " + run.id + " needs a source group.");
    if (run.record !== undefined && run.record !== null && run.record !== "rat" && run.record !== "snake") fail("Run " + run.id + " has an unknown record heading.");
    ids.add(run.id);
    return { id: run.id, sourceGroup: run.sourceGroup, record: run.record ?? null,
      items: list(run.values, "Run values").map(parseToken) };
  });
}

/* Compare a numeric key with menu order, over pairs inside one run only.
   keyOf returns a number, or null when the value is not known. */
function auditKey(runs, keyOf, scope = "within-type") {
  if (scope !== "within-type" && scope !== "cross-type") fail("Unknown pair scope.");
  const result = { scope, pairs: 0, concordant: 0, discordant: 0, tied: 0, missing: 0, counterexamples: [] };
  for (const run of readRuns(runs)) {
    for (let i = 0; i < run.items.length; i++) for (let j = i + 1; j < run.items.length; j++) {
      const before = run.items[i], after = run.items[j];
      if ((before.kind === after.kind) !== (scope === "within-type")) continue;
      result.pairs++;
      const a = keyOf(before, run), b = keyOf(after, run);
      if (!Number.isFinite(a) || !Number.isFinite(b)) result.missing++;
      else if (a === b) result.tied++;
      else if (a < b) result.concordant++;
      else {
        result.discordant++;
        if (result.counterexamples.length < 5) result.counterexamples.push([run.id, before.token, after.token]);
      }
    }
  }
  result.verdict = result.discordant ? "CONTRADICTED"
    : !result.concordant ? "NO_EVIDENCE"
      : result.missing || result.tied ? "PARTIAL" : "CONSISTENT";
  return result;
}

/* How many merged menus fit a run if only the D order and the M order are
   known. Anything above 1 must come from a further source. */
function interleavings(run) {
  const items = readRuns([run])[0].items;
  const movies = items.filter(item => item.kind === "M").length;
  let total = 1n;
  for (let i = 1; i <= movies; i++) total = total * BigInt(items.length - movies + i) / BigInt(i);
  return total;
}

/* Leave one token out and guess its group from the nearest key of the same
   type. This measures whether a numeric gap may be filled with a chapter. */
function auditNearestKey(runs) {
  const all = readRuns(runs).flatMap(run => run.items.map(item => ({ ...item, group: run.sourceGroup })));
  const result = { total: 0, correct: 0, wrong: [], tied: [], unavailable: [] };
  all.forEach((item, index) => {
    result.total++;
    let best = Infinity, groups = new Set();
    all.forEach((other, at) => {
      if (at === index || other.kind !== item.kind) return;
      const distance = Math.abs(other.key - item.key);
      if (distance < best) { best = distance; groups = new Set(); }
      if (distance === best) groups.add(other.group);
    });
    if (!groups.size) result.unavailable.push(item.token);
    else if (groups.size > 1) result.tied.push(item.token);
    else if (groups.has(item.group)) result.correct++;
    else result.wrong.push(item.token);
  });
  return result;
}

/* Resolve tokens against native rows { kind, row, titleKey, group }. Rows
   sharing a title key are all returned. A row outside the run's group is
   reported, never dropped to make the remainder look unique. */
function resolveToken(token, sourceGroup, rows) {
  const { kind, key } = parseToken(token);
  const matches = list(rows, "Rows").filter(row => row && row.kind === kind && row.titleKey === key);
  if (matches.some(row => !isIndex(row.row) || !isIndex(row.group))) fail("Native rows need a row and a group.");
  const outside = matches.filter(row => row.group !== sourceGroup);
  const state = !matches.length ? "ROW_MISSING"
    : outside.length === matches.length ? "WRONG_GROUP"
      : outside.length ? "GROUP_CONFLICT"
        : matches.length > 1 ? "ROW_TIED" : "UNIQUE";
  return { token, state, rows: matches.map(row => row.row) };
}

/* Describe the gap between two captures. Ascending keys never join them: only
   an overlap of at least two tokens seen in both captures can, and only when
   both show the same record heading. */
function auditBoundary(first, second) {
  const [a, b] = readRuns([first, second]);
  const overlaps = [];
  for (let size = 1; size <= Math.min(a.items.length, b.items.length); size++) {
    if (a.items.slice(-size).every((item, i) => item.token === b.items[i].token)) overlaps.push(size);
  }
  const ascending = kind => {
    const last = a.items.filter(item => item.kind === kind).at(-1), next = b.items.find(item => item.kind === kind);
    return last && next ? last.key < next.key : null;
  };
  const state = a.sourceGroup !== b.sourceGroup ? "DIFFERENT_GROUP"
    : a.record && b.record && a.record !== b.record ? "DIFFERENT_RECORD"
      : overlaps.length > 1 ? "OVERLAP_TIED"
        : !overlaps.length || overlaps[0] < 2 ? "OPEN"
          : !a.record || !b.record ? "RECORD_UNKNOWN" : "JOIN_CANDIDATE";
  return { runs: [a.id, b.id], state, overlaps, ascending: { D: ascending("D"), M: ascending("M") } };
}

/* Screen one proposed anchor. Every problem is listed.
   claim: { token, runId, record, scriptOrdinal, eventHash, lowKey,
            locales: [{ locale, row, eventHash, refWord }] }
   context: { runs, rows, scripts: [{ ordinal, refs: [[eventHash, lowKey]] }],
              locales: [names], trainingTokens, splitGroups } */
const CONTRADICTIONS = new Set(["WRONG_GROUP", "WRONG_RECORD", "WRONG_SCRIPT", "LOCALE_MISMATCH", "NOT_IN_RUN"]);
function screenAnchor(claim, context) {
  if (!claim || !context) fail("A claim and a context are required.");
  const { kind } = parseToken(claim.token);
  if (kind !== "D") fail("Only dialogue tokens can carry a dialogue anchor.");
  if (!isIndex(claim.eventHash) || !isIndex(claim.lowKey) || claim.lowKey > 0xffff || !isIndex(claim.scriptOrdinal)) fail("Claim identifiers must be non-negative integers.");
  const codes = [];
  const run = readRuns(context.runs).find(item => item.id === claim.runId) || fail("The claim names an unknown run.");
  const occurrences = run.items.filter(item => item.token === claim.token).length;
  if (!occurrences) codes.push("NOT_IN_RUN");
  if (occurrences > 1) codes.push("OCCURRENCE_TIED");
  // Overlapping captures may repeat a token, but only in one group under one known heading.
  const elsewhere = readRuns(context.runs).filter(other => other.id !== run.id && other.items.some(item => item.token === claim.token));
  if (occurrences && elsewhere.some(other => other.sourceGroup !== run.sourceGroup || !other.record || other.record !== run.record)) codes.push("RUN_CONFLICT");
  if (list(context.trainingTokens, "Training tokens").includes(claim.token)) codes.push("NOT_HELD_OUT");

  const row = resolveToken(claim.token, run.sourceGroup, context.rows);
  if (row.state !== "UNIQUE") codes.push(row.state);

  const claimed = claim.record ?? null;
  if (claimed !== null && claimed !== "rat" && claimed !== "snake") fail("The claim has an unknown record heading.");
  // Once a route is claimed, observed or known to split the group, both sides must name it.
  const routed = list(context.splitGroups, "Split groups").includes(run.sourceGroup) || claimed || run.record;
  if (claimed && run.record && claimed !== run.record) codes.push("WRONG_RECORD");
  else if (routed && (!claimed || !run.record)) codes.push("RECORD_UNKNOWN");

  const holders = list(context.scripts, "Scripts").filter(script =>
    list(script.refs, "Script references").some(([hash, key]) => hash === claim.eventHash && key === claim.lowKey));
  if (!holders.length) codes.push("SCRIPT_MISSING");
  else if (!holders.some(script => script.ordinal === claim.scriptOrdinal)) codes.push("WRONG_SCRIPT");
  else if (holders.length > 1) codes.push("SCRIPT_TIED");

  const wanted = list(context.locales, "Locales");
  const seen = list(claim.locales, "Claim locales");
  if (!wanted.length || seen.length !== wanted.length || wanted.some(name => seen.filter(item => item.locale === name).length !== 1)) codes.push("LOCALE_INCOMPLETE");
  if (seen.some(item => !isIndex(item.row) || item.row !== seen[0].row || item.eventHash !== claim.eventHash ||
      !isIndex(item.refWord) || item.refWord !== seen[0].refWord || item.refWord % 0x10000 !== claim.lowKey)) codes.push("LOCALE_MISMATCH");

  return { token: claim.token, codes, state: codes.some(code => CONTRADICTIONS.has(code)) ? "REJECTED"
    : codes.length ? "UNRESOLVED" : "CANDIDATE" };
}

/* Unbound dialogue tokens, most informative first: the more raw-key inversions
   a token takes part in, the better it separates competing keys. Equal scores
   share a rank; menu order is used only to print them. */
function rankHeldOut(runs, trainingTokens) {
  const rows = [];
  for (const run of readRuns(runs)) for (const [at, item] of run.items.entries()) {
    if (item.kind !== "D" || trainingTokens.includes(item.token)) continue;
    const inversions = run.items.filter((other, i) => other.kind === "D" && (i < at ? other.key > item.key : i > at && other.key < item.key)).length;
    rows.push({ token: item.token, runId: run.id, inversions });
  }
  rows.sort((a, b) => b.inversions - a.inversions);
  return rows.map(row => ({ rank: 1 + rows.filter(other => other.inversions > row.inversions).length, ...row }));
}

/* Test "movie title row = movie-table ordinal" with pairs established by
   another study. One event major must not land in two menu groups. */
function auditMovieCrosswalk(runs, pairs) {
  const parsed = readRuns(runs);
  const rows = list(pairs, "Crosswalk pairs").map(pair => {
    if (!pair || !isIndex(pair.ordinal) || !isIndex(pair.major)) fail("Crosswalk pairs need an ordinal and a major.");
    const hits = parsed.filter(run => run.items.some(item => item.kind === "M" && item.key === pair.ordinal));
    return { ...pair, token: "M" + pair.ordinal, runIds: hits.map(run => run.id), groups: [...new Set(hits.map(run => run.sourceGroup))] };
  });
  const conflicts = [...new Set(rows.map(row => row.major))].filter(major =>
    new Set(rows.filter(row => row.major === major).flatMap(row => row.groups)).size > 1);
  const observed = rows.filter(row => row.groups.length).length;
  // Only two different observed ordinals of one major can disagree.
  const testable = rows.some(row => row.groups.length && rows.some(other => other.groups.length && other.major === row.major && other.ordinal !== row.ordinal));
  return { rows, observed, conflicts, verdict: conflicts.length ? "CONTRADICTED" : testable ? "CONSISTENT" : "NO_EVIDENCE" };
}

/* Numbers already committed in this repository, and nothing else. */
function committedReport() {
  const { observations, scriptBindings, confirmedAnchors } = require("../native-catalogue-integration.js");
  const runs = observations.map(run => ({ id: run.id, sourceGroup: Number(/^group-(\d+)-/.exec(run.id)[1]), values: run.values, record: null }));
  const trainingTokens = scriptBindings.map(binding => binding.menu);
  const bound = field => item => scriptBindings.find(binding => binding.menu === item.token)?.[field] ?? null;
  const firstKey = item => confirmedAnchors.find(anchor => anchor.menu === item.token)?.key ?? null;
  const training = runs.filter(run => run.sourceGroup === 1), heldOut = runs.filter(run => run.sourceGroup !== 1);
  return {
    authority: "UNVERIFIED",
    source: "committed observed-menu tokens and three committed bindings; no archive was read",
    occurrences: runs.reduce((sum, run) => sum + run.values.length, 0),
    withinTypePairs: { training: auditKey(training, item => item.key).pairs, heldOut: auditKey(heldOut, item => item.key).pairs },
    keys: {
      titleKeyWithinType: auditKey(runs, item => item.key),
      titleKeyCrossType: auditKey(runs, item => item.key, "cross-type"),
      summaryRow: auditKey(runs, bound("summaryRow")),
      nativeIndex: auditKey(runs, bound("nativeIndex")),
      scriptOrdinal: auditKey(runs, bound("ordinal")),
      firstAnchorKey: auditKey(runs, firstKey)
    },
    interleavings: Object.fromEntries(runs.map(run => [run.id, interleavings(run).toString()])),
    nearestKeyChapter: auditNearestKey(runs),
    boundaries: runs.slice(1).map((run, i) => auditBoundary(runs[i], run)).filter(item => item.state !== "DIFFERENT_GROUP"),
    // workstream-p3-sequencing (ERRATA 1) and workstream-storyboard-hunt.
    movieCrosswalk: auditMovieCrosswalk(runs, [
      { ordinal: 6, major: 0, minor: 2 }, { ordinal: 7, major: 0, minor: 3 }, { ordinal: 47, major: 0, minor: 8 },
      { ordinal: 48, major: 0, minor: 9 }, { ordinal: 52, major: 2, minor: 4 }
    ]),
    heldOut: rankHeldOut(runs, trainingTokens)
  };
}

module.exports = { parseToken, auditKey, interleavings, auditNearestKey, resolveToken, auditBoundary, screenAnchor, rankHeldOut, auditMovieCrosswalk, committedReport };

if (require.main === module) {
  if (process.argv.length > 2) {
    process.stderr.write("This diagnostic takes no input.\n");
    process.exitCode = 64;
  } else process.stdout.write(JSON.stringify(committedReport(), null, 2) + "\n");
}
