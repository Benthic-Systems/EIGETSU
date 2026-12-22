// Locate the animatic's line in the extracted dialogue corpus.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { load, arch } = require(path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', 'workstream-e', 'lib.cjs'));
const d = load();
const hashId = new Map();
for (const [h, ev] of d.events) hashId.set(h, ev.id);
const needles = ['[game text]', '[game text]', '[game text]'];
const hits = [];
for (const group of d.groups) {
  if (group.length !== 5 || arch.isIdList(group[0])) continue;
  for (let i = 0; i < group[0].count; i++) {
    const ja = group[0].strings[i] || '';
    if (!needles.some(n => ja.includes(n))) continue;
    let eventId = null;
    for (const table of group) {
      for (let w = 0; w < table.records[i].length; w++) {
        if (table.pointerWords.includes(w)) continue;
        const hit = hashId.get(table.records[i][w]);
        if (hit) { eventId = hit; break; }
      }
      if (eventId) break;
    }
    hits.push({ lineId: 'fatesr/170b1e1e.bin/' + group[0].entry.index + '/' + String(i).padStart(4, '0'), event: eventId, en: (group[1].strings[i] || '').slice(0, 80) });
  }
}
console.log(JSON.stringify(hits.slice(0, 10), null, 1));
console.log('total hits', hits.length);
