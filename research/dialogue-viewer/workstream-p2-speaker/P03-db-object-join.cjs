// P03: characterize the 602-entry character DB object graph (bounded follow-up of the P02 KTID join).
// Read-only on the extraction. Writes P03-db-object-join.json next to this script.
"use strict";
const fs = require("fs");
const path = require("path");
const PAYLOADS = "<EXTRACTION_ROOT>";
const DB_FILE = path.join(PAYLOADS, "b6e28c40/0xaf1960fa/000003207940_6d011726.kidsobjdb");
const SIZES = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 8, 7: 8, 8: 4, 10: 16, 12: 8, 13: 12 };
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
function records(file, cb) {
  const b = fs.readFileSync(file);
  const headerSize = b.readUInt32LE(8), num = b.readUInt32LE(16);
  let at = headerSize;
  for (let i = 0; i < num; i++) {
    const start = at, sig = b.toString("latin1", at, at + 4), entrySize = b.readUInt32LE(at + 8), ktid = b.readUInt32LE(at + 12);
    let p = at + 16;
    if (sig === "IDOK") p += 4; else p += 8;
    const ncols = b.readUInt32LE(p); p += 4; const cols = [];
    for (let c = 0; c < ncols; c++) { cols.push({ type: b.readInt32LE(p), rows: b.readUInt32LE(p + 4), prop: b.readUInt32LE(p + 8) }); p += 12; }
    const rec = { file: path.basename(file), record: i, ktid, props: [], modelVals: [], g1mRefs: [] };
    for (const col of cols) {
      const size = SIZES[col.type];
      rec.props.push(col.prop);
      if (col.prop === 0x68a6f779) for (let r = 0; r < col.rows; r++) rec.modelVals.push(b.readUInt32LE(p + r * 4));
      if ([0x8ab68b3f, 0xf92c5190, 0x7a1e1ef8, 0x6c7321d2].includes(col.prop)) for (let r = 0; r < col.rows; r++) rec.g1mRefs.push({ prop: col.prop, value: b.readUInt32LE(p + r * 4) });
      p += size * col.rows;
    }
    cb(rec);
    at = start + entrySize; if (at % 4) at += 4 - (at % 4);
  }
}
// key/setting arrays from the P02 output
const p02 = JSON.parse(fs.readFileSync(path.join(__dirname, "P02-texinfo-db-join.json"), "utf8"));
const setting = p02.dbArrays.CharacterSettingObjectNameHashArray;
const key = p02.dbArrays.CharacterKeyHashArray;
const settingSet = new Set(setting);
// pass 1: model values + records whose KTID is a setting hash
const modelSet = new Set();
const settingRecords = new Map();
const kidFiles = []; walk(PAYLOADS, ".kidsobjdb", kidFiles);
for (const f of kidFiles) records(f, rec => {
  for (const v of rec.modelVals) modelSet.add(v);
  if (settingSet.has(rec.ktid)) settingRecords.set(rec.ktid, rec);
});
// pass 2: records whose KTID is a model hash
const modelRecords = new Map();
for (const f of kidFiles) records(f, rec => { if (modelSet.has(rec.ktid)) modelRecords.set(rec.ktid, rec); });

// alignment: setting[i] record's model value == model value i (model values taken in setting-array order from the setting records)
const alignment = setting.map((s, i) => { const r = settingRecords.get(s); return r && r.modelVals.length === 1 ? r.modelVals[0] : null; });
const modelOrdered = alignment.filter(v => v !== null);
const inter = (A, B) => [...A].filter(v => B.has(v));
const out = {
  settingRecordsFound: settingRecords.size,
  modelValues: modelSet.size,
  modelRecordsFound: modelRecords.size,
  alignment: {
    settingRowsWithOneModel: modelOrdered.length,
    distinctModelValuesInSettingOrder: new Set(modelOrdered).size,
    settingOrderEqualsModelSet: new Set(modelOrdered).size === modelSet.size && modelOrdered.every(v => modelSet.has(v)),
    firstFive: setting.slice(0, 5).map((s, i) => ({ setting: s, model: alignment[i] })),
  },
  setIntersections: { keyAndSetting: inter(new Set(key), settingSet).length, keyAndModel: inter(new Set(key), modelSet).length, settingAndModel: inter(settingSet, modelSet).length },
  settingRecordShape: { withModelColumn: [...settingRecords.values()].filter(r => r.modelVals.length).length, withG1mRef: [...settingRecords.values()].filter(r => r.g1mRefs.length).length, distinctPropIds: new Set([...settingRecords.values()].flatMap(r => r.props)).size, sampleProps: [...settingRecords.values()][0].props.map(x => "0x" + x.toString(16)) },
  modelRecordShape: { withModelColumn: [...modelRecords.values()].filter(r => r.modelVals.length).length, withG1mRef: [...modelRecords.values()].filter(r => r.g1mRefs.length).length, distinctPropIds: new Set([...modelRecords.values()].flatMap(r => r.props)).size, sampleProps: [...modelRecords.values()][0].props.map(x => "0x" + x.toString(16)) },
  nextJoinAvailable: "model record -> G1M reference property -> G1M fileId -> catalog/name map (not done here; the character-names hunt already found 0 character G1M names)",
};
const dest = path.join(__dirname, "P03-db-object-join.json");
fs.writeFileSync(dest, JSON.stringify(out, null, 1), "utf8");
console.log("wrote", dest);
console.log(JSON.stringify({ settingRecordsFound: out.settingRecordsFound, modelValues: out.modelValues, modelRecordsFound: out.modelRecordsFound, alignment: out.alignment, setIntersections: out.setIntersections }, null, 1));
console.log("setting shape:", JSON.stringify(out.settingRecordShape));
console.log("model shape:", JSON.stringify(out.modelRecordShape));
