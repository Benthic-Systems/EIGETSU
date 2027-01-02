// SPDX-License-Identifier: GPL-3.0-only
// Detached CPU appearance ranges. The approved import and its transforms,
// charm, renderer, normal preview and Compare are never owned by this module.
import {APPROVED_SOURCE_PROFILES} from "./iori-approved-import.js";
import {validateIoriScene, IORI_SCENE_BUDGET} from "./iori-scene-groups.js";
import {check, digest, uint, LINK_LIMITS, LinkError, localSources} from "./iori-appearance-source.js";

const hash = h => typeof h === "string" && /^[0-9a-f]{64}$/.test(h);
const parts = new Map([["body",43], ["prop-a",1], ["prop-b",1], ["prop-c",4], ["prop-d",4]]);
const exact = (o, fields) => o && Object.getPrototypeOf(o) === Object.prototype &&
  Object.keys(o).length === fields.length && fields.every(k => Object.hasOwn(o, k));
const list = (a, max) => Array.isArray(a) && a.length > 0 && a.length <= max;
const keyOf = row => row.part + ":" + row.mesh;

// Canonical bytes: LE u32 vertex/index counts, then XYZ f32, triangle u32
// (zero-based within this record), then selected source UV f32 if supplied.
export function meshFingerprint({positions, indices, uvs = null}) {
  const count = positions.length/3;
  check(positions instanceof Float32Array && uint(count) && count >= 3 && count <= LINK_LIMITS.vertices &&
    (indices instanceof Uint32Array || indices instanceof Uint16Array) &&
    indices.length && !(indices.length % 3) && indices.length <= LINK_LIMITS.indices &&
    (uvs === null || (uvs instanceof Float32Array && uvs.length === 2*count)), "mesh-shape");
  const bytes = new Uint8Array(8 + 4*(positions.length + indices.length + (uvs?.length ?? 0)));
  const v = new DataView(bytes.buffer);
  v.setUint32(0, count, true);
  v.setUint32(4, indices.length, true);
  let offset = 8;
  for (const array of [positions, indices, uvs]) {
    if (!array) continue;
    for (const value of array) {
      if (array === indices) {
        check(value < count, "index-range");
        v.setUint32(offset, value, true);
      } else {
        check(Number.isFinite(value), "nonfinite");
        v.setFloat32(offset, value, true);
      }
      offset += 4;
    }
  }
  return digest(bytes);
}

function validateMap(map, ctx) {
  const profile = APPROVED_SOURCE_PROFILES.find(p => p.version === ctx.version);
  check(profile && exact(map, ["schema","version","meshes","transforms","poseId","models","ranges"]) &&
    map.schema === "iori-appearance/1" && map.version === profile.version &&
    map.meshes === profile.meshes && map.transforms === profile.transforms &&
    map.poseId === ctx.scene.poseId, "profile-or-pose");
  check(list(map.models, LINK_LIMITS.models) && list(map.ranges, LINK_LIMITS.meshes));
  const modelIds = new Set(), textures = new Map();
  for (const model of map.models) {
    check(exact(model, ["fileId","sha256","table","textures"]) && uint(model.fileId) &&
      !modelIds.has(model.fileId) && hash(model.sha256) && list(model.textures, LINK_LIMITS.slots) &&
      exact(model.table, ["fileId","sha256"]) && uint(model.table.fileId) && hash(model.table.sha256));
    modelIds.add(model.fileId);
    for (const t of model.textures) {
      check(exact(t, ["fileId","sha256"]) && uint(t.fileId) && hash(t.sha256) &&
        (!textures.has(t.fileId) || textures.get(t.fileId) === t.sha256));
      textures.set(t.fileId, t.sha256);
      check(textures.size <= LINK_LIMITS.textures, "texture-limit");
    }
  }
  let totalVertices = 0, totalIndices = 0;
  const ids = new Set();
  for (const r of map.ranges) {
    check(exact(r, ["part","mesh","firstVertex","vertices","firstIndex","indices","posedHash","choices"]) &&
      parts.has(r.part) && uint(r.mesh) && r.mesh < parts.get(r.part) && !ids.has(keyOf(r)) &&
      uint(r.firstVertex) && uint(r.vertices) && r.vertices >= 3 && uint(r.firstIndex) && !(r.firstIndex%3) &&
      uint(r.indices) && r.indices >= 3 && !(r.indices%3) && hash(r.posedHash) && list(r.choices, 8));
    ids.add(keyOf(r));
    check((totalVertices += r.vertices) <= LINK_LIMITS.vertices &&
      (totalIndices += r.indices) <= LINK_LIMITS.indices, "map-limit");
    for (const c of r.choices) {
      const fields = ["model","submesh","sourceIndex","material","uvSet","stage","type","texture","entry","slice"];
      check(exact(c, [...fields,"sourceHash","sourceByVertex"]) && fields.every(k => uint(c[k])) &&
        c.uvSet <= 1 && hash(c.sourceHash) && modelIds.has(c.model) &&
        map.models.find(p => p.fileId === c.model).textures.some(t => t.fileId === c.texture) &&
        Array.isArray(c.sourceByVertex) && c.sourceByVertex.length === r.vertices);
    }
  }
  return ids;
}

