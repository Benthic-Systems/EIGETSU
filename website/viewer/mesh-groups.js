// SPDX-License-Identifier: GPL-3.0-only
// Viewer-only mesh-group visibility logic for the 0x10009 group table.
//
// Everything here is presentation state: it derives inspector rows from the
// decoded groups, builds preset masks and validates saved visibility sets. It
// never writes into the decoded G1M metadata (formats.js owns that), and a
// visibility change only changes which already-uploaded submeshes the
// renderer submits - no archive rescan, texture relink, shader translation or
// geometry reupload is involved.

// The group kind the "Main groups (heuristic)" preset selects. This is a
// viewer-generated heuristic, not a recovered in-game visibility preset.
export const MAIN_GROUP_KIND = 0x20000;
export const MESH_GROUP_SET_SCHEMA = 1;

const MAX_TAG_LENGTH = 64, MAX_NAME_LENGTH = 64, MAX_IDENTITIES = 4096, MAX_KEY_LENGTH = 512;

// A 0x10009 record's identity inside its model: the list it was stored in
// (1 or 2, split by header words 4 and 5), its ordinal in that list and its
// 12-byte tag. Saved sets store all three so a record is never resolved by
// its tag alone.
export function groupIdentity(group) {
  return {list: group.list === 2 ? 2 : 1, ordinal: group.ordinal ?? 0, tag: String(group.name ?? "")};
}
export function identityKey(identity) {
  return identity.list + ":" + identity.ordinal + ":" + identity.tag;
}

// Merge records sharing a tag into one inspector row, matching the existing
// viewer behaviour. Each row keeps every underlying identity (for saved sets)
// and every list it appears in (for list filtering and tri-state parents).
export function meshGroupRows(meshGroups = []) {
  const byTag = new Map();
  for (const group of Array.isArray(meshGroups) ? meshGroups : []) {
    const identity = groupIdentity(group);
    let row = byTag.get(identity.tag);
    if (!row) {
      row = {key: identity.tag, tag: identity.tag, members: [], lists: new Set(), kinds: new Set(),
        indices: new Set(), indicesByList: new Map()};
      byTag.set(identity.tag, row);
    }
    row.members.push(identity);
    row.lists.add(identity.list);
    row.kinds.add((group.kind ?? 0) >>> 0);
    const listIndices = row.indicesByList.get(identity.list) ?? new Set();
    for (const index of group.indices ?? []) {
      row.indices.add(index);
      listIndices.add(index);
    }
    row.indicesByList.set(identity.list, listIndices);
  }
  return [...byTag.values()];
}

// Submeshes of one row belonging to one list. A tag merged across lists has
// separate sets, so a list filter - or the list-1-only Default chain - can
// address exactly the records of that list instead of the whole row.
export function rowIndicesForList(row, list) {
  const indices = row?.indicesByList?.get?.(list);
  return indices ? new Set(indices) : new Set(row?.indices ?? []);
}

// Rows a preset would show. "main" keeps rows with any 0x20000 record; when
// the model has none it keeps every row instead of silently blanking the
// preview. "all" is the fresh-load default.
export function presetVisibleKeys(rows, preset) {
  if (preset !== "main") return new Set(rows.map(row => row.key));
  const main = rows.filter(row => row.kinds?.has(MAIN_GROUP_KIND));
  return new Set((main.length ? main : rows).map(row => row.key));
}
export function hasMainGroups(rows) {
  return rows.some(row => row.kinds?.has(MAIN_GROUP_KIND));
}

// "on", "off" or "mixed" for a tri-state parent checkbox.
export function triState(items, isOn) {
  let on = 0;
  for (const item of items) if (isOn(item)) on++;
  return on === 0 ? "off" : on === items.length ? "on" : "mixed";
}

// Composite identities of every visible record, in row order. Synthetic rows
// (the viewer's Ungrouped row) have no 0x10009 record and are never saved.
export function visibleGroupIdentities(rows, isVisible) {
  const identities = [], seen = new Set();
  for (const row of rows) {
    if (row.synthetic || !isVisible(row)) continue;
    for (const member of row.members ?? []) {
      const identity = {list: member.list, ordinal: member.ordinal, tag: member.tag};
      const key = identityKey(identity);
      if (seen.has(key)) continue;
      seen.add(key);identities.push(identity);
    }
  }
  return identities;
}

function boundedText(value, limit) {
  return typeof value === "string" && value.length > 0 && value.length <= limit;
}

// A saved visibility set. source is "user": the viewer never claims these are
// recovered engine presets.
export function makeSavedSet({modelKey, geometryFingerprint, name, visibleGroups, hiddenSources}) {
  return {schemaVersion: MESH_GROUP_SET_SCHEMA, modelKey, geometryFingerprint, name, source: "user",
    visibleGroups: (visibleGroups ?? []).map(({list, ordinal, tag}) => ({list, ordinal, tag})),
    ...(hiddenSources ? {hiddenSources:[...hiddenSources]} : {})};
}

