const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const Arch = require("../arch-core.js");

// Synthetic fixtures only (no game data).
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

function container(payloads) {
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
    index.writeBigUInt64LE(BigInt(i + 1), at);
    index.writeBigUInt64LE(BigInt(blob.length), at + 16);
    index.writeBigUInt64LE(BigInt(offset), at + 24);
    offset += blob.length;
  });
  return Buffer.concat([header, ...blobs, index]);
}

// Runs the real worker source in a VM with a fake worker global scope.
function createWorker() {
  const source = fs.readFileSync(path.resolve(__dirname, "..", "fatesr-worker.js"), "utf8");
  const messages = [];
  const sandbox = {
    DialogueArch: Arch,
    DialogueTextFormat: require("../text-format.js"),
    importScripts: () => {},
    postMessage: message => messages.push(message),
    performance: { now: () => Date.now() },
    console
  };
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  return { messages, load: file => sandbox.onmessage({ data: { type: "load", file } }) };
}

const JA = ["台詞^50 一つ", "二つ目の台詞", "<wait>三つ目"];
const EN = ["Line one^50", "", "<wait>Third line"];
const KO = ["대사 하나", "두 번째 대사", "세 번째 대사"];
const ZH = ["第一行", "第二行", "第三行"];

function languageContainer() {
  const fill = (w, i) => (w === 1 ? 1000 + i : w === 2 ? 7 : i + 1);
  return container([resource(JA, 20, 0, fill), resource(EN, 20, 0, fill), resource(KO, 20, 0, fill), resource(ZH, 20, 0, fill), resource(ZH, 20, 0, fill)]);
}

test("worker parses a container, reports progress and returns lines", async () => {
  const worker = createWorker();
  await worker.load(new Blob([languageContainer()]));
  const done = worker.messages.find(message => message.type === "done");
  assert.ok(done, "expected a done message");
  assert.equal(done.lines ?? done.ids.length, 3);
  // Arrays built inside the VM belong to another realm, so copy them.
  assert.deepEqual(Array.from(done.texts[0]), JA);
  assert.deepEqual(Array.from(done.texts[1]), EN);
  assert.deepEqual(Array.from(done.languages), ["ja", "en", "ko", "zh-Hans", "zh-Hant"]);
  assert.equal(done.stats.entries, 5);
  assert.equal(done.stats.tables, 5);
  assert.equal(done.stats.fiveMemberGroups, 1);
  // The raw key keeps every control; the interpreted key omits them so a
  // query can match across one, while readings stay in the raw key.
  assert.ok(done.keys[0].includes("台詞^50 一つ"));
  assert.ok(done.plainKeys[0].includes("台詞 一つ"));
  assert.ok(!done.plainKeys[0].includes("^50"));
  assert.ok(worker.messages.some(message => message.type === "progress"));
});

test("worker accepts repeated loads in the same instance", async () => {
  const worker = createWorker();
  await worker.load(new Blob([languageContainer()]));
  await worker.load(new Blob([languageContainer()]));
  assert.equal(worker.messages.filter(message => message.type === "done").length, 2);
});

test("worker reports malformed containers as an error and keeps running", async () => {
  const worker = createWorker();
  await worker.load(new Blob([Buffer.from("not an archive")]));
  const error = worker.messages.find(message => message.type === "error");
  assert.ok(error);
  assert.match(error.message, /too short|ARCH/);
  await worker.load(new Blob([languageContainer()]));
  assert.ok(worker.messages.some(message => message.type === "done"));
});

// Same container, but payload i is stored at the offset of position (n-1-i),
// so physical file order is the reverse of index order.
function reversedContainer(payloads) {
  const header = Buffer.alloc(0x20);
  header.write("ARCH", 0, "latin1");
  header.writeUInt32LE(1, 4);
  header.writeUInt32LE(0x20, 8);
  header.writeUInt32LE(0x20, 0x10);
  const blobs = payloads.map(payload => Buffer.from(payload));
  const indexOffset = 0x20 + blobs.reduce((total, blob) => total + blob.length, 0);
  header.writeUInt32LE(payloads.length, 0x14);
  header.writeUInt32LE(indexOffset, 0x18);
  const offsets = [];
  let offset = 0x20;
  for (const blob of blobs) { offsets.push(offset); offset += blob.length; }
  const index = Buffer.alloc(payloads.length * 32);
  blobs.forEach((blob, i) => {
    const at = i * 32;
    index.writeBigUInt64LE(BigInt(i + 1), at);
    index.writeBigUInt64LE(BigInt(blob.length), at + 16);
    index.writeBigUInt64LE(BigInt(offsets[blobs.length - 1 - i]), at + 24);
  });
  const placed = [];
  blobs.forEach((blob, i) => { placed[blobs.length - 1 - i] = blob; });
  return Buffer.concat([header, ...placed, index]);
}

test("worker groups languages by index order, not physical file order", async () => {
  const fill = (w, i) => (w === 1 ? 1000 + i : w === 2 ? 7 : i + 1);
  // Equal-sized payloads keep the reversed layout inside the ARCH bounds.
  const table = resource(EN, 20, 0, fill);
  const bytes = reversedContainer([table, table, table, table, table]);
  // The CLI path keeps index order and finds exactly one five-member group.
  const expected = Arch.languageGroups(Arch.tableEntries(Arch.parseArch(bytes))).filter(group => group.length === 5).length;
  assert.equal(expected, 1);
  const worker = createWorker();
  await worker.load(new Blob([bytes]));
  const done = worker.messages.find(message => message.type === "done");
  assert.equal(done.stats.fiveMemberGroups, expected);
  // The fixture's second line is empty in every language, so it is a placeholder.
  assert.equal(done.stats.lines, 2);
});
