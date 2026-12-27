// SPDX-License-Identifier: GPL-3.0-only
export const COLUMNS = ["id", "dialogue_id", "ja", "en", "es"];
export const STATUSES = ["unstarted", "draft", "in-review", "changes-requested", "approved"];
export const LABELS = { unstarted: "Unstarted", draft: "Draft", "in-review": "In review", "changes-requested": "Changes requested", approved: "Approved" };

// RFC 4180-style CSV. Preserve field content, including embedded CR/LF and whitespace.
export function parseCSV(input) {
  const text = input.replace(/^\uFEFF/, "");
  const rows = [];
  let row = [], field = "", quoted = false, closed = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') { quoted = false; closed = true; }
      else field += c;
    } else if (c === ",") {
      row.push(field); field = ""; closed = false;
    } else if (c === "\r" || c === "\n") {
      row.push(field); rows.push(row); row = []; field = ""; closed = false;
      if (c === "\r" && text[i + 1] === "\n") i++;
    } else if (closed) {
      throw new Error("Unexpected text after a quoted CSV field.");
    } else if (c === '"') {
      if (field !== "") throw new Error("Unexpected quote in an unquoted CSV field.");
      quoted = true;
    } else field += c;
  }
  if (quoted) throw new Error("Unclosed CSV field.");
  if (row.length || field !== "" || closed) { row.push(field); rows.push(row); }
  return rows;
}

export function readChapterCSV(text, chapter) {
  const [header, ...records] = parseCSV(text);
  if (!header || header.length !== COLUMNS.length || COLUMNS.some(k => !header.includes(k))) {
    throw new Error("CSV must contain exactly id, dialogue_id, ja, en, es columns.");
  }
  if (!chapter.trim()) throw new Error("A chapter name is required.");
  const seen = new Set();
  return records.map((values, index) => {
    if (values.length !== header.length) throw new Error("Wrong column count on row " + (index + 2) + ".");
    const record = Object.fromEntries(header.map((key, i) => [key, values[i]]));
    if (!record.id || !record.dialogue_id) throw new Error("Missing ID on row " + (index + 2) + ".");
    if (seen.has(record.id)) throw new Error("Duplicate ID in chapter: " + record.id);
    seen.add(record.id);
    return { ...record, chapter, status: record.es.trim() ? "draft" : "unstarted", note: "", reviewNote: "" };
  });
}

