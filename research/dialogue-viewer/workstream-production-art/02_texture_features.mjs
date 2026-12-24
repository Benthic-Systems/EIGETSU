// 02_texture_features.mjs - decode every G1T (texture 0) and record art-style features
// plus a 24x24 thumbnail. Read-only on the extraction; output stays in this folder.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.argv[2];
const outFile = process.argv[3] || 'texture-features.jsonl';
const eigetsu = process.env.EIGETSU_ROOT;
const { parseG1T, decodeTexture } = await import(pathToFileURL(path.join(eigetsu, 'tools/eigetsu-asset-viewer/src/formats.js')).href);

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (e.isFile() && e.name.endsWith('.g1t')) yield p;
  }
}
const stream = fs.createWriteStream(outFile);
const THUMB = 24, CELLS = 48;
let count = 0, failed = 0, unsupported = 0;
const started = Date.now();
for (const file of walk(root)) {
  let rec = { file: path.relative(root, file) };
  try {
    const bytes = fs.readFileSync(file);
    rec.bytes = bytes.length;
    const parsed = parseG1T(bytes);
    const tex = parsed.textures[0];
    rec.w = tex.width; rec.h = tex.height; rec.format = tex.formatName; rec.mips = tex.mips; rec.slices = tex.slices;
    rec.textures = parsed.textures.length;
    if (!tex.supported) { rec.status = 'unsupported'; rec.reason = tex.reason; unsupported++; }
    else {
      const img = decodeTexture(parsed, 0, 0);
      const { width: w, height: h, rgba } = img;
      const cellSum = new Float64Array(CELLS * CELLS), cellN = new Float64Array(CELLS * CELLS);
      const thumb = new Uint8Array(THUMB * THUMB * 3);
      const thumbN = new Float64Array(THUMB * THUMB);
      let alphaSum = 0, transparent = 0, opaque = 0, satSum = 0, white = 0, dark = 0, n = 0;
      const colors = new Set();
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const q = (y * w + x) * 4;
        const r = rgba[q], g = rgba[q + 1], b = rgba[q + 2], a = rgba[q + 3];
        n++;
        alphaSum += a;
        if (a < 16) transparent++; else if (a > 239) opaque++;
        if (a >= 16) {
          const lum = (r * 0.299 + g * 0.587 + b * 0.114) * (a / 255);
          const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
          satSum += mx - mn;
          if (mn > 217) white++;
          if (mx < 40) dark++;
          const cx = Math.min(CELLS - 1, (x * CELLS / w) | 0), cy = Math.min(CELLS - 1, (y * CELLS / h) | 0);
          cellSum[cy * CELLS + cx] += lum; cellN[cy * CELLS + cx] += 1;
          const tx = Math.min(THUMB - 1, (x * THUMB / w) | 0), ty = Math.min(THUMB - 1, (y * THUMB / h) | 0);
          const ti = ty * THUMB + tx;
          thumb[ti * 3] += r; thumb[ti * 3 + 1] += g; thumb[ti * 3 + 2] += b; thumbN[ti]++;
          if (colors.size < 8000) colors.add((r >> 4) << 8 | (g >> 4) << 4 | (b >> 4));
        }
      }
      const grid = new Float64Array(CELLS * CELLS);
      for (let i = 0; i < grid.length; i++) grid[i] = cellN[i] ? cellSum[i] / cellN[i] : 0;
      let edge = 0;
      for (let y = 0; y < CELLS; y++) for (let x = 0; x < CELLS; x++) {
        const v = grid[y * CELLS + x];
        if (x + 1 < CELLS) edge += Math.abs(v - grid[y * CELLS + x + 1]);
        if (y + 1 < CELLS) edge += Math.abs(v - grid[(y + 1) * CELLS + x]);
      }
      edge /= CELLS * CELLS * 2 * 255;
      let lumSum = 0, lumSq = 0;
      for (const v of grid) { lumSum += v; lumSq += v * v; }
      for (let i = 0; i < thumb.length; i += 3) {
        const k = thumbN[i / 3] || 1;
        thumb[i] = Math.round(thumb[i] / k); thumb[i + 1] = Math.round(thumb[i + 1] / k); thumb[i + 2] = Math.round(thumb[i + 2] / k);
      }
      const vis = Math.max(1, n - transparent);
      rec.alphaMean = +(alphaSum / n / 255).toFixed(3);
      rec.transparent = +(transparent / n).toFixed(3);
      rec.opaque = +(opaque / n).toFixed(3);
      rec.sat = +(satSum / vis / 255).toFixed(3);
      rec.lumMean = +(lumSum / (CELLS * CELLS) / 255).toFixed(3);
      rec.lumStd = +(Math.sqrt(Math.max(0, lumSq / (CELLS * CELLS) - (lumSum / (CELLS * CELLS)) ** 2)) / 255).toFixed(3);
      rec.white = +(white / vis).toFixed(3);
      rec.dark = +(dark / vis).toFixed(3);
      rec.edge = +edge.toFixed(4);
      rec.colors = colors.size;
      rec.thumb = Buffer.from(thumb).toString('base64');
      rec.status = 'ok';
    }
  } catch (e) { rec.status = 'failed'; rec.reason = String(e).slice(0, 120); failed++; }
  stream.write(JSON.stringify(rec) + '\n');
  count++;
  if (count % 1000 === 0) console.log(count, Math.round((Date.now() - started) / 1000) + 's');
}
stream.end();
console.log(JSON.stringify({ count, failed, unsupported, seconds: Math.round((Date.now() - started) / 1000) }));
