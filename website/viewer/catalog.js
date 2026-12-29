// SPDX-License-Identifier: GPL-3.0-only
// Catalog entries contain identifiers and evidence notes only. No game files.
const dlcCandidate = (fileId, sha256, archive, detail, note = "") => ({
  id: "dlc-" + fileId, name: "Saber DLC candidate",
  aliases: ["Yamato Takeru", "Phantasmal Dress"],
  variant: detail + " · " + fileId, status: "candidate", fileId, sha256,
  evidence: "Archive " + archive + " is listed for SteamDB depot 2473120. CharacterEditor links this G1M as a model. " + note + " Character identity and costume slot remain unverified."
});
// Research notes/evidence preserved for unverified Saber DLC candidates and
// the Saber scene reference. Kept out of the standard catalog list; available
// in Research mode.
export const researchReferenceEntries = [
  dlcCandidate("2d442b8d", "4bdf5b3f75cf18504b22d491298f201f077ab2b3ae5bb3a57be423cb2090d61e", "b1f7d825", "Strongest candidate", "Its silhouette resembles the Phantasmal Dress artwork and it shares a LODModel record with 6f1f12e9."),
  dlcCandidate("6f1f12e9", "3088db415c249f4499e8b3ecc5a557124ece770c3192434191d388af7b31ff2f", "b1f7d825", "Linked LOD candidate", "The same LODModel record also references 2d442b8d."),
  dlcCandidate("772ad530", "fe80197f4ac4e65195683796bda1ea8ea91c49a8dc4b5d65d6d335b5727e8af6", "726108c8", "Seated candidate"),
  dlcCandidate("6bdbeeff", "8fa9ab660ebbe53521adebec5eb62bf4c07ac0f6eb009b35ed522016da73d183", "e0946197", "Kneeling candidate"),
  {
    id: "scene-284ce16d",
    name: "Saber scene reference",
    aliases: [],
    variant: "DLC scene reference",
    status: "reference",
    fileId: "284ce16d",
    sha256: "eb4389fa70eeba62092791df6d770b1cdd9d784c44d1ee2ab38d91963430ef6a",
    evidence: "Scene object obj-s030-dlc-kyaku-saber-01 links to this G1M. The character identity is unverified."
  }
];
export const referenceEntries = [];
// Full reference set for identity matching and evidence-preserving lookups.
export const allReferenceEntries = [...referenceEntries, ...researchReferenceEntries];

const hashPattern = /^[0-9a-f]{64}$/;
const clean = (value, limit) => typeof value === "string" ? value.trim().slice(0, limit) : "";
export const normalizeSearch = value => String(value ?? "").normalize("NFKC").toLowerCase().trim();

export function fileIdFromName(name) {
  return /(?:^|[_-])(?:0x)?([0-9a-f]{8})\.g1m$/i.exec(String(name ?? ""))?.[1].toLowerCase() ?? null;
}

export function searchCatalog(entries, query) {
  const terms = normalizeSearch(query).split(/\s+/).filter(Boolean);
  return entries.filter(entry => {
    const haystack = normalizeSearch([entry.name, ...entry.aliases, entry.variant, entry.fileId, entry.sha256].join(" "));
    return terms.every(term => haystack.includes(term));
  });
}

export function matchCatalog(entries, sha256) {
  if (!hashPattern.test(sha256 ?? "")) return [];
  return entries.filter(entry => entry.sha256 === sha256);
}

export function makePersonalLabel({name, aliases = "", variant = "", evidence = "", sha256, fileId = null}) {
  name = clean(name, 80);
  evidence = clean(evidence, 240);
  if (!name || !evidence || !hashPattern.test(sha256 ?? "")) throw new Error("A name, identification note and SHA-256 are required.");
  const names = [...new Set(String(aliases).split(",").map(x => clean(x, 80)).filter(Boolean))].slice(0, 8);
  return {
    id: "personal-" + sha256, name, aliases: names, variant: clean(variant, 80) || "Unspecified",
    status: "personal", fileId: /^[0-9a-f]{8}$/.test(fileId ?? "") ? fileId : null, sha256, evidence
  };
}

