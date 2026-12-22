// SPDX-License-Identifier: GPL-3.0-only
// Imports Fate/Samurai Remnant text from the local ARCH container into the
// Dialogue Archive format. Game files stay on this machine; nothing is
// committed.
//
// Usage:
//   node import.cjs --game-dir "E:\SteamLibrary\steamapps\common\FateSamuraiRemnant"
//   node import.cjs --arch "...\ebc8c781\170b1e1e.bin" --out collection.json
//
// Outputs (defaults under tools/dialogue-viewer/local-data/, which is ignored):
//   <out>              viewer collection (id, ja, en, order, source)
//   <out>.meta.jsonl   every line of every language group with the complete
//                      record words, pointer values and text
//   <out>.report.json  coverage report with verified, strongly supported,
//                      hypothetical and unresolved findings

"use strict";

const fs = require("node:fs");
const path = require("node:path");
const arch = require("./arch.cjs");

const VIEWER_ROOT = path.resolve(__dirname, "..", "..");
const LANGUAGES = ["ja", "en", "ko", "zh-Hans", "zh-Hant"];

function parseArgs(argv) {
  const options = { gameDir: null, arch: null, out: null, report: null, meta: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = argv[i + 1];
    if (arg === "--game-dir") { options.gameDir = value; i++; }
    else if (arg === "--arch") { options.arch = value; i++; }
    else if (arg === "--out") { options.out = value; i++; }
    else if (arg === "--report") { options.report = value; i++; }
    else if (arg === "--meta") { options.meta = value; i++; }
    else if (arg === "--help" || arg === "-h") { options.help = true; }
    else throw new Error("Unknown argument " + arg + ".");
  }
  return options;
}

// The text container is found by signature, not by name, because its hashed
// name can change between game versions.
function findTextArchives(gameDir) {
  const folders = [path.join(gameDir, "ebc8c781"), gameDir];
  const found = [];
  for (const folder of folders) {
    if (!fs.existsSync(folder)) continue;
    for (const name of fs.readdirSync(folder)) {
      if (!name.toLowerCase().endsWith(".bin")) continue;
      const file = path.join(folder, name);
      if (!fs.statSync(file).isFile()) continue;
      const handle = fs.openSync(file, "r");
      const magic = Buffer.alloc(4);
      try { fs.readSync(handle, magic, 0, 4, 0); } finally { fs.closeSync(handle); }
      if (magic.toString("latin1") === arch.ARCH_MAGIC) found.push(file);
    }
  }
  return found;
}

// Splits one line's records into values shared by every language variant and
// per-variant pointer values and deviations. Reconstructing is lossless:
// a word is shared when it is not null, else it is the member's pointer when
// that word is its pointer field, else the member's diff value.
// Event IDs (TEV00_00_000, BT00_00_000, ADV001_001, MV..., CH..., SP...,
// NR..., SIV...) are stored as plain strings in companion tables, and dialogue
// records reference them through the KT name hash of the ID. The hash is the
// authoritative key: the TEV list order differed from the dialogue order on
// 50 of 13,000 rows on the verified install.
// Companion ID lists (TEV/BT/ADV/SCV/STRTG/...) are recognized by the shared
// arch.isIdList heuristic. Groups of such tables stay in the metadata and
// report but are never emitted as dialogue lines.
const isIdList = arch.isIdList;

function eventIndex(tables) {
  const map = new Map();
  for (const table of tables) {
    for (const text of table.strings) {
      if (!arch.isIdentifier(text)) continue;
      const hash = arch.ktHash(text);
      if (!map.has(hash)) map.set(hash, text);
    }
  }
  return map;
}

function describeLine(group, line, events) {
  // A group may mix record sizes, so the widest member decides how many words
  // are serialized; narrower members contribute nulls instead of losing them.
  const wordCount = Math.max(...group.map(table => table.wordCount));
  const members = group.map((table, position) => {
    const pointerWord = table.pointerWords.length === 1 ? table.pointerWords[0] : -1;
    return {
      entry: table.entry.index,
      name: table.entry.name,
      language: group.length === arch.GROUP_SIZE ? LANGUAGES[position] : "unknown",
      position,
      text: table.strings[line],
      pointerWord,
      words: table.records[line]
    };
  });
  const shared = [];
  for (let w = 0; w < wordCount; w++) {
    const values = members.map(member => (member.words[w] === undefined ? null : member.words[w]));
    const isPointer = members.some(member => member.pointerWord === w);
    shared.push(isPointer || !values.every(value => value === values[0]) ? null : values[0]);
  }
  const described = members.map(member => {
    const diff = {};
    for (let w = 0; w < wordCount; w++) {
      if (w === member.pointerWord || shared[w] !== null) continue;
      diff[w] = member.words[w] === undefined ? null : member.words[w];
    }
    return {
      entry: member.entry,
      language: member.language,
      text: member.text,
      pointerWord: member.pointerWord,
      pointer: member.pointerWord >= 0 ? member.words[member.pointerWord] : null,
      diff
    };
  });
  const agree = described.every(member => Object.keys(member.diff).length === 0);
  let event = null;
  for (const member of members) {
    for (let w = 0; w < wordCount && !event; w++) {
      if (w === member.pointerWord) continue;
      event = events.get(member.words[w]) || null;
    }
    if (event) break;
  }
  return { shared, members: described, agree, event };
}

