// SPDX-License-Identifier: GPL-3.0-only
// Source-only EIGETSU media API resolver (PR candidate).
// Production stays static by default: the prospective Worker origin is fixed and
// the production flag is FALSE. Activation requires a later authorized change
// after Worker route validation (flip MEDIA_API_PRODUCTION_ENABLED). No query
// string arbitrary origins. Local preview is dev-only: explicit loopback + ?mediaApi=local.

export const MEDIA_API_PRODUCTION_ENABLED = false; // default FALSE; enable only by later authorized change after Worker route validation
export const MEDIA_API_PRODUCTION_ORIGIN = "https://eigetsu-media-api.throbbing-breeze-6683.workers.dev";
export const MEDIA_API_PRODUCTION_SITE_ORIGIN = "https://benthic-systems.github.io";
export const MEDIA_API_PRODUCTION_SITE_PATH_PREFIX = "/EIGETSU/archive";

export const MEDIA_API_LOCAL_BASE = "http://127.0.0.1:18768";
export const MEDIA_API_LOCAL_QUERY_KEY = "mediaApi";
export const MEDIA_API_LOCAL_QUERY_VALUE = "local";

export const MEDIA_API_COLLECTION_ID = "third-anniversary-official-artwork";
export const MEDIA_API_STATIC_COLLECTION_ID = "fate-sr-third-anniversary";
export const MEDIA_API_COLLECTION_VERSION = "1";
export const MEDIA_API_SCHEMA = "eigetsu-media/1";
export const MEDIA_API_KIND = "latest-approved-collection";
export const MEDIA_API_MANIFEST_PATH = "/v1/manifest";
export const MEDIA_API_COLLECTION_PATH =
  `/v1/collections/${MEDIA_API_COLLECTION_ID}/${MEDIA_API_COLLECTION_VERSION}`;
// Manifest/catalog metadata key is relative (no leading slash); the fixed fetch
// route is constructed below and never taken from manifest/catalog fields.
export const MEDIA_API_CATALOG_PATH = `v1/collections/${MEDIA_API_COLLECTION_ID}/${MEDIA_API_COLLECTION_VERSION}/catalog.json`;
export const MEDIA_API_CATALOG_ROUTE = `/${MEDIA_API_CATALOG_PATH}`;

const ALLOWED_CONTENT_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
const EXT_BY_CONTENT_TYPE = new Map([
  ["image/png", "png"],
  ["image/jpeg", "jpg"],
  ["image/gif", "gif"],
  ["image/webp", "webp"],
]);
const SHA256 = /^[0-9a-f]{64}$/;
const HOSTED_PATH = /^media\/[a-z0-9][a-z0-9._-]*\.(png|jpe?g|gif|webp)$/i;

function isObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isLoopbackHostname(hostname) {
  return hostname === "localhost" || hostname === "127.0.0.1";
}

export function isLocalMediaApiOptIn(locationLike) {
  if (!locationLike) return false;
  if (!isLoopbackHostname(locationLike.hostname)) return false;
  const params = new URLSearchParams(locationLike.search || "");
  // Explicit opt-in only; value is fixed (no arbitrary origin).
  return params.get(MEDIA_API_LOCAL_QUERY_KEY) === MEDIA_API_LOCAL_QUERY_VALUE;
}

export function isProductionMediaApiAllowed(locationLike, { enabled = MEDIA_API_PRODUCTION_ENABLED } = {}) {
  if (!enabled || !locationLike) return false;
  const origin = locationLike.origin;
  const pathname = typeof locationLike.pathname === "string" ? locationLike.pathname : "";
  if (origin !== MEDIA_API_PRODUCTION_SITE_ORIGIN) return false;
  // Exact Benthic GitHub Pages site path (archive path prefix, boundary-safe).
  return pathname === MEDIA_API_PRODUCTION_SITE_PATH_PREFIX ||
    pathname.startsWith(MEDIA_API_PRODUCTION_SITE_PATH_PREFIX + "/");
}

