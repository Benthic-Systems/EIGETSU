// SPDX-License-Identifier: GPL-3.0-only
// Material texture-stage interpretation for the asset viewer.
//
// Material i owns texture-stage entry i of G1M section 0x10002, in order
// (verified structurally across 400 G1M files). A stage index addresses the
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

// One row per stage entry, which is one row per material in a well-formed
// G1M. The row carries the type label and confidence, plus the resolved G1T
// entry or the reason it stays unresolved.
export function stageAssignments({textureStages, materialCount = null, textureItems = []} = {}) {
  const entries = textureEntries(textureItems);
  const stages = Array.isArray(textureStages) ? textureStages : [];
  const count = Number.isInteger(materialCount) && materialCount >= 0 ? materialCount : stages.length;
  return stages.map((stage, material) => {
    const type = stageTypeInfo(stage.type);
    const resolution = material >= count
      ? {status: "unresolved", reason: "No material " + material + " exists in this model."}
      : resolveStage(stage, entries);
    return {material, stage, ...type, ...resolution};
  });
}

// The ordered assignment pass: one target per resolved material stage, in
// material order. The viewer feeds each target through its manual surface
// assignment path.
export function assignableTargets(assignments) {
  return assignments.filter(row => row.status === "assigned")
    .map(row => ({material: row.material, itemId: row.entry.itemId, index: row.entry.index}));
}
