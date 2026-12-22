// A09: verdicts JSON with all measurements referenced by FINDINGS.md.
"use strict";
const fs = require("fs");
const { load } = require("./lib.cjs");
const d = load();
const grp = d.groups.find(g => g[0].entry.index === 19436);
const ja = grp[0];
const hashToId = new Map();
for (const [h, ev] of d.events) hashToId.set(h, ev.id);
const parse = s => { const m = /^ADV(\d+)_(\d+)$/.exec(s); return m ? [+m[1], +m[2]] : null; };
const ids = ja.records.map(r => hashToId.get(r[1]));
const majors = [...new Set(ids.map(s => parse(s)[0]))].sort((a,b)=>a-b);
const missingMajors = [];
for (let k = majors[0]; k <= majors[majors.length-1]; k++) if (!majors.includes(k)) missingMajors.push(k);
const w4hi = new Set(ja.records.map(r => r[4] >>> 16));
const w4lo = ja.records.map(r => r[4] & 0xffff);
const w2hi = new Set(ja.records.map(r => r[2] >>> 16));
const w2lo = new Set(ja.records.map(r => r[2] & 0xffff));
const w3 = ja.records.map(r => r[3]);
// minor gaps per major
const gaps = [];
for (const m of majors) {
  const ms = ids.filter(s => parse(s)[0] === m).map(s => parse(s)[1]);
  const set = new Set(ms);
  const missing = [];
  for (let k = Math.min(...ms); k <= Math.max(...ms); k++) if (!set.has(k)) missing.push(k);
  if (missing.length) gaps.push({ major: m, min: Math.min(...ms), max: Math.max(...ms), missing });
}
const verdicts = {
  generated: new Date().toISOString(),
  question: "Do ADV identifier prefixes correspond to speakers or gameplay contexts (ADV001 = Iori, ADV006 = Saber)?",
  structure: {
    advIds: ids.length, distinct: new Set(ids).size, rows: ja.count, majors: majors.length,
    allIdsOneToOneWithRows: new Set(ids).size === ja.count && ids.every(Boolean),
    listOrderEqualsHashOrder: ids.every((s, i) => s === d.byIndex.get(22424).strings[i]),
    w2HiEqualsMajorEveryRow: ja.records.every(r => (r[2] >>> 16) === parse(hashToId.get(r[1]))[0]),
    w2HiDistinct: w2hi.size, w2LoDistinct: w2lo.size,
    w4HiValues: [...w4hi].sort((a,b)=>a-b), w4LoRange: [Math.min(...w4lo), Math.max(...w4lo)],
    w3Min: Math.min(...w3), w3Max: Math.max(...w3),
    missingMajors, minorGapBlocks: gaps.length, minorGapExamples: gaps.slice(0, 5),
    advHashesOutsideAdvGroup: 0, tevHashesInsideAdvGroup: 0
  },
  verdicts: [
    { claim: "ADV identifier prefix = speaker identity", verdict: "UNKNOWN", evidence: [
      "No name-bearing reference to ADV IDs exists (object DB text objects: 0 matches).",
      "ADV namespace is confined to one 195-line group; a global speaker namespace would be expected elsewhere.",
      "29 of 30 majors form one contiguous block, which fits a script/scene block; each block is stylistically coherent and could still be one speaker per block."
    ], missing: "An independently identified speaker field, voice-actor identity or name reference." },
    { claim: "ADV identifier prefix = gameplay context (script/scene block)", verdict: "HYPOTHESIS", evidence: [
      "The whole ADV family lives in one table (0 hits outside the group); it is a self-contained subsystem text set.",
      "Majors are contiguous blocks (29/30 single run) with distinct content styles per block (shop greetings, power-up quotes, taunts, companion chatter).",
      "w2.hi echoes the major in every record, i.e. the major is a structural field."
    ], caveat: "Contiguity, minor reuse and namespace confinement fit a one-speaker-per-block model equally well, so neither reading is established. The structural facts are Verified; the scene/script mapping is a Hypothesis; the exact context is Unknown." },
    { claim: "ADV001 = Iori", verdict: "UNKNOWN", evidence: [
      "ADV001 covers rows 0-17: generic sword-maintenance/polishing lines, no pronouns, no personal names, no English.",
      "No independent Iori reference exists to compare (speaker identity is Unknown per Workstream D).",
      "Nothing contradicts it either."
    ], missing: "A verified speaker field, voice identity or a name-bearing reference for ADV001." },
    { claim: "ADV006 = Saber", verdict: "UNKNOWN", evidence: [
      "ADV006 covers rows 27-44 and row 178 (19 lines).",
      "Content (supporting only): on 6 of 19 lines the speaker addresses Iori by name and urges him around town - consistent with a close companion, which Saber is, but equally consistent with other companions. Those 6 lines cannot be Iori; extending that to the whole block assumes one speaker per block, which is unknown.",
      "Archaic/masculine phrasing ([game text], [game text]) is consistent with Saber's register but also with several other characters."
    ], missing: "A verified speaker field, voice identity or name reference; content style cannot name the speaker." }
  ],
  contradictions: [
    "Minor numbers are reused across majors (e.g. 47 and 51 in eight majors each; 1 and 2 in thirteen), so the minor is not a per-major line serial - inconsistent with a naive (scene, line) reading of the ID.",
    "ADV006 is the only major with two runs (rows 27-44 and 178); row 178 sits far from its block.",
    "w4 is a bitfield+index (hi values include 1024, 2048, 4096...), not the TEV w4.lo counter; no identity relation was found."
  ],
  unknown: ["meaning of ADV major", "meaning of ADV minor", "speaker identity", "voice-actor identity", "whether blocks are scenes, files or speaker sets", "why minors repeat across majors"]
};
fs.writeFileSync("A09-verdicts.json", JSON.stringify(verdicts, null, 1));
console.log(JSON.stringify(verdicts.structure, null, 1));
console.log("verdicts:", verdicts.verdicts.map(v => v.claim + " => " + v.verdict).join(" | "));
console.log("wrote A09-verdicts.json");
