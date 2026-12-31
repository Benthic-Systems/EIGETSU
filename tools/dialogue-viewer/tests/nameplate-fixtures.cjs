/* Synthetic fixtures for issue #162 nameplate labels.

   Every string here is independently authored test data ("NP ..." tokens and
   synthetic dialogue). No game dialogue or game nameplate text is embedded.
   The archive builder reproduces the VERIFIED structural layout (24-byte
   dialogue rows at 20077-20081; 751-slot name tables at 21247-21251) so the
   real default profile and the real worker path are exercised, while all
   content stays fictional. */
"use strict";

const { ktHash } = require("../../dialogue-viewer/arch-core.js");

const LANGS = ["ja", "en", "ko", "zh-Hans", "zh-Hant"];

// Builds one text-table resource exactly like the core parser expects.
// words[i][w] supplies data words; the pointer word is computed automatically.
function tableResource({ strings, recordSize, pointerWord = 0, words = null }) {
  const count = strings.length;
  const encoded = strings.map(text => Buffer.from(text, "utf8"));
  const stringBytes = encoded.reduce((total, buf) => total + buf.length + 1, 0);
  const tableBytes = count * recordSize;
  const header = Buffer.alloc(16);
  header.writeUInt32LE(count, 0);
  header.writeUInt32LE(stringBytes, 4);
  const records = Buffer.alloc(tableBytes);
  const starts = [];
  let at = 16 + tableBytes;
  for (const buf of encoded) { starts.push(at); at += buf.length + 1; }
  const wordCount = recordSize / 4;
  for (let i = 0; i < count; i++) {
    for (let w = 0; w < wordCount; w++) {
      let value;
      if (w === pointerWord) value = starts[i] - (16 + i * recordSize + w * 4);
      else if (words && words[i] && words[i][w] !== undefined) value = words[i][w] >>> 0;
      else value = 0;
      records.writeUInt32LE(value >>> 0, i * recordSize + w * 4);
    }
  }
  const area = Buffer.concat(encoded.map(buf => Buffer.concat([buf, Buffer.from([0])])));
  return Buffer.concat([header, records, area]);
}

// Sparse ARCH container: entries may sit at arbitrary indices; missing indices
// are zero-size filler entries. Mirrors the test helper in arch-core.test.cjs.
function archContainer(entries) {
  const maxIndex = entries.reduce((max, entry) => Math.max(max, entry.index), -1);
  const count = maxIndex + 1;
  const headerSize = 0x20;
  const payload = Buffer.concat(entries.map(entry => entry.bytes));
  const indexOffset = headerSize + payload.length;
  const header = Buffer.alloc(headerSize);
  header.write("ARCH", 0, "latin1");
  header.writeUInt32LE(1, 4);
  header.writeUInt32LE(count, 0x14);
  header.writeUInt32LE(indexOffset, 0x18);
  const index = Buffer.alloc(count * 32);
  const byIndex = new Map(entries.map(entry => [entry.index, entry.bytes]));
  let offset = headerSize;
  for (let i = 0; i < count; i++) {
    const at = i * 32;
    const bytes = byIndex.get(i);
    index.writeBigUInt64LE(BigInt(i + 1), at);
    if (bytes) {
      index.writeBigUInt64LE(BigInt(bytes.length), at + 16);
      index.writeBigUInt64LE(BigInt(offset), at + 24);
      offset += bytes.length;
    } else {
      index.writeBigUInt64LE(0n, at + 16);
      index.writeBigUInt64LE(BigInt(headerSize), at + 24);
    }
  }
  return Buffer.concat([header, payload, index]);
}

