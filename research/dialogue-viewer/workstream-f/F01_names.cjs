// F01_names.cjs - dump name-bearing groups and scan all tables for MV/BGM/SE/voice-like strings.
const fs = require("fs");
const core = require("<DIALOGUE_VIEWER>/arch-core.js");
const p = core.parseArch(fs.readFileSync("<GAME_INSTALL>/ebc8c781/170b1e1e.bin"));
const outDir = "<RESEARCH_ROOT>/workstream-f";
let out = "";
for (const idx of [19712, 19719, 19650, 19651, 21231, 18470]) {
  const t = core.parseTable(p.bytes, p.entries[idx]);
  const nonEmpty = [];
  for (let i = 0; i < t.strings.length; i++) if (t.strings[i]) nonEmpty.push([i, t.strings[i]]);
  out += "=== entry " + idx + " count=" + t.count + " R=" + t.recordSize + " nonEmpty=" + nonEmpty.length + "\n";
  out += nonEmpty.slice(0, 400).map(([i, s]) => i + "\t" + JSON.stringify(s)).join("\n") + "\n\n";
}
// all short strings that look like asset ids/names
const pat = /^(MV|BGM|SE|VO|VOICE|SOUND|STR|CUT|EV|EVENT|CH|SP|NR|BT|ADV|SCV|STRTG|TEV)/;
const byPrefix = new Map();
for (const e of p.entries) {
  const t = core.parseTable(p.bytes, e); if (!t) continue;
  for (const s of t.strings) {
    const m = pat.exec(s);
    if (!m) continue;
    const k = m[1];
    if (!byPrefix.has(k)) byPrefix.set(k, new Map());
    const m2 = byPrefix.get(k);
    if (!m2.has(s) && m2.size < 3000) m2.set(s, e.index);
  }
}
out += "=== prefix families ===\n";
for (const [k, m] of [...byPrefix.entries()].sort()) out += k + " distinct=" + m.size + " sample=" + JSON.stringify([...m.keys()].slice(0, 30)) + "\n";
fs.writeFileSync(outDir + "/names-dump.txt", out, "utf8");
console.log(out.split("\n").filter(l => l.startsWith("===") || /^(MV|BGM|SE|VO|VOICE|SOUND|CUT|EV)/.test(l)).slice(0, 60).join("\n"));
