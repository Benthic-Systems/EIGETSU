// SPDX-License-Identifier: GPL-3.0-only
// Standalone A/B comparison visibility state. No renderer or app references.
export const COMPARE_SLOTS = Object.freeze(["A", "B"]);
// Internal keys use a Private Use Area prefix that cannot occur in a 12-byte
// ASCII G1M group tag. This keeps synthetic ungrouped and unnamed rows distinct
// from literal tags such as "@ungrouped" supplied by a file.
export const INTERNAL_KEY_PREFIX = "\uE000";
export const UNGROUPED_ROW_KEY = INTERNAL_KEY_PREFIX + "ungrouped";
export const UNNAMED_GROUP_KEY_PREFIX = INTERNAL_KEY_PREFIX + "unnamed:";
export const internalGroupKey = tag => INTERNAL_KEY_PREFIX + "tag:" + String(tag);

// Align decoded 0x10009 group rows with the drawable submeshes actually
// uploaded to a pane: cloth (kind 1) and skipped/unsupported submesh records
// stay out of the compare visibility mask. Empty rows are dropped, unnamed
// records get collision-safe internal keys, and a literal "@ungrouped" tag is
// escaped away from the synthetic ungrouped key.
export function drawableGroupRows(meshes, groups) {
  const sources = new Set((meshes ?? []).map(mesh => mesh.sourceIndex ?? mesh.index));
  const out = [];
  for (const row of groups ?? []) {
    const indices = (row.indices ?? []).filter(index => sources.has(index));
    if (!indices.length) continue;
    const tag = String(row.key ?? "");
    const key = !tag
      ? UNNAMED_GROUP_KEY_PREFIX + (row.members?.[0]?.list ?? 1) + ":" + (row.members?.[0]?.ordinal ?? 0)
      : tag.startsWith(INTERNAL_KEY_PREFIX) || tag === "@ungrouped"
        ? internalGroupKey(tag)
        : tag;
    out.push({...row, key, indices});
  }
  return out;
}

const assert = (condition, message) => { if (!condition) throw new TypeError(message); };
const sourceOf = mesh => mesh.sourceIndex ?? mesh.index;

function indexModel(meshes, groups) {
  assert(Array.isArray(meshes), "meshes must be an array");
  assert(Array.isArray(groups), "groups must be an array");
  const renderIds = new Set(), sources = new Set();
  for (const mesh of meshes) {
    assert(Number.isSafeInteger(mesh?.index) && mesh.index >= 0, "renderer submesh index is invalid");
    assert(!renderIds.has(mesh.index), "renderer submesh indices must be unique");
    renderIds.add(mesh.index);
    const source = sourceOf(mesh);
    assert(Number.isSafeInteger(source) && source >= 0, "submesh source index is invalid");
    sources.add(source);
  }
  for (const group of groups) {
    assert(typeof group?.key === "string" && group.key.length > 0, "group key is invalid");
    assert(Array.isArray(group.indices), "group indices must be an array");
    for (const source of group.indices)
      assert(sources.has(source), `group ${group.key} references unknown source index ${source}`);
  }
  return {renderIds, sources};
}

function normalizeMask(mask, modelKey, geometryFingerprint, groupKeys, sources) {
  assert(mask && typeof mask === "object", "visibility mask is required");
  assert(mask.modelKey === modelKey, "visibility mask model key mismatch");
  assert(mask.geometryFingerprint === geometryFingerprint, "visibility mask geometry fingerprint mismatch");
  assert(["default", "verified", "custom"].includes(mask.kind), "visibility mask kind is invalid");
  assert(Array.isArray(mask.visibleGroupKeys), "visibleGroupKeys must be an array");
  assert(Array.isArray(mask.hiddenSources ?? []), "hiddenSources must be an array");
  const visibleGroupKeys = new Set(mask.visibleGroupKeys);
  const hiddenSources = new Set(mask.hiddenSources ?? []);
  for (const key of visibleGroupKeys) assert(groupKeys.has(key), `mask references unknown group ${key}`);
  for (const source of hiddenSources) assert(sources.has(source), `mask references unknown source index ${source}`);
  return {kind: mask.kind, visibleGroupKeys, hiddenSources};
}

function freshMask(modelKey, geometryFingerprint, groups) {
  return {modelKey, geometryFingerprint, kind: "default", visibleGroupKeys: groups.map(g => g.key), hiddenSources: []};
}

