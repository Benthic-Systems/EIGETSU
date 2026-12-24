// 01_texture_names.mjs - map every G1T to the texinfo sprite names that share its archive pair.
// Read-only on the extraction; output stays in this folder.
import fs from 'node:fs';
import path from 'node:path';

const root = process.argv[2];
if (!root) { console.error('usage: node 01_texture_names.mjs <payloadsRoot>'); process.exit(2); }
function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (e.isFile() && e.name.endsWith('.texinfo')) yield p;
  }
}
const RECORD = 104, NAME = 64;
const byFile = new Map();
let records = 0;
for (const file of walk(root)) {
  const buf = fs.readFileSync(file);
  if (buf.length < 4) continue;
  const declared = buf.readUInt32LE(0);
  if ((buf.length - 4) % RECORD || declared !== (buf.length - 4) / RECORD) continue;
  const names = [];
  for (let i = 0; i < declared; i++) {
    const at = 4 + i * RECORD;
    let len = 0;
    while (len < NAME && buf[at + len] !== 0) len++;
    names.push(buf.toString('latin1', at, at + len));
    records++;
  }
  byFile.set(file, names);
}
const offsetOf = name => parseInt(name.split('_')[0], 16);
const g1tNames = new Map();
let texinfoFiles = 0, pairedFiles = 0;
for (const [file, names] of byFile) {
  texinfoFiles++;
  const dir = path.dirname(file);
  const siblings = fs.readdirSync(dir).map(n => ({ name: n, off: offsetOf(n) })).sort((a, b) => a.off - b.off);
  const idx = siblings.findIndex(s => s.name === path.basename(file));
  const next = siblings[idx + 1], prev = siblings[idx - 1];
  const mate = next && next.name.endsWith('.g1t') ? next : prev && prev.name.endsWith('.g1t') ? prev : null;
  if (!mate) continue;
  pairedFiles++;
  const key = path.join(dir, mate.name);
  if (!g1tNames.has(key)) g1tNames.set(key, new Set());
  for (const n of names) g1tNames.get(key).add(n);
}
const out = {};
for (const [k, v] of g1tNames) out[k] = [...v];
fs.writeFileSync(path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), 'texture-names.json'), JSON.stringify(out, null, 1));
console.log(JSON.stringify({ texinfoFiles, pairedFiles, namedG1t: g1tNames.size, records }, null, 2));
