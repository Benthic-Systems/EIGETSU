const { test } = require("node:test");
const assert = require("node:assert/strict");
const { webcrypto } = require("node:crypto");
global.DialogueCatalogue = require("../catalogue-core.js");
global.DialogueArch = require("../arch-core.js");
global.DialogueNativeCatalogue = require("../native-catalogue.js");
const integration = require("../native-catalogue-integration.js");
const native = global.DialogueNativeCatalogue;

function fixture() {
  const rows = [];
  for (let row = 0; row < 457; row++) rows.push({
    nativeRow: row, titleKey: row < 4 ? row : 900 + row,
    nativeGroup: 7, variant: row % 2, rawFlag: row % 3 ? 1 : 0,
    titles: row < 4 ? [{ language: "en", titleSourceGroup: "summary-english-titles", text: "Synthetic dialogue " + row }] : [],
    identity: { table: "summary-metadata", archiveOrdinal: 20352 }
  });
  // Deliberately duplicate D1's native title key to ensure title equality does
  // not collapse physical rows or claim a unique native row association.
  rows[0].titleKey = 1;
  rows[1].titleKey = 1;
  return {
    profileId: "synthetic-profile",
    summary: { rows },
    cinematic: { titleRows: Array.from({ length: 601 }, (_, titleRow) => ({
      titleRow, text: titleRow < 100 ? "Synthetic movie " + titleRow : "",
      record: titleRow < 100 ? { nativeRow: titleRow % 20 } : null,
      identity: { table: "cinematic-title-pointers", archiveOrdinal: 21224 }
    })) }
  };
}

test("confirmed menu runs keep all three groups and independent run boundaries", () => {
  const catalogue = integration.makeCatalogue(fixture());
  assert.equal(integration.observations.reduce((sum, run) => sum + run.values.length, 0), 72);
  assert.equal(catalogue.entries.length, 72);
  assert.deepEqual(catalogue.runs.map(run => run.entryIds.length), [22, 11, 11, 11, 11, 6]);
  assert.deepEqual(catalogue.runs.map(run => run.sourceGroup), [1, 6, 6, 7, 7, 7]);
  assert.deepEqual(catalogue.runs.map(run => run.chapterLabel),
    ["Prologue", "Chapter V", "Chapter V", "Final Chapter", "Final Chapter", "Final Chapter"]);
  assert.deepEqual(catalogue.runs.map(run => run.label),
    ["Observed run A", "Observed run A", "Observed run B", "Observed run A", "Observed run B", "Observed run C"]);
  assert.ok(catalogue.runs.every(run => run.chapterEvidence.scope === "observed-runs-only" &&
    run.chapterEvidence.sourceGroup === run.sourceGroup && run.chapterEvidence.observedRunIds.includes(run.id)));
  for (const run of catalogue.runs) assert.equal(run.evidence.grade, "verified");
  assert.equal(catalogue.runs[1].entryIds.at(-1), catalogue.entries.find(e => e.label.startsWith("D96")).id);
  assert.equal(catalogue.runs[2].entryIds[0], catalogue.entries.find(e => e.label.startsWith("D97")).id);
  assert.equal(catalogue.runs[1].entryIds.includes(catalogue.runs[2].entryIds[0]), false);
});

test("unmapped native groups retain runs without screenshot chapter labels", () => {
  const run = { ...integration.observations[0], id: "group-8-x", chapter: "Observed run X" };
  const catalogue = integration.makeCatalogue(fixture(), [run]);
  assert.equal(catalogue.runs[0].sourceGroup, 8);
  assert.equal(catalogue.runs[0].chapterLabel, null);
  assert.equal(catalogue.runs[0].label, "Observed run X");
  assert.equal(catalogue.runs[0].chapterEvidence.grade, "unknown");
  assert.equal(catalogue.runs[0].chapterEvidence.scope, "unresolved");
});
test("duplicates remain separate occurrences and ambiguous native matches stay disclosed", () => {
  const repeatedRun = { ...integration.observations[0], values: [...integration.observations[0].values, "D1"] };
  const catalogue = integration.makeCatalogue(fixture(), [repeatedRun]);
  const d1 = catalogue.entries.filter(entry => entry.label.startsWith("D1 ·"));
  assert.equal(d1.length, 2);
  assert.notEqual(d1[0].id, d1[1].id);
  assert.equal(d1[0].nativeMatches, 2);
  assert.equal(d1[0].nativeIdentity, null);
  assert.match(d1[0].label, /title unavailable/);
  const movie = catalogue.entries.find(entry => entry.label.startsWith("M60 ·"));
  assert.equal(movie.nativeMatches, 1);
  assert.equal(movie.nativeRow, 0);
  assert.notEqual(movie.id, d1[0].id);
});

