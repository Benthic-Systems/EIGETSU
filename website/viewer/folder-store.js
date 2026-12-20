// SPDX-License-Identifier: GPL-3.0-only
// Only index metadata and an optional read-only directory handle are stored.
// Files and decoded game data are never passed to this module's storage API.
export const MAX_SAVED_ENTRIES = 200000;
const extensions = new Set(["g1m", "g1t", "ktid", "kidsobjdb", "g1a", "g2a"]);
const boundedText = (value, limit = 4096) =>
  typeof value === "string" && value.length > 0 && value.length <= limit;

export function folderSnapshot(name, entries, complete = false) {
  if (!boundedText(name, 256) || !Array.isArray(entries) || entries.length > MAX_SAVED_ENTRIES) {
    throw new Error("The folder index is too large or invalid to remember.");
  }
  const result = {version: 1, name, complete: complete === true, entries: entries.map(entry => ({
    key: entry.key, name: entry.name, ext: entry.ext, path: entry.path, fileId: entry.fileId ?? null
  }))};
  if (!readFolderSnapshot(result)) throw new Error("The folder index contains invalid metadata.");
  return result;
}

export function readFolderSnapshot(value) {
  if (!value || value.version !== 1 || !boundedText(value.name, 256) ||
      typeof value.complete !== "boolean" || !Array.isArray(value.entries) ||
      value.entries.length > MAX_SAVED_ENTRIES) return null;
  const entries = [];
  for (const e of value.entries) {
    if (!e || !boundedText(e.key, 256) || !boundedText(e.name, 512) || !boundedText(e.path) ||
        !extensions.has(e.ext) || !(e.fileId === null ||
          (typeof e.fileId === "string" && /^[0-9a-f]{8}$/i.test(e.fileId)))) return null;
    entries.push({key:e.key, name:e.name, ext:e.ext, path:e.path, fileId:e.fileId?.toLowerCase() ?? null});
  }
  return {version:1, name:value.name, complete:value.complete, entries};
}

