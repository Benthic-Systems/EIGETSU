// SPDX-License-Identifier: GPL-3.0-only
// Assemble an iori-appearance/1 candidate from explicit exporter records.
// Pure: no filesystem, CLI, network, viewer import or output pin. It fills in
// offsets, counts and hashes, and never chooses a mesh, vertex, slot or texture.
// See iori-review-candidate.md.
import {APPROVED_SOURCE_PROFILES} from "../src/iori-approved-import.js";
import {createIoriAppearance, meshFingerprint} from "../src/iori-appearance.js";
import {LINK_LIMITS, LinkError, check, digest, localSources} from "../src/iori-appearance-source.js";

export const CORRESPONDENCE_SCHEMA = "iori-correspondence/1";
const SCOPE = ["scene","version","folder","objects","folderGeneration","modelGeneration",
  "autoLinkEnabled","indexComplete"];
const ELIGIBLE = 53;
const closed = (o, fields) => check(o && typeof o === "object" && !Array.isArray(o) &&
  Object.keys(o).length === fields.length && fields.every(k => Object.hasOwn(o, k)), "invalid-claim");
const rows = (a, max) => check(Array.isArray(a) && a.length > 0 && a.length <= max, "invalid-claim");

function readClaim(input) {
  check(input instanceof Uint8Array && input.length && input.length <= LINK_LIMITS.review, "claim-limit");
  let claim;
  try { claim = JSON.parse(new TextDecoder("utf-8", {fatal:true}).decode(input)); }
  catch { throw new LinkError("invalid-claim"); }
  closed(claim, ["schema","version","meshes","transforms","poseId","models","ranges"]);
  check(claim.schema === CORRESPONDENCE_SCHEMA, "invalid-claim");
  rows(claim.models, LINK_LIMITS.models);
  for (const m of claim.models) {
    closed(m, ["fileId","sha256","table","textures"]);
    closed(m.table, ["fileId","sha256"]);
    rows(m.textures, LINK_LIMITS.slots);
    for (const t of m.textures) closed(t, ["fileId","sha256"]);
  }
  check(new Set(claim.models.map(m => m.fileId)).size === claim.models.length, "invalid-claim");
  rows(claim.ranges, LINK_LIMITS.meshes);
  for (const r of claim.ranges) {
    closed(r, ["part","mesh","posedHash","choices"]);
    rows(r.choices, 8);
    for (const c of r.choices) closed(c, ["model","submesh","material","uvSet","stage","type",
      "texture","entry","slice","sourceByVertex"]);
  }
  return claim;
}

async function assemble(claimBytes, {current, readEntry}, signal) {
  const claim = readClaim(claimBytes), now = current();
  check(now?.scene && now.autoLinkEnabled === true && now.indexComplete === true, "unavailable");
  const ctx = Object.fromEntries(SCOPE.map(k => [k, now[k]]));
  const scoped = () => {
    const latest = current();
    return latest && SCOPE.every(k => latest[k] === ctx[k]) ? ctx : null;
  };
  const live = () => {
    check(!signal.aborted, "cancelled");
    check(scoped(), "stale");
  };
  // Scene hashes come from the importer. The claim must name the same pair.
  const profile = APPROVED_SOURCE_PROFILES.find(p => p.version === ctx.version);
  const source = ctx.scene.attachmentSource;
  check(profile && source?.meshSha256 === profile.meshes && source.transformSha256 === profile.transforms &&
    claim.version === profile.version && claim.meshes === profile.meshes &&
    claim.transforms === profile.transforms && claim.poseId === ctx.scene.poseId, "profile-or-pose");

  const local = localSources(ctx, claim.models, readEntry, live, signal), submeshes = new Map();
  for (const pin of claim.models) submeshes.set(pin.fileId, (await local.geometry(pin)).submeshes);
  const ranges = [];
  for (const r of claim.ranges) {
    const at = ctx.scene.parts.find(p => p.id === r.part)?.meshRanges?.[r.mesh];
    check(at, "import-range");
    const choices = [];
    for (const c of r.choices) {
      const found = submeshes.get(c.model)?.filter(s => s.index === c.submesh) ?? [];
      check(found.length === 1, "source-identity");
      const [{sourceIndex, positions, indices, uvs, uvs1}] = found;
      check(c.uvSet === 0 || c.uvSet === 1, "invalid-claim");
      const uv = c.uvSet ? uvs1 : uvs;
      check(uv instanceof Float32Array, "missing-uv");
      const {sourceByVertex, ...ids} = c;
      choices.push({...ids, sourceIndex, sourceHash:await meshFingerprint({positions, indices, uvs:uv}), sourceByVertex});
      live();
    }
    ranges.push({part:r.part, mesh:r.mesh, firstVertex:at.firstVertex, vertices:at.vertices,
      firstIndex:at.firstIndex, indices:at.indices, posedHash:r.posedHash, choices});
  }
  const {version, meshes, transforms, poseId, models} = claim;
  const review = new TextEncoder().encode(JSON.stringify({schema:"iori-appearance/1",
    version, meshes, transforms, poseId, models, ranges}));
  check(review.length <= LINK_LIMITS.review, "review-limit");

  // The Studio consumer is the only verifier. Its automatic path skips ambiguous
  // ranges, so select every claimed choice in turn. This digest is a private
  // rehearsal value and is not returned: a candidate cannot supply its own pin.
  const rehearsal = await digest(review);
  const session = createIoriAppearance({current:scoped, readEntry});
  try {
    for (let i = 0, n = Math.max(...ranges.map(r => r.choices.length)); i < n; i++) {
      const overrides = ranges.map(r => ({part:r.part, mesh:r.mesh,
        choice:i < r.choices.length ? i : null, visible:true}));
      const result = await session.replace({review, reviewedSha256:rehearsal, overrides}, signal);
      check(result.ok, result.reason);
    }
  } finally { session.close(); }
  live();
  return {ok:true, authority:"UNREVIEWED", review, ranges:ranges.length,
    ambiguous:ranges.filter(r => r.choices.length > 1).length, unmapped:ELIGIBLE-ranges.length};
}

// host is the Studio appearance boundary: {current, readEntry}. Any failure
// returns one fixed reason and no partial candidate.
export async function buildReviewCandidate(claimBytes, host, signal = new AbortController().signal) {
  try { return await assemble(claimBytes, host, signal); }
  catch (error) {
    return {ok:false, reason:signal.aborted ? "cancelled" :
      error instanceof LinkError ? error.message : "local-load-failed"};
  }
}