export function readPersonalLabels(raw) {
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const labels = new Map();
    for (const entry of parsed.slice(0, 500)) {
      try {
        const label = makePersonalLabel({...entry, aliases: Array.isArray(entry.aliases) ? entry.aliases.join(",") : ""});
        labels.set(label.sha256, label);
      } catch {}
    }
    return [...labels.values()];
  } catch { return []; }
}

export async function sha256Bytes(bytes, cryptoApi = globalThis.crypto) {
  if (!cryptoApi?.subtle) return null;
  try {
    const digest = await cryptoApi.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  } catch { return null; }
}

// Keep the selected button in the DOM so keyboard focus survives selection.
export function markCatalogSelection(rows, selected) {
  for (const row of rows) row.setAttribute("aria-current", String(row === selected));
}

// G1M and G1T can both be matched against catalog SHA-256 values. Other
// formats are metadata-only, so no hash is computed for them.
export async function hashAssetBytes(ext, bytes, cryptoApi = globalThis.crypto) {
  return ext === "g1m" || ext === "g1t" ? sha256Bytes(bytes, cryptoApi) : null;
}

// ---------------------------------------------------------------------------
// Inventory catalog (eigetsu-catalog/1 JSONL). Imported catalogs live in
// memory only; this module never stores or sends them anywhere.
// ---------------------------------------------------------------------------
export const CATALOG_SCHEMA = "eigetsu-catalog/2";
export const CATALOG_SCHEMAS = new Set(["eigetsu-catalog/1", CATALOG_SCHEMA]);
export const MAX_CATALOG_ENTRIES = 200000;
export const MAX_CATALOG_IDENTITIES = 50000;
export const MAX_IDENTITY_NAME = 80;
export const CATALOG_PAGE_SIZE = 100;

const fileIdPattern = /^[0-9a-f]{8}$/;
const typeIdPattern = /^[0-9a-f]{8}$/;
const extensionPattern = /^[a-z0-9]+$/;
const identitySourcePattern = /^embedded:[a-z0-9]+$/;
const confidenceLevels = new Set(["high", "medium", "low"]);
const isCount = n => Number.isSafeInteger(n) && n >= 0;

function catalogMeta(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid catalog meta line.");
  if (value.kind !== "meta") throw new Error("Catalog is missing its meta line.");
  if (!CATALOG_SCHEMAS.has(value.schema)) throw new Error("Unsupported catalog schema: " + String(value.schema ?? "missing") + ".");
  if (typeof value.generated !== "string" || Number.isNaN(Date.parse(value.generated))) throw new Error("Catalog meta has an invalid generated timestamp.");
  if (!value.source || typeof value.source !== "object" || Array.isArray(value.source)) throw new Error("Catalog meta is missing source counts.");
  const source = {};
  for (const key of ["entries", "archives", "extensions", "bytes", "duplicateGroups", "duplicateRows"]) {
    if (!isCount(value.source[key])) throw new Error("Catalog meta source." + key + " is invalid.");
    source[key] = value.source[key];
  }
  if (value.source.identities !== undefined) {
    if (!isCount(value.source.identities)) throw new Error("Catalog meta source.identities is invalid.");
    source.identities = value.source.identities;
  }
  if (!value.archives || typeof value.archives !== "object" || Array.isArray(value.archives)) throw new Error("Catalog meta is missing its archive map.");
  const archives = new Map();
  for (const [name, info] of Object.entries(value.archives)) {
    if (!name || !info || typeof info !== "object" || !isCount(info.bytes) || !hashPattern.test(info.sha256 ?? "")) {
      throw new Error("Catalog meta archive record is invalid: " + (name || "(empty path)"));
    }
    archives.set(name, {bytes: info.bytes, sha256: info.sha256});
  }
  return {schema: value.schema, generated: value.generated, source, archives};
}

