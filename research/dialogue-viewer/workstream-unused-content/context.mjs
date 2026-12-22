// Context for the interesting unused-content candidates.
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { load, arch } = require(path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', 'workstream-e', 'lib.cjs'));
const d = load();
const out = { tev0204: [], singletons: {} };
const g = d.groups.find(group => group.length === 5 && group[0].entry.index === 20077);
// TEV02_04 rows 0..35 (English text) - the block holding both translations.
const start = 1424, end = 1424 + 36; // TEV02_04 block range from workstream C
if (g) for (let i = start; i < end && i < g[0].count; i++) {
  const en = (g[1].strings[i] || '').trim();
  if (en) out.tev0204.push({ row: i, en: en.slice(0, 80) });
}
const wanted = [19651, 19731, 20012, 22465, 22146];
for (const group of d.groups) {
  if (group.length === 5) continue;
  const t = group[0];
  if (!wanted.includes(t.entry.index)) continue;
  out.singletons[t.entry.index] = t.strings.map((s, i) => ({ i, s: (s || '').slice(0, 60) })).filter(x => x.s.trim()).slice(0, 14);
}
console.log(JSON.stringify(out, null, 1));
