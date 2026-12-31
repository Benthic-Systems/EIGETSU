/* Local-only bridge from the validated native tables to the shared viewer
   catalogue. It uses only titles and menu observations; no dialogue/media is
   opened or copied by this adapter. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DialogueNativeCatalogueIntegration = api;
})(globalThis, function () {
  "use strict";
  const observations = [
    { id: "group-1-a", chapter: "Observed run A", values: ["M60","D1","M4","M47","M5","M48","D2","D500","D3","D4","M6","M8","M9","D5","D6","D7","M61","D8","D9","D10","D502","D113"] },
    { id: "group-6-a", chapter: "Observed run A", values: ["M94","M95","D89","D90","D91","D92","D93","D94","D95","M27","D96"] },
    { id: "group-6-b", chapter: "Observed run B", values: ["D97","M28","M29","D98","M30","M31","D99","D100","D101","M32","M33"] },
    { id: "group-7-a", chapter: "Observed run A", values: ["M96","M34","D103","D104","M35","M36","M37","M97","M38","D105","D106"] },
    { id: "group-7-b", chapter: "Observed run B", values: ["D107","D527","D528","D108","M39","M40","M41","D109","D110","M42","M43"] },
    { id: "group-7-c", chapter: "Observed run C", values: ["D112","D120","M46","M73","M50","M51"] }
  ];
  const evidence = Object.freeze({ grade: "verified", locators: ["User-confirmed contiguous menu run; run boundaries preserved."] });
  const chapterPresentations = Object.freeze({
    1: Object.freeze({ label: "Prologue", runIds: Object.freeze(["group-1-a"]),
      locators: Object.freeze(["User-confirmed Lunar Chronicles screenshot heading: Prologue; scoped to observed run group-1-a only."]) }),
    6: Object.freeze({ label: "Chapter V", runIds: Object.freeze(["group-6-a", "group-6-b"]),
      locators: Object.freeze(["User-confirmed Lunar Chronicles screenshot heading: Chapter V; scoped to observed runs group-6-a and group-6-b only."]) }),
    7: Object.freeze({ label: "Final Chapter", runIds: Object.freeze(["group-7-a", "group-7-b", "group-7-c"]),
      locators: Object.freeze(["User-confirmed Lunar Chronicles screenshot heading: Final Chapter; scoped to observed runs group-7-a, group-7-b, and group-7-c only."]) })
  });
  const keyOf = value => Number(value.slice(1));
  const confirmedAnchors = Object.freeze([
    ...Array.from({ length: 10 }, (_, i) => Object.freeze({ menu: "D1", scriptOrdinal: 22877, key: i + 1, eventId: "TEV00_00_" + String(i).padStart(3, "0") })),
    ...Array.from({ length: 5 }, (_, i) => Object.freeze({ menu: "D2", scriptOrdinal: 22880, key: 21 + i, eventId: "TEV00_01_" + String(i).padStart(3, "0") })),
    Object.freeze({ menu: "D500", scriptOrdinal: 23513, key: 5957, eventId: "BT00_00_000" })
  ]);
  const scriptBindings = Object.freeze([
    Object.freeze({ menu: "D1", summaryRow: 1, nativeIndex: 0, titleKey: 1, ordinal: 22877, hash: "dc72c1afadbf5f61" }),
    Object.freeze({ menu: "D2", summaryRow: 2, nativeIndex: 1, titleKey: 2, ordinal: 22880, hash: "dc72c1af079ac9a2" }),
    Object.freeze({ menu: "D500", summaryRow: 3, nativeIndex: 174, titleKey: 500, ordinal: 23513, hash: "dc72c1affc7315a5",
      sha256: "7c359feb67cd3f27e8a0aed4e4e00db7a792bc0e7a378244fa3e4af1ed6672cc" })
  ]);
  const anchorHashes = Object.freeze({
    D1: ["f9351aeb","e7b8216c","d63b27ed","c4be2e6e","b34134ef","a1c43b70","904741f1","7eca4872","6d4d4ef3","5bd05574"],
    D2: ["8d7989ec","7bfc906d","6a7f96ee","59029d6f","4785a3f0"],
    D500: ["39965382"]
  });
  const dialogueProfile = Object.freeze({ start: 20077, languageCount: 5, rowCount: 13000, recordSize: 24, eventWord: 2, refWord: 4 });
  // Everything the bridge reads beyond the catalogue tables: three script
  // containers and the five aligned dialogue tables. Nothing else is opened.
  const requiredOrdinals = Object.freeze([
    ...scriptBindings.map(binding => binding.ordinal),
    ...Array.from({ length: dialogueProfile.languageCount }, (_, language) => dialogueProfile.start + language)
  ]);
  const CATALOGUE_PATH = "ebc8c781/170b1e1e.bin";
  // The verified local catalogue lives at one exact path inside a connected
  // game folder. Path matching never guesses a container or narrative order.
  function isVerifiedCataloguePath(path) {
    if (typeof path !== "string") return false;
    const normalized = path.replaceAll("\\", "/").replace(/^\/+/, "").toLowerCase();
    return normalized === CATALOGUE_PATH || normalized.endsWith("/" + CATALOGUE_PATH);
  }
  function parseScriptContainer(bytes) {
    if (!(bytes instanceof Uint8Array) || bytes.byteLength < 52) throw new Error("Script container header is truncated.");
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const count = view.getUint32(0, true);
    if (!count || count > 100000 || 48 + count * 4 > bytes.byteLength) throw new Error("Script container block count or offset table is invalid.");
    const firstBlock = 48 + count * 4;
    let previous = -1;
    const offsets = [];
    for (let i = 0; i < count; i++) {
      const offset = view.getUint32(48 + i * 4, true);
      if (offset < firstBlock || offset >= bytes.byteLength || offset <= previous || (i === 0 && offset !== firstBlock)) {
        throw new Error("Script container block offsets are not sorted, unique and in bounds.");
      }
      previous = offset;
      offsets.push(offset);
    }
    return { count, offsets };
  }
  async function sha256Hex(bytes, cryptoProvider) {
    if (!cryptoProvider || !cryptoProvider.subtle) throw new Error("SHA-256 verification is unavailable.");
    const digest = await cryptoProvider.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  }
  // A snapshot carries either the selected resources or a whole archive view.
  function snapshotBytes(snapshot, entry) {
    if (!entry || !Number.isSafeInteger(entry.offset) || !Number.isSafeInteger(entry.size) || entry.offset < 0 || entry.size <= 0) return null;
    if (snapshot.resources instanceof Map) {
      const bytes = snapshot.resources.get(entry.index);
      return bytes instanceof Uint8Array && bytes.byteLength === entry.size ? bytes : null;
    }
    return entry.offset + entry.size <= snapshot.sourceBytes.byteLength
      ? snapshot.sourceBytes.subarray(entry.offset, entry.offset + entry.size) : null;
  }
  async function resolveVerifiedAnchors(parsed, arch, cryptoProvider = globalThis.crypto) {
    const nativeParser = globalThis.DialogueNativeCatalogue;
    const profile = nativeParser && nativeParser.PROFILE;
    const snapshot = parsed && parsed.verifiedArchive;
    if (!profile || !snapshot || parsed.profileId !== profile.id ||
        snapshot.indexFingerprint !== profile.archiveIndexSha256 || snapshot.count !== profile.archiveEntryCount ||
        snapshot.indexOffset !== profile.archiveIndexOffset || !Array.isArray(snapshot.entries) ||
        !(snapshot.resources instanceof Map || snapshot.sourceBytes instanceof Uint8Array)) throw new Error("Verified native ARCH snapshot is missing or mismatched.");
    if (!parsed.summary || !Array.isArray(parsed.summary.rows) || !arch || typeof arch.parseResource !== "function" ||
        typeof arch.ktHash !== "function") throw new Error("Native summary and bounded text parser are required.");

    const joins = [];
    for (const binding of scriptBindings) {
      const rowMatches = parsed.summary.rows.filter(row => row && row.nativeRow === binding.summaryRow);
      if (rowMatches.length !== 1) throw new Error(binding.menu + " native summary row is missing or duplicated.");
      const row = rowMatches[0];
      if (row.nativeIndex !== binding.nativeIndex || row.titleKey !== binding.titleKey || row.rawCategory !== 0 ||
          row.rawReserved !== 0 || row.nativeGroup !== 1 || row.variant !== 0 || row.rawFlag !== 9) {
        throw new Error(binding.menu + " native summary identity or validated fields disagree.");
      }
      const indexMatches = snapshot.entries.filter(entry => entry && entry.name === binding.hash);
      if (indexMatches.length !== 1 || indexMatches[0].index !== binding.ordinal) {
        throw new Error(binding.menu + " script index hash is missing, duplicated or at another ordinal.");
      }
      const scriptEntry = indexMatches[0];
      const scriptBytes = snapshotBytes(snapshot, scriptEntry);
      if (!scriptBytes) throw new Error(binding.menu + " script container is out of bounds.");
      const structure = parseScriptContainer(scriptBytes);
      if (binding.sha256 && await sha256Hex(scriptBytes, cryptoProvider) !== binding.sha256) {
        throw new Error(binding.menu + " script container SHA-256 does not match the confirmed source.");
      }
      joins.push(Object.freeze({ ...binding, nativeRow: row.nativeRow, nativeIdentity: row.identity,
        blockCount: structure.count, blockOffsets: structure.offsets }));
    }

    const dialogue = [];
    for (let language = 0; language < dialogueProfile.languageCount; language++) {
      const index = dialogueProfile.start + language;
      const entry = snapshot.entries[index];
      const tableBytes = entry && entry.index === index ? snapshotBytes(snapshot, entry) : null;
      if (!tableBytes) {
        throw new Error("Native dialogue language table " + index + " is missing or out of bounds.");
      }
      const table = arch.parseResource(tableBytes, entry);
      if (!table || table.entry.index !== index || table.count !== dialogueProfile.rowCount ||
          table.recordSize !== dialogueProfile.recordSize || table.wordCount !== 6 ||
          table.records.length !== dialogueProfile.rowCount || table.strings.length !== dialogueProfile.rowCount ||
          table.starts.length !== dialogueProfile.rowCount ||
          table.pointerWords.includes(dialogueProfile.eventWord) || table.pointerWords.includes(dialogueProfile.refWord)) {
        throw new Error("Native dialogue table " + index + " does not match the validated six-word profile.");
      }
      dialogue.push(table);
    }
    for (let row = 0; row < dialogueProfile.rowCount; row++) {
      const first = dialogue[0].records[row];
      const eventHash = first[dialogueProfile.eventWord] >>> 0;
      const lowKey = first[dialogueProfile.refWord] & 0xffff;
      for (let language = 1; language < dialogue.length; language++) {
        const record = dialogue[language].records[row];
        if ((record[dialogueProfile.eventWord] >>> 0) !== eventHash ||
            (record[dialogueProfile.refWord] >>> 0) !== (first[dialogueProfile.refWord] >>> 0)) {
          throw new Error("Native dialogue full word2/word4 pair differs across language tables at row " + row + ".");
        }
      }
    }

    const expectedByMenu = {
      D1: Array.from({ length: 10 }, (_, i) => ({ row: i, key: i + 1, id: "TEV00_00_" + String(i).padStart(3, "0") })),
      D2: Array.from({ length: 5 }, (_, i) => ({ row: 20 + i, key: 21 + i, id: "TEV00_01_" + String(i).padStart(3, "0") })),
      D500: [{ row: 6456, key: 5957, id: "BT00_00_000" }]
    };
    const lines = [];
    for (const binding of scriptBindings) {
      for (let position = 0; position < expectedByMenu[binding.menu].length; position++) {
        const expected = expectedByMenu[binding.menu][position];
        const hashHex = anchorHashes[binding.menu][position];
        const eventHash = Number.parseInt(hashHex, 16) >>> 0;
        if ((arch.ktHash(expected.id) >>> 0) !== eventHash) throw new Error("Confirmed event hash does not match the local hash implementation.");
        const matches = [];
        for (let row = 0; row < dialogueProfile.rowCount; row++) {
          const record = dialogue[0].records[row];
          if ((record[dialogueProfile.eventWord] >>> 0) === eventHash &&
              (record[dialogueProfile.refWord] & 0xffff) === expected.key) matches.push(row);
        }
        if (matches.length !== 1 || matches[0] !== expected.row) {
          throw new Error(binding.menu + " confirmed dialogue row is missing, duplicated or at another ordinal.");
        }
        const records = dialogue.map(table => table.records[expected.row]);
        if (binding.menu === "D2" && (records[0][dialogueProfile.refWord] >>> 16) !== [1,10,1,10,1][position]) {
          throw new Error("D2 native high-word flag disagrees with the confirmed profile.");
        } else if (binding.menu === "D500" && (records[0][dialogueProfile.refWord] >>> 16) !== 0) {
          throw new Error("D500 native high-word flag disagrees with the confirmed profile.");
        }
        lines.push(Object.freeze({
          menu: binding.menu, scriptOrdinal: binding.ordinal, scriptHash: binding.hash, eventId: expected.id,
          word2: eventHash, word4: records[0][dialogueProfile.refWord] >>> 0, lowKey: expected.key,
          lineIndex: expected.row, nativeRowIdentity: profile.id + "/dialogue/" + expected.row,
          texts: Object.freeze(dialogue.map(table => table.strings[expected.row])),
          languageRows: Object.freeze(dialogue.map((table, language) => Object.freeze({
            index: table.entry.index, row: expected.row, word2: table.records[expected.row][2] >>> 0,
            word4: table.records[expected.row][4] >>> 0, textStart: table.starts[expected.row]
          })))
        }));
      }
    }
    return Object.freeze({ scriptJoins: Object.freeze(joins), lines: Object.freeze(lines),
      evidence: Object.freeze(["ARCH index fingerprint verified", "script hash/ordinal unique and container offsets validated",
        "native dialogue row ordinal, word2 event hash and word4 low16 key unique across five aligned language tables"]) });
  }
  // `expected` is how many confirmed anchors the menu token has; `missing` names
  // the ones the loaded source did not supply, so a gap is never silent.
  function matchLocalAnchor(menu, localRows) {
    const expected = confirmedAnchors.filter(anchor => anchor.menu === menu);
    const result = matchExpectedAnchors(expected, localRows);
    const found = new Set(result.lines.map(line => line.anchor.key));
    return { ...result, expected: expected.length, missing: expected.filter(anchor => !found.has(anchor.key)) };
  }
  function matchExpectedAnchors(expected, localRows) {
    if (!expected.length) return { state: "unknown", lines: [], reason: "No confirmed exact anchors exist for this title." };
    if (!Array.isArray(localRows)) return { state: "unknown", lines: [], reason: "Local source lacks verified word4 and native row identity fields." };
    const lines = [], ambiguous = [];
    for (const anchor of expected) {
      const candidates = localRows.filter(row => row && row.eventId === anchor.eventId &&
        Number.isInteger(row.word4) && (row.word4 & 0xffff) === anchor.key);
      if (candidates.length > 1) { ambiguous.push(anchor); continue; }
      if (candidates.length !== 1) continue;
      const row = candidates[0];
      if (row.scriptOrdinal !== anchor.scriptOrdinal || !Number.isInteger(row.lineIndex) || row.lineIndex < 0 ||
          typeof row.nativeRowIdentity !== "string" || !row.nativeRowIdentity.trim()) continue;
      lines.push({ ...row, anchor: { ...anchor }, evidence: "verified exact identifier + word4 low16 + unique native row identity" });
    }
    return lines.length
      ? { state: "verified-lines", lines, ambiguous, reason: ambiguous.length ? "Ambiguous exact matches were omitted." : "" }
      : { state: ambiguous.length ? "ambiguous" : "unknown", lines: [], ambiguous, reason: ambiguous.length ? "Exact identifier/key pairs are ambiguous in the loaded source." : "No exact identifier/key/native-row match is present in the loaded source." };
  }
  function makeCatalogue(parsed, observedRuns = observations) {
    if (!parsed || !parsed.summary || !parsed.cinematic || !Array.isArray(parsed.summary.rows) ||
        !Array.isArray(parsed.cinematic.titleRows)) throw new Error("Native summary and movie title tables are required.");
    const summaryByKey = new Map();
    for (const row of parsed.summary.rows) {
      if (!summaryByKey.has(row.titleKey)) summaryByKey.set(row.titleKey, []);
      summaryByKey.get(row.titleKey).push(row);
    }
    const movieByKey = new Map(parsed.cinematic.titleRows.filter(row => row && Number.isInteger(row.titleRow) && typeof row.text === "string" && row.text.trim()).map(row => [row.titleRow, row]));
    const entries = [], runs = [];
    if (!Array.isArray(observedRuns)) throw new Error("Observed menu runs must be an array.");
    for (const observed of observedRuns) {
      if (!observed || typeof observed.id !== "string" || typeof observed.chapter !== "string" || !Array.isArray(observed.values) || observed.values.length < 2) {
        throw new Error("Observed menu run is malformed.");
      }
      const entryIds = [];
      observed.values.forEach((token, occurrence) => {
        if (!/^[DM]\d+$/.test(token)) throw new Error("Observed menu token is malformed.");
        const kind = token[0], nativeKey = keyOf(token);
        const matches = kind === "D" ? summaryByKey.get(nativeKey) || [] : (movieByKey.has(nativeKey) ? [movieByKey.get(nativeKey)] : []);
        const native = matches.length === 1 ? matches[0] : null;
        const scriptJoin = kind === "D" && matches.length === 1 && native &&
          Array.isArray(parsed.scriptJoins)
          ? parsed.scriptJoins.find(binding => binding.titleKey === nativeKey && binding.nativeRow === native.nativeRow) || null : null;
        const title = kind === "D" ? native && native.titles.find(t => t.language === "en")?.text
          : native && native.text;
        const association = token === "D1"
          ? { grade: "strongly-supported", scope: "candidate", eventId: "TEV00_00", note: "Prologue candidate; no line mapping inferred." }
          : token === "D2"
            ? { grade: "unknown", scope: "unresolved", eventId: "TEV00_01", note: "Native title-key linkage not verified." }
            : token === "D500"
              ? { grade: "unknown", scope: "candidate-exact-anchor", eventId: "BT00_00_000", nativeTitleKey: 5957,
                locators: ["User-confirmed screenshot candidate: BT00_00_000 with word4 low16 key 5957; local exact row match required."] }
              : { grade: "unknown", scope: "unresolved", note: "Dialogue-line association unknown." };
        const identity = { profile: "fsr-observed-menu-v1", resource: "observed-menu/" + observed.id,
          row: occurrence, variant: 0, occurrence: 0 };
        const id = globalThis.DialogueCatalogue.stableId(identity);
        entries.push({ id, identity, kind: kind === "D" ? "dialogue-title-key" : "movie-title-key",
          nativeKey, label: token + (title ? " · " + title : " · title unavailable"), title: title || "",
          nativeMatches: matches.length, nativeIdentity: native && native.identity || null,
          nativeRow: native && (kind === "D" ? native.nativeRow : native.record && native.record.nativeRow),
          scriptJoin: scriptJoin && { grade: "verified", kind: "structural-title-to-script",
            nativeSummaryRow: scriptJoin.nativeRow, scriptOrdinal: scriptJoin.ordinal,
            scriptHash: scriptJoin.hash, scriptBlockCount: scriptJoin.blockCount },
          association,
          evidence: { grade: "verified", locators: ["Observed menu token " + token, "Menu run " + observed.id] } });
        entryIds.push(id);
      });
      const sourceGroup = Number(observed.id.match(/group-(\d+)/)[1]);
      const presentation = chapterPresentations[sourceGroup] &&
        chapterPresentations[sourceGroup].runIds.includes(observed.id) ? chapterPresentations[sourceGroup] : null;
      runs.push({ id: observed.id, label: observed.chapter, observedGroup: observed.id, sourceGroup,
        chapterLabel: presentation ? presentation.label : null,
        chapterEvidence: presentation
          ? { grade: "verified", scope: "observed-runs-only", sourceGroup,
              observedRunIds: presentation.runIds.slice(), locators: presentation.locators.slice() }
          : { grade: "unknown", scope: "unresolved", sourceGroup,
              locators: ["No screenshot chapter label is established for this observed run."] },
        entryIds, evidence });
    }
    return globalThis.DialogueCatalogue.buildCatalogue({ schemaVersion: 1, entries, runs,
      metadata: { profileId: parsed.profileId, source: "optional local ARCH metadata", crossRunOrder: "unknown" } });
  }
  // The one production entry point, run inside native-catalogue-worker.js. It
  // returns only what the viewer needs, so no archive bytes leave the worker.
  async function readLocalFile(file, arch, nativeParser, cryptoProvider = globalThis.crypto) {
    const source = arch.openSource(file);
    const parsed = await nativeParser.readCatalogue(source, arch, requiredOrdinals, cryptoProvider);
    const bridge = await resolveVerifiedAnchors(parsed, arch, cryptoProvider);
    return { parsed: { profileId: parsed.profileId, summary: { rows: parsed.summary.rows },
      cinematic: { titleRows: parsed.cinematic.titleRows }, scriptJoins: bridge.scriptJoins },
      lines: bridge.lines, bytesRead: source.bytesRead, reads: source.reads, fileSize: source.size };
  }
  return { observations: Object.freeze(observations), confirmedAnchors, scriptBindings, parseScriptContainer,
    resolveVerifiedAnchors, matchLocalAnchor, makeCatalogue, readLocalFile,
    dialogueProfile, requiredOrdinals, CATALOGUE_PATH, isVerifiedCataloguePath };
});
