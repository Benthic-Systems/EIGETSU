// SPDX-License-Identifier: GPL-3.0-only
// Viewer-only "Coherent (heuristic)" model-state preset.
//
// Purpose: propose a visibility set that resolves submeshes which occupy the
// same space at the same depth, so a user does not have to find them by hand.
// It is a HEURISTIC - not a game-defined default and not a recovered engine
// preset. It makes no claim about which layer is clothing, body, hair or skin:
// the extraction contains no such pairing (see
// verification/clothing-body-investigation-2026-12-22.md), so the heuristic
// only uses structural signals that were measured there:
//
//   1. Surface proximity. Two submeshes that lie on the same surface: at
//      least CLOSE_FRACTION (95%) of one submesh's vertices have a vertex of
//      the other within CLOSE_DISTANCE (1.5 world units), and the mean nearest
//      distance is at most MEAN_DISTANCE (0.8 units). The 1.5-unit radius is
//      the radius the investigation used; the fraction and mean are kept
//      conservative so only sub-unit-separated surfaces qualify.
//   2. Bone-set containment. Every joint a submesh animates is also animated
//      by the submesh that duplicates it. This is the fail-safe: hiding the
//      inner surface can never leave a bone region without a visible surface.
//   3. Material rows. The inspector rows are material-tag families; a hide is
//      refused when it would empty a row (that material family would lose its
//      last visible submesh).
//   4. Material content. A hide is refused when the kept surface does not carry
//      the hidden surface's material content (the full G1M material record plus
//      every parameter group bound to it) or when it would remove the last
//      visible surface of a material. Structural overlap alone is not evidence
//      of visual redundancy - layered decals, eyes, hair shells and clothing
//      details occupy the same space with different content. Among coincident
//      surfaces the keeper is preferred by material coverage, then triangle
//      count, then source index.
//
// Determinism: every list is processed in a fixed order (submeshes by source
// index, decisions by mean distance, then close fraction, source and keeper),
// and the nearest-vertex search is exact over every vertex (a uniform grid,
// no sampling). Running the preset twice on the same model yields the same
// plan.
//
// Limits (documented in the README): cloth-solver submeshes are outside the
// row system and are never touched; alpha/stencil suppression, per-garment
// body hiding and the authentic initial appearance are Unknown and are not
// guessed. A work budget bounds the nearest-vertex queries on very large
// models; pairs left unexamined are reported, never silently dropped.

export const COHERENT_LABEL = "Coherent (heuristic)";
export const COHERENT_TAGLINE = "Heuristic - not a game-defined default";
export const COHERENT_HINT = COHERENT_LABEL + ": proposes hiding submeshes that duplicate " +
  "another surface at the same depth (coincident or nested geometry), keeping at " +
  "least one surface per bone region and per material, and lists the plan for " +
  "confirmation before anything is hidden. It uses only measured structure - vertex proximity, " +
  "bone-set containment, material rows and material content - and does not claim to know which layer " +
  "is clothing or body. " + COHERENT_TAGLINE + ".";

export const COHERENT_THRESHOLDS = Object.freeze({
  closeDistance: 1.5,
  closeFraction: 0.95,
  meanDistance: 0.8
});

// Nearest-vertex queries allowed per run. A character-scale model needs about a
// million; the cap only protects the UI from a pathological file.
export const MAX_VERTEX_VISITS = 20000000;

// Bone set of one decoded submesh. Valid skin slots are u32 indices into the
// flattened palette (multiples of 3); a rigid submesh has no skin and uses its
// whole palette instead. Empty when the file carries neither.
export function submeshJointSet(submesh, palettes) {
  const out = new Set();
  const palette = palettes?.[submesh?.paletteIndex] ?? [];
  const joints = submesh?.skin?.joints;
  if (joints?.length) {
    for (const slot of joints) {
      if (slot % 3) continue;
      const entry = palette[slot / 3];
      if (entry && Number.isSafeInteger(entry.joint)) out.add(entry.joint);
    }
  } else {
    for (const entry of palette) if (Number.isSafeInteger(entry?.joint)) out.add(entry.joint);
  }
  return out;
}

