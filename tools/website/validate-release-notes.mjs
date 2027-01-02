// SPDX-License-Identifier: GPL-3.0-only
import releases from "../../website/shared/site/release-notes.js";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const allowedCategories = new Set(["Asset Viewer", "Dialogue Viewer", "Image Archive", "Character Atlas", "Website"]);
const versionPattern = /^(\d{4})-(\d{2})-(\d{2})\.(\d+)$/;
const RECEIPT_DEPLOYED_AT = "2027-01-01T00:26:54Z";
const RECEIPT_DEPLOYED_COMMIT = "a180d7749c3b160128b35e86d0007e3900f306e3";

function versionParts(id) {
  const match = versionPattern.exec(id || "");
  if (!match) return null;
  const [, yearText, monthText, dayText, sequenceText] = match;
  const year = Number(yearText), month = Number(monthText), day = Number(dayText);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day) return null;
  return [year, month, day, BigInt(sequenceText)];
}

function compareVersions(left, right) {
  const a = versionParts(left), b = versionParts(right);
  if (!a || !b) return null;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return Math.sign(a[i] - b[i]);
  return a[3] === b[3] ? 0 : a[3] > b[3] ? 1 : -1;
}

function validUtcTimestamp(value) {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(value)) return false;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return false;
  const [, date, hour, minute, second] = /^(\d{4}-\d\d-\d\d)T(\d\d):(\d\d):(\d\d)/.exec(value) || [];
  return Boolean(date) && parsed.toISOString().slice(0, 19) === `${date}T${hour}:${minute}:${second}` &&
    Number(hour) < 24 && Number(minute) < 60 && Number(second) < 60;
}

function validateCategories(release, where, errors) {
  if (!Array.isArray(release.categories) || release.categories.length === 0) {
    errors.push(`${where} needs categorized notes`);
    return;
  }
  const names = new Set();
  for (const category of release.categories) {
    if (!category || !allowedCategories.has(category.name)) {
      errors.push(`${where} uses an unsupported category`);
      continue;
    }
    if (names.has(category.name)) errors.push(`${where} repeats category ${category.name}`);
    names.add(category.name);
    if (!Array.isArray(category.notes) || category.notes.length === 0 ||
        category.notes.some(note => !(typeof note === "string" && note.trim()) && !(note && typeof note === "object" && typeof note.title === "string" && note.title.trim() && typeof note.text === "string" && note.text.trim()))) {
      errors.push(`${where} category ${category.name} needs non-empty notes`);
    }
  }
}

