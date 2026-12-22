// SPDX-License-Identifier: GPL-3.0-only
// IndexedDB persistence for viewer-only mesh-group visibility sets.
//
// Records live in their own database, logically separate from decoded asset
// metadata and from the folder index: clearing one never touches the other.
// Saved sets are keyed per model (content identity plus a geometry
// fingerprint), and the "Remember last selection" preference stores the last
// mask per model beside them.
import {validateSavedSet} from "./mesh-groups.js";

const DB_NAME = "eigetsu-mesh-groups-v1", DB_VERSION = 1, SET_STORE = "sets", PREF_STORE = "prefs";
const MAX_SETS_PER_MODEL = 100;
let database = null;

export function meshGroupStorageAvailable() {
  try { return !!globalThis.indexedDB; } catch { return false; }
}

function openDatabase() {
  if (database) return database;
  database = new Promise((resolve, reject) => {
    if (!meshGroupStorageAvailable()) { reject(new Error("Browser storage is unavailable; visibility sets cannot be saved.")); return; }
    let request;
    try { request = globalThis.indexedDB.open(DB_NAME, DB_VERSION); }
    catch (error) { reject(error); return; }
    request.onupgradeneeded = () => {
      const db = request.result;
      // The stored record is exactly the documented schema; its composite
      // key is (modelKey, name), and the index lists one model's sets.
      if (!db.objectStoreNames.contains(SET_STORE))
        db.createObjectStore(SET_STORE, {keyPath: ["modelKey", "name"]}).createIndex("modelKey", "modelKey");
      if (!db.objectStoreNames.contains(PREF_STORE)) db.createObjectStore(PREF_STORE);
    };
    request.onsuccess = () => {
      const db = request.result;
      // Another tab upgraded or deleted the database: drop this handle and
      // reopen lazily instead of writing through a stale connection.
      db.onversionchange = () => { db.close(); database = null; };
      resolve(db);
    };
    request.onerror = () => reject(request.error ?? new Error("Unable to open browser storage."));
    request.onblocked = () => reject(new Error("Browser storage is blocked by another tab."));
  });
  // A failed or blocked open must not poison every later attempt.
  database.catch(() => { database = null; });
  return database;
}

function run(storeName, mode, action) {
  return openDatabase().then(db => new Promise((resolve, reject) => {
    let transaction, request;
    try {
      transaction = db.transaction(storeName, mode);
      request = action(transaction.objectStore(storeName));
    } catch (error) { reject(error); return; }
    transaction.oncomplete = () => resolve(request?.result);
    transaction.onerror = () => reject(transaction.error ?? request?.error ?? new Error("Browser storage request failed."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Browser storage request was aborted."));
  }));
}

export function lastSelectionKey(modelKey) {
  return "last:" + modelKey;
}

// Saved sets for one model, validated and ordered by name. A record from a
// newer schema or with a malformed identity is dropped, never guessed at.
export async function listMeshGroupSets(modelKey) {
  const records = await run(SET_STORE, "readonly", store => store.index("modelKey").getAll(modelKey));
  return (Array.isArray(records) ? records : []).flatMap(record => {
    const value = validateSavedSet(record);
    return value ? [{...value, id: value.modelKey + "\u0000" + value.name}] : [];
  }).sort((a, b) => a.name.localeCompare(b.name));
}

export async function saveMeshGroupSet(record) {
  const value = validateSavedSet(record);
  if (!value) throw new Error("The visibility set is invalid.");
  const existing = await listMeshGroupSets(value.modelKey);
  if (!existing.some(set => set.name === value.name) && existing.length >= MAX_SETS_PER_MODEL)
    throw new Error("This model already has " + MAX_SETS_PER_MODEL + " saved visibility sets; delete one first.");
  await run(SET_STORE, "readwrite", store => store.put(value));
  return {...value, id: value.modelKey + "\u0000" + value.name};
}

export async function deleteMeshGroupSet(modelKey, name) {
  await run(SET_STORE, "readwrite", store => store.delete([modelKey, name]));
}

export async function readMeshGroupPref(key) {
  return run(PREF_STORE, "readonly", store => store.get(key));
}

export async function writeMeshGroupPref(key, value) {
  await run(PREF_STORE, "readwrite", store => value === undefined ? store.delete(key) : store.put(value, key));
}
