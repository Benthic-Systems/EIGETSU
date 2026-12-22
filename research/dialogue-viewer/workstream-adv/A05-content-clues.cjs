// A05: content-based supporting clues per ADV major (Hypothesis only).
"use strict";
const { load } = require("./lib.cjs");
const d = load();
const grp = d.groups.find(g => g[0].entry.index === 19436);
const ja = grp[0], en = grp[1];
const hashToId = new Map();
for (const [h, ev] of d.events) hashToId.set(h, ev.id);
const parse = s => { const m = /^ADV(\d+)_(\d+)$/.exec(s); return m ? [+m[1], +m[2]] : null; };
const majors = new Map();
for (let i = 0; i < ja.count; i++) {
  const id = hashToId.get(ja.records[i][1]);
  const p = parse(id);
  if (!p) continue;
  if (!majors.has(p[0])) majors.set(p[0], []);
  majors.get(p[0]).push({ row: i, id, ja: ja.strings[i], en: en.strings[i] });
}
const pronouns = ["[game text]", "[game text]", "[game text]", "[game text]", "[game text]", "[game text]", "[game text]", "[game text]", "[game text]", "[game text]", "[game text]", "[game text]"];
// kanji, katakana and mixed forms, so a katakana-only mention (e.g. [game text]) is not missed
const names = ["[game text]", "[game text]", "[game text]", "[game text]", "[game text]", "[game text]", "[game text]", "[game text]", "[game text]", "[game text]", "[game text]", "[game text]", "[game text]", "[game text]", "[game text]", "[game text]", "[game text]", "[game text]", "[game text]", "[game text]", "[game text]", "[game text]", "[game text]", "[game text]", "[game text]", "[game text]"];
const summary = [];
for (const [k, rows] of [...majors.entries()].sort((a, b) => a[0] - b[0])) {
  const text = rows.map(r => r.ja).join("");
  const pron = Object.fromEntries(pronouns.map(p => [p, (text.match(new RegExp(p, "g")) || []).length]).filter(([, c]) => c));
  const nm = Object.fromEntries(names.map(n => [n, (text.match(new RegExp(n, "g")) || []).length]).filter(([, c]) => c));
  const enCount = rows.filter(r => r.en).length;
  summary.push({ major: k, rows: rows.length, rowsWithEn: enCount, pronouns: pron, names: nm, sample: rows.slice(0, 2).map(r => [r.row, r.ja.slice(0, 24), r.en.slice(0, 24)]) });
}
for (const s of summary) console.log(JSON.stringify(s));
require("fs").writeFileSync("A05-content-clues.json", JSON.stringify(summary, null, 1));
console.log("wrote A05-content-clues.json");