function catalogAsset(value) {
  if (!value || typeof value !== "object" || Array.isArray(value) || value.kind !== "asset") return null;
  if (!fileIdPattern.test(value.fileId ?? "") || !typeIdPattern.test(value.typeId ?? "")) return null;
  if (typeof value.ext !== "string" || !extensionPattern.test(value.ext)) return null;
  if (!isCount(value.size) || !hashPattern.test(value.sha256 ?? "")) return null;
  if (typeof value.archive !== "string" || !value.archive || !isCount(value.offset)) return null;
  return {fileId: value.fileId, typeId: value.typeId, ext: value.ext, size: value.size, sha256: value.sha256, archive: value.archive, offset: value.offset};
}

function catalogIdentity(value) {
  if (!value || typeof value !== "object" || Array.isArray(value) || value.kind !== "identity") return null;
  if (!hashPattern.test(value.sha256 ?? "")) return null;
  const fileId = value.fileId ?? null;
  if (fileId !== null && !fileIdPattern.test(fileId)) return null;
  const name = typeof value.name === "string" ? value.name.trim().slice(0, MAX_IDENTITY_NAME) : "";
  if (!name) return null;
  if (typeof value.source !== "string" || !identitySourcePattern.test(value.source)) return null;
  if (!confidenceLevels.has(value.confidence)) return null;
  return {kind: "identity", sha256: value.sha256, fileId, name, source: value.source, confidence: value.confidence};
}

// Parse a catalog JSONL document. The meta line and schema are required;
// malformed asset and identity lines are skipped and counted. Entry and
// identity caps are enforced while parsing so an oversized document never
// becomes a full in-memory list. Identity lines are a v2 feature; a v1
// document keeps its original meaning and treats them as malformed.
export function parseCatalog(text) {
  if (typeof text !== "string") throw new Error("Catalog must be text.");
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  let meta = null, errors = 0;
  const entries = [], identities = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (!meta) {
      let value;
      try { value = JSON.parse(line); } catch { throw new Error("Catalog is missing its meta line."); }
      meta = catalogMeta(value);
      continue;
    }
    let value;
    try { value = JSON.parse(line); } catch { errors++; continue; }
    if (value?.kind === "identity") {
      const identity = meta.schema === CATALOG_SCHEMA ? catalogIdentity(value) : null;
      if (!identity) { errors++; continue; }
      if (identities.length >= MAX_CATALOG_IDENTITIES) throw new Error("Catalog exceeds the " + MAX_CATALOG_IDENTITIES.toLocaleString("en-US") + " identity limit.");
      identities.push(identity);
      continue;
    }
    const entry = catalogAsset(value);
    if (!entry) { errors++; continue; }
    if (entries.length >= MAX_CATALOG_ENTRIES) throw new Error("Catalog exceeds the " + MAX_CATALOG_ENTRIES.toLocaleString("en-US") + " entry limit.");
    entries.push(entry);
  }
  if (!meta) throw new Error("Catalog is empty or missing its meta line.");
  return {meta, entries, identities, errors};
}

function identityKind(entry) {
  if (entry?.status === "verified") return "verified";
  if (entry?.status === "personal") return "personal";
  if (entry?.kind === "identity" || String(entry?.source ?? "").startsWith("embedded:")) return "embedded";
  return "candidate";
}
const identityRank = {verified: 4, personal: 3, embedded: 2, candidate: 1};
const asMatch = match => match && typeof match === "object" && "entry" in match ? match : {entry: match, exact: true};

// Match quality comes first: an exact SHA-256 match always outranks a
// file-ID-only hint. Within exact matches the order is verified > personal >
// embedded > candidate. A hint is always reported as a candidate-level
// "File ID hint" and is never verified or exact.
export function pickIdentity(matches = []) {
  const normalized = matches.map(asMatch).filter(match => match.entry);
  if (!normalized.length) return {kind: "unknown", entry: null, hint: false, exact: false};
  const exact = normalized.filter(match => match.exact);
  const pool = exact.length ? exact : normalized;
  let best = pool[0];
  for (const match of pool) if (identityRank[identityKind(match.entry)] > identityRank[identityKind(best.entry)]) best = match;
  if (!exact.length) return {kind: "candidate", entry: best.entry, hint: true, exact: false};
  return {kind: identityKind(best.entry), entry: best.entry, hint: false, exact: true};
}