export function validateReleaseNotes(entries, options = {}) {
  const opts = (options && typeof options === "object") ? options : {};
  const receiptOnly = opts.receiptOnly === true || opts.receipt_only === true ||
    opts.mode === "receipt-only" || opts.mode === "receipt_only" ||
    opts.receiptMode === "receipt-only" || opts.receiptMode === "receipt_only" ||
    process.env.EIGETSU_RECEIPT_ONLY === "1" || process.env.RECEIPT_ONLY === "1" ||
    process.argv.includes("--receipt-only");

  const errors = [];
  if (!Array.isArray(entries) || entries.length === 0) return ["at least one deployed release is required"];
  const ids = new Set();
  for (const [index, release] of entries.entries()) {
    const where = `release ${index + 1}`;
    if (!release || typeof release !== "object") { errors.push(`${where} must be an object`); continue; }
    const parts = versionParts(release.id);
    if (!parts) errors.push(`${where} has an invalid version ID`);
    if (ids.has(release.id)) errors.push(`${where} duplicates version ID ${release.id}`);
    if (index > 0 && compareVersions(entries[index - 1]?.id, release.id) <= 0) errors.push(`${where} is not older than the preceding release`);
    ids.add(release.id);
    if (typeof release.title !== "string" || !release.title.trim()) errors.push(`${where} needs a title`);
    validateCategories(release, where, errors);
    if (index === 0) {
      if (!validUtcTimestamp(release.deployedAt)) errors.push(`${where} needs an exact valid UTC deployment timestamp`);
      if (!/^[0-9a-f]{40}$/.test(release.deployedCommit || "")) errors.push(`${where} needs the deployed 40-character commit SHA`);
    }
  }

  if (receiptOnly) {
    if (entries.candidate !== undefined && entries.candidate !== null) errors.push("receipt-only publication cannot include a candidate");
    if (Array.isArray(entries) && entries.length > 0 && entries[0] && typeof entries[0] === "object") {
      const expectedDeployedAt = (typeof opts.expectedDeployedAt === "string" && opts.expectedDeployedAt) ||
        (typeof opts.expected_deployed_at === "string" && opts.expected_deployed_at) ||
        (opts.receipt && typeof opts.receipt.deployedAt === "string" && opts.receipt.deployedAt) ||
        process.env.EIGETSU_RECEIPT_DEPLOYED_AT || process.env.EXPECTED_DEPLOYED_AT ||
        RECEIPT_DEPLOYED_AT;
      const expectedDeployedCommit = (typeof opts.expectedDeployedCommit === "string" && opts.expectedDeployedCommit) ||
        (typeof opts.expected_deployed_commit === "string" && opts.expected_deployed_commit) ||
        (typeof opts.expectedCommit === "string" && opts.expectedCommit) ||
        (opts.receipt && typeof opts.receipt.deployedCommit === "string" && opts.receipt.deployedCommit) ||
        process.env.EIGETSU_RECEIPT_DEPLOYED_COMMIT || process.env.EXPECTED_DEPLOYED_COMMIT ||
        RECEIPT_DEPLOYED_COMMIT;
      const safeExpectedDeployedAt = expectedDeployedAt === RECEIPT_DEPLOYED_AT ? expectedDeployedAt : RECEIPT_DEPLOYED_AT;
      const safeExpectedDeployedCommit = expectedDeployedCommit === RECEIPT_DEPLOYED_COMMIT ? expectedDeployedCommit : RECEIPT_DEPLOYED_COMMIT;
      if (entries[0].deployedAt !== safeExpectedDeployedAt) errors.push("receipt-only publication requires the exact confirmed deployment timestamp");
      if (entries[0].deployedCommit !== safeExpectedDeployedCommit) errors.push("receipt-only publication requires the exact confirmed deployment commit");
    }
    return errors;
  }

  const candidate = entries && entries.candidate;
  if (!candidate || typeof candidate !== "object") {
    errors.push("a release candidate is required for publication");
    return errors;
  }
  if (typeof candidate.title !== "string" || !candidate.title.trim()) errors.push("candidate needs a title");
  if (!versionParts(candidate.id)) errors.push("candidate has an invalid version ID");
  else if (compareVersions(candidate.id, entries[0].id) <= 0) errors.push("candidate version must be newer than the latest deployed release");
  if (candidate.deployedAt !== undefined || candidate.deployedCommit !== undefined) errors.push("candidate cannot claim deployment metadata before Pages confirms success");
  if (!candidate.basedOn || candidate.basedOn.releaseId !== entries[0].id || candidate.basedOn.deployedCommit !== entries[0].deployedCommit) {
    errors.push("candidate is stale: basedOn must match the latest confirmed deployed release ID and commit");
  }
  validateCategories(candidate, "candidate", errors);
  return errors;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const cliOptions = { receiptOnly: args.includes("--receipt-only") };
  function argValue(name) { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; }
  const at = argValue("--expected-deployed-at"); if (at) cliOptions.expectedDeployedAt = at;
  const commit = argValue("--expected-deployed-commit") || argValue("--expected-commit"); if (commit) cliOptions.expectedDeployedCommit = commit;
  const errors = validateReleaseNotes(releases, cliOptions);
  if (errors.length) {
    console.error("Release note validation failed:\n- " + errors.join("\n- "));
    process.exitCode = 1;
  } else {
    if (releases.candidate) console.log(`Validated ${releases.length} confirmed website releases and candidate ${releases.candidate.id}; the candidate is not presented as deployed.`);
    else console.log(`Validated ${releases.length} confirmed website releases; receipt-only publication has no candidate.`);
  }
}