// Material content of one material index: the full G1M material record plus
// every parameter group bound to it. Texture slots are indices (G1M stores no
// texture content), so two materials with identical records are identical
// content even when their indices differ.
const materialCaches = new WeakMap();
export function materialSignature(model, materialIndex) {
  let cache = materialCaches.get(model);
  if (!cache) materialCaches.set(model, cache = new Map());
  if (cache.has(materialIndex)) return cache.get(materialIndex);
  const material = model?.materials?.[materialIndex] ?? null;
  const groups = (model?.materialBindings ?? []).filter(binding => binding.material === materialIndex).map(binding => binding.group);
  const params = groups.map(group => (model?.materialParams?.[group]?.params ?? []).map(param =>
    [param.name, param.typeTag, param.unknown08, Array.from(param.values ?? [], byte => byte.toString(16).padStart(2, "0")).join("")]));
  const signature = JSON.stringify({material, params});
  cache.set(materialIndex, signature);
  return signature;
}

// Keeper preference between two coincident surfaces: keep the one whose
// material content covers the other's (same-material), then the larger
// triangle count, then the lower source index. Deterministic.
export function preferKeeper(a, b) {
  const aInB = subset(a.materialSignatures, b.materialSignatures);
  const bInA = subset(b.materialSignatures, a.materialSignatures);
  if (aInB && !bInA) return b;
  if (bInA && !aInB) return a;
  if (a.triangles !== b.triangles) return a.triangles > b.triangles ? a : b;
  return a.source <= b.source ? a : b;
}

function sourceRecords(model) {
  const records = new Map();
  for (const mesh of model?.submeshes ?? []) {
    const source = mesh.sourceIndex ?? mesh.index;
    let record = records.get(source);
    if (!record) {
      record = {source, vertices: [], joints: new Set(), box: [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity],
        materials: new Set(), materialSignatures: new Set(), triangles: 0};
      records.set(source, record);
    }
    const positions = mesh.positions ?? [];
    for (let i = 0; i + 2 < positions.length; i += 3) {
      const x = positions[i], y = positions[i + 1], z = positions[i + 2];
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
      record.vertices.push(x, y, z);
      if (x < record.box[0]) record.box[0] = x;
      if (y < record.box[1]) record.box[1] = y;
      if (z < record.box[2]) record.box[2] = z;
      if (x > record.box[3]) record.box[3] = x;
      if (y > record.box[4]) record.box[4] = y;
      if (z > record.box[5]) record.box[5] = z;
    }
    for (const joint of submeshJointSet(mesh, model?.palettes)) record.joints.add(joint);
    const material = mesh.material ?? 0;
    record.materials.add(material);
    record.materialSignatures.add(materialSignature(model, material));
    record.triangles += Math.floor((mesh.indices?.length ?? 0) / 3);
  }
  for (const record of records.values()) record.count = record.vertices.length / 3;
  return records;
}

function boxesOverlap(a, b, margin) {
  return a[0] <= b[3] + margin && b[0] <= a[3] + margin &&
    a[1] <= b[4] + margin && b[1] <= a[4] + margin &&
    a[2] <= b[5] + margin && b[2] <= a[5] + margin;
}

