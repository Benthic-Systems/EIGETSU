// SPDX-License-Identifier: GPL-3.0-only
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { validatePublication, LICENSING_CLEARANCE } from "../lib/publication-schema.mjs";

const root = new URL("../../../", import.meta.url);
const taxonomy = JSON.parse(await readFile(new URL("research/taxonomy.json", root), "utf8"));

function fixture(overrides = {}) {
  return {
    schemaVersion: 1,
    id: "R-2026-800",
    title: "Synthetic fixture publication title",
    abstract: "A synthetic plain-text abstract of sufficient length to satisfy the fifty to four hundred character rule.",
    authors: [{ name: "Synthetic Author", role: "author" }],
    team: "Synthetic Demonstration Team",
    category: "computer-graphics",
    tags: ["synthetic", "fixture"],
    status: "published",
    evidence: "verified",
    created: "2026-12-01",
    published: "2026-12-10",
    updated: "2026-12-10",
    keywords: ["synthetic"],
    revisions: [{ version: "1.0", date: "2026-12-10", summary: "Synthetic initial release." }],
    approval: {
      by: "MASTER",
      date: "2026-12-10",
      reference: "ERD-2026-091 synthetic fixture; interim-licensing-position recorded by MASTER"
    },
    license: "project-default",
    ...overrides,
  };
}

function errorsOf(overrides) {
  return validatePublication(fixture(overrides), { taxonomy }).errors;
}

test("licensing clearance constant is false (D4)", () => {
  assert.equal(LICENSING_CLEARANCE, false);
});

test("a valid synthetic published record has no errors or warnings", () => {
  const result = validatePublication(fixture(), { taxonomy });
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings, []);
});

test("unknown top-level, author, approval, reference, revision and withdrawn fields are rejected", () => {
  assert.match(errorsOf({ mystery: 1 }).join("; "), /unknown field "mystery"/);
  assert.match(errorsOf({ authors: [{ name: "A", extra: 1 }] }).join("; "), /unknown author field "extra"/);
  assert.match(errorsOf({ approval: { ...fixture().approval, extra: 1 } }).join("; "), /unknown approval field "extra"/);
  assert.match(errorsOf({ references: [{ title: "X", url: "https://example.invalid", extra: 1 }] }).join("; "), /unknown reference field "extra"/);
  assert.match(errorsOf({ revisions: [{ ...fixture().revisions[0], extra: 1 }] }).join("; "), /unknown revision field "extra"/);
});

test("field types, enums, patterns, dates and lengths are enforced", () => {
  assert.match(errorsOf({ schemaVersion: 2 }).join("; "), /schemaVersion/);
  assert.match(errorsOf({ id: "2026-800" }).join("; "), /R-YYYY-NNN/);
  assert.match(errorsOf({ title: "Hi" }).join("; "), /title/);
  assert.match(errorsOf({ abstract: "Too short" }).join("; "), /abstract/);
  assert.match(errorsOf({ abstract: "A valid long abstract with [a link](https://example.invalid) and plenty of words to exceed fifty characters." }).join("; "), /plain text/);
  assert.match(errorsOf({ authors: [] }).join("; "), /authors/);
  assert.match(errorsOf({ authors: [{ name: "A", role: "boss" }] }).join("; "), /role/);
  assert.match(errorsOf({ team: "" }).join("; "), /team/);
  assert.match(errorsOf({ category: "unknown-category" }).join("; "), /unknown category/);
  assert.match(errorsOf({ tags: ["Bad Tag"] }).join("; "), /lowercase kebab-case/);
  assert.match(errorsOf({ tags: ["a", "a"] }).join("; "), /duplicate tag/);
  assert.match(errorsOf({ tags: Array.from({ length: 11 }, (_, i) => `tag-${i}`) }).join("; "), /at most 10/);
  assert.match(errorsOf({ status: "approved" }).join("; "), /status/);
  assert.match(errorsOf({ evidence: "proven" }).join("; "), /evidence/);
  assert.match(errorsOf({ created: "2026-02-30" }).join("; "), /created/);
  assert.match(errorsOf({ updated: "2026-11-30" }).join("; "), /updated: must be >= created/);
  assert.match(errorsOf({ published: "2026-11-30" }).join("; "), /published: must be >= created/);
  assert.match(errorsOf({ keywords: Array.from({ length: 21 }, (_, i) => `k${i}`) }).join("; "), /at most 20/);
  assert.match(errorsOf({ revisions: [] }).join("; "), /revisions/);
  assert.match(errorsOf({ revisions: [{ version: "1", date: "2026-12-10", summary: "x" }] }).join("; "), /MAJOR.MINOR/);
  assert.match(errorsOf({ revisions: [
    { version: "1.0", date: "2026-12-10", summary: "older" },
    { version: "1.1", date: "2026-12-11", summary: "newer" }
  ] }).join("; "), /newest first/);
  assert.match(errorsOf({ updated: "2026-12-11" }).join("; "), /updated: must equal the latest revision date/);
});

test("conditional rules for public, superseded, restricted, withdrawn and redactionReview", () => {
  assert.match(errorsOf({ published: undefined }).join("; "), /published: required/);
  assert.match(errorsOf({ license: undefined }).join("; "), /license: required/);
  assert.match(errorsOf({ approval: undefined }).join("; "), /approval: required/);
  assert.match(errorsOf({ approval: { ...fixture().approval, by: "RULER" } }).join("; "), /approval.by: must be MASTER/);
  assert.match(errorsOf({ approval: { ...fixture().approval, reference: "no interim position" } }).join("; "), /interim licensing position/);
  assert.match(errorsOf({ status: "superseded" }).join("; "), /supersededBy: required/);
  assert.match(errorsOf({ status: "draft", supersededBy: "R-2026-901" }).join("; "), /only allowed for superseded/);
  assert.match(errorsOf({ status: "restricted" }).join("; "), /restrictedReason: required/);
  assert.match(errorsOf({ status: "restricted", restrictedReason: "bogus" }).join("; "), /restrictedReason: required/);
  assert.match(errorsOf({ status: "published", restrictedReason: "legal" }).join("; "), /only allowed for restricted/);
  assert.match(errorsOf({ status: "draft", withdrawn: { date: "2026-12-20", reason: "legal", notice: "Withdrawn." } }).join("; "), /withdrawn: status must be restricted/);
  assert.match(errorsOf({ references: [{ title: "Missing pointers" }] }).join("; "), /at least one of url or publicationId/);
  assert.match(errorsOf({ redactionReview: { by: "Reviewer" } }).join("; "), /redactionReview.date/);
});