export function resolveMediaApiBase(locationLike, { productionEnabled = MEDIA_API_PRODUCTION_ENABLED } = {}) {
  // Local preview is dev-only and never enabled by arbitrary origin/query.
  if (isLocalMediaApiOptIn(locationLike)) return MEDIA_API_LOCAL_BASE;
  // Production is default OFF and only the exact prospective HTTPS origin on the
  // exact Benthic GitHub Pages site path.
  if (isProductionMediaApiAllowed(locationLike, { enabled: productionEnabled })) return MEDIA_API_PRODUCTION_ORIGIN;
  return null;
}

export function canonicalImagePath(sha256) {
  if (typeof sha256 !== "string" || !SHA256.test(sha256)) throw new Error("Invalid media hash.");
  return `/v1/collections/${MEDIA_API_COLLECTION_ID}/${MEDIA_API_COLLECTION_VERSION}/images/${sha256}`;
}

function allowedBase(base) {
  if (base === MEDIA_API_LOCAL_BASE) return MEDIA_API_LOCAL_BASE;
  if (base === MEDIA_API_PRODUCTION_ORIGIN) return MEDIA_API_PRODUCTION_ORIGIN;
  throw new Error("Invalid media API base.");
}

export function mediaImageURL(sha256, base = MEDIA_API_LOCAL_BASE) {
  return allowedBase(base) + canonicalImagePath(sha256);
}

function expectedImagePath(sha256, contentType) {
  const ext = EXT_BY_CONTENT_TYPE.get(contentType);
  if (!ext) return null;
  return `images/${sha256}.${ext}`;
}

export function validateManifest(manifest) {
  if (!isObject(manifest)) throw new Error("Invalid media manifest.");
  if (manifest.schema !== MEDIA_API_SCHEMA) throw new Error("Invalid media manifest schema.");
  if (manifest.kind !== MEDIA_API_KIND) throw new Error("Invalid media manifest kind.");
  if (!isObject(manifest.latest)) throw new Error("Invalid media manifest latest.");
  const latest = manifest.latest;
  if (latest.collection !== MEDIA_API_COLLECTION_ID) throw new Error("Invalid media manifest collection id.");
  if (latest.version !== MEDIA_API_COLLECTION_VERSION) throw new Error("Invalid media manifest collection version.");
  if (manifest.catalog !== MEDIA_API_CATALOG_PATH) throw new Error("Invalid media manifest catalog path.");
  // Reject explicit alternate URLs/sources so callers cannot be steered off the fixed endpoint.
  for (const key of ["url", "base", "origin", "host", "catalogUrl", "collectionUrl", "path"]) {
    if (key in manifest || key in latest) throw new Error("Invalid media manifest.");
  }
  return manifest;
}

function hostedStaticItems(catalog) {
  if (!isObject(catalog) || !Array.isArray(catalog.items)) throw new Error("Invalid static catalog.");
  return catalog.items.filter((item) => item && item.hostedPath != null);
}

