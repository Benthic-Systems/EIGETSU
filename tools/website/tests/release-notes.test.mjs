// SPDX-License-Identifier: GPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import { validateReleaseNotes } from "../validate-release-notes.mjs";
import releaseManifest from "../../../website/shared/site/release-notes.js";
const releases = [...releaseManifest];

test("production manifest validates in its explicit release state", () => {
  if (releaseManifest.candidate) {
    assert.deepEqual(validateReleaseNotes(releaseManifest), []);
    assert.ok(validateReleaseNotes(releaseManifest, { receiptOnly: true }).some(error => error.includes("cannot include a candidate")));
  } else {
    assert.deepEqual(validateReleaseNotes(releaseManifest, { receiptOnly: true }), []);
    assert.ok(validateReleaseNotes(releaseManifest).some(error => error.includes("candidate is required")));
  }
});

const deployed = (id, deployedAt = "2026-12-29T03:17:19.5800187Z") => ({
  id, title: "Confirmed release", deployedAt,
  deployedCommit: "05e5697d98b1357fc0a2cf47f827e021e1c12b22",
  categories: [{ name: "Website", notes: ["A shipped change."] }]
});
const candidateFor = (release, id = "2026-12-29.1") => ({
  id, title: "Prepared candidate",
  basedOn: { releaseId: release.id, deployedCommit: release.deployedCommit },
  categories: [{ name: "Website", notes: [{ title: "Clear lead", text: "A concise user benefit." }] }]
});
const withCandidate = (history, candidate) => Object.assign(history, { candidate });

test("confirmed releases preserve exact deployment identity in confirmed-only receipt mode", () => {
  assert.deepEqual(validateReleaseNotes(releases, { receiptOnly: true }), []);
  assert.equal(releases[0].id, "2027-01-02.1");
  assert.equal(releases[0].deployedAt, "2027-01-02T06:10:18Z");
  assert.equal(releases[0].deployedCommit, "dcee1d1137d9e25a0fcb17572a23aa8b56764344");
  assert.equal(releases[1].id, "2027-01-01.1");
  assert.equal(releases.candidate, undefined);
  assert.ok(releases[0].highlights.length > 0);
  assert.deepEqual(releases[0].categories.map(category => category.name), ["Asset Viewer", "Dialogue Viewer", "Character Atlas", "Website"]);
});

test("confirmed-only receipt mode rejects a candidate", () => {
  const history = [deployed("2026-12-28.3")];
  const candidate = candidateFor(history[0], "2026-12-30.1");
  assert.ok(validateReleaseNotes(withCandidate(history, candidate), { receiptOnly: true }).some(error => error.includes("cannot include a candidate")));
});

test("receipt mode cannot be bypassed with checkReceipt=false", () => {
  const errors = validateReleaseNotes(releases, { receiptOnly: true, checkReceipt: false });
  assert.deepEqual(errors, []);
  // tampered receipt should still fail
  const tampered = JSON.parse(JSON.stringify(releases));
  tampered[0].deployedAt = "2020-01-01T00:00:00Z";
  const tamperedErrors = validateReleaseNotes(tampered, { receiptOnly: true, checkReceipt: false });
  assert.ok(tamperedErrors.some(error => error.includes("exact confirmed deployment timestamp")));
});

test("normal validation rejects missing candidate", () => {
  assert.ok(validateReleaseNotes(releases).some(error => error.includes("release candidate is required")));
});

test("version ordering compares numeric sequence values", () => {
  const history = [deployed("2026-12-29.10"), deployed("2026-12-29.2")];
  assert.deepEqual(validateReleaseNotes(withCandidate(history, candidateFor(history[0], "2026-12-30.1"))), []);
});

test("invalid calendar dates and malformed records fail validation", () => {
  const history = [deployed("2026-02-31.1", "2026-02-31T00:00:00Z")];
  history[0].deployedCommit = "bad";
  history[0].categories = [{ name: "Other", notes: [""] }, { name: "Website", notes: [] }];
  const errors = validateReleaseNotes(withCandidate(history, candidateFor(history[0], "bad")));
  assert.ok(errors.some(error => error.includes("invalid version ID")));
  assert.ok(errors.some(error => error.includes("valid UTC deployment timestamp")));
  assert.ok(errors.some(error => error.includes("deployed 40-character commit SHA")));
  assert.ok(errors.some(error => error.includes("unsupported category")));
  assert.ok(errors.some(error => error.includes("needs non-empty notes")));
});

test("candidate must advance the latest deployment and match its confirmed base", () => {
  const latest = deployed("2026-12-28.3");
  const history = [latest];
  const stale = candidateFor(deployed("2026-12-28.2"), "2026-12-29.1");
  stale.deployedAt = "2026-12-30T10:00:00Z";
  const errors = validateReleaseNotes(withCandidate(history, stale));
  assert.ok(errors.some(error => error.includes("candidate is stale")));
  assert.ok(errors.some(error => error.includes("cannot claim deployment metadata")));
  assert.ok(validateReleaseNotes(withCandidate([latest], candidateFor(latest, latest.id))).some(error => error.includes("must be newer")));
});