// Uniform grid of vertex offsets. The flat array (row-major over the record's
// own bounding box) is the fast, exact path; a record whose box would need too
// many cells falls back to a sparse string-keyed map with the same semantics.
const MAX_GRID_CELLS = 4_000_000;
function gridOf(record, cell) {
  if (record.grid) return record.grid;
  const box = record.box;
  if (!record.count) return (record.grid = {empty: true});
  const min = [Math.floor(box[0] / cell), Math.floor(box[1] / cell), Math.floor(box[2] / cell)];
  const dims = [Math.floor(box[3] / cell) - min[0] + 1, Math.floor(box[4] / cell) - min[1] + 1,
    Math.floor(box[5] / cell) - min[2] + 1];
  const plane = dims[1] * dims[2], size = dims[0] * plane;
  if (size <= MAX_GRID_CELLS) {
    const cells = new Array(size);
    for (let i = 0; i < record.vertices.length; i += 3) {
      const at = (Math.floor(record.vertices[i] / cell) - min[0]) * plane +
        (Math.floor(record.vertices[i + 1] / cell) - min[1]) * dims[2] +
        (Math.floor(record.vertices[i + 2] / cell) - min[2]);
      (cells[at] ??= []).push(i);
    }
    record.grid = {cells, min, dims, plane};
  } else {
    const cells = new Map();
    for (let i = 0; i < record.vertices.length; i += 3) {
      const key = Math.floor(record.vertices[i] / cell) + "," +
        Math.floor(record.vertices[i + 1] / cell) + "," + Math.floor(record.vertices[i + 2] / cell);
      let list = cells.get(key);
      if (!list) cells.set(key, list = []);
      list.push(i);
    }
    record.grid = {sparse: cells};
  }
  return record.grid;
}

// Fraction of a's vertices with a b vertex within the radius, and the mean
// nearest distance over those vertices. Exact over every vertex of b.
function measure(a, b, cell) {
  const grid = gridOf(b, cell);
  if (grid.empty) return {closeFraction: 0, meanDistance: Infinity, total: a.count};
  let close = 0, sum = 0, total = 0;
  for (let i = 0; i < a.vertices.length; i += 3) {
    total++;
    const x = a.vertices[i], y = a.vertices[i + 1], z = a.vertices[i + 2];
    let best = Infinity;
    const visit = list => {
      for (const at of list) {
        const ex = x - b.vertices[at], ey = y - b.vertices[at + 1], ez = z - b.vertices[at + 2];
        const distance = ex * ex + ey * ey + ez * ez;
        if (distance < best) best = distance;
      }
    };
    if (grid.sparse) {
      const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        const list = grid.sparse.get((cx + dx) + "," + (cy + dy) + "," + (cz + dz));
        if (list) visit(list);
      }
    } else {
      const cx = Math.floor(x / cell) - grid.min[0], cy = Math.floor(y / cell) - grid.min[1],
        cz = Math.floor(z / cell) - grid.min[2];
      const {dims, plane} = grid;
      for (let dx = -1; dx <= 1; dx++) {
        const ix = cx + dx;
        if (ix < 0 || ix >= dims[0]) continue;
        for (let dy = -1; dy <= 1; dy++) {
          const iy = cy + dy;
          if (iy < 0 || iy >= dims[1]) continue;
          for (let dz = -1; dz <= 1; dz++) {
            const iz = cz + dz;
            if (iz < 0 || iz >= dims[2]) continue;
            const list = grid.cells[ix * plane + iy * dims[2] + iz];
            if (list) visit(list);
          }
        }
      }
    }
    if (best <= cell * cell) { close++; sum += Math.sqrt(best); }
  }
  return {closeFraction: total ? close / total : 0, meanDistance: close ? sum / close : Infinity, total};
}

function subset(a, b) {
  for (const value of a) if (!b.has(value)) return false;
  return true;
}

