import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import {
  MEDIA_API_PRODUCTION_ENABLED,
  MEDIA_API_PRODUCTION_ORIGIN,
  MEDIA_API_PRODUCTION_SITE_ORIGIN,
  MEDIA_API_PRODUCTION_SITE_PATH_PREFIX,
  MEDIA_API_LOCAL_BASE,
  MEDIA_API_LOCAL_QUERY_KEY,
  MEDIA_API_LOCAL_QUERY_VALUE,
  MEDIA_API_CATALOG_PATH,
  MEDIA_API_CATALOG_ROUTE,
  MEDIA_API_COLLECTION_ID,
  MEDIA_API_STATIC_COLLECTION_ID,
  MEDIA_API_COLLECTION_VERSION,
  MEDIA_API_MANIFEST_PATH,
  MEDIA_API_SCHEMA,
  buildMediaMap,
  canonicalImagePath,
  isLocalMediaApiOptIn,
  isProductionMediaApiAllowed,
  mediaImageURL,
  resolveMediaApi,
  resolveMediaApiBase,
  validateManifest,
} from "../../website/archive/archive-media-api.js";

const SHA = "a".repeat(64);
const SHA2 = "b".repeat(64);

function readFixture(name) {
  return JSON.parse(fs.readFileSync(new URL(`./${name}`, import.meta.url), "utf8"));
}

function maybeReadFixture(name) {
  try {
    return readFixture(name);
  } catch (error) {
    if (error && (error.code === "ENOENT" || error.code === "ERR_MODULE_NOT_FOUND")) return null;
    throw error;
  }
}

const SYNTH_MANIFEST = readFixture("media-api-fixtures/api-manifest.fixture.json");
const SYNTH_API_CATALOG = readFixture("media-api-fixtures/api-catalog.fixture.json");
const SYNTH_STATIC_CATALOG = readFixture("media-api-fixtures/static-catalog.fixture.json");

function staticCatalog(items) {
  return { version: 1, title: "T", sourcePage: "https://example.com/", items };
}

function manifest(overrides = {}) {
  return {
    schema: "eigetsu-media/1",
    kind: "latest-approved-collection",
    latest: {
      collection: MEDIA_API_COLLECTION_ID,
      version: MEDIA_API_COLLECTION_VERSION,
      ...(overrides.latest || {}),
    },
    // Relative manifest key (no leading slash), as provided by the real API.
    catalog: MEDIA_API_CATALOG_PATH,
    generated: "2026-01-01T00:00:00Z",
    ...(overrides.top || {}),
  };
}

function apiItem({ sha = SHA, bytes = 10, hostedPath = "media/a.png", contentType = "image/png", name = "A", filename = "a.png" } = {}) {
  const ext = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" }[contentType];
  return {
    id: sha,
    name,
    filename,
    category: "C",
    sha256: sha,
    bytes,
    contentType,
    path: `images/${sha}.${ext}`,
    // Legitimate source URLs are non-routing metadata and must never be fetched.
    source: {
      sourcePage: "https://example.com/source",
      imageUrl: "https://example.com/original/" + filename,
      hostedPath,
    },
  };
}

function apiCatalog(items, overrides = {}) {
  return {
    schema: MEDIA_API_SCHEMA,
    collection: MEDIA_API_COLLECTION_ID,
    version: MEDIA_API_COLLECTION_VERSION,
    generated: "2026-01-01T00:00:00Z",
    title: "T",
    sourcePage: "https://example.com/",
    rights: "Public metadata",
    counts: { items: items.length },
    items,
    source: { note: "metadata only" },
    ...overrides,
  };
}

