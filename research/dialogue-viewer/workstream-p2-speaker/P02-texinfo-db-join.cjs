// P02: join hypotheses between the texinfo 49 character indices and the 602-entry character DB.
// Read-only on the extraction and the game container. Writes P02-texinfo-db-join.json next to this script.
"use strict";
const fs = require("fs");
const path = require("path");
const { load, arch } = require("../workstream-adv/lib.cjs");

const PAYLOADS = "<EXTRACTION_ROOT>";
const DB_FILE = path.join(PAYLOADS, "b6e28c40/0xaf1960fa/000003207940_6d011726.kidsobjdb");
if (!fs.existsSync(PAYLOADS)) throw new Error("extraction missing: " + PAYLOADS);
if (!fs.existsSync(DB_FILE)) throw new Error("character DB file missing: " + DB_FILE);

// ---------- 1. texinfo character-index families (same regexes as the character-names hunt final.py) ----------
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
const texFiles = []; walk(PAYLOADS, ".texinfo", texFiles);
const FAM = [
  ["stl_chara_name", /^stl_chara_name_(\d+)_/],
  ["text_chara_name", /^text_chara_name_(\d+)$/],
  ["stl_eye_chara", /^stl_eye_chara_(\d+)$/],
  ["stl_cutin_face", /^stl_cutin_face_(\d+)_/],
  ["icon_image_chara", /^icon_image_chara_(\d+)$/],
  ["map_chara_icon", /^map_chara_icon_(\d+)$/],
  ["book_chara_icon", /^book_chara_icon_(\d+)$/],
  ["memberchat_chara_icon", /^memberchat_chara_icon_(\d+)$/],
];
const fam = Object.fromEntries(FAM.map(([k]) => [k, new Set()]));
const famFiles = Object.fromEntries(FAM.map(([k]) => [k, new Set()]));
const famStrings = new Set();
for (const file of texFiles) {
  const s = fs.readFileSync(file).toString("latin1");
  for (const run of s.match(/[\x20-\x7e]{4,}/g) || []) {
    for (const [k, re] of FAM) { const m = re.exec(run); if (m) { fam[k].add(+m[1]); famFiles[k].add(file); famStrings.add(run); } }
  }
}
const families = Object.fromEntries(FAM.map(([k]) => [k, { count: fam[k].size, indices: [...fam[k]].sort((a, b) => a - b), files: famFiles[k].size }]));
const T = [...new Set(FAM.flatMap(([k]) => [...fam[k]]))].sort((a, b) => a - b);

// ---------- 2. kidsobjdb records: the 602-entry character DB, model-hash columns, and all record KTIDs ----------
const SIZES = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 8, 7: 8, 8: 4, 10: 16, 12: 8, 13: 12 };
const WANT = new Map([[0x8af6c2ab, "CharacterKeyHashArray"], [0x8f9f2da6, "CharacterSettingObjectNameHashArray"], [0x68a6f779, "CharacterModelNameHash"], [0x4d269345, "CharacterNameArray"]]);
function records(file, wanted, cb, onRecord) {
  const b = fs.readFileSync(file);
  const headerSize = b.readUInt32LE(8), num = b.readUInt32LE(16);
  let at = headerSize;
  for (let i = 0; i < num; i++) {
    const start = at, sig = b.toString("latin1", at, at + 4), entrySize = b.readUInt32LE(at + 8), ktid = b.readUInt32LE(at + 12);
    let p = at + 16;
    if (sig === "IDOK") p += 4; else p += 8;
    const ncols = b.readUInt32LE(p); p += 4; const cols = [];
    for (let c = 0; c < ncols; c++) { cols.push({ type: b.readInt32LE(p), rows: b.readUInt32LE(p + 4), prop: b.readUInt32LE(p + 8) }); p += 12; }
    if (onRecord) onRecord({ file: path.basename(file), record: i, ktid });
    for (const col of cols) {
      const size = SIZES[col.type];
      if (wanted.has(col.prop)) cb({ file: path.basename(file), record: i, ktid, col, b, p });
      p += size * col.rows;
    }
    at = start + entrySize; if (at % 4) at += 4 - (at % 4);
  }
}
const db = {};
records(DB_FILE, WANT, ({ record, ktid, col, b, p }) => {
  const name = WANT.get(col.prop);
  if (name === "CharacterNameArray") db[name] = { raw: b.toString("hex", p, p + col.rows), bytes: col.rows };
  else db[name] = Array.from({ length: col.rows }, (_, r) => b.readUInt32LE(p + r * 4));
});
const dbRecordKtid = 0x61ad16cf;
const nameBytes = Buffer.from(db.CharacterNameArray.raw, "hex");
const nameText = nameBytes.toString("utf16le");
db.CharacterNameArray = { bytes: nameBytes.length, utf16Units: nameText.length, distinctChars: [...new Set(nameText)].map(c => "U+" + c.codePointAt(0).toString(16).padStart(4, "0")), allSpaces: [...nameText].every(c => c === " ") };