// Compare index metadata without relying on per-session result keys or traversal order.
export function matchesFolderSnapshot(snapshot, name, entries, complete) {
  if (!snapshot || snapshot.name !== name || snapshot.complete !== complete ||
      !Array.isArray(entries) || snapshot.entries.length !== entries.length) return false;
  const same = (a, b) => a.name === b.name && a.ext === b.ext && a.path === b.path &&
    (a.fileId ?? null) === (b.fileId ?? null);
  if (entries.every((entry, index) => same(entry, snapshot.entries[index]))) return true;
  const key = e => JSON.stringify([e.name, e.ext, e.path, e.fileId ?? null]);
  const counts = new Map();
  for (const entry of snapshot.entries) {
    const id = key(entry); counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  for (const entry of entries) {
    const id = key(entry), count = counts.get(id) ?? 0;
    if (!count) return false;
    counts.set(id, count - 1);
  }
  return true;
}

// Permission is queried on startup. Requests must only be made from a user gesture.
export async function folderPermission(handle, request = false) {
  try {
    const method = request ? "requestPermission" : "queryPermission";
    if (!handle || typeof handle[method] !== "function") return "unavailable";
    const state = await handle[method]({mode:"read"});
    return ["granted", "prompt", "denied"].includes(state) ? state : "unavailable";
  } catch { return "unavailable"; }
}

// Directory handles provide relative names separately from File objects.
export async function collectFolderFiles(root, {maxFiles = 200000, maxDepth = 64, shouldContinue = () => true} = {}) {
  if (!root || !boundedText(root.name, 256) || typeof root.entries !== "function") {
    throw new Error("This browser cannot read the selected directory.");
  }
  const files = [], paths = [];
  async function visit(dir, prefix, depth) {
    if (depth > maxDepth) throw new Error("The folder exceeds the supported nesting depth.");
    for await (const [name, entry] of dir.entries()) {
      if (!shouldContinue()) throw new Error("Folder reading was canceled.");
      const relative = prefix + "/" + name;
      if (entry.kind === "directory") await visit(entry, relative, depth + 1);
      else if (entry.kind === "file" && /\.(fdata|g1m|g1t|ktid|kidsobjdb|g1a|g2a)$/i.test(name)) {
        if (files.length >= maxFiles) throw new Error("The folder exceeds the supported file limit.");
        files.push(await entry.getFile());
        paths.push(relative);
      }
    }
  }
  await visit(root, root.name, 0);
  return {files, paths, name:root.name};
}

export function createFolderStore(factory) {
  if (arguments.length === 0) {
    try { factory = globalThis.indexedDB; } catch { factory = null; }
  }
  function open() {
    return new Promise((resolve, reject) => {
      if (!factory) { reject(new Error("Browser storage is unavailable.")); return; }
      let request, blocked = false;
      try { request = factory.open("eigetsu-folder-v1", 1); }
      catch (error) { reject(error); return; }
      request.onupgradeneeded = () => request.result.createObjectStore("folder");
      request.onsuccess = () => {
        if (blocked) request.result.close();
        else resolve(request.result);
      };
      request.onerror = () => reject(request.error || new Error("Unable to open browser storage."));
      request.onblocked = () => { blocked = true; reject(new Error("Browser storage is blocked.")); };
    });
  }
  function revisionOf(record) {
    // Older records predate the revision field. A tombstone retains the revision
    // after deletion so a suspended tab cannot write a forgotten index back.
    if (record == null || record.revision === undefined) return 0;
    if (!Number.isSafeInteger(record.revision) || record.revision < 0) {
      throw new Error("Invalid saved folder revision.");
    }
    return record.revision;
  }
  async function state() {
    const db = await open();
    return new Promise((resolve, reject) => {
      let tx, value, failure;
      try {
        tx = db.transaction("folder", "readonly");
        const request = tx.objectStore("folder").get("remembered");
        request.onsuccess = () => { value = request.result; };
        request.onerror = () => { failure = request.error; };
        tx.oncomplete = () => {
          db.close();
          try {
            const revision = revisionOf(value), snapshot = readFolderSnapshot(value?.snapshot);
            resolve({revision, record:snapshot ? {snapshot, handle:value.handle ?? null} : null});
          } catch (error) { reject(error); }
        };
        tx.onabort = () => { db.close(); reject(failure || tx.error || new Error("Storage read failed.")); };
      } catch (error) {
        try { tx?.abort(); } catch {}
        db.close(); reject(error);
      }
    });
  }
  async function currentRevision() {
    const db = await open();
    return new Promise((resolve, reject) => {
      let tx, value, failure;
      try {
        tx = db.transaction("folder", "readonly");
        const store = tx.objectStore("folder"), request = store.get("revision");
        request.onerror = () => { failure = request.error; };
        request.onsuccess = () => {
          if (request.result !== undefined) { value = request.result; return; }
          // Older installations have the revision only in the remembered record.
          const legacy = store.get("remembered");
          legacy.onerror = () => { failure = legacy.error; };
          legacy.onsuccess = () => {
            try { value = revisionOf(legacy.result); }
            catch (error) { failure = error; try { tx.abort(); } catch {} }
          };
        };
        tx.oncomplete = () => {
          db.close();
          if (!Number.isSafeInteger(value) || value < 0) reject(new Error("Invalid saved folder revision."));
          else resolve(value);
        };
        tx.onabort = () => { db.close(); reject(failure || tx.error || new Error("Storage read failed.")); };
      } catch (error) {
        try { tx?.abort(); } catch {}
        db.close(); reject(error);
      }
    });
  }
  async function change(expected, snapshot, handle, clear) {
    if (!clear && (!Number.isSafeInteger(expected) || expected < 0)) {
      throw new Error("A folder revision is required.");
    }
    const db = await open();
    return new Promise((resolve, reject) => {
      let tx, result, failure;
      try {
        tx = db.transaction("folder", "readwrite");
        const store = tx.objectStore("folder"), read = store.get("remembered");
        read.onerror = () => { failure = read.error; };
        read.onsuccess = () => {
          try {
            const revision = revisionOf(read.result);
            if (!clear && revision !== expected) {
              result = {saved:false, revision};
              return;
            }
            if (revision === Number.MAX_SAFE_INTEGER) throw new Error("Folder revision limit reached.");
            const next = revision + 1;
            const revisionWrite = store.put(next, "revision");
            revisionWrite.onerror = () => { failure = revisionWrite.error; };
            let handleSaved = !!handle, write;
            try {
              write = store.put({revision:next, snapshot:clear ? null : snapshot, handle:clear ? null : handle}, "remembered");
            } catch (error) {
              if (!handle || error?.name !== "DataCloneError") throw error;
              handleSaved = false;
              write = store.put({revision:next, snapshot, handle:null}, "remembered");
            }
            write.onerror = () => { failure = write.error; };
            result = {saved:true, revision:next, handleSaved};
          } catch (error) {
            failure = error;
            try { tx.abort(); } catch {}
          }
        };
        tx.oncomplete = () => { db.close(); resolve(result); };
        tx.onabort = () => { db.close(); reject(failure || tx.error || new Error("Storage write failed.")); };
      } catch (error) {
        try { tx?.abort(); } catch {}
        db.close(); reject(error);
      }
    });
  }
  return {
    state,
    revision:currentRevision,
    async load() { return (await state()).record; },
    async save(snapshot, handle, expectedRevision) {
      const clean = readFolderSnapshot(snapshot);
      if (!clean) throw new Error("Invalid folder index.");
      return change(expectedRevision, clean, handle ?? null, false);
    },
    async clear() { return (await change(null, null, null, true)).revision; }
  };
}