test("production flag defaults OFF and prospective origin is the exact fixed HTTPS worker origin", () => {
  assert.equal(MEDIA_API_PRODUCTION_ENABLED, false);
  assert.equal(MEDIA_API_PRODUCTION_ORIGIN, "https://eigetsu-media-api.throbbing-breeze-6683.workers.dev");
  assert.match(MEDIA_API_PRODUCTION_ORIGIN, /^https:\/\//);
  assert.equal(MEDIA_API_PRODUCTION_SITE_ORIGIN, "https://benthic-systems.github.io");
  assert.equal(MEDIA_API_PRODUCTION_SITE_PATH_PREFIX, "/EIGETSU/archive");
});

test("local preview opt-in only for exact loopback host with fixed mediaApi=local query (no arbitrary origin)", () => {
  assert.equal(isLocalMediaApiOptIn({ hostname: "localhost", search: "?mediaApi=local" }), true);
  assert.equal(isLocalMediaApiOptIn({ hostname: "127.0.0.1", search: "?mediaApi=local&x=1" }), true);
  assert.equal(isLocalMediaApiOptIn({ hostname: "localhost", search: "?mediaApi=remote" }), false);
  assert.equal(isLocalMediaApiOptIn({ hostname: "localhost", search: "?mediaApi=https://evil.example" }), false);
  assert.equal(isLocalMediaApiOptIn({ hostname: "localhost", search: "?origin=https://evil.example" }), false);
  assert.equal(isLocalMediaApiOptIn({ hostname: "localhost", search: "" }), false);
  assert.equal(isLocalMediaApiOptIn({ hostname: "example.com", search: "?mediaApi=local" }), false);
  assert.equal(isLocalMediaApiOptIn({ hostname: "mylocalhost", search: "?mediaApi=local" }), false);
  assert.equal(isLocalMediaApiOptIn({ hostname: "benthic-systems.github.io", search: "?mediaApi=local" }), false);
  assert.equal(isLocalMediaApiOptIn({ hostname: "::1", search: "?mediaApi=local" }), false);
});

test("production mode is allowed only when explicitly enabled AND on exact Benthic GitHub Pages site path", () => {
  const prod = {
    origin: "https://benthic-systems.github.io",
    pathname: "/EIGETSU/archive/",
  };
  assert.equal(isProductionMediaApiAllowed(prod, { enabled: false }), false);
  assert.equal(isProductionMediaApiAllowed(prod, { enabled: true }), true);
  assert.equal(isProductionMediaApiAllowed({ origin: "https://benthic-systems.github.io", pathname: "/EIGETSU/archive" }, { enabled: true }), true);
  assert.equal(isProductionMediaApiAllowed({ origin: "https://benthic-systems.github.io", pathname: "/EIGETSU/archive/index.html" }, { enabled: true }), true);

  // wrong origin / scheme / host / path
  assert.equal(isProductionMediaApiAllowed({ origin: "http://benthic-systems.github.io", pathname: "/EIGETSU/archive/" }, { enabled: true }), false);
  assert.equal(isProductionMediaApiAllowed({ origin: "https://evil.example", pathname: "/EIGETSU/archive/" }, { enabled: true }), false);
  assert.equal(isProductionMediaApiAllowed({ origin: "https://benthic-systems.github.io", pathname: "/EIGETSU/" }, { enabled: true }), false);
  assert.equal(isProductionMediaApiAllowed({ origin: "https://benthic-systems.github.io", pathname: "/EIGETSU/archiveevil/" }, { enabled: true }), false);
  assert.equal(isProductionMediaApiAllowed({ origin: "https://benthic-systems.github.io.evil.example", pathname: "/EIGETSU/archive/" }, { enabled: true }), false);
  // no query-string origin selection
  assert.equal(isProductionMediaApiAllowed({ origin: "https://benthic-systems.github.io", pathname: "/EIGETSU/archive/", search: "?api=https://evil.example" }, { enabled: true }), true);
});

test("resolveMediaApiBase selects fixed local or fixed production base only; default production off", () => {
  assert.equal(resolveMediaApiBase({ hostname: "localhost", search: "?mediaApi=local" }), MEDIA_API_LOCAL_BASE);
  assert.equal(resolveMediaApiBase({ hostname: "127.0.0.1", search: "?mediaApi=local" }), MEDIA_API_LOCAL_BASE);

  const prod = { origin: "https://benthic-systems.github.io", hostname: "benthic-systems.github.io", pathname: "/EIGETSU/archive/", search: "" };
  // Default flag is off => static.
  assert.equal(resolveMediaApiBase(prod), null);
  assert.equal(resolveMediaApiBase(prod, { productionEnabled: false }), null);
  // Explicitly enabled by authorized change => fixed prospective origin only.
  assert.equal(resolveMediaApiBase(prod, { productionEnabled: true }), MEDIA_API_PRODUCTION_ORIGIN);

  // Never on unrelated hosts, never from arbitrary query.
  assert.equal(resolveMediaApiBase({ hostname: "example.com", search: "?mediaApi=local", origin: "https://example.com", pathname: "/EIGETSU/archive/" }, { productionEnabled: true }), null);
  assert.equal(resolveMediaApiBase({ hostname: "localhost", search: "?mediaApi=https://evil.example", origin: "http://localhost", pathname: "/" }, { productionEnabled: true }), null);
});

test("manifest validation accepts real shape and rejects schema/identity/path mismatches", () => {
  assert.deepEqual(validateManifest(manifest()), manifest());
  assert.deepEqual(validateManifest(SYNTH_MANIFEST), SYNTH_MANIFEST);
  // real manifest shape: relative catalog key (no leading slash) and string version
  assert.equal(SYNTH_MANIFEST.catalog.startsWith("/"), false);
  assert.equal(typeof SYNTH_MANIFEST.latest.version, "string");

  assert.throws(() => validateManifest({ ...manifest(), schema: "eigetsu-media/2" }), /schema/);
  assert.throws(() => validateManifest({ ...manifest(), kind: "latest" }), /kind/);
  assert.throws(() => validateManifest(manifest({ latest: { collection: "other" } })), /collection id/);
  assert.throws(() => validateManifest(manifest({ latest: { version: 1 } })), /collection version/);
  assert.throws(() => validateManifest(manifest({ latest: { version: "2" } })), /collection version/);
  assert.throws(() => validateManifest(manifest({ top: { catalog: "/v1/collections/third-anniversary-official-artwork/1/catalog.json" } })), /catalog path/);
  assert.throws(() => validateManifest(manifest({ top: { catalog: "https://evil.example/catalog.json" } })), /catalog path/);
  assert.throws(() => validateManifest(manifest({ top: { catalogUrl: "https://evil.example/catalog.json" } })), /Invalid media manifest/);
  assert.throws(() => validateManifest(manifest({ top: { url: "https://evil.example/" } })), /Invalid media manifest/);
  assert.throws(() => validateManifest(manifest({ latest: { base: "https://evil.example/" } })), /Invalid media manifest/);
});

test("buildMediaMap uses fixed hash HTTP route and contentType, not source filename extension", () => {
  // .webp original filename but actual bytes/contentType are JPEG and metadata path is .jpg.
  const staticCat = staticCatalog([
    { name: "A", filename: "panel.webp", category: "Panels", size: 123, sha256: SHA, hostedPath: "media/panel.jpg" },
  ]);
  const map = buildMediaMap(staticCat, apiCatalog([
    apiItem({ sha: SHA, bytes: 123, hostedPath: "media/panel.jpg", contentType: "image/jpeg", name: "A", filename: "panel.webp" }),
  ]));
  assert.equal(map.size, 1);
  const resolved = map.get(SHA);
  assert.equal(resolved.url, MEDIA_API_LOCAL_BASE + canonicalImagePath(SHA));
  assert.equal(resolved.url, `${MEDIA_API_LOCAL_BASE}/v1/collections/third-anniversary-official-artwork/1/images/${SHA}`);
  assert.equal(resolved.contentType, "image/jpeg");
  assert.match(resolved.url, /\/images\/[0-9a-f]{64}$/);
  assert.doesNotMatch(resolved.url, /\.webp/);
  assert.doesNotMatch(resolved.url, /\.jpg/);
});

test("buildMediaMap builds prospective HTTPS origin URLs only when that fixed base is explicitly selected", () => {
  const staticCat = staticCatalog([{ name: "A", filename: "a.png", category: "C", size: 10, sha256: SHA, hostedPath: "media/a.png" }]);
  const map = buildMediaMap(staticCat, apiCatalog([apiItem({ sha: SHA, bytes: 10, hostedPath: "media/a.png" })]), MEDIA_API_PRODUCTION_ORIGIN);
  assert.equal(map.get(SHA).url, MEDIA_API_PRODUCTION_ORIGIN + canonicalImagePath(SHA));
  assert.match(map.get(SHA).url, /^https:\/\/eigetsu-media-api\.throbbing-breeze-6683\.workers\.dev\/v1\/collections\//);
  assert.throws(() => buildMediaMap(staticCat, apiCatalog([apiItem({ sha: SHA, bytes: 10, hostedPath: "media/a.png" })]), "https://evil.example"), /Invalid media API base/);
  assert.throws(() => mediaImageURL(SHA, "https://evil.example"), /Invalid media API base/);
});

test("buildMediaMap requires exact one-to-one hosted items and matching metadata", () => {
  const staticCat = staticCatalog([
    { name: "A", filename: "a.png", category: "C", size: 10, sha256: SHA, hostedPath: "media/a.png" },
    { name: "B", filename: "b.png", category: "C", size: 20, sha256: SHA2, hostedPath: "media/b.png" },
  ]);
  const ok = apiCatalog([apiItem({ sha: SHA, bytes: 10, hostedPath: "media/a.png" }), apiItem({ sha: SHA2, bytes: 20, hostedPath: "media/b.png", filename: "b.png" })]);
  assert.equal(buildMediaMap(staticCat, ok).size, 2);

  assert.throws(() => buildMediaMap(staticCat, apiCatalog([apiItem({ sha: SHA, bytes: 10, hostedPath: "media/a.png" })])), /count mismatch/);
  assert.throws(() => buildMediaMap(staticCat, apiCatalog([apiItem({ sha: SHA, bytes: 10, hostedPath: "media/a.png" }), apiItem({ sha: SHA2, bytes: 20, hostedPath: "media/b.png" }), apiItem({ sha: "c".repeat(64), bytes: 1, hostedPath: "media/c.png", filename: "c.png" })])), /count mismatch/);
  assert.throws(() => buildMediaMap(staticCat, apiCatalog([apiItem({ sha: SHA, bytes: 999, hostedPath: "media/a.png" }), apiItem({ sha: SHA2, bytes: 20, hostedPath: "media/b.png" })])), /size mismatch/);
  assert.throws(() => buildMediaMap(staticCat, apiCatalog([apiItem({ sha: SHA, bytes: 10, hostedPath: "media/other.png" }), apiItem({ sha: SHA2, bytes: 20, hostedPath: "media/b.png" })])), /source path mismatch/);
  assert.throws(() => buildMediaMap(staticCat, apiCatalog([apiItem({ sha: SHA, bytes: 10, hostedPath: "media/a.png" }), { ...apiItem({ sha: SHA2, bytes: 20, hostedPath: "media/b.png" }), id: "x" }])), /id/);
  assert.throws(() => buildMediaMap(staticCat, apiCatalog([apiItem({ sha: SHA, bytes: 10, hostedPath: "media/a.png" }), { ...apiItem({ sha: SHA2, bytes: 20, hostedPath: "media/b.png" }), contentType: "image/tiff" }])), /content type/);
  assert.throws(() => buildMediaMap(staticCat, apiCatalog([apiItem({ sha: SHA, bytes: 10, hostedPath: "media/a.png" }), { ...apiItem({ sha: SHA2, bytes: 20, hostedPath: "media/b.png" }), path: "/v1/collections/third-anniversary-official-artwork/1/images/" + SHA2 }])), /path/);
  assert.throws(() => buildMediaMap(staticCat, apiCatalog([apiItem({ sha: SHA, bytes: 10, hostedPath: "media/a.png" }), { ...apiItem({ sha: SHA2, bytes: 20, hostedPath: "media/b.png" }), path: "images/" + SHA2 + ".png.exe" }])), /path/);
  assert.throws(() => buildMediaMap(staticCat, apiCatalog([apiItem({ sha: SHA, bytes: 10, hostedPath: "media/a.png" }), { ...apiItem({ sha: SHA2, bytes: 20, hostedPath: "media/b.png" }), url: "https://evil/" + SHA2 }])), /Invalid media catalog item/);
});

test("buildMediaMap rejects schema/identity mismatches and requires actual MIME/path", () => {
  const staticCat = staticCatalog([{ name: "A", filename: "a.png", category: "C", size: 10, sha256: SHA, hostedPath: "media/a.png" }]);
  const ok = apiCatalog([apiItem({ sha: SHA, bytes: 10, hostedPath: "media/a.png", contentType: "image/png" })]);
  assert.equal(buildMediaMap(staticCat, ok).size, 1);

  assert.throws(() => buildMediaMap(staticCat, { ...ok, schema: "eigetsu-media/2" }), /schema/);
  assert.throws(() => buildMediaMap(staticCat, { ...ok, collection: "other" }), /collection/);
  assert.throws(() => buildMediaMap(staticCat, { ...ok, version: 1 }), /version/);
  assert.throws(() => buildMediaMap(staticCat, { ...ok, version: "2" }), /version/);

  // Path must be relative images/hash.ext based on actual MIME.
  assert.throws(() => buildMediaMap(staticCat, apiCatalog([{ ...apiItem({ sha: SHA, bytes: 10, hostedPath: "media/a.png", contentType: "image/png" }), path: "images/" + SHA + ".jpg" }])), /path/);
  assert.throws(() => buildMediaMap(staticCat, apiCatalog([{ ...apiItem({ sha: SHA, bytes: 10, hostedPath: "media/a.png", contentType: "image/png" }), path: "/images/" + SHA + ".png" }])), /path/);
  assert.throws(() => buildMediaMap(staticCat, apiCatalog([{ ...apiItem({ sha: SHA, bytes: 10, hostedPath: "media/a.png", contentType: "image/jpeg" }), path: "images/" + SHA + ".png" }])), /content type|path/);

  // Legitimate source URL metadata is allowed (non-routing); top-level routing fields are not.
  const withSourceUrl = apiCatalog([{ ...apiItem({ sha: SHA, bytes: 10, hostedPath: "media/a.png" }) }]);
  assert.equal(buildMediaMap(staticCat, withSourceUrl).size, 1);
  assert.throws(() => buildMediaMap(staticCat, apiCatalog([{ ...apiItem({ sha: SHA, bytes: 10, hostedPath: "media/a.png" }), href: "https://evil.example/" + SHA }])) , /Invalid media catalog item/);
  assert.throws(() => buildMediaMap(staticCat, apiCatalog([{ ...apiItem({ sha: SHA, bytes: 10, hostedPath: "media/a.png" }), src: "https://evil.example/" + SHA }])) , /Invalid media catalog item/);
});

test("buildMediaMap ignores non-hosted static items but requires hosted ones", () => {
  const staticCat = staticCatalog([
    { name: "A", filename: "a.png", category: "C", size: 10, sha256: SHA, hostedPath: "media/a.png" },
    { name: "Meta", filename: "meta.png", category: "C", size: 10, sha256: SHA2 },
  ]);
  const map = buildMediaMap(staticCat, apiCatalog([apiItem({ sha: SHA, bytes: 10, hostedPath: "media/a.png" })]));
  assert.equal(map.size, 1);
  assert.ok(map.has(SHA));
  assert.ok(!map.has(SHA2));
});

test("resolves all 41 synthetic fixture items with exact hash/size/hosted path and actual MIME/path (real-schema shape)", () => {
  assert.equal(SYNTH_STATIC_CATALOG.items.length, 41);
  assert.equal(SYNTH_API_CATALOG.items.length, 41);
  assert.equal(SYNTH_API_CATALOG.schema, MEDIA_API_SCHEMA);
  assert.equal(SYNTH_API_CATALOG.collection, MEDIA_API_COLLECTION_ID);
  assert.equal(SYNTH_API_CATALOG.collection, "third-anniversary-official-artwork");
  assert.equal(SYNTH_API_CATALOG.version, MEDIA_API_COLLECTION_VERSION);

  // static collection id remains the archive source collection id
  // (synthetic static catalog keeps the same schema; collection id is validated by caller/archive config)
  assert.equal(MEDIA_API_STATIC_COLLECTION_ID, "fate-sr-third-anniversary");
  assert.notEqual(MEDIA_API_STATIC_COLLECTION_ID, MEDIA_API_COLLECTION_ID);

  const map = buildMediaMap(SYNTH_STATIC_CATALOG, SYNTH_API_CATALOG);
  assert.equal(map.size, 41);

  for (const staticItem of SYNTH_STATIC_CATALOG.items) {
    assert.ok(staticItem.hostedPath, "fixture static item should be hosted");
    const apiItemMatch = SYNTH_API_CATALOG.items.find((it) => it.sha256 === staticItem.sha256);
    assert.ok(apiItemMatch, "missing api item for " + staticItem.sha256);
    // one-to-one exact size/hash/hosted path
    assert.equal(apiItemMatch.bytes, staticItem.size);
    assert.equal(apiItemMatch.source.hostedPath, staticItem.hostedPath);
    // actual MIME/path
    const ext = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" }[apiItemMatch.contentType];
    assert.ok(ext, "unexpected content type " + apiItemMatch.contentType);
    assert.equal(apiItemMatch.path, `images/${apiItemMatch.sha256}.${ext}`);
    // legitimate source URL metadata exists but is not used for routing
    assert.match(apiItemMatch.source.imageUrl, /^https:\/\//);

    const resolved = map.get(staticItem.sha256);
    assert.deepEqual(resolved, {
      url: mediaImageURL(staticItem.sha256),
      contentType: apiItemMatch.contentType,
    });
  }
});

test("synthetic fixtures include three JPEG-original-filename mismatch entries resolved by hash/contentType", () => {
  const mismatches = SYNTH_API_CATALOG.items.filter((it) => it.filename.endsWith(".webp") && it.contentType === "image/jpeg" && it.path.endsWith(".jpg") && it.source.hostedPath.endsWith(".jpg"));
  assert.equal(mismatches.length, 3);

  const map = buildMediaMap(SYNTH_STATIC_CATALOG, SYNTH_API_CATALOG);
  for (const item of mismatches) {
    const resolved = map.get(item.sha256);
    assert.equal(resolved.contentType, "image/jpeg");
    assert.equal(resolved.url, `${MEDIA_API_LOCAL_BASE}/v1/collections/third-anniversary-official-artwork/1/images/${item.sha256}`);
    assert.doesNotMatch(resolved.url, /\.webp/);
    assert.doesNotMatch(resolved.url, /\.jpg/);
    // metadata path reflects actual MIME, not original filename extension
    assert.equal(item.path, `images/${item.sha256}.jpg`);
    assert.equal(item.source.hostedPath, "media/" + item.filename.replace(/\.webp$/i, ".jpg"));
  }
});

test("resolveMediaApi uses fixed local endpoints only (dev preview) and returns null on mismatch/failure", async () => {
  const staticCat = staticCatalog([
    { name: "A", filename: "panel.webp", category: "Panels", size: 123, sha256: SHA, hostedPath: "media/panel.jpg" },
  ]);
  const catalog = apiCatalog([apiItem({ sha: SHA, bytes: 123, hostedPath: "media/panel.jpg", contentType: "image/jpeg", filename: "panel.webp" })]);
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url === MEDIA_API_LOCAL_BASE + MEDIA_API_MANIFEST_PATH) return { ok: true, json: async () => manifest() };
    if (url === MEDIA_API_LOCAL_BASE + MEDIA_API_CATALOG_ROUTE) return { ok: true, json: async () => catalog };
    return { ok: false, json: async () => ({}) };
  };

  const map = await resolveMediaApi({
    locationLike: { hostname: "localhost", search: "?mediaApi=local" },
    staticCatalog: staticCat,
    collectionId: MEDIA_API_STATIC_COLLECTION_ID,
    fetchImpl,
  });
  assert.deepEqual(calls, [MEDIA_API_LOCAL_BASE + MEDIA_API_MANIFEST_PATH, MEDIA_API_LOCAL_BASE + MEDIA_API_CATALOG_ROUTE]);
  assert.equal(map.get(SHA).url, mediaImageURL(SHA, MEDIA_API_LOCAL_BASE));
  assert.equal(map.get(SHA).contentType, "image/jpeg");

  // Mismatch falls back to null (static retained by caller).
  const bad = await resolveMediaApi({
    locationLike: { hostname: "localhost", search: "?mediaApi=local" },
    staticCatalog: staticCat,
    collectionId: MEDIA_API_STATIC_COLLECTION_ID,
    fetchImpl: async (url) => {
      if (url.endsWith(MEDIA_API_MANIFEST_PATH)) return { ok: true, json: async () => manifest() };
      return { ok: true, json: async () => ({ schema: MEDIA_API_SCHEMA, collection: MEDIA_API_COLLECTION_ID, version: MEDIA_API_COLLECTION_VERSION, items: [] }) };
    },
  });
  assert.equal(bad, null);

  // Non-opt-in / non-local / wrong collection never fetch.
  const calls2 = [];
  const noFetch = async (url) => { calls2.push(url); return { ok: false }; };
  assert.equal(await resolveMediaApi({ locationLike: { hostname: "example.com", search: "?mediaApi=local" }, staticCatalog: staticCat, collectionId: MEDIA_API_STATIC_COLLECTION_ID, fetchImpl: noFetch }), null);
  assert.equal(await resolveMediaApi({ locationLike: { hostname: "localhost", search: "" }, staticCatalog: staticCat, collectionId: MEDIA_API_STATIC_COLLECTION_ID, fetchImpl: noFetch }), null);
  assert.equal(await resolveMediaApi({ locationLike: { hostname: "localhost", search: "?mediaApi=local" }, staticCatalog: staticCat, collectionId: "other-collection", fetchImpl: noFetch }), null);
  assert.deepEqual(calls2, []);
});

test("production mode is default OFF (static) and uses exact prospective HTTPS origin only when explicitly enabled", async () => {
  const staticCat = staticCatalog([{ name: "A", filename: "a.png", category: "C", size: 10, sha256: SHA, hostedPath: "media/a.png" }]);
  const catalog = apiCatalog([apiItem({ sha: SHA, bytes: 10, hostedPath: "media/a.png", contentType: "image/png" })]);
  const prodLocation = {
    origin: "https://benthic-systems.github.io",
    hostname: "benthic-systems.github.io",
    pathname: "/EIGETSU/archive/",
    search: "",
  };
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url === MEDIA_API_PRODUCTION_ORIGIN + MEDIA_API_MANIFEST_PATH) return { ok: true, json: async () => manifest() };
    if (url === MEDIA_API_PRODUCTION_ORIGIN + MEDIA_API_CATALOG_ROUTE) return { ok: true, json: async () => catalog };
    return { ok: false, json: async () => ({}) };
  };

  // Default off => no fetch, null (static fallback retained by caller).
  const off = await resolveMediaApi({ locationLike: prodLocation, staticCatalog: staticCat, collectionId: MEDIA_API_STATIC_COLLECTION_ID, fetchImpl, productionEnabled: false });
  assert.equal(off, null);
  assert.deepEqual(calls, []);

  // Explicitly enabled => fixed prospective origin only.
  const on = await resolveMediaApi({ locationLike: prodLocation, staticCatalog: staticCat, collectionId: MEDIA_API_STATIC_COLLECTION_ID, fetchImpl, productionEnabled: true });
  assert.deepEqual(calls, [MEDIA_API_PRODUCTION_ORIGIN + MEDIA_API_MANIFEST_PATH, MEDIA_API_PRODUCTION_ORIGIN + MEDIA_API_CATALOG_ROUTE]);
  assert.equal(on.get(SHA).url, MEDIA_API_PRODUCTION_ORIGIN + canonicalImagePath(SHA));
  assert.match(on.get(SHA).url, /^https:\/\//);
});

