const { test } = require("node:test");
const assert = require("node:assert/strict");
const core = require("../arch-core.js");
const cli = require("../importers/fatesr/arch.cjs");

// Synthetic fixture shared with the CLI parser tests. No game data.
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
  const indexOffset = 0x20 + blobs.reduce((total, blob) => total + blob.length, 0);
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

test("browser core and CLI parser produce identical tables", () => {
  const fill = (w, i) => (w === 1 ? 1000 + i : w === 2 ? 7 : i + 1);
  const payloads = [resource(JA, 4), resource(EN, 20, 0, fill), resource(KO, 24, 1, fill), resource(JA, 12)];
  const bytes = container(payloads);
  const fromCore = core.parseArch(bytes);
  const fromCli = cli.parseArch(bytes);
  assert.deepEqual(fromCore.entries, fromCli.entries);
  for (let i = 0; i < fromCore.entries.length; i++) {
    const a = core.parseTable(fromCore.bytes, fromCore.entries[i]);
    const b = cli.parseTable(fromCli.bytes, fromCli.entries[i]);
    assert.deepEqual(a, b, "entry " + i);
  }
});

test("parseResource accepts a subarray with a non-zero byte offset", () => {
  const payload = resource(EN, 20, 0, (w, i) => i * 10 + w);
  const padded = Buffer.concat([Buffer.from([0xaa, 0xbb, 0xcc]), payload, Buffer.from([0xdd])]);
  const view = padded.subarray(3, 3 + payload.length);
  assert.notEqual(view.byteOffset, 0);
  const table = core.parseResource(view, null);
  assert.ok(table);
  assert.deepEqual(table.strings, EN);
  assert.deepEqual(table.pointerWords, [0]);
});

test("openSource and openArchive read lazily through File.slice", async () => {
  const payloads = [resource(JA, 4), resource(EN, 4), resource(KO, 4)];
  const bytes = container(payloads);
  const blob = new Blob([bytes]);
  const source = core.openSource(blob);
  const archive = await core.openArchive(source);
  assert.equal(archive.count, 3);
  const readsAfterOpen = source.reads;
  assert.equal(readsAfterOpen, 2, "only the header and index are read to open");
  assert.ok(source.bytesRead < bytes.length, "less than the whole file is read");
  const resourceBytes = await archive.readEntry(archive.entries[1]);
  assert.equal(source.reads, 3);
  const table = core.parseResource(resourceBytes, archive.entries[1]);
  assert.deepEqual(table.strings, EN);
  // The whole file is never read.
  assert.ok(source.bytesRead < bytes.length);
});

test("openArchive rejects a file that is not an ARCH container", async () => {
  const source = core.openSource(new Blob([Buffer.alloc(64, 7)]));
  await assert.rejects(core.openArchive(source), /Not an ARCH/);
});

test("kt hash matches the published and derived vectors", () => {
  // bgm001 -> 0x74D17869 is the published example; the others are frozen
  // from verified matches in this container (ADV001_001 is row 0 of the
  // 195-line group) and from the signed-byte convention for non-ASCII text.
  assert.equal(core.ktHash("bgm001"), 0x74d17869);
  assert.equal(core.ktHash("TEV00_00_000"), 0xf9351aeb);
  assert.equal(core.ktHash("ADV001_001"), 0x1bb66030);
  assert.equal(core.ktHash(""), 0);
  assert.equal(core.ktHash("台詞"), 0x29ef75d7);
  assert.equal(cli.ktHash, core.ktHash);
});
