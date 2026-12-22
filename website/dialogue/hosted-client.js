/* Hosted dialogue client for the EIGETSU Dialogue Viewer.
   Fetches a versioned, language-independent dataset from the read-only
   EIGETSU-DATA API and maps it onto the viewer's existing line model.

   Security and privacy:
   - only anonymous GET requests (credentials: "omit"), never a token;
   - the API base must be http(s) and may not contain user info;
   - shard bytes are verified against the manifest SHA-256 when the browser
     exposes SubtleCrypto;
   - nothing from the user's device is ever sent. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DialogueHosted = api;
})(globalThis, function () {
  "use strict";

  const SCHEMA = "eigetsu-dialogue/1";
  const VIEWER_LANGUAGES = ["ja", "en", "ko", "zh-Hans", "zh-Hant"];
  const STATUSES = ["verified", "strongly-supported", "hypothesis", "unknown"];
  const ASSOCIATION_KINDS = ["chapter", "speaker", "scene"];
  const EXT_NAMESPACE = /^[a-z][a-z0-9-]*\/[a-z0-9._-]+$/;
  const LANGUAGE_TAG = /^[a-z]{2,3}(-[A-Za-z0-9]{1,8})*$/;
  const VERSION = /^[0-9A-Za-z][0-9A-Za-z._-]{0,63}$/;
  const SHA256 = /^[0-9a-f]{64}$/;
  const SHARD_NAME = /^[0-9]{4}\.jsonl$/;
  const MAX_SHARDS = 64;
  const MAX_LINES = 500000;
  const MAX_SHARD_BYTES = 8 * 1024 * 1024;

  function isObject(value) {
    return !!value && typeof value === "object" && !Array.isArray(value);
  }

  function parseBaseUrl(value) {
    const raw = String(value || "").trim();
    if (!raw) throw new Error("Enter the address of the hosted dialogue API.");
    let url;
    try { url = new URL(raw); } catch { throw new Error("That is not a valid API address."); }
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("The API address must use http or https.");
    if (url.username || url.password) throw new Error("The API address must not contain credentials.");
    const path = url.pathname.replace(/\/+$/, "");
    return url.origin + path;
  }

  function validateManifest(value) {
    if (!isObject(value)) throw new Error("The hosted manifest is not an object.");
    if (value.schema !== SCHEMA) throw new Error("Unsupported hosted dataset schema: " + value.schema);
    if (typeof value.version !== "string" || !VERSION.test(value.version)) throw new Error("The hosted manifest version is invalid.");
    if (typeof value.dataset !== "string" || !value.dataset) throw new Error("The hosted manifest has no dataset name.");
    if (!Array.isArray(value.languages) || !value.languages.length) throw new Error("The hosted manifest has no languages.");
    const languages = value.languages.map((tag, index) => {
      if (typeof tag !== "string" || !LANGUAGE_TAG.test(tag)) throw new Error("The hosted manifest language " + index + " is invalid.");
      return tag;
    });
    if (new Set(languages).size !== languages.length) throw new Error("The hosted manifest repeats a language.");
    if (value.languageLabels !== undefined) {
      if (!isObject(value.languageLabels)) throw new Error("The hosted manifest language labels are invalid.");
      for (const tag of Object.keys(value.languageLabels)) {
        if (!languages.includes(tag)) throw new Error("The hosted manifest labels an undeclared language: " + tag);
      }
    }
    if (!Array.isArray(value.shards) || !value.shards.length) throw new Error("The hosted manifest has no shards.");
    if (value.shards.length > MAX_SHARDS) throw new Error("The hosted manifest has too many shards.");
    const names = new Set();
    const shards = value.shards.map((shard, index) => {
      if (!isObject(shard)) throw new Error("Hosted shard " + index + " is not an object.");
      if (typeof shard.name !== "string" || !SHARD_NAME.test(shard.name)) throw new Error("Hosted shard " + index + " has an invalid name.");
      if (names.has(shard.name)) throw new Error("Hosted shard " + index + " is listed twice.");
      names.add(shard.name);
      if (shard.path !== "shards/" + shard.name) throw new Error("Hosted shard " + index + " has an unexpected path.");
      if (typeof shard.sha256 !== "string" || !SHA256.test(shard.sha256)) throw new Error("Hosted shard " + index + " has an invalid hash.");
      if (!Number.isSafeInteger(shard.bytes) || shard.bytes < 1 || shard.bytes > MAX_SHARD_BYTES) throw new Error("Hosted shard " + index + " has an invalid size.");
      if (!Number.isSafeInteger(shard.lines) || shard.lines < 1) throw new Error("Hosted shard " + index + " has an invalid line count.");
      if (!Number.isSafeInteger(shard.firstGroup) || shard.firstGroup < 0) throw new Error("Hosted shard " + index + " has an invalid first group.");
      if (!Number.isSafeInteger(shard.lastGroup) || shard.lastGroup < shard.firstGroup) throw new Error("Hosted shard " + index + " has an invalid last group.");
      return {
        name: shard.name, path: shard.path, bytes: shard.bytes, sha256: shard.sha256, lines: shard.lines,
        firstGroup: shard.firstGroup, lastGroup: shard.lastGroup
      };
    });
    // Shards are group-bounded and are read in manifest order, so a range
    // selection is only sound when the bounds are ordered and disjoint.
    for (let index = 1; index < shards.length; index++) {
      if (shards[index].firstGroup <= shards[index - 1].lastGroup) {
        throw new Error("Hosted shards must be ordered by group and must not overlap.");
      }
    }
    const containers = [];
    if (value.containers !== undefined) {
      if (!Array.isArray(value.containers)) throw new Error("The hosted manifest containers must be an array.");
      for (const container of value.containers) {
        if (!isObject(container) || typeof container.id !== "string" || !container.id || container.id.length > 200 ||
            /[\/\\]/.test(container.id) || container.id === "." || container.id === "..") {
          throw new Error("The hosted manifest has an invalid container identity.");
        }
        if (!Number.isSafeInteger(container.bytes) || container.bytes < 1) throw new Error("The hosted manifest has an invalid container size.");
        containers.push({ id: container.id, bytes: container.bytes, lines: Number.isSafeInteger(container.lines) ? container.lines : null });
      }
    }
    const mappings = [];
    if (value.mappings !== undefined) {
      if (!Array.isArray(value.mappings)) throw new Error("The hosted manifest mappings must be an array.");
      for (const mapping of value.mappings) {
        if (!isObject(mapping) || typeof mapping.kind !== "string" || !mapping.kind) throw new Error("The hosted manifest has an invalid mapping.");
        if (typeof mapping.path !== "string" || !/^mappings\/[a-z0-9-]+\.json$/.test(mapping.path)) throw new Error("The hosted manifest has an invalid mapping path.");
        if (typeof mapping.sha256 !== "string" || !SHA256.test(mapping.sha256)) throw new Error("The hosted manifest has an invalid mapping hash.");
        if (!Number.isSafeInteger(mapping.bytes) || mapping.bytes < 1 || mapping.bytes > MAX_SHARD_BYTES) throw new Error("The hosted manifest has an invalid mapping size.");
        mappings.push({ kind: mapping.kind, path: mapping.path, sha256: mapping.sha256, bytes: mapping.bytes });
      }
    }
    if (value.ext !== undefined) assertExt(value.ext, "The hosted manifest ext");
    const total = shards.reduce((sum, shard) => sum + shard.lines, 0);
    if (total > MAX_LINES) throw new Error("The hosted dataset has more lines than this viewer supports.");
    if (value.counts && Number.isSafeInteger(value.counts.lines) && value.counts.lines !== total) {
      throw new Error("The hosted manifest line count does not match its shards.");
    }
    let source = null;
    if (value.source !== undefined) {
      if (!isObject(value.source) || typeof value.source.kind !== "string") throw new Error("The hosted manifest source is invalid.");
      source = {
        kind: value.source.kind,
        product: typeof value.source.product === "string" ? value.source.product : "",
        note: typeof value.source.note === "string" ? value.source.note : null
      };
    }
    return {
      schema: SCHEMA, dataset: value.dataset, version: value.version, languages, shards, containers, mappings, source,
      generated: typeof value.generated === "string" ? value.generated : null,
      counts: { lines: total, shards: shards.length }
    };
  }

  // Namespaced forward-compatible metadata: accepted, bounded and ignored by
  // this viewer. Unknown namespaces never break a v1 reader.
  function assertExt(value, where) {
    if (!isObject(value) || !Object.keys(value).length) throw new Error(where + " must be a non-empty object.");
    for (const key of Object.keys(value)) {
      if (!EXT_NAMESPACE.test(key)) throw new Error(where + " has an invalid namespace: " + key);
    }
    if (new TextEncoder().encode(JSON.stringify(value)).length > 16384) throw new Error(where + " is too large.");
    return value;
  }

  function validateAssociation(value, where) {
    if (!isObject(value)) throw new Error(where + " is not an object.");
    if (!STATUSES.includes(value.status)) throw new Error(where + " has an invalid status.");
    const result = { status: value.status };
    if (value.id !== undefined) {
      if (typeof value.id !== "string" || !value.id) throw new Error(where + " has an invalid id.");
      result.id = value.id;
    }
    if (value.label !== undefined && value.label !== null) {
      if (typeof value.label !== "string") throw new Error(where + " has an invalid label.");
      result.label = value.label;
    }
    if (!result.id && !result.label) throw new Error(where + " needs an id or a label.");
    return result;
  }

  function validateRecord(value, languages, where) {
    if (!isObject(value)) throw new Error(where + " is not an object.");
    for (const key of Object.keys(value)) {
      if (!["id", "group", "line", "event", "text", "meta", "ext"].includes(key)) throw new Error(where + " has an unsupported field: " + key);
    }
    if (typeof value.id !== "string" || !value.id || value.id.length > 200) throw new Error(where + " has an invalid id.");
    if (!Number.isSafeInteger(value.group) || value.group < 0) throw new Error(where + " has an invalid group.");
    if (!Number.isSafeInteger(value.line) || value.line < 0) throw new Error(where + " has an invalid line.");
    if (value.event !== null && value.event !== undefined && typeof value.event !== "string") throw new Error(where + " has an invalid event.");
    if (!isObject(value.text) || !Object.keys(value.text).length) throw new Error(where + " has no text.");
    for (const [tag, text] of Object.entries(value.text)) {
      if (!languages.includes(tag)) throw new Error(where + " uses an undeclared language: " + tag);
      if (typeof text !== "string") throw new Error(where + " has non-text " + tag + ".");
    }
    if (!Object.values(value.text).some(text => text.trim())) throw new Error(where + " has no non-empty text.");
    const record = { id: value.id, group: value.group, line: value.line, event: value.event || null, text: { ...value.text } };
    if (value.meta !== undefined) {
      if (!isObject(value.meta)) throw new Error(where + " has an invalid meta.");
      const meta = {};
      for (const kind of Object.keys(value.meta)) {
        if (!ASSOCIATION_KINDS.includes(kind)) throw new Error(where + " has an unknown association: " + kind);
        meta[kind] = validateAssociation(value.meta[kind], where + "." + kind);
      }
      record.meta = meta;
    }
    if (value.ext !== undefined) record.ext = assertExt(value.ext, where + ".ext");
    return record;
  }

  async function sha256Hex(bytes) {
    const subtle = globalThis.crypto && globalThis.crypto.subtle;
    if (!subtle) return null;
    const digest = await subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest)).map(byte => byte.toString(16).padStart(2, "0")).join("");
  }

  function parseJsonl(text, where) {
    const records = [];
    for (const raw of String(text).split(/\r?\n/)) {
      if (!raw.trim()) continue;
      try { records.push(JSON.parse(raw)); }
      catch (error) { throw new Error(where + " is not valid JSON Lines: " + error.message); }
    }
    return records;
  }

  // A group range selects only the shards covering it, so a view can stream
  // one chapter instead of the whole corpus. Shards are group-bounded.
  function normalizeRange(value) {
    if (value === null || value === undefined) return null;
    const from = Number(value.from);
    const to = Number(value.to);
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || to < from) {
      throw new Error("The group range is invalid.");
    }
    return { from, to };
  }

  async function fetchDataset({ baseUrl, fetchImpl, verify = true, signal, groups = null, onShard = null } = {}) {
    const base = parseBaseUrl(baseUrl);
    const request = typeof fetchImpl === "function" ? fetchImpl : globalThis.fetch;
    if (typeof request !== "function") throw new Error("This browser cannot fetch the hosted dataset.");
    let requests = 0;
    let bytes = 0;
    const get = async path => {
      requests++;
      const response = await request(base + path, {
        method: "GET",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers: { accept: "application/json" },
        signal
      });
      if (!response || !response.ok) throw new Error("The hosted API returned HTTP " + (response ? response.status : "no response") + ".");
      return response;
    };
    const manifest = validateManifest(await (await get("/v1/manifest")).json());
    const range = normalizeRange(groups);
    const selected = range
      ? manifest.shards.filter(shard => shard.lastGroup >= range.from && shard.firstGroup <= range.to)
      : manifest.shards;
    if (range && !selected.length) throw new Error("No hosted shards cover the requested group range.");
    const records = [];
    const ids = new Set();
    const locations = new Set();
    let verified = true;
    for (let shardIndex = 0; shardIndex < selected.length; shardIndex++) {
      const shard = selected[shardIndex];
      const response = await get("/v1/datasets/" + encodeURIComponent(manifest.version) + "/" + shard.path);
      const buffer = await response.arrayBuffer();
      bytes += buffer.byteLength;
      if (buffer.byteLength !== shard.bytes) throw new Error("Hosted shard " + shard.name + " has the wrong size.");
      if (verify) {
        const hash = await sha256Hex(buffer);
        if (hash === null) verified = false;
        else if (hash !== shard.sha256) throw new Error("Hosted shard " + shard.name + " failed its content hash.");
      }
      const parsed = parseJsonl(new TextDecoder("utf-8", { fatal: true }).decode(buffer), shard.name);
      if (parsed.length !== shard.lines) throw new Error("Hosted shard " + shard.name + " has the wrong line count.");
      parsed.forEach((record, index) => {
        const clean = validateRecord(record, manifest.languages, shard.name + " line " + (index + 1));
        if (clean.group < shard.firstGroup || clean.group > shard.lastGroup) {
          throw new Error("Hosted shard " + shard.name + " contains a line outside its declared group range.");
        }
        if (ids.has(clean.id)) throw new Error("The hosted dataset repeats a line ID: " + clean.id + ".");
        ids.add(clean.id);
        const location = clean.group + ":" + clean.line;
        if (locations.has(location)) throw new Error("The hosted dataset repeats a group:line: " + location + ".");
        locations.add(location);
        records.push(clean);
      });
      if (typeof onShard === "function") {
        onShard({ shard: shard.name, index: shardIndex, total: selected.length, records: parsed.length });
      }
    }
    const complete = selected.length === manifest.shards.length;
    if (complete && records.length !== manifest.counts.lines) throw new Error("The hosted dataset line count does not match its manifest.");
    // Mappings are bound to the whole container; a partial load skips them
    // rather than clamping their row ranges.
    const mappings = [];
    if (complete) for (const mapping of manifest.mappings) {
      const response = await get("/v1/datasets/" + encodeURIComponent(manifest.version) + "/" + mapping.path);
      const buffer = await response.arrayBuffer();
      bytes += buffer.byteLength;
      if (buffer.byteLength !== mapping.bytes) throw new Error("Hosted mapping " + mapping.path + " has the wrong size.");
      if (verify) {
        const hash = await sha256Hex(buffer);
        if (hash === null) verified = false;
        else if (hash !== mapping.sha256) throw new Error("Hosted mapping " + mapping.path + " failed its content hash.");
      }
      let data;
      try { data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buffer)); }
      catch (error) { throw new Error("Hosted mapping " + mapping.path + " is not valid JSON: " + error.message); }
      mappings.push({ kind: mapping.kind, path: mapping.path, data });
    }
    return {
      manifest, records, mappings, requests, bytes, hashesVerified: verify && verified,
      shardsLoaded: selected.length, shardsTotal: manifest.shards.length, complete
    };
  }

  // Same rule as the local worker: an empty string or a bare number is a
  // placeholder, not dialogue. The record stays in the dataset as metadata.
  const isPlaceholder = text => {
    const trimmed = String(text || "").trim();
    return !trimmed || /^\d+$/.test(trimmed);
  };

  function toViewerLines(records, manifest) {
    const slots = VIEWER_LANGUAGES.slice();
    const declared = manifest.languages;
    const droppedLanguages = declared.filter(tag => !slots.includes(tag));
    const texts = slots.map(() => []);
    const ids = [], groupStarts = [], lineNumbers = [], eventIds = [], keys = [], associations = [];
    for (const record of records) {
      if (Object.values(record.text).every(isPlaceholder)) continue;
      ids.push(record.id);
      groupStarts.push(record.group);
      lineNumbers.push(record.line);
      eventIds.push(record.event || null);
      slots.forEach((tag, slot) => texts[slot].push(record.text[tag] || ""));
      // Keys follow display-slot order (then any extra language, sorted), not
      // the JSON map order, so hosted and local search behave the same.
      const ordered = slots.map(tag => record.text[tag] || "");
      const extra = Object.keys(record.text).filter(tag => !slots.includes(tag)).sort().map(tag => record.text[tag]);
      keys.push(ordered.concat(extra).filter(Boolean).join("\n").normalize("NFKC").toLowerCase());
      const list = [];
      for (const [kind, association] of Object.entries(record.meta || {})) list.push({ kind, ...association });
      associations.push(list);
    }
    return { ids, groupStarts, lineNumbers, eventIds, texts, keys, languages: slots, droppedLanguages, associations };
  }

  function toCollection(records, manifest, options = {}) {
    const languages = Array.isArray(options.languages) && options.languages.length ? options.languages : ["ja", "en"];
    const honestLabel = association => {
      if (!association) return null;
      if (association.status === "verified" && association.label) return association.label;
      if (association.status === "strongly-supported") return (association.label || association.id || "candidate") + " (candidate)";
      return null; // hypotheses and unknowns are never promoted to a name
    };
    const entries = records.map(record => {
      const entry = { id: record.id };
      for (const tag of languages) if (record.text[tag] !== undefined) entry[tag] = record.text[tag];
      const chapter = honestLabel(record.meta && record.meta.chapter);
      const speaker = honestLabel(record.meta && record.meta.speaker);
      const scene = honestLabel(record.meta && record.meta.scene);
      if (chapter) entry.chapter = chapter;
      if (speaker) entry.speaker = speaker;
      if (scene) entry.scene = scene;
      return entry;
    });
    return { version: 1, name: manifest.dataset + " " + manifest.version, hosted: true, entries };
  }

  return { SCHEMA, VIEWER_LANGUAGES, STATUSES, parseBaseUrl, validateManifest, validateRecord, sha256Hex, fetchDataset, toViewerLines, toCollection };
});
