// SPDX-License-Identifier: GPL-3.0-only
// Only index metadata and an optional read-only directory handle are stored.
// Files and decoded game data are never passed to this module's storage API.
export const MAX_SAVED_ENTRIES = 200000;
const extensions = new Set(["g1m", "g1t", "ktid", "kidsobjdb", "g1a", "g2a", "g1s", "g1e", "efpl", "g1mx", "g1p", "g1cox", "grp", "133d2c3b", "swg", "g1em", "rigbin", "kidsrender", "kidstask", "5b2970fc", "texinfo", "mtl", "g1co", "kts", "ktsr", "srsa", "sgcbin", "file", "kscl", "bin", "2a7f3f74", "g1n", "1a6300fd", "sclshape", "6dbd6ea6"]);
const boundedText = (value, limit = 4096) =>
  typeof value === "string" && value.length > 0 && value.length <= limit;

// Movie entries are .bin files whose header classified as WebM or ASF/WMV.
// Only the bounded header fields needed to list them are remembered; the movie
// bytes are always re-read from the folder. Older viewers do not know the bin
// extension, so they treat a snapshot containing movies as unreadable, the same
// as any index written by a newer viewer with a new extension.
const movieContainers = new Set(["webm", "asf"]);
function snapshotMovie(movie) {
  if (!movie || typeof movie !== "object" || !movieContainers.has(movie.container)) return null;
  const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
  const dimension = value => Number.isSafeInteger(value) && value > 0 ? value : null;
  return {
    container: movie.container,
    playable: movie.playable === true,
    durationSeconds: typeof movie.durationSeconds === "number" &&
      Number.isFinite(movie.durationSeconds) && movie.durationSeconds >= 0 ? movie.durationSeconds : null,
    width: dimension(movie.width), height: dimension(movie.height),
    codecId: typeof movie.codecId === "string" && movie.codecId.length > 0 &&
      movie.codecId.length <= 64 ? movie.codecId : null,
    trackCount: count(movie.trackCount), videoTrackCount: count(movie.videoTrackCount), audioTrackCount: count(movie.audioTrackCount)
  };
}
function snapshotEntry(entry) {
  const movie = snapshotMovie(entry.movie);
  return {key: entry.key, name: entry.name, ext: entry.ext, path: entry.path,
    fileId: entry.fileId ?? null, ...(movie ? {movie} : {})};
}