export function createSlotVisibility({slot, modelKey, geometryFingerprint, meshes, groups, mask = null}) {
  assert(COMPARE_SLOTS.includes(slot), "slot must be A or B");
  assert(typeof modelKey === "string" && modelKey.length > 0, "modelKey is required");
  assert(typeof geometryFingerprint === "string" && geometryFingerprint.length > 0, "geometryFingerprint is required");
  const ids = indexModel(meshes, groups);
  assert(!groups.some(g => g.key === UNGROUPED_ROW_KEY), `group key ${UNGROUPED_ROW_KEY} is reserved`);
  const groupedSources = new Set(groups.flatMap(g => g.indices));
  const ungrouped = [...ids.sources].filter(source => !groupedSources.has(source));
  const normalizedGroups = ungrouped.length
    ? [...groups, {key:UNGROUPED_ROW_KEY, kind:null, kinds:[], indices:ungrouped}]
    : groups;
  const groupKeys = new Set(normalizedGroups.map(g => g.key));
  assert(groupKeys.size === normalizedGroups.length, "group keys must be unique");
  let identity = `${modelKey}\u0000${geometryFingerprint}`;
  let current = mask ? normalizeMask(mask, modelKey, geometryFingerprint, groupKeys, ids.sources)
    : normalizeMask(freshMask(modelKey, geometryFingerprint, normalizedGroups), modelKey, geometryFingerprint, groupKeys, ids.sources);
  const rows = normalizedGroups.map(g => ({key:g.key, sources:new Set(g.indices), kinds:new Set(g.kinds ?? (g.kind === undefined ? [] : [g.kind]))}));

  function visibleSources() {
    const visible = new Set();
    for (const row of rows) if (current.visibleGroupKeys.has(row.key))
      for (const source of row.sources) visible.add(source);
    return visible;
  }
  function rendererHiddenIndices(singleRendererIndex = null) {
    if (singleRendererIndex !== null)
      assert(ids.renderIds.has(singleRendererIndex), "single-mesh filter does not match a renderer submesh index");
    const groupVisible = visibleSources();
    const grouped = new Set(rows.flatMap(row => [...row.sources]));
    return meshes.filter(mesh => {
      if (singleRendererIndex !== null) return mesh.index !== singleRendererIndex;
      const source = sourceOf(mesh);
      return current.hiddenSources.has(source) || (grouped.has(source) && !groupVisible.has(source));
    }).map(mesh => mesh.index);
  }
  function snapshot() {
    return Object.freeze({slot, modelKey, geometryFingerprint, kind:current.kind,
      visibleGroupKeys:Object.freeze([...current.visibleGroupKeys]),
      hiddenSources:Object.freeze([...current.hiddenSources])});
  }
  return Object.freeze({
    slot,
    identity,
    snapshot,
    rendererHiddenIndices,
    setGroupVisible(key, visible) {
      assert(groupKeys.has(key), `unknown group ${key}`);
      const next = new Set(current.visibleGroupKeys);
      const nextHidden = new Set(current.hiddenSources);
      if (visible) {
        next.add(key);
        for (const source of rows.find(row => row.key === key).sources) nextHidden.delete(source);
      } else next.delete(key);
      current = {...current, kind:"custom", visibleGroupKeys:next, hiddenSources:nextHidden};
      return snapshot();
    },
    applyPreset(name) {
      assert(name === "all" || name === "main", "preset must be all or main");
      const main = name === "main" ? rows.filter(row => row.kinds.has(0x20000)) : [];
      const selected = name === "all" || main.length === 0 ? rows : main;
      current = {...current, kind:"default", visibleGroupKeys:new Set(selected.map(row => row.key)), hiddenSources:new Set()};
      return snapshot();
    },
    setSourceVisible(groupKey, source, visible) {
      assert(ids.sources.has(source), `unknown source index ${source}`);
      const row = rows.find(candidate => candidate.key === groupKey);
      assert(row?.sources.has(source), `group ${groupKey} does not contain source index ${source}`);
      const nextGroups = new Set(current.visibleGroupKeys);
      const nextHidden = new Set(current.hiddenSources);
      if (!visible) nextHidden.add(source);
      else {
        if (!nextGroups.has(groupKey)) {
          const alreadyShown = visibleSources();
          for (const sibling of row.sources) if (!alreadyShown.has(sibling)) nextHidden.add(sibling);
          nextGroups.add(groupKey);
        }
        nextHidden.delete(source);
      }
      current = {...current, kind:"custom", visibleGroupKeys:nextGroups, hiddenSources:nextHidden};
      return snapshot();
    },
    applyMask(nextMask) {
      current = normalizeMask(nextMask, modelKey, geometryFingerprint, groupKeys, ids.sources);
      return snapshot();
    },
    resetToDefault() {
      current = normalizeMask(freshMask(modelKey, geometryFingerprint, normalizedGroups), modelKey, geometryFingerprint, groupKeys, ids.sources);
      return snapshot();
    }
  });
}

// A slot replacement always gets a fresh default mask. Callers may transfer a
// verified or custom mask only by explicitly passing one with matching IDs.
export function replaceSlotVisibility(previous, options) {
  const next = createSlotVisibility(options);
  if (previous && previous.slot !== next.slot) throw new TypeError("slot ownership mismatch");
  return next;
}
