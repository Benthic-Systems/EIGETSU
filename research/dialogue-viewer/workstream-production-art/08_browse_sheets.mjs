// 08_browse_sheets.mjs - browsable contact sheets for ALL illustration candidates.
// Rules are explicit and documented in the output index. Thumbnails come from the feature records.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { encodePNG } = await import(pathToFileURL('<RESEARCH_ROOT>/workstream-chapter-sprites/png-zlib.mjs').href);

const rows = [];
for (const f of ['texture-features.jsonl', 'texture-features-extra.jsonl', 'texture-features-bc7.jsonl']) {
  if (!fs.existsSync(f)) continue;
  for (const line of fs.readFileSync(f, 'utf8').trim().split('\n')) rows.push(JSON.parse(line));
}
const names = JSON.parse(fs.readFileSync('texture-names.json', 'utf8'));
const ROOT = '<EXTRACTION_ROOT>';
for (const r of rows) r.names = names[path.join(ROOT, r.file).replace(/\\\\/g, '\\')] || [];
const ok = rows.filter(r => r.status === 'ok' && r.thumb);

const ART_NAME = /^(stl_(eve_speech|cutin_face|chapter|chara_name|vs_name)|text_(chara_name|themesong))/;
const buckets = { namedArt: [], unnamedArt: [] };
for (const r of ok) {
  if (r.names.some(n => ART_NAME.test(n))) { buckets.namedArt.push(r); continue; }
  if (r.names.length) continue; // named non-art families excluded
  if (r.transparent >= 0.2) continue;
  if (r.w * r.h < 512 * 512) continue;
  if (r.colors < 128) continue;
  if (r.white < 0.15 && r.sat < 0.35) continue;
  buckets.unnamedArt.push(r);
}
// Dedupe only the unnamed bucket (named families are kept complete).
const sig = r => Buffer.from(r.thumb, 'base64');
const dist = (a, b) => { let d = 0; for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]); return d / a.length; };
const seen = [];
buckets.unnamedArt = buckets.unnamedArt.filter(r => {
  const s = sig(r);
  if (seen.some(x => dist(x, s) < 6)) return false;
  seen.push(s);
  return true;
});

const TILE = 96, PAD = 4, COLS = 12, ROWS = 12;
const index = [];
for (const [bucket, list] of Object.entries(buckets)) {
  const pages = Math.ceil(list.length / (COLS * ROWS));
  for (let page = 0; page < pages; page++) {
    const slice = list.slice(page * COLS * ROWS, (page + 1) * COLS * ROWS);
    const W = COLS * (TILE + PAD), H = ROWS * (TILE + PAD);
    const rgba = new Uint8Array(W * H * 4).fill(0);
    for (let i = 0; i < rgba.length; i += 4) { rgba[i] = 24; rgba[i + 1] = 26; rgba[i + 2] = 36; rgba[i + 3] = 255; }
    const entries = [];
    slice.forEach((r, i) => {
      const thumb = Buffer.from(r.thumb, 'base64');
      const x0 = (i % COLS) * (TILE + PAD), y0 = Math.floor(i / COLS) * (TILE + PAD);
      for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
        const sx = Math.min(23, (x * 24 / TILE) | 0), sy = Math.min(23, (y * 24 / TILE) | 0);
        const q = (sy * 24 + sx) * 3, d = ((y0 + y) * W + x0 + x) * 4;
        rgba[d] = thumb[q]; rgba[d + 1] = thumb[q + 1]; rgba[d + 2] = thumb[q + 2]; rgba[d + 3] = 255;
      }
      entries.push({ tile: i, file: r.file, texture: r.texture ?? 0, w: r.w, h: r.h, format: r.format, names: r.names.slice(0, 2), white: r.white, sat: r.sat, colors: r.colors });
    });
    const name = 'browse-' + bucket + '-' + String(page).padStart(2, '0') + '.png';
    fs.writeFileSync(name, encodePNG(rgba, W, H));
    index.push({ bucket, page, sheet: name, entries });
  }
}
fs.writeFileSync('browse-index.json', JSON.stringify(index, null, 1));
const gallery = '<!doctype html><meta charset="utf-8"><title>Production art browse sheets</title><body style="background:#181a24;color:#e6e6e6;font:14px Inter,sans-serif">' +
  '<h1>Production art browse sheets</h1><p>namedArt = every sprite of the named artwork families (speech busts, cutin faces, chapter cards, name plates, theme song). unnamedArt = unnamed, opaque, large, illustration-like textures, de-duplicated.</p>' +
  index.map(p => '<h2>' + p.bucket + ' ' + p.page + '</h2><img src="' + p.sheet + '" style="max-width:100%">').join('') + '</body>';
fs.writeFileSync('gallery.html', gallery);
console.log(JSON.stringify({ namedArt: buckets.namedArt.length, unnamedArt: buckets.unnamedArt.length, pages: index.length }, null, 2));
