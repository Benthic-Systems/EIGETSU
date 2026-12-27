// 25_character_db.cjs - character database: keys, model hashes, text names.
const fs = require("fs");
const path = require("path");
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
function ktHash(text) { const bytes = Buffer.from(text, "utf8"); let h = 0, power = 31; for (const b of bytes) { const s = b > 127 ? b - 256 : b; h = (h + Math.imul(power, s)) >>> 0; power = Math.imul(power, 31) >>> 0; } return h >>> 0; }
const SIZES = { 0:1, 1:1, 2:2, 3:2, 4:4, 5:4, 6:8, 7:8, 8:4, 10:16, 12:8, 13:12 };
const WANT = new Map([[0x8AF6C2AB, "CharacterKeyHashArray"], [0x8F9F2DA6, "CharacterSettingObjectNameHashArray"], [0x68A6F779, "CharacterModelNameHash"]]);
const files = []; walk("<EXTRACTION_ROOT>", ".kidsobjdb", files);
const sets = { CharacterKeyHashArray: new Set(), CharacterSettingObjectNameHashArray: new Set(), CharacterModelNameHash: new Set() };
for (const file of files) {
  const b = fs.readFileSync(file);
  const headerSize = b.readUInt32LE(8), num = b.readUInt32LE(16);
  let at = headerSize;
  for (let i = 0; i < num; i++) {
    const start = at, sig = b.toString("latin1", at, at + 4), entrySize = b.readUInt32LE(at + 8);
    let p = at + 16; if (sig === "IDOK") p += 4; else p += 8;
    const ncols = b.readUInt32LE(p); p += 4;
    const cols = [];
    for (let c = 0; c < ncols; c++) { cols.push({ type: b.readInt32LE(p), rows: b.readUInt32LE(p + 4), prop: b.readUInt32LE(p + 8) }); p += 12; }
    for (const col of cols) {
      const size = SIZES[col.type];
      const name = WANT.get(col.prop);
      if (name) for (let r = 0; r < col.rows; r++) sets[name].add(col.type === 5 ? b.readUInt32LE(p + r * 4) : b.readUIntLE(p + r * size, size));
      p += size * col.rows;
    }
    at = start + entrySize; if (at % 4) at += 4 - (at % 4);
  }
}
// text names -> hashes
const texts = JSON.parse(fs.readFileSync("<RESEARCH_ROOT>/workstream-d/text-objects.json", "utf8"));
const textHashes = new Map();
for (const t of texts) { const h = ktHash(t.text); if (!textHashes.has(h)) textHashes.set(h, t.text); }
const nameHits = {};
for (const [setName, set] of Object.entries(sets)) nameHits[setName] = [...set].filter(v => textHashes.has(v)).map(v => textHashes.get(v));
// model hashes vs catalog fileIds
const cat = fs.readFileSync("<TEMP_WORKSPACE>/fsr-catalog-unique.jsonl", "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l));
const fileIds = new Set(); for (const e of cat) for (const id of e.fileIds || []) fileIds.add(parseInt(id, 16) >>> 0);
const modelHits = [...sets.CharacterModelNameHash].filter(v => fileIds.has(v)).length;
// character keys vs dialogue container words
const core = require("<DIALOGUE_VIEWER>/arch-core.js");
const p = core.parseArch(fs.readFileSync("<GAME_INSTALL>/ebc8c781/170b1e1e.bin"));
const allTargets = new Set([...sets.CharacterKeyHashArray, ...sets.CharacterSettingObjectNameHashArray]);
const hits = { full: 0, u16: 0, examples: [] };
for (const e of p.entries) {
  const t = core.parseTable(p.bytes, e); if (!t) continue;
  for (let i = 0; i < t.count; i++) for (let w = 0; w < t.wordCount; w++) {
    const v = t.records[i][w] >>> 0;
    if (allTargets.has(v)) { hits.full++; if (hits.examples.length < 5) hits.examples.push({ table: e.index, line: i, word: w, value: v.toString(16) }); }
    if (allTargets.has(v & 0xffff) || allTargets.has(v >>> 16)) hits.u16++;
  }
}
console.log(JSON.stringify({ characterKeys: sets.CharacterKeyHashArray.size, settingHashes: sets.CharacterSettingObjectNameHashArray.size,
  modelHashes: sets.CharacterModelNameHash.size, modelHashesMatchingG1MFileIds: modelHits,
  nameHashHits: Object.fromEntries(Object.entries(nameHits).map(([k, v]) => [k, v.slice(0, 10)])), dialogueContainerHits: hits }, null, 1));
