// P1-09: remaining edge checks - duplicate event ids in the SCV bank, identical Vorbis ID page across STRTG streams.
"use strict";
const fs = require("fs");
const path = require("path");
const { load } = require("../workstream-c/lib.cjs");
const OUT = path.join(__dirname, "P1-09-edgechecks.json");
const MAGIC = 0x15f4d409;
const d = load();
const hashToId = new Map();
for (const [h, ev] of d.events) hashToId.set(h >>> 0, ev.id);

function walk(file) {
  const buf = fs.readFileSync(file);
  const u32 = new Uint32Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 4));
  let pos = -1;
  for (let i = 0; i < u32.length; i++) if (u32[i] === MAGIC) { pos = i * 4; break; }
  const out = [];
  while (pos < buf.length - 31 && u32[pos / 4] === MAGIC) {
    out.push({ off: pos, size: u32[pos / 4 + 1], eventId: u32[pos / 4 + 2], block: u32[pos / 4 + 9] });
    pos += u32[pos / 4 + 1];
  }
  return { buf, u32, streams: out };
}
const A = walk("<GAME_INSTALL>/b6e28c40/data/0x590f6c1f.file");
const B = walk("<GAME_INSTALL>/b6e28c40/data/0xc955745d.file");
const dup = ids => { const m = new Map(); for (const x of ids) m.set(x, (m.get(x) || 0) + 1); return [...m.entries()].filter(([, n]) => n > 1); };
const idA = A.streams.map(s => hashToId.get(s.eventId));
const idB = B.streams.map(s => hashToId.get(s.eventId));
function firstPage(buf, s) {
  const b = Buffer.from(buf.subarray(s.off + 0x40, s.off + 0x40 + s.block));
  for (let i = 0; i < Math.min(0x100, b.length); i++) b[i] ^= i & 0xff;
  const segs = b[26]; let body = 0; for (let i = 0; i < segs; i++) body += b[27 + i];
  return b.subarray(0, 27 + segs + body);
}
const p0 = firstPage(A.buf, A.streams[0]);
let sameIdPage = 0;
for (const s of A.streams) if (firstPage(A.buf, s).equals(p0)) sameIdPage++;
const out = {
  A: { streams: A.streams.length, distinctIds: new Set(idA).size, duplicateIds: dup(idA).length, identicalIdPage: sameIdPage },
  B: { streams: B.streams.length, distinctIds: new Set(idB).size, duplicateIds: dup(idB).slice(0, 5), duplicateCount: dup(idB).length },
};
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
