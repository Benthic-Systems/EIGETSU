// E08: references to other Fate works (own universe terms vs other-work names).
"use strict";
const { load, arch } = require("./lib.cjs");
const d = load();
const terms = [
  // terms that are also native to this game's universe (not proof of another work)
  ["[game text]", "universe"], ["[game text]", "universe"], ["[game text]", "universe"], ["[game text]", "universe"], ["[game text]", "universe"],
  ["[game text]", "universe"], ["[game text]", "universe"], ["[game text]", "universe"], ["[game text]", "universe"], ["[game text]", "universe"],
  ["[game text]", "universe"], ["[game text]", "universe"], ["[game text]", "universe"], ["[game text]", "universe"], ["[game text]", "universe"],
  // names from other Fate works
  ["[game text]", "other-work"], ["[game text]", "other-work"], ["[game text]", "other-work"], ["[game text]", "other-work"],
  ["[game text]", "other-work"], ["[game text]", "other-work"], ["[game text]", "other-work"], ["[game text]", "other-work"],
  ["[game text]", "other-work"], ["FGO", "other-work"], ["Fate", "other-work"], ["[game text]", "other-work"],
  ["[game text]", "other-work"], ["[game text]", "other-work"], ["[game text]", "other-work"], ["[game text]", "other-work"]
];
const counts = new Map();
for (const [t] of terms) counts.set(t, { total: 0, groups: new Map(), samples: [] });
for (const g of d.groups) {
  if (g.length !== 5 || arch.isIdList(g[0])) continue;
  const ja = g[0];
  for (let i = 0; i < ja.count; i++) {
    const text = ja.strings[i];
    if (!text) continue;
    for (const [t] of terms) {
      if (!text.includes(t)) continue;
      const o = counts.get(t);
      o.total++;
      o.groups.set(ja.entry.index, (o.groups.get(ja.entry.index) || 0) + 1);
      if (o.samples.length < 4) {
        const at = text.indexOf(t);
        o.samples.push({ group: ja.entry.index, line: i, ctx: text.slice(Math.max(0, at - 8), at + t.length + 12) });
      }
    }
  }
}
for (const [t, kind] of terms) {
  const o = counts.get(t);
  if (!o.total) { console.log(t, kind, "0"); continue; }
  const top = [...o.groups.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([g, c]) => g + ":" + c).join(" ");
  console.log(t, kind, "count", o.total, "groups", o.groups.size, "|", top, "|", JSON.stringify(o.samples.slice(0, 2)));
}
