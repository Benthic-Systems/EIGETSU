// SPDX-License-Identifier: GPL-3.0-only
// Material texture-stage interpretation for the asset viewer.
//
// Materials own zero or more texture stages in G1M section 0x10002.
// A stage index addresses the
// ordered concatenation of the model's G1T texture entries, so the viewer
// resolves it against the G1T files the user has loaded, in load order.
//
// Stage type meanings are only partially verified. Type 3 is a verified normal
// map; the other labels are plausible interpretations and say so, and an
// unknown type is never given a guessed meaning. A stage whose index is outside
// the loaded entries stays unresolved.

const TYPE_INFO = new Map([
  [3, {label: "Normal map", confidence: "verified"}],
  [8, {label: "Normal map", confidence: "unverified"}],
  [12, {label: "Normal map", confidence: "unverified"}],
  [1, {label: "Diffuse", confidence: "unverified"}],
  [13, {label: "Specular or mask", confidence: "unverified"}],
  [14, {label: "Specular or mask", confidence: "unverified"}],
  [15, {label: "Specular or mask", confidence: "unverified"}],
  [19, {label: "Specular or mask", confidence: "unverified"}]
]);
const UNKNOWN_TYPE = {label: "Unknown", confidence: "unknown"};

export function stageTypeInfo(type) {
  const info = TYPE_INFO.get(type);
  return info ? {...info} : {...UNKNOWN_TYPE};
}

// Concatenate every texture entry of every loaded G1T in load order. All
// entries occupy a slot, including unsupported formats, so stage indices stay
// aligned with the G1T containers.
export function textureEntries(textureItems) {
  const entries = [];
  for (const item of textureItems) {
    const textures = item?.data?.textures ?? [];
    for (let index = 0; index < textures.length; index++) {
      entries.push({itemId: item.id, itemName: item.name, index, texture: textures[index]});
    }
  }
  return entries;
}

export function resolveStage(stage, entries) {
  if (!stage || !Number.isInteger(stage.index) || stage.index < 0) {
    return {status: "unresolved", reason: "No valid texture index."};
  }
  if (stage.index >= entries.length) {
    return {status: "unresolved", reason: "Index " + stage.index + " is outside " +
      entries.length + " loaded texture " + (entries.length === 1 ? "entry" : "entries") + "."};
  }
  const entry = entries[stage.index];
  if (!entry.texture?.supported) {
    return {status: "unresolved", reason: "Texture " + stage.index + " is unsupported by the viewer."};
  }
  return {status: "assigned", entry};
}

// The parser flattens stages but retains each stage's material index.
// Older callers without an explicit material index use the array position.
function stageMaterial(stage, index) {
  if (!stage || typeof stage !== "object") return null;
  const material = stage.material === undefined ? index : stage.material;
  return Number.isSafeInteger(material) && material >= 0 ? material : null;
}

// Choose a diffuse stage for the material's display label when available.
export function materialStageMap(textureStages) {
  const out = new Map();
  if (!Array.isArray(textureStages)) return out;
  textureStages.forEach((stage, index) => {
    const material = stageMaterial(stage, index);
    if (material === null) return;
    const previous = out.get(material);
    if (!previous || (previous.type !== 1 && stage.type === 1)) out.set(material, stage);
  });
  return out;
}

// One row per texture stage, retaining the owning material even when a
// material has no stages or more than one stage.
export function stageAssignments({textureStages, materialCount = null, textureItems = []} = {}) {
  const entries = textureEntries(textureItems);
  const stages = Array.isArray(textureStages) ? textureStages : [];
  const count = Number.isSafeInteger(materialCount) && materialCount >= 0 ? materialCount : null;
  return stages.map((stage, index) => {
    const material = stageMaterial(stage, index);
    const type = stageTypeInfo(stage?.type);
    const resolution = material === null
      ? {status: "unresolved", reason: "No valid material index."}
      : count !== null && material >= count
        ? {status: "unresolved", reason: "No material " + material + " exists in this model."}
        : resolveStage(stage, entries);
    return {material, stage, ...type, ...resolution};
  });
}

// Resolve each material's 0x10003 parameter group(s) from the verified
// submesh bindings ({material, group} pairs). A material bound to several
// groups keeps all of them and is ambiguous. Returns null when no binding data
// is available, so callers fall back to the positional group order.
export function materialGroupMap(materialBindings, {materialCount = null, groupCount = null} = {}) {
  if (!Array.isArray(materialBindings)) return null;
  const count = Number.isSafeInteger(materialCount) && materialCount >= 0 ? materialCount : null;
  const groups = Number.isSafeInteger(groupCount) && groupCount >= 0 ? groupCount : null;
  const map = new Map();
  for (const binding of materialBindings) {
    const material = binding?.material, group = binding?.group;
    if (!Number.isSafeInteger(material) || material < 0) continue;
    if (!Number.isSafeInteger(group) || group < 0) continue;
    if (count !== null && material >= count) continue;
    if (groups !== null && group >= groups) continue;
    const bound = map.get(material);
    if (!bound) map.set(material, [group]);
    else if (!bound.includes(group)) bound.push(group);
  }
  return map;
}

// Reverse view of materialGroupMap: group index -> material indices.
export function groupMaterialMap(materialGroups) {
  const map = new Map();
  if (!(materialGroups instanceof Map)) return map;
  for (const [material, groups] of materialGroups) {
    for (const group of groups) {
      const materials = map.get(group);
      if (materials) materials.push(material);
      else map.set(group, [material]);
    }
  }
  return map;
}

// Index resolved stage rows by material + G1T item + entry index, the
// identity automatic assignment looks up for each target. Unresolved rows are
// skipped, so a missing texture before a valid stage can never hide it.
export function stageAssignmentIndex(assignments) {
  const index = new Map();
  for (const row of assignments ?? []) {
    if (row?.status !== "assigned" || !row.entry) continue;
    const key = row.material + ":" + row.entry.itemId + ":" + row.entry.index;
    const previous = index.get(key);
    // Automatic assignment only binds diffuse stages, so a diffuse row must
    // win over an earlier non-diffuse row that shares the same texture entry.
    if (!previous || (previous.stage?.type !== 1 && row.stage?.type === 1)) index.set(key, row);
  }
  return index;
}

// Only diffuse stages are suitable for automatic base-color assignment.
export function assignableTargets(assignments) {
  const targets = [], assigned = new Set();
  for (const row of assignments) {
    if (row.status !== "assigned" || row.stage?.type !== 1 || assigned.has(row.material)) continue;
    assigned.add(row.material);
    targets.push({material: row.material, itemId: row.entry.itemId, index: row.entry.index});
  }
  return targets;
}
