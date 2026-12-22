const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");
const arch = require("../importers/fatesr/arch.cjs");

// Builds a synthetic text resource. The strings are invented for the tests and
// contain no game dialogue. Every record gets a self-relative pointer at
// pointerWord; other words come from fill or are zero.
function resource(strings, recordSize, pointerWord = 0, fill = null) {
  const count = strings.length;
  const stringArea = Buffer.from(strings.map(text => text + "\0").join(""), "utf8");
  const tableBytes = count * recordSize;
  const header = Buffer.alloc(16);
  header.writeUInt32LE(count, 0);
  header.writeUInt32LE(stringArea.length, 4);
  const records = Buffer.alloc(tableBytes);
  const starts = [];
  let at = 16 + tableBytes;
  for (const text of strings) { starts.push(at); at += Buffer.byteLength(text, "utf8") + 1; }
  const words = recordSize / 4;
  for (let i = 0; i < count; i++) {
    for (let w = 0; w < words; w++) {
      const value = w === pointerWord ? starts[i] - (16 + i * recordSize + w * 4) : fill ? fill(w, i) : 0;
      records.writeUInt32LE(value >>> 0, i * recordSize + w * 4);
    }
  }
  return Buffer.concat([header, records, stringArea]);
}

function container(payloads, names = payloads.map((_, i) => i + 1)) {
  const header = Buffer.alloc(0x20);
  header.write("ARCH", 0, "latin1");
  header.writeUInt32LE(1, 4);
  header.writeUInt32LE(0x20, 8);
  header.writeUInt32LE(0x20, 0x10);
  const blobs = payloads.map(payload => Buffer.from(payload));
  const dataSize = blobs.reduce((total, blob) => total + blob.length, 0);
  const indexOffset = 0x20 + dataSize;
  header.writeUInt32LE(payloads.length, 0x14);
  header.writeUInt32LE(indexOffset, 0x18);
  const index = Buffer.alloc(payloads.length * 32);
  let offset = 0x20;
  blobs.forEach((blob, i) => {
    const at = i * 32;
    index.writeBigUInt64LE(BigInt(names[i]), at);
    index.writeBigUInt64LE(BigInt(blob.length), at + 16);
    index.writeBigUInt64LE(BigInt(offset), at + 24);
    offset += blob.length;
  });
  return Buffer.concat([header, ...blobs, index]);
}

const JA = ["台詞^50 一つ", "二つ目の台詞", "<wait>三つ目"];
const EN = ["Line one^50", "Second line", "<wait>Third line"];
const KO = ["대사 하나", "두 번째 대사", "세 번째 대사"];
const ZH = ["第一行", "第二行", "第三行"];

test("parses the ARCH header and bounds-checks the index", () => {
  const parsed = arch.parseArch(container([resource(JA, 4)]));
  assert.equal(parsed.version, 1);
  assert.equal(parsed.count, 1);
  assert.equal(parsed.entries[0].offset, 0x20);

  assert.throws(() => arch.parseArch(Buffer.alloc(8)), /too short/);
  const badMagic = container([resource(JA, 4)]); badMagic.write("NOPE", 0, "latin1");
  assert.throws(() => arch.parseArch(badMagic), /Not an ARCH/);
  const badVersion = container([resource(JA, 4)]); badVersion.writeUInt32LE(9, 4);
  assert.throws(() => arch.parseArch(badVersion), /Unsupported ARCH version/);
  const good = container([resource(JA, 4)]);
  assert.throws(() => arch.parseArch(good.subarray(0, good.length - 4)), /does not end at the file end/);
});

test("parses a 4-byte-record table and detects the self-relative pointer", () => {
  const parsed = arch.parseArch(container([resource(JA, 4, 0)]));
  const table = arch.parseTable(parsed.bytes, parsed.entries[0]);
  assert.equal(table.count, 3);
  assert.equal(table.recordSize, 4);
  assert.equal(table.wordCount, 1);
  assert.deepEqual(table.pointerWords, [0]);
  assert.deepEqual(table.strings, JA);
  assert.deepEqual(table.records.map(words => words[0]), JA.map((_, i) => table.starts[i] - (16 + i * 4)));
});