test("production mode rejects wrong site origin/path and never uses query-string origin", async () => {
  const staticCat = staticCatalog([{ name: "A", filename: "a.png", category: "C", size: 10, sha256: SHA, hostedPath: "media/a.png" }]);
  const catalog = apiCatalog([apiItem({ sha: SHA, bytes: 10, hostedPath: "media/a.png", contentType: "image/png" })]);
  const fetchImpl = async (url) => {
    if (url.endsWith(MEDIA_API_MANIFEST_PATH)) return { ok: true, json: async () => manifest() };
    if (url.endsWith(MEDIA_API_CATALOG_ROUTE)) return { ok: true, json: async () => catalog };
    return { ok: false };
  };

  const badLocations = [
    { origin: "https://example.com", hostname: "example.com", pathname: "/EIGETSU/archive/", search: "" },
    { origin: "https://benthic-systems.github.io", hostname: "benthic-systems.github.io", pathname: "/elsewhere/", search: "" },
    { origin: "http://benthic-systems.github.io", hostname: "benthic-systems.github.io", pathname: "/EIGETSU/archive/", search: "" },
    { origin: "https://benthic-systems.github.io", hostname: "benthic-systems.github.io", pathname: "/EIGETSU/archive/", search: "?mediaApiBase=https://evil.example" },
  ];
  for (const locationLike of badLocations) {
    const calls = [];
    const res = await resolveMediaApi({
      locationLike,
      staticCatalog: staticCat,
      collectionId: MEDIA_API_STATIC_COLLECTION_ID,
      productionEnabled: true,
      fetchImpl: async (url) => { calls.push(url); return fetchImpl(url); },
    });
    // query-string origin is ignored; only exact site path may fetch, and only to fixed origin
    if (locationLike.search.includes("mediaApiBase")) {
      // exact site path is allowed, but the request must still go to fixed prospective origin
      assert.deepEqual(calls, [MEDIA_API_PRODUCTION_ORIGIN + MEDIA_API_MANIFEST_PATH, MEDIA_API_PRODUCTION_ORIGIN + MEDIA_API_CATALOG_ROUTE]);
      assert.equal(res.get(SHA).url, MEDIA_API_PRODUCTION_ORIGIN + canonicalImagePath(SHA));
    } else {
      assert.equal(res, null);
      assert.deepEqual(calls, []);
    }
  }
});

