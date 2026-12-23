// SPDX-License-Identifier: GPL-3.0-only
// Bounded, memory-only LRU cache for decoded texture images. Decoded pixels are
// never persisted: the cache lives in the page and is cleared with the folder.
export const TEXTURE_CACHE_VERSION = 1;
export const TEXTURE_CACHE_BYTES = 128 * 1024 * 1024;

export class TextureCache {
  constructor(maxBytes = TEXTURE_CACHE_BYTES) {
    if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) throw new Error("Invalid texture cache budget.");
    this.maxBytes = maxBytes;
    this.bytes = 0;
    this.hits = 0;
    this.misses = 0;
    this.evictions = 0;
    // Map insertion order is the least-recently-used order.
    this.entries = new Map();
  }
  get(key) {
    const entry = this.entries.get(key);
    if (!entry) { this.misses++; return null; }
    // Refresh recency.
    this.entries.delete(key);
    this.entries.set(key, entry);
    this.hits++;
    return entry.value;
  }
  set(key, value) {
    const bytes = value?.rgba?.byteLength ?? 0;
    if (typeof key !== "string" || !key.length || !Number.isSafeInteger(bytes) || bytes <= 0) return false;
    // An entry larger than the whole budget would evict everything else.
    if (bytes > this.maxBytes) return false;
    const prior = this.entries.get(key);
    if (prior) { this.entries.delete(key); this.bytes -= prior.bytes; }
    while (this.bytes + bytes > this.maxBytes && this.entries.size) {
      const oldest = this.entries.keys().next().value;
      const entry = this.entries.get(oldest);
      this.entries.delete(oldest);
      this.bytes -= entry.bytes;
      this.evictions++;
    }
    this.entries.set(key, {value, bytes});
    this.bytes += bytes;
    return true;
  }
  clear() {
    this.entries.clear();
    this.bytes = 0;
  }
  stats() {
    return {entries:this.entries.size, bytes:this.bytes, maxBytes:this.maxBytes,
      hits:this.hits, misses:this.misses, evictions:this.evictions};
  }
}

// Stable identity of one decoded texture: the folder, the source entry's bytes
// (a saved FData descriptor or loose-file fingerprint) and the decoder version.
// Transient library item IDs are never part of the key.
// A standalone texture without a content hash still needs a unique identity:
// name and size alone collide. The identity is per item object, in memory only.
const itemIdentities = new WeakMap();
let nextItemIdentity = 1;
function itemIdentity(item) {
  if (!item || typeof item !== "object") return "";
  let id = itemIdentities.get(item);
  if (!id) { id = nextItemIdentity++; itemIdentities.set(item, id); }
  return "item-" + id;
}
// Identity of one folder entry's bytes: its path and name plus either the
// saved FData descriptor or the loose-file fingerprint. Automatic linking
// stamps this on its items, so the same source keeps one identity across
// models and re-opens instead of a per-item WeakMap identity.
export function folderEntryIdentity(entry) {
  if (!entry) return "";
  return [entry.path, entry.name,
    entry.descriptor
      ? [entry.descriptor.offset, entry.descriptor.packed, entry.descriptor.raw,
        entry.descriptor.id, entry.descriptor.type].join(":")
      : (entry.size ?? "") + ":" + (entry.lastModified ?? "")].join("|");
}
export function textureCacheKey({folderName = "", entry = null, item = null, index = 0, slice = 0} = {}) {
  // The folder is always part of the key, whichever source identity is used.
  const source = entry
    ? [folderName, folderEntryIdentity(entry)].join("|")
    : item?.sourceKey
      ? [folderName, item.sourceKey].join("|")
      : ["nosource", folderName, item?.name ?? "", item?.size ?? "", item?.sha256 || itemIdentity(item)].join("|");
  return source + "|" + index + "|" + slice + "|v" + TEXTURE_CACHE_VERSION;
}

// The viewer shares one cache; a folder change clears it.
export const textureCache = new TextureCache(TEXTURE_CACHE_BYTES);
