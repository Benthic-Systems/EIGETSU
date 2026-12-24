// P1-10: chance baseline for hash occurrences - expected vs observed per family in both banks.
"use strict";
const fs = require("fs");
const path = require("path");
const { load } = require("../workstream-c/lib.cjs");
const OUT = path.join(__dirname, "P1-10-chance.json");
const MAGIC = 0x15f4d409;
const d = load();
const hashToId = new Map();
for (const [h, ev] of d.events) hashToId.set(h >>> 0, ev.id);
const family = id => (id.match(/^[A-Za-z]+/) || ["?"])[0];
const distinctByFamily = new Map();
for (const [, ev] of d.events) { const f = family(ev.id); if (!distinctByFamily.has(f)) distinctByFamily.set(f, new Set()); distinctByFamily.get(f).add(ev.id); }

function scan(file) {
  const buf = fs.readFileSync(file);
  const u32 = new Uint32Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 4));
  const words = Math.floor(buf.length / 4);
  const per = new Map();
  for (let i = 2; i < u32.length; i++) {
    const id = hashToId.get(u32[i]);
    if (!id) continue;
    const f = family(id);
    const rec = per.get(f) || { header: 0, payload: 0 };
    if (u32[i - 2] === MAGIC) rec.header++; else rec.payload++;
    per.set(f, rec);
  }
  const rows = [...per.entries()].map(([f, r]) => {
    const distinct = distinctByFamily.get(f).size;
    const expected = words * distinct / 2 ** 32;
    return { family: f, distinctHashes: distinct, expectedChance: +expected.toFixed(2), header: r.header, payload: r.payload, zPayload: +((r.payload - expected) / Math.sqrt(expected)).toFixed(2) };
  }).sort((a, b) => (b.header - a.header) || (b.payload - a.payload));
  return { file, words, rows };
}
const out = { A: scan("<GAME_INSTALL>/b6e28c40/data/0x590f6c1f.file"),
              B: scan("<GAME_INSTALL>/b6e28c40/data/0xc955745d.file") };
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
for (const k of ["A", "B"]) {
  console.log(k, out[k].file, "words", out[k].words);
  for (const r of out[k].rows) console.log("  ", r.family.padEnd(6), "distinct", String(r.distinctHashes).padStart(5), "exp", String(r.expectedChance).padStart(7), "header", String(r.header).padStart(5), "payload", String(r.payload).padStart(4), "z", r.zPayload);
}