function summarizeGroup(group, events) {
  const first = group[0];
  const members = group.map((table, position) => ({
    entry: table.entry.index,
    name: table.entry.name,
    language: group.length === arch.GROUP_SIZE ? LANGUAGES[position] : "unknown",
    recordSize: table.recordSize,
    pointerWords: table.pointerWords,
    evidence: arch.languageEvidence(table)
  }));
  let metadataAgree = 0, metadataDiffer = 0;
  let both = 0, jaOnly = 0, enOnly = 0, bothEmpty = 0, eventLines = 0;
  const lines = [];
  for (let i = 0; i < first.count; i++) {
    const line = describeLine(group, i, events);
    if (line.agree) metadataAgree++; else metadataDiffer++;
    if (line.event) eventLines++;
    const ja = group.length === arch.GROUP_SIZE ? line.members[0].text : "";
    const en = group.length === arch.GROUP_SIZE ? line.members[1].text : "";
    if (ja && en) both++;
    else if (ja) jaOnly++;
    else if (en) enOnly++;
    else bothEmpty++;
    lines.push(line);
  }
  return {
    summary: {
      start: first.entry.index,
      members: members.length,
      count: first.count,
      recordSizes: members.map(m => m.recordSize),
      kind: isIdList(first) ? "id-list" : "dialogue",
      pointerWords: members.map(m => m.pointerWords),
      languages: members.map(m => m.language),
      languageEvidence: members.map(m => m.evidence),
      metadataAgreeLines: metadataAgree,
      metadataDifferLines: metadataDiffer,
      eventLines,
      text: { both, jaOnly, enOnly, bothEmpty }
    },
    members, lines
  };
}

function toCollection(groups, sourceName) {
  const entries = [];
  let order = 0;
  for (const group of groups) {
    if (group.length !== arch.GROUP_SIZE) continue;
    if (isIdList(group[0])) continue;
    for (let i = 0; i < group[0].count; i++) {
      const ja = group[0].strings[i];
      const en = group[1].strings[i];
      // The viewer requires displayable text; whitespace-only and bare-number
      // placeholder lines stay in the metadata sidecar. Strings are never trimmed.
      if (arch.isPlaceholder(ja) && arch.isPlaceholder(en)) continue;
      entries.push({
        id: "fatesr/" + sourceName + "/" + group[0].entry.index + "/" + String(i).padStart(4, "0"),
        ja, en, order: order++,
        source: sourceName + "#" + group[0].entry.index
      });
    }
  }
  return { version: 1, name: "Fate/Samurai Remnant · " + sourceName, sample: false, entries };
}