export const rowKey = row => JSON.stringify([row.chapter, row.id, row.dialogue_id]);
export function createImportedProject(name, chapters) {
  if (typeof name !== "string" || !name.trim()) throw new Error("Enter a project name.");
  if (!Array.isArray(chapters) || !chapters.length) throw new Error("Select at least one chapter.");
  const names = new Set(), rows = [];
  for (const chapter of chapters) {
    if (!chapter || typeof chapter.name !== "string" || !chapter.name.trim() || names.has(chapter.name) ||
        !Array.isArray(chapter.rows) || !chapter.rows.length) throw new Error("Invalid or duplicate chapter.");
    names.add(chapter.name);
    const ids = new Set();
    for (const row of chapter.rows) {
      if (!row || row.chapter !== chapter.name || ![...COLUMNS, "note", "reviewNote"].every(key => typeof row[key] === "string") ||
          !row.id || !row.dialogue_id || ids.has(row.id) || !STATUSES.includes(row.status)) {
        throw new Error("Invalid or duplicate chapter row.");
      }
      ids.add(row.id);
      rows.push({ ...row });
    }
  }
  return { name: name.trim(), language: "es", demo: false, capability: null, glossary: [], rows };
}
export function writeChapterCSV(rows) {
  const quote = value => '"' + String(value ?? "").replaceAll('"', '""') + '"';
  return [COLUMNS.join(","), ...rows.map(row => COLUMNS.map(key => quote(row[key])).join(","))].join("\r\n") + "\r\n";
}
export function groupChapters(rows) {
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.chapter)) groups.set(row.chapter, []);
    groups.get(row.chapter).push(row);
  }
  return [...groups].map(([name, items]) => ({ name, rows: items, ...countStatuses(items) }));
}
export function countStatuses(rows) {
  const counts = Object.fromEntries(STATUSES.map(s => [s, 0]));
  for (const row of rows) counts[row.status in counts ? row.status : "unstarted"]++;
  return { counts, total: rows.length, approved: counts.approved, translated: rows.filter(r => r.es.trim()).length };
}
export function editTarget(row, value) {
  if (row.es === value) return;
  row.es = value;
  row.status = value.trim() ? "draft" : "unstarted";
  row.reviewNote = "";
}
export function transition(row, action, note = "") {
  if (action === "submit" && ["draft", "changes-requested"].includes(row.status) && row.es.trim()) {
    row.status = "in-review"; return;
  }
  if (action === "approve" && row.status === "in-review" && row.es.trim()) {
    row.status = "approved"; return;
  }
  if (action === "return" && row.status === "in-review" && note.trim()) {
    row.status = "changes-requested"; row.reviewNote = note; return;
  }
  throw new Error("This action is unavailable for the current status or needs a review note.");
}
const tokens = text => [...text.matchAll(/\{[^{}\r\n]+\}|<\/?[A-Za-z][^<>\r\n]*>|%(?:\d+\$)?[sdif]/g)].map(m => m[0]).sort();
export function advisories(row, capability = null) {
  const issues = [];
  if (!row.es) return issues;
  const source = row.en || row.ja;
  if (JSON.stringify(tokens(source)) !== JSON.stringify(tokens(row.es))) {
    issues.push("Formatting tokens differ from the source. Check placeholders and tags.");
  }
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufffd]/u.test(row.es)) {
    issues.push("Control or replacement characters found. Check the text.");
  }
  if (capability) {
    const supported = new Set(capability.codepoints);
    const missing = [...new Set([...row.es].filter(c => !/[\r\n\t]/.test(c) && !supported.has(c.codePointAt(0))))];
    if (missing.length) issues.push("Outside the selected manifest: " + missing.join(" ") + ". Verify in game.");
  } else if (/[^\x00-\x7f]/u.test(row.es)) {
    issues.push("Non-ASCII text present. Runtime glyph coverage is unverified for this field.");
  }
  return issues;
}
export function validateCapability(value, language) {
  if (!value || value.schemaVersion !== 1 || value.language !== language ||
      typeof value.scope !== "string" || !value.scope.trim() ||
      typeof value.verifiedAt !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value.verifiedAt) ||
      !Array.isArray(value.codepoints) || !value.codepoints.length ||
      !value.codepoints.every(n => Number.isInteger(n) && n >= 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff))) {
    throw new Error("Invalid capability manifest. Check language, scope, verification date and codepoints.");
  }
  return { schemaVersion: 1, language, scope: value.scope, verifiedAt: value.verifiedAt, codepoints: [...new Set(value.codepoints)] };
}
export function makeHandoff(project) {
  return {
    schemaVersion: 1, format: "eigetsu-translation-handoff", language: project.language,
    project: project.name, demo: project.demo === true, generatedAt: new Date().toISOString(),
    notice: "Private review handoff. CSV IDs do not identify ARCH coordinates. Mapping and runtime validation are required.",
    chapters: groupChapters(project.rows).map(g => ({
      chapter: g.name, csv: writeChapterCSV(g.rows),
      review: g.rows.map(r => ({ id: r.id, dialogue_id: r.dialogue_id, status: r.status, note: r.note, reviewNote: r.reviewNote }))
    })),
    glossary: project.glossary, capability: project.capability || null
  };
}
export function restoreHandoff(data) {
  if (!data || data.schemaVersion !== 1 || data.format !== "eigetsu-translation-handoff" ||
      data.language !== "es" || typeof data.project !== "string" || !data.project.trim() ||
      !Array.isArray(data.chapters) || !data.chapters.length || !Array.isArray(data.glossary)) {
    throw new Error("Invalid version 1 translation handoff.");
  }
  const chapters = new Set(), rows = [];
  for (const chapter of data.chapters) {
    if (typeof chapter.chapter !== "string" || chapters.has(chapter.chapter) ||
        typeof chapter.csv !== "string" || !Array.isArray(chapter.review)) throw new Error("Invalid or duplicate chapter.");
    chapters.add(chapter.chapter);
    const lines = readChapterCSV(chapter.csv, chapter.chapter);
    const reviews = new Map();
    for (const entry of chapter.review) {
      if (!entry || typeof entry.id !== "string" || typeof entry.dialogue_id !== "string" ||
          !STATUSES.includes(entry.status) || typeof entry.note !== "string" || typeof entry.reviewNote !== "string" ||
          reviews.has(entry.id)) throw new Error("Invalid review metadata.");
      reviews.set(entry.id, entry);
    }
    if (reviews.size !== lines.length) throw new Error("Review metadata does not match the chapter.");
    for (const line of lines) {
      const review = reviews.get(line.id);
      if (!review || review.dialogue_id !== line.dialogue_id ||
          (review.status !== "unstarted" && !line.es.trim()) ||
          (review.status === "unstarted" && line.es.trim())) throw new Error("Review metadata does not match the line.");
      Object.assign(line, { status: review.status, note: review.note, reviewNote: review.reviewNote });
      rows.push(line);
    }
  }
  const glossary = data.glossary.map(term => {
    if (!term || !["source", "target", "note"].every(k => typeof term[k] === "string")) throw new Error("Invalid glossary.");
    return { source: term.source, target: term.target, note: term.note };
  });
  return { name: data.project, language: "es", demo: data.demo === true, rows, glossary,
    capability: data.capability ? validateCapability(data.capability, "es") : null };
}
export function singleEdit(row, entryIndex, tableRow) {
  if (!row || row.status !== "approved" || !row.es.trim()) throw new Error("Select an approved line first.");
  if (![entryIndex, tableRow].every(n => Number.isSafeInteger(n) && n >= 0)) {
    throw new Error("Enter non-negative, independently verified ARCH coordinates.");
  }
  return { entryIndex, row: tableRow, value: row.es };
}
export function filterRows(rows, { chapter = "", status = "", query = "" } = {}) {
  const q = query.toLocaleLowerCase();
  return rows.filter(r => (!chapter || r.chapter === chapter) && (!status || r.status === status) &&
    (!q || [r.id, r.dialogue_id, r.ja, r.en, r.es, r.note].some(v => v.toLocaleLowerCase().includes(q))));
}
