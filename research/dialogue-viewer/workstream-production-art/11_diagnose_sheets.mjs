import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { parseG1T, decodeTexture } = await import(pathToFileURL(path.join(process.env.EIGETSU_ROOT, 'tools/eigetsu-asset-viewer/src/formats.js')).href);
const { encodePNG } = await import(pathToFileURL('<RESEARCH_ROOT>/workstream-chapter-sprites/png-zlib.mjs').href);
const ROOT = '<EXTRACTION_ROOT>';
const targets = [
  'b6e28c40\\0x0411152e\\0000000032f0_ccac25ee.g1t',
  'b6e28c40\\0x0411152e\\00000002eee0_6081b36d.g1t'
];
for (const [k, rel] of targets.entries()) {
  const parsed = parseG1T(fs.readFileSync(path.join(ROOT, rel)));
  const img = decodeTexture(parsed, 0, 0);
  const { width: w, height: h, rgba } = img;
  // Independent channel checks.
  let aZero = 0, aFull = 0, aMid = 0, rgbVisible = 0, rgbVisibleSum = 0;
  const hist = new Array(8).fill(0);
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3];
    hist[a >> 5]++;
    if (a === 0) aZero++; else if (a === 255) aFull++; else aMid++;
    if (a > 0) { rgbVisible++; rgbVisibleSum += rgba[i] + rgba[i + 1] + rgba[i + 2]; }
  }
  // The 24x24 thumbnail exactly as 02_texture_features.mjs builds it.
  const T = 24, thumb = new Float64Array(T * T * 3), n = new Float64Array(T * T);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const q = (y * w + x) * 4;
    if (rgba[q + 3] < 16) continue;
    const tx = Math.min(T - 1, (x * T / w) | 0), ty = Math.min(T - 1, (y * T / h) | 0), ti = ty * T + tx;
    thumb[ti * 3] += rgba[q]; thumb[ti * 3 + 1] += rgba[q + 1]; thumb[ti * 3 + 2] += rgba[q + 2]; n[ti]++;
  }
  let thumbNonZero = 0;
  for (let i = 0; i < T * T; i++) { if (n[i] && (thumb[i * 3] || thumb[i * 3 + 1] || thumb[i * 3 + 2])) thumbNonZero++; }
  // Checkerboard composite at full resolution.
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const q = (y * w + x) * 4, a = rgba[q + 3] / 255;
    const c = ((x >> 4) + (y >> 4)) % 2 ? 200 : 235;
    for (let k = 0; k < 3; k++) out[q + k] = Math.round(rgba[q + k] * a + c * (1 - a));
    out[q + 3] = 255;
  }
  fs.writeFileSync('diag-' + k + '-checker.png', encodePNG(out, w, h));
  console.log(JSON.stringify({ texture: rel.split('\\').pop(), w, h, alpha: { zero: +(aZero / (w * h)).toFixed(3), mid: +(aMid / (w * h)).toFixed(3), full: +(aFull / (w * h)).toFixed(3), hist8: hist }, rgbVisiblePixels: rgbVisible, meanVisibleRGB: rgbVisible ? +(rgbVisibleSum / rgbVisible / 3).toFixed(1) : 0, thumbCellsNonZero: thumbNonZero, thumbCellsFilled: [...n].filter(v => v > 0).length }));
}
