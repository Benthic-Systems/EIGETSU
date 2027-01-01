const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

// Loads arch-core.js and game-folder.js in one browser-like VM context.
function loadApi({ native, integration } = {}) {
  const sandbox = { console, TextEncoder, TextDecoder, DialogueNativeCatalogue: native, DialogueNativeCatalogueIntegration: integration };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const file of ["arch-core.js", "game-folder.js"]) {
    vm.runInContext(fs.readFileSync(path.resolve(__dirname, "..", file), "utf8"), sandbox, { filename: file });
  }
  return sandbox.DialogueGameFolder;
}
const api = loadApi();

// Synthetic text resource in the verified layout: header, records with a
// self-relative string pointer, then NUL-terminated strings. Invented text.
function resource(strings, recordSize = 24, pointerWord = 0) {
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
      const value = w === pointerWord ? starts[i] - (16 + i * recordSize + w * 4) : 0;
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
  const dataSize = blobs.reduce((total, blob) => total + blob.length, 0);
  const indexOffset = 0x20 + dataSize;
  header.writeUInt32LE(payloads.length, 0x14);
  header.writeUInt32LE(indexOffset, 0x18);
  const index = Buffer.alloc(payloads.length * 32);
  let offset = 0x20;
  blobs.forEach((blob, i) => {
    index.writeBigUInt64LE(BigInt(i + 1), i * 32);
    index.writeBigUInt64LE(BigInt(blob.length), i * 32 + 16);
    index.writeBigUInt64LE(BigInt(offset), i * 32 + 24);
    offset += blob.length;
  });
  return Buffer.concat([header, ...blobs, index]);
}

function fakeFile(buffer, name) {
  return {
    name, size: buffer.length, lastModified: 1,
    slice(start, end) {
      const part = buffer.subarray(start, end);
      return { arrayBuffer: async () => part.buffer.slice(part.byteOffset, part.byteOffset + part.byteLength) };
    }
  };
}

test("saved folder records keep only bounded metadata", () => {
  const valid = {
    version: 1, folderName: "FateSamuraiRemnant", containerPath: "FateSamuraiRemnant/ebc8c781/170b1e1e.bin",
    size: 219845648, lastModified: 1700000000000, handle: "not metadata"
  };
  const record = api.readIndex(valid);
  assert.equal(record.folderName, "FateSamuraiRemnant");
  assert.equal(record.containerPath, valid.containerPath);
  assert.equal(record.size, 219845648);
  assert.equal(record.lastModified, 1700000000000);
  assert.equal(record.handle, undefined);
  assert.equal(api.readIndex(null), null);
  assert.equal(api.readIndex({ ...valid, version: 2 }), null);
  assert.equal(api.readIndex({ ...valid, folderName: "" }), null);
  assert.equal(api.readIndex({ ...valid, size: -1 }), null);
  assert.equal(api.readIndex({ ...valid, lastModified: "now" }), null);
  assert.equal(api.readIndex({ ...valid, containerPath: "x".repeat(5000) }), null);
});

test("table header plausibility accepts only exact table shapes", () => {
  const header = Buffer.alloc(16);
  header.writeUInt32LE(3, 0);   // line count
  header.writeUInt32LE(17, 4);  // string bytes
  const bytes = new Uint8Array(header);
  assert.equal(api.looksLikeTable(bytes, 16 + 3 * 24 + 17), true);
  assert.equal(api.looksLikeTable(bytes, 16 + 3 * 20 + 17), true); // any record size 4..24
  assert.equal(api.looksLikeTable(bytes, 16 + 3 * 24 + 18), false);
  assert.equal(api.looksLikeTable(bytes, 8), false);
  const zero = Buffer.alloc(16);
  assert.equal(api.looksLikeTable(new Uint8Array(zero), 16), false);
});

test("permission states are queried without prompting and requests are explicit", async () => {
  const calls = [];
  const handle = {
    async queryPermission() { calls.push("query"); return "granted"; },
    async requestPermission() { calls.push("request"); return "granted"; }
  };
  assert.equal(await api.accessState(handle), "granted");
  assert.deepEqual(calls, ["query"]);
  assert.equal(await api.accessState(handle, true), "granted");
  assert.deepEqual(calls, ["query", "request"]);
  assert.equal(await api.accessState(null), "unavailable");
  assert.equal(await api.accessState({ async queryPermission() { throw new Error("blocked"); } }), "unavailable");
  assert.equal(await api.accessState({ async queryPermission() { return "weird"; } }), "unavailable");
});

