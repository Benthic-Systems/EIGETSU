// The bounded archive read: what is opened, in which order, and what is
// refused before more is read. Invented archives only.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHash, webcrypto } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const native = require("../native-catalogue.js");

// Eight 64-byte payloads behind a large gap nobody asked for.
function fixture({ sizes = Array(8).fill(64), gap = 200000 } = {}) {
  const indexOffset = 0x40 + 8 * 64 + gap;
  const bytes = Buffer.alloc(indexOffset + 8 * 32);
  bytes.write("ARCH", 0, "ascii");
  bytes.writeUInt32LE(1, 4); bytes.writeUInt32LE(8, 0x14); bytes.writeUInt32LE(indexOffset, 0x18);
  for (let i = 0; i < 8; i++) {
    bytes.fill(i + 1, 0x40 + i * 64, 0x40 + (i + 1) * 64);
    bytes.writeUInt32LE(sizes[i], indexOffset + i * 32 + 16);
    bytes.writeUInt32LE(0x40 + i * 64, indexOffset + i * 32 + 24);
  }
  const profile = { testOnly: true, archiveVersion: 1, archiveEntryCount: 8, archiveIndexOffset: indexOffset,
    archiveIndexSha256: createHash("sha256").update(bytes.subarray(indexOffset)).digest("hex") };
  const reads = [];
  const source = { size: bytes.length, read: async (offset, length) => { reads.push([offset, length]); return bytes.subarray(offset, offset + length); } };
  return { bytes, profile, reads, source, indexOffset };
}
const read = (f, ordinals, profile = f.profile) => native.readVerifiedResourcesForTest(f.source, ordinals, profile, webcrypto);

test("only the header, the index and the named resources are read", async () => {
  const f = fixture();
  const result = await read(f, [5, 2, 5]);
  assert.deepEqual(f.reads, [[0, 32], [f.indexOffset, 256], [0x40 + 5 * 64, 64], [0x40 + 2 * 64, 64]]);
  assert.deepEqual([...result.resources.keys()], [5, 2]);
  assert.equal(result.resources.get(5)[0], 6);
  assert.ok(f.reads.reduce((sum, [, length]) => sum + length, 0) < f.source.size / 100);
});

test("a file of another size is refused before anything is read", async () => {
  const f = fixture();
  f.source.size += 1;
  await assert.rejects(read(f, [1]), /file size does not match/);
  assert.deepEqual(f.reads, []);
});

test("a changed index is refused before any resource is read", async () => {
  const f = fixture();
  f.bytes[f.indexOffset + 3] ^= 1;
  await assert.rejects(read(f, [1]));
  assert.equal(f.reads.length, 2);
});

test("missing, oversized and truncated resources fail closed", async () => {
  for (const ordinal of [-1, 8, 1.5, undefined]) await assert.rejects(read(fixture(), [ordinal]), /missing/);
  const large = fixture({ sizes: [64, 60 * 1024 * 1024, 64, 64, 64, 64, 64, 64], gap: 61 * 1024 * 1024 });
  await assert.rejects(read(large, [0, 1]), /bounded read limit/);
  assert.equal(large.reads.length, 2, "refused before the first resource");
  const short = fixture();
  const whole = short.source.read;
  short.source.read = async (offset, length) => (await whole(offset, length)).subarray(0, offset === 0x40 ? length - 1 : length);
  await assert.rejects(read(short, [0]), /truncated/);
});

test("a caller cannot supply its own profile outside tests", async () => {
  const f = fixture();
  await assert.rejects(read(f, [1], { ...f.profile, testOnly: undefined }), /testOnly/);
  await assert.rejects(native.readCatalogue(f.source, {}, [], webcrypto), /file size does not match/);
  assert.deepEqual(f.reads, []);
});

test("the worker answers an unknown file with one error and no result", async () => {
  const dir = path.resolve(__dirname, "..");
  const messages = [];
  const context = vm.createContext({ console, crypto: webcrypto, Blob, TextDecoder, TextEncoder, setTimeout });
  context.self = context;
  context.postMessage = message => messages.push(message);
  context.importScripts = (...names) => { for (const name of names) vm.runInContext(fs.readFileSync(path.join(dir, name), "utf8"), context, { filename: name }); };
  context.importScripts("native-catalogue-worker.js");
  await context.onmessage({ data: { type: "load", file: new Blob(["not an archive"]) } });
  await context.onmessage({ data: { type: "other" } });
  assert.equal(messages.length, 1);
  assert.equal(messages[0].type, "error");
  assert.match(messages[0].message, /file size does not match/);
});


test("production index-only verification uses the built-in profile and rejects a bad fingerprint after two bounded reads", async () => {
  const profile = native.PROFILE;
  const indexLength = profile.archiveEntryCount * 32;
  const reads = [];
  const source = { size: profile.archiveIndexOffset + indexLength, async read(offset, length) {
    reads.push([offset,length]);
    const bytes = Buffer.alloc(length);
    if (offset === 0) { bytes.write("ARCH", 0, "ascii"); bytes.writeUInt32LE(profile.archiveVersion,4); bytes.writeUInt32LE(profile.archiveEntryCount,0x14); bytes.writeUInt32LE(profile.archiveIndexOffset,0x18); }
    return bytes;
  } };
  await assert.rejects(native.verifyCatalogueIndex(source,webcrypto), /index SHA-256 does not match/);
  assert.deepEqual(reads, [[0,32],[profile.archiveIndexOffset,indexLength]]);
});