export function folderSnapshot(name, entries, complete = false) {
  if (!boundedText(name, 256) || !Array.isArray(entries) || entries.length > MAX_SAVED_ENTRIES) {
    throw new Error("The folder index is too large or invalid to remember.");
  }
  const result = {version: 1, name, complete: complete === true, entries: entries.map(snapshotEntry)};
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
    const movie = e.movie === undefined ? null : snapshotMovie(e.movie);
    // Only .bin entries carry movie metadata, and every saved .bin is a movie.
    if (e.movie !== undefined && (e.ext !== "bin" || !movie)) return null;
    if (e.ext === "bin" && !movie) return null;
    entries.push({key:e.key, name:e.name, ext:e.ext, path:e.path,
      fileId:e.fileId?.toLowerCase() ?? null, ...(movie ? {movie} : {})});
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
export async function isKTSRFile(file) {
  const bytes=new Uint8Array(await file.slice(0,76).arrayBuffer());
  const tag=at=>String.fromCharCode(...bytes.subarray(at,at+4));
  return tag(0)==="KTSR" ||
    (["TSRS","ASRS","CGRS"].includes(tag(0)) && tag(16)==="KTSR") ||
    (tag(0)==="IDRK" && ["TSRS","ASRS","CGRS"].includes(tag(56)) && tag(72)==="KTSR");
}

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
      else if (entry.kind === "file" && /\.(fdata|g1m|g1t|ktid|kidsobjdb|g1a|g2a|g1s|g1e|efpl|g1mx|g1p|g1cox|grp|133d2c3b|swg|g1em|rigbin|kidsrender|kidstask|5b2970fc|texinfo|mtl|g1co|kts|ktsr|srsa|sgcbin|file|kscl|bin|2a7f3f74|g1n|1a6300fd|sclshape|6dbd6ea6)$/i.test(name)) {
        if (files.length >= maxFiles) throw new Error("The folder exceeds the supported file limit.");
        const file=await entry.getFile();
        // Generic .file containers may hold unrelated assets. Inspect only the
        // header before adding them to the sound-bank index.
        if (/\.file$/i.test(name) && !await isKTSRFile(file)) continue;
        files.push(file);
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
      // Version 2 prevents older viewers from writing after an opt-out. They
      // do not understand the persisted preference and cannot safely save.
      try { request = factory.open("eigetsu-folder-v1", 2); }
      catch (error) { reject(error); return; }
      request.onupgradeneeded = event => {
        if (event.oldVersion === 0) request.result.createObjectStore("folder");
      };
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
  function remembers(record) {
    if (typeof record?.remember === "boolean") return record.remember;
    // A legacy tombstone records an explicit Forget. A fresh database and
    // a legacy saved snapshot both retain their original behavior.
    return !!readFolderSnapshot(record?.snapshot) || revisionOf(record) === 0;
  }
  function stateOf(value) {
    const revision = revisionOf(value), remember = remembers(value);
    const snapshot = remember ? readFolderSnapshot(value?.snapshot) : null;
    return {revision, remember, record:snapshot ? {snapshot, handle:value.handle ?? null} : null};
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
            resolve(stateOf(value));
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
  async function change(operation, expected = null, snapshot = null, handle = null, legacyPreference = null) {
    if ((operation === "save" || operation === "enable" || operation === "clear") && (!Number.isSafeInteger(expected) || expected < 0)) {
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
            const previous = read.result, revision = revisionOf(previous);
            if (operation === "initialize" && typeof previous?.remember === "boolean") {
              result = stateOf(previous);
              return;
            }
            // An unreadable legacy preference could conceal an interrupted
            // Forget. Preserve the record for explicit removal without using it.
            if (operation === "initialize" && legacyPreference === "unavailable" && readFolderSnapshot(previous?.snapshot)) {
              throw new Error("Legacy folder preference could not be verified.");
            }
            if ((operation === "save" || operation === "enable" || operation === "clear") &&
                (revision !== expected || (operation === "save" && !remembers(previous)))) {
              result = {saved:false, revision};
              return;
            }
            // A fresh database starts at revision zero. Migration of an existing
            // record or legacy preference advances the revision for stale tabs.
            const fresh = operation === "initialize" && previous === undefined && legacyPreference == null;
            if (!fresh && revision === Number.MAX_SAFE_INTEGER) throw new Error("Folder revision limit reached.");
            const next = fresh ? revision : revision + 1;
            let remember, savedSnapshot, savedHandle;
            if (operation === "initialize") {
              // A revisioned tombstone is stronger evidence of Forget than a
              // possibly stale localStorage hint left by an older viewer.
              const forgotten = previous !== undefined && revision > 0 && !readFolderSnapshot(previous?.snapshot);
              remember = legacyPreference === "off" || legacyPreference === "unavailable" || forgotten ? false : legacyPreference === "on" ? true : remembers(previous);
              savedSnapshot = remember ? readFolderSnapshot(previous?.snapshot) : null;
              savedHandle = savedSnapshot ? previous?.handle ?? null : null;
            } else if (operation === "clear") {
              remember = false; savedSnapshot = null; savedHandle = null;
            } else if (operation === "enable") {
              remember = true; savedSnapshot = remembers(previous) ? readFolderSnapshot(previous?.snapshot) : null;
              savedHandle = savedSnapshot ? previous?.handle ?? null : null;
            } else {
              remember = true; savedSnapshot = snapshot; savedHandle = handle;
            }
            const revisionWrite = store.put(next, "revision");
            revisionWrite.onerror = () => { failure = revisionWrite.error; };
            let write;
            try {
              write = store.put({revision:next, remember, snapshot:savedSnapshot, handle:savedHandle}, "remembered");
            } catch (error) {
              if (!savedHandle || error?.name !== "DataCloneError") throw error;
              savedHandle = null;
              write = store.put({revision:next, remember, snapshot:savedSnapshot, handle:null}, "remembered");
            }
            write.onerror = () => { failure = write.error; };
            result = operation === "initialize" ? stateOf({revision:next, remember, snapshot:savedSnapshot, handle:savedHandle}) :
              {saved:true, revision:next, handleSaved:!!savedHandle};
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
    async initialize(legacyPreference = null) {
      return change("initialize", null, null, null, ["on", "off", "unavailable"].includes(legacyPreference) ? legacyPreference : null);
    },
    async enable(expectedRevision) { return change("enable", expectedRevision); },
    async save(snapshot, handle, expectedRevision) {
      const clean = readFolderSnapshot(snapshot);
      if (!clean) throw new Error("Invalid folder index.");
      return change("save", expectedRevision, clean, handle ?? null);
    },
    async clear(expectedRevision) { return change("clear", expectedRevision); }
  };
}
