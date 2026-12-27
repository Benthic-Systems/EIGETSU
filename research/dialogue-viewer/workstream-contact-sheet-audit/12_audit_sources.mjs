// 12_audit_sources.mjs - re-render sampled tiles of the hires and chapter sheets from their source files.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const EIGETSU = '<PROJECT_WORKSPACE>/worktrees/fatesr-tier2';
const { parseG1T, decodeTexture } = await import(pathToFileURL(EIGETSU + '/tools/eigetsu-asset-viewer/src/formats.js').href);
const ROOT = '<EXTRACTION_ROOT>';
const PROD = '<RESEARCH_ROOT>\\workstream-production-art';
const CHAP = '<RESEARCH_ROOT>\\workstream-chapter-sprites';

// ---------- hires sheets ----------
const hires = JSON.parse(fs.readFileSync(path.join(PROD, 'browse-hires-index.json'), 'utf8'));
const hiresPages = new Map(hires.map(p => [p.sheet, p]));
const hiresSamples = [];
const wanted = [];
for (const p of hires) {
  if (p.page > 2) continue;
  const step = Math.max(1, Math.floor(p.entries.length / 3));
  for (let i = 0; i < p.entries.length; i += step) wanted.push([p, p.entries[i]]);
}
const cache = new Map();
function load(file) { if (!cache.has(file)) cache.set(file, parseG1T(fs.readFileSync(path.join(ROOT, file)))); return cache.get(file); }
for (const [p, r] of wanted.slice(0, 12)) {
  if (r.format === 'BC7') continue;
  let img;
  try { img = decodeTexture(load(r.file), r.texture ?? 0, 0); } catch { continue; }
  const TILE = p.bucket === 'namedArt' ? 180 : 360, COLS = p.bucket === 'namedArt' ? 8 : 8, ROWS = p.bucket === 'namedArt' ? 8 : 2;
  const x0 = (r.tile % COLS) * (TILE + 4), y0 = Math.floor(r.tile / COLS) * (TILE + 4);
  const th = Math.max(1, Math.round(TILE * img.height / img.width));
  const rgb = new Uint8Array(TILE * Math.min(th, TILE) * 3);
  for (let y = 0; y < Math.min(th, TILE); y++) for (let x = 0; x < TILE; x++) {
    const sx = Math.min(img.width - 1, (x * img.width / TILE) | 0), sy = Math.min(img.height - 1, (y * img.height / th) | 0);
    const q = (sy * img.width + sx) * 4, d = (y * TILE + x) * 3;
    const a = img.rgba[q + 3] / 255, bg = [245, 243, 238];
    rgb[d] = Math.round(img.rgba[q] * a + bg[0] * (1 - a));
    rgb[d + 1] = Math.round(img.rgba[q + 1] * a + bg[1] * (1 - a));
    rgb[d + 2] = Math.round(img.rgba[q + 2] * a + bg[2] * (1 - a));
  }
  hiresSamples.push({ sheet: p.sheet, tile: r.tile, file: r.file, texture: r.texture ?? 0, x0, y0, w: TILE, h: Math.min(th, TILE), format: r.format, rgb: Buffer.from(rgb).toString('base64') });
}

// ---------- chapter sheets ----------
const manifest = JSON.parse(fs.readFileSync(path.join(CHAP, 'export-manifest.json'), 'utf8'));
const sheets = JSON.parse(fs.readFileSync(path.join(CHAP, 'sheets.json'), 'utf8'));
function crop(img, uv) {
  const { width: w, height: h, rgba } = img;
  const x0 = Math.max(0, Math.min(w, Math.round(uv.u0 * w))), x1 = Math.max(0, Math.min(w, Math.round(uv.u1 * w)));
  const y0 = Math.max(0, Math.min(h, Math.round(uv.v0 * h))), y1 = Math.max(0, Math.min(h, Math.round(uv.v1 * h)));
  const cw = x1 - x0, ch = y1 - y0, out = new Uint8Array(cw * ch * 4);
  for (let y = 0; y < ch; y++) { const row = ((y0 + y) * w + x0) * 4; out.set(rgba.subarray(row, row + cw * 4), y * cw * 4); }
  return { rgba: out, width: cw, height: ch };
}
function onBlack(rgba) {
  const out = new Uint8Array(rgba.length);
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3] / 255;
    for (let k = 0; k < 3; k++) out[i + k] = Math.round(rgba[i + k] * a + 16 * (1 - a));
    out[i + 3] = 255;
  }
  return out;
}
function scale(rgba, w, h, tw) {
  const th = Math.max(1, Math.round(h * tw / w)), out = new Uint8Array(tw * th * 4);
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
    const sx0 = Math.floor(x * w / tw), sx1 = Math.max(sx0 + 1, Math.floor((x + 1) * w / tw));
    const sy0 = Math.floor(y * h / th), sy1 = Math.max(sy0 + 1, Math.floor((y + 1) * h / th));
    let r = 0, g = 0, b = 0, n = 0;
    for (let sy = sy0; sy < sy1; sy++) for (let sx = sx0; sx < sx1; sx++) { const q = (sy * w + sx) * 4; r += rgba[q]; g += rgba[q + 1]; b += rgba[q + 2]; n++; }
    const q = (y * tw + x) * 4; out[q] = r / n; out[q + 1] = g / n; out[q + 2] = b / n; out[q + 3] = 255;
  }
  return out;
}
const chapterSamples = [];
const byName = new Map();
for (const r of manifest.records) if (r.status === 'exported') { if (!byName.has(r.name)) byName.set(r.name, []); byName.get(r.name).push(r); }
const sheetPicks = sheets.filter((s, i) => i % 6 === 0).slice(0, 6);
for (const s of sheetPicks) {
  const recs = byName.get(s.name) || [];
  const clusterIds = [...new Set(recs.map(r => r.cluster))].sort((a, b) => a - b);
  if (!clusterIds.length) continue;
  const cid = clusterIds[0];
  const rep = recs.filter(r => r.cluster === cid).sort((a, b) => b.crop.width * b.crop.height - a.crop.width * a.crop.height)[0];
  const parsed = parseG1T(fs.readFileSync(rep.g1t));
  const img = crop(decodeTexture(parsed, 0, 0), rep.uv);
  const scaled = scale(onBlack(img.rgba), img.width, img.height, s.width);
  const rowHeight = s.clusters[0].height;
  chapterSamples.push({ sheet: path.basename(s.file), name: s.name, cluster: cid, g1t: rep.g1t, row: 0, y0: 0, w: s.width, h: rowHeight, format: rep.texture.format, rgb: Buffer.from(scaled).toString('base64') });
}
fs.writeFileSync('audit-samples.json', JSON.stringify({ hires: hiresSamples, chapter: chapterSamples }, null, 1));
console.log(JSON.stringify({ hires: hiresSamples.length, chapter: chapterSamples.length, formats: [...new Set(hiresSamples.map(h => h.format))] }));
