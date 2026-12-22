// E06: developer test strings and debug remnants.
"use strict";
const { load, arch } = require("./lib.cjs");
const d = load();
const markers = [
  ["test", /(^|[^a-z])test([^a-z]|$)/i],
  ["debug", /debug/i], ["dummy", /dummy/i], ["sample", /sample/i], ["todo", /todo/i], ["fixme", /fixme/i],
  ["xxx", /xxx/i], ["check", /(^|[^a-z])check([^a-z]|$)/i], ["verify", /verify/i], ["error", /(^|[^a-z])error([^a-z]|$)/i],
  ["assert", /assert/i], ["placeholder", /placeholder/i], ["wip", /(^|[^a-z])wip([^a-z]|$)/i],
  ["[game text]", /[game text]/], ["[game text]", /[game text]/], ["[game text]", /[game text]/], ["[game text]", /[game text]/], ["[game text]", /[game text]/], ["[game text]", /[game text]/], ["[game text]", /[game text]/], ["[game text]", /[game text]/],
  ["bracket-marker", /[game text](test|debug|[game text]|[game text]|[game text]|[game text])[game text]/i]
];
const hits = new Map(markers.map(([n]) => [n, []]));
for (const g of d.groups) {
  if (g.length !== 5 || arch.isIdList(g[0])) continue;
  const ja = g[0];
  for (let i = 0; i < ja.count; i++) {
    for (let k = 0; k < 5; k++) {
      const text = g[k].strings[i];
      if (!text) continue;
      for (const [name, re] of markers) {
        if (re.test(text)) {
          const arr = hits.get(name);
          if (arr.length < 20) arr.push({ group: ja.entry.index, line: i, lang: ["ja","en","ko","zh-Hans","zh-Hant"][k], text: text.slice(0, 40) });
        }
      }
    }
  }
}
for (const [name, arr] of hits) {
  if (!arr.length) continue;
  console.log("==", name, "sample:", JSON.stringify(arr.slice(0, 6)));
}
// identifier lists: non-identifier leftovers
console.log("-- id lists odd strings");
for (const t of d.tables) {
  if (!arch.isIdList(t)) continue;
  const odd = t.strings.filter(s => s !== "" && !arch.isIdentifier(s) && s !== "0");
  if (odd.length) console.log("idList", t.entry.index, "odd strings:", odd.length, JSON.stringify([...new Set(odd)].slice(0, 10)));
}