// Minimal in-memory IndexedDB stand-in covering the subset the folder store
// uses: one object store with get/put/delete and transaction completion.
function createFakeIndexedDB() {
  const databases = new Map();
  function open(name) {
    if (!databases.has(name)) databases.set(name, { stores: new Map(), version: 0 });
    return databases.get(name);
  }
  return {
    open(name, version) {
      const data = open(name);
      const request = { result: null, error: null, onsuccess: null, onerror: null, onupgradeneeded: null, onblocked: null };
      queueMicrotask(() => {
        const db = {
          close() {},
          createObjectStore(storeName) {
            if (!data.stores.has(storeName)) data.stores.set(storeName, new Map());
            return {};
          },
          transaction(storeName) {
            const entries = data.stores.get(storeName);
            const tx = { error: null, oncomplete: null, onabort: null, onerror: null };
            let pending = 0, finished = false;
            const maybeComplete = () => {
              if (pending === 0 && !finished) { finished = true; queueMicrotask(() => tx.oncomplete && tx.oncomplete()); }
            };
            const request = fn => {
              const r = { result: undefined, error: null, onsuccess: null, onerror: null };
              pending++;
              queueMicrotask(() => {
                try { r.result = fn(); if (r.onsuccess) r.onsuccess(); }
                catch (error) { r.error = error; if (r.onerror) r.onerror(); else tx.error = error; }
                pending--;
                maybeComplete();
              });
              return r;
            };
            tx.objectStore = () => ({
              get: key => request(() => entries.get(key)),
              put: (value, key) => request(() => { entries.set(key, value); return key; }),
              delete: key => request(() => { entries.delete(key); })
            });
            tx.abort = () => { finished = true; queueMicrotask(() => tx.onabort && tx.onabort()); };
            queueMicrotask(maybeComplete);
            return tx;
          }
        };
        request.result = db;
        if (data.version < version && request.onupgradeneeded) request.onupgradeneeded({ oldVersion: data.version });
        data.version = version;
        if (request.onsuccess) request.onsuccess();
      });
      return request;
    }
  };
}

test("folder store saves, refuses stale writes and tombstones Forget", async () => {
  const store = api.openFolderStore(createFakeIndexedDB());
  const handle = { name: "handle" };
  const record = {
    version: 1, folderName: "FateSamuraiRemnant",
    containerPath: "FateSamuraiRemnant/ebc8c781/170b1e1e.bin", size: 10, lastModified: 20
  };
  let state = await store.state();
  assert.equal(state.revision, 0);
  assert.equal(state.saved, null);
  const saved = await store.save(record, handle, 0);
  assert.equal(saved.ok, true);
  assert.equal(saved.revision, 1);
  assert.equal(saved.keptHandle, true);
  state = await store.state();
  assert.equal(state.revision, 1);
  assert.equal(state.saved.index.containerPath, record.containerPath);
  assert.equal(state.saved.dir, handle);
  // A stale tab cannot overwrite the saved record.
  const stale = await store.save({ ...record, size: 11 }, handle, 0);
  assert.equal(stale.ok, false);
  assert.equal(stale.revision, 1);
  // Forget advances the revision and leaves a tombstone.
  const cleared = await store.forget(1);
  assert.equal(cleared.ok, true);
  assert.equal(cleared.revision, 2);
  state = await store.state();
  assert.equal(state.saved, null);
  // A stale tab cannot resurrect the forgotten record.
  const resurrect = await store.save(record, handle, 1);
  assert.equal(resurrect.ok, false);
  assert.equal(resurrect.revision, 2);
  const fresh = await store.save(record, handle, 2);
  assert.equal(fresh.ok, true);
  assert.equal(fresh.revision, 3);
  assert.equal(await store.revision(), 3);
});

function notFound() { const error = new Error("missing"); error.name = "NotFoundError"; return error; }
function fakeDirectory(name, children) {
  return {
    name,
    async getDirectoryHandle(child) { if (!children[child]) throw notFound(); return children[child]; },
    async getFileHandle(child) { if (!children[child]) throw notFound(); return children[child]; }
  };
}

test("a remembered container is found, detected as changed or reported missing", async () => {
  const file = { size: 10, lastModified: 20 };
  const root = fakeDirectory("FateSamuraiRemnant", {
    ebc8c781: fakeDirectory("ebc8c781", { "170b1e1e.bin": { async getFile() { return file; } } })
  });
  const record = {
    version: 1, folderName: "FateSamuraiRemnant",
    containerPath: "FateSamuraiRemnant/ebc8c781/170b1e1e.bin", size: 10, lastModified: 20
  };
  const found = await api.locateInFolder(root, record);
  assert.equal(found.file, file);
  assert.equal(found.changed, undefined);
  const changed = await api.locateInFolder(root, { ...record, size: 11 });
  assert.equal(changed.changed, true);
  assert.equal(changed.file, file);
  const missing = await api.locateInFolder(root, { ...record, containerPath: "FateSamuraiRemnant/ebc8c781/other.bin" });
  assert.equal(missing.missing, "FateSamuraiRemnant/ebc8c781/other.bin");
});

test("discovery picks the ARCH container that holds dialogue tables", async () => {
  const text = container([Buffer.from([1, 2, 3]), resource(["one", "two", "three"], 24), Buffer.from([9, 9])]);
  const other = container([Buffer.from([1, 2, 3, 4, 5, 6, 7, 8])]);
  const listing = [
    { path: "Game/data/a.bin", name: "a.bin", file: fakeFile(Buffer.from("not an archive"), "a.bin") },
    { path: "Game/data/b.bin", name: "b.bin", file: fakeFile(other, "b.bin") },
    { path: "Game/data/c.bin", name: "c.bin", file: fakeFile(text, "c.bin") }
  ];
  const result = await api.discoverFromFiles(listing, {});
  assert.equal(result.scanned, 3);
  assert.equal(result.archCandidates, 2);
  assert.equal(result.container.path, "Game/data/c.bin");
  assert.ok(result.container.confirmed >= 1);
});

