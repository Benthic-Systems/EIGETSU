// 27_word_resolve.cjs - which record word carries companion IDs, per record layout?
const fs = require("fs");
const core = require("<DIALOGUE_VIEWER>/arch-core.js");
function ktHash(text) { const bytes = Buffer.from(text, "utf8"); let h = 0, power = 31; for (const b of bytes) { const s = b > 127 ? b - 256 : b; h = (h + Math.imul(power, s)) >>> 0; power = Math.imul(power, 31) >>> 0; } return h >>> 0; }
const p = core.parseArch(fs.readFileSync("<GAME_INSTALL>/ebc8c781/170b1e1e.bin"));
const index = new Map();
for (const e of p.entries) {
  const t = core.parseTable(p.bytes, e); if (!t) continue;
  for (const s of t.strings) { if (!s || s === "0") continue; const h = ktHash(s); if (!index.has(h)) index.set(h, []); const a = index.get(h); if (a.length < 2) a.push(e.index); }
}
const tables = []; for (const e of p.entries) { const t = core.parseTable(p.bytes, e); if (t) tables.push(t); }
const groups = core.languageGroups(tables);
const out = [];
for (const g of groups) {
  if (g.length !== 5) continue;
  const t = g[0];
  if (t.recordSize <= 4) continue;
  const words = [];
  for (let w = 0; w < t.wordCount; w++) {
    if (t.pointerWords.includes(w)) continue;
    let resolved = 0; const src = new Map();
    for (const rec of t.records) { const v = rec[w] >>> 0; const hit = index.get(v); if (hit) { resolved++; for (const s of hit) src.set(s, (src.get(s) || 0) + 1); } }
    words.push({ word: w, resolved, top: [...src.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3) });
  }
  words.sort((a, b) => b.resolved - a.resolved);
  out.push({ start: t.entry.index, count: t.count, recordSize: t.recordSize, pointerWords: t.pointerWords, best: words[0], all: words });
}
console.log(JSON.stringify(out.map(o => ({ start: o.start, count: o.count, R: o.recordSize, ptr: o.pointerWords, bestWord: o.best.word, resolved: o.best.resolved, top: o.best.top })), null, 1));