test("Reader projection does not invent dialogue-line links", () => {
  const catalogue = integration.makeCatalogue(fixture());
  const entry = catalogue.entries.find(item => item.label.startsWith("D500"));
  assert.equal(DialogueCatalogue.projectReader(catalogue, entry.id).state, "unresolved");
  assert.deepEqual(catalogue.links, []);
  assert.deepEqual(entry.association, {
    grade: "unknown", scope: "candidate-exact-anchor", eventId: "BT00_00_000", nativeTitleKey: 5957,
    locators: ["User-confirmed screenshot candidate: BT00_00_000 with word4 low16 key 5957; local exact row match required."]
  });
  assert.equal(catalogue.entries.find(item => item.label.startsWith("D1")).association.scope, "candidate");
  assert.equal(catalogue.entries.find(item => item.label.startsWith("D2")).association.grade, "unknown");
});

test("confirmed local anchors require exact ID, low16 key, script ordinal and unique row identity", () => {
  assert.equal(integration.confirmedAnchors.length, 16);
  const anchor = integration.confirmedAnchors.find(item => item.menu === "D1" && item.key === 1);
  const row = { eventId: anchor.eventId, word4: 0xabcd0001, scriptOrdinal: anchor.scriptOrdinal,
    nativeRowIdentity: "script-row/0", lineIndex: 4, text: "synthetic" };
  const exact = integration.matchLocalAnchor("D1", [row]);
  assert.equal(exact.state, "verified-lines");
  assert.equal(exact.lines[0].lineIndex, 4);
  for (const changed of [
    { ...row, eventId: "TEV00_00_001" },
    { ...row, word4: 0xabcd0002 },
    { ...row, scriptOrdinal: 22878 },
    { ...row, nativeRowIdentity: "" }
  ]) assert.equal(integration.matchLocalAnchor("D1", [changed]).state, "unknown");
  assert.equal(integration.matchLocalAnchor("D1", []).state, "unknown");
  assert.equal(integration.matchLocalAnchor("D1", null).state, "unknown");
  assert.equal(integration.matchLocalAnchor("D1", [row, { ...row, nativeRowIdentity: "script-row/1" }]).state, "ambiguous");
  assert.equal(integration.matchLocalAnchor("D2", [row]).state, "unknown");
  assert.equal(integration.matchLocalAnchor("D500", [{ eventId: "BT00_00_000", word4: 5957,
    scriptOrdinal: 23513, nativeRowIdentity: "script-row/d500", lineIndex: 0 }]).lines.length, 1);
});

