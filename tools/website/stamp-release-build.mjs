// SPDX-License-Identifier: GPL-3.0-only
import { appendFileSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import releases from "../../website/shared/site/release-notes.js";
import { validateReleaseNotes } from "./validate-release-notes.mjs";
export function buildIdentity(manifest, env, now = new Date(), options = {}) {
  const opts = (options && typeof options === "object") ? options : {};
  const receiptOnly = opts.receiptOnly === true || opts.receipt_only === true ||
    opts.mode === "receipt-only" || opts.mode === "receipt_only" ||
    opts.receiptMode === "receipt-only" || opts.receiptMode === "receipt_only" ||
    process.env.EIGETSU_RECEIPT_ONLY === "1" || process.env.RECEIPT_ONLY === "1" ||
    process.argv.includes("--receipt-only");
  const errors = validateReleaseNotes(manifest, { receiptOnly, ...opts });
  if (errors.length) throw new Error(errors.join("; "));
  if (!/^[a-f0-9]{40}$/.test(env.GITHUB_SHA || "") || !/^[0-9]+$/.test(env.GITHUB_RUN_ID || "") || !/^[0-9]+$/.test(env.GITHUB_RUN_ATTEMPT || "") || !Number.isFinite(now.getTime())) throw new Error("A valid build identity is required");
  const releaseId = receiptOnly
    ? (Array.isArray(manifest) && manifest.length ? manifest[0].id : (manifest && manifest.id ? manifest.id : undefined))
    : (manifest && manifest.candidate ? manifest.candidate.id : undefined);
  return { releaseId, commit: env.GITHUB_SHA, runId: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT, builtAt: now.toISOString(), receiptOnly };
}
export function stampReleaseBuild(path, manifest, env, now, options = {}) {
  if (readFileSync(path, "utf8").includes("globalThis.EIGETSU_RELEASE_BUILD =")) throw new Error("Artifact already stamped");
  const build = buildIdentity(manifest, env, now, options);
  appendFileSync(path, "\n// Generated on the Pages build runner; not a deployment-success receipt.\nglobalThis.EIGETSU_RELEASE_BUILD = Object.freeze(" + JSON.stringify(build) + ");\n", "utf8");
  return build;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const receiptOnly = process.argv.includes("--receipt-only") || process.env.EIGETSU_RECEIPT_ONLY === "1";
  const target = resolve("website/shared/site/release-notes.js");
  console.log("Stamped release build", stampReleaseBuild(target, releases, process.env, new Date(), { receiptOnly }));
}