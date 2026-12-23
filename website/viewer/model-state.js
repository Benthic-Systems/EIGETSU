// SPDX-License-Identifier: GPL-3.0-only
// Viewer-only model-state presets for the 0x10009 mesh-group inspector.
//
// Default resolves the loaded G1M's render-parts chain in the folder's
// kidsobjdb object databases:
//
//   Model (0xD40B3C8F) --KTGLModelDataResourceHash 0x8AB68B3F--> G1M file id
//   Model --PartsSetTypeContainerObjectNameHash 0x78C06C23--> container 0x6C01215E
//   container --HiPartsObjectNameHash 0x9EF70229--> PartsSet 0xA880E514
//   PartsSet --PartsNameHashArray 0x59207B00--> GRP part hashes
//   Model --KTGLPartsModelGroupBindTableResourceHash 0x3BBFD9A5--> GRP file id
//   GRP record {hash, p, n, q, 0, m, q2, 0}: in file order the running sum of
//   m is the G1M list-1 group count and n is the submesh count of the range.
//
// Evidence (see verification/default-model-state-2026-12-22.md):
//   - The part ids and the GRP partition of list 1 are Verified on the corpus.
//   - Reading Hi as the ordinary appearance is Inferred: Hi is always present,
//     Mid/Low/Coll are optional, but nothing states which set is applied.
//   - Whether any set is the game's initial selection is Unknown. No
//     initialization record exists: ForcePartsSetObjectNameHash is 0 in every
//     record carrying it and the LOD distance fields are disabled (-1.0), so
//     the viewer must never call this the game default.
//
// Everything here is presentation logic. It never writes into the decoded
// G1M metadata, and applying a state only changes which already-uploaded
// submeshes the renderer submits.

// Chain ids. Property and type names are the public-schema labels
// (External attribution); the ids themselves are read from the payloads.
export const MODEL_STATE_CHAIN = Object.freeze({
  modelType: 0xD40B3C8F,
  modelG1M: 0x8AB68B3F,
  modelPartsContainer: 0x78C06C23,
  modelGrpTable: 0x3BBFD9A5,
  containerType: 0x6C01215E,
  containerHiParts: 0x9EF70229,
  partsSetType: 0xA880E514,
  partsSetArray: 0x59207B00
});

// The one label the UI is allowed to use for the resolved set. It says
// "inferred" because no initialization evidence exists.
export const DEFAULT_STATE_LABEL = "Inferred default (render-parts Hi set)";

// Evidence labels the UI shows next to the selector.
export const MODEL_STATE_EVIDENCE = Object.freeze({
  partIds: "Verified",
  grpPartition: "Verified",
  hiAppearance: "Inferred",
  defaultSelection: "Unknown"
});
export const MODEL_STATE_EVIDENCE_TEXT =
  "part ids and GRP partition Verified \u00b7 Hi set as ordinary appearance Inferred \u00b7 actual game default selection Unknown";
export function defaultStateHint() {
  return DEFAULT_STATE_LABEL + ": " + MODEL_STATE_EVIDENCE_TEXT + ".";
}

// Five selector entries: Default, All, Coherent (heuristic), Custom and
// Reset. Reset is an action that lands on Default and Coherent is a
// viewer-generated heuristic (see coherent-preset.js), so neither is a
// recovered engine state; a manual edit always moves the selector to Custom.
export const MODEL_STATE_ACTIONS = Object.freeze(["default", "all", "coherent", "custom", "reset"]);
export const MODEL_STATES = Object.freeze(["default", "all", "coherent", "custom"]);
export function nextModelState(current, action) {
  if (action === "reset" || action === "default") return "default";
  if (action === "all" || action === "coherent" || action === "custom") return action;
  if (action === "manual-edit") return "custom";
  return MODEL_STATES.includes(current) ? current : "all";
}