test("resolveMediaApi rejects manifest steering and keeps fixed-endpoint fetch only", async () => {
  const staticCat = staticCatalog([{ name: "A", filename: "a.png", category: "C", size: 10, sha256: SHA, hostedPath: "media/a.png" }]);
  const calls = [];
  const result = await resolveMediaApi({
    locationLike: { hostname: "127.0.0.1", search: "?mediaApi=local" },
    staticCatalog: staticCat,
    collectionId: MEDIA_API_STATIC_COLLECTION_ID,
    fetchImpl: async (url) => {
      calls.push(url);
      return { ok: true, json: async () => manifest({ top: { catalog: "https://evil.example/steal.json" } }) };
    },
  });
  assert.equal(result, null);
  assert.deepEqual(calls, [MEDIA_API_LOCAL_BASE + MEDIA_API_MANIFEST_PATH]);
});

test("resolveMediaApi returns null on fetch failure, bad status, or timeout/abort (static fallback retained by caller)", async () => {
  const staticCat = staticCatalog([{ name: "A", filename: "a.png", category: "C", size: 10, sha256: SHA, hostedPath: "media/a.png" }]);
  const opt = { locationLike: { hostname: "localhost", search: "?mediaApi=local" }, staticCatalog: staticCat, collectionId: MEDIA_API_STATIC_COLLECTION_ID };
  assert.equal(await resolveMediaApi({ ...opt, fetchImpl: async () => { throw new Error("network"); } }), null);
  assert.equal(await resolveMediaApi({ ...opt, fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({}) }) }), null);

  const hang = async (_u, { signal }) => new Promise((_r, rej) => {
    if (signal.aborted) return rej(signal.reason);
    signal.addEventListener("abort", () => rej(signal.reason), { once: true });
  });

  const controller = new AbortController();
  controller.abort(new Error("aborted"));
  assert.equal(await resolveMediaApi({ ...opt, signal: controller.signal, fetchImpl: hang }), null);

  // timeout path: fetch never resolves but timeout fires
  const slow = await resolveMediaApi({ ...opt, timeoutMs: 5, fetchImpl: hang });
  assert.equal(slow, null);
});

