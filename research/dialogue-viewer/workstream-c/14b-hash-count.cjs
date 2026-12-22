"use strict";
const { load, arch } = require("./lib.cjs");
const d = load();
const strs = new Set();
for (const t of d.tables) if (arch.isIdList(t)) for (const s of t.strings) if (arch.isIdentifier(s)) strs.add(s);
const hashes = new Map();
for (const s of strs) { const h = arch.ktHash(s); if (!hashes.has(h)) hashes.set(h, []); hashes.get(h).push(s); }
console.log("distinct strings:", strs.size, "distinct hashes:", hashes.size, "events map:", d.events.size);
for (const [h, list] of hashes) if (list.length > 1) console.log("collision", h, JSON.stringify(list));
// is any hash missing from events?
const missing = [...hashes.keys()].filter(h => !d.events.has(h));
console.log("hashes missing from events:", missing.length, missing.map(h => JSON.stringify(hashes.get(h))));
