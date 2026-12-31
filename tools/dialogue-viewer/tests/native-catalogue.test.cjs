const { test } = require("node:test");
const assert = require("node:assert/strict");
const { webcrypto } = require("node:crypto");
const catalogue = require("../native-catalogue.js");

async function digest(bytes) {
  const result = await webcrypto.subtle.digest("SHA-256", bytes);
  return Buffer.from(result).toString("hex");
}

async function syntheticArchive(indexBytes) {
  const indexOffset = 0x40;
  const bytes = Buffer.alloc(indexOffset + indexBytes.length);
  bytes.write("ARCH", 0, "ascii");
  bytes.writeUInt32LE(1, 4);
  bytes.writeUInt32LE(2, 0x14);
  bytes.writeUInt32LE(indexOffset, 0x18);
  Buffer.from(indexBytes).copy(bytes, indexOffset);
  const profile = {
    testOnly: true, archiveVersion: 1, archiveEntryCount: 2,
    archiveIndexOffset: indexOffset, archiveIndexSha256: await digest(indexBytes)
  };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries = Array.from({ length: 2 }, (_, index) => ({
    index,
    size: view.getUint32(indexOffset + index * 32 + 16, true),
    offset: view.getUint32(indexOffset + index * 32 + 24, true)
  }));
  return { archive: { version: 1, count: 2, indexOffset, entries, bytes }, profile };
}

// parseSummary and parseCinematics consume validated record slices; the native fixed-table wrapper is tested separately below.
function summaryBytes() {
  const { count, stride } = catalogue.PROFILE.summary;
  const bytes = Buffer.alloc(count * stride);
  for (let i = 0; i < count; i++) {
    const at = i * stride;
    bytes.writeUInt32LE(9000 + i, at);
    bytes.writeUInt16LE(i < 440 ? i % 412 : 412 + ((i - 440) % 3), at + 4);
    bytes.writeUInt16LE(0x1200 + i, at + 6);
    bytes.writeUInt8(i % 9, at + 24);
    bytes.writeUInt8(i % 4, at + 25);
    bytes.writeUInt16LE(i < 440 ? 1 : 0, at + 26);
  }
  return bytes;
}

function cinematicFixture() {
  const records = Buffer.alloc(catalogue.PROFILE.cinematic.count * catalogue.PROFILE.cinematic.stride);
  for (let i = 0; i < catalogue.PROFILE.cinematic.count; i++) {
    const at = i * catalogue.PROFILE.cinematic.stride;
    records.writeUInt32LE(i ? 100 + i : 0, at);
    records.writeUInt8(i % 8, at + 6);
    records.writeUInt8(i % 3, at + 7);
  }
  const pointers = Buffer.alloc(catalogue.PROFILE.cinematicTitlePointers.count * catalogue.PROFILE.cinematicTitlePointers.stride);
  const titles = Array(catalogue.PROFILE.cinematicTitlePointers.count).fill("");
  for (let i = 0; i < 85; i++) {
    pointers.writeUInt32LE(0xabc00000 + i, i * 8);
    pointers.writeUInt32LE(i + 1, i * 8 + 4);
    titles[i] = "Synthetic scene " + (i + 1);
  }
  return { records, pointers, titles };
}

function wrappedFixedTable(count, stride, { payload = Buffer.alloc(count * stride), stringBytes = 0, field8 = 0, field12 = 0 } = {}) {
  const bytes = Buffer.alloc(16 + payload.length);
  bytes.writeUInt32LE(count, 0);
  bytes.writeUInt32LE(stringBytes, 4);
  bytes.writeUInt32LE(field8, 8);
  bytes.writeUInt32LE(field12, 12);
  payload.copy(bytes, 16);
  return bytes;
}