function importArchive(file, options) {
  const parsed = arch.parseArch(fs.readFileSync(file));
  const sourceName = path.basename(file);
  const tables = arch.tableEntries(parsed);
  const events = eventIndex(tables);
  const groups = arch.languageGroups(tables);
  const summaries = [];
  const metaLines = [];
  let eventLines = 0;
  let collectionEventLines = 0;
  for (const group of groups) {
    const { summary, lines } = summarizeGroup(group, events);
    summaries.push(summary);
    eventLines += summary.eventLines;
    for (let i = 0; i < lines.length; i++) {
      // Same rule as the collection: five-member group, not an ID list, and
      // Japanese or English text after trimming.
      if (group.length === arch.GROUP_SIZE && !isIdList(group[0]) && lines[i].event &&
          !(arch.isPlaceholder(group[0].strings[i]) && arch.isPlaceholder(group[1].strings[i]))) collectionEventLines++;
      metaLines.push(JSON.stringify({
        id: "fatesr/" + sourceName + "/" + group[0].entry.index + "/" + String(i).padStart(4, "0"),
        group: group[0].entry.index,
        line: i,
        event: lines[i].event,
        words: lines[i].shared,
        members: lines[i].members
      }));
    }
  }
  const collection = toCollection(groups, sourceName);
  const out = options.out;
  const metaPath = options.meta || out.replace(/\.json$/i, "") + ".meta.jsonl";
  const reportPath = options.report || out.replace(/\.json$/i, "") + ".report.json";
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(collection, null, 1));
  fs.writeFileSync(metaPath, metaLines.join("\n") + "\n");
  const multi = summaries.filter(group => group.members > 1);
  const pairLines = multi.reduce((n, group) => n + group.count, 0);
  const enOnly = multi.reduce((n, group) => n + group.text.enOnly, 0);
  const jaOnly = multi.reduce((n, group) => n + group.text.jaOnly, 0);
  const sizeTotals = {};
  for (const table of tables) sizeTotals[table.recordSize] = (sizeTotals[table.recordSize] || 0) + 1;
  const pointerAmbiguous = tables.filter(t => t.pointerWords.length !== 1).length;
  const report = {
    generated: new Date().toISOString(),
    tool: "fatesr-arch-import",
    source: { file, bytes: parsed.bytes.length, entries: parsed.entries.length },
    tables: { parsed: tables.length, recordSizes: sizeTotals, withoutSinglePointer: pointerAmbiguous },
    groups: {
      total: groups.length,
      multiMember: multi.length,
      byMemberCount: summaries.reduce((m, g) => (m[g.members] = (m[g.members] || 0) + 1, m), {}),
      lines: multi.reduce((n, g) => n + g.count, 0)
    },
    collection: { entries: collection.entries.length },
    events: { distinctIds: events.size, linesWithEvent: eventLines, collectionLines: collectionEventLines },
    coverage: {
      verified: [
        "ARCH header, index layout and bounds (all entries point inside the payload area).",
        "Text table layout: [count][string bytes][field8][field12][count records][exactly count NUL-terminated UTF-8 strings].",
        "Record size is a multiple of 4 and equals (size - 16 - string bytes) / count.",
        "Every text record holds a u32 self-relative pointer to its own string (record address + field address + value = string address).",
        "Consecutive equal-count text resources are the same message set in five languages; counts are equal by construction, not by chance."
      ],
      stronglySupported: [
        "Member order is Japanese, English, Korean, Simplified Chinese, Traditional Chinese (script evidence: kana, Latin, Hangul, Han).",
        "Lines are parallel by index: outside the pointer field the records agree line by line across languages in nearly all groups, and translated text sits at the same index as its source (English is non-empty where Japanese is empty in " + enOnly + " of " + pairLines + " positions).",
        "Empty strings are placeholders for untranslated lines, not missing rows."
      ],
      hypothesis: [
        "The 32-bit non-pointer identifier in R=20 records (and the first word in R=24 records) is a stable per-line key or a hash of one; its algorithm is unknown.",
        "The u16 fields may be context identifiers (speaker, scene or category) and the increasing u16 may be a voice offset or timing.",
        "The 13,000-entry TEV00_00_000 list in entries 22458-22462 may correspond row by row to the 13,000-line dialogue table at 20077-20081; this is untested against audio."
      ],
      unresolved: [
        "Speaker, chapter, scene, dialogue sequence and voice references are not exposed in a verified form.",
        "The meaning of field8/field12, of the u16 columns and of the non-pointer 32-bit identifiers.",
        "Whether TEV identifiers name Talk Events, Text Events or something else.",
        "Why one 16-byte-record table stores its pointer at word 2 and the 24-byte-record tables at word 1."
      ]
    },
    groupDetails: summaries
  };
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 1));
  console.log("Imported " + collection.entries.length + " paired lines from " + sourceName + " (" + groups.length + " language groups) into " + out + ".");
  console.log("Metadata: " + metaPath);
  console.log("Report: " + reportPath);
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log("Usage: node import.cjs --game-dir <install> [--out <json>] [--report <json>] [--meta <jsonl>]");
    console.log("       node import.cjs --arch <170b1e1e.bin> [--out <json>] [--report <json>] [--meta <jsonl>]");
    return;
  }
  let archives = options.arch ? [options.arch] : [];
  if (!archives.length && options.gameDir) archives = findTextArchives(options.gameDir);
  if (!archives.length) throw new Error("No ARCH text container was found. Pass --arch or --game-dir.");
  // One explicit output path cannot hold several archives: each import would
  // overwrite the previous one.
  if (archives.length > 1 && (options.out || options.report || options.meta)) {
    throw new Error("--out, --report and --meta need a single ARCH container, but " + archives.length + " were found. Omit them to write one output per archive.");
  }
  for (const file of archives) {
    const base = path.join(VIEWER_ROOT, "local-data", "fatesr-dialogue");
    const out = options.out || (archives.length === 1 ? base + ".json" : base + "-" + path.basename(file) + ".json");
    importArchive(file, { out, report: options.report, meta: options.meta });
  }
}

main();
