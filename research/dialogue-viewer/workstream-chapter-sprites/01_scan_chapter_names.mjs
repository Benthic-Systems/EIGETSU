// 01_scan_chapter_names.mjs - read-only scan of all .texinfo tables for chapter-related sprite names.
// TEXINFO record layout per EIGETSU tools/eigetsu-asset-viewer/src/texinfo.js (104-byte records).
// Usage: node 01_scan_chapter_names.mjs <payloadsRoot> > scan-chapter-names.json
import fs from 'node:fs';
import path from 'node:path';

const root = process.argv[2];
if (!root) { console.error('usage: node 01_scan_chapter_names.mjs <payloadsRoot>'); process.exit(2); }

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (e.isFile() && e.name.endsWith('.texinfo')) yield p;
  }
}

const RECORD = 104, NAME = 64;
let fileCount = 0, recordCount = 0, badFiles = 0;
const chapterRecords = [];
const allNames = new Map(); // name -> count across corpus

for (const file of walk(root)) {
  const buf = fs.readFileSync(file);
  fileCount++;
  if (buf.length < 4) { badFiles++; continue; }
  const declared = buf.readUInt32LE(0);
  const available = buf.length - 4;
  if (available % RECORD !== 0 || declared !== available / RECORD) { badFiles++; continue; }
  for (let i = 0; i < declared; i++) {
    const at = 4 + i * RECORD;
    let len = 0;
    while (len < NAME && buf[at + len] !== 0) len++;
    const name = buf.toString('latin1', at, at + len);
    const index = buf.readUInt32LE(at + 64);
    const uv = [buf.readFloatLE(at + 68), buf.readFloatLE(at + 72), buf.readFloatLE(at + 76), buf.readFloatLE(at + 92)];
    const flag = buf.readUInt32LE(at + 100);
    recordCount++;
    allNames.set(name, (allNames.get(name) ?? 0) + 1);
    if (/chapter/i.test(name)) chapterRecords.push({ file, record: i, name, index, uv: { u0: uv[0], v0: uv[1], u1: uv[2], v1: uv[3] }, flag });
  }
}

const distinctChapter = {};
for (const r of chapterRecords) distinctChapter[r.name] = (distinctChapter[r.name] ?? 0) + 1;
const out = {
  root, fileCount, recordCount, badFiles,
  distinctNames: allNames.size,
  chapterRecordCount: chapterRecords.length,
  distinctChapterNames: distinctChapter,
  chapterRecords,
};
console.log(JSON.stringify(out, null, 2));