const modelColumns = [];
const ktidSet = new Set();
const modelSet = new Set();
{
  const kidFiles = []; walk(PAYLOADS, ".kidsobjdb", kidFiles);
  for (const f of kidFiles) records(f, new Map([[0x68a6f779, "m"]]), ({ file, record, ktid, col, b, p }) => {
    const values = Array.from({ length: col.rows }, (_, r) => b.readUInt32LE(p + r * 4));
    modelColumns.push({ file, record, ktid, rows: col.rows });
    for (const v of values) modelSet.add(v);
  }, ({ ktid }) => ktidSet.add(ktid));
}
const modelColumnRows = [...new Set(modelColumns.map(c => c.rows))].sort((a, b) => a - b);
const modelRecordKtids = new Set(modelColumns.map(c => c.ktid));
const keySet = new Set(db.CharacterKeyHashArray), settingSet = new Set(db.CharacterSettingObjectNameHashArray);
const dbSets = { CharacterKeyHashArray: keySet, CharacterSettingObjectNameHashArray: settingSet, CharacterModelNameHash: modelSet };
const dbProvenance = {
  key: "record 29 (ktid " + dbRecordKtid.toString(16) + ") of 000003207940_6d011726.kidsobjdb",
  setting: "same record",
  model: "NOT in that record: " + modelColumns.length + " single-row columns across the corpus, " + modelSet.size + " distinct values in union",
  modelRecordKtidsDistinct: modelRecordKtids.size,
};
// KTID join: are the DB hashes the KTIDs of corpus records (esp. the records carrying the model columns)?
const ktidJoin = {
  corpusRecords: ktidSet.size,
  recordsWithModelColumn: modelColumns.length,
  keyHashesFoundAsRecordKtid: [...keySet].filter(v => ktidSet.has(v)),
  settingHashesFoundAsRecordKtid: [...settingSet].filter(v => ktidSet.has(v)),
  modelValuesFoundAsRecordKtid: [...modelSet].filter(v => ktidSet.has(v)).length,
  modelColumnRecordKtidInKeySet: [...modelRecordKtids].filter(v => keySet.has(v)).length,
  modelColumnRecordKtidInSettingSet: [...modelRecordKtids].filter(v => settingSet.has(v)).length,
  dbRecordKtidInKeySet: keySet.has(dbRecordKtid),
  dbRecordKtidInSettingSet: settingSet.has(dbRecordKtid),
  expectedHitsPerSet: +((ktidSet.size * 602) / 4294967296).toFixed(3),
};

// ---------- 3. name table 21247 (character names, index-addressable) ----------
const d = load();
const nt = arch.parseTable(d.parsed.bytes, d.parsed.entries[21247]);
const names = [];
for (let i = 0; i < nt.strings.length; i++) if (nt.strings[i]) names.push([i, nt.strings[i]]);
const nameSet = new Set(names.map(([i]) => i));

// ---------- 4. join tests ----------
const comb = (n, k) => { if (k < 0 || k > n) return -Infinity; let s = 0; for (let i = 1; i <= k; i++) s += Math.log(n - k + i) - Math.log(i); return s; };
const logP = (k, n, K, N) => comb(K, k) + comb(N - K, n - k) - comb(N, n);
const hyper = { description: "P(all texinfo indices <= 200 if drawn uniformly from 0..601), hypergeometric", log10p: +(logP(T.length, T.length, 202, 602) / Math.LN10).toFixed(1) };

const subset = { min: T[0], max: Math.max(...T), allIn0to601: T.every(v => v <= 601), isPrefix0to48: T.every((v, i) => v === i), countIn0to200: T.filter(v => v <= 200).length, hyper };

const famNames = FAM.map(([k]) => k);
const jaccard = [];
for (let i = 0; i < famNames.length; i++) for (let j = i + 1; j < famNames.length; j++) {
  const A = fam[famNames[i]], B = fam[famNames[j]];
  const inter = [...A].filter(x => B.has(x)).length, uni = new Set([...A, ...B]).size;
  jaccard.push({ a: famNames[i], b: famNames[j], intersection: inter, union: uni, jaccard: +(inter / uni).toFixed(3) });
}
jaccard.sort((x, y) => y.jaccard - x.jaccard);

const nameMembership = { nonEmpty: nameSet.size, slots: nt.strings.length, hits: T.filter(v => nameSet.has(v)).length, of: T.length, missing: T.filter(v => !nameSet.has(v)), names: Object.fromEntries(T.filter(v => nameSet.has(v)).map(v => [v, nt.strings[v]])) };
{
  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const rng = mulberry32(21247); const MC = 20000; let ge = 0;
  for (let s = 0; s < MC; s++) { let h = 0; for (let t = 0; t < T.length; t++) if (nameSet.has(Math.floor(rng() * nt.strings.length))) h++; if (h >= nameMembership.hits) ge++; }
  nameMembership.monteCarloP = +((1 + ge) / (1 + MC)).toFixed(5);
}

