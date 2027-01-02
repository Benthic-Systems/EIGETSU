// SPDX-License-Identifier: GPL-3.0-only
// Internal adapter for the viewer's already-authorized, indexed local folder.
// Only the host knows how to read an entry. No path or File comes from a map.
import {AUTOLINK_LIMITS, CHAIN, normalizeFileId, resolveModelTextures} from "./autolink.js";
import {parseG1M, estimateG1MPreviewBytes, parseKTID, parseG1T, decodeTexture} from "./formats.js";
import {stageAssignments} from "./materials.js";
import {roleFromUsage, APPROXIMATION_LABEL, UNKNOWN_ENGINE_STATE} from "./sampler-policy.js";

const MiB = 1024 * 1024;
export const LINK_LIMITS = Object.freeze({
  review: 4*MiB, models: 11, slots: 256, textures: 96, entries: 1_000_000, stages: 4096,
  file: 48*MiB, input: 128*MiB, parsedModels: 64*MiB, appearance: 96*MiB,
  vertices: 500_000, indices: 3_000_000, pixels: 4096*4096, meshes: 53
});

export class LinkError extends Error {}
export function check(valid, code = "invalid-map") {
  if (!valid) throw new LinkError(code);
}
export const uint = n => Number.isSafeInteger(n) && n >= 0 && n <= 0xffffffff;
export const digest = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
  n => n.toString(16).padStart(2, "0")).join("");

function only(values) {
  check(values?.length === 1, "missing-or-ambiguous-chain");
  return values[0];
}

// The viewer resolver intentionally tolerates multiple paths and first-wins
// choices. Restrict Studio to a single complete path before using its ordering.
async function strictChain(model, objects, read, lookup, live) {
  check(objects?.truncated === false && objects.skipped === 0 &&
    objects.objectsByHash instanceof Map && objects.objectsByHash.size <= AUTOLINK_LIMITS.maxObjects,
    "incomplete-index");
  const index = objects.objectsByHash, candidates = [];
  let inspected = 0, values = 0;
  for (const list of index.values()) {
    check((inspected += list.length) <= AUTOLINK_LIMITS.maxObjects, "index-limit");
    for (const row of list) {
      const ids = row.props.get(CHAIN.modelData);
      if (!ids) continue;
      check((values += ids.length) <= AUTOLINK_LIMITS.maxRecords, "index-limit");
      if (ids.includes(model.fileId)) candidates.push(row);
    }
  }
  const root = only(candidates);
  check(root.type === CHAIN.typeModel && only(root.props.get(CHAIN.modelData)) === model.fileId,
    "ambiguous-model");
  const state = only(index.get(only(root.props.get(CHAIN.texturesState))));
  check(state.type === CHAIN.typeTextures, "unknown-state");
  const tableId = only(state.props.get(CHAIN.bindTable));
  check(tableId === model.table.fileId, "stale-table");
  const table = parseKTID(await read("ktid", tableId, model.table.sha256));
  live();
  const slots = new Set();
  for (const {slot, object} of table.records) {
    check(!slots.has(slot), "duplicate-slot");
    slots.add(slot);
    const texture = only(index.get(object));
    check(texture.type === CHAIN.typeTextureStatic, "unknown-texture");
    lookup("g1t", only(texture.props.get(CHAIN.texContext)));
  }
  const result = await resolveModelTextures({
    g1mFileId: model.fileId, objects, ktid: id => id === tableId ? table : null,
    g1t: id => !!lookup("g1t", id), limits: {maxTables:1, maxG1T:LINK_LIMITS.slots}
  });
  live();
  check(!result.truncated && !result.missing.length &&
    result.g1tIds.length === model.textures.length &&
    result.g1tIds.every((id, i) => id === model.textures[i].fileId), "stale-texture-chain");
}

