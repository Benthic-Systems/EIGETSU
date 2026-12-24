// 06_refine.mjs - refined art candidates + high-resolution confirmation sheets + name families.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { parseG1T, decodeTexture } = await import(pathToFileURL(path.join(process.env.EIGETSU_ROOT, 'tools/eigetsu-asset-viewer/src/formats.js')).href);
const { encodePNG } = await import(pathToFileURL('<RESEARCH_ROOT>/workstream-chapter-sprites/png-zlib.mjs').href);
const ROOT = '<EXTRACTION_ROOT>';

const rows = [];
for (const f of ['texture-features.jsonl', 'texture-features-extra.jsonl']) {
  if (!fs.existsSync(f)) continue;
  for (const line of fs.readFileSync(f, 'utf8').trim().split('\n')) rows.push(JSON.parse(line));
}
const names = JSON.parse(fs.readFileSync('texture-names.json', 'utf8'));
for (const r of rows) r.names = names[path.join(ROOT, r.file).replace(/\\\\/g, '\\')] || [];
const ok = rows.filter(r => r.status === 'ok');
const sig = r => Buffer.from(r.thumb, 'base64');
const dist = (a, b) => { let d = 0; for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]); return d / a.length; };
for (const r of ok) r.paper = r.white * 1.2 + r.edge * 8 - r.sat * 2.5;
const opaque = ok.filter(r => r.transparent < 0.2 && r.w * r.h >= 256 * 256);
function dedupe(list, threshold) {
  const kept = [];
  for (const r of list) {
    const s = sig(r);
    if (!kept.some(k => dist(k.sig, s) < threshold)) kept.push({ ...r, sig: s });
  }
  return kept;
}
const paper = dedupe([...opaque].sort((a, b) => b.paper - a.paper), 8).slice(0, 36);
const color = dedupe([...opaque].sort((a, b) => (b.sat * 1.5 + b.colors / 1000 + b.edge * 3) - (a.sat * 1.5 + a.colors / 1000 + a.edge * 3)), 8).slice(0, 36);

const cache = new Map();
function load(file) { if (!cache.has(file)) cache.set(file, parseG1T(fs.readFileSync(path.join(ROOT, file)))); return cache.get(file); }
function render(list, outName, TILE = 300, COLS = 4) {
  const items = [];
  for (const c of list) {
    try {
      const img = decodeTexture(load(c.file), c.texture ?? 0, 0);
      items.push({ ...c, rgba: img.rgba, iw: img.width, ih: img.height });
    } catch (e) { items.push({ ...c, error: String(e).slice(0, 80) }); }
  }
  const drawn = items.filter(i => i.rgba);
  const heights = drawn.map(i => Math.max(1, Math.round(TILE * i.ih / i.iw)));
  const PAD = 6;
  const rowsN = Math.ceil(drawn.length / COLS);
  const rowH = [];
  for (let r = 0; r < rowsN; r++) rowH.push(Math.max(...heights.slice(r * COLS, r * COLS + COLS)));
  const W = COLS * (TILE + PAD), H = rowH.reduce((a, b) => a + b + PAD, PAD);
  const rgba = new Uint8Array(W * H * 4).fill(0);
  for (let i = 0; i < rgba.length; i += 4) { rgba[i] = 24; rgba[i + 1] = 26; rgba[i + 2] = 36; rgba[i + 3] = 255; }
  const index = [];
  drawn.forEach((it, k) => {
    const col = k % COLS, row = Math.floor(k / COLS);
    const x0 = col * (TILE + PAD);
    const y0 = PAD + rowH.slice(0, row).reduce((a, b) => a + b + PAD, 0);
    const th = Math.max(1, Math.round(TILE * it.ih / it.iw));
    for (let y = 0; y < th; y++) for (let x = 0; x < TILE; x++) {
      const sx = Math.min(it.iw - 1, (x * it.iw / TILE) | 0), sy = Math.min(it.ih - 1, (y * it.ih / th) | 0);
      const q = (sy * it.iw + sx) * 4, d = ((y0 + y) * W + x0 + x) * 4;
      const a = it.rgba[q + 3] / 255;
      rgba[d] = Math.round(it.rgba[q] * a + 24 * (1 - a));
      rgba[d + 1] = Math.round(it.rgba[q + 1] * a + 26 * (1 - a));
      rgba[d + 2] = Math.round(it.rgba[q + 2] * a + 36 * (1 - a));
      rgba[d + 3] = 255;
    }
    index.push({ tile: k, file: it.file, texture: it.texture ?? 0, w: it.w, h: it.h, format: it.format, names: it.names.slice(0, 3), paper: it.paper });
  });
  fs.writeFileSync(outName, encodePNG(rgba, W, H));
  fs.writeFileSync(outName.replace('.png', '.json'), JSON.stringify(index, null, 1));
  return index.length;
}
const a = render(paper, 'hires-paper-refined.png');
const b = render(color, 'hires-color-refined.png');

const fam = {};
for (const list of Object.values(names)) for (const n of list) { const k = n.replace(/[0-9]+/g, '#'); fam[k] = (fam[k] || 0) + 1; }
fs.writeFileSync('name-families.json', JSON.stringify(Object.entries(fam).sort((x, y) => y[1] - x[1]).slice(0, 200), null, 1));
console.log(JSON.stringify({ opaqueLarge: opaque.length, paperSheet: a, colorSheet: b, topFamilies: Object.entries(fam).sort((x, y) => y[1] - x[1]).slice(0, 12) }, null, 1));
