import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { parseG1T, decodeTexture } = await import(pathToFileURL(path.join(process.env.EIGETSU_ROOT, 'tools/eigetsu-asset-viewer/src/formats.js')).href);
const { encodePNG } = await import(pathToFileURL('<RESEARCH_ROOT>/workstream-chapter-sprites/png-zlib.mjs').href);
const ROOT = '<EXTRACTION_ROOT>'; // placeholder, replaced below

const index = JSON.parse(fs.readFileSync('browse-index.json', 'utf8'));
const picks = index.find(p => p.bucket === 'namedArt' && p.page === 0).entries.slice(0, 6);
const TILE = 240, ROW = TILE + 10, COLS = 3;
const rowsN = Math.ceil(picks.length / COLS);
const W = COLS * (TILE + 8), H = rowsN * 2 * (ROW + 14);
const rgba = new Uint8Array(W * H * 4);
for (let i = 0; i < rgba.length; i += 4) { rgba[i] = 24; rgba[i + 1] = 26; rgba[i + 2] = 36; rgba[i + 3] = 255; }
const features = new Map();
for (const f of ['texture-features.jsonl', 'texture-features-extra.jsonl', 'texture-features-bc7.jsonl']) {
  if (!fs.existsSync(f)) continue;
  for (const line of fs.readFileSync(f, 'utf8').trim().split('\n')) { const r = JSON.parse(line); features.set(r.file + '|' + (r.texture ?? 0), r); }
}
function blit(src, sw, sh, x0, y0, tw, th) {
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
    const sx = Math.min(sw - 1, (x * sw / tw) | 0), sy = Math.min(sh - 1, (y * sh / th) | 0);
    const q = (sy * sw + sx) * 4, d = ((y0 + y) * W + x0 + x) * 4;
    rgba[d] = src[q]; rgba[d + 1] = src[q + 1]; rgba[d + 2] = src[q + 2]; rgba[d + 3] = 255;
  }
}
picks.forEach((p, i) => {
  const col = i % COLS, row = Math.floor(i / COLS);
  const x0 = col * (TILE + 8);
  const yTop = row * 2 * (ROW + 14);
  const yBot = yTop + ROW + 14;
  // Top: the stored thumbnail exactly as the sheet showed it (24x24 upscaled).
  const rec = features.get(p.file + '|' + (p.texture ?? 0));
  if (rec && rec.thumb) {
    const thumb = Buffer.from(rec.thumb, 'base64');
    for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
      const sx = Math.min(23, (x * 24 / TILE) | 0), sy = Math.min(23, (y * 24 / TILE) | 0);
      const q = (sy * 24 + sx) * 3, d = ((yTop + y) * W + x0 + x) * 4;
      rgba[d] = thumb[q]; rgba[d + 1] = thumb[q + 1]; rgba[d + 2] = thumb[q + 2];
    }
  }
  // Bottom: the full-resolution decode over a checkerboard.
  try {
    const parsed = parseG1T(fs.readFileSync(path.join(ROOT, p.file)));
    const img = decodeTexture(parsed, p.texture ?? 0, 0);
    const th = Math.max(1, Math.min(TILE, Math.round(TILE * img.height / img.width)));
    for (let y = 0; y < th; y++) for (let x = 0; x < TILE; x++) {
      const sx = Math.min(img.width - 1, (x * img.width / TILE) | 0), sy = Math.min(img.height - 1, (y * img.height / th) | 0);
      const q = (sy * img.width + sx) * 4, d = ((yBot + y) * W + x0 + x) * 4;
      const a = img.rgba[q + 3] / 255, c = ((x >> 3) + (y >> 3)) % 2 ? 200 : 235;
      for (let k = 0; k < 3; k++) rgba[d + k] = Math.round(img.rgba[q + k] * a + c * (1 - a));
    }
  } catch {}
});
fs.writeFileSync('black-tiles-comparison.png', encodePNG(rgba, W, H));
console.log('written black-tiles-comparison.png', W, 'x', H);