test("parses 20-byte records, keeps every word and preserves tags verbatim", () => {
  const fill = (w, i) => (w === 1 ? 1000 + i : w === 2 ? 7 : w === 3 ? 900 + i : i + 1);
  const parsed = arch.parseArch(container([resource(EN, 20, 0, fill)]));
  const table = arch.parseTable(parsed.bytes, parsed.entries[0]);
  assert.equal(table.recordSize, 20);
  assert.equal(table.wordCount, 5);
  assert.deepEqual(table.pointerWords, [0]);
  assert.deepEqual(table.strings, EN);
  assert.equal(table.records[1][1], 1001);
  assert.equal(table.records[1][2], 7);
  assert.equal(table.records[2][3], 902);
  assert.equal(table.records[2][4], 3);
  assert.match(table.strings[0], /\^50$/);
  assert.match(table.strings[2], /^<wait>/);
});

test("finds the pointer at word 1 in a 24-byte record", () => {
  const fill = (w, i) => (w === 0 ? 5000 + i : w === 2 ? 60 + i : 0);
  const parsed = arch.parseArch(container([resource(KO, 24, 1, fill)]));
  const table = arch.parseTable(parsed.bytes, parsed.entries[0]);
  assert.equal(table.recordSize, 24);
  assert.deepEqual(table.pointerWords, [1]);
  assert.equal(table.records[2][0], 5002);
  assert.deepEqual(table.strings, KO);
});

test("rejects resources that do not match the verified layout", () => {
  const good = resource(JA, 4);
  const parsed = arch.parseArch(container([good]));
  assert.ok(arch.parseTable(parsed.bytes, parsed.entries[0]));
  // Declared count larger than the stored strings.
  const wrongCount = Buffer.from(good); wrongCount.writeUInt32LE(4, 0);
  const parsedWrong = arch.parseArch(container([wrongCount]));
  assert.equal(arch.parseTable(parsedWrong.bytes, parsedWrong.entries[0]), null);
  // Record size not a multiple of 4: 2 records of 6 bytes.
  const header = Buffer.alloc(16); header.writeUInt32LE(2, 0); header.writeUInt32LE(6, 4);
  const odd = Buffer.concat([header, Buffer.alloc(12), Buffer.from("ab\0cd\0")]);
  const parsedOdd = arch.parseArch(container([odd]));
  assert.equal(arch.parseTable(parsedOdd.bytes, parsedOdd.entries[0]), null);
});

test("classifies text by script", () => {
  assert.equal(arch.classify("台詞です"), "ja");
  assert.equal(arch.classify("대사입니다"), "ko");
  assert.equal(arch.classify("漢字"), "cjk");
  assert.equal(arch.classify("English line"), "en");
  assert.equal(arch.classify("mixed 台詞"), "mixed");
  assert.equal(arch.classify(""), "empty");
});

test("groups consecutive equal-count tables and splits ten-member runs", () => {
  const payloads = [];
  for (let i = 0; i < 10; i++) payloads.push(resource(["line " + i], 4));
  payloads.push(resource(["other", "table"], 4));
  const parsed = arch.parseArch(container(payloads));
  const groups = arch.languageGroups(arch.tableEntries(parsed));
  assert.equal(groups.length, 3);
  assert.equal(groups[0].length, 5);
  assert.equal(groups[1].length, 5);
  assert.equal(groups[2].length, 1);
});

