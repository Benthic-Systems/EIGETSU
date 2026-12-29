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
  modelPartsFolder: 0x00BAE1C9,
  folderType: 0x63026395,
  folderPartsSets: 0xE21FF09F,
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
  return "Default uses a matching approved reference when available, or shared folder parts (Inferred). Resolved GRP membership is Verified; the actual game default is Unknown. Use All to inspect every group.";
}

// Six selector entries: Default, All, Coherent (heuristic), Reference
// appearance (Inferred), Custom and Reset. Reset is an action that lands on
// Default; Coherent is a viewer-generated heuristic (see coherent-preset.js);
// Reference appearance is an INFERRED composition from Folder PartsSets and
// the 13 in-game references, never a recovered engine default. None of them
// auto-applies on model open, and a manual edit always moves to Custom.
export const MODEL_STATE_ACTIONS = Object.freeze(["default", "all", "coherent", "reference", "custom", "reset"]);
export const MODEL_STATES = Object.freeze(["default", "all", "coherent", "reference", "custom"]);
export function nextModelState(current, action) {
  if (action === "reset" || action === "default") return "default";
  if (action === "all" || action === "coherent" || action === "reference" || action === "custom") return action;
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

const hex32 = value => "0x" + (value >>> 0).toString(16).padStart(8, "0");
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


// ---------------------------------------------------------------------------
// Reference appearance (Inferred) - separate from Default and Coherent.
//
// Evidence (verification/saber-visual-reference-analysis-2026-12-24.md,
// verification/mesh-group-list-semantics-2026-12-24.md,
// verification/parts-set-semantics-2026-12-23.md):
//   - Verified: Saber's Model 0xE5E7DCAC has Folder 0x12539743 with 11
//     PartsSets; S0 (0x95D294EE) and S4 (0x2AD84FF2) have IDENTICAL part
//     lists (6 parts: 0x3057221F, 0xB586DFD8, 0x87603344, 0x47AB9E97,
//     0x6B899DC5, 0xF7CF53B8). No field discriminates them; S0 is chosen
//     deterministically by Folder order, S4 is its exact duplicate.
//   - Verified: 0/13 in-game references show a fox mask, an unsheathed blade,
//     or the short braid; they show one long braid and a sheathed sword with
//     hilt/tsuba. GRP part membership isolates those alternatives.
//   - Verified: GRP records partition the G1M submeshes into contiguous blocks
//     of [m list-1 groups / n list-1 submeshes][q list-2 submeshes]; q counts
//     submeshes, not groups (327/327 clean G1M+GRP pairs).
//   - Inferred: this composition matches the references; it is NOT a
//     game-defined default. Unknown: which PartsSet (if any) the game starts
//     with, and how the runtime treats list 2 or parts in no PartsSet.
//
// Conservative policies for geometry outside the selected PartsSet (both
// labelled INFERRED, never demonstrated as game behaviour):
//   1. Uncovered list-2 submeshes stay visible. For Saber, SUB 36/38 (hair
//      shells) and SUB 57/58 (cloth) sit in GRP parts selected by no
//      PartsSet; hiding them would lose eye/hair/cloth geometry. Coincident
//      hair shells are never discarded merely because they overlap.
//   2. Parts whose hash appears in NO PartsSet of the Folder stay visible
//      (uncovered auxiliary parts: Saber's inner feet SUB 34, collar cloth
//      SUB 40, hands/forearms/cuffs/cloth SUB 48-56), EXCEPT the two
//      reference-excluded fox-mask parts (D-01), whose list-1 submeshes are
//      hidden while their list-2 hair shells follow policy 1.
//   3. Parts that appear in OTHER PartsSets of the Folder but never co-occur
//      with the chosen PartsSet (short braid, unsheathed blades) are hidden.
//   4. Selected parts cover BOTH their n list-1 and q list-2 submeshes;
//      eye layers (SUB 32/33) and hair shell (SUB 39) stay visible.
// All decisions are derived from exact GRP part blocks, never from hardcoded
// submesh ids or merged tag identity.
export const REFERENCE_APPEARANCE_LABEL = "Reference appearance (Inferred)";
export const REFERENCE_APPEARANCE_TAGLINE =
  "INFERRED from Folder PartsSets and in-game references - not a game-defined default";
export const REFERENCE_STATE_EVIDENCE = Object.freeze({
  folderPartsSets: "Verified",
  grpPartBlocks: "Verified",
  referenceComposition: "Inferred",
  gameDefaultSelection: "Unknown",
  runtimeList2Treatment: "Unknown"
});
export const REFERENCE_STATE_EVIDENCE_TEXT =
  "Folder PartsSets and GRP part blocks Verified · reference composition Inferred · game default selection and runtime list-2 treatment Unknown";
export function referenceStateHint() {
  return REFERENCE_APPEARANCE_LABEL + ": INFERRED composition. " + REFERENCE_STATE_EVIDENCE_TEXT +
    ". Not auto-applied; uncovered parts and list-2 submeshes are kept visible conservatively.";
}

// Part hashes (GRP word 0, never submesh ids) anchored on the 13-reference
// catalogue and the Verified Saber Folder/PartsSet/GRP join. Semantic labels
// of individual submeshes come from the isolate renders in the visual report.
export const REFERENCE_APPEARANCE_SPEC = Object.freeze({
  // D-01: fox mask parts (GRP list-1 groups 33/34 -> SUB 35/37), in no PartsSet.
  maskParts: Object.freeze([0xB6CB4E25, 0xE93E8605]),
  // D-02: unsheathed blade parts (groups 52/53/54 -> SUB 59/60/61); hilt 55 kept.
  bladeParts: Object.freeze([0xBE31EEC2, 0x82C3D0E1, 0x4755B300]),
  // D-03: long braid part (group 37 -> SUB 42), not the short braid part (group 36).
  longBraidPart: 0x87603344,
  // D-02/D-11: hilt/tsuba part (group 55 -> SUB 62), matching the sheathed sword.
  hiltPart: 0x6B899DC5
});

// Resolve a G1M's Folder -> ordered PartsSet ids -> part hash arrays. Unlike
// resolvePartsChain (the 6C/Hi route), this reads the Model's
// PartsSetContainerObjectNameHash (0x00BAE1C9) and Folder ObjectNameHashArray
// (0xE21FF09F). Both routes are disjoint for Folder-PartsSet characters.
export function resolveFolderPartsSets(objectsByHash, g1mFileId) {
  const g1m = g1mFileId >>> 0;
  if (!Number.isSafeInteger(g1mFileId) || g1mFileId < 0 || g1mFileId > 0xFFFFFFFF)
    return {ok: false, reason: "No valid G1M file ID.", modelObject: null};
  const models = [];
  for (const entries of objectsByHash?.values?.() ?? [])
    for (const entry of entries ?? [])
      if (entry?.type === MODEL_STATE_CHAIN.modelType && propValues(entry, MODEL_STATE_CHAIN.modelG1M).includes(g1m))
        models.push(entry);
  if (!models.length) return {ok: false, reason: "No Model record references this G1M file ID.", modelObject: null};
  let reason = "The Model record has no PartsSet Folder.";
  for (const model of models) {
    const folderId = unique(propValues(model, MODEL_STATE_CHAIN.modelPartsFolder))[0];
    if (!folderId) continue;
    const folder = entriesOf(objectsByHash, folderId).find(entry => entry.type === MODEL_STATE_CHAIN.folderType);
    if (!folder) { reason = "The PartsSet Folder record was not found."; continue; }
    const ids = unique(propValues(folder, MODEL_STATE_CHAIN.folderPartsSets));
    if (!ids.length) { reason = "The PartsSet Folder is empty."; continue; }
    const partsSets = [];
    for (const id of ids) {
      const record = entriesOf(objectsByHash, id).find(entry => entry.type === MODEL_STATE_CHAIN.partsSetType);
      if (!record) return {ok:false,reason:"A PartsSet record is missing from this Folder."};
      partsSets.push({id, partHashes: unique(propValues(record, MODEL_STATE_CHAIN.partsSetArray))});
    }
    if (!partsSets.length) { reason = "No PartsSet records resolve from this Folder."; continue; }
    const grpFileId = unique(propValues(model, MODEL_STATE_CHAIN.modelGrpTable))[0] ?? 0;
    if (!grpFileId) { reason = "The Model record has no GRP group table."; continue; }
    return {ok: true, reason: null, modelObject: model.object, folderId, grpFileId, partsSets};
  }
  return {ok: false, reason, modelObject: models[0]?.object ?? null};
}

// Exact GRP part blocks. Every GRP record owns a contiguous block of source
// submeshes: the next m list-1 groups (n list-1 submeshes) followed by the
// next q list-2 submeshes (q counts submeshes, consuming list-2 groups in
// ordinal order). Refuses to guess if the table does not partition the G1M's
// list-1 and list-2 groups exactly.
export function grpPartBlocks(records, meshGroups) {
  const groups = Array.isArray(meshGroups) ? meshGroups : [];
  const list1 = groups.filter(group => group?.list !== 2).sort((a, b) => (a.ordinal ?? 0) - (b.ordinal ?? 0));
  const list2 = groups.filter(group => group?.list === 2).sort((a, b) => (a.ordinal ?? 0) - (b.ordinal ?? 0));
  const blocks = [];
  let g1 = 0, g2 = 0, seen = new Set(), list1Submeshes = 0, list2Submeshes = 0;
  for (const record of records ?? []) {
    const m = record?.m >>> 0, n = record?.n >>> 0, q = record?.q >>> 0;
    if (g1 + m > list1.length)
      return {ok: false, reason: "The GRP table covers more list-1 groups than this model has.", blocks: []};
    const l1 = list1.slice(g1, g1 + m);
    const l1Sources = [];
    for (const group of l1) for (const index of group.indices ?? []) {
      if (seen.has(index)) return {ok: false, reason: "GRP part blocks overlap on submesh " + index + ".", blocks: []};
      seen.add(index); l1Sources.push(index);
    }
    if (new Set(l1Sources).size !== n)
      return {ok: false, reason: "GRP record " + (record.index ?? 0) + " names " + n +
        " list-1 submesh(es) but its group range has " + l1Sources.length + ".", blocks: []};
    const l2Sources = [];
    while (l2Sources.length < q) {
      if (g2 >= list2.length)
        return {ok: false, reason: "The GRP table asks for more list-2 submeshes than this model has.", blocks: []};
      const group = list2[g2++];
      for (const index of group.indices ?? []) {
        if (seen.has(index)) return {ok: false, reason: "GRP part blocks overlap on submesh " + index + ".", blocks: []};
        seen.add(index); l2Sources.push(index);
      }
    }
    list2Submeshes += l2Sources.length;
    if (l2Sources.length !== q)
      return {ok: false, reason: "GRP record " + (record.index ?? 0) + " overshoots a list-2 group boundary.", blocks: []};
    blocks.push({index: record.index ?? blocks.length, hash: record.hash >>> 0, m, n, q,
      list1Ordinals: l1.map(group => group.ordinal ?? 0),
      list1Sources: l1Sources, list2Sources: l2Sources, sources: [...l1Sources, ...l2Sources]});
    list1Submeshes += l1Sources.length;
    g1 += m;
  }
  if (g1 !== list1.length)
    return {ok: false, reason: "The GRP table covers " + g1 + " list-1 groups but this model has " + list1.length + ".", blocks: []};
  if (g2 !== list2.length || seen.size !== list1Submeshes + list2Submeshes)
    return {ok: false, reason: "The GRP table does not partition the list-2 submeshes exactly.", blocks: []};
  return {ok: true, reason: null, blocks, list1Groups: list1.length, list2Groups: list2.length,
    totalSources: seen.size};
}

function sameHashes(a, b) {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every(hash => set.has(hash));
}

// Choose the reference-consistent PartsSet from the Folder's data, then
// resolve exact visibility over the GRP part blocks. Part hashes are evidence
// anchors; every visible/hidden submesh is decided by the GRP block of its
// part, in list 1 or list 2. Never claims to be the game's initial state.
export function referenceAppearanceVisibility({partsSets, blocks, spec = REFERENCE_APPEARANCE_SPEC}) {
  const forbidden = new Set([...spec.maskParts, ...spec.bladeParts]);
  const required = [spec.longBraidPart, spec.hiltPart];
  const candidates = (partsSets ?? []).filter(set => set.partHashes?.length &&
    required.every(hash => set.partHashes.includes(hash)) &&
    !set.partHashes.some(hash => forbidden.has(hash)));
  if (!candidates.length)
    return {ok: false, reason: "No Folder PartsSet matches the inferred reference composition (long braid, hilt, no drawn blade or mask)."};
  const identicalCandidates = candidates.every(set => sameHashes(set.partHashes, candidates[0].partHashes));
  let discriminator = null;
  if (!identicalCandidates) {
    const first = new Set(candidates[0].partHashes);
    const diff = new Set();
    for (const set of candidates) for (const hash of set.partHashes) if (!first.has(hash)) diff.add(hash);
    for (const hash of first) for (const set of candidates) if (!set.partHashes.includes(hash)) diff.add(hash);
    discriminator = "part-list difference on " + [...diff].map(hex32).join(", ");
  }
  const chosen = candidates[0];
  const chosenHashes = new Set(chosen.partHashes);
  const folderHashes = new Set();
  for (const set of partsSets ?? []) for (const hash of set.partHashes ?? []) folderHashes.add(hash);
  const maskParts = new Set(spec.maskParts);

  const visibleSources = new Set(), hiddenSources = new Set();
  const selectedList1 = new Set(), selectedList2 = new Set();
  const uncoveredList2Sources = new Set(), retainedUncoveredParts = new Set(), hiddenParts = new Set();
  let selectedParts = 0, unmatchedParts = 0;
  for (const hash of chosen.partHashes) {
    if (blocks.some(block => block.hash === hash)) selectedParts++; else unmatchedParts++;
  }
  for (const block of blocks) {
    const inSelected = chosenHashes.has(block.hash);
    const inFolder = folderHashes.has(block.hash);
    const isMaskPart = maskParts.has(block.hash);
    if (inSelected) {
      for (const source of block.list1Sources) { visibleSources.add(source); selectedList1.add(source); }
      for (const source of block.list2Sources) { visibleSources.add(source); selectedList2.add(source); }
    } else {
      for (const source of block.list1Sources) {
        // Uncovered-part policy: retain list-1 geometry of parts in no PartsSet
        // unless reference evidence explicitly excludes them (the two masks).
        const keep = !inFolder && !isMaskPart;
        if (keep) { visibleSources.add(source); retainedUncoveredParts.add(block.hash); }
        else { hiddenSources.add(source); hiddenParts.add(block.hash); }
      }
      for (const source of block.list2Sources) {
        // Uncovered list-2 policy: always keep list-2 submeshes not covered by
        // the selected parts (eye/hair/cloth geometry is not proven optional).
        visibleSources.add(source); uncoveredList2Sources.add(source);
      }
    }
  }
  return {ok: true, folderId: null, chosen, candidates, identicalCandidates, discriminator,
    selectedParts, unmatchedParts, visibleSources, hiddenSources, selectedList1, selectedList2,
    uncoveredList2Sources, retainedUncoveredParts, hiddenParts};
}

// Rows selected by exact source visibility. A merged tag row is on when any
// of its submeshes is in visibleSources; submeshHidden carries the exact
// exclusions so the renderer still draws only the GRP-derived set.
export function referenceVisibleKeys(rows, visibleSources) {
  const keys = new Set();
  for (const row of rows ?? []) {
    if (row?.synthetic || [...(row?.indices ?? [])].some(index => visibleSources.has(index))) keys.add(row.key);
  }
  return keys;
}

// Status text shown after the user explicitly applies the preset. It states
// the INFERRED / Unknown evidence labels and the uncovered list-2 policy.
export function referenceStateSummary(reference, visibleSources, totalSources) {
  const chosen = reference.chosen;
  const parts = chosen.partHashes.length;
  let text = REFERENCE_APPEARANCE_LABEL + ": INFERRED (" + REFERENCE_APPEARANCE_TAGLINE.toLowerCase() + ") " +
    "from Folder PartsSet " + hex32(chosen.id) +
    (reference.candidates.length > 1
      ? (reference.identicalCandidates
        ? " (" + (reference.candidates.length - 1) + " identical duplicate PartsSet" + (reference.candidates.length > 2 ? "s" : "") + " in Folder order)"
        : " (" + reference.discriminator + "; chose the reference-consistent set)")
      : "") +
    " · " + visibleSources.size + " of " + (totalSources ?? 0) + " submesh(es) visible" +
    " · exact GRP part blocks (list 1 + list 2)" +
    " · " + reference.selectedList1.size + " list-1 and " + reference.selectedList2.size +
    " list-2 submesh(es) from selected parts" +
    " · " + reference.uncoveredList2Sources.size + " uncovered list-2 submesh(es) kept visible" +
    " · " + reference.hiddenSources.size + " excluded via GRP part membership (masks, drawn blades, short braid)" +
    " · " + (reference.selectedParts >= parts ? "all " : reference.selectedParts + " of ") + parts +
    " part id(s) matched in this model's GRP table" +
    " · game default selection and runtime list-2 treatment Unknown.";
  return text;
}

export function referenceStateFallback(reason) {
  return "Reference appearance unavailable: " + String(reason || "the Folder PartsSet chain did not resolve") +
    " Showing All groups instead; the authentic default selection is Unknown.";
}

// Shared Folder parts are a conservative starting point, not anatomical labels.
// Compare only distinct sets that actually contain parts of this model.
export function sharedPartsVisibility(partsSets, blocks) {
  const present = new Set((blocks ?? []).filter(b => b.sources.length).map(b => b.hash));
  if ((partsSets?.length ?? 0) > 128) return {ok:false, reason:"Too many part sets to compare safely."};
  const variants = [];
  for (const set of partsSets ?? []) {
    const hashes = new Set((set.partHashes ?? []).filter(h => present.has(h)));
    if (hashes.size && !variants.some(v => v.size === hashes.size && [...v].every(h => hashes.has(h))))
      variants.push(hashes);
  }
  if (variants.length < 2) return {ok:false, reason:"The folder has fewer than two distinct part sets for this model."};
  const shared = new Set([...variants[0]].filter(h => variants.every(v => v.has(h))));
  if (!shared.size) return {ok:false, reason:"The part sets have no shared parts for this model."};
  const visibleSources = new Set(), hiddenSources = new Set();
  for (const block of blocks ?? [])
    for (const source of block.sources)
      (shared.has(block.hash) ? visibleSources : hiddenSources).add(source);
  if (!visibleSources.size || !hiddenSources.size)
    return {ok:false, reason:"The shared parts do not distinguish a base selection."};
  return {ok:true, visibleSources, hiddenSources, sharedCount:shared.size, variantCount:variants.length};
}
export function sharedPartsSummary(result) {
  return "Inferred base (shared parts): " + result.sharedCount + " part(s) shared across " +
    result.variantCount + " distinct model part sets. " + result.visibleSources.size +
    " submesh(es) visible. Shared parts may include accessories; the game default is Unknown. Use All or Custom to recover other parts.";
}

// MASTER-directed M4 visibility sync (2026-12-25). Original 0x10008
// source indices, never display rows or primitive indices. The 13 NUN
// cloth streams remain separate and are not excluded by this profile.
// This is an inferred artistic selection, not the game's authentic default.
export const SABER_NEUTRAL_PROFILE = Object.freeze({
  label: "Saber · MASTER-directed M4 appearance (Inferred)",
  sha256: "f559e778d4e032216fe63bba7a68568f1f1dc4204ebeccafd5dbb40eefe57818",
  visible: Object.freeze([0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,32,33,39,42,47,48,49,50,51,52,62,63]),
  hidden: Object.freeze([34,35,36,37,38,40,41,43,44,45,46,59,60,61])
});

// Exact local references. Character labels are owner-curated and hash-bound, without claiming a
// character identity that is not established by the file evidence.
export const EIGETSU_NEUTRAL_PROFILES = Object.freeze([
  Object.freeze({label:"Miyamoto Iori appearance (Inferred)",
    sha256:"eb6f2f8dfb2754e46088fdc7bfdb13fb7bfb7c292d4dc43d73d6d3b238955892",
    visible:Object.freeze([0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,26,27,28,29,30,31,34,42,43,44,45,46,48]),
    hidden:Object.freeze([32,33,39,40,41,47])}),
  Object.freeze({label:"Miyamoto Iori DLC appearance (Inferred)",
    sha256:"89020f6ed85637e8d4bd0268e847bfe5ec20688f058e5d6ee01275d493b40a01",
    visible:Object.freeze([0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,20,21,22,24,26,30,34,35,36,37,38,40]),
    hidden:Object.freeze([23,28,29,31,32,33,39])}),
  Object.freeze({label:"Saber DLC appearance (Inferred)",
    sha256:"4bdf5b3f75cf18504b22d491298f201f077ab2b3ae5bb3a57be423cb2090d61e",
    visible:Object.freeze([0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,44,45,47,51,54,55,56,57,61,62,63]),
    hidden:Object.freeze([46,48,49,50,52,53,58,59,60])})
]);

export function approvedNeutralProfile(item) {
  if (!item || typeof item.sha256 !== "string") return null;
  const hash=item.sha256.toLowerCase();
  return [SABER_NEUTRAL_PROFILE,...EIGETSU_NEUTRAL_PROFILES].find(profile=>profile.sha256===hash) ?? null;
}

// A different file, split primitive, skipped source or changed decoder must
// never inherit this selection. Return null for unrelated models.
export function approvedNeutralVisibility(item, profile=approvedNeutralProfile(item)) {
  if (!profile) return null;
  if (!item || item.demo || item.g1mxModelIndex !== undefined ||
      typeof item.sha256 !== "string" || item.sha256.toLowerCase() !== profile.sha256) return null;
  const sources=(item.data?.submeshes??[]).map(mesh=>mesh.sourceIndex);
  const expected=new Set([...profile.visible,...profile.hidden]);
  if (sources.length!==expected.size || new Set(sources).size!==expected.size ||
      sources.some(source=>!expected.has(source)))
    return {ok:false,reason:"The inferred appearance reference does not match this model's ordinary submesh identities. Choose All or a manual selection."};
  return {ok:true,approvedNeutral:true,profile,visibleSources:new Set(profile.visible),hiddenSources:new Set(profile.hidden)};
}
export function approvedNeutralSummary(result) {
  return (result.profile?.label ?? "Saber · MASTER-directed M4 appearance (Inferred)") + ": " + result.visibleSources.size +
    " ordinary submeshes visible. Derived cloth is handled separately. This is an inferred selection, not the game default. Use All or Custom for other parts.";
}
