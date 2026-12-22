// 16c_text_objects.cjs - Text property is a UInt16 array (UTF-16 code units).
const fs = require("fs");
const path = require("path");
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
const SIZES = { 0:1, 1:1, 2:2, 3:2, 4:4, 5:4, 6:8, 7:8, 8:4, 10:16, 12:8, 13:12 };
const files = []; walk("<EXTRACTION_ROOT>", ".kidsobjdb", files);
const texts = [];
for (const file of files) {
  const b = fs.readFileSync(file);
  const headerSize = b.readUInt32LE(8), num = b.readUInt32LE(16);
  let at = headerSize;
  for (let i = 0; i < num; i++) {
    const start = at, sig = b.toString("latin1", at, at + 4), entrySize = b.readUInt32LE(at + 8), ktid = b.readUInt32LE(at + 12);
    let p = at + 16; if (sig === "IDOK") p += 4; else p += 8;
    const ncols = b.readUInt32LE(p); p += 4;
    const cols = [];
    for (let c = 0; c < ncols; c++) { cols.push({ type: b.readInt32LE(p), rows: b.readUInt32LE(p + 4), prop: b.readUInt32LE(p + 8) }); p += 12; }
    for (const col of cols) {
      const size = SIZES[col.type];
      if (col.prop === 0x069AB84D && col.type === 3) {
        const units = []; for (let r = 0; r < col.rows; r++) units.push(b.readUInt16LE(p + r * 2));
        texts.push({ file: path.basename(file), ktid: ktid.toString(16), text: String.fromCharCode(...units).replace(/\0+$/, "") });
      }
      p += size * col.rows;
    }
    at = start + entrySize; if (at % 4) at += 4 - (at % 4);
  }
}
fs.writeFileSync("<RESEARCH_ROOT>/workstream-d/text-objects.json", JSON.stringify(texts, null, 1));
const names = texts.filter(t => /[game text]|[game text]|[game text]|[game text]|[game text]|[game text]|[game text]|[game text]|[game text]|[game text]|[game text]|[game text]|[game text]|[game text]|[game text]|[game text]|[game text]/.test(t.text));
console.log(JSON.stringify({ textRecords: texts.length, nonEmpty: texts.filter(t => t.text.trim()).length, nameLike: names.slice(0, 30), sample: texts.filter(t => t.text.trim()).slice(0, 15) }));
