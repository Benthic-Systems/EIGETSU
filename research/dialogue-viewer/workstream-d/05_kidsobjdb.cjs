// 05_kidsobjdb.cjs - independent kidsobjdb record decoder + property tally.
// Grammar from the public RDBExplorer parser description (KOD_/IDOK/RDOK records);
// implemented here from scratch. Read-only. Usage:
//   node 05_kidsobjdb.cjs <payloads-root> <out-dir>
const fs = require("fs");
const path = require("path");

const SIZES = { 0:1, 1:1, 2:2, 3:2, 4:4, 5:4, 6:8, 7:8, 8:4, 10:16, 12:8, 13:12 };

function walk(root, ext, out) {
  for (const e of fs.readdirSync(root, { withFileTypes: true })) {
    const p = path.join(root, e.name);
    if (e.isDirectory()) walk(p, ext, out);
    else if (e.name.toLowerCase().endsWith(ext)) out.push(p);
  }
}

function main() {
  const [root, outDir] = process.argv.slice(2);
  const files = [];
  walk(root, ".kidsobjdb", files);
  const propStats = new Map();   // propertyKTID -> {columns, rows, records:Set, samples:[]}
  const typeStats = new Map();   // typeInfoKTID -> count
  const watch = new Map();      // propertyKTID -> [{file, ktid, values:[...]}]
  const WATCH = new Set([0x069AB84D, 0x4D269345, 0x47245997, 0x8AF6C2AB, 0x68A6F779,
    0xCF259ABF, 0x8F9F2DA6, 0x4C52FE59, 0x5A7DDF48, 0x4D159055, 0xE24F46E8, 0x7601529D,
    0x1C1D6859, 0x5A85FE56, 0xE9A5C6E9, 0x609F2AE3, 0x4328072A, 0xD0B08A03, 0x211E0B05,
    0xED6665BA, 0xCB558893, 0xDEE3EBB9, 0x2055924F, 0xB722EE20, 0x6EEED2BB]);
  let totalRecords = 0, parseErrors = [], fileCount = 0;
  for (const file of files) {
    const b = fs.readFileSync(file);
    fileCount++;
    try {
      if (b.toString("latin1", 0, 4) !== "_DOK") throw new Error("bad magic");
      const headerSize = b.readUInt32LE(8);
      const numEntries = b.readUInt32LE(16);
      let at = headerSize;
      for (let i = 0; i < numEntries; i++) {
        const start = at;
        const sig = b.toString("latin1", at, at + 4);
        const entrySize = b.readUInt32LE(at + 8);
        const ktid = b.readUInt32LE(at + 12);
        let p = at + 16, typeInfo = null;
        if (sig === "IDOK") { typeInfo = b.readUInt32LE(p); p += 4; }
        else if (sig === "RDOK") { typeInfo = b.readUInt32LE(p + 4); p += 8; }
        else throw new Error("bad record sig " + sig + " at " + at);
        const ncols = b.readUInt32LE(p); p += 4;
        const cols = [];
        for (let c = 0; c < ncols; c++) {
          cols.push({ type: b.readInt32LE(p), rows: b.readUInt32LE(p + 4), prop: b.readUInt32LE(p + 8) });
          p += 12;
        }
        for (const col of cols) {
          const size = SIZES[col.type];
          if (size === undefined) throw new Error("unknown type " + col.type);
          let st = propStats.get(col.prop);
          if (!st) { st = { columns: 0, rows: 0, records: new Set(), samples: [] }; propStats.set(col.prop, st); }
          st.columns++; st.rows += col.rows; st.records.add(file + ":" + ktid);
          for (let r = 0; r < col.rows; r++) {
            let val;
            if (size === 4 && col.type === 5) val = b.readUInt32LE(p);
            else if (size <= 4) val = b.readUIntLE(p, size);
            else val = b.toString("hex", p, Math.min(p + size, p + 16));
            if (st.samples.length < 6 && !st.samples.includes(val)) st.samples.push(val);
            if (WATCH.has(col.prop)) {
              let w = watch.get(col.prop);
              if (!w) { w = []; watch.set(col.prop, w); }
              if (w.length < 40) w.push({ file: path.basename(file), ktid: ktid.toString(16), value: val });
            }
            p += size;
          }
        }
        totalRecords++;
        at = start + entrySize;
        if (at % 4) at += 4 - (at % 4);
      }
    } catch (err) { parseErrors.push(file + ": " + err.message); }
  }
  fs.mkdirSync(outDir, { recursive: true });
  const props = [...propStats.entries()].sort((a, b) => b[1].rows - a[1].rows).map(
    ([id, s]) => ({ propertyKTID: "0x" + id.toString(16).padStart(8, "0"), columns: s.columns, rows: s.rows, records: s.records.size, samples: s.samples }));
  fs.writeFileSync(path.join(outDir, "kidsobjdb-properties.json"), JSON.stringify(props, null, 1));
  fs.writeFileSync(path.join(outDir, "kidsobjdb-watch.json"), JSON.stringify(Object.fromEntries([...watch].map(([k, v]) => ["0x" + k.toString(16).padStart(8, "0"), v])), null, 1));
  console.log(JSON.stringify({ files: fileCount, records: totalRecords, distinctProperties: propStats.size, parseErrors: parseErrors.slice(0, 10), parseErrorCount: parseErrors.length }));
}
main();
