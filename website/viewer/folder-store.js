// SPDX-License-Identifier: GPL-3.0-only
// Only index metadata and an optional read-only directory handle are stored.
// Files and decoded game data are never passed to this module's storage API.
export const MAX_SAVED_ENTRIES = 200000;
const extensions = new Set(["g1m", "g1t"]);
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
      else if (entry.kind === "file" && /\.(fdata|g1m|g1t)$/i.test(name)) {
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
      let request;
      try { request = factory.open("eigetsu-folder-v1", 1); }
      catch (error) { reject(error); return; }
      request.onupgradeneeded = () => request.result.createObjectStore("folder");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Unable to open browser storage."));
      request.onblocked = () => reject(new Error("Browser storage is blocked."));
    });
  }
  async function transact(mode, operation) {
    const db = await open();
    return new Promise((resolve, reject) => {
      let tx, result;
      try {
        tx = db.transaction("folder", mode);
        const request = operation(tx.objectStore("folder"));
        request.onsuccess = () => { result = request.result; };
        tx.oncomplete = () => { db.close(); resolve(result); };
        tx.onerror = tx.onabort = () => { db.close(); reject(tx.error || request.error || new Error("Storage transaction failed.")); };
      } catch (error) {
        try { tx?.abort(); } catch {}
        db.close(); reject(error);
      }
    });
  }
  return {
    async load() {
      const record = await transact("readonly", store => store.get("remembered"));
      const snapshot = readFolderSnapshot(record?.snapshot);
      return snapshot ? {snapshot, handle:record.handle ?? null} : null;
    },
    async save(snapshot, handle = null) {
      const clean = readFolderSnapshot(snapshot);
      if (!clean) throw new Error("Invalid folder index.");
      try {
        await transact("readwrite", store => store.put({snapshot:clean, handle}, "remembered"));
        return {handleSaved:!!handle};
      } catch (error) {
        // Some browsers cannot structured-clone directory handles into IndexedDB.
        if (!handle || error?.name !== "DataCloneError") throw error;
        await transact("readwrite", store => store.put({snapshot:clean, handle:null}, "remembered"));
        return {handleSaved:false};
      }
    },
    async clear() { await transact("readwrite", store => store.delete("remembered")); }
  };
}
