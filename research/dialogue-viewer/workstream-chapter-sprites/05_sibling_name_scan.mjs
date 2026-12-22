// 05_sibling_name_scan.mjs - scan every texinfo name for chapter-adjacent tokens beyond /chapter/.
// Read-only. Usage: node 05_sibling_name_scan.mjs <payloadsRoot> > sibling-names.json
import fs from 'node:fs';
import path from 'node:path';
const root = process.argv[2];
function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (e.isFile() && e.name.endsWith('.texinfo')) yield p;
  }
}
const TOKENS = /prologue|epilogue|ending|opening|record|fragment|dlc|story|chap|final|last|hen|maku|scenario|extra|sub/i;
const hits = {};
let files = 0;
for (const file of walk(root)) {
  files++;
  const buf = fs.readFileSync(file);
  const declared = buf.readUInt32LE(0);
  for (let i = 0; i < declared; i++) {
    const at = 4 + i * 104;
    let len = 0;
    while (len < 64 && buf[at + len]) len++;
    const name = buf.toString('latin1', at, at + len);
    if (TOKENS.test(name) && !/chapter/i.test(name)) (hits[name] ??= []).push(file);
  }
}
console.log(JSON.stringify({ files, distinct: Object.keys(hits).length, hits: Object.fromEntries(Object.entries(hits).map(([k, v]) => [k, { count: v.length, sample: v[0] }])) }, null, 2));
