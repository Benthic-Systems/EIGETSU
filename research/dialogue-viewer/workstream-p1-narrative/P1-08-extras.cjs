// P1-08: content sample, missing id across languages, Vorbis parameters, stream sizes, KTSR header fields of B.
"use strict";
const fs = require("fs");
const path = require("path");
const { load } = require("../workstream-c/lib.cjs");
const OUT = path.join(__dirname, "P1-08-extras.json");
const d = load();
const F_A = "<GAME_INSTALL>/b6e28c40/data/0x590f6c1f.file";
const F_B = "<GAME_INSTALL>/b6e28c40/data/0xc955745d.file";

const strtg = [];
for (const [h, ev] of d.events) if (ev.id.startsWith("STRTG")) strtg.push({ hash: h >>> 0, id: ev.id, row: ev.refs[0][1] });
strtg.sort((a, b) => a.row - b.row);
const members = [22241, 22242, 22243, 22244, 22245];
const row702 = members.map(m => ({ entry: m, text: (d.byIndex.get(m).strings[702] || "").slice(0, 50) }));

// stratified sample every 60th row
const ja = d.byIndex.get(22241).strings, en = d.byIndex.get(22242).strings;
const sample = [];
for (let i = 0; i < strtg.length; i += 60) {
  const s = strtg[i];
  sample.push({ id: s.id, row: s.row, ja: (ja[s.row] || "").slice(0, 60), en: (en[s.row] || "").slice(0, 60) });
}
// list-order descents: rows where numeric id decreases
const descents = [];
for (let i = 1; i < strtg.length; i++) {
  const a = parseInt(strtg[i - 1].id.slice(5)), b = parseInt(strtg[i].id.slice(5));
  if (b < a) descents.push([strtg[i - 1].id, strtg[i].id, strtg[i].row]);
}

// file A stream sizes and Vorbis ID header
const bufA = fs.readFileSync(F_A);
const u32A = new Uint32Array(bufA.buffer, bufA.byteOffset, Math.floor(bufA.length / 4));
const streams = []; let pos = 136;
while (pos < bufA.length - 31 && u32A[pos / 4] === 0x15f4d409) { streams.push({ off: pos, size: u32A[pos / 4 + 1], block: u32A[pos / 4 + 9] }); pos += u32A[pos / 4 + 1]; }
const sizes = streams.map(s => s.size), blocks = streams.map(s => s.block);
const stat = a => ({ min: Math.min(...a), max: Math.max(...a), mean: a.reduce((x, y) => x + y, 0) / a.length });
function firstPage(off, block) {
  const b = Buffer.from(bufA.subarray(off + 0x40, off + 0x40 + block));
  for (let i = 0; i < Math.min(0x100, b.length); i++) b[i] ^= i & 0xff;
  const segs = b[26]; let body = 0; for (let i = 0; i < segs; i++) body += b[27 + i];
  return b.subarray(27 + segs, 27 + segs + body);
}
const idp = firstPage(streams[0].off, streams[0].block);
const id1 = firstPage(streams[1].off, streams[1].block);
const vorbisId = idp[0] === 1 && idp.toString("latin1", 1, 7) === "vorbis" ? {
  channels: idp[11], sampleRate: idp.readUInt32LE(12), bitrateMax: idp.readInt32LE(16), bitrateNominal: idp.readInt32LE(20), bitrateMin: idp.readInt32LE(24),
  blocksize0: idp[28] & 0xf, blocksize1: idp[28] >> 4, framing: idp[29],
  identicalToSecondStream: idp.equals(id1),
} : null;

// file B header words
const bufB = fs.readFileSync(F_B);
const u32B = new Uint32Array(bufB.buffer, bufB.byteOffset, Math.floor(bufB.length / 4));
const bHeader = [];
for (let i = 0; i < 34; i++) bHeader.push(u32B[i].toString(16));
const bSerial = u32B[21]; // 0x54/4

const out = {
  row702AcrossLanguages: row702,
  sample, descentsInListOrder: descents,
  streamChunkSizes: stat(sizes), oggBlockSizes: stat(blocks),
  vorbisId,
  ktsrHeaderSerialA: u32A[21].toString(16), ktsrHeaderSerialB: bSerial.toString(16),
  bHeaderWords: bHeader,
};
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log(JSON.stringify({ row702AcrossLanguages: out.row702AcrossLanguages, descentsInListOrder: out.descentsInListOrder, streamChunkSizes: out.streamChunkSizes, oggBlockSizes: out.oggBlockSizes, vorbisId: out.vorbisId, serialA: out.ktsrHeaderSerialA, serialB: out.ktsrHeaderSerialB }, null, 1));
console.log("\nsample:");
for (const s of sample) console.log(s.id + " [" + s.row + "] " + s.ja.slice(0, 50) + " | " + s.en.slice(0, 50));