// Outcome of a Default/Reset request: the state the selector settles on and
// the notice to show. A chain that does not resolve falls back to All with the
// reason, never to a silent guess.
export function modelStateOutcome(action, resolution) {
  if (resolution?.ok)
    return {state: "default", label: DEFAULT_STATE_LABEL, notice: null};
  const reason = resolution?.reason ? String(resolution.reason) : "the render-parts chain did not resolve";
  const prefix = action === "reset" ? "Reset unavailable: " : "Default unavailable: ";
  return {state: "all", label: "All",
    notice: prefix + reason + " Showing All groups instead; the actual default selection is Unknown."};
}

function unique(values) {
  const seen = new Set(), out = [];
  for (const value of values ?? []) {
    const id = value >>> 0;
    if (!id || seen.has(id)) continue;
    seen.add(id); out.push(id);
  }
  return out;
}
function entriesOf(objectsByHash, object) {
  return objectsByHash?.get?.(object) ?? [];
}
function propValues(entry, property) {
  const values = entry?.props?.get?.(property);
  return Array.isArray(values) ? values : [];
}

// Resolve one G1M file id through Model -> parts container -> Hi set ->
// PartsSet -> part hashes. Every Model record naming the G1M is tried, so a
// duplicate Model with an empty container cannot mask a resolvable one.
// Returns {ok, reason, modelObject, containerId, partsSetId, partHashes,
// grpFileId}; on failure reason names the hop that did not resolve.
export function resolvePartsChain(objectsByHash, g1mFileId) {
  const g1m = g1mFileId >>> 0;
  if (!Number.isSafeInteger(g1mFileId) || g1mFileId < 0 || g1mFileId > 0xFFFFFFFF)
    return {ok: false, reason: "No valid G1M file ID.", modelObject: null};
  const models = [];
  for (const entries of objectsByHash?.values?.() ?? [])
    for (const entry of entries ?? [])
      if (entry?.type === MODEL_STATE_CHAIN.modelType && propValues(entry, MODEL_STATE_CHAIN.modelG1M).includes(g1m))
        models.push(entry);
  if (!models.length) return {ok: false, reason: "No Model record references this G1M file ID.", modelObject: null};
  let reason = "The Model record has no parts container.";
  for (const model of models) {
    const containerId = unique(propValues(model, MODEL_STATE_CHAIN.modelPartsContainer))[0];
    if (!containerId) continue;
    const container = entriesOf(objectsByHash, containerId).find(entry => entry.type === MODEL_STATE_CHAIN.containerType);
    if (!container) { reason = "The parts container record was not found."; continue; }
    const partsSetId = unique(propValues(container, MODEL_STATE_CHAIN.containerHiParts))[0];
    if (!partsSetId) { reason = "The parts container has no Hi parts set."; continue; }
    const partsSet = entriesOf(objectsByHash, partsSetId).find(entry => entry.type === MODEL_STATE_CHAIN.partsSetType);
    if (!partsSet) { reason = "The Hi parts set record was not found."; continue; }
    const partHashes = unique(propValues(partsSet, MODEL_STATE_CHAIN.partsSetArray));
    if (!partHashes.length) { reason = "The Hi parts set is empty."; continue; }
    const grpFileId = unique(propValues(model, MODEL_STATE_CHAIN.modelGrpTable))[0] ?? 0;
    if (!grpFileId) { reason = "The Model record has no GRP group table."; continue; }
    return {ok: true, reason: null, modelObject: model.object, containerId, partsSetId, partHashes, grpFileId};
  }
  return {ok: false, reason, modelObject: models[0]?.object ?? null};
}

// Part hash -> list-1 group ranges. Records are taken in file order; the
// running sum of m starts at 0, so a record covers groups
// [start, start + m). Empty records (m = 0) cover nothing and do not advance.
export function grpPartRanges(records) {
  const ranges = new Map();
  let totalGroups = 0;
  for (const record of records ?? []) {
    const count = record?.m >>> 0;
    if (count) {
      const list = ranges.get(record.hash >>> 0) ?? [];
      list.push({start: totalGroups, count, index: record.index ?? list.length});
      ranges.set(record.hash >>> 0, list);
    }
    totalGroups += count;
  }
  return {ranges, totalGroups};
}