// The importer concatenates reviewed meshes, offsetting indices within a part.
// Require closed, aligned ranges. Unlisted gaps keep the original draw state.
async function posedRanges(map, scene, live) {
  check(scene.kind === "approved-iori-scene/1" && Array.isArray(scene.parts) && scene.parts.length === 6,
    "invalid-scene");
  let bytes = 0;
  for (const {geometry:g} of scene.parts) {
    bytes += g.positions.byteLength + g.indices.byteLength + g.uvs.byteLength + g.normals.byteLength;
    check(bytes <= IORI_SCENE_BUDGET, "scene-limit");
  }
  check(validateIoriScene(scene).ok, "invalid-scene");
  const triangles = new Map();
  for (const [id] of parts) {
    const part = scene.parts.find(p => p.id === id);
    check(part?.kind === (id === "body" ? "approved-body" : "approved-prop"), "invalid-part");
    const {positions, indices} = part.geometry;
    const ranges = map.ranges.filter(r => r.part === id).sort((a,b) => a.mesh-b.mesh);
    const owner = new Uint8Array(positions.length/3);
    let vertexEnd = 0, indexEnd = 0, index = 0;
    for (const r of ranges) {
      if (part.meshRanges) {
        const original = part.meshRanges[r.mesh];
        check(original && ["firstIndex","indices","firstVertex","vertices"].every(k => original[k] === r[k]),
          "import-range");
      }
      check(r.firstVertex >= vertexEnd && r.firstIndex >= indexEnd, "overlap");
      vertexEnd = r.firstVertex+r.vertices;
      indexEnd = r.firstIndex+r.indices;
      check(vertexEnd <= owner.length && indexEnd <= indices.length, "range");
      owner.fill(++index, r.firstVertex, vertexEnd);
    }
    let cursor = 0;
    for (const [i, r] of ranges.entries()) {
      const local = new Uint32Array(r.indices);
      for (; cursor < r.firstIndex; cursor++) check(!owner[indices[cursor]], "cross-range");
      for (let k = 0; k < r.indices; k++, cursor++) {
        check(owner[indices[cursor]] === i+1, "cross-range");
        local[k] = indices[cursor]-r.firstVertex;
      }
      const xyz = positions.subarray(r.firstVertex*3, (r.firstVertex+r.vertices)*3);
      check(await meshFingerprint({positions:xyz, indices:local}) === r.posedHash, "posed-hash");
      live();
      triangles.set(r, local);
    }
    for (; cursor < indices.length; cursor++) check(!owner[indices[cursor]], "cross-range");
  }
  return triangles;
}

async function verifiedUV(source, c, local, reserve) {
  check(source && source.sourceIndex === c.sourceIndex && source.material === c.material &&
    source.meshType !== 1, "source-identity");
  const {positions, indices} = source, map = c.sourceByVertex;
  check(positions.length === map.length*3 && indices.length === local.length, "counts");
  const uvs = c.uvSet ? source.uvs1 : source.uvs;
  check((c.uvSet ? source.hasUV1 : source.hasUV) === true && uvs instanceof Float32Array, "missing-uv");
  check(await meshFingerprint({positions, indices, uvs}) === c.sourceHash, "source-hash");
  // Never derive correspondence from counts, spatial proximity or index order.
  // Pinned exporter provenance must give a bijection even for seam vertices.
  const seen = new Uint8Array(map.length);
  for (const j of map) {
    check(uint(j) && j < map.length && !seen[j], "correspondence");
    seen[j] = 1;
  }
  for (let i = 0; i < local.length; i++) check(map[local[i]] === indices[i], "topology");
  reserve(uvs.byteLength);
  const out = new Float32Array(uvs.length);
  for (let i = 0; i < map.length; i++) {
    out[2*i] = uvs[2*map[i]];
    out[2*i+1] = uvs[2*map[i]+1];
  }
  return out;
}

