// Potentially unused narrative content: meaning-first examples from the existing corpus.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { load, arch } = require(path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', 'workstream-e', 'lib.cjs'));

// Voice/English table for the TEV group (existing record).
const csv = fs.readFileSync('../workstream-d/links-tev.csv', 'utf8').trim().split('\n');
function parseLine(line) { const out = []; let cur = '', q = false; for (let i = 0; i < line.length; i++) { const c = line[i]; if (q) { if (c === '"' && line[i+1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; } else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c; } out.push(cur); return out; }
const header = parseLine(csv[0]);
const byLine = new Map();
for (const l of csv.slice(1)) { const f = parseLine(l); const o = {}; header.forEach((h, i) => o[h] = f[i]); byLine.set(Number(o.line), o); }

const d = load();
const hashId = new Map();
for (const [h, ev] of d.events) hashId.set(h, ev.id);
const lines = [];
for (const group of d.groups) {
  if (group.length !== 5 || arch.isIdList(group[0])) continue;
  const g = group[0].entry.index;
  for (let i = 0; i < group[0].count; i++) {
    let eventId = null;
    for (const table of group) {
      for (let w = 0; w < table.records[i].length; w++) {
        if (table.pointerWords.includes(w)) continue;
        const hit = hashId.get(table.records[i][w]);
        if (hit) { eventId = hit; break; }
      }
      if (eventId) break;
    }
    const link = g === 20077 ? byLine.get(i) : null;
    lines.push({ group: g, line: i, id: 'fatesr/170b1e1e.bin/' + g + '/' + String(i).padStart(4, '0'), event: eventId, ja: group[0].strings[i] || '', en: group[1].strings[i] || '', bank: link ? link.bank : '', stream: link ? link.stream : '', seconds: link ? Number(link.seconds || 0) : 0 });
  }
}
const tagless = t => t.replace(/<[^>]*>/g, '').replace(/\^[0-9]+/g, '').replace(/[\s\u3000]+/g, '').trim();
const byJa = new Map();
for (const l of lines) { const key = tagless(l.ja); if (key.length < 4) continue; (byJa.get(key) || byJa.set(key, []).get(key)).push(l); }
const crossGroup = [...byJa.values()].filter(list => new Set(list.map(l => l.group)).size > 1);
const meaningful = crossGroup.map(list => list.sort((a, b) => b.ja.length - a.ja.length)).sort((a, b) => {
  const score = l => l.reduce((n, x) => n + (x.en.trim() ? 1 : 0) + (x.bank ? 1 : 0), 0);
  return score(b) - score(a) || b[0].ja.length - a[0].ja.length;
}).slice(0, 6).map(list => list.map(l => ({ id: l.id, event: l.event, en: l.en.slice(0, 70), ja: l.ja.slice(0, 55), voice: l.bank ? l.seconds + 's' : null })));

// Same Japanese, different English translation (alternative localization).
const altEn = [];
for (const list of byJa.values()) {
  const ens = new Set(list.map(l => l.en.trim()).filter(Boolean));
  if (ens.size > 1 && list[0].ja.length > 15) altEn.push(list.map(l => ({ id: l.id, event: l.event, en: l.en.slice(0, 60), ja: l.ja.slice(0, 40) })));
  if (altEn.length >= 3) break;
}

// Unreferenced TEV ids: their text versus the row where the hash-named id sits.
const orphanIds = ['TEV01_09_079', 'TEV01_11_011', 'TEV107_06_013'];
const orphanCheck = orphanIds.map(id => {
  const own = lines.find(l => l.event === id);
  const same = own ? lines.filter(l => l !== own && tagless(l.ja) === tagless(own.ja) && tagless(own.ja).length > 0) : [];
  return { id, found: !!own, idRow: own && own.id, text: own && own.ja.slice(0, 40), sameTextElsewhere: same.slice(0, 3).map(l => ({ id: l.id, event: l.event })) };
});

// Singleton groups: never exposed by the viewer.
const singletons = [];
for (const group of d.groups) {
  if (group.length === 5) continue;
  const t = group[0];
  const first = t.strings.find(s => s && s.trim()) || '';
  singletons.push({ entry: t.entry.index, count: t.count, nonEmpty: t.strings.filter(s => s && s.trim()).length, firstText: first.slice(0, 60) });
}

// Lines with text but no event association at all (fully localized or not).
const noEvent = lines.filter(l => !l.event);
console.log(JSON.stringify({
  totals: { lines: lines.length, crossGroupDuplicateTexts: crossGroup.length },
  crossGroupExamples: meaningful,
  alternativeEnglish: altEn,
  unreferencedTev: orphanCheck,
  singletonGroups: singletons,
  noEventLines: { count: noEvent.length, withEnglish: noEvent.filter(l => l.en.trim()).length, sample: noEvent.slice(0, 3).map(l => ({ id: l.id, en: l.en.slice(0, 50), ja: l.ja.slice(0, 40) })) }
}, null, 1));
