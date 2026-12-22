// F12_poc_data.cjs - PoC cutscene data: MV00_03 and candidate TEV00_03 lines.
const fs = require("fs");
const core = require("<DIALOGUE_VIEWER>/arch-core.js");
const p = core.parseArch(fs.readFileSync("<GAME_INSTALL>/ebc8c781/170b1e1e.bin"));
const tev = core.parseTable(p.bytes, p.entries[22458]).strings;
const ja = core.parseTable(p.bytes, p.entries[20077]).strings;
const en = core.parseTable(p.bytes, p.entries[20078]).strings;
const streams = fs.readFileSync("<RESEARCH_ROOT>/workstream-f/stream-ids.csv", "utf8").split(/\r?\n/).slice(1).filter(Boolean).map(l => { const f = l.split(","); return { bank: f[0], index: +f[1], eventId: f[3], family: f[4], idString: f[5], granule: f[8], seconds: f[9], channels: f[10] }; });
const streamById = new Map(); for (const s of streams) { if (!streamById.has(s.eventId)) streamById.set(s.eventId, []); streamById.get(s.eventId).push(s); }
function ktHash(text) { const b = Buffer.from(text, "utf8"); let h = 0, power = 31; for (const x of b) { const s = x > 127 ? x - 256 : x; h = (h + Math.imul(power, s)) >>> 0; power = Math.imul(power, 31) >>> 0; } return h >>> 0; }
const rows = [];
for (let i = 0; i < tev.length; i++) if (tev[i] && tev[i].startsWith("TEV00_03_")) {
  const h = ktHash(tev[i]).toString(16).padStart(8, "0");
  const st = streamById.get(h) || [];
  rows.push({ line: i, id: tev[i], ja: (ja[i] || "").slice(0, 60), en: (en[i] || "").slice(0, 60), streams: st.map(s => s.bank + "#" + s.index + " (" + s.seconds + "s)") });
}
console.log(JSON.stringify({ count: rows.length, rows: rows.slice(0, 40) }, null, 1));