function syntheticVerifiedSnapshot(options = {}) {
  const count = 13000;
  const names = Array.from({ length: native.PROFILE.archiveEntryCount }, (_, index) => ({
    index, name: "0000000000000000", size: 0, offset: 0
  }));
  const pieces = [];
  let total = 0;
  const add = bytes => { const entry = { offset: total, size: bytes.length }; pieces.push(bytes); total += bytes.length; return entry; };
  for (const binding of integration.scriptBindings) {
    const bytes = Buffer.alloc(64);
    bytes.writeUInt32LE(1, 0); bytes.writeUInt32LE(52, 48);
    const entry = add(bytes);
    Object.assign(names[binding.ordinal], entry, { name: binding.hash });
  }
  const expected = [
    ...integration.confirmedAnchors.filter(anchor => anchor.menu === "D1").map(anchor => ({ row: anchor.key - 1, anchor })),
    ...integration.confirmedAnchors.filter(anchor => anchor.menu === "D2").map(anchor => ({ row: anchor.key - 1, anchor })),
    ...integration.confirmedAnchors.filter(anchor => anchor.menu === "D500").map(() => ({ row: 6456, anchor: integration.confirmedAnchors.at(-1) }))
  ];
  const eventHashes = new Map();
  for (const item of expected) eventHashes.set(item.row, global.DialogueArch.ktHash(item.anchor.eventId));
  const dialogueIndices = Array.from({ length: 5 }, (_, language) => 20077 + language);
  const dialogueBytes = [];
  const stringOffsets = [];
  for (let language = 0; language < 5; language++) {
    const textParts = Array.from({ length: count }, (_, row) => Buffer.from("synthetic-" + row + "-" + language + "\0"));
    const stringBytes = Buffer.concat(textParts);
    const bytes = Buffer.alloc(16 + count * 24 + stringBytes.length);
    bytes.writeUInt32LE(count, 0); bytes.writeUInt32LE(stringBytes.length, 4);
    stringBytes.copy(bytes, 16 + count * 24);
    let stringOffset = 16 + count * 24;
    const starts = [];
    for (let row = 0; row < count; row++) {
      const at = 16 + row * 24;
      starts.push(stringOffset);
      bytes.writeUInt32LE(stringOffset - at, at);
      bytes.writeUInt32LE(eventHashes.get(row) || (0x10000000 + row), at + 8);
      bytes.writeUInt32LE(row + 100, at + 16);
      stringOffset += textParts[row].length;
    }
    dialogueBytes.push(bytes);
    stringOffsets.push(starts);
  }
  for (const item of expected) {
    const at = 16 + item.row * 24;
    for (let language = 0; language < 5; language++) {
      const flags = item.anchor.menu === "D2" ? [1, 10, 1, 10, 1][item.anchor.key - 21] : 0;
      dialogueBytes[language].writeUInt32LE(((flags << 16) | item.anchor.key) >>> 0, at + 16);
    }
  }
  for (let language = 0; language < 5; language++) {
    const entry = add(dialogueBytes[language]);
    Object.assign(names[dialogueIndices[language]], entry);
  }
  if (options.crossLanguageMismatch) dialogueBytes[3].writeUInt32LE(999, 16 + 20 * 24 + 16);
  if (options.duplicateAnchor) {
    const at = 16 + 100 * 24;
    for (let language = 0; language < 5; language++) {
      dialogueBytes[language].writeUInt32LE(global.DialogueArch.ktHash("TEV00_00_000"), at + 8);
      dialogueBytes[language].writeUInt32LE(1, at + 16);
    }
  }
  if (options.badPointerWord) {
    const table = dialogueBytes[0];
    for (let row = 0; row < count; row++) table.writeUInt32LE(stringOffsets[0][row] - (16 + row * 24 + 8), 16 + row * 24 + 8);
  }
  if (options.badCount) dialogueBytes[0].writeUInt32LE(count - 1, 0);
  if (options.missingAnchor) dialogueBytes[2].writeUInt32LE(0x11223344, 16 + 20 * 24 + 8);
  if (options.badFlag) dialogueBytes[4].writeUInt32LE((9 << 16) | 21, 16 + 20 * 24 + 16);
  const sourceBytes = Buffer.concat(pieces);
  const summaryRows = Array.from({ length: 457 }, (_, nativeRow) => ({
    nativeRow, nativeIndex: 9000 + nativeRow, titleKey: nativeRow, rawCategory: 0, rawReserved: 0,
    nativeGroup: 1, variant: 0, rawFlag: 9, titles: [], identity: { table: "summary", nativeRow }
  }));
  for (const binding of integration.scriptBindings) Object.assign(summaryRows[binding.summaryRow], {
    nativeIndex: binding.nativeIndex, titleKey: binding.titleKey
  });
  if (options.badSummary) summaryRows[1].titleKey = 99;
  if (options.duplicateIndex) names[22878].name = integration.scriptBindings[0].hash;
  if (options.badScript) sourceBytes[names[22877].offset + 48] = 53;
  const digestMock = { subtle: { digest: async (_alg, bytes) => {
    const input = Buffer.from(bytes);
    const d500 = names[23513];
    const expectedDigest = input.equals(sourceBytes.subarray(d500.offset, d500.offset + d500.size))
      ? integration.scriptBindings[2].sha256 : "00".repeat(32);
    return Uint8Array.from(expectedDigest.match(/../g), value => parseInt(value, 16)).buffer;
  } } };
  return {
    parsed: { profileId: native.PROFILE.id, summary: { rows: summaryRows },
      cinematic: { titleRows: Array.from({ length: 601 }, (_, titleRow) => ({ titleRow, text: "", record: null })) },
      verifiedArchive: {
      indexFingerprint: native.PROFILE.archiveIndexSha256, count: native.PROFILE.archiveEntryCount,
      indexOffset: native.PROFILE.archiveIndexOffset, entries: names, sourceBytes: new Uint8Array(sourceBytes)
    } },
    crypto: options.badSha ? { subtle: { digest: async () => new Uint8Array(32).buffer } } : digestMock
  };
}

