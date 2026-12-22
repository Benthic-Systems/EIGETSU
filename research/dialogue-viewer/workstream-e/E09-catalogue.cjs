// E09: build the research catalogue (JSONL) from the investigations.
"use strict";
const fs = require("fs");
const { load, arch, family } = require("./lib.cjs");
const d = load();
const LANG = ["ja", "en", "ko", "zh-Hans", "zh-Hant"];
const ENTRIES = [];
function add(entry) { ENTRIES.push(entry); }
const now = new Date().toISOString();
// eventId is always present at top level: the attached identifier when known, otherwise null.
const base = (o) => Object.assign({ catalogueVersion: 1, generated: now, rule: "Missing translations or unidentified references alone are never proof that content was cut.", eventId: null }, o);

// rows for every five-member dialogue group
const groups = d.groups.filter(g => g.length === 5 && !arch.isIdList(g[0]));
const hashId = new Map();
for (const [h, ev] of d.events) hashId.set(h, ev.id);
const rowId = (group, line) => "fatesr/170b1e1e.bin/" + group + "/" + String(line).padStart(4, "0");
const lineId = [];
for (const g of groups) for (let i = 0; i < g[0].count; i++) {
  let id = null;
  for (let w = 0; w < g[0].wordCount && !id; w++) { if (g[0].pointerWords.includes(w)) continue; id = hashId.get(g[0].records[i][w]) || null; }
  lineId.push({ group: g[0].entry.index, line: i, id, ja: g[0].strings[i], en: g[1].strings[i], texts: g.map(t => t.strings[i]) });
}

