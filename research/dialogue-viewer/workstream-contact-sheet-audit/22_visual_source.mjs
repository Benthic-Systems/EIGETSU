// 22_visual_source.mjs - for target files: locate their sheet tile and emit a current full-res decode.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { parseG1T, decodeTexture } = await import(pathToFileURL('<PROJECT_WORKSPACE>/worktrees/fatesr-tier2/tools/eigetsu-asset-viewer/src/formats.js').href);
const ROOT = '<EXTRACTION_ROOT>';
const PROD = '<RESEARCH_ROOT>\\workstream-production-art';
const targets = [
  'b6e28c40\\0x19287892\\00000eb52620_877644fb.g1t',
  'b6e28c40\\0x19287892\\000000d099f0_d9e1bd4c.g1t',
  'b6e28c40\\0x4e2accf2\\0000002d3100_edf43cc1.g1t',
];
// locate tiles in all indexes
const locate = [];
for (const idx of ['browse-index.json', 'sheet-index.json']) {
  const data = JSON.parse(fs.readFileSync(path.join(PROD, idx), 'utf8'));
  const pages = Array.isArray(data) ? data : Object.entries(data).map(([k, entries]) => ({ bucket: k, sheet: 'sheet-' + k + '.png', entries }));
  for (const p of pages) for (const e of p.entries) {
    if (targets.includes(e.file)) locate.push({ file: e.file, sheet: p.sheet, tile: e.tile, w: e.w, h: e.h, format: e.format });
  }
}
const out = [];
for (const t of targets) {
  const parsed = parseG1T(fs.readFileSync(path.join(ROOT, t)));
  const img = decodeTexture(parsed, 0, 0);
  const T = 96, rgb = new Uint8Array(T * T * 3);
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
    const sx = Math.min(img.width - 1, (x * img.width / T) | 0), sy = Math.min(img.height - 1, (y * img.height / T) | 0);
    const q = (sy * img.width + sx) * 4, d = (y * T + x) * 3;
    const a = img.rgba[q + 3] / 255;
    rgb[d] = Math.round(img.rgba[q] * a + 24 * (1 - a)); rgb[d + 1] = Math.round(img.rgba[q + 1] * a + 26 * (1 - a)); rgb[d + 2] = Math.round(img.rgba[q + 2] * a + 36 * (1 - a));
  }
  out.push({ file: t, locate: locate.filter(l => l.file === t), fresh: Buffer.from(rgb).toString('base64') });
}
fs.writeFileSync('visual-source.json', JSON.stringify(out, null, 1));
console.log(JSON.stringify(out.map(o => ({ file: o.file.split('\\').pop(), tiles: o.locate.length }))));