test("verified native bridge returns only the 16 exact rows from aligned local tables", async () => {
  const fixture = syntheticVerifiedSnapshot();
  const resolved = await integration.resolveVerifiedAnchors(fixture.parsed, global.DialogueArch, fixture.crypto);
  assert.equal(resolved.lines.length, 16);
  assert.deepEqual(resolved.scriptJoins.map(join => join.ordinal), [22877, 22880, 23513]);
  assert.equal(resolved.lines[0].eventId, "TEV00_00_000");
  assert.equal(resolved.lines[0].texts.length, 5);
  assert.deepEqual(resolved.lines.filter(line => line.menu === "D2").map(line => line.languageRows[0].word4 >>> 16), [1,10,1,10,1]);
  assert.equal(resolved.lines.at(-1).lineIndex, 6456);
  const catalogue = integration.makeCatalogue({ ...fixture.parsed, ...resolved });
  assert.equal(catalogue.entries.find(entry => entry.label.startsWith("D500")).scriptJoin.scriptOrdinal, 23513);
  const duplicateTitleRows = fixture.parsed.summary.rows.slice();
  duplicateTitleRows[4] = { ...duplicateTitleRows[4], titleKey: 1 };
  const ambiguousCatalogue = integration.makeCatalogue({ ...fixture.parsed, summary: { rows: duplicateTitleRows }, ...resolved });
  const d1 = ambiguousCatalogue.entries.find(entry => entry.label.startsWith("D1"));
  assert.equal(d1.nativeMatches, 2);
  assert.equal(d1.scriptJoin, null, "ambiguous title keys do not expose the structural join");
});

test("verified native bridge rejects malformed script, indices, pointers, locale rows, keys and summary identity", async () => {
  for (const option of ["badScript", "duplicateIndex", "crossLanguageMismatch", "duplicateAnchor", "badPointerWord", "badSummary", "badSha", "badCount", "missingAnchor", "badFlag"]) {
    const fixture = syntheticVerifiedSnapshot({ [option]: true });
    await assert.rejects(integration.resolveVerifiedAnchors(fixture.parsed, global.DialogueArch, fixture.crypto), /script container|script index|language tables|dialogue row|profile|pointer|summary|SHA-256/i, option);
  }
  const fixture = syntheticVerifiedSnapshot();
  fixture.parsed.verifiedArchive.indexFingerprint = "00".repeat(32);
  await assert.rejects(integration.resolveVerifiedAnchors(fixture.parsed, global.DialogueArch, fixture.crypto), /snapshot is missing or mismatched/);
});

test("script container offsets require a nonempty bounded sorted unique table", () => {
  const bytes = Buffer.alloc(64);
  bytes.writeUInt32LE(1, 0); bytes.writeUInt32LE(52, 48);
  assert.deepEqual(integration.parseScriptContainer(bytes), { count: 1, offsets: [52] });
  for (const change of [
    value => value.writeUInt32LE(0, 0),
    value => value.writeUInt32LE(53, 48),
    value => value.writeUInt32LE(64, 48),
    value => { value.writeUInt32LE(2, 0); value.writeUInt32LE(56, 48); value.writeUInt32LE(56, 52); }
  ]) {
    const malformed = Buffer.from(bytes);
    change(malformed);
    assert.throws(() => integration.parseScriptContainer(malformed), /block count|offsets/);
  }
});

test("malformed parsed inputs fail closed before publishing a catalogue", () => {
  assert.throws(() => integration.makeCatalogue(null), /summary and movie title tables/);
  const malformed = fixture(); malformed.summary.rows = "bad";
  assert.throws(() => integration.makeCatalogue(malformed), /required/);
  assert.throws(() => integration.makeCatalogue(fixture(), [{ id: "bad", chapter: "bad", values: ["X1", "D1"] }]), /token is malformed/);
});
