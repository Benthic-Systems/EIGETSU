/* Parsing of the Fate/Samurai Remnant text container, shared by the CLI
   importer and the browser viewer. Pure Uint8Array/DataView code: it runs in
   Node and in a page or worker without changes. No game data is included.

   Verified layout (PC release, 2026-12-21):
   - ARCH container: magic "ARCH", u32 version 1, u32 entry count at 0x14,
     u32 index offset at 0x18; index entries are 32 bytes
     {u64 name hash, u64 reserved, u64 size, u64 offset}.
   - Text table: [u32 count][u32 string bytes][u32 field8][u32 field12],
     count records of R bytes (R a multiple of 4), then exactly count
     NUL-terminated UTF-8 strings filling "string bytes".
   - Each record holds one u32 self-relative pointer to its string:
     record address + field address + value = string address.
   - Consecutive equal-count tables are the same message set in Japanese,
     English, Korean, Simplified Chinese and Traditional Chinese. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.DialogueArch = factory();
})(globalThis, function () {
  "use strict";

  const ARCH_MAGIC = "ARCH";
  const ARCH_VERSION = 1;
  const ARCH_HEADER_SIZE = 0x20;
  const INDEX_ENTRY_SIZE = 32;
  const COUNT_OFFSET = 0x14;
  const INDEX_OFFSET_OFFSET = 0x18;
  const HEADER_SIZE = 16;
  const MAX_ENTRIES = 1000000;
  const MAX_LINES = 1000000;
  const MAX_RECORD_SIZE = 256;
  const GROUP_SIZE = 5;
  const LANGUAGES = ["ja", "en", "ko", "zh-Hans", "zh-Hant"];

  const utf8 = new TextDecoder("utf-8", { fatal: true });

  function toBytes(input) {
    if (input instanceof Uint8Array) return input;
    if (input instanceof ArrayBuffer) return new Uint8Array(input);
    if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    throw new Error("Expected bytes (Uint8Array, ArrayBuffer or DataView).");
  }

  function dataView(bytes) {
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  function latin1(bytes, start, end) {
    let text = "";
    for (let i = start; i < end; i++) text += String.fromCharCode(bytes[i]);
    return text;
  }

  // u64 values are small in this format, so two u32 halves stay exact.
  function readU64(view, at) {
    return view.getUint32(at, true) + view.getUint32(at + 4, true) * 0x100000000;
  }

  function findZero(bytes, from) {
    for (let i = from; i < bytes.length; i++) if (bytes[i] === 0) return i;
    return -1;
  }

  function parseArch(input) {
    const bytes = toBytes(input);
    if (bytes.length < ARCH_HEADER_SIZE) throw new Error("The ARCH file is too short.");
    if (latin1(bytes, 0, 4) !== ARCH_MAGIC) throw new Error("Not an ARCH container.");
    const view = dataView(bytes);
    const version = view.getUint32(4, true);
    if (version !== ARCH_VERSION) throw new Error("Unsupported ARCH version " + version + ".");
    const count = view.getUint32(COUNT_OFFSET, true);
    const indexOffset = view.getUint32(INDEX_OFFSET_OFFSET, true);
    if (count > MAX_ENTRIES) throw new Error("The ARCH index is too large.");
    if (indexOffset < ARCH_HEADER_SIZE) throw new Error("The ARCH index overlaps the header.");
    if (indexOffset + count * INDEX_ENTRY_SIZE !== bytes.length) {
      throw new Error("The ARCH index does not end at the file end. The file may be truncated or a different version.");
    }
    const entries = [];
    for (let i = 0; i < count; i++) {
      const at = indexOffset + i * INDEX_ENTRY_SIZE;
      const size = readU64(view, at + 16);
      const offset = readU64(view, at + 24);
      if (!Number.isSafeInteger(size) || !Number.isSafeInteger(offset)) throw new Error("Entry " + i + " has an unsafe size or offset.");
      if (offset < ARCH_HEADER_SIZE || offset + size > indexOffset) throw new Error("Entry " + i + " points outside the payload area.");
      let name = view.getBigUint64 ? view.getBigUint64(at, true).toString(16) : (view.getUint32(at, true).toString(16) + view.getUint32(at + 4, true).toString(16));
      let reserved = view.getBigUint64 ? view.getBigUint64(at + 8, true).toString(16) : (view.getUint32(at + 8, true).toString(16) + view.getUint32(at + 12, true).toString(16));
      entries.push({ index: i, name: name.padStart(16, "0"), reserved, size, offset });
    }
    return { version, count, indexOffset, entries, bytes };
  }

  // Reads NUL-terminated UTF-8 strings until the end of the buffer.
  // Returns null when a string is unterminated or not valid UTF-8.
  function readStringArea(bytes, start) {
    const strings = [];
    const starts = [];
    let at = start;
    while (at < bytes.length) {
      const end = findZero(bytes, at);
      if (end < 0) return null;
      let text;
      try { text = utf8.decode(bytes.subarray(at, end)); } catch (error) { return null; }
      starts.push(at);
      strings.push(text);
      at = end + 1;
    }
    return { strings, starts };
  }

  // Parses one resource. Returns null unless it matches the verified layout
  // exactly, so other resource types are never guessed.
  function parseResource(bytes, entry) {
    if (bytes.length < HEADER_SIZE) return null;
    const view = dataView(bytes);
    const count = view.getUint32(0, true);
    const stringBytes = view.getUint32(4, true);
    const field8 = view.getUint32(8, true);
    const field12 = view.getUint32(12, true);
    if (count === 0 || count > MAX_LINES) return null;
    const tableBytes = bytes.length - HEADER_SIZE - stringBytes;
    if (tableBytes < 0 || tableBytes % count !== 0) return null;
    const recordSize = tableBytes / count;
    if (recordSize < 4 || recordSize > MAX_RECORD_SIZE || recordSize % 4 !== 0) return null;
    const area = readStringArea(bytes, HEADER_SIZE + tableBytes);
    if (!area || area.strings.length !== count) return null;
    const wordCount = recordSize / 4;
    const records = [];
    for (let i = 0; i < count; i++) {
      const at = HEADER_SIZE + i * recordSize;
      const words = [];
      for (let w = 0; w < wordCount; w++) words.push(view.getUint32(at + w * 4, true));
      records.push(words);
    }
    const pointerWords = [];
    for (let w = 0; w < wordCount; w++) {
      let matches = true;
      for (let i = 0; i < count && matches; i++) {
        if (HEADER_SIZE + i * recordSize + w * 4 + records[i][w] !== area.starts[i]) matches = false;
      }
      if (matches) pointerWords.push(w);
    }
    return {
      entry: entry || null, count, stringBytes, recordSize, wordCount,
      field8, field12, records,
      strings: area.strings, starts: area.starts,
      pointerWords
    };
  }

  function parseTable(bytes, entry) {
    const all = toBytes(bytes);
    if (!entry || entry.offset + entry.size > all.length) throw new Error("Entry points outside the container.");
    return parseResource(all.subarray(entry.offset, entry.offset + entry.size), entry);
  }

  function tableEntries(parsed) {
    const tables = [];
    for (const entry of parsed.entries) {
      const table = parseTable(parsed.bytes, entry);
      if (table) tables.push(table);
    }
    return tables;
  }

  // Koei Tecmo name hash, as implemented by the community tools
  // (Cethleann, NupExplorer, the FSR artbook/OST extractor):
  // h = sum of signed byte * 31^(position+1) mod 2^32, no finalization.
  // Validated against the published example: "bgm001" -> 0x74D17869.
  function ktHash(text) {
    const bytes = new TextEncoder().encode(text);
    let h = 0;
    let power = 31;
    for (const byte of bytes) {
      const signed = byte > 127 ? byte - 256 : byte;
      h = (h + Math.imul(power, signed)) >>> 0;
      power = Math.imul(power, 31) >>> 0;
    }
    return h >>> 0;
  }

  function scriptCounts(text) {
    let kana = 0, hangul = 0, han = 0, latin = 0;
    for (const ch of text) {
      const c = ch.codePointAt(0);
      if ((c >= 0x3040 && c <= 0x30ff) || (c >= 0x31f0 && c <= 0x31ff)) kana++;
      else if ((c >= 0xac00 && c <= 0xd7af) || (c >= 0x1100 && c <= 0x11ff)) hangul++;
      else if ((c >= 0x4e00 && c <= 0x9fff) || (c >= 0x3400 && c <= 0x4dbf)) han++;
      else if ((c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a)) latin++;
    }
    return { kana, hangul, han, latin };
  }

  // "ja" and "ko" are script-verified. Han-only text stays "cjk" because
  // Japanese, Simplified Chinese and Traditional Chinese can all be Han-only.
  function classify(text) {
    if (!text) return "empty";
    const c = scriptCounts(text);
    if (c.kana > 0) return "ja";
    if (c.hangul > 0) return "ko";
    if (c.han > 0 && c.latin === 0) return "cjk";
    if (c.latin > 0 && c.han === 0) return "en";
    if (c.latin > 0) return "mixed";
    return "other";
  }

  // Companion identifier lists use shapes like TEV00_00_000, ADV001_001 or
  // bare serials such as SCV00000. A table is an identifier list when at least
  // 80% of its non-empty, non-"0" strings match one of these shapes.
  const ID_PATTERNS = [/^[A-Z]{2,6}\d*_\d+(?:_\d+)?$/, /^[A-Z]{2,6}\d+$/];

  function isIdentifier(text) {
    return ID_PATTERNS.some(pattern => pattern.test(text));
  }

  function isIdList(table) {
    let nonEmpty = 0, ids = 0;
    for (const text of table.strings) {
      if (!text || text === "0") continue; // placeholders inside identifier lists
      nonEmpty++;
      if (isIdentifier(text)) ids++;
    }
    return nonEmpty > 0 && ids / nonEmpty >= 0.8;
  }

  // Row text that carries no dialogue: empty or a bare number ("0" fills many
  // empty slots). Used to filter viewer rows; the strings stay in the metadata.
  function isPlaceholder(text) {
    const trimmed = text.trim();
    return trimmed.length === 0 || /^\d+$/.test(trimmed);
  }

  function languageEvidence(table) {
    const votes = {};
    for (const text of table.strings) {
      const label = classify(text);
      votes[label] = (votes[label] || 0) + 1;
    }
    return votes;
  }

  // Consecutive equal-count tables form runs. Runs whose length is a multiple
  // of five are split into five-language message sets; other runs stay whole.
  function languageGroups(tables) {
    const groups = [];
    for (let i = 0; i < tables.length;) {
      let j = i + 1;
      while (j < tables.length && tables[j].entry.index === tables[j - 1].entry.index + 1 && tables[j].count === tables[i].count) j++;
      const run = tables.slice(i, j);
      if (run.length > GROUP_SIZE && run.length % GROUP_SIZE === 0) {
        for (let k = 0; k < run.length; k += GROUP_SIZE) groups.push(run.slice(k, k + GROUP_SIZE));
      } else {
        groups.push(run);
      }
      i = j;
    }
    return groups;
  }

  // Wraps a File or Blob (browser) or any object with size and slice().arrayBuffer()
  // (Node tests use Blob) as a lazy random-access source. Only requested ranges
  // are ever read, so the 210 MB container never has to fit in memory.
  function openSource(file) {
    if (!file || typeof file.slice !== "function" || typeof file.size !== "number") throw new Error("Expected a File or Blob.");
    let reads = 0;
    let bytesRead = 0;
    return {
      size: file.size,
      get reads() { return reads; },
      get bytesRead() { return bytesRead; },
      async read(offset, length) {
        const end = Math.min(file.size, offset + length);
        if (offset < 0 || end < offset) throw new Error("Read outside the file.");
        reads++;
        bytesRead += end - offset;
        return new Uint8Array(await file.slice(offset, end).arrayBuffer());
      }
    };
  }

  // Opens an ARCH container through a lazy source. Reads the header and index
  // once; resources are read only when requested.
  async function openArchive(source) {
    if (source.size < ARCH_HEADER_SIZE) throw new Error("The ARCH file is too short.");
    const header = await source.read(0, ARCH_HEADER_SIZE);
    if (latin1(header, 0, 4) !== ARCH_MAGIC) throw new Error("Not an ARCH container.");
    const view = dataView(header);
    const version = view.getUint32(4, true);
    if (version !== ARCH_VERSION) throw new Error("Unsupported ARCH version " + version + ".");
    const count = view.getUint32(COUNT_OFFSET, true);
    const indexOffset = view.getUint32(INDEX_OFFSET_OFFSET, true);
    if (count > MAX_ENTRIES) throw new Error("The ARCH index is too large.");
    if (indexOffset < ARCH_HEADER_SIZE) throw new Error("The ARCH index overlaps the header.");
    if (indexOffset + count * INDEX_ENTRY_SIZE !== source.size) {
      throw new Error("The ARCH index does not end at the file end. The file may be truncated or a different version.");
    }
    const index = await source.read(indexOffset, count * INDEX_ENTRY_SIZE);
    const indexView = dataView(index);
    const entries = [];
    for (let i = 0; i < count; i++) {
      const at = i * INDEX_ENTRY_SIZE;
      const size = readU64(indexView, at + 16);
      const offset = readU64(indexView, at + 24);
      if (!Number.isSafeInteger(size) || !Number.isSafeInteger(offset)) throw new Error("Entry " + i + " has an unsafe size or offset.");
      if (offset < ARCH_HEADER_SIZE || offset + size > indexOffset) throw new Error("Entry " + i + " points outside the payload area.");
      entries.push({ index: i, size, offset });
    }
    return {
      version, count, indexOffset, entries, size: source.size,
      async readEntry(entry) {
        if (!entry || entry.offset + entry.size > indexOffset) throw new Error("Entry points outside the payload area.");
        return source.read(entry.offset, entry.size);
      }
    };
  }

  // ---- Source nameplate resolution (issue #162) --------------------------
  // The 24-byte TEV/BT dialogue rows in group 20077-20081 carry the in-game
  // name box as a u16 slot: record word 3, low half. The slot indexes the
  // aligned five-language name tables 21247-21251 (751 slots each). This is
  // the literal SOURCE NAMEPLATE - the label the game draws in its name box -
  // and NOT the canonical audible speaker. A nameplate may be a collective
  // (crowd, soldiers) or punctuation (???); such labels are valid source text
  // and are shown verbatim. The profile is the verified PC layout for
  // container 170b1e1e.bin. Every constant is validated against the loaded
  // tables; on any mismatch the channel is unavailable and callers show no
  // name rather than guessing. Slot 0 is an empty name row shared by many TEV
  // lines, so "no name box" and "name entry 0" cannot be told apart: it stays
  // ambiguous and never resolves to a label.
  const NAMEPLATE_PROFILE = Object.freeze({
    schema: "eigetsu-nameplate-profile/1",
    id: "fsr-pc-170b1e1e-20261230",
    dialogueStart: 20077,
    languageCount: 5,
    dialogueRecordSize: 24,
    dialogueWordCount: 6,
    eventWord: 2,
    nameplateWord: 3,
    slotMask: 0xffff,
    nameTableStart: 21247,
    nameTableSlots: 751,
    nameTableRecordSize: 4,
    ambiguousSlots: Object.freeze([0]),
    evidence: Object.freeze([
      "dialogue-group-20077-20081-r24",
      "word2-kt-name-hash",
      "word3-low16-name-table-slot",
      "name-tables-21247-21251-751-slots",
      "five-language-slot-alignment"
    ])
  });

  const NAMEPLATE_CODES = Object.freeze({
    OK: "ok",
    AMBIGUOUS_SLOT: "ambiguous-slot",
    OUT_OF_RANGE: "out-of-range",
    SLOT_CONFLICT: "slot-conflict",
    BAD_WORD: "bad-word"
  });

  function tableByIndex(tables, index) {
    for (const table of tables) {
      if (table && table.entry && table.entry.index === index) return table;
    }
    return null;
  }

  // Validates the five aligned localized name tables. A missing or malformed
  // table fails the whole channel closed rather than returning partial names.
  function findNameTables(tables, profile) {
    profile = profile || NAMEPLATE_PROFILE;
    const columns = [];
    const tableIndices = [];
    for (let language = 0; language < profile.languageCount; language++) {
      const index = profile.nameTableStart + language;
      const table = tableByIndex(tables, index);
      if (!table) return { ok: false, reason: "name-table-missing", index };
      if (table.count !== profile.nameTableSlots || table.strings.length !== profile.nameTableSlots) {
        return { ok: false, reason: "name-table-slot-count", index, count: table.count, strings: table.strings.length };
      }
      if (profile.nameTableRecordSize && table.recordSize !== profile.nameTableRecordSize) {
        return { ok: false, reason: "name-table-record-size", index, recordSize: table.recordSize };
      }
      columns.push(table);
      tableIndices.push(index);
    }
    return {
      ok: true,
      start: profile.nameTableStart,
      slots: profile.nameTableSlots,
      tableIndices,
      columns,
      strings: columns.map(table => table.strings)
    };
  }

  // Validates the five parallel dialogue tables (same row count and 24-byte
  // layout) and confirms the event/nameplate words are data, not the pointer.
  function findDialogueTables(tables, profile) {
    profile = profile || NAMEPLATE_PROFILE;
    const columns = [];
    const tableIndices = [];
    let count = null;
    for (let language = 0; language < profile.languageCount; language++) {
      const index = profile.dialogueStart + language;
      const table = tableByIndex(tables, index);
      if (!table) return { ok: false, reason: "dialogue-table-missing", index };
      if (table.recordSize !== profile.dialogueRecordSize || table.wordCount !== profile.dialogueWordCount) {
        return { ok: false, reason: "dialogue-layout", index, recordSize: table.recordSize, wordCount: table.wordCount };
      }
      if (table.pointerWords.includes(profile.eventWord) || table.pointerWords.includes(profile.nameplateWord)) {
        return { ok: false, reason: "field-word-is-pointer", index };
      }
      if (count === null) count = table.count;
      else if (table.count !== count) return { ok: false, reason: "dialogue-count-mismatch", index, count: table.count, expected: count };
      columns.push(table);
      tableIndices.push(index);
    }
    return { ok: true, start: profile.dialogueStart, count, tableIndices, columns };
  }

  function nameplateEventFamily(id) {
    if (!id) return null;
    const match = /^([A-Za-z]+)/.exec(id);
    return match ? match[1] : null;
  }

  // Structural resolution for one raw dialogue row. The slot is read from
  // every language copy: a disagreement is a collision and fails closed.
  function nameplateRowState(dialogue, nameTables, row, events, profile) {
    profile = profile || NAMEPLATE_PROFILE;
    const anchor = dialogue.columns[0];
    const record = anchor.records[row];
    if (!record || record.length <= profile.nameplateWord) {
      return { code: NAMEPLATE_CODES.BAD_WORD, slot: null, word3: null, event: null, family: null };
    }
    const word3 = record[profile.nameplateWord] >>> 0;
    const slot = word3 & profile.slotMask;
    let conflict = false;
    for (let language = 1; language < dialogue.columns.length; language++) {
      const other = dialogue.columns[language].records[row];
      if (!other || (other[profile.nameplateWord] & profile.slotMask) !== slot) { conflict = true; break; }
    }
    const eventHash = record[profile.eventWord] >>> 0;
    const event = events && typeof events.get === "function" ? (events.get(eventHash) || null) : null;
    let code = NAMEPLATE_CODES.OK;
    if (conflict) code = NAMEPLATE_CODES.SLOT_CONFLICT;
    else if (slot < 0 || slot >= nameTables.slots) code = NAMEPLATE_CODES.OUT_OF_RANGE;
    else if (profile.ambiguousSlots.includes(slot)) code = NAMEPLATE_CODES.AMBIGUOUS_SLOT;
    return { code, slot, word3, event, family: nameplateEventFamily(event) };
  }

  function publicNameTable(nameTables, profile) {
    return {
      profileId: profile.id,
      start: nameTables.start,
      slots: nameTables.slots,
      tableIndices: nameTables.tableIndices.slice(),
      languages: LANGUAGES.slice(0, profile.languageCount),
      strings: nameTables.strings
    };
  }

  // One call for the worker/CLI. events is the same hash -> identifier map
  // used for event attachment and may be null. Returns a serializable table
  // bundle plus a state array indexed by RAW dialogue row.
  function prepareNameplates(tables, events, profile) {
    profile = profile || NAMEPLATE_PROFILE;
    const nameTables = findNameTables(tables, profile);
    if (!nameTables.ok) {
      return {
        available: false, reason: nameTables.reason, atIndex: nameTables.index || null,
        profileId: profile.id, groupStart: profile.dialogueStart,
        table: null, rows: null, stats: null, evidence: profile.evidence.slice()
      };
    }
    const dialogue = findDialogueTables(tables, profile);
    if (!dialogue.ok) {
      return {
        available: false, reason: dialogue.reason, atIndex: dialogue.index || null,
        profileId: profile.id, groupStart: profile.dialogueStart,
        table: publicNameTable(nameTables, profile), rows: null, stats: null, evidence: profile.evidence.slice()
      };
    }
    const rows = new Array(dialogue.count);
    const stats = {
      rows: dialogue.count, ok: 0, ambiguous: 0, outOfRange: 0, conflict: 0, badWord: 0,
      withEvent: 0, populatedEnglish: 0
    };
    for (let i = 0; i < dialogue.count; i++) {
      const state = nameplateRowState(dialogue, nameTables, i, events, profile);
      rows[i] = state;
      if (state.event) stats.withEvent++;
      if (state.code === NAMEPLATE_CODES.OK) {
        stats.ok++;
        const english = nameTables.strings[1] && nameTables.strings[1][state.slot];
        if (english && english.trim()) stats.populatedEnglish++;
      } else if (state.code === NAMEPLATE_CODES.AMBIGUOUS_SLOT) stats.ambiguous++;
      else if (state.code === NAMEPLATE_CODES.OUT_OF_RANGE) stats.outOfRange++;
      else if (state.code === NAMEPLATE_CODES.SLOT_CONFLICT) stats.conflict++;
      else stats.badWord++;
    }
    return {
      available: true, reason: null, profileId: profile.id,
      evidence: profile.evidence.slice(),
      groupStart: profile.dialogueStart,
      table: publicNameTable(nameTables, profile),
      rows, stats
    };
  }

  // Localized source label for one prepared row state. Returns an empty
  // string whenever the label must not be shown (failed state, missing column
  // or an empty localized name).
  function nameplateLabel(table, rowState, languageIndex) {
    if (!table || !rowState || rowState.code !== NAMEPLATE_CODES.OK) return "";
    const language = Number.isInteger(languageIndex) ? languageIndex : 1;
    const column = table.strings && table.strings[language];
    if (!column) return "";
    const label = column[rowState.slot];
    return typeof label === "string" && label.trim() ? label : "";
  }

  return {
    ARCH_MAGIC, ARCH_HEADER_SIZE, HEADER_SIZE, GROUP_SIZE, LANGUAGES,
    toBytes, parseArch, parseResource, parseTable, tableEntries,
    classify, languageEvidence, languageGroups, openSource, openArchive, ktHash,
    isIdentifier, isIdList, isPlaceholder,
    NAMEPLATE_PROFILE, NAMEPLATE_CODES,
    findNameTables, findDialogueTables, prepareNameplates, nameplateRowState, nameplateLabel,
    nameplateEventFamily
  };
});
