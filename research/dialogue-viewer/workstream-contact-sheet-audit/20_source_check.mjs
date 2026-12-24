// 20_source_check.mjs - fresh decode of sampled non-BC7 textures vs their stored 24x24 thumbs.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { parseG1T, decodeTexture } = await import(pathToFileURL(process.env.FORMATS_JS || '<PROJECT_WORKSPACE>/worktrees/fatesr-tier2/tools/eigetsu-asset-viewer/src/formats.js').href);
const ROOT = '<EXTRACTION_ROOT>';
const lines = fs.readFileSync('<RESEARCH_ROOT>\\workstream-production-art\\texture-features.jsonl', 'utf8').trim().split('\n');
const ok = lines.map(l => JSON.parse(l)).filter(r => r.status === 'ok' && r.thumb && r.format !== 'BC7');
const picks = [];
const stride = Math.floor(ok.length / 20);
for (let i = 0; i < ok.length && picks.length < 20; i += stride) picks.push(ok[i]);
const T = 24;
let exact = 0;
const bad = [];
for (const r of picks) {
  const parsed = parseG1T(fs.readFileSync(path.join(ROOT, r.file)));
  const img = decodeTexture(parsed, r.texture ?? 0, 0);
  const { width: w, height: h, rgba } = img;
  const sum = new Float64Array(T * T * 3), n = new Float64Array(T * T);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const q = (y * w + x) * 4;
    if (rgba[q + 3] < 16) continue;
    const tx = Math.min(T - 1, (x * T / w) | 0), ty = Math.min(T - 1, (y * T / h) | 0), ti = ty * T + tx;
    sum[ti * 3] += rgba[q]; sum[ti * 3 + 1] += rgba[q + 1]; sum[ti * 3 + 2] += rgba[q + 2]; n[ti]++;
  }
  const mine = Buffer.alloc(T * T * 3);
  for (let i = 0; i < T * T; i++) { const k = n[i] || 1; mine[i * 3] = Math.round(sum[i * 3] / k); mine[i * 3 + 1] = Math.round(sum[i * 3 + 1] / k); mine[i * 3 + 2] = Math.round(sum[i * 3 + 2] / k); }
  const stored = Buffer.from(r.thumb, 'base64');
  let maxd = 0;
  for (let i = 0; i < stored.length; i++) maxd = Math.max(maxd, Math.abs(stored[i] - mine[i]));
  if (maxd <= 1) exact++; else bad.push({ file: r.file, texture: r.texture ?? 0, format: r.format, maxd });
}
const out = picks.map(r => {
  const parsed = parseG1T(fs.readFileSync(path.join(ROOT, r.file)));
  const img = decodeTexture(parsed, r.texture ?? 0, 0);
  const { width: w, height: h, rgba } = img;
  const sum = new Float64Array(T * T * 3), n = new Float64Array(T * T);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const q = (y * w + x) * 4;
    if (rgba[q + 3] < 16) continue;
    const tx = Math.min(T - 1, (x * T / w) | 0), ty = Math.min(T - 1, (y * T / h) | 0), ti = ty * T + tx;
    sum[ti * 3] += rgba[q]; sum[ti * 3 + 1] += rgba[q + 1]; sum[ti * 3 + 2] += rgba[q + 2]; n[ti]++;
  }
  const mine = Buffer.alloc(T * T * 3);
  for (let i = 0; i < T * T; i++) { const k = n[i] || 1; mine[i * 3] = Math.round(sum[i * 3] / k); mine[i * 3 + 1] = Math.round(sum[i * 3 + 1] / k); mine[i * 3 + 2] = Math.round(sum[i * 3 + 2] / k); }
  return { file: r.file, texture: r.texture ?? 0, format: r.format, fresh: mine.toString('base64') };
});
fs.writeFileSync('fresh-thumbs.json', JSON.stringify(out));
console.log(JSON.stringify({ sampled: picks.length, exact, bad: bad.slice(0, 4) }));
