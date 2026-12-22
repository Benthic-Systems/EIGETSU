// A08: full short lines of ADV001 and ADV006 for manual reading (local only).
"use strict";
const { load } = require("./lib.cjs");
const d = load();
const grp = d.groups.find(g => g[0].entry.index === 19436);
const ja = grp[0], en = grp[1];
const hashToId = new Map();
for (const [h, ev] of d.events) hashToId.set(h, ev.id);
for (let i = 0; i < ja.count; i++) {
  const id = hashToId.get(ja.records[i][1]);
  if (!/^ADV00[16]_/.test(id)) continue;
  console.log(id.padEnd(11), "|", ja.strings[i].replace(/\n/g, "\\n").slice(0, 40), "|", en.strings[i].slice(0, 40));
}