// rows: the inspector rows (meshGroupState in app.js), each with a key and the
// source indices it lists. Synthetic rows participate like any other row for
// the "never empty a row" guard.
// Baseline implementation (before the 2026-12-23 material-aware remediation):
// proximity only, both directions of every pair, keeper by mean distance. Kept
// exported so the old behaviour stays reachable for comparison and tests.
export function coherentPlanBaseline(model, rows = [], {budget = MAX_VERTEX_VISITS} = {}) {
  const closeDistance = COHERENT_THRESHOLDS.closeDistance;
  const records = sourceRecords(model);
  const sources = [...records.keys()].sort((a, b) => a - b);
  const rowsOfSource = new Map();
  const rowMembers = new Map();
  for (const row of rows ?? []) {
    if (!row) continue;
    let members = rowMembers.get(row.key);
    if (!members) rowMembers.set(row.key, members = new Set());
    for (const source of row.indices ?? []) {
      if (!records.has(source)) continue;
      members.add(source);
      let list = rowsOfSource.get(source);
      if (!list) rowsOfSource.set(source, list = []);
      if (!list.includes(row.key)) list.push(row.key);
    }
  }

  let work = 0, examinedPairs = 0, unexaminedPairs = 0;
  const candidates = [];
  for (let i = 0; i < sources.length; i++) for (let j = i + 1; j < sources.length; j++) {
    const a = records.get(sources[i]), b = records.get(sources[j]);
    if (!boxesOverlap(a.box, b.box, closeDistance)) continue;
    if (work + a.count + b.count > budget) { unexaminedPairs++; continue; }
    work += a.count + b.count;
    examinedPairs++;
    const ab = measure(a, b, closeDistance);
    if (ab.closeFraction >= COHERENT_THRESHOLDS.closeFraction && ab.meanDistance <= COHERENT_THRESHOLDS.meanDistance)
      candidates.push({source: a.source, keeper: b.source, closeFraction: ab.closeFraction, meanDistance: ab.meanDistance});
    const ba = measure(b, a, closeDistance);
    if (ba.closeFraction >= COHERENT_THRESHOLDS.closeFraction && ba.meanDistance <= COHERENT_THRESHOLDS.meanDistance)
      candidates.push({source: b.source, keeper: a.source, closeFraction: ba.closeFraction, meanDistance: ba.meanDistance});
  }
  candidates.sort((x, y) => x.meanDistance - y.meanDistance || y.closeFraction - x.closeFraction ||
    x.source - y.source || x.keeper - y.keeper);

  const visible = new Set(sources), hidden = new Set(), keepers = new Set(), applied = [];
  const jointCoverage = new Map();
  for (const source of sources) for (const joint of records.get(source).joints)
    jointCoverage.set(joint, (jointCoverage.get(joint) ?? 0) + 1);
  const rowVisible = new Map([...rowMembers].map(([key, members]) => [key, members.size]));
  const reasons = {region: 0, row: 0, keeper: 0};
  let skipped = 0;
  for (const candidate of candidates) {
    if (!visible.has(candidate.source)) continue;
    if (!visible.has(candidate.keeper) || keepers.has(candidate.source)) { reasons.keeper++; skipped++; continue; }
    const ownerRows = rowsOfSource.get(candidate.source) ?? [];
    if (ownerRows.some(key => (rowVisible.get(key) ?? 0) <= 1)) { reasons.row++; skipped++; continue; }
    // Region fail-safe: the kept surface must animate every bone region of the
    // hidden one, and every region must still have a visible surface.
    if (!subset(records.get(candidate.source).joints, records.get(candidate.keeper).joints)) {
      reasons.region++; skipped++; continue;
    }
    let safe = true;
    for (const joint of records.get(candidate.source).joints)
      if ((jointCoverage.get(joint) ?? 0) <= 1) { safe = false; break; }
    if (!safe) { reasons.region++; skipped++; continue; }
    visible.delete(candidate.source);
    hidden.add(candidate.source);
    keepers.add(candidate.keeper);
    applied.push(candidate);
    for (const joint of records.get(candidate.source).joints)
      jointCoverage.set(joint, jointCoverage.get(joint) - 1);
    for (const key of ownerRows) rowVisible.set(key, rowVisible.get(key) - 1);
  }

  return {
    hidden,
    applied,
    pairs: candidates,
    skipped,
    reasons,
    candidates: candidates.length,
    examinedPairs,
    unexaminedPairs,
    work,
    budget,
    sources: sources.length,
    rowsTotal: rowMembers.size,
    rowsKept: [...rowVisible.values()].filter(count => count > 0).length,
    thresholds: COHERENT_THRESHOLDS
  };
}