test("fixed native tables validate the observed wrapper before exposing record bytes", () => {
  const payload = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]);
  const wrapped = wrappedFixedTable(2, 4, { payload });
  const rows = catalogue.fixedTableRowsForTest({ bytes: wrapped, entryNameHash: "synthetic-wrapper" }, 2, 4, "Synthetic fixed table");
  assert.deepEqual(Buffer.from(rows.bytes), payload);
  assert.equal(rows.entryNameHash, "synthetic-wrapper");
  assert.throws(() => catalogue.fixedTableRowsForTest({ bytes: wrappedFixedTable(1, 4, { payload }) }, 2, 4, "Wrong count"),
    /header, record count, stride, or length/);
  assert.throws(() => catalogue.fixedTableRowsForTest({ bytes: wrappedFixedTable(2, 4, { payload: payload.subarray(1) }) }, 2, 4, "Truncated records"),
    /header, record count, stride, or length/);
  assert.throws(() => catalogue.fixedTableRowsForTest({ bytes: Buffer.alloc(15) }, 2, 4, "Truncated header"),
    /truncated or invalid native table header/);
  assert.throws(() => catalogue.fixedTableRowsForTest({ bytes: wrappedFixedTable(2, 4, { payload, stringBytes: 1 }) }, 2, 4, "Unexpected string area"),
    /header, record count, stride, or length/);
  assert.throws(() => catalogue.fixedTableRowsForTest({ bytes: wrappedFixedTable(2, 4, { payload, field8: 1 }) }, 2, 4, "Unexpected field 8"),
    /header, record count, stride, or length/);
  assert.throws(() => catalogue.fixedTableRowsForTest({ bytes: wrappedFixedTable(2, 4, { payload, field12: 1 }) }, 2, 4, "Unexpected field 12"),
    /header, record count, stride, or length/);
  assert.throws(() => catalogue.fixedTableRowsForTest({ bytes: wrapped }, 2, 5, "Wrong stride"),
    /header, record count, stride, or length/);
});

test("summary projection preserves native order, raw values, title provenance, and zero flags", () => {
  const strings = Array.from({ length: 415 }, (_, i) => "Synthetic title " + i);
  const result = catalogue.parseSummary({ bytes: summaryBytes(), entryNameHash: "synthetic-summary" }, [
    { language: "en", titleSourceGroup: "summary-english-titles", strings },
    { language: "en", titleSourceGroup: "summary-title-set", strings: strings.slice(0, 412) }
  ]);
  assert.equal(result.rows.length, 457);
  assert.equal(result.rows[0].nativeRow, 0);
  assert.equal(result.rows[1].nativeRow, 1);
  assert.equal(result.rows[456].rawFlag, 0);
  assert.equal(result.rows[0].nativeIndex, 9000);
  assert.equal(result.rows[0].rawCategory, 0x1200);
  assert.equal(result.rows[0].titles[0].titleSourceGroup, "summary-english-titles");
  assert.equal(result.rows[0].identity.entryNameHash, "synthetic-summary");
  assert.equal(result.stats.flaggedRowCount, 440);
  assert.equal(result.stats.flaggedDistinctTitleKeyCount, 412);
  assert.equal(result.stats.populatedEnglishTitleCount, 415);
  assert.equal(result.stats.populatedSummaryTitleSetCount, 412);
  assert.equal(result.rows[0].titleKey, result.rows[412].titleKey, "duplicate titled rows remain separate native rows");
  assert.equal(result.rows[412].nativeRow, 412);
});

test("summary parser rejects wrong row shape, duplicate locale, and malformed columns", () => {
  assert.throws(() => catalogue.parseSummary({ bytes: Buffer.alloc(457 * 27) }, []), /unexpected size or row shape/);
  const strings = ["alpha"];
  assert.throws(() => catalogue.parseSummary({ bytes: summaryBytes() }, [
    { language: "en", titleSourceGroup: "same", strings }, { language: "en", titleSourceGroup: "same", strings }
  ]), /Duplicate title language\/source group/);
  assert.throws(() => catalogue.parseSummary({ bytes: summaryBytes() }, [
    { language: "en", titleSourceGroup: "a", strings: [null] }
  ]), /string array/);
});

