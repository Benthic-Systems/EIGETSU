// 04_contact_sheets.mjs - stack one representative per signature cluster into a per-name sheet.
// Rows are clusters in ascending id order, each scaled to a common width, separated by grey bars.
// Usage: node 04_contact_sheets.mjs <export-manifest.json> <outDir>
// Env: EIGETSU_ROOT (checkout root; default <PROJECT_WORKSPACE>\\worktrees\\fatesr-tier2)
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [manifestFile, outDir] = process.argv.slice(2);
const eigetsu = process.env.EIGETSU_ROOT ?? '<PROJECT_WORKSPACE>\\worktrees\\fatesr-tier2';
const src = path.join(eigetsu, 'tools/eigetsu-asset-viewer/src');
const { parseG1T, decodeTexture } = await import(pathToFileURL(path.join(src, 'formats.js')).href);
const { encodePNG } = await import(new URL('./png-zlib.mjs', import.meta.url).href);
const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
const sheetDir = path.join(outDir, 'sheets');
fs.mkdirSync(sheetDir, { recursive: true });

function crop(img, uv) {
  const { width: w, height: h, rgba } = img;
  const x0 = Math.max(0, Math.min(w, Math.round(uv.u0 * w)));
  const x1 = Math.max(0, Math.min(w, Math.round(uv.u1 * w)));
  const y0 = Math.max(0, Math.min(h, Math.round(uv.v0 * h)));
  const y1 = Math.max(0, Math.min(h, Math.round(uv.v1 * h)));
  const cw = x1 - x0, ch = y1 - y0;
  const out = new Uint8Array(cw * ch * 4);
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
  const th = Math.max(1, Math.round(h * tw / w));
  const out = new Uint8Array(tw * th * 4);
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
    const sx0 = Math.floor(x * w / tw), sx1 = Math.max(sx0 + 1, Math.floor((x + 1) * w / tw));
    const sy0 = Math.floor(y * h / th), sy1 = Math.max(sy0 + 1, Math.floor((y + 1) * h / th));
    let r = 0, g = 0, b = 0, n = 0;
    for (let sy = sy0; sy < sy1; sy++) for (let sx = sx0; sx < sx1; sx++) {
      const q = (sy * w + sx) * 4; r += rgba[q]; g += rgba[q + 1]; b += rgba[q + 2]; n++;
    }
    const q = (y * tw + x) * 4;
    out[q] = r / n; out[q + 1] = g / n; out[q + 2] = b / n; out[q + 3] = 255;
  }
  return out;
}

const writtenByKey = new Map(manifest.written.map(w => [w.name + '|' + w.cluster, w]));
const byName = new Map();
for (const r of manifest.records) if (r.status === 'exported') { byName.get(r.name) ?? byName.set(r.name, []).set(r.name, byName.get(r.name) ?? []); }
const names = [...new Set(manifest.records.filter(r => r.status === 'exported').map(r => r.name))].sort();
const sheets = [];
for (const name of names) {
  const recs = manifest.records.filter(r => r.name === name && r.status === 'exported');
  const clusterIds = [...new Set(recs.map(r => r.cluster))].sort((a, b) => a - b);
  const rows = [];
  for (const cid of clusterIds) {
    const rep = recs.filter(r => r.cluster === cid).sort((a, b) => b.crop.width * b.crop.height - a.crop.width * a.crop.height)[0];
    const parsed = parseG1T(fs.readFileSync(rep.g1t));
    const img = crop(decodeTexture(parsed, 0, 0), rep.uv);
    rows.push({ cid, img });
  }
  // The viewer's PNG encoder uses stored deflate blocks, so the file is about as large as the
  // raw pixels. Cap the sheet near 4M pixels to stay under the 20 MB media ingestion limit.
  const maxWidth = Math.max(...rows.map(r => r.img.width));
  const ratio = rows.reduce((n, r) => n + r.img.height / r.img.width, 0);
  const width = Math.max(1, Math.min(1600, maxWidth, Math.floor(Math.sqrt(4_000_000 / ratio))));
  const scaled = rows.map(r => ({ cid: r.cid, ...(() => { const s = scale(onBlack(r.img.rgba), r.img.width, r.img.height, width); return { rgba: s, width, height: s.length / 4 / width }; })() }));
  const gap = 6;
  const totalH = scaled.reduce((n, r) => n + r.height + gap, 0);
  const sheet = new Uint8Array(width * totalH * 4);
  let at = 0;
  for (const r of scaled) {
    sheet.set(r.rgba, at * width * 4); at += r.height;
    for (let y = 0; y < gap; y++) for (let x = 0; x < width; x++) {
      const q = (at * width + x) * 4; sheet[q] = 96; sheet[q + 1] = 96; sheet[q + 2] = 96; sheet[q + 3] = 255;
    }
    at += gap;
  }
  const file = path.join(sheetDir, name + '_sheet.png');
  fs.writeFileSync(file, encodePNG(sheet, width, totalH));
  sheets.push({ name, file, clusters: scaled.map(r => ({ cluster: r.cid, height: r.height })), width, height: totalH });
}
fs.writeFileSync(path.join(outDir, 'sheets.json'), JSON.stringify(sheets, null, 2));
console.log(JSON.stringify(sheets.map(s => ({ name: s.name, clusters: s.clusters.length, size: s.width + 'x' + s.height })), null, 2));
