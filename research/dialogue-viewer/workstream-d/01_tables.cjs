// 01_tables.cjs - full table inventory of the FSR text container.
// Read-only. Usage: node 01_tables.cjs <arch-file> <out.jsonl>
const fs = require("fs");
const path = require("path");
const core = require("<DIALOGUE_VIEWER>/arch-core.js");

const [, , archPath, outPath] = process.argv;
if (!archPath || !outPath) { console.error("usage: node 01_tables.cjs <arch> <out.jsonl>"); process.exit(2); }
const bytes = fs.readFileSync(archPath);
const parsed = core.parseArch(bytes);
const out = fs.createWriteStream(outPath, { encoding: "utf8" });
let tables = 0;
for (const entry of parsed.entries) {
  const t = core.parseTable(parsed.bytes, entry);
  if (!t) continue;
  tables++;
  const nonEmpty = t.strings.filter(s => s && s !== "0");
  const sample = [];
  for (const s of nonEmpty) { if (sample.length < 8) sample.push(s.slice(0, 80)); else break; }
  const evidence = {};
  for (const s of t.strings) { const c = core.classify(s); evidence[c] = (evidence[c] || 0) + 1; }
  out.write(JSON.stringify({
    index: entry.index, count: t.count, recordSize: t.recordSize, wordCount: t.wordCount,
    pointerWords: t.pointerWords, field8: t.field8, field12: t.field12,
    isIdList: core.isIdList(t), distinctNonEmpty: new Set(nonEmpty).size,
    sample, evidence
  }) + "\n");
}
out.end();
console.log(JSON.stringify({ entries: parsed.count, textTables: tables }));
