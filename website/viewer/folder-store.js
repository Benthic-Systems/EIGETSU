// SPDX-License-Identifier: GPL-3.0-only
// Only index metadata, an optional read-only directory handle and the last
// session settings are stored. Files and decoded game data are never passed
// to this module's storage API.
export const MAX_SAVED_ENTRIES = 200000;
const extensions = new Set(["g1m", "g1t", "ktid", "kidsobjdb", "g1a", "g2a", "g1s", "g1e", "efpl", "g1mx", "g1p", "g1cox", "grp", "133d2c3b", "swg", "g1em", "rigbin", "kidsrender", "kidstask", "5b2970fc", "texinfo", "mtl", "g1co", "kts", "ktsr", "srsa", "sgcbin", "file", "kscl", "bin", "2a7f3f74", "g1n", "1a6300fd", "sclshape", "6dbd6ea6"]);
const boundedText = (value, limit = 4096) =>
  typeof value === "string" && value.length > 0 && value.length <= limit;
const boundedCount = (value, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(value) && value >= 0 && value <= max;
const boundedNumber = (value, max = Number.MAX_SAFE_INTEGER) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= max;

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
// One saved entry: identity plus optional movie header fields, FData descriptor
// or loose-file fingerprint. Nothing here is file content.
function snapshotEntry(entry) {
  const movie = snapshotMovie(entry.movie);
  return {key: entry.key, name: entry.name, ext: entry.ext, path: entry.path,
    fileId: entry.fileId ?? null, ...(movie ? {movie} : {})};
}

// A saved FData descriptor is pure metadata: the entry's byte range inside its
// archive. It is re-validated against the archive whenever the entry is opened.
const descriptorFields = ["offset", "payload", "packed", "raw", "kind", "id", "type", "flags"];
const descriptorLimit = key => ["kind", "id", "type", "flags"].includes(key) ? 0xffffffff : Number.MAX_SAFE_INTEGER;
function savedDescriptor(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const result = {};
  for (const key of descriptorFields) {
    if (!boundedCount(value[key], descriptorLimit(key))) return null;
    result[key] = value[key];
  }
  if (result.payload < result.offset) return null;
  return result;
}

function savedEntry(entry) {
  if (!entry || !boundedText(entry.key, 256) || !boundedText(entry.name, 512) || !boundedText(entry.path) ||
      !extensions.has(entry.ext) || !(entry.fileId === null || entry.fileId === undefined ||
        (typeof entry.fileId === "string" && /^[0-9a-f]{8}$/i.test(entry.fileId)))) return null;
  const result = {key:entry.key, name:entry.name, ext:entry.ext, path:entry.path, fileId:entry.fileId?.toLowerCase() ?? null};
  if (entry.descriptor !== undefined && entry.descriptor !== null) {
    result.descriptor = savedDescriptor(entry.descriptor);
    if (!result.descriptor) return null;
  }
  if (entry.size !== undefined || entry.lastModified !== undefined) {
    if (!boundedCount(entry.size) || !boundedNumber(entry.lastModified)) return null;
    result.size = entry.size; result.lastModified = entry.lastModified;
  }
  const movie = entry.movie === undefined ? null : snapshotMovie(entry.movie);
  // Only .bin entries carry movie metadata, and every saved .bin is a movie.
  if (entry.movie !== undefined && (entry.ext !== "bin" || !movie)) return null;
  if (entry.ext === "bin" && !movie) return null;
  if (movie) result.movie = movie;
  return result;
}

function savedArchive(value) {
  if (!value || !boundedText(value.path) || !boundedCount(value.size) || !boundedNumber(value.lastModified)) return null;
  return {path:value.path, size:value.size, lastModified:value.lastModified};
}

// An indexed entry keeps its identity plus the descriptor or loose-file
// fingerprint needed to reopen it after a saved-index reuse.
function snapshotIndexEntry(entry) {
  const saved = snapshotEntry(entry);
  if (entry.descriptor) saved.descriptor = entry.descriptor;
  else if (entry.size !== undefined) { saved.size = entry.size; saved.lastModified = entry.lastModified; }
  return saved;
}

export function folderSnapshot(name, entries, complete = false, archives = null, databases = null) {
  if (!boundedText(name, 256) || !Array.isArray(entries) || entries.length > MAX_SAVED_ENTRIES ||
      (archives !== null && (!Array.isArray(archives) || archives.length > MAX_SAVED_ENTRIES)) ||
      (databases !== null && (!Array.isArray(databases) || databases.length > MAX_SAVED_ENTRIES))) {
    throw new Error("The folder index is too large or invalid to remember.");
  }
  // Databases are FData entries, so they only exist beside archive fingerprints.
  if (databases !== null && archives === null) throw new Error("The folder index is too large or invalid to remember.");
  // Version 2 carries per-entry descriptors and archive fingerprints for
  // incremental reuse. Version 3 adds the ktid/kidsobjdb entries so texture
  // databases survive a reuse. A plain metadata index keeps the version 1 shape.
  const version = databases !== null ? 3 : archives !== null ? 2 : 1;
  let result;
  if (version === 1) {
    result = {version:1, name, complete:complete === true, entries: entries.map(snapshotEntry)};
  } else if (version === 2) {
    result = {version:2, name, complete:complete === true, entries: entries.map(snapshotIndexEntry),
      archives: archives.map(archive => ({path:archive.path, size:archive.size, lastModified:archive.lastModified}))};
  } else {
    result = {version:3, name, complete:complete === true, entries: entries.map(snapshotIndexEntry),
      databases: databases.map(snapshotIndexEntry),
      archives: archives.map(archive => ({path:archive.path, size:archive.size, lastModified:archive.lastModified}))};
  }
  if (!readFolderSnapshot(result)) throw new Error("The folder index contains invalid metadata.");
  return result;
}

export function readFolderSnapshot(value) {
  if (!value || ![1, 2, 3].includes(value.version) || !boundedText(value.name, 256) ||
      typeof value.complete !== "boolean" || !Array.isArray(value.entries) ||
      value.entries.length > MAX_SAVED_ENTRIES) return null;
  if (value.version >= 2 && (!Array.isArray(value.archives) || value.archives.length > MAX_SAVED_ENTRIES)) return null;
  if (value.version === 3 && (!Array.isArray(value.databases) || value.databases.length > MAX_SAVED_ENTRIES)) return null;
  const entries = [];
  for (const e of value.entries) {
    const entry = savedEntry(e);
    if (!entry) return null;
    entries.push(entry);
  }
  if (value.version === 1) return {version:1, name:value.name, complete:value.complete, entries};
  const archives = [];
  for (const a of value.archives) {
    const archive = savedArchive(a);
    if (!archive) return null;
    archives.push(archive);
  }
  if (value.version === 2) return {version:2, name:value.name, complete:value.complete, entries, archives};
  const databases = [];
  for (const d of value.databases) {
    const entry = savedEntry(d);
    // Only the database payloads automatic linking needs may be saved here.
    if (!entry || !["ktid", "kidsobjdb"].includes(entry.ext)) return null;
    databases.push(entry);
  }
  return {version:3, name:value.name, complete:value.complete, entries, archives, databases};
}

// Compare index metadata without relying on per-session result keys or traversal order.
function sameIndexEntries(saved, entries) {
  const same = (a, b) => a.name === b.name && a.ext === b.ext && a.path === b.path &&
    (a.fileId ?? null) === (b.fileId ?? null);
  if (entries.every((entry, index) => same(entry, saved[index]))) return true;
  const key = e => JSON.stringify([e.name, e.ext, e.path, e.fileId ?? null]);
  const counts = new Map();
  for (const entry of saved) {
    const id = key(entry); counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  for (const entry of entries) {
    const id = key(entry), count = counts.get(id) ?? 0;
    if (!count) return false;
    counts.set(id, count - 1);
  }
  return true;
}
export function matchesFolderSnapshot(snapshot, name, entries, complete, archives = null, databases = null) {
  if (!snapshot || snapshot.name !== name || snapshot.complete !== complete ||
      !Array.isArray(entries) || snapshot.entries.length !== entries.length) return false;
  if (snapshot.archives != null) {
    if (!Array.isArray(archives) || archives.length !== snapshot.archives.length) return false;
    const saved = new Map(snapshot.archives.map(archive => [archive.path, archive]));
    for (const archive of archives) {
      const prior = saved.get(archive.path);
      if (!prior || prior.size !== archive.size || prior.lastModified !== archive.lastModified) return false;
    }
  }
  if (snapshot.databases != null &&
      (!Array.isArray(databases) || databases.length !== snapshot.databases.length ||
        !sameIndexEntries(snapshot.databases, databases))) return false;
  return sameIndexEntries(snapshot.entries, entries);
}

// Cache-key comparisons shared with the viewer. A malformed record is simply
// not a match (the caller rebuilds); these never throw.
export function sameArchiveFingerprints(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  const byPath = new Map();
  for (const archive of b) {
    if (!archive || typeof archive !== "object" || typeof archive.path !== "string") return false;
    // Duplicate paths would collapse into one map entry and hide a mismatch.
    if (byPath.has(archive.path)) return false;
    byPath.set(archive.path, archive);
  }
  const seen = new Set();
  for (const archive of a) {
    if (!archive || typeof archive !== "object" || typeof archive.path !== "string") return false;
    if (seen.has(archive.path)) return false;
    seen.add(archive.path);
    const other = byPath.get(archive.path);
    if (!other || other.size !== archive.size || other.lastModified !== archive.lastModified) return false;
  }
  return true;
}
export function sameDatabaseOrder(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  // A sparse array has holes that .every() would silently skip.
  if (Object.keys(a).length !== a.length || Object.keys(b).length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (typeof a[i] !== "string" || a[i] !== b[i]) return false;
  return true;
}
export function sameLooseDatabases(a, b) {
  const left = a ?? [], right = b ?? [];
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
  const key = x => x && typeof x === "object" ? JSON.stringify([x.path, x.name, x.size, x.lastModified]) : null;
  // A folder has one entry per path; duplicates are malformed records.
  if (new Set(left.map(x => x?.path)).size !== left.length) return false;
  if (new Set(right.map(x => x?.path)).size !== right.length) return false;
  const counts = new Map();
  for (const x of left) {
    const k = key(x);
    if (k === null) return false;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  for (const x of right) {
    const k = key(x);
    if (k === null) return false;
    const n = counts.get(k) ?? 0;
    if (!n) return false;
    counts.set(k, n - 1);
  }
  return true;
}

// Plan incremental reuse between a saved version 2 snapshot and a newly
// selected folder listing. Listing files are the relevant files in traversal
// order, and paths align with them. Archives are matched by relative path,
// size and last-modified time; loose entries by path, name, size and
// last-modified time. Returns null when the saved index cannot be trusted:
// a version 1 snapshot, a different folder name, a partial index (its
// omissions cannot be verified) or a malformed listing. Removed or changed
// files contribute no reused descriptors and are counted in dropped.
export function planFolderReuse(saved, listing) {
  if (!saved || (saved.version !== 2 && saved.version !== 3) || !Array.isArray(saved.entries) ||
      !Array.isArray(saved.archives) || saved.complete !== true || !listing ||
      !boundedText(listing.name, 256) || saved.name !== listing.name) return null;
  const files = listing.files ?? [], paths = listing.paths ?? [];
  if (!Array.isArray(files) || !Array.isArray(paths) || files.length !== paths.length) return null;
  const archiveByPath = new Map(saved.archives.map(archive => [archive.path, archive]));
  const archiveEntries = new Map(), archiveDatabases = new Map(), looseByPath = new Map();
  for (const entry of saved.entries) {
    if (entry.descriptor) {
      if (!archiveEntries.has(entry.path)) archiveEntries.set(entry.path, []);
      archiveEntries.get(entry.path).push(entry);
    } else looseByPath.set(entry.path + "\u0000" + entry.name, entry);
  }
  // Database entries are archive entries too: they follow their archive.
  for (const entry of saved.databases ?? []) {
    if (!entry.descriptor) continue;
    if (!archiveDatabases.has(entry.path)) archiveDatabases.set(entry.path, []);
    archiveDatabases.get(entry.path).push(entry);
  }
  const plan = {reusedArchives:0, newArchives:[], reusedArchiveEntries:[], reusedDatabaseEntries:[],
    reusedLoose:[], newLoose:[], dropped:0, droppedDatabases:0, removedArchives:0};
  const kept = new Set(), keptDatabases = new Set(), seenArchives = new Set();
  let archiveIndex = 0;
  for (let index = 0; index < files.length; index++) {
    const file = files[index], path = paths[index];
    if (/\.fdata$/i.test(file.name)) {
      seenArchives.add(path);
      const prior = archiveByPath.get(path);
      if (prior && prior.size === file.size && prior.lastModified === file.lastModified) {
        plan.reusedArchives++;
        for (const entry of archiveEntries.get(path) ?? []) { plan.reusedArchiveEntries.push(entry); kept.add(entry); }
        for (const entry of archiveDatabases.get(path) ?? []) { plan.reusedDatabaseEntries.push(entry); keptDatabases.add(entry); }
      } else plan.newArchives.push({file, path, index:archiveIndex});
      archiveIndex++;
    } else {
      const prior = looseByPath.get(path + "\u0000" + file.name);
      if (prior && prior.size === file.size && prior.lastModified === file.lastModified) {
        plan.reusedLoose.push({entry:prior, file, path});
        kept.add(prior);
      } else plan.newLoose.push({file, path});
    }
  }
  for (const entry of saved.entries) if (!kept.has(entry)) plan.dropped++;
  for (const entry of saved.databases ?? []) if (!keptDatabases.has(entry)) plan.droppedDatabases++;
  plan.removedArchives = saved.archives.filter(archive => !seenArchives.has(archive.path)).length;
  return plan;
}

// Session records restore the last asset, camera, motion and texture
// selection. Every field is validated, bounded and metadata-only: there is no
// field for file contents, File objects or binary buffers.
const inRange = (value, min, max) => typeof value === "number" && Number.isFinite(value) &&
  value >= min && value <= max;
export function readSessionRecord(value) {
  if (!value || typeof value !== "object" || Array.isArray(value) || value.version !== 1) return null;
  if (!boundedText(value.folderName, 256)) return null;
  if (typeof value.restoreEnabled !== "boolean" || !inRange(value.savedAt, 0, Number.MAX_SAFE_INTEGER)) return null;
  let asset = null;
  if (value.asset !== null && value.asset !== undefined) {
    const a = value.asset;
    if (!a || typeof a.path !== "string" || !a.path.length || a.path.length > 4096 ||
        typeof a.name !== "string" || !a.name.length || a.name.length > 512 ||
        typeof a.ext !== "string" || !extensions.has(a.ext) ||
        !(a.fileId === null || a.fileId === undefined ||
          (typeof a.fileId === "string" && /^[0-9a-f]{8}$/i.test(a.fileId))) ||
        !(a.offset == null || inRange(a.offset,0,Number.MAX_SAFE_INTEGER) && Number.isSafeInteger(a.offset))) return null;
    asset = {path:a.path, name:a.name, ext:a.ext, fileId:a.fileId?.toLowerCase() ?? null,
      ...(a.offset!=null?{offset:a.offset}:{})};
  }
  let camera = null;
  if (value.camera !== null && value.camera !== undefined) {
    const c = value.camera;
    if (!c || !inRange(c.yaw, -1e6, 1e6) || !inRange(c.pitch, -2, 2) || !inRange(c.distance, 0.001, 1000) ||
        !Array.isArray(c.pan) || c.pan.length !== 3 || !c.pan.every(n => inRange(n, -1e6, 1e6))) return null;
    camera = {yaw:c.yaw, pitch:c.pitch, distance:c.distance, pan:[...c.pan]};
  }
  // A clip reference is a name plus where it came from; path is only a
  // folder-relative locator, never file contents.
  const readClip = value => {
    if (value === null || value === undefined) return null;
    if (!value || !boundedText(value.clip, 512) || !["folder", "file"].includes(value.source) ||
        !(value.path === null || value.path === undefined || boundedText(value.path))) return undefined;
    return {clip:value.clip, source:value.source, path:value.path ?? null};
  };
  let motion = null;
  if (value.motion !== null && value.motion !== undefined) {
    const m = value.motion, blend = readClip(m?.blend);
    if (!m || !boundedText(m.clip, 512) || !["folder", "file"].includes(m.source) ||
        !(m.path === null || m.path === undefined || boundedText(m.path)) || blend === undefined ||
        !inRange(m.frame, 0, 1e9) || !inRange(m.blendWeight, 0, 1) ||
        typeof m.loop !== "boolean" || typeof m.camera !== "boolean") return null;
    motion = {clip:m.clip, source:m.source, path:m.path ?? null, blend,
      frame:m.frame, blendWeight:m.blendWeight, loop:m.loop, camera:m.camera};
  }
  let texture = null;
  if (value.texture !== null && value.texture !== undefined) {
    const t = value.texture;
    if (!t || !boundedCount(t.index, 1e6) || !boundedCount(t.slice, 1e6)) return null;
    if (t.mode !== undefined && !["auto", "manual"].includes(t.mode)) return null;
    let surface = null;
    if (typeof t.surface === "string") {
      // Legacy transient item ID: it cannot be resolved after a reload, so it
      // is not kept.
      if (t.surface.length > 256) return null;
    } else if (t.surface !== null && t.surface !== undefined) {
      const s = t.surface;
      if (!s || !(s.path === null || s.path === undefined || boundedText(s.path)) ||
          !boundedText(s.name, 512) ||
          !(s.fileId === null || s.fileId === undefined ||
            (typeof s.fileId === "string" && /^[0-9a-f]{8}$/i.test(s.fileId))) ||
          !boundedCount(s.index, 1e6) || !boundedCount(s.slice, 1e6)) return null;
      // Stable identity only: no transient library item ID and no file contents.
      surface = {path:s.path ?? null, name:s.name, fileId:s.fileId?.toLowerCase() ?? null,
        index:s.index, slice:s.slice};
    }
    texture = {index:t.index, slice:t.slice, surface, ...(t.mode !== undefined ? {mode:t.mode} : {})};
  }
  let panel = null;
  if (value.panel !== null && value.panel !== undefined) {
    // Reserved for the resizable panels planned in a later phase.
    const p = value.panel;
    if (!p || !inRange(p.width, 0, 100000) || !inRange(p.height, 0, 100000)) return null;
    panel = {width:p.width, height:p.height};
  }
  let workspace = null;
  if (value.workspace !== null && value.workspace !== undefined) {
    // Reserved for the workspace mode planned in a later phase.
    if (typeof value.workspace !== "string" || value.workspace.length > 64) return null;
    workspace = value.workspace;
  }
  return {version:1, folderName:value.folderName, asset, camera, motion, texture, panel, workspace,
    restoreEnabled:value.restoreEnabled, savedAt:value.savedAt};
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
      // Version 3 adds the session record beside the folder record; the
      // upgrade creates no store for an existing database, so the saved folder
      // record is never rewritten by it.
      try { request = factory.open("eigetsu-folder-v1", 3); }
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
              // Forget removes the saved session and object index atomically with
              // the folder index so a later reload cannot restore data from a
              // forgotten folder.
              for (const key of ["session", "object-index"]) {
                const deleted = store.delete(key);
                deleted.onerror = () => { failure = deleted.error; };
              }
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
  async function sessionRead() {
    const db = await open();
    return new Promise((resolve, reject) => {
      let tx, value, failure;
      try {
        tx = db.transaction("folder", "readonly");
        const request = tx.objectStore("folder").get("session");
        request.onsuccess = () => { value = request.result; };
        request.onerror = () => { failure = request.error; };
        tx.oncomplete = () => {
          db.close();
          try { resolve(readSessionRecord(value)); } catch (error) { reject(error); }
        };
        tx.onabort = () => { db.close(); reject(failure || tx.error || new Error("Storage read failed.")); };
      } catch (error) {
        try { tx?.abort(); } catch {}
        db.close(); reject(error);
      }
    });
  }
  // Session data follows the folder record: it is refused after a Forget
  // tombstone and when the folder revision changed since the session was
  // captured, so a stale tab cannot resurrect forgotten data. expectedRevision
  // is the folder revision the record belongs to; null skips only that check.
  async function sessionWrite(record, expectedRevision = null) {
    const clean = readSessionRecord(record);
    if (!clean) throw new Error("Invalid session record.");
    const expected = Number.isSafeInteger(expectedRevision) && expectedRevision >= 0 ? expectedRevision : null;
    const db = await open();
    return new Promise((resolve, reject) => {
      let tx, failure, result;
      try {
        tx = db.transaction("folder", "readwrite");
        const store = tx.objectStore("folder"), folderRead = store.get("remembered");
        folderRead.onerror = () => { failure = folderRead.error; };
        folderRead.onsuccess = () => {
          try {
            const previous = folderRead.result, revision = revisionOf(previous);
            if (!remembers(previous)) {
              result = {saved:false, reason:"forgotten", revision};
              return;
            }
            if (expected !== null && expected !== revision) {
              result = {saved:false, reason:"stale", revision};
              return;
            }
            const read = store.get("session");
            read.onerror = () => { failure = read.error; };
            read.onsuccess = () => {
              try {
                const saved = readSessionRecord(read.result);
                // Last-writer-wins would silently drop a newer session written
                // by another tab. A save older than the stored one is refused.
                if (saved && saved.savedAt > clean.savedAt) {
                  result = {saved:false, reason:"newer", savedAt:saved.savedAt};
                  return;
                }
                const request = store.put(clean, "session");
                request.onerror = () => { failure = request.error; };
                result = {saved:true};
              } catch (error) { failure = error; try { tx.abort(); } catch {} }
            };
          } catch (error) { failure = error; try { tx.abort(); } catch {} }
        };
        tx.oncomplete = () => { db.close(); resolve(result); };
        tx.onabort = () => { db.close(); reject(failure || tx.error || new Error("Storage write failed.")); };
      } catch (error) {
        try { tx?.abort(); } catch {}
        db.close(); reject(error);
      }
    });
  }
  // The object index is a metadata-only cache beside the folder record. It is
  // keyed and validated by the app; the store only persists it atomically.
  async function objectIndexRead() {
    const db = await open();
    return new Promise((resolve, reject) => {
      let tx, value, failure;
      try {
        tx = db.transaction("folder", "readonly");
        const request = tx.objectStore("folder").get("object-index");
        request.onsuccess = () => { value = request.result; };
        request.onerror = () => { failure = request.error; };
        tx.oncomplete = () => { db.close(); resolve(value ?? null); };
        tx.onabort = () => { db.close(); reject(failure || tx.error || new Error("Storage read failed.")); };
      } catch (error) {
        try { tx?.abort(); } catch {}
        db.close(); reject(error);
      }
    });
  }
  // The object index follows the folder record like the session: it is refused
  // after a Forget tombstone and when the folder revision changed since the
  // index was captured, so a late save cannot recreate forgotten data.
  async function objectIndexWrite(value, expectedRevision = null) {
    const expected = Number.isSafeInteger(expectedRevision) && expectedRevision >= 0 ? expectedRevision : null;
    const db = await open();
    return new Promise((resolve, reject) => {
      let tx, failure, result;
      try {
        tx = db.transaction("folder", "readwrite");
        const store = tx.objectStore("folder"), folderRead = store.get("remembered");
        folderRead.onerror = () => { failure = folderRead.error; };
        folderRead.onsuccess = () => {
          try {
            const previous = folderRead.result, revision = revisionOf(previous);
            if (!remembers(previous)) {
              result = {saved:false, reason:"forgotten", revision};
              return;
            }
            if (expected !== null && expected !== revision) {
              result = {saved:false, reason:"stale", revision};
              return;
            }
            const request = store.put(value, "object-index");
            request.onerror = () => { failure = request.error; };
            result = {saved:true};
          } catch (error) { failure = error; try { tx.abort(); } catch {} }
        };
        tx.oncomplete = () => { db.close(); resolve(result); };
        tx.onabort = () => { db.close(); reject(failure || tx.error || new Error("Storage write failed.")); };
      } catch (error) {
        try { tx?.abort(); } catch {}
        db.close(); reject(error);
      }
    });
  }
  async function objectIndexDelete() {
    const db = await open();
    return new Promise((resolve, reject) => {
      let tx, failure;
      try {
        tx = db.transaction("folder", "readwrite");
        const request = tx.objectStore("folder").delete("object-index");
        request.onerror = () => { failure = request.error; };
        tx.oncomplete = () => { db.close(); resolve(true); };
        tx.onabort = () => { db.close(); reject(failure || tx.error || new Error("Storage write failed.")); };
      } catch (error) {
        try { tx?.abort(); } catch {}
        db.close(); reject(error);
      }
    });
  }
  async function sessionDelete() {
    const db = await open();
    return new Promise((resolve, reject) => {
      let tx, failure;
      try {
        tx = db.transaction("folder", "readwrite");
        const request = tx.objectStore("folder").delete("session");
        request.onerror = () => { failure = request.error; };
        tx.oncomplete = () => { db.close(); resolve(true); };
        tx.onabort = () => { db.close(); reject(failure || tx.error || new Error("Storage write failed.")); };
      } catch (error) {
        try { tx?.abort(); } catch {}
        db.close(); reject(error);
      }
    });
  }
  // Explicit movie bookmarks share the viewer's local database. They are
  // independent of the optional game-folder index and contain no media bytes.
  async function movieLinkRecord(operation, id, value = null) {
    if (typeof id !== "string" || !/^[a-z0-9-]{1,128}$/.test(id)) throw new Error("Invalid bookmark ID.");
    const db = await open();
    return new Promise((resolve, reject) => {
      let tx, result, failure;
      try {
        tx = db.transaction("folder", operation === "read" ? "readonly" : "readwrite");
        const store = tx.objectStore("folder"), key = "movie-link:" + id;
        const request = operation === "read" ? store.get(key) :
          operation === "delete" ? store.delete(key) : store.put(value, key);
        request.onsuccess = () => { result = request.result ?? null; };
        request.onerror = () => { failure = request.error; };
        tx.oncomplete = () => { db.close(); resolve(result); };
        tx.onabort = () => { db.close(); reject(failure || tx.error || new Error("Bookmark storage failed.")); };
      } catch (error) {
        try { tx?.abort(); } catch {}
        db.close(); reject(error);
      }
    });
  }
  return {
    state,
    loadMovieLink(id) { return movieLinkRecord("read", id); },
    saveMovieLink(id, value) { return movieLinkRecord("write", id, value); },
    clearMovieLink(id) { return movieLinkRecord("delete", id); },
    revision:currentRevision,
    async load() { return (await state()).record; },
    async loadSession() { return sessionRead(); },
    async saveSession(record, expectedRevision = null) { return sessionWrite(record, expectedRevision); },
    async clearSession() { return sessionDelete(); },
    async loadObjectIndex() { return objectIndexRead(); },
    async saveObjectIndex(value, expectedRevision = null) { return objectIndexWrite(value, expectedRevision); },
    async clearObjectIndex() { return objectIndexDelete(); },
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
