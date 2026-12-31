// Issue #162: evidence-backed source nameplate resolution. All fixtures are
// synthetic (see nameplate-fixtures.cjs); no game dialogue or names are used.
"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Arch = require("../arch-core.js");
const F = require("./nameplate-fixtures.cjs");

function parsedArchive(options) {
  const { bytes, model } = F.buildNameplateArchive(options);
  const parsed = Arch.parseArch(bytes);
  const tables = Arch.tableEntries(parsed);
  const events = new Map();
  for (const table of tables) {
    for (const text of table.strings) {
      if (!Arch.isIdentifier(text)) continue;
      const hash = Arch.ktHash(text);
      if (!events.has(hash)) events.set(hash, text);
    }
  }
  return { tables, events, model };
}

test("profile records the verified PC layout constants", () => {
  const p = Arch.NAMEPLATE_PROFILE;
  assert.equal(p.dialogueStart, 20077);
  assert.equal(p.nameTableStart, 21247);
  assert.equal(p.nameTableSlots, 751);
  assert.equal(p.dialogueRecordSize, 24);
  assert.equal(p.eventWord, 2);
  assert.equal(p.nameplateWord, 3);
  assert.deepEqual([...p.ambiguousSlots], [0]);
  assert.ok(p.evidence.length >= 4);
});

test("nameplate resolves the verified slot path with provenance and language columns", () => {
  const { tables, events } = parsedArchive();
  const np = Arch.prepareNameplates(tables, events);
  assert.equal(np.available, true);
  assert.equal(np.reason, null);
  assert.equal(np.groupStart, 20077);
  assert.deepEqual(np.table.tableIndices, [21247, 21248, 21249, 21250, 21251]);
  assert.equal(np.table.slots, 751);
  assert.deepEqual(np.table.languages, ["ja", "en", "ko", "zh-Hans", "zh-Hant"]);
  assert.equal(np.stats.rows, 7);
  assert.equal(np.stats.ok, 5);
  assert.equal(np.stats.ambiguous, 1);
  assert.equal(np.stats.outOfRange, 1);
  assert.equal(np.stats.conflict, 0);
  assert.equal(np.stats.withEvent, 7);

  // TEV00_00_000 -> slot 260, TEV00_01_000 -> slot 1 (the verified values).
  assert.equal(np.rows[0].slot, 260);
  assert.equal(np.rows[0].event, "TEV00_00_000");
  assert.equal(np.rows[0].family, "TEV");
  assert.equal(np.rows[2].slot, 1);
  assert.equal(np.rows[3].slot, 10);

  // Language change reads the aligned localized column for the same slot.
  assert.equal(Arch.nameplateLabel(np.table, np.rows[0], 1), "NP EN Guide");
  assert.equal(Arch.nameplateLabel(np.table, np.rows[0], 0), "NP JA Guide");
  assert.equal(Arch.nameplateLabel(np.table, np.rows[2], 2), "NP KO One");
  assert.equal(Arch.nameplateLabel(np.table, np.rows[2], 3), "NP HS One");
  assert.equal(Arch.nameplateLabel(np.table, np.rows[2], 4), "NP HT One");
});

test("generic collective and duplicate display names are valid nameplates", () => {
  const { tables, events } = parsedArchive();
  const np = Arch.prepareNameplates(tables, events);
  // Row 4 uses slot 50, a collective label.
  assert.equal(np.rows[4].code, "ok");
  assert.equal(Arch.nameplateLabel(np.table, np.rows[4], 1), "NP EN Crowd");
  // Slot 51 carries the same English text as slot 50; the slot stays authoritative.
  assert.equal(np.table.strings[1][51], "NP EN Crowd");
  assert.notEqual(np.table.strings[0][51], np.table.strings[0][50]);
});

test("ambiguous slot 0 and out-of-range slots fail closed with no label", () => {
  const { tables, events } = parsedArchive();
  const np = Arch.prepareNameplates(tables, events);
  assert.equal(np.rows[5].code, Arch.NAMEPLATE_CODES.AMBIGUOUS_SLOT);
  assert.equal(np.rows[5].slot, 0);
  assert.equal(Arch.nameplateLabel(np.table, np.rows[5], 1), "");
  assert.equal(np.rows[6].code, Arch.NAMEPLATE_CODES.OUT_OF_RANGE);
  assert.equal(np.rows[6].slot, 999);
  assert.equal(Arch.nameplateLabel(np.table, np.rows[6], 1), "");
});

test("a cross-language slot disagreement is a collision and fails closed", () => {
  const { tables, events } = parsedArchive({ conflictRow: 0 });
  const np = Arch.prepareNameplates(tables, events);
  assert.equal(np.rows[0].code, Arch.NAMEPLATE_CODES.SLOT_CONFLICT);
  assert.equal(Arch.nameplateLabel(np.table, np.rows[0], 1), "");
  // Other rows are unaffected.
  assert.equal(np.rows[1].code, "ok");
});

