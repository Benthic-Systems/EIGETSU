// P1-03: field semantics of each stream record (header chain, sizes, padding, Ogg pages, comments).
"use strict";
const fs = require("fs");
const path = require("path");
const OUT = path.join(__dirname, "P1-03-fields.json");
const FILE = "<GAME_INSTALL>/b6e28c40/data/0x590f6c1f.file";
const MAGIC = 0x15f4d409;
const buf = fs.readFileSync(FILE);
const u32 = new Uint32Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 4));
const len = buf.length;

// --- header chain ---
const u64 = off => Number(buf.readBigUInt64LE(off));
const header = {
  fileSize: len,
  idrk: { magic: buf.toString("latin1", 0, 8), span: u64(8), packed: u64(16), payload: u64(8) - u64(16), id: u32[9].toString(16) },
};
header.spanEqualsFileSize = header.idrk.span === len;
const tsrs = header.idrk.payload;
header.tsrs = { offset: tsrs, magic: buf.toString("latin1", tsrs, tsrs + 4), size: u64(tsrs + 8) };
const ktsr = tsrs + 16;
header.ktsr = { offset: ktsr, magic: buf.toString("latin1", ktsr, ktsr + 4) };
let first = -1;
for (let i = 0; i < u32.length; i++) if (u32[i] === MAGIC) { first = i * 4; break; }
header.firstStream = first;
header.ktsrTailWords = [];
for (let i = (ktsr + 8) / 4; i < first / 4; i++) header.ktsrTailWords.push(u32[i].toString(16));

// --- streams ---
const streams = [];
let pos = first;
while (pos < len - 31) {
  const w = pos / 4;
  if (u32[w] !== MAGIC) break;
  const s = { off: pos, size: u32[w + 1], eventId: u32[w + 2], f0c: u32[w + 3], oggSize: u32[w + 4],
              z14: u32[w + 5], z18: u32[w + 6], z1c: u32[w + 7], blockSize: u32[w + 9],
              sub: [u32[w + 10], u32[w + 11], u32[w + 12], u32[w + 13], u32[w + 14], u32[w + 15]] };
  streams.push(s);
  if (!s.size || pos + s.size > len) break;
  pos += s.size;
}
const OGG = s => s.off + 0x40;

// de-obfuscate the first 0x100 bytes with the positional key then parse Ogg pages
function parseOgg(s) {
  const raw = buf.subarray(OGG(s), OGG(s) + s.blockSize);
  const b = Buffer.from(raw);
  for (let i = 0; i < Math.min(0x100, b.length); i++) b[i] ^= i & 0xff;
  let p = 0, pages = 0, lastGranule = 0, serials = new Set(), seqs = [];
  while (p + 27 <= b.length && b.toString("latin1", p, p + 4) === "OggS") {
    const segs = b[p + 26];
    let body = 0; for (let i = 0; i < segs; i++) body += b[p + 27 + i];
    if (p + 27 + segs + body > b.length) return { ok: false, pages, p, b };
    lastGranule = Number(b.readBigUInt64LE(p + 6));
    serials.add(b.readUInt32LE(p + 14)); seqs.push(b.readUInt32LE(p + 18));
    p += 27 + segs + body; pages++;
  }
  return { ok: p === b.length, pages, p, lastGranule, serials: [...serials], seqs, b };
}
// Vorbis comment packet: gather packets by lacing, take packet #1
function packets(b) {
  const out = []; let cur = []; let p = 0; let bytes = 0;
  while (p + 27 <= b.length && b.toString("latin1", p, p + 4) === "OggS") {
    const segs = b[p + 26]; let at = p + 27 + segs;
    for (let i = 0; i < segs; i++) {
      const lace = b[p + 27 + i];
      cur.push(b.subarray(at, at + lace)); at += lace; bytes += lace;
      if (lace < 255) { out.push(Buffer.concat(cur)); cur = []; }
    }
    p = at;
  }
  return out;
}
const results = [];
let bad = 0, totalPages = 0;
const serialCount = new Map();
const vendors = new Map();
const comments = new Map();
for (const s of streams) {
  const r = parseOgg(s);
  const pk = r.b ? packets(r.b) : [];
  let vendor = null, cmt = [];
  if (pk[1] && pk[1][0] === 3 && pk[1].toString("latin1", 1, 7) === "vorbis") {
    const h = pk[1]; let at = 7;
    const vl = h.readUInt32LE(at); at += 4; vendor = h.toString("utf8", at, at + vl); at += vl;
    const n = h.readUInt32LE(at); at += 4;
    for (let i = 0; i < n && at + 4 <= h.length; i++) { const m = h.readUInt32LE(at); at += 4; cmt.push(h.toString("utf8", at, at + m)); at += m; }
  }
  vendors.set(vendor, (vendors.get(vendor) || 0) + 1);
  for (const c of cmt) comments.set(c, (comments.get(c) || 0) + 1);
  for (const ser of r.serials || []) serialCount.set(ser, (serialCount.get(ser) || 0) + 1);
  totalPages += r.pages;
  if (!r.ok) bad++;
  results.push({ off: s.off, pages: r.pages, ok: r.ok, lastGranule: r.lastGranule, seqStart: r.seqs && r.seqs[0], seqEnd: r.seqs && r.seqs[r.seqs.length - 1] });
}
const padDist = new Map();
const padNonZero = [];
const subDistinct = new Set();
for (const s of streams) {
  const pad = s.size - 0x40 - s.blockSize;
  padDist.set(pad, (padDist.get(pad) || 0) + 1);
  const padBytes = buf.subarray(OGG(s) + s.blockSize, s.off + s.size);
  if (padBytes.some(x => x !== 0)) padNonZero.push(s.off);
  subDistinct.add(s.sub.join(","));
}
const constFields = {
  allF0c20: streams.every(s => s.f0c === 0x20),
  allZeros14: streams.every(s => s.z14 === 0 && s.z18 === 0 && s.z1c === 0),
  subVariants: [...subDistinct],
  oggSizeEqBlockPlus20: streams.every(s => s.oggSize === s.blockSize + 0x20),
  sizeEq64PlusBlockPlusPad: streams.every(s => {
    const pad = (16 - ((0x40 + s.blockSize) % 16)) % 16;
    return s.size === 0x40 + s.blockSize + pad;
  }),
};
const out = {
  header, streamCount: streams.length, walkCoversFile: pos === len,
  constFields,
  padDist: [...padDist.entries()].sort((a, b) => a[0] - b[0]),
  padNonZeroCount: padNonZero.length,
  oggPages: { totalPages, badStreams: bad,
    firstStream: results[0], lastStream: results[results.length - 1],
    pagesMin: Math.min(...results.map(r => r.pages)), pagesMax: Math.max(...results.map(r => r.pages)) },
  vorbisSerials: [...serialCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10),
  vendor: [...vendors.entries()],
  comments: [...comments.entries()],
};
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
