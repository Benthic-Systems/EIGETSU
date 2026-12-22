// 19_bc7_check.mjs - write a page that decodes sampled BC7 textures through the viewer's WebGL BPTC path.
import fs from 'node:fs';
const rows = [];
for (const line of fs.readFileSync('<RESEARCH_ROOT>/workstream-production-art/texture-features-bc7.jsonl', 'utf8').trim().split('\n')) {
  const r = JSON.parse(line);
  if (r.status === 'ok' && r.thumb) rows.push(r);
}
// one per distinct area bucket for diversity, plus a big one
const seen = new Set();
const picks = [];
for (const r of rows) {
  const bucket = Math.round(Math.log2(r.w * r.h));
  if (seen.has(bucket)) continue;
  seen.add(bucket);
  picks.push({ file: r.file, texture: r.texture ?? 0, w: r.w, h: r.h });
  if (picks.length >= 6) break;
}
const html = `<!doctype html><meta charset="utf-8"><body style="background:#14161e;color:#ddd;font:13px monospace">
<pre id="log">running...</pre>
<script type="module">
import { parseG1T, decodeTexture } from '/viewer/formats.js';
import { decodeBC7 } from '/viewer/renderer.js';
const files = ${JSON.stringify(picks)};
const T = 24, CELLS = 48;
window.__audit = { status: 'running', results: [] };
const log = [];
for (const item of files) {
  try {
    const res = await fetch('/g1t/' + item.file.split('\\\\').join('/'));
    const bytes = new Uint8Array(await res.arrayBuffer());
    const parsed = parseG1T(bytes);
    let img = decodeTexture(parsed, item.texture, 0);
    if (img.compressed) img = decodeBC7(img);
    const { width: w, height: h, rgba } = img;
    const thumb = new Float64Array(T * T * 3), n = new Float64Array(T * T);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const q = (y * w + x) * 4;
      if (rgba[q + 3] < 16) continue;
      const tx = Math.min(T - 1, (x * T / w) | 0), ty = Math.min(T - 1, (y * T / h) | 0), ti = ty * T + tx;
      thumb[ti * 3] += rgba[q]; thumb[ti * 3 + 1] += rgba[q + 1]; thumb[ti * 3 + 2] += rgba[q + 2]; n[ti]++;
    }
    const out = new Uint8Array(T * T * 3);
    for (let i = 0; i < T * T; i++) {
      const k = n[i] || 1;
      out[i * 3] = Math.round(thumb[i * 3] / k); out[i * 3 + 1] = Math.round(thumb[i * 3 + 1] / k); out[i * 3 + 2] = Math.round(thumb[i * 3 + 2] / k);
    }
    let bin = ''; for (const v of out) bin += String.fromCharCode(v);
    window.__audit.results.push({ file: item.file, texture: item.texture, w, h, thumb: btoa(bin) });
    log.push('ok ' + item.file + ' ' + w + 'x' + h);
  } catch (e) {
    window.__audit.results.push({ file: item.file, texture: item.texture, error: String(e) });
    log.push('ERR ' + item.file + ' ' + String(e));
  }
  document.getElementById('log').textContent = log.join('\\n');
}
window.__audit.status = 'done';
</script></body>`;
fs.writeFileSync('bc7-check.html', html);
console.log(JSON.stringify(picks, null, 1));
