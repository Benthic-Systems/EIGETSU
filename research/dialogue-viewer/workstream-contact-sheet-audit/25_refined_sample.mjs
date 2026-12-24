// 25_refined_sample.mjs - re-render sampled tiles of the refined sheets.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { parseG1T, decodeTexture } = await import(pathToFileURL('<PROJECT_WORKSPACE>/worktrees/fatesr-tier2/tools/eigetsu-asset-viewer/src/formats.js').href);
const ROOT = '<EXTRACTION_ROOT>';
const PROD = '<RESEARCH_ROOT>\\workstream-production-art';
const out = [];
for (const [sheet, idx] of [['hires-paper-refined.png', 'hires-paper-refined.json'], ['hires-color-refined.png', 'hires-color-refined.json']]) {
  const rows = JSON.parse(fs.readFileSync(path.join(PROD, idx), 'utf8'));
  for (const k of [0, 13, 30]) {
    const r = rows[k]; if (!r) continue;
    const img = decodeTexture(parseG1T(fs.readFileSync(path.join(ROOT, r.file))), r.texture ?? 0, 0);
    const TILE = 300, th = Math.max(1, Math.round(TILE * img.height / img.width));
    const rgb = new Uint8Array(TILE * th * 3);
    for (let y = 0; y < th; y++) for (let x = 0; x < TILE; x++) {
      const sx = Math.min(img.width - 1, (x * img.width / TILE) | 0), sy = Math.min(img.height - 1, (y * img.height / th) | 0);
      const q = (sy * img.width + sx) * 4, d = (y * TILE + x) * 3;
      const a = img.rgba[q + 3] / 255;
      rgb[d] = Math.round(img.rgba[q] * a + 24 * (1 - a)); rgb[d + 1] = Math.round(img.rgba[q + 1] * a + 26 * (1 - a)); rgb[d + 2] = Math.round(img.rgba[q + 2] * a + 36 * (1 - a));
    }
    out.push({ sheet, tile: k, file: r.file, w: TILE, h: th, rgb: Buffer.from(rgb).toString('base64') });
  }
}
fs.writeFileSync('refined-samples.json', JSON.stringify(out));
console.log('sampled', out.length);