export function resolveIdentity(asset, references = [], personal = [], identities = []) {
  return pickIdentity(collectMatches(asset, indexIdentities([...personal, ...references, ...identities])));
}

export function identityLabel(identity) {
  if (identity?.hint) return "File ID hint";
  return identity?.kind === "personal" ? "Personal label"
    : identity?.kind === "verified" ? "Verified reference"
    : identity?.kind === "embedded" ? "Embedded name"
    : identity?.kind === "candidate" ? (identity.entry?.status === "reference" ? "Scene reference · unverified" : "Reference candidate · unverified")
    : "Unknown identity";
}

function pushIndex(map, key, entry) {
  if (!key) return;
  if (!map.has(key)) map.set(key, []);
  map.get(key).push(entry);
}
function indexIdentities(entries) {
  const bySha = new Map(), byFileId = new Map();
  for (const entry of entries) {
    pushIndex(bySha, entry.sha256, entry);
    pushIndex(byFileId, entry.fileId, entry);
  }
  return {bySha, byFileId};
}
// A single match collector for standalone resolution and the browsing model.
// An entry matching both SHA-256 and file ID is exact.
function collectMatches(asset, {bySha, byFileId}) {
  const matches = new Map();
  for (const entry of bySha.get(asset.sha256) ?? []) matches.set(entry, true);
  for (const entry of byFileId.get(asset.fileId) ?? []) if (!matches.has(entry)) matches.set(entry, false);
  return [...matches].map(([entry, exact]) => ({entry, exact}));
}

// Build the unified browsing model once per import: extension and archive
// counts, duplicate SHA-256 groups, file-ID collision groups and identity
// resolution indexes.
export function buildCatalogModel({entries = [], references = [], personal = [], identities = []} = {}) {
  const extensions = new Map(), allFileIds = new Map(), shaGroups = new Map();
  const archiveNames = new Set();
  let totalBytes = 0;
  for (const entry of entries) {
    extensions.set(entry.ext, (extensions.get(entry.ext) ?? 0) + 1);
    archiveNames.add(entry.archive);
    totalBytes += entry.size;
    let sha = shaGroups.get(entry.sha256);
    if (!sha) shaGroups.set(entry.sha256, sha = {sha256: entry.sha256, count: 0, totalBytes: 0});
    sha.count++; sha.totalBytes += entry.size;
    let id = allFileIds.get(entry.fileId);
    if (!id) allFileIds.set(entry.fileId, id = {fileId: entry.fileId, count: 0});
    id.count++;
  }
  const duplicateGroups = new Map([...shaGroups].filter(([, group]) => group.count > 1));
  const duplicateRows = [...duplicateGroups.values()].reduce((n, group) => n + group.count, 0);
  // Only collisions are retained; a unique file ID is simply absent.
  const fileIdGroups = new Map([...allFileIds].filter(([, group]) => group.count > 1));
  const fileIdCollisions = fileIdGroups.size;
  const extensionList = [...extensions].map(([ext, count]) => ({ext, count}))
    .sort((a, b) => b.count - a.count || a.ext.localeCompare(b.ext));
  const identityIndex = indexIdentities([...personal, ...references, ...identities]);
  const identityFor = asset => pickIdentity(collectMatches(asset, identityIndex));
  const namesFor = asset => {
    const seen = new Map(), names = [];
    for (const {entry, exact} of collectMatches(asset, identityIndex)) {
      if (!entry.name) continue;
      const source = entry.source ?? (entry.status === "personal" ? "personal" : "reference");
      const key = [entry.name, source, entry.confidence ?? "", exact].join("|");
      const aliases = Array.isArray(entry.aliases) ? entry.aliases : [];
      if (seen.has(key)) {
        const record = seen.get(key);
        for (const alias of aliases) if (!record.aliases.includes(alias)) record.aliases.push(alias);
        continue;
      }
      const record = {name: entry.name, aliases: [...aliases], source, confidence: entry.confidence ?? null, kind: identityKind(entry), exact};
      seen.set(key, record);
      names.push(record);
    }
    return names.sort((a, b) => Number(b.exact) - Number(a.exact) ||
      identityRank[b.kind] - identityRank[a.kind] || a.name.localeCompare(b.name));
  };
  return {
    entries, extensions, extensionList, totalBytes,
    duplicateGroups, duplicateRows, fileIdGroups, fileIdCollisions, identityFor, namesFor,
    stats: {
      entries: entries.length, extensions: extensions.size, archives: archiveNames.size,
      bytes: totalBytes, duplicateGroups: duplicateGroups.size,
      duplicateRows, fileIdCollisions, identities: identities.length
    }
  };
}