export function buildMediaMap(staticCatalog, apiCatalog, base = MEDIA_API_LOCAL_BASE) {
  const resolvedBase = allowedBase(base);
  if (!isObject(apiCatalog)) throw new Error("Invalid media catalog.");
  if (apiCatalog.schema !== MEDIA_API_SCHEMA) throw new Error("Invalid media catalog schema.");
  if (apiCatalog.collection !== MEDIA_API_COLLECTION_ID) throw new Error("Invalid media catalog collection.");
  if (apiCatalog.version !== MEDIA_API_COLLECTION_VERSION) throw new Error("Invalid media catalog version.");
  if (!Array.isArray(apiCatalog.items)) throw new Error("Invalid media catalog.");

  const staticHosted = hostedStaticItems(staticCatalog);
  if (staticHosted.length === 0) throw new Error("No hosted static items to map.");
  if (apiCatalog.items.length !== staticHosted.length) throw new Error("Media catalog item count mismatch.");

  const byHash = new Map();
  for (const item of apiCatalog.items) {
    if (!isObject(item)) throw new Error("Invalid media catalog item.");
    const sha = item.sha256;
    if (typeof sha !== "string" || !SHA256.test(sha)) throw new Error("Invalid media catalog hash.");
    if (item.id !== sha) throw new Error("Invalid media catalog id.");
    if (!Number.isSafeInteger(item.bytes) || item.bytes < 1) throw new Error("Invalid media catalog bytes.");
    const sourceHostedPath = item.sourceHostedPath ?? (isObject(item.source) ? item.source.hostedPath : undefined);
    if (typeof sourceHostedPath !== "string" || !HOSTED_PATH.test(sourceHostedPath)) {
      throw new Error("Invalid media catalog source path.");
    }
    if (typeof item.contentType !== "string" || !ALLOWED_CONTENT_TYPES.has(item.contentType)) {
      throw new Error("Invalid media catalog content type.");
    }
    const expectedPath = expectedImagePath(sha, item.contentType);
    if (item.path !== expectedPath) throw new Error("Invalid media catalog path.");
    // Do not allow request URLs in items. Legitimate source URLs may exist as
    // non-routing metadata (e.g. source.imageUrl/sourcePage) and must not be fetched.
    if ("url" in item || "href" in item || "src" in item) throw new Error("Invalid media catalog item.");
    if (byHash.has(sha)) throw new Error("Duplicate media catalog item.");
    byHash.set(sha, { sha256: sha, bytes: item.bytes, sourceHostedPath, contentType: item.contentType, path: item.path });
  }

  const map = new Map();
  for (const staticItem of staticHosted) {
    const sha = staticItem.sha256;
    if (typeof sha !== "string" || !SHA256.test(sha)) throw new Error("Invalid static catalog hash.");
    const apiItem = byHash.get(sha);
    if (!apiItem) throw new Error("Missing media catalog item.");
    if (apiItem.bytes !== staticItem.size) throw new Error("Media catalog size mismatch.");
    if (apiItem.sourceHostedPath !== staticItem.hostedPath) throw new Error("Media catalog source path mismatch.");
    // URL is constructed only from the fixed endpoint + validated SHA.
    map.set(sha, { url: mediaImageURL(sha, resolvedBase), contentType: apiItem.contentType });
  }

  if (map.size !== staticHosted.length) throw new Error("Media catalog mapping mismatch.");
  return map;
}

async function readJSON(url, fetchImpl, timeoutMs, signal) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("timeout")), timeoutMs);
  const onAbort = () => controller.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) controller.abort(signal.reason);
    else signal.addEventListener("abort", onAbort, { once: true });
  }
  try {
    const response = await fetchImpl(url, { credentials: "same-origin", signal: controller.signal, redirect: "error" });
    if (!response || !response.ok) throw new Error("Media API request failed.");
    return await response.json();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

export async function resolveMediaApi({
  locationLike = globalThis.location,
  staticCatalog,
  collectionId,
  fetchImpl = globalThis.fetch,
  timeoutMs = 2500,
  signal,
  productionEnabled = MEDIA_API_PRODUCTION_ENABLED,
} = {}) {
  if (collectionId !== MEDIA_API_STATIC_COLLECTION_ID) return null;
  if (typeof fetchImpl !== "function") return null;
  const base = resolveMediaApiBase(locationLike, { productionEnabled });
  if (!base) return null;
  try {
    const manifest = await readJSON(base + MEDIA_API_MANIFEST_PATH, fetchImpl, timeoutMs, signal);
    validateManifest(manifest);
    // Fixed endpoint only; never request manifest-provided URLs.
    const apiCatalog = await readJSON(base + MEDIA_API_CATALOG_ROUTE, fetchImpl, timeoutMs, signal);
    return buildMediaMap(staticCatalog, apiCatalog, base);
  } catch {
    return null;
  }
}