test("archive entry routing rejects an unverified ARCH header", async () => {
  await assert.rejects(catalogue.parseArchive({ entries: [], indexOffset: 0 }, [], []), /validated native catalogue profile/);
});

test("synthetic ARCH index verification hashes actual index bytes and rejects changes", async () => {
  const index = Buffer.alloc(64);
  index.writeUInt32LE(4, 16);
  index.writeUInt32LE(32, 24);
  index.writeUInt32LE(8, 48);
  index.writeUInt32LE(40, 56);
  const { archive, profile } = await syntheticArchive(index);
  const verified = await catalogue.verifyArchiveIndexForTest(archive, profile, webcrypto);
  assert.equal(verified.entries[0].offset, 32);
  assert.equal(verified.entries[0].size, 4);
  assert.equal(verified.sourceIdentity, archive.bytes);

  const changed = { ...archive, bytes: Buffer.from(archive.bytes) };
  changed.bytes[0x40 + 1] ^= 0xff;
  await assert.rejects(catalogue.verifyArchiveIndexForTest(changed, profile, webcrypto), /SHA-256/);
  const reordered = { ...archive, bytes: Buffer.from(archive.bytes) };
  const first = Buffer.from(reordered.bytes.subarray(0x40, 0x60));
  reordered.bytes.copy(reordered.bytes, 0x40, 0x60, 0x80);
  first.copy(reordered.bytes, 0x60);
  await assert.rejects(catalogue.verifyArchiveIndexForTest(reordered, profile, webcrypto), /SHA-256/);
  await assert.rejects(catalogue.verifyArchiveIndexForTest(archive, { ...profile, archiveIndexSha256: "0".repeat(64) }, webcrypto), /SHA-256/);
  await assert.rejects(catalogue.verifyArchiveIndexForTest(archive, profile, {}), /unavailable/);
  await assert.rejects(catalogue.verifyArchiveIndexForTest({ ...archive, bytes: archive.bytes.subarray(0, -1) }, profile, webcrypto), /truncated/);
  await assert.rejects(catalogue.verifyArchiveIndexForTest(archive, { ...profile, archiveVersion: 2 }, webcrypto), /header/);
  await assert.rejects(catalogue.verifyArchiveIndexForTest(archive, { ...profile, testOnly: false }, webcrypto), /testOnly/);
});

test("ordinal mappings are derived from the verified index rather than caller entries", async () => {
  const index = Buffer.alloc(64);
  index.writeUInt32LE(4, 16);
  index.writeUInt32LE(32, 24);
  index.writeUInt32LE(4, 48);
  index.writeUInt32LE(36, 56);
  const { archive, profile } = await syntheticArchive(index);
  const reordered = { ...archive, entries: [...archive.entries].reverse() };
  const verified = await catalogue.verifyArchiveIndexForTest(reordered, profile, webcrypto);
  assert.deepEqual(verified.entries.map(entry => [entry.index, entry.size, entry.offset]), [[0, 4, 32], [1, 4, 36]]);
});

