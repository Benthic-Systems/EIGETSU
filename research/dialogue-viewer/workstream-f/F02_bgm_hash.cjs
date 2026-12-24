// F02_bgm_hash.cjs - hash-preimage probes: BGM/SE/voice naming conventions vs KTSR sound ids;
// MV names vs movie file ids.
const fs = require("fs");
const path = require("path");
const core = require("<DIALOGUE_VIEWER>/arch-core.js");
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
function ktHash(text) { const bytes = Buffer.from(text, "utf8"); let h = 0, power = 31; for (const b of bytes) { const s = b > 127 ? b - 256 : b; h = (h + Math.imul(power, s)) >>> 0; power = Math.imul(power, 31) >>> 0; } return h >>> 0; }
// sound ids from .srsa
const srsa = []; walk("<EXTRACTION_ROOT>", ".srsa", srsa);
const soundIds = new Set();
for (const f of srsa) {
  const buf = fs.readFileSync(f);
  if (buf.toString("latin1", 0, 4) !== "ASRS" || buf.toString("latin1", 16, 20) !== "KTSR") continue;
  const end = 16 + buf.readUInt32LE(16 + 0x18); let at = 16 + 0x40;
  while (at + 8 <= end) { const type = buf.readUInt32BE(at), size = buf.readUInt32LE(at + 4); if (size < 8 || at + size > end) break; if (type === 0xC5CCCB70) soundIds.add(buf.readUInt32LE(at + 8)); at += size; }
}
fs.writeFileSync("<RESEARCH_ROOT>/workstream-f/sound-ids-srsa.txt", [...soundIds].map(x => x.toString(16).padStart(8, "0")).join("\n"), "utf8");
// naming candidates
const hits = [];
const forms = [
  ["BGM", n => "BGM" + String(n).padStart(n >= 1000 ? 4 : 3, "0")],
  ["bgm", n => "bgm" + String(n).padStart(n >= 1000 ? 4 : 3, "0")],
  ["BGM_", n => "BGM_" + String(n).padStart(3, "0")],
  ["bgm_", n => "bgm_" + String(n).padStart(3, "0")],
  ["BGM", n => "BGM" + n],
  ["SE", n => "SE" + String(n).padStart(3, "0")],
  ["se", n => "se" + String(n).padStart(3, "0")],
  ["VOICE", n => "VOICE" + String(n).padStart(3, "0")],
  ["VO", n => "VO" + String(n).padStart(3, "0")],
  ["vo", n => "vo" + String(n).padStart(3, "0")],
  ["VO_", n => "VO_" + String(n).padStart(3, "0")],
  ["MV", n => "MV" + String(n).padStart(3, "0")]
];
for (const [label, fn] of forms) for (let n = 0; n <= 2000; n++) { const s = fn(n); if (soundIds.has(ktHash(s))) hits.push({ form: label, n, string: s, hash: ktHash(s).toString(16) }); }
// MV names from the text container vs movie ids
const p = core.parseArch(fs.readFileSync("<GAME_INSTALL>/ebc8c781/170b1e1e.bin"));
const mv = new Set();
for (const e of p.entries) { const t = core.parseTable(p.bytes, e); if (!t) continue; for (const s of t.strings) if (/^MV\d/.test(s)) mv.add(s); }
const movieIds = new Set(fs.readdirSync("<GAME_INSTALL>/ebc8c781").filter(n => /^[0-9a-f]{8}\.bin$/.test(n)).map(n => parseInt(n.slice(0, 8), 16)));
const mvHits = [...mv].filter(s => movieIds.has(ktHash(s)));
const mvUnmatched = [...mv].filter(s => !movieIds.has(ktHash(s)));
const movieUnnamed = [...movieIds].filter(id => ![...mv].some(s => ktHash(s) === id));
const out = { soundIds: soundIds.size, namingHits: hits, mvNames: mv.size, movieFiles: movieIds.size, mvNamesMatchingMovies: mvHits.length, mvUnmatched: mvUnmatched.length, moviesWithoutName: movieUnnamed.length, mvSample: mvHits.slice(0, 20), unmatchedSample: mvUnmatched.slice(0, 10) };
fs.writeFileSync("<RESEARCH_ROOT>/workstream-f/bgm-mv-hash.json", JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
