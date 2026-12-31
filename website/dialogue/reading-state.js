/* Shared navigation and reading state for the EIGETSU viewer modes.
   One bounded record per dataset keeps the selected line, mode, filters and
   reading progress so Story, Reader and Research modes can hand off to each
   other. It stores navigation metadata only - never dialogue text - and lives
   entirely in the browser. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DialogueReaderState = api;
})(globalThis, function () {
  "use strict";

  const SCHEMA = "eigetsu-reader-state/1";
  const MODES = ["research", "reader", "story"];
  const COVERAGES = ["", "untranslated", "translated"];
  const KEY_PREFIX = "eigetsu-reader-state/";
  const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
  const LANGUAGE = /^[a-z]{2,3}(-[A-Za-z0-9]{1,8})*$/;
  const MAX_LINE_ID = 200;
  const MAX_QUERY = 200;
  const MAX_CHAPTER = 200;
  const MAX_LANGUAGES = 16;

  function isObject(value) {
    return !!value && typeof value === "object" && !Array.isArray(value);
  }

  function text(value, limit, where, { optional = true } = {}) {
    if (value === undefined || value === null || value === "") {
      if (optional) return null;
      throw new Error(where + " is required.");
    }
    if (typeof value !== "string" || value.length > limit) throw new Error(where + " is invalid.");
    return value;
  }

  function identity(dataset) {
    if (!isObject(dataset) || typeof dataset.name !== "string" || !NAME.test(dataset.name) ||
        typeof dataset.version !== "string" || !NAME.test(dataset.version)) {
      throw new Error("A dataset name and version are required.");
    }
    return { name: dataset.name, version: dataset.version };
  }

  function storageKey(dataset) {
    const clean = identity(dataset);
    return KEY_PREFIX + clean.name + "@" + clean.version;
  }

  function empty(dataset, mode = "research") {
    if (!MODES.includes(mode)) throw new Error("Unknown viewer mode: " + mode);
    return {
      schema: SCHEMA,
      dataset: identity(dataset),
      mode,
      lineId: null,
      sceneId: null,
      filters: { query: "", chapter: "", coverage: "", languages: [] },
      progress: null
    };
  }

  function validate(value) {
    if (!isObject(value)) throw new Error("The reading state must be an object.");
    if (value.schema !== SCHEMA) throw new Error("Unsupported reading state schema: " + value.schema);
    const dataset = identity(value.dataset);
    if (!MODES.includes(value.mode)) throw new Error("The reading state mode is invalid.");
    const lineId = text(value.lineId, MAX_LINE_ID, "lineId");
    const sceneId = text(value.sceneId, MAX_CHAPTER, "sceneId");
    const filters = isObject(value.filters) ? value.filters : {};
    const query = text(filters.query, MAX_QUERY, "filters.query") || "";
    const chapter = text(filters.chapter, MAX_CHAPTER, "filters.chapter") || "";
    const coverage = COVERAGES.includes(filters.coverage) ? filters.coverage : "";
    const languages = [];
    if (filters.languages !== undefined) {
      if (!Array.isArray(filters.languages) || filters.languages.length > MAX_LANGUAGES) throw new Error("filters.languages is invalid.");
      for (const tag of filters.languages) {
        if (typeof tag !== "string" || !LANGUAGE.test(tag)) throw new Error("filters.languages has an invalid tag.");
        if (!languages.includes(tag)) languages.push(tag);
      }
    }
    let progress = null;
    if (value.progress !== undefined && value.progress !== null) {
      if (!isObject(value.progress)) throw new Error("progress is invalid.");
      const progressLine = text(value.progress.lineId, MAX_LINE_ID, "progress.lineId", { optional: false });
      const percent = value.progress.percent;
      if (typeof percent !== "number" || !Number.isFinite(percent) || percent < 0 || percent > 1) throw new Error("progress.percent is invalid.");
      const updated = text(value.progress.updated, 40, "progress.updated", { optional: false });
      if (Number.isNaN(Date.parse(updated))) throw new Error("progress.updated is invalid.");
      progress = { lineId: progressLine, percent, updated };
    }
    return { schema: SCHEMA, dataset, mode: value.mode, lineId, sceneId, filters: { query, chapter, coverage, languages }, progress };
  }

  function load(storage, dataset) {
    try {
      const raw = storage && storage.getItem(storageKey(dataset));
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      // A record for another dataset can never be restored.
      if (!isObject(parsed) || !isObject(parsed.dataset) || parsed.dataset.name !== dataset.name || parsed.dataset.version !== dataset.version) return null;
      return validate(parsed);
    } catch {
      return null;
    }
  }

  function save(storage, state) {
    const clean = validate(state);
    try {
      storage.setItem(storageKey(clean.dataset), JSON.stringify(clean));
      return clean;
    } catch {
      return null; // blocked or full storage must never break the viewer
    }
  }

  function clear(storage, dataset) {
    try {
      storage.removeItem(storageKey(dataset));
      return true;
    } catch {
      return false;
    }
  }

  function switchMode(state, mode) {
    const clean = validate(state);
    if (!MODES.includes(mode)) throw new Error("Unknown viewer mode: " + mode);
    return { ...clean, mode };
  }

  function selectLine(state, lineId, percent) {
    const clean = validate(state);
    const id = text(lineId, MAX_LINE_ID, "lineId", { optional: false });
    const bounded = typeof percent === "number" && percent >= 0 && percent <= 1 ? percent : 0;
    return {
      ...clean,
      lineId: id,
      progress: { lineId: id, percent: bounded, updated: new Date().toISOString() }
    };
  }

  function setFilters(state, filters) {
    const clean = validate(state);
    const merged = { ...clean.filters, ...(isObject(filters) ? filters : {}) };
    return validate({ ...clean, filters: merged });
  }

  // Shareable navigation contains only a stable record ID or an evidence
  // association key. It never includes dialogue text or a derived ordering.
  function deepLinkHash(target) {
    if (!isObject(target) || !["line", "section"].includes(target.type) ||
        typeof target.value !== "string" || !target.value || target.value.length > MAX_LINE_ID) return "";
    return "#reader/" + target.type + "/" + encodeURIComponent(target.value);
  }

  function parseDeepLink(hash) {
    if (typeof hash !== "string" || !hash.startsWith("#reader/")) return null;
    const match = /^#reader\/(line|section)\/([^/?#]+)$/.exec(hash);
    if (!match) return null;
    try {
      const value = decodeURIComponent(match[2]);
      if (!value || value.length > MAX_LINE_ID) return null;
      return { type: match[1], value };
    } catch { return null; }
  }

  return { SCHEMA, MODES, COVERAGES, storageKey, empty, validate, load, save, clear, switchMode, selectLine, setFilters, deepLinkHash, parseDeepLink };
});