test("private header/index snapshot defeats deterministic mutation while digest is pending", async () => {
  const index = Buffer.alloc(64);
  index.writeUInt32LE(4, 16);
  index.writeUInt32LE(32, 24);
  index.writeUInt32LE(4, 48);
  index.writeUInt32LE(36, 56);
  const { archive, profile } = await syntheticArchive(index);
  let signalDigestStarted;
  let releaseDigest;
  const digestStarted = new Promise(resolve => { signalDigestStarted = resolve; });
  const gate = new Promise(resolve => { releaseDigest = resolve; });
  const delayedCrypto = { subtle: { digest: async (algorithm, bytes) => {
    const digest = await webcrypto.subtle.digest(algorithm, bytes);
    signalDigestStarted();
    await gate;
    return digest;
  } } };

  const pending = catalogue.verifyArchiveIndexForTest(archive, profile, delayedCrypto);
  await digestStarted;
  // Change both backing index bytes and the parser's mutable entry objects
  // after the digest has been computed, but before its promise resumes.
  archive.bytes.writeUInt32LE(8, 0x40 + 16);
  archive.bytes.writeUInt32LE(32, 0x40 + 24);
  archive.entries[0].size = 8;
  archive.entries[0].offset = 32;
  releaseDigest();
  const verified = await pending;
  assert.equal(verified.entries[0].size, 4);
  assert.equal(verified.entries[0].offset, 32);
  assert.equal(verified.sourceIdentity, archive.bytes);
  assert.equal(verified.indexSnapshot, undefined, "mutable index snapshot stays private");
});

test("ArrayBuffer views are bounded to their view and invalid index bounds fail closed", async () => {
  const index = Buffer.alloc(64);
  index.writeUInt32LE(4, 16);
  index.writeUInt32LE(32, 24);
  index.writeUInt32LE(4, 48);
  index.writeUInt32LE(36, 56);
  const { archive, profile } = await syntheticArchive(index);
  const padded = Buffer.concat([Buffer.from([9, 8, 7]), archive.bytes, Buffer.from([6, 5])]);
  const view = new DataView(padded.buffer, padded.byteOffset + 3, archive.bytes.length);
  const viewArchive = { ...archive, bytes: view };
  const verified = await catalogue.verifyArchiveIndexForTest(viewArchive, profile, webcrypto);
  assert.equal(verified.sourceBytes.byteLength, archive.bytes.byteLength);
  assert.equal(verified.sourceIdentity, view);
  await assert.rejects(catalogue.verifyArchiveIndexForTest(
    { ...archive, bytes: archive.bytes.subarray(0, -1) }, profile, webcrypto), /bounds/);
});

test("cinematic title pointers retain native rows and match titled rows one-to-one", () => {
  const fixture = cinematicFixture();
  const result = catalogue.parseCinematics(
    { bytes: fixture.records, entryNameHash: "synthetic-cinema" },
    { bytes: fixture.pointers, entryNameHash: "synthetic-pointer" }, fixture.titles
  );
  assert.equal(result.records.length, 201);
  assert.equal(result.titleRows.length, 601);
  assert.equal(result.stats.titledRowCount, 85);
  assert.equal(result.stats.matchedRecordCount, 85);
  assert.equal(result.stats.unmatchedRecordCount, 116);
  assert.equal(result.titleRows[0].record.nativeRow, 1);
  assert.equal(result.titleRows[0].rawFirstWord, 0xabc00000);
  assert.equal(result.titleRows[0].titleSourceGroup, "cinematic-english-titles");
  assert.equal(result.titleRows[85].record, null);
  assert.equal(result.titleRows[0].identity.entryNameHash, "synthetic-pointer");
});

test("cinematic parser rejects malformed shape, out-of-range pointers, and duplicate titled targets", () => {
  const fixture = cinematicFixture();
  assert.throws(() => catalogue.parseCinematics(
    { bytes: fixture.records.subarray(1) }, { bytes: fixture.pointers }, fixture.titles
  ), /unexpected size or row shape/);
  const outOfRange = Buffer.from(fixture.pointers);
  outOfRange.writeUInt32LE(255, 4);
  assert.throws(() => catalogue.parseCinematics(
    { bytes: fixture.records }, { bytes: outOfRange }, fixture.titles
  ), /out of range/);
  const duplicate = Buffer.from(fixture.pointers);
  duplicate.writeUInt32LE(1, 4 + 8);
  assert.throws(() => catalogue.parseCinematics(
    { bytes: fixture.records }, { bytes: duplicate }, fixture.titles
  ), /Duplicate cinematic record pointer/);
});
