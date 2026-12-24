// 29_name_table_index.cjs - are the u16 dialogue columns indices into name tables 21247/21250/21251?
const fs = require("fs");
const core = require("<DIALOGUE_VIEWER>/arch-core.js");
const p = core.parseArch(fs.readFileSync("<GAME_INSTALL>/ebc8c781/170b1e1e.bin"));
let out = "";
const nameTables = [21247, 21250, 21251, 21240];
const indexSets = {};
for (const idx of nameTables) {
  const t = core.parseTable(p.bytes, p.entries[idx]);
  const nonEmpty = [];
  for (let i = 0; i < t.strings.length; i++) if (t.strings[i]) nonEmpty.push([i, t.strings[i]]);
  indexSets[idx] = new Set(nonEmpty.map(([i]) => i));
  out += "=== " + idx + " count=" + t.count + " R=" + t.recordSize + " nonEmpty=" + nonEmpty.length + "\n" + nonEmpty.map(([i, s]) => i + "\t" + JSON.stringify(s)).join("\n") + "\n";
}
const groups = [[20077, "TEV"], [21470, "SCV"], [22241, "STRTG"], [19436, "ADV"]];
for (const [g, label] of groups) {
  const t = core.parseTable(p.bytes, p.entries[g]);
  out += "\n=== group " + g + " (" + label + ")\n";
  for (let w = 0; w < t.wordCount; w++) {
    if (t.pointerWords.includes(w)) continue;
    const his = new Set(), los = new Set();
    for (const rec of t.records) { his.add(rec[w] >>> 16); los.add(rec[w] & 0xffff); }
    for (const [half, set] of [["hi", his], ["lo", los]]) {
      for (const idx of nameTables) {
        const inter = [...set].filter(v => indexSets[idx].has(v));
        if (inter.length) out += "w" + w + "." + half + " distinct=" + set.size + " overlaps " + idx + ": " + inter.length + " -> " + inter.slice(0, 20).join(",") + "\n";
      }
    }
  }
}
fs.writeFileSync("<RESEARCH_ROOT>/workstream-d/name-table-index.txt", out, "utf8");
console.log(out.split("\n").filter(l => l.startsWith("w") || l.startsWith("===")).slice(0, 80).join("\n"));
