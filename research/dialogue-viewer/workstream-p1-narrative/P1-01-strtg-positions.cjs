// P1-01: locate every STRTG hash in 0x590f6c1f.file and measure the hit spacing.
// Read-only. Writes P1-01-positions.json next to this script.
"use strict";
const fs = require("fs");
const path = require("path");
const { load } = require("../workstream-c/lib.cjs");

const FILE = "<GAME_INSTALL>/b6e28c40/data/0x590f6c1f.file";
const OUT = path.join(__dirname, "P1-01-positions.json");

const d = load();
// STRTG identifiers from the five-copy id list (22513-22517)
const strtg = [];
for (const [h, ev] of d.events) if (ev.id.startsWith("STRTG")) strtg.push({ hash: h >>> 0, id: ev.id, refs: ev.refs });
strtg.sort((a, b) => a.id.localeCompare(b.id));

const buf = fs.readFileSync(FILE);
const words = Math.floor(buf.length / 4);
const u32 = new Uint32Array(buf.buffer, buf.byteOffset, words);

const hashToId = new Map(strtg.map(s => [s.hash, s.id]));
const hits = []; // {wordIndex, id}
for (let i = 0; i < words; i++) {
  const id = hashToId.get(u32[i]);
  if (id) hits.push({ w: i, id });
}
const positions = hits.map(h => h.w);
const distinct = new Set(hits.map(h => h.id));

// spacing
const deltas = [];
for (let i = 1; i < positions.length; i++) deltas.push(positions[i] - positions[i - 1]);
const gcd = (a, b) => (b ? gcd(b, a % b) : a);
const g = deltas.reduce((a, b) => gcd(a, b), 0);
const deltaCounts = new Map();
for (const x of deltas) deltaCounts.set(x, (deltaCounts.get(x) || 0) + 1);

// alignment of hits (byte offset)
const mod = {};
for (const m of [4, 8, 16, 32, 64, 128]) {
  const c = new Map();
  for (const p of positions) { const r = (p * 4) % m; c.set(r, (c.get(r) || 0) + 1); }
  mod[m] = [...c.entries()].sort((a, b) => b[1] - a[1]);
}

// context dump for the first hits
const ctx = [];
for (const h of hits.slice(0, 10)) {
  const from = Math.max(0, h.w - 12), to = Math.min(words, h.w + 13);
  const row = [];
  for (let i = from; i < to; i++) row.push((i === h.w ? "*" : "") + u32[i].toString(16).padStart(8, "0"));
  ctx.push({ id: h.id, w: h.w, byte: h.w * 4, words: row.join(" ") });
}

// how many STRTG ids never hit
const unhit = strtg.filter(s => !distinct.has(s.id));

const out = {
  file: FILE, size: buf.length, words,
  strtgIds: strtg.length,
  hits: hits.length, distinctHit: distinct.size,
  firstHit: positions[0], lastHit: positions[positions.length - 1],
  gcdDelta: g,
  deltaTop: [...deltaCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25),
  alignment: mod,
  unhit: unhit.map(u => u.id),
  context: ctx,
};
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log("size", buf.length, "words", words, "STRTG ids", strtg.length);
console.log("hits", hits.length, "distinct", distinct.size, "gcd delta", g);
console.log("deltaTop", JSON.stringify(out.deltaTop));
console.log("alignment mod 8:", JSON.stringify(mod[8]), "mod 16:", JSON.stringify(mod[16]));
console.log("unhit", out.unhit);
for (const c of ctx) console.log("\n" + c.id + " @w" + c.w + " (byte " + c.byte + ")\n  " + c.words);
