// Where do Iori/Saber mentions concentrate, and how is BT structured?
const fs = require('fs');
const path = require('path');
const raw = fs.readFileSync(path.join(__dirname, '..', 'workstream-d', 'links-tev.csv'), 'utf8').trim().split('\n');
function parse(line) { const out = []; let cur = '', q = false; for (let i = 0; i < line.length; i++) { const c = line[i]; if (q) { if (c === '"' && line[i+1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; } else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c; } out.push(cur); return out; }
const header = parse(raw[0]);
const rows = raw.slice(1).map(l => { const f = parse(l); const o = {}; header.forEach((h, i) => o[h] = f[i]); o.line = Number(o.line); return o; });
const major = id => (id || '').split('_')[0];
const perMajor = {};
for (const r of rows) {
  const m = major(r.tev);
  if (!m) continue;
  perMajor[m] ??= { lines: 0, iori: 0, saber: 0, takeru: 0, bt: 0 };
  perMajor[m].lines++;
  const t = r.text || '';
  if (t.includes('[game text]') || t.includes('[game text]')) perMajor[m].iori++;
  if (t.includes('[game text]')) perMajor[m].saber++;
  if (t.includes('[game text]')) perMajor[m].takeru++;
  if (/^BT/.test(r.tev)) perMajor[m].bt++;
}
const ranked = Object.entries(perMajor).map(([m, v]) => ({ m, ...v, named: v.iori + v.saber + v.takeru })).sort((a, b) => b.named - a.named).slice(0, 12);
const bt = rows.filter(r => /^BT/.test(r.tev));
const btShape = bt.slice(0, 8).map(r => r.tev + ' @row ' + r.line + (r.bank ? ' voiced' : ''));
console.log(JSON.stringify({ topMajorsByNameMentions: ranked, btShape, btRowsContiguous: bt.every((r, i) => i === 0 || r.line === bt[i - 1].line + 1) }, null, 1));
