// F13_mv_coverage.cjs - MV two-part name coverage of the 451 movie files.
const fs = require("fs");
const core = require("<DIALOGUE_VIEWER>/arch-core.js");
function ktHash(text) { const b = Buffer.from(text, "utf8"); let h = 0, power = 31; for (const x of b) { const s = x > 127 ? x - 256 : x; h = (h + Math.imul(power, s)) >>> 0; power = Math.imul(power, 31) >>> 0; } return h >>> 0; }
const p = core.parseArch(fs.readFileSync("<GAME_INSTALL>/ebc8c781/170b1e1e.bin"));
const prefixes = new Set();
for (const e of p.entries) { const t = core.parseTable(p.bytes, e); if (!t) continue; for (const s of t.strings) if (/^MV\d/.test(s)) prefixes.add(s.split("_").slice(0, 2).join("_")); }
const movieIds = new Set(fs.readdirSync("<GAME_INSTALL>/ebc8c781").filter(n => /^[0-9a-f]{8}\.bin$/.test(n)).map(n => parseInt(n.slice(0, 8), 16)));
const named = new Set([...prefixes].map(ktHash));
const unnamed = [...movieIds].filter(id => !named.has(id));
console.log(JSON.stringify({ distinctTwoPartNames: prefixes.size, movieFiles: movieIds.size, namedMovieFiles: [...movieIds].filter(id => named.has(id)).length, unnamed: unnamed.map(x => x.toString(16).padStart(8, "0")), sampleNames: [...prefixes].slice(0, 10) }));
