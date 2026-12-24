// SPDX-License-Identifier: GPL-3.0-only
// Publication metadata schema for RESEARCH-PUBLICATION-STANDARD.md v1.0 (§4).
// Pure validation: no filesystem, no DOM. Returns structured errors and warnings.

export const SCHEMA_VERSION = 1;

// D4: no real record reaches published without MASTER's interim licensing
// position recorded in approval.reference while legal review is pending.
export const LICENSING_CLEARANCE = false;

// D4 interim licensing gate. A free-text substring is not sufficient: a real
// record must cite a dated, structured MASTER decision ID (§13). Synthetic
// demonstration fixtures use an explicit, non-authoritative fixture marker
// declaring that MASTER's interim position is pending.
export const MASTER_INTERIM_REFERENCE_RE =
  /^MASTER-INTERIM-LICENSING:\d{4}-\d{2}-\d{2}\/MASTER-[A-Z0-9-]+$/;
export const SYNTHETIC_FIXTURE_REFERENCE_RE =
  /^SYNTHETIC-FIXTURE:ERD-2026-091;interim-licensing-position=pending-MASTER-record$/;

export function hasStructuredLicensingGate(record) {
  const reference = record?.approval?.reference;
  if (typeof reference !== "string" || record?.approval?.by !== "MASTER") return false;
  if (MASTER_INTERIM_REFERENCE_RE.test(reference)) return true;
  const synthetic = (record.tags ?? []).includes("synthetic") ||
    /\bsynthetic\b/i.test(String(record.title ?? ""));
  return synthetic && SYNTHETIC_FIXTURE_REFERENCE_RE.test(reference);
}

export const STATUSES = Object.freeze(["draft", "under-review", "published", "superseded", "restricted"]);
export const PUBLIC_STATUSES = Object.freeze(["published", "superseded"]);
export const EVIDENCE = Object.freeze(["verified", "strongly-supported", "hypothesis", "unknown"]);
export const AUTHOR_ROLES = Object.freeze(["author", "editor", "contributor"]);
export const RESTRICTED_REASONS = Object.freeze([
  "permission", "eula", "privacy", "credentials", "offsets", "legal", "evidence", "other",
]);
export const STATUS_LABELS = Object.freeze({
  draft: "Draft", "under-review": "Under Review", published: "Published",
  superseded: "Superseded", restricted: "Restricted",
});
export const EVIDENCE_LABELS = Object.freeze({
  verified: "Verified", "strongly-supported": "Strongly supported",
  hypothesis: "Hypothesis", unknown: "Unknown",
});

export const ALLOWED_FIELDS = Object.freeze([
  "schemaVersion", "id", "title", "abstract", "authors", "team", "category",
  "tags", "status", "evidence", "created", "published", "updated",
  "supersededBy", "related", "references", "keywords", "revisions",
  "approval", "license", "redactionReview", "restrictedReason", "sourceRef",
  "withdrawn",
]);

const ID_RE = /^R-\d{4}-\d{3}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TAG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const VERSION_RE = /^\d+\.\d+$/;

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isPlainDate(value) {
  if (typeof value !== "string" || !DATE_RE.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

// Validation-only check against the current UTC date; never written to output.
function isFutureDate(value) {
  if (!isPlainDate(value)) return false;
  const today = new Date();
  const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const [year, month, day] = value.split("-").map(Number);
  return Date.UTC(year, month - 1, day) > todayUtc;
}

function checkDate(value, path, errors) {
  if (!isPlainDate(value)) {
    errors.push(`${path}: must be a real YYYY-MM-DD date`);
  } else if (isFutureDate(value)) {
    errors.push(`${path}: must not be a future date`);
  }
}

function checkKeys(value, allowed, path, errors, label = "field") {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) errors.push(`${path}: unknown ${label} "${key}"`);
  }
}

/**
 * Validate one publication record.
 * @param {unknown} record
 * @param {{taxonomy?: object}} options
 * @returns {{errors: string[], warnings: string[]}}
 */
