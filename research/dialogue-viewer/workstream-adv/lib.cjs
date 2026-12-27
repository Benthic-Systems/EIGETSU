// Shared loader for Workstream ADV research. Read-only. (Same as workstream-e/lib.cjs.)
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
    idLists.push({ entry: table.entry.index, count: table.count, table });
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
module.exports = { CONTAINER, load, arch };
