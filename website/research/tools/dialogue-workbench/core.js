/* Parsing and indexing shared by the browser and the test suite. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DialogueCore = api;
})(globalThis, function () {
  "use strict";

  const fields = ["id", "chapter", "scene", "speaker", "ja", "en", "order", "source"];
  const aliases = {
    id: ["id", "lineid", "stringid", "key", "uid", "識別子"],
    chapter: ["chapter", "chaptername", "章"],
    scene: ["scene", "scenename", "シーン"],
    speaker: ["speaker", "character", "speakername", "話者", "キャラクター"],
    ja: ["ja", "jp", "japanese", "japanesescript", "original", "originaljp", "originalja", "日本語", "原文"],
    en: ["en", "english", "translation", "localized", "localization", "英語", "訳文"],
    order: ["order", "sequence", "index", "順序"],
    source: ["source", "sourcefile", "filename"]
  };
  const headerKey = value => String(value).normalize("NFKC").toLowerCase().replace(/[\s_\-./]/g, "");
  const aliasMap = new Map();
  for (const [field, names] of Object.entries(aliases)) {
    for (const name of names) aliasMap.set(headerKey(name), field);
  }
  const hasText = value => typeof value === "string" && value.trim().length > 0;
  const filled = value => value !== undefined && value !== null && (typeof value !== "string" || hasText(value));

  function decodeBytes(buffer, encoding) {
    const bytes = new Uint8Array(buffer);
    let selected = encoding || "auto";
    if (selected === "auto") {
      if (bytes[0] === 0xff && bytes[1] === 0xfe) selected = "utf-16le";
      else if (bytes[0] === 0xfe && bytes[1] === 0xff) selected = "utf-16be";
      else {
        try {
          const value = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
          return { text: value.replace(/^\uFEFF/, ""), encoding: "utf-8" };
        } catch (_) {
          selected = "shift_jis";
        }
      }
    }
    try {
      const value = new TextDecoder(selected, { fatal: true }).decode(bytes);
      return { text: value.replace(/^\uFEFF/, ""), encoding: selected };
    } catch (_) {
      throw new Error("Unable to decode as " + selected + ". Try another text encoding.");
    }
  }

  function parseDelimited(text, delimiter) {
    const rows = [];
    let row = [], value = "", quoted = false, afterQuote = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch === '"') {
          if (text[i + 1] === '"') { value += '"'; i++; }
          else { quoted = false; afterQuote = true; }
        } else value += ch;
      } else if (ch === delimiter) {
        row.push(value); value = ""; afterQuote = false;
      } else if (ch === "\r" || ch === "\n") {
        row.push(value); rows.push(row); row = []; value = ""; afterQuote = false;
        if (ch === "\r" && text[i + 1] === "\n") i++;
      } else if (afterQuote) {
        if (ch !== " " && ch !== "\t") throw new Error("Unexpected character after a quoted field.");
      } else if (ch === '"') {
        if (value.length) throw new Error("Unexpected quote in an unquoted field.");
        quoted = true;
      } else value += ch;
    }
    if (quoted) throw new Error("A quoted field was not closed.");
    if (row.length || value.length || afterQuote) { row.push(value); rows.push(row); }
    return rows;
  }

  function normalizeRecord(record, location) {
    if (!record || typeof record !== "object" || Array.isArray(record)) {
      throw new Error(location + " must be an object.");
    }
    const result = {};
    const seen = new Set();
    for (const [key, raw] of Object.entries(record)) {
      const field = aliasMap.get(headerKey(key));
      if (!field) continue;
      if (seen.has(field)) throw new Error(location + " has more than one " + field + " field.");
      seen.add(field);
      if (raw === null || raw === undefined || raw === "") continue;
      if (field === "order") {
        const number = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() ? Number(raw) : NaN;
        if (!Number.isSafeInteger(number) || number < 0) throw new Error(location + " has an invalid order.");
        result.order = number;
      } else if (field === "id" && typeof raw === "number") {
        if (!Number.isSafeInteger(raw)) throw new Error(location + " has an unsafe numeric ID. Store IDs as strings.");
        result.id = String(raw);
      } else {
        if (typeof raw !== "string") throw new Error(location + " has a non-text " + field + " field.");
        result[field] = field === "ja" || field === "en" ? raw : raw.trim();
      }
    }
    if (!hasText(result.id)) throw new Error(location + " needs a line ID.");
    if (!hasText(result.ja) && !hasText(result.en)) throw new Error(location + " needs Japanese or English text.");
    return result;
  }

  function parseFile(text, extension) {
    const clean = text.replace(/^\uFEFF/, "");
    let records;
    if (extension.toLowerCase() === "json") {
      let parsed;
      try { parsed = JSON.parse(clean); } catch (error) { throw new Error("Invalid JSON. " + error.message); }
      records = Array.isArray(parsed) ? parsed : parsed && (parsed.entries || parsed.lines);
      if (!Array.isArray(records)) throw new Error("JSON must be an array or contain an entries or lines array.");
    } else if (extension.toLowerCase() === "csv" || extension.toLowerCase() === "tsv") {
      const rows = parseDelimited(clean, extension.toLowerCase() === "tsv" ? "\t" : ",");
      if (!rows.length) throw new Error("The file is empty.");
      const headers = rows.shift();
      const mapped = headers.map(header => aliasMap.get(headerKey(header)));
      const recognized = mapped.filter(Boolean);
      if (new Set(recognized).size !== recognized.length) throw new Error("The header contains duplicate fields.");
      if (!recognized.includes("id") || (!recognized.includes("ja") && !recognized.includes("en"))) {
        throw new Error("The header must contain id and at least one of ja or en.");
      }
      records = rows.filter(row => row.some(value => value.trim())).map((row, i) => {
        if (row.length > headers.length) throw new Error("Row " + (i + 2) + " has more columns than the header.");
        const record = {};
        mapped.forEach((field, column) => { if (field) record[field] = row[column] || ""; });
        return record;
      });
    } else throw new Error("Only JSON, CSV and TSV files are supported.");
    if (!records.length) throw new Error("The file has no dialogue records.");
    return records.map((record, i) => normalizeRecord(record, "Record " + (i + 1)));
  }

  function mergeEntries(existing, incoming) {
    const result = existing.map(record => Object.assign({}, record));
    const byId = new Map(result.map(record => [record.id, record]));
    for (const record of incoming) {
      const previous = byId.get(record.id);
      if (!previous) {
        const copy = Object.assign({}, record);
        result.push(copy); byId.set(copy.id, copy);
        continue;
      }
      for (const field of fields) {
        if (!filled(record[field])) continue;
        if (filled(previous[field]) && previous[field] !== record[field]) {
          throw new Error("Conflicting " + field + " for ID “" + record.id + "”. Resolve it in the source files first.");
        }
        previous[field] = record[field];
      }
    }
    return result;
  }

  function orderEntries(entries) {
    if (entries.length && entries.every(record => Number.isSafeInteger(record.order))) {
      return entries.slice().sort((a, b) => a.order - b.order);
    }
    return entries.slice();
  }

  const searchKey = value => String(value || "").normalize("NFKC").toLowerCase();
  function indexEntries(entries) {
    return entries.map((record, index) => ({
      record, index,
      search: searchKey([record.id, record.chapter, record.scene, record.speaker, record.ja, record.en, record.source].filter(Boolean).join("\n"))
    }));
  }

  return { decodeBytes, parseDelimited, parseFile, mergeEntries, orderEntries, indexEntries, searchKey, hasText };
});