test("actual collection ID regression (read-only local metadata fixtures; not committed)", async (t) => {
  const realManifest = maybeReadFixture("real-metadata/api-manifest.fixture.json");
  const realApiCatalog = maybeReadFixture("real-metadata/api-catalog.fixture.json");
  const realStaticCatalog = maybeReadFixture("real-metadata/static-catalog.fixture.json");
  if (!realManifest || !realApiCatalog || !realStaticCatalog) {
    t.skip("real metadata fixtures not present (expected in local-only real-metadata/; not committed)");
    return;
  }

  assert.deepEqual(validateManifest(realManifest), realManifest);
  assert.equal(realManifest.latest.collection, MEDIA_API_COLLECTION_ID);
  assert.equal(realManifest.latest.version, MEDIA_API_COLLECTION_VERSION);

  assert.equal(realStaticCatalog.items.length, 41);
  assert.equal(realApiCatalog.items.length, 41);
  assert.equal(realApiCatalog.schema, MEDIA_API_SCHEMA);
  assert.equal(realApiCatalog.collection, MEDIA_API_COLLECTION_ID);
  assert.equal(realApiCatalog.version, MEDIA_API_COLLECTION_VERSION);

  const map = buildMediaMap(realStaticCatalog, realApiCatalog, MEDIA_API_LOCAL_BASE);
  assert.equal(map.size, 41);
  for (const staticItem of realStaticCatalog.items) {
    const apiItemMatch = realApiCatalog.items.find((it) => it.sha256 === staticItem.sha256);
    assert.ok(apiItemMatch);
    assert.equal(apiItemMatch.bytes, staticItem.size);
    assert.equal(apiItemMatch.source.hostedPath, staticItem.hostedPath);
    const ext = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" }[apiItemMatch.contentType];
    assert.equal(apiItemMatch.path, `images/${apiItemMatch.sha256}.${ext}`);
    const resolved = map.get(staticItem.sha256);
    assert.deepEqual(resolved, { url: mediaImageURL(staticItem.sha256, MEDIA_API_LOCAL_BASE), contentType: apiItemMatch.contentType });
  }

  // Mismatch cases (real schema): filename .webp but actual JPEG.
  const mismatches = realApiCatalog.items.filter((it) => it.filename.endsWith(".webp") && it.contentType === "image/jpeg" && it.path.endsWith(".jpg"));
  assert.equal(mismatches.length, 3);
});
