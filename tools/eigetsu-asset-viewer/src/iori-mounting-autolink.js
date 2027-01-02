// SPDX-License-Identifier: GPL-3.0-only
// Fail-closed automatic source resolution for the Iori Mounting Studio.
//
// Goal: connecting the user's game folder lets Studio resolve the exact local
// model, texture and mounting-piece identities without manual JSON, whenever
// verified identities and transforms support it. Nothing here guesses paths,
// source roles, texture slots or mounting semantics. Every linked range must
// carry an exact correspondence. Matching vertex count and triangle corner
// stream narrows topology candidates only; it does NOT prove that approved
// artist vertices correspond to native G1M vertices. The approved scene has
// no verified source-to-pose correspondence, so even a unique model/texture
// chain is reported as correspondence-required and never becomes a map.
//   - The matched G1M is referenced by exactly one Model record in the
//     folder's object index, and the Model -> Textures -> KTID -> texture
//     object -> G1T chain resolves uniquely and completely.
//   - The submesh material has exactly one assigned type-1 (Diffuse-labelled)
//     stage, and the selected G1T entry has exactly one slice.
//
// Anything less fails closed for that range with a truthful status. Ranges
// whose geometry matches more than one candidate stay ambiguous even when
// their chains resolve: byte-identical source geometry is distinguished only
// by verified object and KTID identity, which this resolver never invents.
//
// The resolver produces candidate diagnostics and a per-range status list.
// It cannot emit an appearance map until verified local correspondence
// provenance is supplied by an approved importer/extractor path.
import {APPROVED_SOURCE_PROFILES} from "./iori-approved-import.js";
import {CHAIN, normalizeFileId} from "./autolink.js";
import {parseG1M, parseKTID, parseG1T, estimateG1MPreviewBytes} from "./formats.js";
import {stageAssignments} from "./materials.js";
import {LINK_LIMITS, LinkError, check, uint} from "./iori-appearance-source.js";

const MiB = 1024 * 1024;
export const AUTOLINK_SOURCE_LIMITS = Object.freeze({
  candidates: 256,
  parsedBytes: 96 * MiB,
  inputBytes: LINK_LIMITS.input,
  slots: LINK_LIMITS.slots,
  textures: LINK_LIMITS.textures,
  stages: LINK_LIMITS.stages,
  file: LINK_LIMITS.file,
  review: LINK_LIMITS.review,
  models: LINK_LIMITS.models
});
// Closed, truthful per-range outcomes. "linked" is the only status that
// enters the generated map.
export const SOURCE_STATUSES = Object.freeze([
  "correspondence-required", "candidate-limit", "ambiguous-source", "ambiguous-model", "ambiguous-uv", "ambiguous-stage",
  "ambiguous-slice", "missing-uv", "no-material", "chain-unresolved", "no-exact-match",
]);
const hex8 = value => "0x" + (value >>> 0).toString(16).padStart(8, "0");

