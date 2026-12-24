// 03_extra_textures.mjs - classify textures beyond index 0 in multi-texture G1T files.
// Reads texture-features.jsonl (from 02) to find containers with more than one texture,
// then decodes the remaining indices. Read-only on the extraction.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.argv[2];
const baseFile = process.argv[3] || 'texture-features.jsonl';
const outFile = process.argv[4] || 'texture-features-extra.jsonl';
const eigetsu = process.env.EIGETSU_ROOT;
const { parseG1T, decodeTexture } = await import(pathToFileURL(path.join(eigetsu, 'tools/eigetsu-asset-viewer/src/formats.js')).href);

const base = fs.readFileSync(baseFile, 'utf8').trim().split('\n').map(l => JSON.parse(l));
const multi = base.filter(r => r.textures > 1);
const stream = fs.createWriteStream(outFile);

function features(rgba, w, h) {
  const THUMB = 24, CELLS = 48;
  const cellSum = new Float64Array(CELLS*CELLS), cellN = new Float64Array(CELLS*CELLS);
  const thumb = new Float64Array(THUMB*THUMB*3), thumbN = new Float64Array(THUMB*THUMB);
  let alphaSum = 0, transparent = 0, opaque = 0, satSum = 0, white = 0, dark = 0, n = 0;
  const colors = new Set();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const q = (y*w + x)*4, r = rgba[q], g = rgba[q+1], b = rgba[q+2], a = rgba[q+3];
    n++; alphaSum += a;
    if (a < 16) transparent++; else if (a > 239) opaque++;
    if (a >= 16) {
      const lum = (r*0.299 + g*0.587 + b*0.114)*(a/255);
      const mx = Math.max(r,g,b), mn = Math.min(r,g,b);
      satSum += mx - mn;
      if (mn > 217) white++;
      if (mx < 40) dark++;
      const cx = Math.min(CELLS-1,(x*CELLS/w)|0), cy = Math.min(CELLS-1,(y*CELLS/h)|0);
      cellSum[cy*CELLS+cx] += lum; cellN[cy*CELLS+cx]++;
      const tx = Math.min(THUMB-1,(x*THUMB/w)|0), ty = Math.min(THUMB-1,(y*THUMB/h)|0), ti = ty*THUMB+tx;
      thumb[ti*3] += r; thumb[ti*3+1] += g; thumb[ti*3+2] += b; thumbN[ti]++;
      if (colors.size < 8000) colors.add((r>>4)<<8 | (g>>4)<<4 | (b>>4));
    }
  }
  const grid = new Float64Array(CELLS*CELLS);
  for (let i = 0; i < grid.length; i++) grid[i] = cellN[i] ? cellSum[i]/cellN[i] : 0;
  let edge = 0;
  for (let y = 0; y < CELLS; y++) for (let x = 0; x < CELLS; x++) {
    const v = grid[y*CELLS+x];
    if (x+1 < CELLS) edge += Math.abs(v - grid[y*CELLS+x+1]);
    if (y+1 < CELLS) edge += Math.abs(v - grid[(y+1)*CELLS+x]);
  }
  edge /= CELLS*CELLS*2*255;
  let lumSum = 0, lumSq = 0;
  for (const v of grid) { lumSum += v; lumSq += v*v; }
  const out = new Uint8Array(THUMB*THUMB*3);
  for (let i = 0; i < out.length; i += 3) { const k = thumbN[i/3] || 1; out[i] = Math.round(thumb[i]/k); out[i+1] = Math.round(thumb[i+1]/k); out[i+2] = Math.round(thumb[i+2]/k); }
  const vis = Math.max(1, n - transparent);
  return {
    alphaMean: +(alphaSum/n/255).toFixed(3), transparent: +(transparent/n).toFixed(3), opaque: +(opaque/n).toFixed(3),
    sat: +(satSum/vis/255).toFixed(3), lumMean: +(lumSum/(CELLS*CELLS)/255).toFixed(3),
    lumStd: +(Math.sqrt(Math.max(0, lumSq/(CELLS*CELLS) - (lumSum/(CELLS*CELLS))**2))/255).toFixed(3),
    white: +(white/vis).toFixed(3), dark: +(dark/vis).toFixed(3), edge: +edge.toFixed(4),
    colors: colors.size, thumb: Buffer.from(out).toString('base64'),
  };
}

let done = 0, failed = 0;
for (const rec of multi) {
  const file = path.join(root, rec.file);
  try {
    const parsed = parseG1T(fs.readFileSync(file));
    for (let t = 1; t < parsed.textures.length; t++) {
      const tex = parsed.textures[t];
      const entry = { file: rec.file, texture: t, w: tex.width, h: tex.height, format: tex.formatName, mips: tex.mips, slices: tex.slices };
      if (!tex.supported) { entry.status = 'unsupported'; entry.reason = tex.reason; }
      else {
        try {
          const img = decodeTexture(parsed, t, 0);
          Object.assign(entry, features(img.rgba, img.width, img.height), { status: 'ok' });
        } catch (e) { entry.status = 'failed'; entry.reason = String(e).slice(0, 120); failed++; }
      }
      stream.write(JSON.stringify(entry) + '\n');
      done++;
    }
  } catch (e) { stream.write(JSON.stringify({ file: rec.file, status: 'failed', reason: String(e).slice(0, 120) }) + '\n'); failed++; }
}
stream.end();
console.log(JSON.stringify({ multiTextureFiles: multi.length, extraTextures: done, failed }, null, 2));
