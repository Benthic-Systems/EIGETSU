// 17_speaker_ref.cjs - test dialogue record columns against kidsobjdb Text-object KTIDs.
const fs = require("fs");
const core = require("<DIALOGUE_VIEWER>/arch-core.js");
const texts = JSON.parse(fs.readFileSync("<RESEARCH_ROOT>/workstream-d/text-objects.json", "utf8"));
const byKtid = new Map(); for (const t of texts) { const k = parseInt(t.ktid, 16) >>> 0; if (!byKtid.has(k)) byKtid.set(k, []); byKtid.get(k).push(t.text); }
const b = fs.readFileSync("<GAME_INSTALL>/ebc8c781/170b1e1e.bin");
const p = core.parseArch(b);
const groups = [[20077, "TEV"], [21470, "SCV"], [22241, "STRTG"], [19436, "ADV"], [21236, "SP"]];
const out = [];
for (const [g, label] of groups) {
  const t = core.parseTable(p.bytes, p.entries[g]);
  const wc = t.wordCount;
  const hits = [];
  const perCol = {};
  for (let i = 0; i < t.count; i++) {
    for (let w = 0; w < wc; w++) {
      const v = t.records[i][w] >>> 0;
      if (byKtid.has(v)) hits.push({ line: i, word: w, ktid: v.toString(16), text: byKtid.get(v) });
      const lo = v & 0xffff, hi = v >>> 16;
      if (byKtid.has(lo)) hits.push({ line: i, word: w, half: "lo", ktid: lo.toString(16), text: byKtid.get(lo) });
      if (byKtid.has(hi)) hits.push({ line: i, word: w, half: "hi", ktid: hi.toString(16), text: byKtid.get(hi) });
    }
  }
  for (const h of hits) { const k = "w" + h.word + (h.half ? "." + h.half : ""); perCol[k] = (perCol[k] || 0) + 1; }
  out.push({ group: g, label, count: t.count, recordSize: t.recordSize, pointerWords: t.pointerWords, hits: hits.length, perCol, examples: hits.slice(0, 12) });
}
fs.writeFileSync("<RESEARCH_ROOT>/workstream-d/speaker-ref.json", JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