export function validatePublication(record, { taxonomy } = {}) {
  const errors = [];
  const warnings = [];
  const err = (message) => errors.push(message);
  if (!isObject(record)) return { errors: ["record: must be a JSON object"], warnings };

  checkKeys(record, ALLOWED_FIELDS, "record", errors);

  if (record.schemaVersion !== SCHEMA_VERSION || !Number.isInteger(record.schemaVersion)) {
    err("schemaVersion: must be integer 1");
  }
  if (typeof record.id !== "string" || !ID_RE.test(record.id)) {
    err(`id: must match R-YYYY-NNN (got ${JSON.stringify(record.id)})`);
  }
  if (typeof record.title !== "string" || record.title.length < 5 || record.title.length > 120) {
    err("title: must be a string of 5-120 characters");
  }
  if (typeof record.abstract !== "string" || record.abstract.length < 50 || record.abstract.length > 400) {
    err("abstract: must be a plain-text string of 50-400 characters");
  } else if (/\[[^\]]+\]\([^)]+\)|<[a-z]/i.test(record.abstract)) {
    err("abstract: must be plain text with no links or HTML");
  }

  if (!Array.isArray(record.authors) || record.authors.length === 0) {
    err("authors: must be a non-empty array of {name, role?}");
  } else {
    record.authors.forEach((author, index) => {
      const path = `authors[${index}]`;
      if (!isObject(author)) { err(`${path}: must be an object`); return; }
      checkKeys(author, ["name", "role"], path, errors, "author field");
      if (typeof author.name !== "string" || author.name.trim() === "") err(`${path}.name: required non-empty string`);
      if (author.role !== undefined && !AUTHOR_ROLES.includes(author.role)) {
        err(`${path}.role: must be one of ${AUTHOR_ROLES.join(", ")}`);
      }
    });
  }

  if (typeof record.team !== "string" || record.team.trim() === "") err("team: required non-empty string");
  if (typeof record.category !== "string" || record.category.trim() === "") {
    err("category: required string");
  } else if (taxonomy && !taxonomy.categories?.some((c) => c.id === record.category)) {
    err(`category: unknown category "${record.category}"`);
  }

  if (record.tags !== undefined) {
    if (!Array.isArray(record.tags) || record.tags.length > 10) {
      err("tags: must be an array of at most 10 strings");
    } else {
      const seen = new Set();
      record.tags.forEach((tag, index) => {
        if (typeof tag !== "string" || !TAG_RE.test(tag)) {
          err(`tags[${index}]: must be lowercase kebab-case`);
        } else if (seen.has(tag)) {
          err(`tags[${index}]: duplicate tag "${tag}"`);
        } else seen.add(tag);
      });
    }
  }

  if (!STATUSES.includes(record.status)) err(`status: must be one of ${STATUSES.join(", ")}`);
  if (!EVIDENCE.includes(record.evidence)) err(`evidence: must be one of ${EVIDENCE.join(", ")}`);

  checkDate(record.created, "created", errors);
  checkDate(record.updated, "updated", errors);
  if (isPlainDate(record.created) && isPlainDate(record.updated) && record.updated < record.created) {
    err("updated: must be >= created");
  }
  if (record.published !== undefined) {
    checkDate(record.published, "published", errors);
    if (isPlainDate(record.created) && record.published < record.created) err("published: must be >= created");
  }

  const isPublic = PUBLIC_STATUSES.includes(record.status);
  if (isPublic) {
    if (record.published === undefined) err(`published: required for status "${record.status}"`);
    if (!isObject(record.approval)) {
      err("approval: required object {by, date, reference} for public status");
    } else {
      checkKeys(record.approval, ["by", "date", "reference"], "approval", errors, "approval field");
      if (record.approval.by !== "MASTER") err("approval.by: must be MASTER");
      checkDate(record.approval.date, "approval.date", errors);
      if (typeof record.approval.reference !== "string" || record.approval.reference.trim() === "") {
        err("approval.reference: required non-empty string");
      }
      if (!LICENSING_CLEARANCE && !hasStructuredLicensingGate(record)) {
        err("approval.reference: licensing clearance is false; cite MASTER-INTERIM-LICENSING:<YYYY-MM-DD>/<MASTER-ID> (or the explicit synthetic-fixture convention) in approval.reference (D4, §13)");
      }
    }
    if (typeof record.license !== "string" || record.license.trim() === "") {
      err("license: required for public status (SPDX id or project-default)");
    }
  }

  if (record.status === "superseded") {
    if (typeof record.supersededBy !== "string" || !ID_RE.test(record.supersededBy)) {
      err("supersededBy: required publication ID for superseded status");
    }
  } else if (record.supersededBy !== undefined) {
    err("supersededBy: only allowed for superseded status");
  }

  if (record.status === "restricted") {
    if (!RESTRICTED_REASONS.includes(record.restrictedReason)) {
      err(`restrictedReason: required for restricted status; one of ${RESTRICTED_REASONS.join(", ")}`);
    }
  } else if (record.restrictedReason !== undefined) {
    err("restrictedReason: only allowed for restricted status");
  }

  if (record.related !== undefined) {
    if (!Array.isArray(record.related)) err("related: must be an array of publication IDs");
    else record.related.forEach((id, index) => {
      if (typeof id !== "string" || !ID_RE.test(id)) err(`related[${index}]: invalid publication ID`);
    });
  }

  if (record.references !== undefined) {
    if (!Array.isArray(record.references)) err("references: must be an array");
    else record.references.forEach((ref, index) => {
      const path = `references[${index}]`;
      if (!isObject(ref)) { err(`${path}: must be an object`); return; }
      checkKeys(ref, ["title", "url", "publicationId"], path, errors, "reference field");
      if (typeof ref.title !== "string" || ref.title.trim() === "") err(`${path}.title: required non-empty string`);
      if (ref.url === undefined && ref.publicationId === undefined) {
        err(`${path}: at least one of url or publicationId required`);
      }
      if (ref.url !== undefined && typeof ref.url !== "string") err(`${path}.url: must be a string`);
      if (ref.publicationId !== undefined && (typeof ref.publicationId !== "string" || !ID_RE.test(ref.publicationId))) {
        err(`${path}.publicationId: invalid publication ID`);
      }
    });
  }

  if (record.keywords !== undefined) {
    if (!Array.isArray(record.keywords) || record.keywords.length > 20) {
      err("keywords: must be an array of at most 20 strings");
    } else record.keywords.forEach((keyword, index) => {
      if (typeof keyword !== "string" || keyword.trim() === "") err(`keywords[${index}]: must be a non-empty string`);
    });
  }

  if (!Array.isArray(record.revisions) || record.revisions.length === 0) {
    err("revisions: must contain at least one {version, date, summary, status?}");
  } else {
    let previousDate = null;
    let previousVersion = null;
    const versionParts = (version) => version.split(".").map(Number);
    record.revisions.forEach((rev, index) => {
      const path = `revisions[${index}]`;
      if (!isObject(rev)) { err(`${path}: must be an object`); return; }
      checkKeys(rev, ["version", "date", "summary", "status"], path, errors, "revision field");
      if (typeof rev.version !== "string" || !VERSION_RE.test(rev.version)) {
        err(`${path}.version: must be MAJOR.MINOR`);
      }
      checkDate(rev.date, `${path}.date`, errors);
      if (typeof rev.summary !== "string" || rev.summary.trim() === "") err(`${path}.summary: required non-empty string`);
      if (rev.status !== undefined && !STATUSES.includes(rev.status)) err(`${path}.status: invalid status`);
      // Newest first: dates and MAJOR.MINOR versions must descend.
      if (isPlainDate(rev.date)) {
        if (previousDate !== null && rev.date > previousDate) err(`${path}.date: revisions must be newest first`);
        previousDate = rev.date;
      }
      if (typeof rev.version === "string" && VERSION_RE.test(rev.version)) {
        const [major, minor] = versionParts(rev.version);
        if (previousVersion !== null) {
          const [prevMajor, prevMinor] = previousVersion;
          if (major > prevMajor || (major === prevMajor && minor > prevMinor)) {
            err(`${path}.version: revision versions must be monotonically decreasing (newest first)`);
          }
          if (major === prevMajor && minor === prevMinor) {
            err(`${path}.version: duplicate revision version ${rev.version}`);
          }
        }
        previousVersion = [major, minor];
      }
    });
    const latest = record.revisions[0];
    if (isPlainDate(latest?.date) && isPlainDate(record.updated) && latest.date !== record.updated) {
      err("updated: must equal the latest revision date");
    }
  }

  if (record.redactionReview !== undefined) {
    if (!isObject(record.redactionReview)) {
      err("redactionReview: must be an object {by, date, notes}");
    } else {
      checkKeys(record.redactionReview, ["by", "date", "notes"], "redactionReview", errors, "redactionReview field");
      if (typeof record.redactionReview.by !== "string" || record.redactionReview.by.trim() === "") {
        err("redactionReview.by: required non-empty string");
      }
      checkDate(record.redactionReview.date, "redactionReview.date", errors);
      if (typeof record.redactionReview.notes !== "string" || record.redactionReview.notes.trim() === "") {
        err("redactionReview.notes: required non-empty string");
      }
    }
  }

  if (record.withdrawn !== undefined) {
    if (record.status !== "restricted") err("withdrawn: status must be restricted");
    if (!isObject(record.withdrawn)) {
      err("withdrawn: must be an object {date, reason, notice}");
    } else {
      checkKeys(record.withdrawn, ["date", "reason", "notice"], "withdrawn", errors, "withdrawn field");
      checkDate(record.withdrawn.date, "withdrawn.date", errors);
      if (typeof record.withdrawn.reason !== "string" || record.withdrawn.reason.trim() === "") {
        err("withdrawn.reason: required reason category");
      }
      if (typeof record.withdrawn.notice !== "string" || record.withdrawn.notice.trim() === "") {
        err("withdrawn.notice: required approved notice text");
      }
      if (record.published === undefined) err("published: withdrawn records must retain their original published date");
    }
  }

  if (record.sourceRef !== undefined && (typeof record.sourceRef !== "string" || record.sourceRef.trim() === "")) {
    err("sourceRef: must be a non-empty string");
  }

  return { errors, warnings };
}