test("the CLI writes a collection, lossless metadata and a coverage report", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fatesr-arch-"));
  try {
    const fill = (w, i) => (w === 1 ? 4000 + i : w === 2 ? 11 : 0);
    const payloads = [resource(JA, 20, 0, fill), resource(EN, 20, 0, fill), resource(KO, 20, 0, fill), resource(ZH, 20, 0, fill), resource(ZH, 20, 0, fill)];
    const input = path.join(dir, "text.bin");
    fs.writeFileSync(input, container(payloads));
    const out = path.join(dir, "collection.json");
    const report = path.join(dir, "report.json");
    const cli = path.resolve(__dirname, "..", "importers", "fatesr", "import.cjs");
    execFileSync(process.execPath, [cli, "--arch", input, "--out", out, "--report", report], { stdio: "pipe" });
    const collection = JSON.parse(fs.readFileSync(out, "utf8"));
    assert.equal(collection.sample, false);
    assert.deepEqual(collection.entries.map(entry => [entry.ja, entry.en]), JA.map((text, i) => [text, EN[i]]));
    assert.deepEqual(collection.entries.map(entry => entry.order), [0, 1, 2]);
    assert.equal(new Set(collection.entries.map(entry => entry.id)).size, 3);
    assert.match(collection.entries[0].id, /^fatesr\/text\.bin\/0\/0000$/);
    const meta = fs.readFileSync(path.join(dir, "collection.meta.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
    assert.equal(meta.length, 3);
    assert.equal(meta[0].members.length, 5);
    assert.deepEqual(meta[0].members.map(member => member.language), ["ja", "en", "ko", "zh-Hans", "zh-Hant"]);
    // Lossless: shared + pointer + diff reconstructs every original record word.
    const parsed = arch.parseArch(fs.readFileSync(input));
    const tables = arch.tableEntries(parsed);
    for (let line = 0; line < 3; line++) {
      for (let k = 0; k < 5; k++) {
        const member = meta[line].members[k];
        const words = tables[k].records[line];
        for (let w = 0; w < tables[k].wordCount; w++) {
          const value = w === member.pointerWord ? member.pointer : meta[line].words[w] !== null ? meta[line].words[w] : member.diff[w];
          assert.equal(value, words[w], "line " + line + " member " + k + " word " + w);
        }
      }
    }
    const summary = JSON.parse(fs.readFileSync(report, "utf8"));
    assert.equal(summary.groups.total, 1);
    assert.equal(summary.groups.multiMember, 1);
    assert.equal(summary.collection.entries, 3);
    assert.ok(summary.coverage.verified.length >= 3);
    assert.ok(summary.coverage.unresolved.length >= 2);
    assert.equal(summary.groupDetails[0].metadataAgreeLines, 3);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("attaches TEV event IDs by hash, not by row order", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fatesr-event-"));
  try {
    const events = ["TEV00_00_000", "TEV00_00_001"];
    const eventTable = resource(events, 4);
    // The dialogue deliberately references the events in reverse order.
    const hashes = [arch.ktHash("TEV00_00_001"), arch.ktHash("TEV00_00_000")];
    const dialogue = resource(["one", "two"], 20, 0, (w, i) => (w === 1 ? hashes[i] : 0));
    const payloads = [];
    for (let i = 0; i < 5; i++) payloads.push(dialogue);
    for (let i = 0; i < 5; i++) payloads.push(eventTable);
    const input = path.join(dir, "text.bin");
    fs.writeFileSync(input, container(payloads));
    const out = path.join(dir, "collection.json");
    const cli = path.resolve(__dirname, "..", "importers", "fatesr", "import.cjs");
    execFileSync(process.execPath, [cli, "--arch", input, "--out", out], { stdio: "pipe" });
    const meta = fs.readFileSync(path.join(dir, "collection.meta.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
    assert.equal(meta[0].event, "TEV00_00_001");
    assert.equal(meta[1].event, "TEV00_00_000");
    const report = JSON.parse(fs.readFileSync(path.join(dir, "collection.report.json"), "utf8"));
    assert.equal(report.events.distinctIds, 2);
    assert.ok(report.events.linesWithEvent >= 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("serial identifier lists are excluded but identifier-like text is kept", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fatesr-serial-"));
  try {
    // Placeholder-heavy serial list (the real SCV table is ~36% "0").
    const serials = ["SCV00000", "0", "SCV00001", "0", "SCV00002"];
    const serialTable = resource(serials, 4);
    // Legitimate dialogue that merely resembles identifiers.
    const dialogueText = ["one", "SE123", "two", "three", "four"];
    const dialogue = resource(dialogueText, 20, 0, (w, i) => (w === 1 ? 100 + i : 0));
    const payloads = [];
    for (let i = 0; i < 5; i++) payloads.push(dialogue);
    for (let i = 0; i < 5; i++) payloads.push(serialTable);
    const input = path.join(dir, "text.bin");
    fs.writeFileSync(input, container(payloads));
    const out = path.join(dir, "collection.json");
    const cli = path.resolve(__dirname, "..", "importers", "fatesr", "import.cjs");
    execFileSync(process.execPath, [cli, "--arch", input, "--out", out], { stdio: "pipe" });
    const collection = JSON.parse(fs.readFileSync(out, "utf8"));
    assert.deepEqual(collection.entries.map(entry => entry.ja), dialogueText);
    const report = JSON.parse(fs.readFileSync(path.join(dir, "collection.report.json"), "utf8"));
    assert.equal(report.collection.entries, dialogueText.length);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("bare-number placeholder rows stay in metadata but leave the collection", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fatesr-numeric-"));
  try {
    const dialogue = resource(["one", "0", "two"], 20, 0, (w, i) => (w === 1 ? 100 + i : 0));
    const payloads = [];
    for (let i = 0; i < 5; i++) payloads.push(dialogue);
    const input = path.join(dir, "text.bin");
    fs.writeFileSync(input, container(payloads));
    const out = path.join(dir, "collection.json");
    const cli = path.resolve(__dirname, "..", "importers", "fatesr", "import.cjs");
    execFileSync(process.execPath, [cli, "--arch", input, "--out", out], { stdio: "pipe" });
    const collection = JSON.parse(fs.readFileSync(out, "utf8"));
    assert.deepEqual(collection.entries.map(entry => entry.ja), ["one", "two"]);
    const meta = fs.readFileSync(path.join(dir, "collection.meta.jsonl"), "utf8").trim().split("\n");
    assert.equal(meta.length, 3);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("mixed record sizes keep every metadata word", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fatesr-mixed-"));
  try {
    const fill = (w, i) => w * 100 + i;
    const payloads = [
      resource(["one", "two", "three"], 20, 0, fill), resource(["one", "two", "three"], 24, 0, fill),
      resource(["one", "two", "three"], 12, 0, fill), resource(["one", "two", "three"], 8, 0, fill),
      resource(["one", "two", "three"], 16, 0, fill)
    ];
    const input = path.join(dir, "text.bin");
    fs.writeFileSync(input, container(payloads));
    const out = path.join(dir, "collection.json");
    const meta = path.join(dir, "collection.meta.jsonl");
    const cli = path.resolve(__dirname, "..", "importers", "fatesr", "import.cjs");
    execFileSync(process.execPath, [cli, "--arch", input, "--out", out, "--meta", meta], { stdio: "pipe" });
    const first = JSON.parse(fs.readFileSync(meta, "utf8").trim().split("\n")[0]);
    // The widest member has six words, so all six are serialized.
    assert.equal(first.words.length, 6);
    // The 24-byte member keeps its word 5 instead of losing it to the first member.
    assert.equal(first.members[1].diff["5"], 500);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("--game-dir with an explicit output path is rejected for several archives", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fatesr-multi-"));
  try {
    fs.writeFileSync(path.join(dir, "a.bin"), container([resource(JA, 4)]));
    fs.writeFileSync(path.join(dir, "b.bin"), container([resource(EN, 4)]));
    const out = path.join(dir, "out.json");
    const cli = path.resolve(__dirname, "..", "importers", "fatesr", "import.cjs");
    const result = spawnSync(process.execPath, [cli, "--game-dir", dir, "--out", out], { encoding: "utf8" });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /single ARCH container/);
    assert.equal(fs.existsSync(out), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