test("discovery reports when no ARCH container exists", async () => {
  const result = await api.discoverFromFiles([{ path: "Game/x.bin", name: "x.bin", file: fakeFile(Buffer.from("nope"), "x.bin") }], {});
  assert.equal(result.container, null);
  assert.equal(result.reason, "no ARCH container found");
});


test("discovery refuses a tie between indistinguishable dialogue archive candidates", async () => {
  const text = container([Buffer.from([1, 2, 3]), resource(["one", "two", "three"], 24), Buffer.from([9, 9])]);
  const listing = ["Game/copy-one/a.bin", "Game/copy-two/a.bin"].map(path => ({path, name: "a.bin", file: fakeFile(text, "a.bin")}));
  for (const order of [listing, [...listing].reverse()]) {
    const result = await api.discoverFromFiles(order);
    assert.equal(result.container, null);
    assert.equal(result.archCandidates, 2);
    assert.match(result.reason, /ambiguous/i);
  }
});


// The actual fingerprint gate is separately tested by native-catalogue-read.
// This injected verifier tests only routing and selection precedence without
// creating or storing any protected archive data in the public fixtures.
function knownProfileApi(accepted, checks) {
  const integration = {
    CATALOGUE_PATH: "native/catalogue.bin",
    isVerifiedCataloguePath: p => p === "native/catalogue.bin" || p.endsWith("/native/catalogue.bin")
  };
  const native = { verifyCatalogueIndex: async source => {
    checks.push(source.size);
    if (source.size !== accepted) throw new Error("synthetic mismatch");
    return true;
  } };
  return loadApi({ native, integration });
}

test("discovery prefers only a verified known index over equally plausible candidates", async () => {
  const accepted = container([resource(["known", "profile"], 24)]);
  const decoy = container([resource(["unverified", "longer", "candidate"], 24)]);
  const known = { path: "Game/native/catalogue.bin", name: "catalogue.bin", file: fakeFile(accepted, "catalogue.bin") };
  const other = { path: "Game/unknown/other.bin", name: "other.bin", file: fakeFile(decoy, "other.bin") };
  for (const order of [[other, known], [known, other]]) {
    const checks = [], api = knownProfileApi(accepted.length, checks);
    const result = await api.discoverFromFiles(order);
    assert.equal(result.container.path, known.path);
    assert.equal(result.container.verifiedProfile, true);
    assert.deepEqual(checks, [accepted.length], "only an exact catalogue path gets profile priority");
  }
});

test("an unverified file at the catalogue pathname does not gain priority", async () => {
  const accepted = container([resource(["unrelated", "profile"], 24)]);
  const invalid = container([Buffer.from([1, 2, 3])]);
  const dialogue = container([resource(["generic", "dialogue", "candidate"], 24)]);
  const checks = [], api = knownProfileApi(accepted.length, checks);
  const result = await api.discoverFromFiles([
    {path:"Game/native/catalogue.bin",name:"catalogue.bin",file:fakeFile(invalid,"catalogue.bin")},
    {path:"Game/other/dialogue.bin",name:"dialogue.bin",file:fakeFile(dialogue,"dialogue.bin")}
  ]);
  assert.equal(result.container.path,"Game/other/dialogue.bin");
  assert.equal(result.container.verifiedProfile,undefined);
  assert.deepEqual(checks,[invalid.length]);
});

test("multiple verified catalogue paths are ambiguous rather than enumeration ordered", async () => {
  const accepted = container([resource(["known", "profile"], 24)]);
  const checks = [], api = knownProfileApi(accepted.length, checks);
  const result = await api.discoverFromFiles(["Game/one/native/catalogue.bin", "Game/two/native/catalogue.bin"].map(path => ({path,name:"catalogue.bin",file:fakeFile(accepted,"catalogue.bin")})));
  assert.equal(result.container,null);
  assert.match(result.reason,/ambiguous/i);
  assert.deepEqual(checks,[accepted.length,accepted.length]);
});

test("native folder selection can verify the exact relative path without enumerating unrelated files", async () => {
  const accepted = container([resource(["known", "profile"], 24)]);
  const checks = [], api = knownProfileApi(accepted.length, checks);
  const root = fakeDirectory("Game", { native: fakeDirectory("native", { "catalogue.bin": { async getFile(){ return fakeFile(accepted,"catalogue.bin"); } } }) });
  root.entries = () => { throw new Error("no walk needed"); };
  const result = await api.discoverContainer(root);
  assert.equal(result.container.path,"Game/native/catalogue.bin");
  assert.equal(result.container.verifiedProfile,true);
  assert.deepEqual(checks,[accepted.length]);
});