// Exact correspondence check. Positions live in different verified coordinate
// spaces (Blender world vs game object space) and are never compared or
// reconstructed; the anchor is the vertex count plus the exact triangle
// corner stream. Signed zeros and NaN payloads in positions stay irrelevant
// here because positions take no part in identity.
function sameIndices(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function mergedLimits(limits) {
  const out = {...AUTOLINK_SOURCE_LIMITS};
  if (limits && typeof limits === "object") {
    for (const key of Object.keys(out)) {
      const value = limits[key];
      if (Number.isSafeInteger(value) && value > 0) out[key] = value;
    }
  }
  // The generated map is consumed by the reviewed-map consumer, whose own
  // caps are fixed. A smaller override may tighten them; never widen.
  out.models = Math.min(out.models, LINK_LIMITS.models);
  return out;
}

// Reasons that must abort the whole resolution instead of becoming one
// range's chain-unresolved status: cancellation, staleness and host gates.
const PROPAGATE = new Set(["cancelled", "stale", "unavailable", "invalid-host",
  "invalid-scene", "import-range", "profile-or-pose", "incomplete-index", "folder-limit"]);

async function resolve({scene, version, folder, objects, readEntry, live = () => {},
  signal = new AbortController().signal, limits = {}} = {}) {
  const cap = mergedLimits(limits);
  const tick = () => { check(!signal.aborted, "cancelled"); live(); };
  check(typeof readEntry === "function", "invalid-host");
  check(scene?.kind === "approved-iori-scene/1" && Array.isArray(scene.parts) && scene.parts.length === 6,
    "invalid-scene");
  check(scene.parts.every(part => part?.geometry && Array.isArray(part.meshRanges)), "import-range");
  const profile = APPROVED_SOURCE_PROFILES.find(p => p.version === version);
  check(profile, "profile-or-pose");
  check(folder?.connected === true && folder?.finished === true && folder?.complete === true &&
    !folder.indexing, "unavailable");
  check(objects?.truncated === false && objects.skipped === 0 && objects.objectsByHash instanceof Map,
    "incomplete-index");
  check(Array.isArray(folder.entries) && Array.isArray(folder.databases) &&
    folder.entries.length + folder.databases.length <= LINK_LIMITS.entries, "folder-limit");

  // The same authorized loose/FData reader the reviewed flow uses. No path or
  // File ever comes from this module; only the host's indexed entries.
  const assets = new Map();
  for (const list of [folder.entries, folder.databases]) {
    for (const entry of list) {
      if (!["ktid", "g1t", "g1m"].includes(entry?.ext)) continue;
      const id = normalizeFileId(entry.fileId);
      if (id === null) continue;
      const key = entry.ext + ":" + id;
      assets.set(key, assets.has(key) ? null : entry);
    }
  }
  let input = 0;
  const readCache = new Map(), tableCache = new Map(), textureCache = new Map();
  async function read(ext, id) {
    tick();
    check(uint(id), "invalid-id");
    const key = ext + ":" + id;
    if (readCache.has(key)) return readCache.get(key);
    const pending = (async () => {
      const entry = assets.get(key);
      check(entry, entry === null ? "duplicate-asset" : "missing-asset");
      const raw = entry.file ? entry.file.size : entry.descriptor?.raw;
      const packed = entry.file ? raw : entry.descriptor?.packed;
      const fileCap = ext === "ktid" ? cap.slots * 8 : cap.file;
      check(uint(raw) && raw && raw <= fileCap && uint(packed) && packed && packed <= cap.file &&
        (input += Math.max(raw, packed)) <= cap.inputBytes, "input-limit");
      const bytes = await readEntry(entry, signal);
      tick();
      check(bytes instanceof Uint8Array && bytes.length === raw && bytes.buffer instanceof ArrayBuffer,
        "invalid-local-read");
      return new Uint8Array(bytes);
    })();
    readCache.set(key, pending);
    try { return await pending; }
    catch (error) { readCache.delete(key); throw error; }
  }

  // Candidate G1M identities: every G1M file ID referenced by an object-index
  // Model property whose file exists in the folder. Bounded and honest about
  // the cap; a candidate the folder lacks is skipped, never replaced.
  const index = objects.objectsByHash;
  const candidates = new Map();
  let capped = false, orphaned = 0;
  for (const list of index.values()) {
    for (const row of list) {
      const ids = row.props.get(CHAIN.modelData);
      if (!ids) continue;
      for (const value of ids) {
        const id = value >>> 0;
        if (!candidates.has(id)) {
          if (candidates.size >= cap.candidates) { capped = true; continue; }
          if (!assets.has("g1m:" + id)) { orphaned++; continue; }
          candidates.set(id, []);
        }
        candidates.get(id).push(row);
      }
    }
  }

  const parsed = new Map();
  let parsedBytes = 0, unreadable = 0;
  async function model(id) {
    if (parsed.has(id)) return parsed.get(id);
    const bytes = await read("g1m", id);
    let data;
    try { data = parseG1M(bytes); }
    catch { unreadable++; return null; }
    const estimate = estimateG1MPreviewBytes(data);
    check((parsedBytes += estimate) <= cap.parsedBytes, "parse-limit");
    const entry = {data};
    parsed.set(id, entry);
    return entry;
  }

  const statuses = [];
  for (const part of scene.parts) {
    for (let mesh = 0; mesh < part.meshRanges.length; mesh++) {
      tick();
      const at = part.meshRanges[mesh];
      const positions = part.geometry.positions.subarray(at.firstVertex * 3,
        (at.firstVertex + at.vertices) * 3);
      const indices = Uint32Array.from(part.geometry.indices.subarray(at.firstIndex,
        at.firstIndex + at.indices), value => value - at.firstVertex);
      const matches = [];
      for (const [id] of candidates) {
        tick();
        const entry = await model(id);
        if (!entry) continue;
        for (const sub of entry.data.submeshes) {
          if (sub.positions.length === positions.length && sameIndices(indices, sub.indices)) {
            matches.push({id, sub});
          }
        }
      }
      const record = {part: part.id, mesh};
      if (!matches.length) {
        statuses.push({...record, status: "no-exact-match",
          detail: capped || unreadable ? "No exact corner correspondence among scanned candidates." :
            "No exact corner correspondence in the folder's referenced models."});
        continue;
      }
      if (matches.length > 1) {
        statuses.push({...record, status: "ambiguous-source",
          matches: matches.map(m => hex8(m.id)),
          detail: matches.length + " exact corner correspondences; identity evidence required."});
        continue;
      }
      if (capped) {
        statuses.push({...record, status: "candidate-limit",
          detail: "At least one referenced model was not scanned; source uniqueness is unverified."});
        continue;
      }
      const outcome = await resolveUnique(matches[0], part, at, {
        index, candidates, read, tick, cap, parsed, tableCache, textureCache, mesh});
      statuses.push({...record, ...outcome.status});
    }
  }
  tick();
  return {ok: true, authority: "UNREVIEWED-candidate-diagnostics", map: null, statuses,
    scanned: {candidates: candidates.size, parsed: parsed.size, capped, unreadable, orphaned},
    bytes: input, linked: 0};
}

// Unique geometry match: verify the full identity chain and stage binding.
// Every failure returns a truthful status and no range; nothing is inferred.
async function resolveUnique(match, part, at, ctx) {
  const {index, candidates, read, tick, cap, parsed, tableCache, textureCache} = ctx;
  const {id, sub} = match;
  const fail = (status, detail) => ({status: {status, detail}});
  const rows = candidates.get(id) ?? [];
  if (rows.length !== 1) return fail("ambiguous-model", rows.length + " index rows reference this G1M.");
  const row = rows[0];
  if (row.type !== CHAIN.typeModel) return fail("chain-unresolved", "Referencing record is not a Model record.");
  const modelData = row.props.get(CHAIN.modelData) ?? [];
  if (modelData.length !== 1 || modelData[0] !== id) {
    return fail("ambiguous-model", "Model record references more than one G1M file ID.");
  }
  const stateIds = row.props.get(CHAIN.texturesState) ?? [];
  if (stateIds.length !== 1) return fail("chain-unresolved", "Model record has no single Textures reference.");
    let tableId, table, textureItems = [];
  try {
    const states = index.get(stateIds[0]) ?? [];
    if (states.length !== 1) return fail("chain-unresolved", "Textures object is missing or ambiguous.");
    if (states[0].type !== CHAIN.typeTextures) return fail("chain-unresolved", "Textures reference is not a Textures record.");
    const refs = states[0].props.get(CHAIN.bindTable) ?? [];
    if (refs.length !== 1) return fail("chain-unresolved", "Textures object has no single KTID reference.");
    tableId = refs[0] >>> 0;
    if (!tableCache.has(tableId)) {
      const tableBytes = await read("ktid", tableId);
      tick();
      try { tableCache.set(tableId, parseKTID(tableBytes)); }
      catch { return fail("chain-unresolved", "KTID bind table could not be parsed."); }
    }
    table = tableCache.get(tableId);
    const seenSlots = new Set();
    if (table.records.length > cap.slots) return fail("chain-unresolved", "KTID record cap reached.");
    for (const {slot, object} of table.records) {
      tick();
      if (seenSlots.has(slot)) return fail("chain-unresolved", "KTID bind table repeats a slot.");
      seenSlots.add(slot);
      const textures = index.get(object) ?? [];
      if (textures.length !== 1) return fail("chain-unresolved", "Slot " + slot + " texture object is missing or ambiguous.");
      if (textures[0].type !== CHAIN.typeTextureStatic) return fail("chain-unresolved", "Slot " + slot + " record is not a texture object.");
      const contexts = textures[0].props.get(CHAIN.texContext) ?? [];
      if (contexts.length !== 1) return fail("chain-unresolved", "Slot " + slot + " has no single G1T reference.");
      const textureId = contexts[0] >>> 0;
      let data = textureCache.get(textureId);
      if (!data) {
        const bytes = await read("g1t", textureId);
        tick();
        try { data = parseG1T(bytes); }
        catch { return fail("chain-unresolved", "G1T file for slot " + slot + " could not be parsed."); }
        textureCache.set(textureId, data);
      }
      textureItems.push({id: textureItems.length, data});
      if (textureItems.length > cap.textures) return fail("chain-unresolved", "Texture file cap reached.");
    }
  } catch (error) {
    // One incomplete local chain is this range's truth, not everyone's.
    // Cancellation, staleness and host gates still abort the whole run.
    if (!(error instanceof LinkError) || PROPAGATE.has(error.message)) throw error;
    return fail("chain-unresolved", error.message);
  }
  if (!textureItems.length) return fail("chain-unresolved", "KTID bind table has no records.");
  if (sub.hasUV1) return fail("ambiguous-uv", "Submesh carries two UV layers; the approved JSON has no UVs to choose.");
  if (!sub.hasUV) return fail("missing-uv", "Matched submesh has no UV layer.");
  const modelData2 = parsed.get(id).data;
  if (!Number.isSafeInteger(sub.material) || sub.material < 0 || !Array.isArray(modelData2.textureStages) ||
      !Number.isSafeInteger(modelData2.materialCount)) {
    return fail("no-material", "Matched submesh has no material index or the model has no material stages.");
  }
  const rowsOut = stageAssignments({textureStages: modelData2.textureStages,
    materialCount: modelData2.materialCount, textureItems});
  const diffuse = rowsOut.filter(r => r.material === sub.material && r.status === "assigned" && r.stage.type === 1);
  if (diffuse.length !== 1) {
    return fail("ambiguous-stage", diffuse.length ? diffuse.length + " type-1 stages match this material." :
      "No assigned type-1 stage matches this material.");
  }
  const [stageRow] = diffuse;
  const entry = stageRow.entry;
  const slices = entry.texture?.slices ?? 0;
  if (slices !== 1) return fail("ambiguous-slice", "Selected G1T entry has " + slices + " slices; only one is verified.");
  return fail("correspondence-required",
    "Unique topology and texture chain found, but verified source-to-pose vertex correspondence is unavailable.");
}

// host is the Studio appearance boundary. Any failure returns one fixed reason
// and no partial result; the generated map is never a trust pin.
export async function resolveMountingSources(options) {
  try { return await resolve(options); }
  catch (error) {
    return {ok: false, reason: options?.signal?.aborted ? "cancelled" :
      error instanceof LinkError ? error.message : "resolution-failed"};
  }
}
