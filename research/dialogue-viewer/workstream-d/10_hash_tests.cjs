// 10_hash_tests.cjs - do dialogue ID-list strings hash into the KTSR sound-id space?
// Uses the KT polynomial-31 hash verified against the text container, plus controls.
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const core = require("<DIALOGUE_VIEWER>/arch-core.js");

function walk(dir, ext, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p);
  }
}
function ktHash(text) {
  const bytes = Buffer.from(text, "utf8");
  let h = 0, power = 31;
  for (const b of bytes) { const signed = b > 127 ? b - 256 : b; h = (h + Math.imul(power, signed)) >>> 0; power = Math.imul(power, 31) >>> 0; }
  return h >>> 0;
}
function poly31(text, signed) {
  let h = 0;
  for (const b of Buffer.from(text, "utf8")) { const v = signed && b > 127 ? b - 256 : b; h = (Math.imul(h, 31) + v) >>> 0; }
  return h >>> 0;
}
function fnv1a(text) { let h = 0x811c9dc5; for (const b of Buffer.from(text, "utf8")) { h ^= b; h = Math.imul(h, 0x01000193) >>> 0; } return h >>> 0; }
function crc32(text) { return zlib.crc32 ? zlib.crc32(Buffer.from(text, "utf8")) >>> 0 : 0; }

// --- sound ids and cue ids from .srsa node banks (extraction, read-only) ---
const srsa = []; walk("<EXTRACTION_ROOT>", ".srsa", srsa);
const soundIds = new Set(), cueIds = new Set();
let banks = 0, chunkTypes = new Map();
for (const f of srsa) {
  const buf = fs.readFileSync(f);
  if (buf.toString("latin1", 0, 4) !== "ASRS") continue;
  const base = 16;
  if (buf.toString("latin1", base, base + 4) !== "KTSR") continue;
  banks++;
  const end = base + buf.readUInt32LE(base + 0x18);
  let at = base + 0x40;
  while (at + 8 <= end) {
    const type = buf.readUInt32BE(at), size = buf.readUInt32LE(at + 4);
    if (size < 8 || at + size > end) break;
    chunkTypes.set(type, (chunkTypes.get(type) || 0) + 1);
    if (type === 0xC5CCCB70) soundIds.add(buf.readUInt32LE(at + 8));
    if (type === 0xBD888C36) cueIds.add(buf.readUInt32LE(at));
    at += size;
  }
}

// --- ID lists from the text container ---
const b = fs.readFileSync("<GAME_INSTALL>/ebc8c781/170b1e1e.bin");
const p = core.parseArch(b);
const listAt = { ADV: 22424, TEV: 22458, SP: 22467, SCV: 22472, SIVA: 22477, SIVCN: 22482, SIV: 22487, SIVE: 22492, SIVM: 22497, SIVSM: 22502, SIVVC: 22507, STRTG: 22513 };
const lists = {};
for (const [name, idx] of Object.entries(listAt)) lists[name] = core.parseTable(p.bytes, p.entries[idx]).strings;
// positive control: w2 of group 20077 / 21470 / 22241 equals ktHash of the companion list entries
const controls = [];
for (const [group, list] of [[20077, "TEV"], [21470, "SCV"], [22241, "STRTG"]]) {
  const t = core.parseTable(p.bytes, p.entries[group]);
  let eq = 0, nz = 0;
  for (let i = 0; i < t.count; i++) { const s = lists[list][i]; if (s && s !== "0") { nz++; if (ktHash(s) === t.records[i][2]) eq++; } }
  controls.push({ group, list, nonZero: nz, hashEqualsW2: eq });
}

const hashes = { ktHash, poly31u: s => poly31(s, false), poly31s: s => poly31(s, true), fnv1a, crc32 };
const results = [];
for (const [name, list] of Object.entries(lists)) {
  const uniq = [...new Set(list.filter(s => s && s !== "0"))];
  for (const [hname, fn] of Object.entries(hashes)) {
    let sHit = 0, cHit = 0;
    for (const s of uniq) { const h = fn(s); if (soundIds.has(h)) sHit++; if (cueIds.has(h)) cHit++; }
    results.push({ list: name, hash: hname, distinct: uniq.length, soundHits: sHit, cueHits: cHit });
  }
}
// movie ids vs MV names in table 21231
const mvTable = core.parseTable(p.bytes, p.entries[21231]);
const mvNames = mvTable.strings.filter(s => /^MV\d/.test(s));
const movieIds = new Set(fs.readdirSync("<GAME_INSTALL>/ebc8c781").filter(n => /^[0-9a-f]{8}\.bin$/.test(n)).map(n => parseInt(n.slice(0, 8), 16)));
const mvTest = [];
for (const [hname, fn] of Object.entries(hashes)) mvTest.push({ hash: hname, names: mvNames.length, movieHits: mvNames.filter(s => movieIds.has(fn(s))).length });
const out = { srsaBanks: banks, soundIds: soundIds.size, cueIds: cueIds.size,
  chunkTypes: [...chunkTypes.entries()].map(([k, v]) => ["0x" + k.toString(16), v]).sort((a, b) => b[1] - a[1]),
  positiveControls: controls, hashResults: results, mvNames, mvTest };
fs.writeFileSync("<RESEARCH_ROOT>/workstream-d/hash-tests.json", JSON.stringify(out, null, 1));
console.log(JSON.stringify({ srsaBanks: banks, soundIds: soundIds.size, cueIds: cueIds.size, controls, hits: results.filter(r => r.soundHits || r.cueHits), mvNames, mvTest }));