function snapshot(request) {
  const {review, reviewedSha256, overrides = []} = request;
  check(review instanceof Uint8Array && review.length && review.length <= LINK_LIMITS.review &&
    hash(reviewedSha256), "review-limit-or-pin");
  const bytes = new Uint8Array(review);
  check(Array.isArray(overrides) && overrides.length <= LINK_LIMITS.meshes);
  const selected = new Map();
  for (const o of overrides) {
    check(exact(o, ["part","mesh","choice","visible"]) && parts.has(o.part) && uint(o.mesh) &&
      (o.choice === null || o.choice === "auto" || uint(o.choice)) && typeof o.visible === "boolean" && !selected.has(keyOf(o)));
    selected.set(keyOf(o), {choice:o.choice, visible:o.visible});
  }
  return {bytes, reviewedSha256, selected};
}

// Check a local review before requesting even an object index. Expose only
// bounded selector metadata, never the vertex maps or arbitrary labels.
export async function inspectStudioReview(ctx, request, live) {
  const {bytes, reviewedSha256} = snapshot(request);
  check(await digest(bytes) === reviewedSha256, "unreviewed-map");
  live();
  const map = JSON.parse(new TextDecoder("utf-8", {fatal:true}).decode(bytes));
  validateMap(map, ctx);
  check(ctx.scene.parts.every(p => Array.isArray(p.meshRanges)), "import-range");
  await posedRanges(map, ctx.scene, live);
  return map.ranges.map(({part, mesh, choices}) => ({part, mesh,
    choices:choices.map(({model, submesh, material, texture, entry, slice, type, stage}) =>
      ({model, submesh, material, texture, entry, slice, type, stage}))}));
}

async function plan(ctx, {bytes, reviewedSha256, selected}, readEntry, live, signal, budget) {
  check(await digest(bytes) === reviewedSha256, "unreviewed-map");
  live();
  const map = JSON.parse(new TextDecoder("utf-8", {fatal:true}).decode(bytes));
  const ids = validateMap(map, ctx);
  for (const id of selected.keys()) check(ids.has(id), "unknown-override");
  const triangles = await posedRanges(map, ctx.scene, live);
  check(budget > 0, "appearance-combined-limit");
  const source = localSources(ctx, map.models, readEntry, live, signal, budget);
  const ranges = [], byModel = new Map();
  for (const r of map.ranges) {
    const selection = selected.get(keyOf(r));
    const manual = selection?.choice === "auto" ? undefined : selection;
    const range = {part:r.part, mesh:r.mesh, firstVertex:r.firstVertex, vertices:r.vertices,
      firstIndex:r.firstIndex, indices:r.indices, visible:selection?.visible ?? true, posedHash:r.posedHash};
    ranges.push(range);
    if (manual?.choice === null || (!manual && r.choices.length > 1)) {
      range.status = manual ? "unlinked" : "ambiguous";
      continue;
    }
    const c = r.choices[manual?.choice ?? 0];
    check(c, "unknown-choice");
    if (!byModel.has(c.model)) byModel.set(c.model, []);
    byModel.get(c.model).push({c, range, manual:!!manual, local:triangles.get(r)});
  }
  for (const [id, rows] of byModel) {
    const pin = map.models.find(m => m.fileId === id);
    const model = await source.geometry(pin);
    const meshes = new Map();
    for (const mesh of model.submeshes) {
      check(!meshes.has(mesh.index), "duplicate-submesh");
      meshes.set(mesh.index, mesh);
    }
    for (const {range, c, local} of rows) {
      range.uvs = await verifiedUV(meshes.get(c.submesh), c, local, source.reserve);
      live();
    }
    const bind = await source.materials(pin, model);
    live();
    for (const {range, c, manual} of rows) {
      const {model, submesh, sourceIndex, sourceHash, material, uvSet, texture} = c;
      range.binding = {model, submesh, sourceIndex, sourceHash, material, uvSet, texture,
        modelSha256:pin.sha256, ...bind(c, manual)};
      range.status = manual ? "manual" : "linked";
    }
  }
  const linked = ranges.filter(r => r.binding).length;
  check(linked || ranges.every(r => r.status === "unlinked"), "no-unambiguous-links");
  return {poseId:map.poseId, version:map.version, reviewedSha256, ranges, linked,
    bytes:source.bytes(), fallback:"unchanged", evidence:"Pinned local map bytes and verified correspondence. Viewer preview only; no game fidelity claim."};
}

