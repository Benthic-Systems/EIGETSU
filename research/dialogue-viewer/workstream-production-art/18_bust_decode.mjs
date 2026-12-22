import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { parseG1T, decodeTexture } = await import(pathToFileURL(path.join(process.env.EIGETSU_ROOT, 'tools/eigetsu-asset-viewer/src/formats.js')).href);
const ROOT = '<EXTRACTION_ROOT>';
const rel = 'b6e28c40\\0x6df2ba2a\\0000080887c0_ebdbf195.g1t';
const bytes = fs.readFileSync(path.join(ROOT, rel));
const parsed = parseG1T(bytes);
console.log('file bytes', bytes.length);
for (const t of parsed.textures) {
  const keys = Object.keys(t);
  console.log('t' + t.index, JSON.stringify(Object.fromEntries(keys.filter(k => typeof t[k] !== 'object').map(k => [k, t[k]]))));
  try { const img = decodeTexture(parsed, t.index, 0); console.log('  decode ok', img.width, img.height, img.compressed ? 'compressed ' + img.compressed.length : 'rgba'); }
  catch (e) { console.log('  decode FAILED:', e.message); }
}
