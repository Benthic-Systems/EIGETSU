// SPDX-License-Identifier: GPL-3.0-only
// Research validation: schema, cross-record rules, Markdown body lint and
// automated redaction checks (§12). Usage: node tools/website/validate-research.mjs
import { readFile, readdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { LICENSING_CLEARANCE, PUBLIC_STATUSES, hasStructuredLicensingGate, validatePublication } from "./lib/publication-schema.mjs";
import { lintMarkdown, renderMarkdown } from "./lib/markdown.mjs";
import { assertSearchIndex, buildSearchIndex, INDEX_ALLOWED_FIELDS } from "./lib/search-index.mjs";

export const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

export const REDACTION_ERROR_PATTERNS = Object.freeze([
  ["conflict marker", /^(?:<<<<<<<|=======|>>>>>>>)/m],
  ["absolute local path", /(?:[A-Z]:\\|\/Users\/|file:\/\/)/i],
  ["localhost", /\b(?:localhost|127\.0\.0\.1|\[::1\])\b/i],
  ["credentials-like pattern", /(?:\b(?:api[_-]?key|secret|password|passwd|token|cookie|session[_-]?id)\s*[:=]\s*\S+|\bBearer\s+[A-Za-z0-9._~+/=-]{12,})/i],
]);

export const REDACTION_WARNING_PATTERNS = Object.freeze([
  ["hexadecimal offset", /\b0x[0-9a-fA-F]{4,}\b/],
  ["IP address", /\b(?:\d{1,3}\.){3}\d{1,3}\b/],
  ["email address", /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/],
  ["game build number", /\b(?:build|ver(?:sion)?)\s*\.?\s*\d+\.\d+(?:\.\d+)*\b/i],
  ["third-party executable reference", /\b[A-Za-z0-9_.-]+\.(?:exe|dll|so|dylib|bin|pak|压缩包)\b/i],
]);

export function lintRedactionText(text) {
  const errors = [];
  const warnings = [];
  for (const [label, pattern] of REDACTION_ERROR_PATTERNS) {
    if (pattern.test(text)) errors.push(`redaction: ${label}`);
  }
  for (const [label, pattern] of REDACTION_WARNING_PATTERNS) {
    if (pattern.test(text)) warnings.push(`redaction warning: ${label}`);
  }
  return { errors, warnings };
}

function collectTexts(record) {
  const texts = [record.title, record.abstract, record.team, record.sourceRef ?? ""];
  texts.push(...(record.keywords ?? []), ...(record.tags ?? []), ...(record.authors ?? []).map((a) => a.name));
  texts.push(...(record.revisions ?? []).map((r) => r.summary));
  texts.push(...(record.references ?? []).map((r) => r.title + " " + (r.url ?? "")));
  if (record.redactionReview) texts.push(record.redactionReview.notes);
  if (record.withdrawn) texts.push(record.withdrawn.reason, record.withdrawn.notice);
  return texts;
}

export async function loadResearch() {
  const taxonomy = JSON.parse(await readFile(resolve(root, "research/taxonomy.json"), "utf8"));
  const dir = resolve(root, "research/publications");
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); }
  catch (error) { if (error.code === "ENOENT") entries = []; else throw error; }
  const records = [];
  const bodies = new Map();
  const headingsById = new Map();
  for (const entry of entries.filter((e) => e.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    const file = resolve(dir, entry.name, "publication.json");
    let raw;
    try { raw = await readFile(file, "utf8"); }
    catch (error) { if (error.code === "ENOENT") continue; throw error; }
    const record = JSON.parse(raw);
    records.push(record);
    const bodyFile = resolve(dir, entry.name, "index.md");
    let body = "";
    try { body = await readFile(bodyFile, "utf8"); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
    bodies.set(record.id, body);
  }
  records.sort((a, b) => String(a.id).localeCompare(String(b.id)));
  return { taxonomy, records, bodies, headingsById };
}

export async function validateResearchData({ taxonomy, records, bodies, headingsById }) {
  const errors = [];
  const warnings = [];
  const categoryUrls = new Map();
  const categoryIds = new Set();
  for (const category of taxonomy.categories ?? []) {
    if (categoryIds.has(category.id)) errors.push(`taxonomy: duplicate category id "${category.id}"`);
    categoryIds.add(category.id);
    if (categoryUrls.has(category.url)) errors.push(`taxonomy: duplicate URL "${category.url}"`);
    categoryUrls.set(category.url, category.id);
  }

  const byId = new Map();
  const byUrl = new Map();
  const publicRecords = [];
  for (const record of records) {
    const id = record.id;
    const tag = typeof id === "string" ? id : "<invalid>";
    const result = validatePublication(record, { taxonomy });
    errors.push(...result.errors.map((message) => `[${tag}] ${message}`));
    warnings.push(...result.warnings.map((message) => `[${tag}] ${message}`));
    if (typeof id === "string") {
      if (byId.has(id)) errors.push(`duplicate ID ${id}`);
      byId.set(id, record);
      const url = `/research/publications/${id.toLowerCase()}/`;
      if (byUrl.has(url)) errors.push(`duplicate URL ${url}`);
      byUrl.set(url, id);
      if (id !== id.toUpperCase()) errors.push(`[${tag}] id must be uppercase R-YYYY-NNN`);
    }

    const body = bodies.get(id) ?? "";
    const isPublic = PUBLIC_STATUSES.includes(record.status);
    const isWithdrawn = Boolean(record.withdrawn);
    if (isPublic) {
      if (body.trim() === "") errors.push(`[${tag}] missing body (index.md)`);
      else {
        for (const message of lintMarkdown(body, { references: record.references ?? [] })) errors.push(`[${tag}] ${message}`);
        if (!isWithdrawn) {
          try {
            headingsById.set(id, renderMarkdown(body, { references: record.references ?? [] }).headings);
          } catch (error) {
            errors.push(`[${tag}] ${error.message}`);
          }
        }
      }
    }

    const texts = collectTexts(record);
    if (isPublic && body) texts.push(body);
    for (const text of texts) {
      const lint = lintRedactionText(text);
      for (const message of lint.errors) errors.push(`[${tag}] ${message}`);
      for (const message of lint.warnings) warnings.push(`[${tag}] ${message}`);
    }
    const uniqueWarnings = [...new Set(warnings.filter((w) => w.startsWith(`[${tag}] redaction warning:`)))];
    if (uniqueWarnings.length && !record.redactionReview) {
      errors.push(`[${tag}] redactionReview required because automated lint raised warnings`);
    }
    if (isPublic) {
      if (!LICENSING_CLEARANCE && !hasStructuredLicensingGate(record)) {
        errors.push(`[${tag}] licensing clearance is false and no structured MASTER interim licensing reference is recorded (D4, §13)`);
      }
      publicRecords.push(record);
    }
  }

  for (const record of records) {
    const id = record.id;
    for (const related of record.related ?? []) {
      if (!byId.has(related)) errors.push(`[${id}] related ID "${related}" does not exist`);
      else if (!PUBLIC_STATUSES.includes(byId.get(related).status)) {
        errors.push(`[${id}] related ID "${related}" is not public`);
      }
    }
    for (const ref of record.references ?? []) {
      if (ref.publicationId !== undefined) {
        if (!byId.has(ref.publicationId)) errors.push(`[${id}] reference ID "${ref.publicationId}" does not exist`);
        else if (!PUBLIC_STATUSES.includes(byId.get(ref.publicationId).status)) {
          errors.push(`[${id}] reference ID "${ref.publicationId}" is not public`);
        }
      }
    }
    if (record.status === "superseded" && record.supersededBy) {
      const successor = byId.get(record.supersededBy);
      if (!successor) errors.push(`[${id}] supersededBy "${record.supersededBy}" does not exist`);
      else if (!PUBLIC_STATUSES.includes(successor.status)) errors.push(`[${id}] supersededBy "${record.supersededBy}" is not public`);
      else if (successor.status !== "published") errors.push(`[${id}] supersededBy "${record.supersededBy}" must be published`);
    }
  }

  // §12: no non-public record may appear in generated output or search index.
  const index = buildSearchIndex(publicRecords, headingsById);
  errors.push(...assertSearchIndex(index, publicRecords, records));
  const indexText = JSON.stringify(index);
  for (const record of records) {
    if (!PUBLIC_STATUSES.includes(record.status)) {
      if (indexText.includes(`"${record.id}"`)) errors.push(`non-public ID ${record.id} appears in search index`);
    }
  }
  return { errors, warnings: [...new Set(warnings)], publicRecords, byId, index };
}

export async function validateGeneratedPages({ records, byId, publicRecords, index }) {
  const errors = [];
  const websiteResearch = resolve(root, "website/research");
  let files = [];
  try { files = await readdir(websiteResearch, { recursive: true, withFileTypes: true }); }
  catch (error) { if (error.code === "ENOENT") return errors; throw error; }
  const htmlFiles = files.filter((entry) => entry.isFile() && entry.name === "index.html")
    .map((entry) => {
      // readdir recursive gives parentPath on Node 24
      return entry.parentPath ? resolve(entry.parentPath, entry.name) : null;
    })
    .filter(Boolean);
  const allowedUrls = new Set([
    "/research/", "/research/publications/", "/research/search-index.json",
    ...publicRecords.map((r) => `/research/publications/${r.id.toLowerCase()}/`),
    ...(await import("./lib/search-index.mjs")).buildSearchIndex(publicRecords, new Map()).map((e) => e.url),
  ]);
  const registry = JSON.parse(await readFile(resolve(root, "website/pages.json"), "utf8"));
  for (const page of registry.pages) {
    if (page.section === "research" && page.status === "live") allowedUrls.add(page.url);
  }
  for (const record of records) {
    if (PUBLIC_STATUSES.includes(record.status)) continue;
    const dir = resolve(websiteResearch, "publications", record.id.toLowerCase());
    // Withdrawn notices are checked separately by URL; they are not publications.
    if (record.withdrawn) continue;
    if (htmlFiles.some((f) => f === dir)) errors.push(`non-public record ${record.id} has generated HTML`);
  }
  for (const file of htmlFiles) {
    const html = await readFile(file, "utf8");
    for (const record of records) {
      if (PUBLIC_STATUSES.includes(record.status)) continue;
      if (record.withdrawn) continue;
      if (html.includes(`/${record.id.toLowerCase()}/`) || html.includes(`>${record.id}<`)) {
        errors.push(`non-public ID ${record.id} leaked in ${file}`);
      }
    }
  }
  const indexPath = resolve(websiteResearch, "search-index.json");
  let generatedIndex = null;
  try { generatedIndex = JSON.parse(await readFile(indexPath, "utf8")); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  if (generatedIndex) {
    const publicIds = new Set(publicRecords.map((r) => r.id));
    for (const entry of generatedIndex) {
      if (!publicIds.has(entry.id)) errors.push(`non-public ID ${entry.id} in generated search index`);
      for (const key of Object.keys(entry)) {
        if (!INDEX_ALLOWED_FIELDS.includes(key)) errors.push(`blacklisted field "${key}" in generated search index`);
      }
    }
  }
  return errors;
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  const data = await loadResearch();
  const result = await validateResearchData(data);
  const generated = await validateGeneratedPages({ ...data, ...result });
  const errors = [...result.errors, ...generated];
  if (errors.length) {
    console.error(`Research validation failed: ${errors.length} error(s)`);
    for (const error of errors) console.error("  ERROR: " + error);
  }
  if (result.warnings.length) {
    console.log(`Research validation: ${result.warnings.length} warning(s)`);
    for (const warning of result.warnings) console.log("  WARNING: " + warning);
  }
  console.log(`Records: ${data.records.length}; public: ${result.publicRecords.length}; index entries: ${result.index.length}; errors: ${errors.length}; warnings: ${result.warnings.length}`);
  if (errors.length) process.exitCode = 1;
}