export function localSources({folder, objects}, models, readEntry, live, signal, budget = LINK_LIMITS.appearance) {
  function authorized() {
    live();
    check(!signal.aborted && folder.connected === true && folder.finished === true &&
      folder.complete === true && !folder.indexing, "unavailable");
  }
  authorized();
  const assets = new Map(), images = new Map(), containers = new Map();
  check(Array.isArray(folder.entries) && Array.isArray(folder.databases) &&
    folder.entries.length + folder.databases.length <= LINK_LIMITS.entries, "folder-limit");
  const wanted = new Set();
  for (const model of models) {
    wanted.add("g1m:" + model.fileId);
    wanted.add("ktid:" + model.table.fileId);
    for (const t of model.textures) wanted.add("g1t:" + t.fileId);
  }
  for (const list of [folder.entries, folder.databases]) {
    for (const entry of list) {
      if (!["ktid","g1t","g1m"].includes(entry.ext)) continue;
      const id = normalizeFileId(entry.fileId);
      if (id === null) continue;
      const key = entry.ext + ":" + id;
      if (wanted.has(key)) assets.set(key, assets.has(key) ? null : entry);
    }
  }
  function lookup(ext, id) {
    check(uint(id), "invalid-id");
    const entry = assets.get(ext + ":" + id);
    check(entry, entry === null ? "duplicate-asset" : "missing-asset");
    return entry;
  }
  let input = 0, retained = 0, parsed = 0, textureEntries = 0;
  // The host passes the budget remaining beside any retained view, so active
  // plus staged reservations never exceed the appearance limit at any instant.
  function reserve(n) {
    const next = retained + n;
    check(Number.isSafeInteger(next) && next <= budget,
      budget < LINK_LIMITS.appearance ? "appearance-combined-limit" : "appearance-limit");
    retained = next;
  }
  async function read(ext, id, hash) {
    authorized();
    const entry = lookup(ext, id);
    const raw = entry.file ? entry.file.size : entry.descriptor?.raw;
    const packed = entry.file ? raw : entry.descriptor?.packed;
    const cap = ext === "ktid" ? LINK_LIMITS.slots*8 : LINK_LIMITS.file;
    check(uint(raw) && raw && raw <= cap && uint(packed) && packed && packed <= LINK_LIMITS.file &&
      (input += Math.max(raw, packed)) <= LINK_LIMITS.input, "input-limit");
    const bytes = await readEntry(entry, signal);
    live();
    check(bytes instanceof Uint8Array && bytes.length === raw && bytes.buffer instanceof ArrayBuffer,
      "invalid-local-read");
    // Own the bytes across asynchronous digests, including Buffer subviews.
    const copy = new Uint8Array(bytes);
    check(await digest(copy) === hash, "asset-hash");
    live();
    return copy;
  }
  async function geometry(pin) {
    const data = parseG1M(await read("g1m", pin.fileId, pin.sha256));
    live();
    check((parsed += estimateG1MPreviewBytes(data)) <= LINK_LIMITS.parsedModels &&
      data.textureStages?.length <= LINK_LIMITS.stages, "model-limit");
    return data;
  }
  async function materials(pin, data) {
    await strictChain(pin, objects, read, lookup, live);
    const textureItems = [];
    for (const t of pin.textures) {
      // A repeated file occupies another stage slot but needs only one read.
      if (!containers.has(t.fileId)) {
        check(containers.size < LINK_LIMITS.textures, "texture-limit");
        containers.set(t.fileId, parseG1T(await read("g1t", t.fileId, t.sha256)));
        live();
      }
      const container = containers.get(t.fileId);
      check(container.textures.length && (textureEntries += container.textures.length) <= LINK_LIMITS.stages,
        "texture-entry-limit");
      textureItems.push({id:textureItems.length, data:container});
    }
    const rows = stageAssignments({textureStages:data.textureStages, materialCount:data.materialCount, textureItems});
    return (choice, manual) => {
      const row = rows[choice.stage];
      check(row?.status === "assigned" && row.material === choice.material &&
        row.stage.type === choice.type && pin.textures[row.entry.itemId].fileId === choice.texture &&
        row.entry.index === choice.entry, "unresolved-stage");
      if (!manual) {
        check(row.stage.type === 1 &&
          rows.filter(r => r.material === row.material && r.stage.type === 1).length === 1,
          "manual-stage-required");
      }
      const {texture} = row.entry;
      check(choice.slice < texture.slices, "invalid-slice");
      const item = textureItems[row.entry.itemId];
      const {sha256} = pin.textures[row.entry.itemId];
      const key = [sha256, choice.entry, choice.slice].join(":");
      if (!images.has(key)) {
        const pixels = texture.width*texture.height;
        check(pixels <= LINK_LIMITS.pixels && images.size < LINK_LIMITS.textures, "image-limit");
        reserve(Math.max(pixels*4, texture.length));
        const image = decodeTexture(item.data, choice.entry, choice.slice);
        // BC7 is a view into the whole container. Retain only the selected bytes.
        if (image.compressed) image.compressed = new Uint8Array(image.compressed);
        images.set(key, image);
      }
      return {
        containerOrdinal:row.entry.itemId, sha256, entry:choice.entry, slice:choice.slice, image:images.get(key),
        stageOrdinal:choice.stage, stage:{...row.stage}, label:row.label, confidence:row.confidence, role:roleFromUsage(row.stage.type),
        sampler:APPROXIMATION_LABEL, engineState:UNKNOWN_ENGINE_STATE
      };
    };
  }
  return {geometry, materials, reserve, bytes:() => retained};
}
