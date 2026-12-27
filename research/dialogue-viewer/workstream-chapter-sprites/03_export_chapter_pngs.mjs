// 03_export_chapter_pngs.mjs - decode every paired G1T atlas, crop the texinfo UV rect,
// signature the crop (24x24 alpha-weighted grey), cluster copies of each sprite name and
// write one representative PNG per cluster (raw RGBA + on-black preview).
// Read-only on game data. Usage: node 03_export_chapter_pngs.mjs <pairing.json> <outDir> [--threshold N]
// Env: EIGETSU_ROOT (checkout root; default <PROJECT_WORKSPACE>\\worktrees\\fatesr-tier2)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const [pairingFile, outDir] = args;
const threshold = args.includes('--threshold') ? Number(args[args.indexOf('--threshold') + 1]) : 12;
const eigetsu = process.env.EIGETSU_ROOT ?? '<PROJECT_WORKSPACE>\\worktrees\\fatesr-tier2';
const src = path.join(eigetsu, 'tools/eigetsu-asset-viewer/src');
const { parseG1T, decodeTexture } = await import(pathToFileURL(path.join(src, 'formats.js')).href);
const { encodePNG } = await import(new URL('./png-zlib.mjs', import.meta.url).href);

const pairing = JSON.parse(fs.readFileSync(pairingFile, 'utf8'));
const pngDir = path.join(outDir, 'pngs');
fs.mkdirSync(pngDir, { recursive: true });

function crop(img, uv) {
  const { width: w, height: h, rgba } = img;
  const x0 = Math.max(0, Math.min(w, Math.round(uv.u0 * w)));
  const x1 = Math.max(0, Math.min(w, Math.round(uv.u1 * w)));
  const y0 = Math.max(0, Math.min(h, Math.round(uv.v0 * h)));
  const y1 = Math.max(0, Math.min(h, Math.round(uv.v1 * h)));
  const cw = x1 - x0, ch = y1 - y0;
  if (cw <= 0 || ch <= 0) return null;
  const out = new Uint8Array(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    const row = ((y0 + y) * w + x0) * 4;
    out.set(rgba.subarray(row, row + cw * 4), y * cw * 4);
  }
  return { rgba: out, width: cw, height: ch, x0, y0, x1, y1 };
}
// 24x24 area-averaged, alpha-weighted grey; robust to resolution differences.
const SIG = 24;
function signature({ rgba, width: w, height: h }) {
  const sum = new Float64Array(SIG * SIG), weight = new Float64Array(SIG * SIG);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const q = (y * w + x) * 4, a = rgba[q + 3] / 255;
    const g = (rgba[q] * 0.299 + rgba[q + 1] * 0.587 + rgba[q + 2] * 0.114) * a;
    const sx = Math.min(SIG - 1, (x * SIG / w) | 0), sy = Math.min(SIG - 1, (y * SIG / h) | 0);
    sum[sy * SIG + sx] += g; weight[sy * SIG + sx] += a;
  }
  const out = new Uint8Array(SIG * SIG);
  for (let i = 0; i < out.length; i++) out[i] = weight[i] ? Math.round(sum[i] / weight[i]) : 0;
  return out;
}
const distance = (a, b) => {
  let d = 0;
  for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]);
  return d / a.length;
};

// Pass 1: metadata + signatures.
const records = [];
for (const entry of pairing.results) {
  for (const rec of entry.records) {
    const base = { name: rec.name, uv: rec.uv, texinfo: entry.texinfo, g1t: entry.g1t, g1tSha256: entry.g1tSha256 };
    if (!entry.g1t) { records.push({ ...base, status: 'unpaired' }); continue; }
    let parsed, tex, img;
    try {
      parsed = parseG1T(fs.readFileSync(entry.g1t));
      tex = parsed.textures[0];
      if (!tex.supported) throw new Error(tex.reason);
      if (tex.formatName === 'BC7') { records.push({ ...base, status: 'bc7-needs-gpu' }); continue; }
      img = decodeTexture(parsed, 0, 0);
    } catch (e) { records.push({ ...base, status: 'decode-failed', reason: String(e) }); continue; }
    const c = crop(img, rec.uv);
    if (!c) { records.push({ ...base, status: 'empty-crop' }); continue; }
    records.push({ ...base, status: 'exported', texture: { width: tex.width, height: tex.height, format: tex.formatName },
      crop: { x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1, width: c.width, height: c.height },
      cropSha256: crypto.createHash('sha256').update(c.rgba).digest('hex'), signature: [...signature(c)] });
  }
}

// Pass 2: greedy clustering per name by signature distance (largest crops seed first).
const byName = new Map();
for (const r of records) { if (!byName.has(r.name)) byName.set(r.name, []); byName.get(r.name).push(r); }
const clusters = [];
for (const [name, list] of byName) {
  const sorted = [...list].sort((a, b) => (b.crop ? b.crop.width * b.crop.height : 0) - (a.crop ? a.crop.width * a.crop.height : 0));
  const reps = [];
  for (const r of sorted) {
    if (!r.signature) continue;
    const sig = Uint8Array.from(r.signature);
    let hit = reps.find(c => distance(c.sig, sig) <= threshold);
    if (!hit) { hit = { id: reps.length, sig, members: [] }; reps.push(hit); }
    hit.members.push(r);
    r.cluster = hit.id;
  }
  clusters.push({ name, clusters: reps.map(c => ({ id: c.id, count: c.members.length, sizes: [...new Set(c.members.map(m => m.crop.width + 'x' + m.crop.height))], maxPixels: Math.max(...c.members.map(m => m.crop.width * m.crop.height)) })) });
}

// Pass 3: write one representative per cluster (largest crop).
const written = [];
for (const r of records) {
  if (r.status !== 'exported') continue;
  const list = byName.get(r.name);
  const isRep = list.filter(o => o.cluster === r.cluster).every(o => (o.crop.width * o.crop.height) <= (r.crop.width * r.crop.height)) &&
    list.filter(o => o.cluster === r.cluster).indexOf(r) === list.filter(o => o.cluster === r.cluster).findIndex(o => (o.crop.width * o.crop.height) === r.crop.width * r.crop.height);
  if (!isRep) continue;
  const parsed = parseG1T(fs.readFileSync(r.g1t));
  const c = crop(decodeTexture(parsed, 0, 0), r.uv);
  const stem = `${r.name}__c${r.cluster}`;
  const raw = path.join(pngDir, stem + '.png');
  fs.writeFileSync(raw, encodePNG(c.rgba, c.width, c.height));
  const comp = new Uint8Array(c.rgba.length);
  for (let i = 0; i < c.rgba.length; i += 4) {
    const a = c.rgba[i + 3] / 255;
    for (let k = 0; k < 3; k++) comp[i + k] = Math.round(c.rgba[i + k] * a + 16 * (1 - a));
    comp[i + 3] = 255;
  }
  const onBlack = path.join(pngDir, stem + '_onblack.png');
  fs.writeFileSync(onBlack, encodePNG(comp, c.width, c.height));
  written.push({ name: r.name, cluster: r.cluster, raw, onBlack, width: c.width, height: c.height });
}
fs.writeFileSync(path.join(outDir, 'export-manifest.json'), JSON.stringify({ threshold, records, clusters, written }, null, 2));
console.log(JSON.stringify({ records: records.length, exported: records.filter(r => r.status === 'exported').length, clusters: clusters.reduce((n, c) => n + c.clusters.length, 0), written: written.length }, null, 2));
