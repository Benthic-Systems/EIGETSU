// SPDX-License-Identifier: GPL-3.0-only
// On-demand, memory-only thumbnails for the linked-textures list.
// A thumbnail is generated only when its row is brought into view or clicked;
// nothing scans the texture library and no thumbnail pixels are ever persisted.
import {InFlight} from "./inflight.js";
import {textureCache, textureCacheKey} from "./texture-cache.js";

export const THUMBNAIL_SIZE = 64;
export const THUMBNAIL_MAX_BYTES = 4 * 1024 * 1024;
export const THUMBNAIL_CONCURRENCY = 2;
export const THUMBNAIL_VERSION = 1;
export const THUMBNAIL_PREFERENCE_KEY = "eigetsu.texture-thumbnails.v1";

export function thumbnailKey(textureKey, size = THUMBNAIL_SIZE) {
  return textureKey + "|thumb" + size + "|v" + THUMBNAIL_VERSION;
}

// Bounded LRU of encoded thumbnails. Bytes measure retained data-URL text,
// which bounds both the string memory and the decoded thumbnail pixel memory.
export class ThumbnailCache {
  constructor(maxBytes = THUMBNAIL_MAX_BYTES, onEvict = null) {
    if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) throw new Error("Invalid thumbnail cache budget.");
    this.maxBytes = maxBytes;
    this.bytes = 0;
    this.hits = 0;
    this.misses = 0;
    this.evictions = 0;
    this.onEvict = onEvict;
    this.entries = new Map();
  }
  get(key) {
    const entry = this.entries.get(key);
    if (!entry) { this.misses++; return null; }
    this.entries.delete(key);
    this.entries.set(key, entry);
    this.hits++;
    return entry.value;
  }
  set(key, value) {
    if (typeof key !== "string" || !key.length || typeof value !== "string" || !value.length) return false;
    const bytes = value.length;
    if (bytes > this.maxBytes) return false;
    const prior = this.entries.get(key);
    if (prior) { this.entries.delete(key); this.bytes -= prior.bytes; }
    while (this.bytes + bytes > this.maxBytes && this.entries.size) {
      const oldest = this.entries.keys().next().value;
      const evicted = this.entries.get(oldest);
      this.entries.delete(oldest);
      this.bytes -= evicted.bytes;
      this.evictions++;
      this.onEvict?.(oldest);
    }
    this.entries.set(key, {value, bytes});
    this.bytes += bytes;
    return true;
  }
  clear() {
    for (const key of this.entries.keys()) this.onEvict?.(key);
    this.entries.clear();
    this.bytes = 0;
  }
  stats() {
    return {entries:this.entries.size, bytes:this.bytes, maxBytes:this.maxBytes,
      hits:this.hits, misses:this.misses, evictions:this.evictions};
  }
}

// Nearest-centre RGBA8 downsample; pure so it works without a DOM.
export function downsampleRGBA(image, size = THUMBNAIL_SIZE) {
  const {width, height, rgba} = image ?? {};
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0 ||
      size <= 0 || !rgba || rgba.length < width * height * 4) return null;
  const out = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    const sy = Math.min(height - 1, Math.floor((y + 0.5) * height / size));
    for (let x = 0; x < size; x++) {
      const sx = Math.min(width - 1, Math.floor((x + 0.5) * width / size));
      const src = (sy * width + sx) * 4, dst = (y * size + x) * 4;
      out[dst] = rgba[src]; out[dst + 1] = rgba[src + 1];
      out[dst + 2] = rgba[src + 2]; out[dst + 3] = rgba[src + 3];
    }
  }
  return out;
}

export function createBrowserThumbnailEncoder(size = THUMBNAIL_SIZE) {
  return rgba => {
    if (!rgba || typeof document === "undefined") return null;
    const canvas = document.createElement("canvas");
    canvas.width = size; canvas.height = size;
    try {
      const context = canvas.getContext("2d");
      if (!context) return null;
      context.putImageData(new ImageData(new Uint8ClampedArray(rgba), size, size), 0, 0);
      return canvas.toDataURL("image/png");
    } finally {
      canvas.width = 0; canvas.height = 0;
    }
  };
}

const defaultYield = () => new Promise(resolve => {
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => setTimeout(resolve, 0));
  else setTimeout(resolve, 0);
});

// decode(item, index, slice) must be side-effect free with respect to the
// texture cache and the renderer (the app supplies it). Scheduler runs idle
// work with bounded concurrency; generation cancels obsolete model work.
export function createThumbnailManager({
  decode, encode, scheduler, contexts, cache = new ThumbnailCache(),
  inFlight = new InFlight(), size = THUMBNAIL_SIZE, yieldFn = defaultYield,
  enabled = () => true
} = {}) {
  let generation = 0;
  let requests = 0, generated = 0, cancelled = 0, skipped = 0, active = 0, peakActive = 0;
  const times = [];
  const now = () => typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();

  function cancel() {
    generation++;
    cache.clear();
    inFlight.clear();
    contexts?.bumpScope();
  }

  function request(textureKey, descriptor) {
    if (!enabled() || !decode || !encode) { skipped++; return Promise.resolve(null); }
    const key = thumbnailKey(textureKey, size);
    const cached = cache.get(key);
    if (cached) return Promise.resolve(cached);
    const existing = inFlight.tasks.get(key);
    if (existing) return existing;
    requests++;
    const gen = generation;
    const context = contexts?.capture();
    return inFlight.run(key, async () => {
      if (!scheduler) return null;
      const value = await scheduler.schedule(async valid => {
        if (gen !== generation) { cancelled++; return null; }
        // Yield a frame before touching pixels so model loading and rendering
        // always get the foreground turn.
        await yieldFn();
        if (gen !== generation || (valid && !valid())) { cancelled++; return null; }
        active++; peakActive = Math.max(peakActive, active);
        const started = now();
        try {
          const image = await decode(descriptor?.item, descriptor?.index ?? 0, descriptor?.slice ?? 0);
          if (gen !== generation || (valid && !valid())) { cancelled++; return null; }
          const small = downsampleRGBA(image, size);
          const dataUrl = small ? encode(small, size) : null;
          if (dataUrl && gen === generation && (!valid || valid())) {
            cache.set(key, dataUrl);
            generated++;
            if (times.length < 256) times.push(now() - started);
            return dataUrl;
          }
          cancelled++;
          return null;
        } catch {
          cancelled++;
          return null;
        } finally {
          active--;
        }
      }, {priority: "idle", bytes: size * size * 4, context});
      if (value === undefined) cancelled++;
      return value ?? null;
    });
  }

  function stats() {
    const sorted = [...times].sort((a, b) => a - b);
    const generationMs = sorted.length ? {count: sorted.length,
      min: sorted[0], max: sorted[sorted.length - 1],
      median: sorted[Math.floor(sorted.length / 2)]} : {count: 0, min: 0, max: 0, median: 0};
    return {requests, generated, cancelled, skipped, active, peakActive, generationMs,
      concurrency: scheduler?.limit ?? null, cache: cache.stats(),
      scheduler: scheduler?.stats?.() ?? null};
  }
  return {request, cancel, getCached: key => cache.get(thumbnailKey(key, size)),
    clear: cancel, stats, get enabled() { return enabled(); }};
}

// Read-only peek at decoded pixels already in the shared texture cache;
// thumbnails never insert, evict or mutate its entries or counters.
export function peekTextureCache(key) {
  return textureCache.entries.get(key)?.value ?? null;
}
export {textureCache, textureCacheKey};
