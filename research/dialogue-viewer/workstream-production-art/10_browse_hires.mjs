// 10_browse_hires.mjs - high-resolution browse pages with alpha compositing.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { parseG1T, decodeTexture } = await import(pathToFileURL(path.join(process.env.EIGETSU_ROOT, 'tools/eigetsu-asset-viewer/src/formats.js')).href);
const { encodePNG } = await import(pathToFileURL('<RESEARCH_ROOT>/workstream-chapter-sprites/png-zlib.mjs').href);
const { decodeBC7 } = await import(pathToFileURL(path.join(process.env.EIGETSU_ROOT, 'tools/eigetsu-asset-viewer/src/renderer.js')).href);
const ROOT = '<EXTRACTION_ROOT>';

const rows = [];
for (const f of ['texture-features.jsonl', 'texture-features-extra.jsonl', 'texture-features-bc7.jsonl']) {
  if (!fs.existsSync(f)) continue;
  for (const line of fs.readFileSync(f, 'utf8').trim().split('\n')) rows.push(JSON.parse(line));
}
const names = JSON.parse(fs.readFileSync('texture-names.json', 'utf8'));
for (const r of rows) r.names = names[path.join(ROOT, r.file).replace(/\\\\/g, '\\')] || [];
const ok = rows.filter(r => r.status === 'ok' && r.thumb);
const ART_NAME = /^(stl_(eve_speech|cutin_face|chapter|chara_name|vs_name)|text_(chara_name|themesong))/;
const named = ok.filter(r => r.names.some(n => ART_NAME.test(n))).sort((a, b) => (a.names[0] || '').localeCompare(b.names[0] || '', 'en', { numeric: true }));
const unnamedRaw = ok.filter(r => !r.names.length && r.transparent < 0.2 && r.w * r.h >= 512 * 512 && r.colors >= 128 && (r.white >= 0.15 || r.sat >= 0.35))
  .sort((a, b) => b.colors - a.colors);
const sig = r => Buffer.from(r.thumb, 'base64');
const dist = (a, b) => { let d = 0; for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]); return d / a.length; };
const seen = [];
const unnamed = unnamedRaw.filter(r => { const s = sig(r); if (seen.some(x => dist(x, s) < 6)) return false; seen.push(s); return true; });

const cache = new Map();
function load(file) { if (!cache.has(file)) cache.set(file, parseG1T(fs.readFileSync(path.join(ROOT, file)))); return cache.get(file); }
function render(list, bucket, TILE, COLS, ROWS, bg) {
  const index = [];
  const perPage = COLS * ROWS;
  for (let page = 0; page < Math.ceil(list.length / perPage); page++) {
    const slice = list.slice(page * perPage, (page + 1) * perPage);
    const W = COLS * (TILE + 4), H = ROWS * (TILE + 4);
    const rgba = new Uint8Array(W * H * 4);
    for (let i = 0; i < rgba.length; i += 4) { rgba[i] = 24; rgba[i + 1] = 26; rgba[i + 2] = 36; rgba[i + 3] = 255; }
    const entries = [];
    slice.forEach((r, i) => {
      let img = null;
      try {
        img = decodeTexture(load(r.file), r.texture ?? 0, 0);
        if (img.compressed) img = decodeBC7(img);
      } catch { return; }
      const x0 = (i % COLS) * (TILE + 4), y0 = Math.floor(i / COLS) * (TILE + 4);
      const th = Math.max(1, Math.round(TILE * img.height / img.width));
      for (let y = 0; y < Math.min(th, TILE); y++) for (let x = 0; x < TILE; x++) {
        const sx = Math.min(img.width - 1, (x * img.width / TILE) | 0), sy = Math.min(img.height - 1, (y * img.height / th) | 0);
        const q = (sy * img.width + sx) * 4, d = ((y0 + y) * W + x0 + x) * 4;
        const a = img.rgba[q + 3] / 255;
        rgba[d] = Math.round(img.rgba[q] * a + bg[0] * (1 - a));
        rgba[d + 1] = Math.round(img.rgba[q + 1] * a + bg[1] * (1 - a));
        rgba[d + 2] = Math.round(img.rgba[q + 2] * a + bg[2] * (1 - a));
        rgba[d + 3] = 255;
      }
      entries.push({ tile: i, file: r.file, texture: r.texture ?? 0, w: r.w, h: r.h, format: r.format, names: r.names.slice(0, 2) });
    });
    const name = 'hires-browse-' + bucket + '-' + String(page).padStart(2, '0') + '.png';
    fs.writeFileSync(name, encodePNG(rgba, W, H));
    index.push({ bucket, page, sheet: name, entries });
    console.log(name, entries.length);
  }
  return index;
}
const index = [
  ...render(named, 'namedArt', 180, 8, 8, [245, 243, 238]),
  ...render(unnamed, 'unnamedArt', 360, 4, 2, [245, 243, 238]),
];
fs.writeFileSync('browse-hires-index.json', JSON.stringify(index, null, 1));
const gallery = '<!doctype html><meta charset="utf-8"><title>Production art browse sheets (high resolution)</title><body style="background:#181a24;color:#e6e6e6;font:14px Inter,sans-serif">' +
  '<h1>Production art browse sheets - high resolution</h1><p>Alpha-composited over the paper background. namedArt = every sprite of the named artwork families, sorted by name. unnamedArt = de-duplicated unnamed illustration-like textures (richest first).</p>' +
  index.map(p => '<h2>' + p.bucket + ' ' + p.page + '</h2><img src="' + p.sheet + '" style="max-width:100%">').join('') + '</body>';
fs.writeFileSync('gallery-hires.html', gallery);
console.log(JSON.stringify({ named: named.length, unnamed: unnamed.length, pages: index.length }));