// Coarse region of a source inside the model, for the preview only. Bands are
// viewer-defined (not game data): <30% lower, <60% mid, <85% upper, else head.
export function regionLabel(box, modelBox) {
  const height = (modelBox?.[4] ?? 0) - (modelBox?.[1] ?? 0);
  const center = (box[1] + box[4]) / 2;
  const fraction = height > 0 ? (center - modelBox[1]) / height : 0;
  const band = fraction < 0.3 ? "lower" : fraction < 0.6 ? "mid" : fraction < 0.85 ? "upper" : "head";
  return band + " (" + Math.round(fraction * 100) + "%)";
}

// Material-aware plan (2026-12-23 remediation). Same proximity measurement as
// the baseline, but each pair yields one decision with a preferred keeper, and
// a hide is refused when the keeper does not carry the hidden surface's
// material content or when it would remove the last visible surface of a
// material. The bone and row fail-safes are unchanged.
export function coherentPlan(model, rows = [], {budget = MAX_VERTEX_VISITS} = {}) {
  const closeDistance = COHERENT_THRESHOLDS.closeDistance;
  const records = sourceRecords(model);
  const sources = [...records.keys()].sort((a, b) => a - b);
  const rowsOfSource = new Map();
  const rowMembers = new Map();
  for (const row of rows ?? []) {
    if (!row) continue;
    let members = rowMembers.get(row.key);
    if (!members) rowMembers.set(row.key, members = new Set());
    for (const source of row.indices ?? []) {
      if (!records.has(source)) continue;
      members.add(source);
      let list = rowsOfSource.get(source);
      if (!list) rowsOfSource.set(source, list = []);
      if (!list.includes(row.key)) list.push(row.key);
    }
  }

  let work = 0, examinedPairs = 0, unexaminedPairs = 0;
  const candidates = [];
  for (let i = 0; i < sources.length; i++) for (let j = i + 1; j < sources.length; j++) {
    const a = records.get(sources[i]), b = records.get(sources[j]);
    if (!boxesOverlap(a.box, b.box, closeDistance)) continue;
    if (work + a.count + b.count > budget) { unexaminedPairs++; continue; }
    work += a.count + b.count;
    examinedPairs++;
    const ab = measure(a, b, closeDistance), ba = measure(b, a, closeDistance);
    const abOk = ab.closeFraction >= COHERENT_THRESHOLDS.closeFraction && ab.meanDistance <= COHERENT_THRESHOLDS.meanDistance;
    const baOk = ba.closeFraction >= COHERENT_THRESHOLDS.closeFraction && ba.meanDistance <= COHERENT_THRESHOLDS.meanDistance;
    if (!abOk && !baOk) continue;
    let source, keeper, closeFraction, meanDistance;
    if (abOk && baOk) {
      keeper = preferKeeper(a, b);
      source = keeper === a ? b : a;
      const metric = keeper === a ? ba : ab;
      closeFraction = metric.closeFraction; meanDistance = metric.meanDistance;
    } else if (abOk) { source = a; keeper = b; closeFraction = ab.closeFraction; meanDistance = ab.meanDistance; }
    else { source = b; keeper = a; closeFraction = ba.closeFraction; meanDistance = ba.meanDistance; }
    candidates.push({source: source.source, keeper: keeper.source, closeFraction, meanDistance});
  }
  candidates.sort((x, y) => x.meanDistance - y.meanDistance || y.closeFraction - x.closeFraction ||
    x.source - y.source || x.keeper - y.keeper);

  const visible = new Set(sources), hidden = new Set(), keepers = new Set(), applied = [], refused = [];
  const jointCoverage = new Map();
  for (const source of sources) for (const joint of records.get(source).joints)
    jointCoverage.set(joint, (jointCoverage.get(joint) ?? 0) + 1);
  const materialVisible = new Map();
  for (const source of sources) for (const signature of records.get(source).materialSignatures)
    materialVisible.set(signature, (materialVisible.get(signature) ?? 0) + 1);
  const rowVisible = new Map([...rowMembers].map(([key, members]) => [key, members.size]));
  const reasons = {region: 0, row: 0, keeper: 0, material: 0};
  const modelBox = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const record of records.values()) for (let k = 0; k < 3; k++) {
    modelBox[k] = Math.min(modelBox[k], record.box[k]);
    modelBox[k + 3] = Math.max(modelBox[k + 3], record.box[k + 3]);
  }
  const decorate = entry => ({...entry,
    materials: [...records.get(entry.source).materials].sort((a, b) => a - b),
    keeperMaterials: [...records.get(entry.keeper).materials].sort((a, b) => a - b),
    region: regionLabel(records.get(entry.source).box, modelBox)});
  let skipped = 0;
  for (const candidate of candidates) {
    if (!visible.has(candidate.source)) continue;
    if (!visible.has(candidate.keeper) || keepers.has(candidate.source)) { reasons.keeper++; skipped++; continue; }
    const ownerRows = rowsOfSource.get(candidate.source) ?? [];
    if (ownerRows.some(key => (rowVisible.get(key) ?? 0) <= 1)) { reasons.row++; skipped++; continue; }
    if (!subset(records.get(candidate.source).joints, records.get(candidate.keeper).joints)) {
      reasons.region++; skipped++; continue;
    }
    let safe = true;
    for (const joint of records.get(candidate.source).joints)
      if ((jointCoverage.get(joint) ?? 0) <= 1) { safe = false; break; }
    if (!safe) { reasons.region++; skipped++; continue; }
    // Material guard: structural overlap alone never justifies hiding a surface
    // whose material content the keeper does not also carry, nor the last
    // visible surface of a material.
    let materialSafe = true;
    for (const signature of records.get(candidate.source).materialSignatures) {
      if (!records.get(candidate.keeper).materialSignatures.has(signature) || (materialVisible.get(signature) ?? 0) <= 1) {
        materialSafe = false; break;
      }
    }
    if (!materialSafe) { reasons.material++; refused.push({...decorate(candidate), reason: "material"}); skipped++; continue; }
    visible.delete(candidate.source);
    hidden.add(candidate.source);
    keepers.add(candidate.keeper);
    applied.push(decorate(candidate));
    for (const joint of records.get(candidate.source).joints)
      jointCoverage.set(joint, jointCoverage.get(joint) - 1);
    for (const signature of records.get(candidate.source).materialSignatures)
      materialVisible.set(signature, materialVisible.get(signature) - 1);
    for (const key of ownerRows) rowVisible.set(key, rowVisible.get(key) - 1);
  }

  return {
    hidden, applied, refused, pairs: candidates, skipped, reasons,
    candidates: candidates.length, examinedPairs, unexaminedPairs, work, budget,
    sources: sources.length, rowsTotal: rowMembers.size,
    rowsKept: [...rowVisible.values()].filter(count => count > 0).length,
    thresholds: COHERENT_THRESHOLDS
  };
}

// One-line result for the state bar. Always carries the heuristic label and the
// explicit "not a game-defined default" statement.
export function coherentSummary(plan) {
  const hidden = plan?.hidden?.size ?? 0;
  const total = plan?.sources ?? 0;
  let text = COHERENT_LABEL + ": " + (hidden
    ? "hid " + hidden + " of " + total + " submesh(es) as duplicates of a kept surface"
    : "no duplicated surfaces found; nothing hidden");
  text += " \u00b7 " + (plan?.skipped ?? 0) + " duplicate decision(s) not applied (fail-safe)";
  if (plan?.refused?.length) text += " \u00b7 " + plan.refused.length + " refused by the material guard";
  text += " \u00b7 " + (plan?.rowsKept ?? 0) + " of " + (plan?.rowsTotal ?? 0) + " group(s) still visible";
  if (plan?.unexaminedPairs) text += " \u00b7 " + plan.unexaminedPairs + " pair(s) not examined (work budget)";
  return text + ". " + COHERENT_TAGLINE + "; it makes no claim about which layer is clothing or body.";
}
