// SPDX-License-Identifier: GPL-3.0-only
// Reads an extracted FData inventory (entries.jsonl with an optional
// archives.jsonl) into the in-memory eigetsu-catalog/2 shape. The conversion
// mirrors tools/build-catalog.mjs, which shares the validators below. Imported
// inventories stay in browser memory; this module never stores or sends them.
import {CATALOG_SCHEMA, MAX_CATALOG_ENTRIES} from "./catalog.js";

const isHex = (value, length) =>
  typeof value === "string" && value.length === length && /^[0-9a-f]+$/.test(value);
const isCount = n => Number.isSafeInteger(n) && n >= 0;
const fmt = n => n.toLocaleString("en-US");

export function addInventoryBytes(total, size) {
  const result = total + size;
  if (!Number.isSafeInteger(result)) throw new Error("Inventory byte total exceeds the safe integer limit.");
  return result;
}

// The output suffix is the extracted file's extension. Unknown or absent
// suffixes fall back to "bin", exactly as the offline converter does.
export function extensionOf(output) {
  const base = String(output ?? "").split(/[\\/]/).pop();
  const dot = base.lastIndexOf(".");
  if (dot < 0 || dot === base.length - 1) return "bin";
  const ext = base.slice(dot + 1).toLowerCase();
  return /^[a-z0-9]+$/.test(ext) ? ext : "bin";
}

// Validate one entries.jsonl record. Returns null when valid, otherwise a
// short reason. tools/build-catalog.mjs turns the reason into its fatal error.
export function entryProblem(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "expected an object";
  if (!isHex(value.file_id, 8)) return "invalid file_id";
  if (!isHex(value.type_id, 8)) return "invalid type_id";
  if (!isHex(value.sha256, 64)) return "invalid sha256";
  if (!isCount(value.bytes)) return "invalid bytes";
  if (!isCount(value.offset)) return "invalid offset";
  if (typeof value.source !== "string" || !value.source) return "missing source archive";
  if (typeof value.output !== "string" || !value.output) return "missing output path";
  return null;
}

// Validate one archives.jsonl record. The extraction's post-read fields
// (sha256_after, unchanged, extracted, errors) are not part of the archive map.
export function archiveProblem(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "expected an object";
  if (typeof value.source !== "string" || !value.source) return "missing source";
  if (!isCount(value.bytes)) return "invalid bytes";
  if (!isHex(value.sha256, 64)) return "invalid sha256";
  return null;
}

function splitLines(text) {
  return String(text ?? "").replace(/^\uFEFF/, "").split(/\r?\n/);
}

// Catalogs require a meta line first. Inventories may contain malformed lines
// anywhere, so detect them using the first valid inventory record.
export function catalogInputKind(text) {
  let first = true;
  for (const raw of splitLines(text)) {
    const line = raw.trim();
    if (!line) continue;
    let value;
    try { value = JSON.parse(line); } catch { first = false; continue; }
    if (first && value?.kind === "meta") return "catalog";
    first = false;
    // Never reinterpret a damaged catalog as an extraction inventory.
    if (value?.kind === "meta" || value?.kind === "asset" || value?.kind === "identity") return null;
    if (entryProblem(value) === null) return "entries";
    if (value?.file_id === undefined && value?.output === undefined && archiveProblem(value) === null) return "archives";
  }
  return null;
}

function parseEntries(text) {
  const entries = [], extensions = new Set(), shaCounts = new Map(), archiveNames = new Set();
  let errors = 0, bytes = 0;
  for (const raw of splitLines(text)) {
    const line = raw.trim();
    if (!line) continue;
    let value;
    try { value = JSON.parse(line); } catch { errors++; continue; }
    if (entryProblem(value)) { errors++; continue; }
    if (entries.length >= MAX_CATALOG_ENTRIES) {
      throw new Error("The entries inventory exceeds the " + fmt(MAX_CATALOG_ENTRIES) + " entry limit.");
    }
    const ext = extensionOf(value.output);
    entries.push({
      fileId: value.file_id, typeId: value.type_id, ext, size: value.bytes,
      sha256: value.sha256, archive: value.source, offset: value.offset
    });
    extensions.add(ext);
    bytes = addInventoryBytes(bytes, value.bytes);
    shaCounts.set(value.sha256, (shaCounts.get(value.sha256) ?? 0) + 1);
    archiveNames.add(value.source);
  }
  return {entries, errors, extensions, bytes, shaCounts, archiveNames};
}

function parseArchives(text) {
  const archives = new Map();
  let errors = 0;
  for (const raw of splitLines(text)) {
    const line = raw.trim();
    if (!line) continue;
    let value;
    try { value = JSON.parse(line); } catch { errors++; continue; }
    if (archiveProblem(value)) { errors++; continue; }
    // A repeated source is ambiguous; keep the first record and count it.
    if (archives.has(value.source)) { errors++; continue; }
    archives.set(value.source, {bytes: value.bytes, sha256: value.sha256});
  }
  return {archives, errors};
}

// Assemble the same meta and asset records that tools/build-catalog.mjs writes,
// without touching the file system. archivesText is optional: when it is
// omitted, every referenced archive is kept with null bytes and sha256 so the
// UI shows its hash as Unknown instead of inventing one.
export function assembleInventoryCatalog({entriesText, archivesText = null} = {}) {
  if (typeof entriesText !== "string") throw new Error("The entries inventory must be text.");
  const parsed = parseEntries(entriesText);
  const parsedArchives = archivesText === null || archivesText === undefined ? null : parseArchives(archivesText);
  if (!parsed.entries.length) throw new Error("The entries inventory has no valid entries.");
  if (parsedArchives) {
    const missing = [...parsed.archiveNames].filter(name => !parsedArchives.archives.has(name));
    if (missing.length) {
      throw new Error("Entries reference " + fmt(missing.length) + " archive(s) missing from archives.jsonl, e.g. " + missing[0] + ".");
    }
  }
  const archives = new Map();
  if (parsedArchives) for (const [name, info] of parsedArchives.archives) archives.set(name, info);
  else for (const name of parsed.archiveNames) archives.set(name, {bytes: null, sha256: null});
  let duplicateGroups = 0, duplicateRows = 0;
  for (const count of parsed.shaCounts.values()) if (count > 1) { duplicateGroups++; duplicateRows += count; }
  const meta = {
    schema: CATALOG_SCHEMA,
    generated: new Date().toISOString(),
    source: {
      entries: parsed.entries.length,
      archives: archives.size,
      extensions: parsed.extensions.size,
      bytes: parsed.bytes,
      duplicateGroups,
      duplicateRows
    },
    archives
  };
  return {
    meta,
    entries: parsed.entries,
    identities: [],
    errors: parsed.errors + (parsedArchives?.errors ?? 0),
    entryErrors: parsed.errors,
    archiveErrors: parsedArchives?.errors ?? 0,
    archivesLoaded: !!parsedArchives
  };
}