function ktHashBytes(buf) { let h = 0, power = 31; for (const b of buf) { const s = b > 127 ? b - 256 : b; h = (h + Math.imul(power, s)) >>> 0; power = Math.imul(power, 31) >>> 0; } return h >>> 0; }
function hashJoin(candidates, label) {
  const hits = [];
  for (const s of candidates) { const h = typeof s === "string" ? arch.ktHash(s) : ktHashBytes(s); for (const [setName, set] of Object.entries(dbSets)) if (set.has(h)) hits.push({ candidate: typeof s === "string" ? s : s.toString("hex"), hash: "0x" + h.toString(16), set: setName }); }
  return { label, candidates: candidates.length, expectedHitsPerSet: +((candidates.length * 602) / 4294967296).toFixed(4), hits };
}
const patterns = [];
for (const pre of ["chara", "chr", "character", "Chara", "character_setting"]) for (const fmt of [n => pre + "_" + n, n => pre + "_" + String(n).padStart(3, "0"), n => pre + "_" + String(n).padStart(4, "0")]) for (let n = 0; n <= 601; n++) patterns.push(fmt(n));
const hashJoins = [
  hashJoin(names.map(([, s]) => s), "name-table-21247 names (KT hash, UTF-8)"),
  hashJoin(names.map(([, s]) => Buffer.from(s, "utf16le")), "name-table-21247 names (KT hash, UTF-16LE bytes)"),
  hashJoin([...famStrings], "texinfo sprite strings"),
  hashJoin(patterns, "pattern dictionary chara_<n>"),
];
hashJoins[0].note = "text-object names are settled at 0 hits (workstream-d 25_character_db.cjs) and are not repeated";

const dup = a => a.length - new Set(a).size;
const position = {
  lengths: { key: db.CharacterKeyHashArray.length, setting: db.CharacterSettingObjectNameHashArray.length, model: modelSet.size },
  duplicateValues: { key: dup(db.CharacterKeyHashArray), setting: dup(db.CharacterSettingObjectNameHashArray), model: dup([...modelSet]) },
  keyEqualsSettingAtSameIndex: db.CharacterKeyHashArray.filter((v, i) => v === db.CharacterSettingObjectNameHashArray[i]).length,
  atTexinfoPositions: Object.fromEntries(Object.entries(dbSets).map(([k, set]) => {
    const arr = k === "CharacterModelNameHash" ? [...modelSet] : k === "CharacterKeyHashArray" ? db.CharacterKeyHashArray : db.CharacterSettingObjectNameHashArray;
    const vals = T.map(i => arr[i]);
    return [k, { distinct: new Set(vals).size, of: vals.length }];
  })),
  orderCorrelation: "not testable: the DB carries no labels/names (CharacterNameArray is all spaces), so there is no second ordered list of the same entities to correlate with; and no name hash matches any DB value at all, so no permutation of order can produce a match",
};

const out = { extraction: PAYLOADS, dbFile: DB_FILE, dbRecordKtid: "0x" + dbRecordKtid.toString(16), dbArrays: { CharacterKeyHashArray: db.CharacterKeyHashArray, CharacterSettingObjectNameHashArray: db.CharacterSettingObjectNameHashArray, CharacterNameArray: db.CharacterNameArray }, dbProvenance, ktidJoin, families, union: { count: T.length, indices: T }, subset, familyConsistency: jaccard, nameTable21247: nameMembership, hashJoins, position };
const dest = path.join(__dirname, "P02-texinfo-db-join.json");
fs.writeFileSync(dest, JSON.stringify(out, null, 1), "utf8");
console.log("wrote", dest);
console.log("texinfo files:", texFiles.length, "families:", FAM.map(([k]) => k + "=" + fam[k].size).join(" "), "union=" + T.length);
console.log("DB lengths:", JSON.stringify(position.lengths), "provenance model:", dbProvenance.model);
console.log("subset:", JSON.stringify(subset));
console.log("name membership:", nameMembership.hits + "/" + T.length, "MC p=" + nameMembership.monteCarloP, "missing=" + JSON.stringify(nameMembership.missing));
for (const hj of hashJoins) console.log(hj.label, "candidates=" + hj.candidates, "expected=" + hj.expectedHitsPerSet, "hits=" + hj.hits.length);
console.log("KTID join:", JSON.stringify(ktidJoin));
console.log("duplicates:", JSON.stringify(position.duplicateValues), "key=setting:", position.keyEqualsSettingAtSameIndex);
