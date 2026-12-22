// 26_w2_families.cjs - for each dialogue group, which ID list do its w2 hashes resolve to?
const fs = require("fs");
const core = require("<DIALOGUE_VIEWER>/arch-core.js");
function ktHash(text) { const bytes = Buffer.from(text, "utf8"); let h = 0, power = 31; for (const b of bytes) { const s = b > 127 ? b - 256 : b; h = (h + Math.imul(power, s)) >>> 0; power = Math.imul(power, 31) >>> 0; } return h >>> 0; }
const p = core.parseArch(fs.readFileSync("<GAME_INSTALL>/ebc8c781/170b1e1e.bin"));
const index = new Map();
for (const e of p.entries) {
  const t = core.parseTable(p.bytes, e); if (!t) continue;
  for (const s of t.strings) { if (!s || s === "0") continue; const h = ktHash(s); if (!index.has(h)) index.set(h, []); const a = index.get(h); if (a.length < 4) a.push({ table: e.index, s: s.slice(0, 40) }); }
}
const groups = [[20077, "TEV 13000", 1], [21470, "SCV 10005", 1], [22241, "STRTG 915", 0], [19436, "ADV 195", 0], [21236, "SP 1141", 0]];
const out = [];
for (const [g, label, ptr] of groups) {
  const t = core.parseTable(p.bytes, p.entries[g]);
  const tally = new Map(); let resolved = 0, unresolved = 0;
  for (let i = 0; i < t.count; i++) {
    const w2 = t.records[i][2] >>> 0;
    const hit = index.get(w2);
    if (hit) { resolved++; for (const h of hit) { const k = h.table + ":" + h.s.slice(0, 6); tally.set(k, (tally.get(k) || 0) + 1); } }
    else unresolved++;
  }
  out.push({ group: g, label, lines: t.count, resolved, unresolved, top: [...tally.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8) });
}
console.log(JSON.stringify(out, null, 1));