// Re-validate a stored record before it can reach the UI. Anything malformed
// or from another schema is refused instead of guessed at.
export function validateSavedSet(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  if (value.schemaVersion !== MESH_GROUP_SET_SCHEMA) return null;
  if (!boundedText(value.modelKey, MAX_KEY_LENGTH) || !boundedText(value.geometryFingerprint, MAX_KEY_LENGTH)) return null;
  if (!boundedText(value.name, MAX_NAME_LENGTH) || value.source !== "user") return null;
  if (!Array.isArray(value.visibleGroups) || value.visibleGroups.length > MAX_IDENTITIES) return null;
  const seen = new Set(), visibleGroups = [];
  for (const group of value.visibleGroups) {
    if (!group || typeof group !== "object") return null;
    if (group.list !== 1 && group.list !== 2) return null;
    if (!Number.isSafeInteger(group.ordinal) || group.ordinal < 0 || group.ordinal > 0xffff) return null;
    if (typeof group.tag !== "string" || group.tag.length > MAX_TAG_LENGTH) return null;
    const key = group.list + ":" + group.ordinal + ":" + group.tag;
    if (seen.has(key)) return null;
    seen.add(key);
    visibleGroups.push({list: group.list, ordinal: group.ordinal, tag: group.tag});
  }
  let hiddenSources;
  if (value.hiddenSources !== undefined) {
    if (!Array.isArray(value.hiddenSources) || value.hiddenSources.length > 200000 ||
      value.hiddenSources.some(n => !Number.isSafeInteger(n) || n < 0 || n > 0xffffffff)) return null;
    hiddenSources = [...new Set(value.hiddenSources)];
  }
  return {schemaVersion: MESH_GROUP_SET_SCHEMA, modelKey: value.modelKey,
    geometryFingerprint: value.geometryFingerprint, name: value.name, source: "user", visibleGroups,
    ...(hiddenSources ? {hiddenSources} : {})};
}

// Map a saved set onto the current rows. The fingerprint check runs first so
// a set saved for another model revision is refused rather than guessed.
export function resolveSavedSet(record, rows, fingerprint) {
  record = validateSavedSet(record);
  if (!record || record.geometryFingerprint !== fingerprint) return {ok: false, reason: "fingerprint"};
  const rowOfIdentity = new Map();
  for (const row of rows) for (const member of row.members ?? []) rowOfIdentity.set(identityKey(member), row.key);
  const visible = new Set();
  for (const identity of record.visibleGroups) {
    const key = rowOfIdentity.get(identityKey(identity));
    if (key === undefined) return {ok: false, reason: "identity"};
    visible.add(key);
  }
  const known = new Set(rows.flatMap(row => [...(row.indices ?? [])]));
  if ((record.hiddenSources ?? []).some(source => !known.has(source))) return {ok:false, reason:"identity"};
  return {ok: true, visible, hiddenSources:new Set(record.hiddenSources ?? [])};
}

// FNV-1a in two salted lanes: a small deterministic digest that runs
// synchronously in the browser and in the tests.
function hash64(text, seed) {
  let hash = seed;
  for (let i = 0; i < text.length; i++) {
    hash ^= BigInt(text.charCodeAt(i));
    hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return hash.toString(16).padStart(16, "0");
}

// Identity of the decoded geometry and group table a saved set was made for.
// Submesh counts, source indices, kinds and the full group/index structure are
// included, so a re-decoded or edited model yields a different fingerprint.
export function geometryFingerprint(model) {
  const parts = ["eigetsu-mesh-groups/1"];
  for (const mesh of model?.submeshes ?? [])
    parts.push(["s", mesh.index ?? 0, mesh.sourceIndex ?? mesh.index ?? 0, mesh.material ?? -1,
      mesh.positions?.length ?? 0, mesh.indices?.length ?? 0].join(":"));
  for (const group of model?.meshGroups ?? []) {
    const identity = groupIdentity(group);
    parts.push(["g", identity.list, identity.ordinal, identity.tag, (group.kind ?? 0) >>> 0,
      (group.sentinel ?? 0) >>> 0, (group.indices ?? []).join(",")].join(":"));
  }
  const text = parts.join("|");
  return "fnv1a128:" + hash64(text, 0xcbf29ce484222325n) + hash64(text, 0x84222325cbf29ce4n);
}

// Stable resource identity for saved sets. Content hashes survive index reuse
// and renames; a G1MX entry adds its model index because every embedded model
// shares the pack's hash.
export function meshModelKey(item) {
  const base = item?.sha256 ? "sha256:" + item.sha256 : "name:" + String(item?.name ?? "") + "|size:" + String(item?.size ?? "");
  return item?.g1mxModelIndex === undefined ? base : base + "#model=" + item.g1mxModelIndex;
}

// Visible and total triangles for the counter. hidden holds renderer
// submesh indices, exactly the set passed to the viewport.
export function triangleCount(submeshes, hidden = new Set()) {
  let shown = 0, total = 0;
  for (const mesh of submeshes ?? []) {
    const triangles = Math.floor((mesh.indices?.length ?? 0) / 3);
    total += triangles;
    if (!hidden.has(mesh.index)) shown += triangles;
  }
  return {shown, total};
}

// A child checkbox represents effective visibility. Opening one child of a
// hidden group keeps every other previously hidden child hidden.
export function visibleGroupSources(rows) {
  const visible = new Set();
  for (const row of rows) if (row.checked) for (const source of row.indices) visible.add(source);
  return visible;
}
export function sourceIsVisible(source, rows, hidden, visible = null) {
  if (visible) return !hidden.has(source) && visible.has(source);
  if (hidden.has(source)) return false;
  let grouped = false;
  for (const row of rows) if (row.indices.has(source)) {
    grouped = true;
    if (row.checked) return true;
  }
  return !grouped;
}
export function setSourceVisible(row, source, visible, rows, hidden) {
  if (!visible) { hidden.add(source); return; }
  if (!row.checked) {
    const shown = visibleGroupSources(rows);
    for (const other of row.indices)
      if (!shown.has(other)) hidden.add(other);
    row.checked = true;
  }
  hidden.delete(source);
}