function currentScope(current) {
  const c = current(), folder = c?.folder;
  check(c?.autoLinkEnabled === true && folder?.connected === true && folder.finished === true &&
    folder.complete === true && c.indexComplete === true &&
    !folder.indexing && uint(c.folderGeneration) && uint(c.modelGeneration) && c.scene, "unavailable");
  return {scene:c.scene, version:c.version, poseId:c.scene.poseId, folder, objects:c.objects,
    folderGeneration:c.folderGeneration, modelGeneration:c.modelGeneration};
}

const failure = reason => ({ok:false, reason});
function release(handle) {
  try { handle?.dispose(); } catch { /* A failed cleanup cannot undo a committed swap. */ }
}

// One active handle, one invisible stage, one latest queued request. The host
// draws only session.active. It must dispose partial allocations if stage throws.
// No asynchronous presentation step can expose a stale candidate.
export function createIoriAppearance({current, readEntry, stage = value => ({value, dispose(){}})}) {
  check([current, readEntry, stage].every(f => typeof f === "function"), "invalid-host");
  let active = null, activeBytes = 0, running = null, pending = null, closed = false;
  function valid(scope) {
    try {
      const now = currentScope(current);
      return Object.keys(scope).every(k => scope[k] === now[k]);
    } catch { return false; }
  }
  function clear() {
    const old = active;
    active = null;
    activeBytes = 0;
    release(old?.handle);
  }
  function cancel() {
    pending?.resolve(failure("cancelled"));
    pending = null;
    running?.abort();
  }
  async function drain() {
    while (pending) {
      const job = pending;
      pending = null;
      const controller = running = new AbortController();
      const abort = () => controller.abort();
      const live = () => {
        check(!closed && !controller.signal.aborted && !job.signal?.aborted, "cancelled");
        check(valid(job.scope), "stale");
      };
      let handle;
      try {
        job.signal?.addEventListener("abort", abort, {once:true});
        live();
        // Retained-view accounting: a staged plan may reserve only the budget
        // remaining beside the active view's committed reservation bytes.
        const candidate = await plan(job.scope, job.request, readEntry, live, controller.signal,
          LINK_LIMITS.appearance - activeBytes);
        live();
        handle = await stage(candidate, controller.signal);
        live();
        check(handle?.value != null && typeof handle.dispose === "function", "invalid-stage");
        const old = active;
        active = {scope:job.scope, handle};
        activeBytes = candidate.bytes;
        handle = null;
        release(old?.handle);
        job.resolve({ok:true, linked:candidate.linked, bytes:candidate.bytes});
      } catch (error) {
        release(handle);
        if (active && !valid(active.scope)) clear();
        job.resolve(failure(controller.signal.aborted ? "cancelled" :
          error instanceof LinkError ? error.message : "local-load-or-stage-failed"));
      } finally {
        job.signal?.removeEventListener("abort", abort);
        running = null;
      }
    }
  }
  return {
    get active() {
      if (active && !valid(active.scope)) clear();
      return active?.handle.value ?? null;
    },
    replace(request, signal) {
      if (closed || signal?.aborted) return Promise.resolve(failure("cancelled"));
      let scope;
      try { scope = currentScope(current); }
      catch { cancel(); clear(); return Promise.resolve(failure("unavailable")); }
      if (active && !valid(active.scope)) clear();
      cancel();
      let frozen;
      try { frozen = snapshot(request); }
      catch (e) { return Promise.resolve(failure(e instanceof LinkError ? e.message : "invalid-map")); }
      return new Promise(resolve => {
        pending = {request:frozen, signal, scope, resolve};
        if (!running) void drain();
      });
    },
    cancel,
    unlink() { cancel(); clear(); },
    close() { closed = true; cancel(); clear(); }
  };
}
