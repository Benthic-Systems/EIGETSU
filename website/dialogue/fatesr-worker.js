/* Parses the user's Fate/Samurai Remnant text container inside a Web Worker.
   The file is read lazily in sliding windows through File.slice, so the
   ~210 MB container is never fully loaded. Nothing leaves the device. */
"use strict";

importScripts("arch-core.js", "text-format.js");

const WINDOW_BYTES = 16 * 1024 * 1024;

// Event IDs (TEV..., BT..., ADV..., MV..., CH..., SP..., NR..., SIV...) are
// stored as strings in companion tables and referenced from dialogue records
// by the KT name hash of the ID. The ID shapes and the list heuristic live in
// arch-core.js so the CLI and the browser cannot drift apart.

function eventIndex(tables) {
  const map = new Map();
  for (const table of tables) {
    for (const text of table.strings) {
      if (!DialogueArch.isIdentifier(text)) continue;
      const hash = DialogueArch.ktHash(text);
      if (!map.has(hash)) map.set(hash, text);
    }
  }
  return map;
}

function lineEvent(group, line, events) {
  for (const table of group) {
    for (let w = 0; w < table.wordCount; w++) {
      if (table.pointerWords.includes(w)) continue;
      const event = events.get(table.records[line][w]);
      if (event) return event;
    }
  }
  return null;
}

function buildLines(groups, sourceName, events, nameplateData) {
  const ids = [];
  const groupStarts = [];
  const lineNumbers = [];
  const eventIds = [];
  const nameplates = [];
  const texts = [[], [], [], [], []];
  let withJaOrEn = 0;
  let anyLanguage = 0;
  let eventLinesJaOrEn = 0;
  for (const group of groups) {
    if (group.length !== DialogueArch.GROUP_SIZE) continue;
    if (DialogueArch.isIdList(group[0])) continue;
    // Only the verified dialogue group carries nameplate slots; every other
    // group gets null so the UI never applies the word3 rule to a new layout.
    const rowStates = nameplateData && nameplateData.available &&
      group[0].entry.index === nameplateData.groupStart ? nameplateData.rows : null;
    for (let i = 0; i < group[0].count; i++) {
      const line = group.map(table => table.strings[i]);
      if (line.every(text => DialogueArch.isPlaceholder(text))) continue;
      anyLanguage++;
      const pair = !DialogueArch.isPlaceholder(line[0]) || !DialogueArch.isPlaceholder(line[1]);
      if (pair) withJaOrEn++;
      const event = lineEvent(group, i, events);
      if (event && pair) eventLinesJaOrEn++;
      ids.push("fatesr/" + sourceName + "/" + group[0].entry.index + "/" + String(i).padStart(4, "0"));
      groupStarts.push(group[0].entry.index);
      lineNumbers.push(i);
      eventIds.push(event);
      for (let l = 0; l < DialogueArch.GROUP_SIZE; l++) texts[l].push(line[l]);
      nameplates.push(rowStates ? rowStates[i] : null);
    }
  }
  return { ids, groupStarts, lineNumbers, eventIds, nameplates, texts, withJaOrEn, anyLanguage, eventLinesJaOrEn };
}

function searchKeys(texts, count) {
  const keys = new Array(count);
  for (let i = 0; i < count; i++) {
    let key = "";
    for (let l = 0; l < texts.length; l++) {
      const text = texts[l][i];
      if (text) key += text + "\n";
    }
    keys[i] = key.normalize("NFKC").toLowerCase();
  }
  return keys;
}

// The same lines with the interpreted base text (ruby base kept, control codes
// omitted), so a query can match across a control or a ruby annotation while
// the raw key still matches the original text and the ruby readings.
function plainSearchKeys(texts, count) {
  const format = self.DialogueTextFormat;
  const keys = new Array(count);
  for (let i = 0; i < count; i++) {
    keys[i] = format ? format.searchKey(texts.map(column => column[i])) : "";
  }
  return keys;
}

