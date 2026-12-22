// Battle-dialogue structure: BT family vs TEV, placement, links, final block content.
const fs = require('fs');
const path = require('path');
const raw = fs.readFileSync(path.join(__dirname, '..', 'workstream-d', 'links-tev.csv'), 'utf8').trim().split('\n');
function parse(line) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur); return out;
}
const header = parse(raw[0]);
const rows = raw.slice(1).map(l => { const f = parse(l); const o = {}; header.forEach((h, i) => o[h] = f[i]); o.line = Number(o.line); o.seconds = o.seconds ? Number(o.seconds) : 0; o.chars = o.chars ? Number(o.chars) : 0; return o; });
const bt = rows.filter(r => /^BT/.test(r.tev));
const tev = rows.filter(r => /^TEV/.test(r.tev));
const linkRate = list => list.length ? +(list.filter(r => r.bank).length / list.length).toFixed(3) : null;
const btMajors = {};
for (const r of bt) { const m = r.tev.split('_')[0]; btMajors[m] = (btMajors[m] || 0) + 1; }
const btRows = bt.map(r => r.line);
const final = rows.filter(r => r.line >= 11326 && r.line <= 12644);
const families = {};
for (const r of final) { const k = r.tev.replace(/[0-9].*$/, ''); families[k] = (families[k] || 0) + 1; }
const names = ['[game text]', '[game text]', '[game text]', '[game text]', '[game text]'];
const nameCounts = {};
for (const n of names) nameCounts[n] = final.filter(r => (r.text || '').includes(n)).length;
const btInFinal = final.filter(r => /^BT/.test(r.tev));
console.log(JSON.stringify({
  rows: rows.length, bt: bt.length, tev: tev.length,
  linkRateBT: linkRate(bt), linkRateTEV: linkRate(tev),
  btMajorCount: Object.keys(btMajors).length,
  btMajorsSample: Object.entries(btMajors).slice(0, 12),
  btRowRange: [Math.min(...btRows), Math.max(...btRows)],
  btSecondsSum: +bt.reduce((a, r) => a + r.seconds, 0).toFixed(1),
  finalBlock: { rows: final.length, families, nameCounts, btLines: btInFinal.length, btWithLink: btInFinal.filter(r => r.bank).length },
}, null, 1));
