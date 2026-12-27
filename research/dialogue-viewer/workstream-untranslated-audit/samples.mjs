// Sample genuine narrative candidates from the untranslated set.
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { load, arch } = require(path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', 'workstream-e', 'lib.cjs'));
const d = load();
const hashId = new Map();
for (const [h, ev] of d.events) hashId.set(h, ev.id);
const want = new Map([[21393, 6], [19436, 5], [20077, 4]]);
const out = [];
for (const group of d.groups) {
  if (group.length !== 5 || arch.isIdList(group[0])) continue;
  const g = group[0].entry.index;
  const budget = want.get(g);
  if (budget === undefined || budget <= 0) continue;
  for (let i = 0; i < group[0].count && want.get(g) > 0; i++) {
    const ja = group[0].strings[i] || '', en = group[1].strings[i] || '';
    if (!ja.trim() || en.trim()) continue;
    let eventId = null;
    for (const table of group) {
      for (let w = 0; w < table.records[i].length; w++) {
        if (table.pointerWords.includes(w)) continue;
        const hit = hashId.get(table.records[i][w]);
        if (hit) { eventId = hit; break; }
      }
      if (eventId) break;
    }
    out.push({ lineId: 'fatesr/170b1e1e.bin/' + g + '/' + String(i).padStart(4, '0'), event: eventId, ja: ja.slice(0, 90), en: en.slice(0, 40) });
    want.set(g, want.get(g) - 1);
  }
}
console.log(JSON.stringify(out, null, 1));
