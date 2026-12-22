// A03: ADV hashes in the cross-resource reference table 0xc955745d.file.
"use strict";
const fs = require("fs");
const { load, arch } = require("./lib.cjs");
const d = load();
const FILE = "<GAME_INSTALL>/b6e28c40/data/0xc955745d.file";
const buf = fs.readFileSync(FILE);
const words = Math.floor(buf.length / 4);
const u32 = new Uint32Array(buf.buffer, buf.byteOffset, words);
const hashToId = new Map();
for (const [h, ev] of d.events) hashToId.set(h, ev.id);
const advIds = new Set([...hashToId.values()].filter(s => s.startsWith("ADV")));
console.log("ADV ids known:", advIds.size);
const hits = [];
for (let i = 0; i < words; i++) { const v = u32[i]; const id = hashToId.get(v); if (id && advIds.has(id)) hits.push([i, id, v]); }
console.log("ADV hash hits in file:", hits.length);
for (const [i, id, v] of hits) {
  const ctx = [];
  for (let k = -6; k <= 6; k++) if (i + k >= 0 && i + k < words) ctx.push((k === 0 ? "*" : "") + u32[i + k].toString(16));
  console.log(" ", id, "word", i, "ctx:", ctx.join(" "));
}
// compare with the TEV hits' context to see the record shape
const tevIds = new Set([...hashToId.values()].filter(s => s.startsWith("TEV")));
let tevHits = [];
for (let i = 0; i < words && tevHits.length < 8; i++) { const id = hashToId.get(u32[i]); if (id && tevIds.has(id)) tevHits.push([i, id]); }
console.log("-- TEV hit contexts (for shape comparison)");
for (const [i, id] of tevHits) {
  const ctx = [];
  for (let k = -6; k <= 6; k++) if (i + k >= 0 && i + k < words) ctx.push((k === 0 ? "*" : "") + u32[i + k].toString(16));
  console.log(" ", id, "word", i, "ctx:", ctx.join(" "));
}
// how many 0x15f4d409 records exist in total?
let rec = 0;
for (let i = 0; i < words; i++) if (u32[i] === 0x15f4d409) rec++;
console.log("occurrences of 0x15f4d409:", rec);
// among those, how many are followed 4 words later by a known hash?
let known = 0;
for (let i = 0; i < words - 4; i++) if (u32[i] === 0x15f4d409 && hashToId.has(u32[i + 4])) known++;
console.log("0x15f4d409 records whose +4 word is a known ID hash:", known);
// distribution by family for all known hashes in this file (recount for ADV context)
const fam = new Map();
for (let i = 0; i < words; i++) { const id = hashToId.get(u32[i]); if (!id) continue; const f = id.match(/^[A-Za-z]+/)[0]; fam.set(f, (fam.get(f) || 0) + 1); }
console.log("known-hash hits by family:", JSON.stringify([...fam.entries()].sort((a,b)=>b[1]-a[1])));
