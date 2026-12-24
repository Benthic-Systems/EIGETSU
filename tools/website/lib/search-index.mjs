// SPDX-License-Identifier: GPL-3.0-only
// Public-only research search index (§10). No body text, restricted fields,
// sourceRefs, approval details or local paths ever enter this structure.

export const INDEX_ALLOWED_FIELDS = Object.freeze([
  "id", "title", "abstract", "keywords", "tags", "category",
  "authors", "published", "updated", "evidence", "status", "url", "headings",
]);

export function publicationUrl(id) {
  return `/research/publications/${id.toLowerCase()}/`;
}

/** Build search entries from public records, sorted by ID. */
export function buildSearchIndex(records, headingsById) {
  return [...records]
    .filter((record) => record.status === "published" || record.status === "superseded")
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((record) => ({
      id: record.id,
      title: record.title,
      abstract: record.abstract,
      keywords: [...(record.keywords ?? [])],
      tags: [...(record.tags ?? [])],
      category: record.category,
      authors: record.authors.map((author) => author.name),
      published: record.published,
      updated: record.updated,
      evidence: record.evidence,
      status: record.status,
      url: publicationUrl(record.id),
      headings: (headingsById.get(record.id) ?? []).map((heading) => heading.text),
    }));
}

/** Assert index integrity: exact public set, no blacklisted fields. */
export function assertSearchIndex(index, publicRecords, allRecords) {
  const errors = [];
  const publicIds = new Set(publicRecords.map((r) => r.id));
  const nonPublicIds = new Set(allRecords.filter((r) => !publicIds.has(r.id)).map((r) => r.id));
  const seen = new Set();
  for (const entry of index) {
    if (seen.has(entry.id)) errors.push(`duplicate index entry ${entry.id}`);
    seen.add(entry.id);
    if (!publicIds.has(entry.id)) errors.push(`non-public ID ${entry.id} in search index`);
    if (nonPublicIds.has(entry.id)) errors.push(`restricted/draft ID ${entry.id} leaked into search index`);
    for (const key of Object.keys(entry)) {
      if (!INDEX_ALLOWED_FIELDS.includes(key)) errors.push(`index entry ${entry.id}: blacklisted field "${key}"`);
    }
    if (typeof entry.url !== "string" || entry.url !== publicationUrl(entry.id)) {
      errors.push(`index entry ${entry.id}: invalid permanent URL`);
    }
    if (!["published", "superseded"].includes(entry.status)) {
      errors.push(`index entry ${entry.id}: invalid status`);
    }
  }
  for (const id of publicIds) {
    if (!seen.has(id)) errors.push(`public ID ${id} missing from search index`);
  }
  for (let i = 1; i < index.length; i++) {
    if (index[i - 1].id > index[i].id) errors.push("search index is not sorted by ID");
  }
  return errors;
}