// Every whitespace-separated term must match at least one indexed field.
// File IDs and type IDs match with or without a 0x prefix, names and aliases
// match as substrings, and SHA-256 terms match the full value or any prefix.
export function searchAssets(assets, query, identityFor = null, namesFor = null) {
  const terms = normalizeSearch(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return assets;
  return assets.filter(asset => {
    const parts = [asset.fileId, "0x" + asset.fileId, asset.typeId, "0x" + asset.typeId,
      asset.ext, asset.archive];
    const identity = identityFor ? identityFor(asset) : null;
    const entry = identity?.entry;
    if (entry) parts.push(entry.name, entry.variant, ...(entry.aliases ?? []));
    const names = namesFor ? namesFor(asset) : null;
    if (names) for (const record of names) parts.push(record.name, ...(record.aliases ?? []));
    const haystack = normalizeSearch(parts.join(" "));
    return terms.every(term => haystack.includes(term) || asset.sha256.startsWith(term));
  });
}

export const CATALOG_CATEGORIES = Object.freeze(["models", "movies", "textures", "other-supported"]);
// Map an asset extension (inventory row) to a catalog type category.
export function catalogCategory(ext) {
  const e = String(ext ?? "").toLowerCase();
  if (e === "g1m" || e === "g1mx") return "models";
  if (e === "g1t") return "textures";
  if (e === "bin") return "movies";
  return "other-supported";
}
// Category for built-in catalog entries / cinematic labels.
export function catalogEntryCategory(entry) {
  if (!entry) return "other-supported";
  if (entry.id === "local-cinematic-a-wish" || entry.kind === "movie") return "movies";
  // Reference/personal catalog entries represent model identities.
  return "models";
}

export function filterAssets(assets, {ext = "", identity = "", duplicatesOnly = false, category = ""} = {}, {identityFor = null, duplicateGroups = null} = {}) {
  return assets.filter(asset => {
    if (ext && asset.ext !== ext) return false;
    if (category && catalogCategory(asset.ext) !== category) return false;
    if (duplicatesOnly && !((duplicateGroups?.get(asset.sha256)?.count ?? 1) > 1)) return false;
    if (identity) {
      const resolved = identityFor ? identityFor(asset) : {kind: "unknown", hint: false};
      if (identity === "hint" ? !resolved.hint : resolved.kind !== identity) return false;
    }
    return true;
  });
}

export function pageSlice(items, limit = CATALOG_PAGE_SIZE) {
  const total = items.length;
  const requested = Number.isFinite(limit) ? Math.floor(limit) : CATALOG_PAGE_SIZE;
  const shown = Math.max(0, Math.min(total, requested));
  return {items: items.slice(0, shown), total, shown, remaining: total - shown, hasMore: shown < total};
}

export const localCinematicLabel = {id:"local-cinematic-a-wish",name:'"A Wish" Cinematic',aliases:["A Wish"],variant:"User-identified local cinematic",status:"reference",fileId:"da4428a1",filename:"da4428a1.bin",sha256:"72c87e7f10fc8742f1aa630ffb26b5dfc883005cf6c508df6cf66591c7fade28",evidence:"User visually identified A Wish in an audited local contact sheet. Local movie opening requires a unique complete SHA-256 match."};
