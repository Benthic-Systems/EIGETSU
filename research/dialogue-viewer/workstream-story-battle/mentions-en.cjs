// English-name mention pass over the TEV group.
const fs = require('fs');
const path = require('path');
const raw = fs.readFileSync(path.join(__dirname, '..', 'workstream-d', 'links-tev.csv'), 'utf8').trim().split('\n');
function parse(line) { const out = []; let cur = '', q = false; for (let i = 0; i < line.length; i++) { const c = line[i]; if (q) { if (c === '"' && line[i+1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; } else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c; } out.push(cur); return out; }
const header = parse(raw[0]);
const rows = raw.slice(1).map(l => { const f = parse(l); const o = {}; header.forEach((h, i) => o[h] = f[i]); o.line = Number(o.line); return o; });
const perMajor = {};
for (const r of rows) {
  const id = r.tev || '';
  const m = /^[A-Z]+\d+/.test(id) ? id.split('_')[0] : 'none';
  perMajor[m] ??= { lines: 0, iori: 0, saber: 0, takeru: 0, bt: 0 };
  perMajor[m].lines++;
  const t = (r.text || '').toLowerCase();
  if (t.includes('iori')) perMajor[m].iori++;
  if (t.includes('saber')) perMajor[m].saber++;
  if (t.includes('takeru')) perMajor[m].takeru++;
  if (/^BT/.test(id)) perMajor[m].bt++;
}
const ranked = Object.entries(perMajor).map(([m, v]) => ({ m, ...v, named: v.iori + v.saber + v.takeru })).sort((a, b) => b.named - a.named).slice(0, 10);
console.log(JSON.stringify(ranked, null, 1));