self.onmessage = async event => {
  const data = event.data || {};
  if (data.type !== "load") return;
  try {
    const started = performance.now();
    const source = DialogueArch.openSource(data.file);
    const archive = await DialogueArch.openArchive(source);
    const openedAt = performance.now();
    // Sliding window over entries in file order: each stretch of the
    // container is read at most once.
    const order = archive.entries.slice().sort((a, b) => a.offset - b.offset || a.size - b.size);
    const tables = [];
    let windowStart = 0;
    let windowBytes = null;
    let nextProgress = 0;
    for (let k = 0; k < order.length; k++) {
      const entry = order[k];
      if (entry.size === 0) continue;
      if (!windowBytes || entry.offset < windowStart || entry.offset + entry.size > windowStart + windowBytes.length) {
        windowStart = entry.offset;
        windowBytes = await source.read(entry.offset, Math.max(WINDOW_BYTES, entry.size));
      }
      const view = windowBytes.subarray(entry.offset - windowStart, entry.offset - windowStart + entry.size);
      const table = DialogueArch.parseResource(view, entry);
      if (table) tables.push(table);
      if (k >= nextProgress) {
        nextProgress = k + 5000;
        self.postMessage({ type: "progress", read: k, total: order.length });
      }
    }
    const parsedAt = performance.now();
    // Reads follow file order for the sliding window, but language grouping
    // depends on index order, so the tables are put back in index order.
    tables.sort((a, b) => (a.entry ? a.entry.index : 0) - (b.entry ? b.entry.index : 0));
    const events = eventIndex(tables);
    const groups = DialogueArch.languageGroups(tables);
    // Browser-local source nameplate index (issue #162). Purely derived from
    // the user's container; unavailable on any layout mismatch and never sent
    // anywhere. The localized name strings stay in this worker message only.
    const nameplateData = DialogueArch.prepareNameplates(tables, events);
    const lines = buildLines(groups, data.file.name || "container", events, nameplateData);
    const indexedAt = performance.now();
    const keys = searchKeys(lines.texts, lines.ids.length);
    const plainKeys = plainSearchKeys(lines.texts, lines.ids.length);
    const keysAt = performance.now();
    self.postMessage({
      type: "done",
      ids: lines.ids, groupStarts: lines.groupStarts, lineNumbers: lines.lineNumbers, eventIds: lines.eventIds,
      nameplates: lines.nameplates,
      nameplateTable: nameplateData.available ? nameplateData.table : null,
      nameplateInfo: {
        available: nameplateData.available, reason: nameplateData.reason,
        profileId: nameplateData.profileId, groupStart: nameplateData.groupStart,
        stats: nameplateData.stats, evidence: nameplateData.evidence
      },
      texts: lines.texts, keys, plainKeys,
      languages: DialogueArch.LANGUAGES,
      stats: {
        entries: archive.count,
        tables: tables.length,
        groups: groups.length,
        fiveMemberGroups: groups.filter(group => group.length === DialogueArch.GROUP_SIZE).length,
        lines: lines.ids.length,
        linesWithJaOrEn: lines.withJaOrEn,
        linesAnyLanguage: lines.anyLanguage,
        linesWithEvent: lines.eventIds.filter(Boolean).length,
        eventLinesJaOrEn: lines.eventLinesJaOrEn,
        distinctEvents: new Set(lines.eventIds.filter(Boolean)).size,
        distinctIds: events.size,
        bytesRead: source.bytesRead,
        reads: source.reads
      },
      timings: {
        openMs: openedAt - started,
        parseMs: parsedAt - openedAt,
        groupMs: indexedAt - parsedAt,
        keyMs: keysAt - indexedAt,
        totalMs: keysAt - started
      }
    });
  } catch (error) {
    self.postMessage({ type: "error", message: error && error.message ? error.message : String(error) });
  }
};
