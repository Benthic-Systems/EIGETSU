// 16b_text_objects.cjs - decode the Text property (u32 words -> UTF-16LE).
const fs = require("fs");
const path = require("path");
function walk(dir, ext, out) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out); else if (e.name.toLowerCase().endsWith(ext)) out.push(p); } }
const SIZES = { 0:1, 1:1, 2:2, 3:2, 4:4, 5:4, 6:8, 7:8, 8:4, 10:16, 12:8, 13:12 };
const files = []; walk("<EXTRACTION_ROOT>", ".kidsobjdb", files);
const texts = []; const types = new Map();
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
      if (col.prop === 0x069AB84D) {
        types.set(col.type, (types.get(col.type) || 0) + 1);
        if (col.type === 5) {
          const words = [];
          for (let r = 0; r < col.rows; r++) { words.push(b.readUInt32LE(p + r * 4)); }
          const buf = Buffer.alloc(col.rows * 4);
          for (let r = 0; r < col.rows; r++) buf.writeUInt32LE(words[r], r * 4);
          texts.push({ file: path.basename(file), ktid: ktid.toString(16), text: buf.toString("utf16le").replace(/\0+$/, "") });
        } else if (col.type === 1) {
          texts.push({ file: path.basename(file), ktid: ktid.toString(16), text: b.toString("utf8", p, p + col.rows) });
        }
      }
      p += size * col.rows;
    }
    at = start + entrySize; if (at % 4) at += 4 - (at % 4);
  }
}
fs.writeFileSync("<RESEARCH_ROOT>/workstream-d/text-objects.json", JSON.stringify(texts, null, 1));
const names = texts.filter(t => /[game text]|[game text]|[game text]|[game text]|[game text]|[game text]|[game text]|[game text]|[game text]|[game text]|[game text]|[game text]|[game text]|[game text]|[game text]|[game text]|[game text]/.test(t.text));
console.log(JSON.stringify({ textRecords: texts.length, types: [...types.entries()], nonEmpty: texts.filter(t => t.text.trim()).length, nameLike: names, sample: texts.filter(t => t.text.trim()).slice(0, 12) }));
