// A03b: verify the record shape [0,0,0x15f4d409,X,hash,0x20,...] in 0xc955745d.file.
"use strict";
const fs = require("fs");
const { load } = require("./lib.cjs");
const d = load();
const FILE = "<GAME_INSTALL>/b6e28c40/data/0xc955745d.file";
const buf = fs.readFileSync(FILE);
const words = Math.floor(buf.length / 4);
const u32 = new Uint32Array(buf.buffer, buf.byteOffset, words);
const hashToId = new Map();
for (const [h, ev] of d.events) hashToId.set(h, ev.id);
let withHashAt2 = 0;
const fam = new Map();
const samples = [];
for (let i = 0; i < words - 2; i++) {
  if (u32[i] !== 0x15f4d409) continue;
  const id = hashToId.get(u32[i + 2]);
  if (!id) continue;
  withHashAt2++;
  const f = id.match(/^[A-Za-z]+/)[0];
  fam.set(f, (fam.get(f) || 0) + 1);
  if (samples.length < 5) samples.push([id, u32[i-2].toString(16), u32[i-1].toString(16), u32[i].toString(16), u32[i+1].toString(16), u32[i+2].toString(16), u32[i+3].toString(16), u32[i+4].toString(16)]);
}
console.log("0x15f4d409 occurrences:", (() => { let n = 0; for (let i = 0; i < words; i++) if (u32[i] === 0x15f4d409) n++; return n; })());
console.log("with known hash at +2:", withHashAt2, "families:", JSON.stringify([...fam.entries()].sort((a,b)=>b[1]-a[1])));
console.log("samples:", JSON.stringify(samples));
// SCV hit positions: are they all in this structure?
const scvIds = new Set([...hashToId.values()].filter(s => s.startsWith("SCV")));
let scvHits = 0, scvStructured = 0;
const pos = [];
for (let i = 0; i < words; i++) { const id = hashToId.get(u32[i]); if (id && scvIds.has(id)) { scvHits++; pos.push(i); if (i >= 2 && u32[i-2] === 0x15f4d409) scvStructured++; } }
console.log("SCV hash hits:", scvHits, "in the 0x15f4d409 structure:", scvStructured);
// fields after the hash: 0x20 then Y then 0 0?
let after20 = 0;
for (let i = 2; i < words - 4; i++) if (u32[i-2] === 0x15f4d409 && hashToId.has(u32[i]) && u32[i+1] === 0x20) after20++;
console.log("records followed by 0x20:", after20);