// Check the GRP table against a G1M's list-1 groups: the m values must cover
// exactly the list-1 group count and every non-empty record's n must equal the
// number of distinct submeshes in its group range. This is the Verified
// partition rule; a mismatch means the table is not this model's, so Default
// refuses to guess.
export function validateGrpPartition(records, list1Groups) {
  const groups = Array.isArray(list1Groups) ? list1Groups : [];
  let cumulative = 0;
  for (const record of records ?? []) {
    const count = record?.m >>> 0;
    if (!count) continue;
    const range = groups.slice(cumulative, cumulative + count);
    if (range.length !== count)
      return {ok: false, reason: "The GRP table covers more groups than this model has in list 1."};
    const indices = new Set();
    for (const group of range) for (const index of group.indices ?? []) indices.add(index);
    if (indices.size !== (record.n >>> 0))
      return {ok: false, reason: "GRP record " + (record.index ?? 0) + " names " + (record.n >>> 0) +
        " submesh(es) but its group range has " + indices.size + "."};
    cumulative += count;
  }
  if (cumulative !== groups.length)
    return {ok: false, reason: "The GRP table covers " + cumulative + " list-1 group(s) but this model has " + groups.length + "."};
  return {ok: true, reason: null};
}

// Rows (meshGroupRows output) selected by the part hashes. A row is visible
// when any of its records is a covered list-1 group. Synthetic rows (the
// viewer's Ungrouped controls) are not 0x10009 groups and stay visible, the
// same rule saved visibility sets use.
//
// The render-parts chain is list 1 only, so a merged tag that also has list-2
// records keeps its row but the list-2 submeshes stay hidden: hiddenSources is
// every submesh of a selected row that no covered list-1 record claims. A
// submesh shared with a covered list-1 group is never hidden this way.
export function defaultVisibleKeys(rows, partHashes, ranges) {
  const covered = new Set();
  let matchedParts = 0, unmatchedParts = 0;
  for (const hash of partHashes ?? []) {
    const list = ranges?.get?.(hash >>> 0);
    if (!list?.length) { unmatchedParts++; continue; }
    matchedParts++;
    for (const range of list)
      for (let i = 0; i < range.count; i++) covered.add(range.start + i);
  }
  const keys = new Set(), claimed = new Set(), listed = new Set();
  for (const row of rows ?? []) {
    const indices = row?.indices ?? [];
    if (row?.synthetic) {
      keys.add(row.key);
      for (const index of indices) claimed.add(index);
      continue;
    }
    if (!(row?.members ?? []).some(member => member.list === 1 && covered.has(member.ordinal))) continue;
    keys.add(row.key);
    // Rows without per-list index sets (hand-built in tests) are treated as
    // list 1, the pre-existing behaviour.
    for (const index of row.indicesByList?.get?.(1) ?? indices) claimed.add(index);
    for (const index of indices) listed.add(index);
  }
  const hiddenSources = new Set();
  for (const index of listed) if (!claimed.has(index)) hiddenSources.add(index);
  return {keys, covered, hiddenSources, matchedParts, unmatchedParts};
}

// One-line summary of an applied Default. The unmatched parts are expected:
// the Hi set composes several part models, so ids from sibling G1M files do
// not occur in this model's own GRP table.
export function defaultStateSummary(chain, visible, totalGroups) {
  const parts = chain?.partHashes?.length ?? 0;
  let text = DEFAULT_STATE_LABEL + ": " + (visible?.keys?.size ?? 0) + " group(s) \u00b7 " +
    (visible?.matchedParts ?? 0) + " of " + parts + " part id(s) in this model's GRP table";
  if (visible?.unmatchedParts) text += " (" + visible.unmatchedParts + " name no part here)";
  text += " \u00b7 " + (visible?.covered?.size ?? 0) + " of " + (totalGroups ?? 0) + " list-1 group(s)";
  return text + ".";
}
