/* Read-only metadata projection for the verified native ARCH catalogue tables.
   This module receives only resource bytes and title strings. It does not read,
   decode, or export dialogue, audio, or media payloads. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.DialogueNativeCatalogue = factory();
})(globalThis, function () {
  "use strict";

  const PROFILE = Object.freeze({
    id: "fsr-native-catalogue-v1",
    archiveVersion: 1,
    archiveEntryCount: 77121,
    archiveIndexOffset: 0x0cf4ebf0,
    archiveIndexSha256: "9bcec7c3c12cac55a60f93416787a130563b7f95e5ea1478dfecc2f98ec1dc98",
    // The three native fixed-record tables share this observed 16-byte header.
    // These values are profile checks, not interpretations of reserved fields.
    fixedTableHeader: Object.freeze({ size: 16, stringBytes: 0, field8: 0, field12: 0 }),
    summary: Object.freeze({ ordinal: 20352, count: 457, stride: 28 }),
    summaryEnglishTitles: Object.freeze({ ordinal: 20141, populated: 415 }),
    summaryTitleSet: Object.freeze({ ordinal: 20341, populated: 412 }),
    cinematic: Object.freeze({ ordinal: 20345, count: 201, stride: 12 }),
    cinematicTitlePointers: Object.freeze({ ordinal: 21224, count: 601, stride: 8 }),
    cinematicEnglishTitles: Object.freeze({ ordinal: 21232, count: 601 })
  });
  const MAX_RESOURCE_BYTES = 16 * 1024 * 1024;
  // A selective read may never add up to anything close to a whole archive.
  const MAX_SELECTED_BYTES = 48 * 1024 * 1024;
  const HEADER_BYTES = 0x20;
  const INDEX_ENTRY_BYTES = 32;

  function bytesOf(input, label) {
    if (input instanceof Uint8Array) return input;
    if (input instanceof ArrayBuffer) return new Uint8Array(input);
    if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    throw new Error((label || "Resource") + " must be bytes.");
  }

  function exactTable(input, count, stride, label) {
    const bytes = bytesOf(input, label);
    const expected = count * stride;
    if (!Number.isSafeInteger(expected) || expected > MAX_RESOURCE_BYTES || bytes.byteLength !== expected) {
      throw new Error(label + " has an unexpected size or row shape.");
    }
    return { bytes, view: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength) };
  }

  function identity(resource, ordinal, tableName) {
    return Object.freeze({ table: tableName, archiveOrdinal: ordinal,
      entryNameHash: resource && typeof resource.entryNameHash === "string" ? resource.entryNameHash : null });
  }

  function fixedTableRows(resource, config, label) {
    const bytes = bytesOf(resource && resource.bytes, label);
    const headerSize = PROFILE.fixedTableHeader.size;
    if (!Number.isSafeInteger(config && config.count) || config.count < 1 ||
        !Number.isSafeInteger(config && config.stride) || config.stride < 1 ||
        bytes.byteLength < headerSize) {
      throw new Error(label + " has a truncated or invalid native table header.");
    }
    const header = new DataView(bytes.buffer, bytes.byteOffset, headerSize);
    const count = header.getUint32(0, true);
    const stringBytes = header.getUint32(4, true);
    const field8 = header.getUint32(8, true);
    const field12 = header.getUint32(12, true);
    const expected = headerSize + config.count * config.stride + PROFILE.fixedTableHeader.stringBytes;
    if (!Number.isSafeInteger(expected) || count !== config.count ||
        stringBytes !== PROFILE.fixedTableHeader.stringBytes ||
        field8 !== PROFILE.fixedTableHeader.field8 || field12 !== PROFILE.fixedTableHeader.field12 ||
        bytes.byteLength !== expected) {
      throw new Error(label + " header, record count, stride, or length does not match the verified profile.");
    }
    return { bytes: bytes.subarray(headerSize), entryNameHash: resource.entryNameHash };
  }

  function titleAt(columns, key) {
    const matches = [];
    for (const column of columns) {
      const value = Number.isInteger(key) && key >= 0 && key < column.strings.length ? column.strings[key] : "";
      if (typeof value === "string" && value.trim()) matches.push({
        language: column.language, titleSourceGroup: column.titleSourceGroup, text: value
      });
    }
    return matches;
  }

  function parseSummary(resource, titleColumns) {
    if (!Array.isArray(titleColumns)) throw new Error("Summary title columns must be an array.");
    const seenLanguages = new Set();
    for (const column of titleColumns) {
      if (!column || typeof column.language !== "string" || !column.language ||
          typeof column.titleSourceGroup !== "string" || !column.titleSourceGroup ||
          !Array.isArray(column.strings) || column.strings.some(text => typeof text !== "string")) {
        throw new Error("Each title column needs a language, titleSourceGroup and string array.");
      }
      const localeSource = column.language + "\u0000" + column.titleSourceGroup;
      if (seenLanguages.has(localeSource)) throw new Error("Duplicate title language/source group: " + column.language + "/" + column.titleSourceGroup + ".");
      seenLanguages.add(localeSource);
    }
    const { view } = exactTable(resource.bytes, PROFILE.summary.count, PROFILE.summary.stride, "Summary metadata");
    const rows = [];
    for (let i = 0; i < PROFILE.summary.count; i++) {
      const at = i * PROFILE.summary.stride;
      const row = {
        nativeRow: i,
        nativeIndex: view.getUint32(at, true),
        titleKey: view.getUint16(at + 4, true),
        rawCategory: view.getUint16(at + 6, true),
        rawReserved: view.getUint32(at + 20, true),
        nativeGroup: view.getUint8(at + 24),
        variant: view.getUint8(at + 25),
        rawFlag: view.getUint16(at + 26, true),
        titles: titleAt(titleColumns, view.getUint16(at + 4, true)),
        identity: identity(resource, PROFILE.summary.ordinal, "summary-metadata")
      };
      row.flagged = row.rawFlag !== 0;
      row.hasTitle = row.titles.length > 0;
      rows.push(Object.freeze(row));
    }
    const flagged = rows.filter(row => row.flagged);
    const titled = flagged.filter(row => row.hasTitle);
    return Object.freeze({
      profileId: PROFILE.id, rows: Object.freeze(rows),
      stats: Object.freeze({ rowCount: rows.length, flaggedRowCount: flagged.length,
        flaggedDistinctTitleKeyCount: new Set(flagged.filter(row => row.hasTitle).map(row => row.titleKey)).size,
        flaggedTitledRowCount: titled.length,
        populatedEnglishTitleCount: titleColumns.find(column => column.language === "en" && column.titleSourceGroup === "summary-english-titles")?.strings.filter(text => text.trim()).length ?? null,
        populatedSummaryTitleSetCount: titleColumns.find(column => column.language === "en" && column.titleSourceGroup === "summary-title-set")?.strings.filter(text => text.trim()).length ?? null })
    });
  }

  function parseCinematics(resource, pointerResource, titleStrings, titleSourceGroup) {
    if (!Array.isArray(titleStrings) || titleStrings.some(text => typeof text !== "string") ||
        titleStrings.length !== PROFILE.cinematicTitlePointers.count) {
      throw new Error("Cinematic titles must contain exactly 601 strings.");
    }
    titleSourceGroup = typeof titleSourceGroup === "string" && titleSourceGroup ? titleSourceGroup : "cinematic-english-titles";
    const { view } = exactTable(resource.bytes, PROFILE.cinematic.count, PROFILE.cinematic.stride, "Cinematic metadata");
    const { view: pointers } = exactTable(pointerResource.bytes, PROFILE.cinematicTitlePointers.count,
      PROFILE.cinematicTitlePointers.stride, "Cinematic title pointers");
    const records = [];
    for (let i = 0; i < PROFILE.cinematic.count; i++) {
      const at = i * PROFILE.cinematic.stride;
      records.push(Object.freeze({
        nativeRow: i, sortKey: view.getUint32(at, true),
        group: view.getUint8(at + 6), variant: view.getUint8(at + 7),
        identity: identity(resource, PROFILE.cinematic.ordinal, "cinematic-metadata")
      }));
    }
    const titleRows = [];
    const claimedRecordByTitle = new Map();
    const claimedTitleByRecord = new Map();
    for (let i = 0; i < PROFILE.cinematicTitlePointers.count; i++) {
      const at = i * PROFILE.cinematicTitlePointers.stride;
      const rawFirstWord = pointers.getUint32(at, true);
      const rawPointer = pointers.getUint32(at + 4, true);
      const recordIndex = rawPointer & 0xff;
      const text = titleStrings[i];
      if (recordIndex >= records.length) throw new Error("Cinematic title pointer " + i + " is out of range.");
      const hasTitle = text.trim().length > 0;
      if (hasTitle) {
        if (claimedRecordByTitle.has(i)) throw new Error("Duplicate cinematic title row " + i + ".");
        if (claimedTitleByRecord.has(recordIndex)) throw new Error("Duplicate cinematic record pointer " + recordIndex + ".");
        claimedRecordByTitle.set(i, recordIndex);
        claimedTitleByRecord.set(recordIndex, i);
      }
      titleRows.push(Object.freeze({
        titleRow: i, rawFirstWord, rawPointer, recordIndex, text, titleSourceGroup,
        record: hasTitle ? records[recordIndex] : null,
        identity: identity(pointerResource, PROFILE.cinematicTitlePointers.ordinal, "cinematic-title-pointers")
      }));
    }
    return Object.freeze({ profileId: PROFILE.id, records: Object.freeze(records), titleRows: Object.freeze(titleRows),
      stats: Object.freeze({ recordCount: records.length, titleRowCount: titleRows.length,
        titledRowCount: claimedRecordByTitle.size, matchedRecordCount: claimedTitleByRecord.size,
        unmatchedRecordCount: records.length - claimedTitleByRecord.size }) });
  }

  function resourceAt(verifiedArchive, ordinal, label) {
    if (!verifiedArchive || !verifiedArchive.sourceBytes || !Array.isArray(verifiedArchive.entries)) {
      throw new Error("Expected a verified ARCH snapshot.");
    }
    if (!Number.isInteger(ordinal) || ordinal < 0 || ordinal >= verifiedArchive.entries.length) throw new Error(label + " archive ordinal is missing.");
    const entry = verifiedArchive.entries[ordinal];
    if (!Number.isSafeInteger(entry.offset) || !Number.isSafeInteger(entry.size) || entry.offset < 0 ||
        entry.size < 0 || entry.size > MAX_RESOURCE_BYTES || entry.offset + entry.size > verifiedArchive.sourceBytes.byteLength) {
      throw new Error(label + " archive entry has invalid bounds.");
    }
    return { bytes: verifiedArchive.sourceBytes.subarray(entry.offset, entry.offset + entry.size), entryNameHash: entry.name };
  }

  function sha256Hex(bytes, cryptoProvider) {
    const subtle = cryptoProvider && cryptoProvider.subtle;
    if (!subtle || typeof subtle.digest !== "function") throw new Error("SHA-256 verification is unavailable; ARCH profile rejected.");
    return subtle.digest("SHA-256", bytes).then(digest =>
      Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("")
    );
  }

  async function verifyArchiveIndex(archive, profile, cryptoProvider) {
    if (!archive || !archive.bytes || !profile) {
      throw new Error("ARCH header does not match the validated native catalogue profile.");
    }
    // Capture scalar profile values and the source view before any await. Copy
    // only the bounded header and index: payloads can be very large and are not
    // covered by the index fingerprint.
    const archiveVersion = profile.archiveVersion;
    const archiveEntryCount = profile.archiveEntryCount;
    const archiveIndexOffset = profile.archiveIndexOffset;
    const expectedDigest = profile.archiveIndexSha256;
    const sourceIdentity = archive.bytes;
    const sourceBytes = bytesOf(sourceIdentity, "ARCH container");
    const sourceLength = sourceBytes.byteLength;
    const headerLength = 0x20;
    const indexLength = archiveEntryCount * 32;
    const indexEnd = archiveIndexOffset + indexLength;
    if (!Number.isSafeInteger(archiveVersion) || !Number.isSafeInteger(archiveEntryCount) ||
        !Number.isSafeInteger(archiveIndexOffset) || !Number.isSafeInteger(indexLength) ||
        archiveEntryCount < 0 || archiveIndexOffset < headerLength || indexEnd !== sourceLength || indexEnd > sourceLength) {
      throw new Error("ARCH index is truncated or has invalid bounds.");
    }
    const headerSnapshot = Uint8Array.from(sourceBytes.subarray(0, headerLength));
    const indexSnapshot = Uint8Array.from(sourceBytes.subarray(archiveIndexOffset, indexEnd));
    if (sourceBytes.byteLength < headerLength) throw new Error("ARCH index is truncated or has invalid bounds.");
    const verified = await verifyIndexSnapshot(headerSnapshot, indexSnapshot,
      { archiveVersion, archiveEntryCount, archiveIndexOffset, expectedDigest }, cryptoProvider);
    return Object.freeze({ sourceIdentity, sourceBytes, sourceLength, ...verified });
  }

  // Shared by the in-memory and the selective reader. Both snapshots are
  // private copies, so nothing the caller does while hashing can change them.
  async function verifyIndexSnapshot(headerSnapshot, indexSnapshot, expected, cryptoProvider) {
    const { archiveVersion, archiveEntryCount, archiveIndexOffset, expectedDigest } = expected;
    const headerLength = HEADER_BYTES;
    const headerView = new DataView(headerSnapshot.buffer, headerSnapshot.byteOffset, headerSnapshot.byteLength);
    const declaredVersion = headerView.getUint32(4, true);
    const declaredCount = headerView.getUint32(0x14, true);
    const declaredIndexOffset = headerView.getUint32(0x18, true);
    if (headerSnapshot[0] !== 0x41 || headerSnapshot[1] !== 0x52 ||
        headerSnapshot[2] !== 0x43 || headerSnapshot[3] !== 0x48 || declaredVersion !== archiveVersion ||
        declaredCount !== archiveEntryCount ||
        declaredIndexOffset !== archiveIndexOffset) {
      throw new Error("ARCH header fields disagree with the validated profile.");
    }
    if (!/^[a-f0-9]{64}$/.test(expectedDigest || "")) {
      throw new Error("ARCH profile has no valid index fingerprint.");
    }
    const actual = await sha256Hex(indexSnapshot, cryptoProvider);
    if (actual !== expectedDigest) throw new Error("ARCH index SHA-256 does not match the selected profile.");

    // All ordinal metadata below comes from the same private bytes that were
    // hashed. Parsed entry objects are intentionally not consulted.
    const indexView = new DataView(indexSnapshot.buffer, indexSnapshot.byteOffset, indexSnapshot.byteLength);
    const entries = [];
    for (let i = 0; i < archiveEntryCount; i++) {
      const at = i * 32;
      const size = indexView.getUint32(at + 16, true) + indexView.getUint32(at + 20, true) * 0x100000000;
      const offset = indexView.getUint32(at + 24, true) + indexView.getUint32(at + 28, true) * 0x100000000;
      const name = indexView.getBigUint64(at, true).toString(16).padStart(16, "0");
      if (!Number.isSafeInteger(size) || !Number.isSafeInteger(offset) || offset < headerLength ||
          size < 0 || size > archiveIndexOffset - offset) {
        throw new Error("Verified ARCH index contains an out-of-bounds entry.");
      }
      entries.push(Object.freeze({ index: i, name, size, offset }));
    }
    return { indexFingerprint: actual, entries: Object.freeze(entries), version: declaredVersion,
      count: declaredCount, indexOffset: declaredIndexOffset };
  }

  // ---- Selective reader ----------------------------------------------------
  // Reads the header, the index and the named resources only. The archive
  // payload is never loaded as a whole, and a file of any other size is
  // rejected before the index is read.
  async function readExact(source, offset, length, label) {
    const bytes = bytesOf(await source.read(offset, length), label);
    if (bytes.byteLength !== length) throw new Error(label + " is truncated.");
    return Uint8Array.from(bytes);
  }

  async function readVerifiedResources(source, ordinals, profile, cryptoProvider) {
    if (!source || typeof source.read !== "function" || !Number.isSafeInteger(source.size)) {
      throw new Error("Expected a random-access archive source.");
    }
    const { archiveVersion, archiveEntryCount, archiveIndexOffset, archiveIndexSha256: expectedDigest } = profile;
    const indexLength = archiveEntryCount * INDEX_ENTRY_BYTES;
    if (!Number.isSafeInteger(archiveIndexOffset) || !Number.isSafeInteger(indexLength) || archiveIndexOffset < HEADER_BYTES ||
        source.size !== archiveIndexOffset + indexLength) {
      throw new Error("The file size does not match the validated native catalogue profile.");
    }
    const header = await readExact(source, 0, HEADER_BYTES, "ARCH header");
    const index = await readExact(source, archiveIndexOffset, indexLength, "ARCH index");
    const verified = await verifyIndexSnapshot(header, index,
      { archiveVersion, archiveEntryCount, archiveIndexOffset, expectedDigest }, cryptoProvider);
    const wanted = [...new Set(ordinals)];
    let total = 0;
    for (const ordinal of wanted) {
      const entry = Number.isInteger(ordinal) && ordinal >= 0 ? verified.entries[ordinal] : null;
      if (!entry) throw new Error("Archive resource " + ordinal + " is missing.");
      total += entry.size;
      if (entry.size > MAX_RESOURCE_BYTES || total > MAX_SELECTED_BYTES) {
        throw new Error("Archive resource " + ordinal + " exceeds the bounded read limit.");
      }
    }
    const resources = new Map();
    for (const ordinal of wanted) {
      const entry = verified.entries[ordinal];
      resources.set(ordinal, await readExact(source, entry.offset, entry.size, "Archive resource " + ordinal));
    }
    return Object.freeze({ ...verified, sourceLength: source.size, resources });
  }

  // Folder discovery may identify this supported archive index without
  // loading any payload. The same built-in profile, bounded reads, digest and
  // range checks as catalogue loading are required; never accept a caller's
  // profile or treat a matching pathname as content identity.
  async function verifyCatalogueIndex(source, cryptoProvider = globalThis.crypto) {
    await readVerifiedResources(source, [], PROFILE, cryptoProvider);
    return true;
  }

  // The catalogue tables plus whatever further ordinals the caller's own
  // validation needs. Always the built-in PROFILE; never a caller's.
  async function readCatalogue(source, arch, extraOrdinals = [], cryptoProvider = globalThis.crypto) {
    const verifiedArchive = await readVerifiedResources(source, [
      PROFILE.summary.ordinal, PROFILE.summaryEnglishTitles.ordinal, PROFILE.summaryTitleSet.ordinal,
      PROFILE.cinematic.ordinal, PROFILE.cinematicTitlePointers.ordinal, PROFILE.cinematicEnglishTitles.ordinal,
      ...extraOrdinals
    ], PROFILE, cryptoProvider);
    const resource = ordinal => ({ bytes: verifiedArchive.resources.get(ordinal), entryNameHash: verifiedArchive.entries[ordinal].name });
    const strings = (ordinal, label) => {
      const table = arch.parseResource(verifiedArchive.resources.get(ordinal), verifiedArchive.entries[ordinal]);
      if (!table) throw new Error(label + " has an unsupported shape.");
      return table.strings;
    };
    const summary = parseSummary(fixedTableRows(resource(PROFILE.summary.ordinal), PROFILE.summary, "Summary metadata"), [
      { language: "en", titleSourceGroup: "summary-english-titles", strings: strings(PROFILE.summaryEnglishTitles.ordinal, "Summary title table") },
      { language: "en", titleSourceGroup: "summary-title-set", strings: strings(PROFILE.summaryTitleSet.ordinal, "Summary title set") }
    ]);
    const cinematic = parseCinematics(
      fixedTableRows(resource(PROFILE.cinematic.ordinal), PROFILE.cinematic, "Cinematic metadata"),
      fixedTableRows(resource(PROFILE.cinematicTitlePointers.ordinal), PROFILE.cinematicTitlePointers, "Cinematic title pointers"),
      strings(PROFILE.cinematicEnglishTitles.ordinal, "Cinematic title table"), "cinematic-english-titles"
    );
    return Object.freeze({ profileId: PROFILE.id, summary, cinematic, verifiedArchive });
  }

  // Test-only hook, under the same rule as verifyArchiveIndexForTest.
  async function readVerifiedResourcesForTest(source, ordinals, testProfile, cryptoProvider) {
    if (!testProfile || testProfile.testOnly !== true) throw new Error("Synthetic ARCH profiles must be explicitly marked testOnly.");
    return readVerifiedResources(source, ordinals, testProfile, cryptoProvider);
  }

  async function parseArchive(archive, titleColumns, cinematicTitleStrings) {
    const verifiedArchive = await verifyArchiveIndex(archive, PROFILE, globalThis.crypto);
    const summary = parseSummary(fixedTableRows(
      resourceAt(verifiedArchive, PROFILE.summary.ordinal, "Summary metadata"),
      PROFILE.summary, "Summary metadata"
    ), titleColumns);
    const cinematic = parseCinematics(
      fixedTableRows(resourceAt(verifiedArchive, PROFILE.cinematic.ordinal, "Cinematic metadata"),
        PROFILE.cinematic, "Cinematic metadata"),
      fixedTableRows(resourceAt(verifiedArchive, PROFILE.cinematicTitlePointers.ordinal, "Cinematic title pointers"),
        PROFILE.cinematicTitlePointers, "Cinematic title pointers"),
      cinematicTitleStrings, "cinematic-english-titles"
    );
    return Object.freeze({ profileId: PROFILE.id, summary, cinematic, verifiedArchive });
  }

  // Test-only hook: callers must label a fixture profile explicitly. Production
  // parseArchive never accepts caller-supplied profile or fingerprint values.
  async function verifyArchiveIndexForTest(archive, testProfile, cryptoProvider) {
    if (!testProfile || testProfile.testOnly !== true) throw new Error("Synthetic ARCH profiles must be explicitly marked testOnly.");
    return verifyArchiveIndex(archive, testProfile, cryptoProvider);
  }

  // Test-only hook for synthetic wrapped records. Production parsing always
  // supplies the immutable counts/strides from PROFILE after index validation.
  function fixedTableRowsForTest(resource, count, stride, label) {
    return fixedTableRows(resource, { count, stride }, label || "Synthetic native table");
  }

  return Object.freeze({ PROFILE, parseSummary, parseCinematics, parseArchive, readCatalogue, verifyCatalogueIndex, verifyArchiveIndexForTest, readVerifiedResourcesForTest, fixedTableRowsForTest });
});
