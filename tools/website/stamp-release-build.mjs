// SPDX-License-Identifier: GPL-3.0-only
import { appendFileSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import releases from "../../website/shared/site/release-notes.js";
import { validateReleaseNotes } from "./validate-release-notes.mjs";
export function buildIdentity(manifest, env, now = new Date()) {
  const errors = validateReleaseNotes(manifest);
  if (errors.length) throw new Error(errors.join("; "));
  if (!/^[a-f0-9]{40}$/.test(env.GITHUB_SHA || "") || !/^[0-9]+$/.test(env.GITHUB_RUN_ID || "") || !/^[0-9]+$/.test(env.GITHUB_RUN_ATTEMPT || "") || !Number.isFinite(now.getTime())) throw new Error("A valid build identity is required");
  return { releaseId:manifest.candidate.id, commit:env.GITHUB_SHA, runId:env.GITHUB_RUN_ID, attempt:env.GITHUB_RUN_ATTEMPT, builtAt:now.toISOString() };
}
export function stampReleaseBuild(path, manifest, env, now) {
  if (readFileSync(path,"utf8").includes("globalThis.EIGETSU_RELEASE_BUILD =")) throw new Error("Artifact already stamped");
  const build = buildIdentity(manifest, env, now);
  appendFileSync(path, "\n// Generated on the Pages build runner; not a deployment-success receipt.\nglobalThis.EIGETSU_RELEASE_BUILD = Object.freeze(" + JSON.stringify(build) + ");\n", "utf8");
  return build;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const target = resolve("website/shared/site/release-notes.js");
  console.log("Stamped release build", stampReleaseBuild(target,releases,process.env));
}
