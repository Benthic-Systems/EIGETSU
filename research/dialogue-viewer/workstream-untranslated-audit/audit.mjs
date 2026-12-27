// Targeted untranslated-dialogue audit over existing records.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { load, arch } = require(path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', 'workstream-e', 'lib.cjs'));

const e01 = JSON.parse(fs.readFileSync('../workstream-e/E01-languages.json', 'utf8'));
const mapping = JSON.parse(fs.readFileSync('../workstream-c/11-mapping.json', 'utf8'));
const csv = fs.readFileSync('../workstream-d/links-tev.csv', 'utf8').trim().split('\n');
function parseLine(line) { const out = []; let cur = '', q = false; for (let i = 0; i < line.length; i++) { const c = line[i]; if (q) { if (c === '"' && line[i+1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; } else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c; } out.push(cur); return out; }
const header = parseLine(csv[0]);
const rows = csv.slice(1).map(l => { const f = parseLine(l); const o = {}; header.forEach((h, i) => o[h] = f[i]); o.line = Number(o.line); return o; });

const pairMap = new Map();
const pairs = mapping.companionPairs;
if (Array.isArray(pairs)) for (const p of pairs) {
  const base = Array.isArray(p.dialogueGroup) ? p.dialogueGroup[0] : (p.dialogueGroup ?? p.group);
  pairMap.set(base, p.family || p.prefix || (Array.isArray(p.idList) ? 'idlist' : JSON.stringify(p).slice(0, 30)));
}

// Group-level classification of Japanese-only lines.
const SPECIAL = { 19436: 'ADV speech', 21231: 'mixed name list', 21236: 'MV/SP/NR/CH list', 22443: 'developer strings', 22450: 'developer strings', 20077: 'TEV/BT main', 21470: 'SCV' };
const groups = (e01.groups || []).filter(g => g.jaOnlyEn > 0).map(g => ({
  group: g.group, lines: g.lines, jaOnlyEn: g.jaOnlyEn,
  family: SPECIAL[g.group] || pairMap.get(g.group) || 'unknown'
}));
const byFamily = {};
for (const g of groups) byFamily[g.family] = (byFamily[g.family] || 0) + g.jaOnlyEn;
const ranked = Object.entries(byFamily).sort((a, b) => b[1] - a[1]);

// Voiced without English subtitle (links-tev rows with a stream and empty English text).
const voicedNoEn = rows.filter(r => r.bank && !(r.text || '').trim());
const voicedWithEn = rows.filter(r => r.bank && (r.text || '').trim());
// English slot retaining Japanese.
const jaInEn = rows.filter(r => /[\u3040-\u30ff\u4e00-\u9fff]/.test(r.text || ''));
// Placeholder-ish English where Japanese exists (dots/symbols only).
const placeholderEn = rows.filter(r => (r.text || '').trim() && !/[A-Za-z0-9]/.test(r.text) && /[\u3040-\u30ff\u4e00-\u9fff]/.test(r.text || ''));

// Full-container scan for English slots holding Japanese text.
const d = load();
let enHoldsJa = 0;
const enHoldsJaSample = [];
for (const group of d.groups) {
  if (group.length !== 5 || arch.isIdList(group[0])) continue;
  for (let i = 0; i < group[0].count; i++) {
    const en = group[1].strings[i] || '';
    if (!/[\u3040-\u30ff]/.test(en)) continue;
    enHoldsJa++;
    if (enHoldsJaSample.length < 5) enHoldsJaSample.push({ id: group[0].entry.index + '/' + i, en: en.slice(0, 50), ja: (group[0].strings[i] || '').slice(0, 50) });
  }
}
console.log(JSON.stringify({
  jaOnlyByFamily: ranked.slice(0, 14),
  groupsRanked: groups.sort((a, b) => b.jaOnlyEn - a.jaOnlyEn).slice(0, 12),
  voicedRows: { withEnglish: voicedWithEn.length, withoutEnglish: voicedNoEn.length },
  enSlotRetainsJapanese_rows: jaInEn.length,
  enSlotRetainsJapanese_container: enHoldsJa,
  enHoldsJaSample,
  placeholderEnRows: placeholderEn.length,
  masks: e01.maskHist.filter(m => m.count > 0).map(m => m.languages + ':' + m.count),
}, null, 1));