// Five localized name columns for the slots the synthetic dialogue uses.
// Slot 0 stays empty (the ambiguous real-world case). Every populated value
// carries the NP prefix so a test can prove no real label leaked in.
function syntheticNameColumns(slots = 751) {
  const columns = LANGS.map(() => new Array(slots).fill(""));
  const setSlot = (slot, parts) => { parts.forEach((text, language) => { columns[language][slot] = text; }); };
  setSlot(1, ["NP JA One", "NP EN One", "NP KO One", "NP HS One", "NP HT One"]);
  setSlot(10, ["NP JA Ten", "NP EN Ten", "NP KO Ten", "NP HS Ten", "NP HT Ten"]);
  setSlot(50, ["NP JA Crowd", "NP EN Crowd", "NP KO Crowd", "NP HS Crowd", "NP HT Crowd"]);
  // A second slot carrying the same English collective label: duplicate display
  // names across slots are normal and must not be treated as a collision.
  setSlot(51, ["NP JA Towns", "NP EN Crowd", "NP KO Towns", "NP HS Towns", "NP HT Towns"]);
  setSlot(260, ["NP JA Guide", "NP EN Guide", "NP KO Guide", "NP HS Guide", "NP HT Guide"]);
  setSlot(261, ["NP JA Elder", "NP EN Elder", "NP KO Elder", "NP HS Elder", "NP HT Elder"]);
  return columns;
}

// The synthetic TEV dialogue rows. slot 0 is ambiguous; 999 is out of range.
const DIALOGUE_ROWS = [
  { event: "TEV00_00_000", slot: 260, high: 0x005b },
  { event: "TEV00_00_001", slot: 261, high: 0x0060 },
  { event: "TEV00_01_000", slot: 1, high: 0x0001 },
  { event: "TEV00_01_001", slot: 10, high: 0x0079 },
  { event: "TEV00_01_002", slot: 50, high: 0x0002 },
  { event: "TEV00_01_003", slot: 0, high: 0x0000 },
  { event: "TEV00_01_004", slot: 999, high: 0x0003 }
];

const DIALOGUE_START = 20077;
const NAME_START = 21247;
const NAME_SLOTS = 751;
const ID_LIST_INDEX = 22458;

// Builds the full sparse archive at the verified indices. Options:
//   conflictRow: index of a dialogue row whose Korean slot disagrees.
//   nameSlots:   override the name-table slot count (negative tests).
//   omitName:    do not include the name tables.
//   omitDialogue:do not include the dialogue tables.
function buildNameplateArchive(options = {}) {
  const nameColumns = syntheticNameColumns(options.nameSlots || NAME_SLOTS);
  const entries = [];

  if (!options.omitName) {
    for (let language = 0; language < 5; language++) {
      const strings = nameColumns[language];
      entries.push({ index: NAME_START + language, bytes: tableResource({ strings, recordSize: 4, pointerWord: 0 }) });
    }
  }

  if (!options.omitDialogue) {
    for (let language = 0; language < 5; language++) {
      const strings = DIALOGUE_ROWS.map((row, i) =>
        "NP " + LANGS[language].toUpperCase() + " synthetic line " + i + " " + row.event);
      const words = DIALOGUE_ROWS.map((row, i) => {
        let slot = row.slot;
        if (options.conflictRow === i && language === 2) slot = row.slot === 1 ? 2 : row.slot + 1;
        return { 2: ktHash(row.event), 3: ((row.high & 0xffff) << 16) | (slot & 0xffff) };
      });
      entries.push({
        index: DIALOGUE_START + language,
        bytes: tableResource({ strings, recordSize: 24, pointerWord: 1, words })
      });
    }
  }

  // Identifier list so word2 resolves to a TEV event id in the worker.
  const ids = DIALOGUE_ROWS.map(row => row.event);
  entries.push({ index: ID_LIST_INDEX, bytes: tableResource({ strings: ids, recordSize: 4, pointerWord: 0 }) });

  entries.sort((a, b) => a.index - b.index);
  const bytes = archContainer(entries);
  return {
    bytes,
    model: {
      dialogueStart: DIALOGUE_START, nameStart: NAME_START, nameSlots: NAME_SLOTS,
      idListIndex: ID_LIST_INDEX, rows: DIALOGUE_ROWS, nameColumns
    }
  };
}

module.exports = {
  LANGS, tableResource, archContainer, syntheticNameColumns,
  buildNameplateArchive, DIALOGUE_ROWS, DIALOGUE_START, NAME_START, NAME_SLOTS, ID_LIST_INDEX
};