// A. UNTRANSLATED per group
const perGroup = new Map();
for (const r of lineId) {
  if (!perGroup.has(r.group)) perGroup.set(r.group, { jaOnly: 0, enNoJa: 0, total: 0, partial: 0 });
  const o = perGroup.get(r.group);
  o.total++;
  if (r.ja && !r.en) o.jaOnly++;
  if (!r.ja && r.en) o.enNoJa++;
  const nonEmpty = r.texts.filter(t => t).length;
  if (nonEmpty > 0 && nonEmpty < 5) o.partial++;
}
for (const [group, o] of [...perGroup.entries()].sort((a, b) => b[1].jaOnly - a[1].jaOnly)) {
  if (o.jaOnly === 0) continue;
  const first = lineId.find(r => r.group === group && r.ja && !r.en);
  // other-language presence is measured, not assumed (ko / zh-Hans / zh-Hant columns)
  const other = { ko: 0, "zh-Hans": 0, "zh-Hant": 0 };
  for (const r of lineId) if (r.group === group) { if (r.texts[2]) other.ko++; if (r.texts[3]) other["zh-Hans"]++; if (r.texts[4]) other["zh-Hant"]++; }
  const otherLanguagesPresent = other.ko > 0 || other["zh-Hans"] > 0 || other["zh-Hant"] > 0;
  add(base({ id: "untranslated/" + group, category: "UNTRANSLATED", type: "group-summary", group, line: first.line, eventId: first.id,
    lineIds: [rowId(group, first.line)], count: o.jaOnly, groupLines: o.total,
    text: first.ja.slice(0, 60), translations: { ja: true, en: false, otherLanguagesPresent },
    metadata: { eventId: first.id, englishEmptyLines: o.jaOnly, linesWithEnglishButNoJapanese: o.enNoJa, otherLanguageLines: other,
      note: "Japanese present with English empty; other languages may still have text (e.g. Chinese)." },
    evidence: "Japanese non-empty while English is empty on " + o.jaOnly + " of " + o.total + " rows (E01-languages.json); " + (otherLanguagesPresent ? "Korean/Chinese text is present in this group." : "Korean and Chinese are also empty."),
    confidence: "Verified" }));
}
// B. debug / developer strings
const strong = /\[Debug\]|[game text]|[game text]|dummy|ASSERT/i;
const devSeen = new Map();
for (const r of lineId) {
  for (let k = 0; k < 5; k++) {
    const t = r.texts[k];
    if (!t || !strong.test(t)) continue;
    const key = r.group + "|" + t.slice(0, 80);
    if (!devSeen.has(key)) devSeen.set(key, { group: r.group, line: r.line, text: t.slice(0, 80), langs: new Set(), rows: 0, id: r.id });
    const o = devSeen.get(key); o.langs.add(LANG[k]); o.rows++;
  }
}
for (const o of devSeen.values()) {
  add(base({ id: "dev/" + o.group + "/" + o.line, category: "POTENTIALLY UNUSED", type: "debug-string", group: o.group, line: o.line, eventId: o.id,
    lineIds: [rowId(o.group, o.line)], text: o.text, translations: Object.fromEntries(LANG.map(l => [l, o.langs.has(l)])),
    metadata: { eventId: o.id, occurrences: o.rows },
    evidence: "Text matches a developer marker ([Debug]/[game text]/[game text]/dummy/ASSERT). Debug menus may be unreachable in retail builds; no proof either way.",
    confidence: "Verified" }));
}
// C. same ID, different text
const byId = new Map();
for (const r of lineId) { if (!r.id) continue; if (!byId.has(r.id)) byId.set(r.id, []); byId.get(r.id).push(r); }
for (const [id, rs] of byId) {
  const distinctJa = new Set(rs.map(r => r.ja)), distinctEn = new Set(rs.map(r => r.en));
  if (distinctJa.size <= 1 && distinctEn.size <= 1) continue;
  add(base({ id: "alternate/" + id, category: "POTENTIALLY UNUSED", type: "alternate-text", group: rs[0].group, line: rs[0].line, eventId: id,
    lineIds: rs.slice(0, 10).map(r => rowId(r.group, r.line)), text: rs[0].ja.slice(0, 60), translations: { ja: true, en: true },
    metadata: { eventId: id, rows: rs.length, distinctJa: distinctJa.size, distinctEn: distinctEn.size },
    evidence: "The same identifier is attached to rows whose text differs (translation variants, ruby-tag variants or empty rows).",
    confidence: "Verified" }));
}
// D. unreferenced identifiers
const referenced = new Set();
for (const g of groups) for (const t of g) for (const r of t.records) for (let w = 0; w < r.length; w++) { if (t.pointerWords.includes(w)) continue; referenced.add(r[w]); }
for (const g of d.groups) {
  if (g.length !== 5 || !arch.isIdList(g[0])) continue;
  const t = g[0];
  const distinct = new Set(t.strings.filter(s => arch.isIdentifier(s)));
  const un = [...distinct].filter(s => !referenced.has(arch.ktHash(s)));
  if (!un.length) continue;
  // For the TEV list the unreferenced strings are exactly the 50 list positions where the
  // record hash names a different ID: an ordering artifact hypothesis, not a proven disposition.
  const isTevList = g[0].entry.index === 22458;
  add(base({ id: "unreferenced/" + g[0].entry.index, category: isTevList ? "UNKNOWN" : "POTENTIALLY UNUSED", type: "unreferenced-id-list", group: null, line: null,
    lineIds: [], text: "", translations: {},
    metadata: isTevList
      ? { idList: g[0].entry.index, ids: un.slice(0, 200), count: un.length,
          mismatchRows: 50, hashNamesDifferentId: 50,
          namedIdOccursElsewhereInList: 48, namedIdAbsentFromList: ["SCV03006", "SCV03246"],
          typicalListOffset: [-63, -62],
          note: "Every unreferenced TEV string is the list string at a row whose record hash names another ID. 48 of the 50 named IDs occur in the same list (mostly 62-63 rows earlier), so this is consistent with an ordering artifact; the 2 SCV names are cross-family coincidences. The disposition of the affected list positions is not proven." }
      : { idList: g[0].entry.index, ids: un.slice(0, 200), count: un.length },
    evidence: isTevList
      ? "Identifier appears in a companion list but its KT hash never occurs in any dialogue record word; it equals the set of list strings at hash/list mismatch rows (E11), which is an ordering-artifact hypothesis, not proof of unused content."
      : "Identifier appears in a companion list but its KT hash never occurs in any dialogue record word. For SCV/SIV this could mean unused voice/script entries, but voice links are Workstream D territory and are marked Unknown here.",
    confidence: "Verified" }));
}
// E. TEV zzz gaps per minor
const tev = new Set();
for (const s of d.byIndex.get(22458).strings) if (/^TEV\d+_\d+_\d+$/.test(s)) tev.add(s);
const perMinor = new Map();
for (const s of tev) { const [a, b, c] = s.slice(3).split("_").map(Number); const k = a + "_" + b; if (!perMinor.has(k)) perMinor.set(k, new Set()); perMinor.get(k).add(c); }
for (const [k, zs] of perMinor) {
  const z = [...zs].sort((x, y) => x - y);
  const span = z[z.length - 1] - z[0] + 1;
  if (span === z.length) continue;
  add(base({ id: "sequence-gap/TEV" + k, category: "UNKNOWN", type: "sequence-gap", group: null, line: null, lineIds: [],
    text: "", translations: {},
    metadata: { prefix: "TEV" + k, present: z.length, min: z[0], max: z[z.length - 1], missing: span - z.length },
    evidence: "The TEV identifier list is not a contiguous sequence for this minor block. A gap in a naming scheme is not proof that an event is missing.",
    confidence: "Verified" }));
}
// F. all-empty groups
for (const g of groups) {
  if (g.every(t => t.strings.every(s => s === ""))) {
    add(base({ id: "empty-group/" + g[0].entry.index, category: "POTENTIALLY UNUSED", type: "all-empty-group", group: g[0].entry.index, line: 0,
      lineIds: [rowId(g[0].entry.index, 0)], count: g[0].count, text: "", translations: {},
      metadata: { lines: g[0].count, recordSize: g[0].recordSize },
      evidence: "All strings in all five language members are empty.",
      confidence: "Verified" }));
  }
}
// G. identifierless runs in companion groups
for (const group of [20077, 21236, 21470, 22241]) {
  const g = d.groups.find(x => x[0].entry.index === group);
  const t = g[0];
  let start = -1;
  const runs = [];
  for (let i = 0; i <= t.count; i++) {
    let found = false;
    if (i < t.count) for (let w = 0; w < t.wordCount && !found; w++) { if (t.pointerWords.includes(w)) continue; if (d.events.has(t.records[i][w])) found = true; }
    const no = i < t.count && !found;
    if (no && start < 0) start = i;
    if (!no && start >= 0) { runs.push([start, i - 1]); start = -1; }
  }
  for (const [a, b] of runs) {
    const row = lineId.find(r => r.group === group && r.line === a);
    add(base({ id: "no-id/" + group + "/" + a, category: "UNKNOWN", type: "rows-without-identifier", group, line: a,
      lineIds: [rowId(group, a)], count: b - a + 1, text: row ? (row.ja || row.en).slice(0, 60) : "", translations: row ? Object.fromEntries(LANG.map((l, k) => [l, row.texts[k] !== ""])) : {},
      metadata: { run: [a, b] },
      evidence: "Rows in a group with a companion identifier list whose record hash names no identifier.",
      confidence: "Verified" }));
  }
}
// H. cross-work name candidates
for (const r of lineId) {
  if (!r.ja.includes("[game text]")) continue;
  add(base({ id: "crosswork/" + r.group + "/" + r.line, category: "UNKNOWN", type: "cross-work-reference", group: r.group, line: r.line, eventId: r.id,
    lineIds: [rowId(r.group, r.line)], text: r.ja.slice(0, 60), translations: Object.fromEntries(LANG.map((l, k) => [l, r.texts[k] !== ""])),
    metadata: { eventId: r.id, term: "[game text]" },
    evidence: "Distinctive Fate-franchise character name from another work. Could be a cameo, a DLC boss or a historical mention; context does not decide.",
    confidence: "Unknown" }));
}
// unique IDs: entries sharing a base id get a language-signature suffix (ERRATA item 2)
const byBase = new Map();
for (const e of ENTRIES) { if (!byBase.has(e.id)) byBase.set(e.id, []); byBase.get(e.id).push(e); }
for (const [id, list] of byBase) {
  if (list.length === 1) continue;
  const used = new Set();
  for (const e of list) {
    const langs = Object.keys(e.translations || {}).filter(k => e.translations[k]).join("-") || "seq";
    let suffix = "." + langs;
    let n = 2;
    while (used.has(suffix)) suffix = "." + langs + "-" + n++;
    used.add(suffix);
    e.id = id + suffix;
  }
}
// write
const LINES = ENTRIES.map(e => JSON.stringify(e));
fs.writeFileSync("E09-catalogue.jsonl", LINES.join("\n") + "\n");
const cats = new Map();
for (const e of ENTRIES) cats.set(e.category, (cats.get(e.category) || 0) + 1);
console.log("catalogue entries:", ENTRIES.length, JSON.stringify([...cats.entries()]));
const types = new Map();
for (const e of ENTRIES) types.set(e.type, (types.get(e.type) || 0) + 1);
console.log("by type:", JSON.stringify([...types.entries()]));
const ids = new Set(ENTRIES.map(e => e.id));
console.log("unique ids:", ids.size, "of", ENTRIES.length);
console.log("top-level eventId present:", ENTRIES.filter(e => "eventId" in e).length, "non-null:", ENTRIES.filter(e => e.eventId).length);
console.log("wrote E09-catalogue.jsonl");
