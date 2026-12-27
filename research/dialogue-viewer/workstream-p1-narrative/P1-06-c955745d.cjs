// P1-06: same decode for 0xc955745d.file (the other hash-heavy resource) + cross-file reference test.
"use strict";
const fs = require("fs");
const path = require("path");
const { load } = require("../workstream-c/lib.cjs");
const OUT = path.join(__dirname, "P1-06-c955745d.json");
const F_A = "<GAME_INSTALL>/b6e28c40/data/0x590f6c1f.file";
const F_B = "<GAME_INSTALL>/b6e28c40/data/0xc955745d.file";
const MAGIC = 0x15f4d409;
const d = load();
const hashToId = new Map();
for (const [h, ev] of d.events) hashToId.set(h >>> 0, ev.id);
const family = id => (id.match(/^[A-Za-z]+/) || ["?"])[0];

function analyze(file) {
  const buf = fs.readFileSync(file);
  const u32 = new Uint32Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 4));
  const len = buf.length;
  let first = -1;
  for (let i = 0; i < u32.length; i++) if (u32[i] === MAGIC) { first = i * 4; break; }
  const streams = []; let pos = first;
  while (pos < len - 31 && u32[pos / 4] === MAGIC) {
    const w = pos / 4;
    streams.push({ off: pos, size: u32[w + 1], eventId: u32[w + 2], oggSize: u32[w + 4], blockSize: u32[w + 9], sub: [u32[w + 10], u32[w + 11], u32[w + 12]] });
    if (!u32[w + 1] || pos + u32[w + 1] > len) break;
    pos += u32[w + 1];
  }
  const fam = new Map();
  for (const s of streams) { const id = hashToId.get(s.eventId); const f = id ? family(id) : "unknown"; fam.set(f, (fam.get(f) || 0) + 1); }
  const headerIds = new Set(streams.map(s => s.eventId));
  // every occurrence of every known ID hash: header vs payload
  const perFam = new Map(); // fam -> {header, payload}
  for (let i = 2; i < u32.length; i++) {
    const id = hashToId.get(u32[i]);
    if (!id) continue;
    const f = family(id);
    const rec = perFam.get(f) || { header: 0, payload: 0 };
    if (u32[i - 2] === MAGIC && u32[i + 1] === 0x20) rec.header++; else rec.payload++;
    perFam.set(f, rec);
  }
  return { file, bytes: len, firstStream: first,
    idrkId: u32[9].toString(16), span: Number(buf.readBigUInt64LE(8)), spanEqualsFileSize: Number(buf.readBigUInt64LE(8)) === len,
    streams: streams.length, walkEnd: pos, coversFile: pos === len,
    families: [...fam.entries()].sort((a, b) => b[1] - a[1]),
    familiesByOccurrence: [...perFam.entries()].map(([f, r]) => [f, r.header, r.payload]).sort((a, b) => (b[1] + b[2]) - (a[1] + a[2])),
    subVariants: [...new Set(streams.map(s => s.sub.join(",")))],
    padRule: streams.every(s => s.size === 0x40 + s.blockSize + ((16 - ((0x40 + s.blockSize) % 16)) % 16)),
    oggSizeRule: streams.every(s => s.oggSize === s.blockSize + 0x20),
  };
}
const a = analyze(F_A);
const b = analyze(F_B);
// cross-file: STRTG hashes in B that are stream event ids?
const out = { A: a, B: b };
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
const brief = x => ({ file: x.file, bytes: x.bytes, idrkId: x.idrkId, spanEqualsFileSize: x.spanEqualsFileSize, streams: x.streams, coversFile: x.coversFile, families: x.families, familiesByOccurrence: x.familiesByOccurrence.slice(0, 12), subVariants: x.subVariants, padRule: x.padRule, oggSizeRule: x.oggSizeRule });
console.log("A:", JSON.stringify(brief(a)));
console.log("B:", JSON.stringify(brief(b)));
