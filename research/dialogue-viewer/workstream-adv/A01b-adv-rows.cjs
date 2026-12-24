// A01b: detailed row view of the ADV group.
"use strict";
const { load } = require("./lib.cjs");
const d = load();
const grp = d.groups.find(g => g[0].entry.index === 19436);
const ja = grp[0];
for (let i = 0; i < ja.count; i++) {
  const r = ja.records[i];
  const id = [...d.events.entries()].find(([h]) => h === r[1]);
  console.log(String(i).padStart(3), (id ? id[1].id : "?").padEnd(12), "w2=" + r[2], "w3=" + r[3], "w4=" + r[4], "ja=" + ja.strings[i].length, "en=" + grp[1].strings[i].length);
}
