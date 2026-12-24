// Shared loader for Workstream E research. Read-only. (Same as workstream-c/lib.cjs.)
"use strict";
const fs = require("fs");
const arch = require("<DIALOGUE_VIEWER>/arch-core.js");
const CONTAINER = "<GAME_INSTALL>/ebc8c781/170b1e1e.bin";
let cached = null;
function load() {
  if (cached) return cached;
  const bytes = fs.readFileSync(CONTAINER);
  const parsed = arch.parseArch(bytes);
  const tables = arch.tableEntries(parsed);
  const groups = arch.languageGroups(tables);
  const idLists = [];
  const events = new Map();
  for (const table of tables) {
    if (!arch.isIdList(table)) continue;
    const ids = table.strings;
    const prefix = (ids.find(s => s && s !== "0") || "").match(/^[A-Za-z]+/);
    idLists.push({ entry: table.entry.index, count: table.count, prefix: prefix ? prefix[0] : null, table });
    for (let i = 0; i < ids.length; i++) {
      const text = ids[i];
      if (!arch.isIdentifier(text)) continue;
      const h = arch.ktHash(text);
      if (!events.has(h)) events.set(h, { id: text, refs: [] });
      events.get(h).refs.push([table.entry.index, i]);
    }
  }
  cached = { bytes, parsed, tables, groups, idLists, events, byIndex: new Map(tables.map(t => [t.entry.index, t])) };
  return cached;
}
function family(id) { const m = /^([A-Za-z]+)/.exec(id || ""); return m ? m[1] : null; }
module.exports = { CONTAINER, load, family, arch };
