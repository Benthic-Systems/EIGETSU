// SPDX-License-Identifier: GPL-3.0-only
// Metadata-only persistence for library Favorites and Recent groups.

export const MAX_RECENT_ENTRIES = 20;
export const MAX_FAVORITES = 2000;

export function createLatestReadGuard(){
  let latest=0;
  return {
    begin(){return ++latest;},
    isCurrent(request){return request===latest;},
    commit(request,apply){
      if(request!==latest)return false;
      apply();
      return true;
    },
  };
}

// Both the list and toggle refresh replace the same identity set.
export function createFavoriteIdentityReader(store, identities){
  const reads=createLatestReadGuard();
  return {
    async loadFavorites(){
      const request=reads.begin();
      const rows=await store.loadFavorites();
      reads.commit(request,()=>{
        identities.clear();
        for(const row of rows)identities.add(row.identity);
      });
      return rows;
    },
  };
}

const extensions = new Set(["g1m","g1t","ktid","kidsobjdb","g1a","g2a","g1s","g1e","efpl","g1mx","g1p","g1cox","grp","133d2c3b","swg","g1em","rigbin","kidsrender","kidstask","5b2970fc","texinfo","mtl","g1co","kts","ktsr","srsa","sgcbin","file","kscl","bin","2a7f3f74","g1n","1a6300fd","sclshape","6dbd6ea6"]);
const boundedText = (value, limit) => typeof value === "string" && value.length > 0 && value.length <= limit;
const boundedCount = (value, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(value) && value >= 0 && value <= max;
const boundedNumber = (value, max = Number.MAX_SAFE_INTEGER) => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= max;
const kinds = new Set(["folder","catalog","demo"]);

function savedDescriptor(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const fields = ["offset","payload","packed","raw","kind","id","type","flags"];
  const limits = {kind:0xffffffff,id:0xffffffff,type:0xffffffff,flags:0xffffffff};
  const result = {};
  for (const key of fields) {
    if (!boundedCount(value[key], limits[key] ?? Number.MAX_SAFE_INTEGER)) return null;
    result[key] = value[key];
  }
  if (result.payload < result.offset) return null;
  return result;
}

function normalizeCommon(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  if (!boundedText(value.identity, 256)) return null;
  if (!kinds.has(value.kind)) return null;
  if (!boundedText(value.name, 512)) return null;
  const folderName = value.folderName === null || value.folderName === undefined
    ? null : (boundedText(value.folderName, 256) ? value.folderName : null);
  if (value.folderName !== null && value.folderName !== undefined && folderName === null) return null;
  if (value.kind === "folder" && !folderName) return null;
  if (value.kind !== "folder" && folderName !== null) return null;
  let ext = null;
  if (value.ext !== undefined && value.ext !== null) {
    if (typeof value.ext !== "string" || !extensions.has(value.ext.toLowerCase())) return null;
    ext = value.ext.toLowerCase();
  }
  let path = null;
  if (value.path !== undefined && value.path !== null) {
    if (!boundedText(value.path, 4096)) return null;
    path = value.path;
  }
  let fileId = null;
  if (value.fileId !== undefined && value.fileId !== null) {
    if (typeof value.fileId !== "string" || !/^[0-9a-f]{8}$/i.test(value.fileId)) return null;
    fileId = value.fileId.toLowerCase();
  }
  let descriptor = undefined;
  if (value.descriptor !== undefined && value.descriptor !== null) {
    descriptor = savedDescriptor(value.descriptor);
    if (!descriptor) return null;
  }
  let size = undefined;
  if (value.size !== undefined && value.size !== null) {
    if (!boundedCount(value.size)) return null;
    size = value.size;
  }
  let lastModified = undefined;
  if (value.lastModified !== undefined && value.lastModified !== null) {
    if (!boundedNumber(value.lastModified)) return null;
    lastModified = value.lastModified;
  }
  for (const key of Object.keys(value)) {
    const v = value[key];
    if (v instanceof ArrayBuffer || ArrayBuffer.isView(v) || v instanceof Blob || v instanceof File) return null;
  }
  return {identity:value.identity, kind:value.kind, name:value.name, folderName,
    ext, path, fileId, descriptor, size, lastModified};
}

export function readFavorite(value) {
  const base = normalizeCommon(value);
  if (!base) return null;
  const createdAt = boundedNumber(value?.createdAt) ? value.createdAt : Date.now();
  return {...base, createdAt};
}

export function readRecent(value) {
  const base = normalizeCommon(value);
  if (!base) return null;
  const openedAt = boundedNumber(value?.openedAt) ? value.openedAt : Date.now();
  return {...base, openedAt};
}

export function addFavorite(list, record) {
  const clean = readFavorite(record);
  if (!clean) return Array.isArray(list) ? list.map(readFavorite).filter(Boolean) : [];
  const base = Array.isArray(list) ? list.map(readFavorite).filter(Boolean) : [];
  if (base.some(item => item.identity === clean.identity)) return base;
  return [...base, clean].slice(0, MAX_FAVORITES);
}

export function removeFavorite(list, identity) {
  const base = Array.isArray(list) ? list.map(readFavorite).filter(Boolean) : [];
  return base.filter(item => item.identity !== identity);
}

export function isFavorite(list, identity) {
  const base = Array.isArray(list) ? list.map(readFavorite).filter(Boolean) : [];
  return base.some(item => item.identity === identity);
}

export function recordRecent(list, record) {
  const clean = readRecent(record);
  if (!clean) return Array.isArray(list) ? list.map(readRecent).filter(Boolean) : [];
  const base = Array.isArray(list) ? list.map(readRecent).filter(Boolean) : [];
  const filtered = base.filter(item => item.identity !== clean.identity);
  return [clean, ...filtered].slice(0, MAX_RECENT_ENTRIES);
}

export function validateFolderIdentity(record, folderName, entries) {
  if (!record || record.kind !== "folder") return record?.kind === "catalog" || record?.kind === "demo";
  if (record.folderName !== folderName) return false;
  if (!Array.isArray(entries)) return false;
  return entries.some(entry => {
    // Display names may be personal labels. The path and source metadata identify the file.
    if (entry.path !== record.path) return false;
    if (record.descriptor) {
      return !!entry.descriptor && entry.descriptor.offset === record.descriptor.offset &&
        entry.descriptor.packed === record.descriptor.packed &&
        entry.descriptor.raw === record.descriptor.raw &&
        entry.descriptor.id === record.descriptor.id &&
        entry.descriptor.type === record.descriptor.type;
    }
    if (record.size !== undefined || record.lastModified !== undefined) {
      if (entry.size !== record.size || entry.lastModified !== record.lastModified) return false;
    }
    return true;
  });
}

export function createFavoritesRecentStore(factory) {
  if (arguments.length === 0) {
    try { factory = globalThis.indexedDB; } catch { factory = null; }
  }
  const DB_NAME = "eigetsu-favorites-recent-v1";
  const DB_VERSION = 1;
  let dbPromise = null;
  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!factory) { reject(new Error("Browser storage is unavailable.")); return; }
      let request;
      try { request = factory.open(DB_NAME, DB_VERSION); }
      catch (error) { reject(error); return; }
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("favorites")) db.createObjectStore("favorites", {keyPath:"identity"});
        if (!db.objectStoreNames.contains("recent")) db.createObjectStore("recent", {keyPath:"identity"});
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); dbPromise = null; };
        resolve(db);
      };
      request.onerror = () => reject(request.error || new Error("Unable to open browser storage."));
      request.onblocked = () => reject(new Error("Browser storage is blocked."));
    });
    dbPromise.catch(() => { dbPromise = null; });
    return dbPromise;
  }
  function run(storeName, mode, action) {
    return open().then(db => new Promise((resolve, reject) => {
      let tx, request;
      try {
        tx = db.transaction(storeName, mode);
        request = action(tx.objectStore(storeName));
      } catch (error) { reject(error); return; }
      tx.oncomplete = () => resolve(request?.result);
      tx.onerror = () => reject(tx.error || request?.error || new Error("Storage request failed."));
      tx.onabort = () => reject(tx.error || new Error("Storage request aborted."));
    }));
  }
  async function loadAll(storeName) {
    const records = await run(storeName, "readonly", store => store.getAll());
    const rows = Array.isArray(records) ? records : [];
    if (storeName !== "recent") return rows.map(readFavorite).filter(Boolean);
    // getAll() returns identity key order; Recent must be newest-first by
    // openedAt with a deterministic identity tie-break, capped at 20.
    const openedAtOf = value => boundedNumber(value?.openedAt) ? value.openedAt : 0;
    const identityOf = value => String(value?.identity ?? "");
    return rows.slice()
      .sort((a, b) => openedAtOf(b) - openedAtOf(a) ||
        (identityOf(a) < identityOf(b) ? -1 : identityOf(a) > identityOf(b) ? 1 : 0))
      .map(readRecent).filter(Boolean)
      .slice(0, MAX_RECENT_ENTRIES);
  }
  return {
    async loadFavorites() { return loadAll("favorites"); },
    async saveFavorite(record) {
      const clean = readFavorite(record);
      if (!clean) throw new Error("Invalid favorite record.");
      await run("favorites", "readwrite", store => store.put(clean));
      return clean;
    },
    async removeFavorite(identity) {
      await run("favorites", "readwrite", store => store.delete(identity));
      return true;
    },
    async loadRecent() { return loadAll("recent"); },
    async recordRecent(record) {
      const clean = readRecent(record);
      if (!clean) throw new Error("Invalid recent record.");
      const all = await loadAll("recent");
      const merged = recordRecent(all, clean);
      const db = await open();
      await new Promise((resolve, reject) => {
        let tx;
        try {
          tx = db.transaction("recent", "readwrite");
          const store = tx.objectStore("recent");
          store.clear();
          for (const item of merged) store.put(item);
        } catch (error) { reject(error); return; }
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error || new Error("Storage write failed."));
        tx.onabort = () => reject(tx.error || new Error("Storage write aborted."));
      });
      return merged;
    },
    async clearRecent() {
      await run("recent", "readwrite", store => store.clear());
      return true;
    }
  };
}