test("missing name tables make the whole channel unavailable", () => {
  const { tables, events } = parsedArchive({ omitName: true });
  const np = Arch.prepareNameplates(tables, events);
  assert.equal(np.available, false);
  assert.match(np.reason, /name-table/);
  assert.equal(np.table, null);
  assert.equal(np.rows, null);
});

test("missing dialogue tables make the channel unavailable but keep names", () => {
  const { tables, events } = parsedArchive({ omitDialogue: true });
  const np = Arch.prepareNameplates(tables, events);
  assert.equal(np.available, false);
  assert.match(np.reason, /dialogue-table/);
  assert.ok(np.table, "name bundle is still returned for diagnostics");
  assert.equal(np.rows, null);
});

// ---- Structural validation with a small custom profile -------------------

const SMALL = {
  ...Arch.NAMEPLATE_PROFILE,
  id: "synthetic-small",
  dialogueStart: 100,
  nameTableStart: 200,
  languageCount: 2,
  nameTableSlots: 4,
  nameTableRecordSize: 4,
  dialogueRecordSize: 24,
  dialogueWordCount: 6,
  ambiguousSlots: [0]
};

function parsedTable(strings, recordSize, pointerWord, words, index) {
  const bytes = F.tableResource({ strings, recordSize, pointerWord, words });
  return Arch.parseResource(bytes, { index });
}

function smallTables({ nameCount = 4, nameRecordSize = 4, dialogueRecordSize = 24 } = {}) {
  const nameJA = parsedTable(["", "JA One", "JA Two", "JA Crowd"].slice(0, nameCount), nameRecordSize, 0, null, 200);
  const nameEN = parsedTable(["", "EN One", "EN Two", "EN Crowd"].slice(0, nameCount), nameRecordSize, 0, null, 201);
  const dialogueWords = [
    { 2: 0x11111111, 3: (0x1234 << 16) | 1 },
    { 2: 0x22222222, 3: 0 }
  ];
  const dialogueJA = parsedTable(["d0", "d1"], dialogueRecordSize, 1, dialogueWords, 100);
  const dialogueEN = parsedTable(["e0", "e1"], dialogueRecordSize, 1, dialogueWords, 101);
  return [nameJA, nameEN, dialogueJA, dialogueEN];
}

test("a custom profile resolves small synthetic tables", () => {
  const tables = smallTables();
  const np = Arch.prepareNameplates(tables, null, SMALL);
  assert.equal(np.available, true, np.reason);
  assert.equal(np.rows[0].slot, 1);
  assert.equal(Arch.nameplateLabel(np.table, np.rows[0], 0), "JA One");
  assert.equal(Arch.nameplateLabel(np.table, np.rows[0], 1), "EN One");
  assert.equal(np.rows[1].code, "ambiguous-slot");
});

test("name table slot-count mismatch fails closed", () => {
  const tables = smallTables({ nameCount: 3 });
  const np = Arch.prepareNameplates(tables, null, SMALL);
  assert.equal(np.available, false);
  assert.equal(np.reason, "name-table-slot-count");
});

test("name table record-size mismatch fails closed", () => {
  const tables = smallTables({ nameRecordSize: 8 });
  const np = Arch.prepareNameplates(tables, null, SMALL);
  assert.equal(np.available, false);
  assert.equal(np.reason, "name-table-record-size");
});

test("dialogue record-size mismatch fails closed", () => {
  const tables = smallTables({ dialogueRecordSize: 20 });
  const np = Arch.prepareNameplates(tables, null, SMALL);
  assert.equal(np.available, false);
  assert.equal(np.reason, "dialogue-layout");
});

test("nameplateLabel is empty for missing table, bad state or empty column", () => {
  assert.equal(Arch.nameplateLabel(null, { code: "ok", slot: 1 }, 1), "");
  assert.equal(Arch.nameplateLabel({ strings: [[]] }, { code: "ambiguous-slot", slot: 0 }, 0), "");
  assert.equal(Arch.nameplateLabel({ strings: [["", ""]] }, { code: "ok", slot: 0 }, 0), "");
  assert.equal(Arch.nameplateLabel({ strings: [["x"]] }, { code: "ok", slot: 9 }, 0), "");
});

test("synthetic fixture contains no un-prefixed nameplate values", () => {
  const columns = F.syntheticNameColumns();
  for (const column of columns) {
    for (const value of column) {
      if (value) assert.match(value, /^NP [A-Za-z0-9 ]+$/, "fixture label must be synthetic: " + value);
    }
  }
  const source = fs.readFileSync(path.join(__dirname, "nameplate-fixtures.cjs"), "utf8");
  assert.match(source, /No game dialogue or game nameplate text/);
});
