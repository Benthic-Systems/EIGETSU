// 05_hires_sheets.mjs - high-resolution confirmation sheets for chosen candidates.
// Usage: node 05_hires_sheets.mjs <tier> <count> [tileWidth]
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { parseG1T, decodeTexture } = await import(pathToFileURL(path.join(process.env.EIGETSU_ROOT, 'tools/eigetsu-asset-viewer/src/formats.js')).href);
const { encodePNG } = await import(pathToFileURL('<RESEARCH_ROOT>/workstream-chapter-sprites/png-zlib.mjs').href);

const [tier, countArg, tileArg] = process.argv.slice(2);
const count = Number(countArg || 24), TILE = Number(tileArg || 480), PAD = 6, COLS = 2;
const index = JSON.parse(fs.readFileSync('sheet-index.json', 'utf8'))[tier];
if (!index) { console.error('unknown tier', tier); process.exit(2); }
const root = '<EXTRACTION_ROOT>';
const chosen = index.slice(0, count);
const cache = new Map();
const items = [];
for (const c of chosen) {
  try {
    let parsed = cache.get(c.file);
    if (!parsed) { parsed = parseG1T(fs.readFileSync(path.join(root, c.file))); cache.set(c.file, parsed); }
    const img = decodeTexture(parsed, c.texture, 0);
    items.push({ ...c, rgba: img.rgba, iw: img.width, ih: img.height });
  } catch (e) { items.push({ ...c, error: String(e).slice(0, 100) }); }
}
const drawn = items.filter(i => i.rgba);
const ROWS_H = drawn.map(i => Math.max(1, Math.round(TILE * i.ih / i.iw)) + 14);
const H = ROWS_H.reduce((a, b) => a + b, 0) + PAD;
const W = COLS * (TILE + PAD);
const rgba = new Uint8Array(W * H * 4).fill(0);
for (let i = 0; i < rgba.length; i += 4) { rgba[i] = 24; rgba[i+1] = 26; rgba[i+2] = 36; rgba[i+3] = 255; }
let y0 = 0;
drawn.forEach((it, k) => {
  const th = Math.max(1, Math.round(TILE * it.ih / it.iw));
  for (let y = 0; y < th; y++) for (let x = 0; x < TILE; x++) {
    const sx = Math.min(it.iw - 1, (x * it.iw / TILE) | 0), sy = Math.min(it.ih - 1, (y * it.ih / th) | 0);
    const q = (sy * it.iw + sx) * 4, d = ((y0 + y) * W + x) * 4;
    const a = it.rgba[q+3] / 255;
    rgba[d] = Math.round(it.rgba[q] * a + 24 * (1 - a));
    rgba[d+1] = Math.round(it.rgba[q+1] * a + 26 * (1 - a));
    rgba[d+2] = Math.round(it.rgba[q+2] * a + 36 * (1 - a));
    rgba[d+3] = 255;
  }
  y0 += th + 14;
});
fs.writeFileSync('hires-' + tier + '.png', encodePNG(rgba, W, H));
fs.writeFileSync('hires-' + tier + '.json', JSON.stringify(drawn.map(({ rgba: _drop, ...rest }) => rest), null, 1));
console.log(JSON.stringify({ tier, requested: count, drawn: drawn.length, errors: items.length - drawn.length, sheet: 'hires-' + tier + '.png' }));
