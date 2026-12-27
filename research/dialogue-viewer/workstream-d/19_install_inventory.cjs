// 19_install_inventory.cjs - read-only inventory of the installed game (headers only).
// Usage: node 19_install_inventory.cjs <install-root> <entries.jsonl> <out.json>
const fs = require("fs");
const path = require("path");
const [,, root, entriesFile, outFile] = process.argv;

// type id -> extension (most common) from the verified extraction inventory
const typeExt = new Map();
for (const line of fs.readFileSync(entriesFile, "utf8").split("\n")) {
  if (!line) continue;
  const j = JSON.parse(line);
  const ext = path.extname(j.output).slice(1).toLowerCase();
  let m = typeExt.get(j.type_id); if (!m) { m = new Map(); typeExt.set(j.type_id, m); }
  m.set(ext, (m.get(ext) || 0) + 1);
}
const extOf = type => { const m = typeExt.get(type); if (!m) return null; return [...m.entries()].sort((a, b) => b[1] - a[1])[0][0]; };

function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
}
const files = []; walk(root, files);

function readAt(fd, buf, pos) { let got = 0; while (got < buf.length) { const n = fs.readSync(fd, buf, got, buf.length - got, pos + got); if (n <= 0) return false; got += n; } return true; }

const byExt = new Map(), byType = new Map();
let fdata = 0, fdataEntries = 0, fileContainers = 0, fileEntries = 0, binFiles = 0, binArchive = 0, binEbml = 0, binAsf = 0, binOther = 0;
const archivesWith = new Map(); // ext -> Set(archive)
const header = Buffer.alloc(48);
for (const f of files) {
  const ext = path.extname(f).slice(1).toLowerCase();
  const st = fs.statSync(f);
  if (ext === "fdata" || ext === "file") {
    fdata += ext === "fdata" ? 1 : 0; fileContainers += ext === "file" ? 1 : 0;
    const fd = fs.openSync(f, "r");
    let off = ext === "fdata" ? 16 : 0, entries = 0, archiveTypes = new Set();
    try {
      while (off + 48 <= st.size) {
        if (!readAt(fd, header, off)) break;
        if (header.readUInt32LE(0) !== 0x4b524449 || header.readUInt32LE(4) !== 0x30303030) break;
        const span = Number(header.readBigUInt64LE(8)), packed = Number(header.readBigUInt64LE(16));
        if (span < 48 || packed > span - 48) break;
        const type = header.readUInt32LE(40).toString(16).padStart(8, "0");
        const e = extOf(type) || "type-" + type;
        entries++;
        archiveTypes.add(e);
        const a = byExt.get(e) || { files: 0, bytes: 0 }; a.files++; a.bytes += span; byExt.set(e, a);
        const t = byType.get(type) || { ext: extOf(type), count: 0, bytes: 0 }; t.count++; t.bytes += span; byType.set(type, t);
        if (!archivesWith.has(e)) archivesWith.set(e, new Set());
        archivesWith.get(e).add(f);
        const next = Math.ceil((off + span) / 16) * 16;
        if (next <= off) break;
        off = next;
      }
    } finally { fs.closeSync(fd); }
    if (ext === "fdata") fdataEntries += entries; else fileEntries += entries;
  } else if (ext === "bin") {
    binFiles++;
    const fd = fs.openSync(f, "r");
    try { readAt(fd, header, 0); } finally { fs.closeSync(fd); }
    const magic = header.toString("latin1", 0, 4);
    if (magic === "ARCH") binArchive++;
    else if (header[0] === 0x1a && header[1] === 0x45 && header[2] === 0xdf && header[3] === 0xa3) binEbml++;
    else if (header.readUInt32LE(0) === 0x75b22630) binAsf++;
    else binOther++;
  }
}
const out = {
  root, files: files.length,
  fdataArchives: fdata, fdataEntries, fileContainers, fileEntries, binFiles, binArchive, binEbml, binAsf, binOther,
  byExtension: [...byExt.entries()].sort((a, b) => b[1].bytes - a[1].bytes).map(([e, v]) => ({ ext: e, files: v.files, bytes: v.bytes, archives: archivesWith.get(e).size })),
  byType: [...byType.entries()].sort((a, b) => b[1].bytes - a[1].bytes).map(([t, v]) => ({ type: t, ext: v.ext, count: v.count, bytes: v.bytes })),
  archivesForSound: Object.fromEntries([...archivesWith.entries()].filter(([e]) => ["srsa", "sgcbin"].includes(e)).map(([e, s]) => [e, [...s]]))
};
fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
console.log(JSON.stringify({ fdata, fdataEntries, fileContainers, fileEntries, binFiles, binArchive, binEbml, binAsf, binOther, extTop: out.byExtension.slice(0, 14) }));
